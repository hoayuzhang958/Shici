using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Collections.Generic;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
namespace Shici {
    static class Tests {
        static string Build=Path.Combine(Program.Root,"build");
        static string TestPath=Path.Combine(Program.Root,"tests");
        static void SeedAnswers(){

            string target=Path.Combine(Build,"sandbox","ai-cache.sqlite");
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            // The TEST build always cancels the preview before any network operation.
            var fake=new DeepSeek(Path.GetDirectoryName(target));
            fake.UpdateKey("sk-"+new string('x',32));
            // Clean checkouts use two invented fixtures and never require a network credential.
            using(var db=new Database(target)){
                db.Query("CREATE TABLE IF NOT EXISTS answers(id TEXT PRIMARY KEY,body TEXT NOT NULL)");
                Action<string,string,object> insert=(term,sentence,answer)=>{
                    using(var sha=System.Security.Cryptography.SHA256.Create()){
                        var input=Encoding.UTF8.GetBytes("deepseek-flash\nv1\n"+term+"\n"+sentence);
                        db.Query("INSERT OR REPLACE INTO answers VALUES(?,?)",Convert.ToBase64String(sha.ComputeHash(input)),Library.Json().Serialize(answer));
                    }
                };
                insert("charge","They charge a small fee for delivery.",new{
                    sense="收取（费用）",other=new[]{"v. 充电","n. 指控"},
                    syn=new[]{new[]{"ask for","索取"},new[]{"bill","开账单"},new[]{"levy","征收"}},
                    coll=new[]{new[]{"charge a fee","收费"},new[]{"charge for delivery","收取送货费"},new[]{"charge a customer","向顾客收费"}}
                });
                insert("account for","Exports account for a third of the region's income.",new{
                    sense="占一定比例",other=new string[0],
                    syn=new[]{new[]{"make up","构成"},new[]{"represent","占"},new[]{"constitute","构成整体的一部分"}},
                    coll=new string[0][]
                });
            }
        }
        static void BillingTests(){
            var folder=Directory.CreateDirectory(Path.Combine(Build,"billing-"+Guid.NewGuid().ToString("N"))).FullName;
            var b=new Billing(folder);
            var t=new DateTime(2026,12,31,9,0,0);
            if(Billing.Peak(t.AddMinutes(-1))||!Billing.Peak(t)||Billing.Peak(t.AddHours(3))||
               !Billing.Peak(t.AddHours(5))||Billing.Peak(t.AddHours(9))||Billing.Peak(t.AddDays(1))||
               Billing.Peak(t.AddDays(2)))throw new Exception("Price window");
            var usage=Library.Json().Deserialize<DeepSeek.Envelope>(
                "{\"usage\":{\"prompt_tokens\":300,\"prompt_cache_hit_tokens\":100,\"prompt_cache_miss_tokens\":200,\"completion_tokens\":80},\"choices\":[]}").usage;
            string id=b.Begin(false,"deepseek-flash",t,false);
            b.Complete(id,usage);b.Complete(id,usage);
            b.SetLimits("0.001","");
            Action<DateTime> blocked=at=>{
                try{b.Begin(false,"deepseek-flash",at,false);}catch(InvalidOperationException){return;}
                throw new Exception("Budget failed");
            };
            blocked(t);
            b.SetLimits("","0.001");
            blocked(t);
            b.Complete(b.Begin(true,"deepseek-flash",t.AddDays(1),false),usage);
            b.Cached(true);
            using(var db=new Database(Path.Combine(folder,"usage.sqlite"))){
                if(db.Scalar("select sum(cost) from events")!="156600"||db.Scalar("select count(*) from events")!="3")
                    throw new Exception("Bad estimate or duplicate charge");
            }
            var sandbox=Path.Combine(Build,"sandbox");
            var sample=new Billing(sandbox);
            sample.SetLimits("","");
            using(var db=new Database(Path.Combine(sandbox,"usage.sqlite")))db.Query("DELETE FROM events");
            for(int i=0;i<10;i++){
                var time=Billing.Now.Date.AddDays(-i).AddHours(8);
                for(int j=0;j<1+i%4;j++)
                    sample.Complete(sample.Begin(j%2!=0,"deepseek-flash",time.AddHours(j),false),usage);
            }
            Console.WriteLine("Billing tests OK");
        }
        public static void Verify(Library lib){
            if(!Startup.Check())throw new Exception("WebView2 required");
            SeedAnswers();
            BillingTests();
            var json=Library.Json();
            dynamic service=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service"));
            service.Connect();
            dynamic draft=Daily.CreateDefinition(service,"20:30");
            string xml=draft.XmlText;
            if(!xml.Contains("--remind")||!xml.Contains("T20:30:00"))throw new Exception("Reminder configuration");
            Console.WriteLine("Validated reminder definition in memory.");
            Func<string,string,string> ask=(op,word)=>json.Serialize(lib.Run(new Dictionary<string,string>{{"op",op},{"word",word}}));
            foreach(string word in new[]{"account for","accounted for","in the long run","went","friends","unfamiliar","looked forward to"}){
                string x=ask("lookup",word);Console.WriteLine(word+" "+x.Substring(0,Math.Min(x.Length,145)));
                if(!x.Contains("meaning"))throw new Exception("No result for "+word);
            }
            var root=Path.Combine(Build,"fixtures");
            foreach(string name in new[]{"English.docx","Study.pdf"}){
                string f=Path.Combine(root,name);
                if(!File.Exists(f))throw new FileNotFoundException("Missing regression fixture",f);
                string r=json.Serialize(lib.Import(f)); Console.WriteLine(Path.GetFileName(f)+" "+r);
                if(!json.Serialize(lib.Import(f)).Contains("true"))throw new Exception("Repeat import");
                string id=(string)json.Deserialize<Dictionary<string,object>>(r)["id"];
                if(f.EndsWith(".docx")){
                    var doc=(string)lib.Run(new Dictionary<string,string>{{"op","read"},{"id",id}});
                    if(!doc.Contains("Passage 2")||!doc.Contains("参考答案汇总")||!doc.Contains("table"))throw new Exception("DOCX structure");
                    Console.WriteLine("Word "+doc.Length);
                }
            }
            File.WriteAllText(Path.Combine(Build,"library.json"),ask("start",""));
            Console.WriteLine("OK");
        }
        static Task<string> Appearance(WebView2 view,string value){
            string media=Library.Json().Serialize(new {features=new[]{new{name="prefers-color-scheme",value=value}}});
            return view.CoreWebView2.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia",media);
        }
        public static async Task Run(WebView2 view,Library lib){
            string log=Path.Combine(Build,"test.log");
            File.WriteAllText(log,"WebView2 ready\n");
            view.CoreWebView2.WebMessageReceived+=(s,e)=>{
                if(e.TryGetWebMessageAsString().Contains("testLog"))File.AppendAllText(log,e.TryGetWebMessageAsString()+"\n");
            };
            var testFile=Path.Combine(Build,"drop-test.txt");
            File.WriteAllText(testFile,"Drag and drop in Shici is extraordinary.");
            await view.ExecuteScriptAsync("const fileTest=document.createElement('input');fileTest.type='file';fileTest.hidden=true;fileTest.id='testfile';document.body.append(fileTest)");
            var json=Library.Json();
            var doc=json.Deserialize<Dictionary<string,Dictionary<string,object>>>(await view.CoreWebView2.CallDevToolsProtocolMethodAsync("DOM.getDocument","{}"));
            var found=await view.CoreWebView2.CallDevToolsProtocolMethodAsync("DOM.querySelector",json.Serialize(new {nodeId=doc["root"]["nodeId"],selector="#testfile"}));
            int node=json.Deserialize<Dictionary<string,int>>(found)["nodeId"];
            await view.CoreWebView2.CallDevToolsProtocolMethodAsync("DOM.setFileInputFiles",json.Serialize(new {nodeId=node,files=new[]{testFile}}));
            await Appearance(view,"light");
            string js=File.ReadAllText(Path.Combine(TestPath,"run.js"));
            await view.ExecuteScriptAsync("window.done='';window.capture='';(async()=>{try{"+js+"\nwindow.done='ok'}catch(e){window.done=e+' '+e.stack}})()");
            for(int i=0;i<650;i++){
                await Task.Delay(120);
                string capture=await view.ExecuteScriptAsync("window.capture");
                if(capture!="\"\""&&capture!="null"){
                    bool narrow=capture=="\"aimobile\""||capture=="\"billcompact\""||capture=="\"presscompact\"";
                    if(narrow){
                        await Appearance(view,"dark");
                        string screen=json.Serialize(new {width=880,height=690,mobile=false,deviceScaleFactor=1.0});
                        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",screen);
                        await Task.Delay(450);
                        string responsive=await view.ExecuteScriptAsync("innerWidth===880 && matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.scrollWidth<=innerWidth && document.querySelector('#entry').scrollWidth<=document.querySelector('#entry').clientWidth+1");
                        if(responsive!="true")throw new Exception("Compact dark lookup overflow or media emulation failure");
                    }
                    string path=Path.Combine(Build,Path.GetFileName(capture.Trim('"'))+".png");
                    using(var file=File.Create(path))await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
                    if(narrow){
                        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Emulation.clearDeviceMetricsOverride","{}");
                        await Appearance(view,"light");
                        await Task.Delay(300);
                    }
                    await view.ExecuteScriptAsync("window.capture=''");
                }
                var check=await view.ExecuteScriptAsync("window.done");
                if(check!="\"\""){
                    File.AppendAllText(log,check+"\n");
                    if(check!="\"ok\"")throw new Exception(check);return;
                }
            }
            throw new TimeoutException(await view.ExecuteScriptAsync("document.body.innerText.slice(0,500)"));
        }
    }
}
