using System;
using System.Diagnostics;
using System.Reflection;
using System.Linq;
using System.Drawing;
using System.Windows.Forms;
using System.IO;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Shici {
    static class Program {
        public static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
        public static readonly string Resources=Path.Combine(Root,"runtime");
        public static readonly string Data=Path.Combine(Root,"data");
        public static bool Review=false;
        public static EventWaitHandle Show=null,ReviewEvent=null;
        [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool SetDllDirectory(string path);

        [STAThread] static void Main(string[] args){
            AppDomain.CurrentDomain.AssemblyResolve+=delegate(object sender,ResolveEventArgs e){
                string n=new AssemblyName(e.Name).Name;
                if(n!="Microsoft.Web.WebView2.Core" && n!="Microsoft.Web.WebView2.WinForms")return null;
                return Assembly.LoadFrom(Path.Combine(Resources,n+".dll"));
            };
            SetDllDirectory(Resources);
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            try {
                #if TEST
                DataForTest(args);
                return;
                #else
                if(!Startup.Check())return;
                if(args.Length==1 && args[0]=="--remind"){
                    int due=Library.Pending(Path.Combine(Data,"study.sqlite"));
                    if(due==0)return;
                    if(MessageBox.Show("有 "+due+" 张卡片到时间了。现在复习吗？","拾词 · 每日提醒",MessageBoxButtons.YesNo,MessageBoxIcon.Information,
                       MessageBoxDefaultButton.Button1,MessageBoxOptions.DefaultDesktopOnly)!=DialogResult.Yes)return;
                    Review=true;
                }
                bool first;
                using(var mutex=new Mutex(true,@"Local\Shici.Public.Reader.Offline.1",out first))
                using(Show=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\Shici.Public.Reader.Show.1"))
                using(ReviewEvent=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\Shici.Public.Reader.Review.1")){
                    if(!first){(Review?ReviewEvent:Show).Set();return;}
                    using(var win=new MainWindow(Data))Application.Run(win);
                }
                #endif
            } catch(Exception ex){Error(ex);}
        }
        public static void Error(Exception ex){
            #if TEST
            File.WriteAllText(Path.Combine(Root,"build","error.txt"),ex.ToString());Environment.Exit(1);
            #else
            MessageBox.Show("拾词启动失败。请完整解压到可写文件夹，确认此目录可写且系统有 Edge WebView2。\n\n"+ex.Message,"拾词",MessageBoxButtons.OK,MessageBoxIcon.Error);
            #endif
        }
        #if TEST
        static void DataForTest(string[] args){
            string dir=Path.Combine(Root,"build","sandbox");
            if(args.Length>0 && args[0]=="--verify"){
                using(var lib=new Library(dir,Resources))Tests.Verify(lib);return;
            }
            using(var win=new MainWindow(dir))Application.Run(win);
        }
        #endif
    }

    static class Daily {
        // Only called by the reminder dialog after an explicit save.
        public static void Register(string time){
            if(time!=""&&!Regex.IsMatch(time,@"^([01]\d|2[0-3]):[0-5]\d$"))throw new ArgumentException("请选择提醒时间。");
            string sid=System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
            string name="Shici-Public-English-Review-"+sid;
            dynamic service=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service"));
            service.Connect();
            dynamic folder=service.GetFolder(@"\");
            if(time==""){
                try{folder.DeleteTask(name,0);}catch(COMException e){if((uint)e.HResult!=0x80070002)throw;}
                return;
            }
            dynamic task=CreateDefinition(service,time);
            folder.RegisterTaskDefinition(name,task,6,null,null,3,null);
        }
        internal static dynamic CreateDefinition(dynamic service,string time){
            dynamic task=service.NewTask(0);
            task.RegistrationInfo.Description="拾词每日复习提醒，仅在有到期词卡时提示。";
            task.Principal.LogonType=3;
            task.Principal.RunLevel=0;
            task.Settings.StartWhenAvailable=true;
            task.Settings.DisallowStartIfOnBatteries=false;
            task.Settings.StopIfGoingOnBatteries=false;
            task.Settings.ExecutionTimeLimit="PT1H";
            dynamic trigger=task.Triggers.Create(2);
            trigger.StartBoundary=DateTime.Today.ToString("yyyy-MM-dd")+"T"+time+":00";
            trigger.DaysInterval=(short)1;
            dynamic action=task.Actions.Create(0);
            action.Path=Application.ExecutablePath;action.Arguments="--remind";
            return task;
        }
    }

    sealed class MainWindow:Form {
        readonly WebView2 web=new WebView2();
        readonly Library lib;
        readonly DeepSeek ai;
        readonly Press press=new Press();
        readonly string dir;
        readonly System.Windows.Forms.Timer signal=new System.Windows.Forms.Timer{Interval=500};
        readonly SemaphoreSlim gate=new SemaphoreSlim(1);
        bool ready,exiting;
        public MainWindow(string data){
            dir=data;
            lib=new Library(dir,Program.Resources);
            ai=new DeepSeek(dir);
            Text="拾词";
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition=FormStartPosition.CenterScreen;
            var area=Screen.PrimaryScreen.WorkingArea;
            float scale;
            using(var g=Graphics.FromHwnd(IntPtr.Zero))scale=g.DpiX/96f;
            Width=Math.Min(area.Width,(int)(1320*scale));Height=Math.Min(area.Height,(int)(870*scale));
            MinimumSize=new Size(Math.Min(area.Width,(int)(820*scale)),Math.Min(area.Height,(int)(540*scale)));
            if(area.Width/scale<1300||area.Height/scale<825)WindowState=FormWindowState.Maximized;
            web.Dock=DockStyle.Fill;
            web.DefaultBackgroundColor=Color.FromArgb(250,250,247);
            Controls.Add(web);
            #if TEST
            ShowInTaskbar=false;Location=new Point(-9999,-9999);StartPosition=FormStartPosition.Manual;
            WindowState=FormWindowState.Normal;ClientSize=new Size((int)(1300*scale),(int)(820*scale));
            #endif
            Shown+=Start;
            FormClosing+=ClosingWindow;
            FormClosed+=delegate{signal.Stop();press.Stop();ai.Stop();lib.Dispose();};
        }
        async void ClosingWindow(object sender,FormClosingEventArgs args){
            if(exiting || !ready)return;
            args.Cancel=true;
            if(!Enabled)return;
            Enabled=false;
            try { await web.ExecuteScriptAsync("window.flushPosition?.()");await Task.Delay(100);await gate.WaitAsync();gate.Release(); }
            catch(Exception){}
            exiting=true;
            Close();
        }
        async void Start(object sender,EventArgs e){
            try {
                var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(dir,"WebView"));
                await web.EnsureCoreWebView2Async(env);
                var core=web.CoreWebView2;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.IsStatusBarEnabled=false;
                core.Settings.IsZoomControlEnabled=false;
                core.Settings.AreDefaultContextMenusEnabled=false;
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.IsGeneralAutofillEnabled=false;
                core.Settings.IsPasswordAutosaveEnabled=false;
                core.Settings.IsSwipeNavigationEnabled=false;
                core.SetVirtualHostNameToFolderMapping("shici.example",Path.Combine(Program.Root,"web"),CoreWebView2HostResourceAccessKind.DenyCors);
                core.SetVirtualHostNameToFolderMapping("books.example",lib.Files,CoreWebView2HostResourceAccessKind.Allow);
                core.NewWindowRequested+=(s,a)=>a.Handled=true;
                core.NavigationStarting+=(s,a)=>{if(!a.Uri.StartsWith("https://shici.example/index.html",StringComparison.Ordinal))a.Cancel=true;};
                core.PermissionRequested+=(s,a)=>a.State=CoreWebView2PermissionState.Deny;
                core.WebMessageReceived+=Receive;
                core.NavigationCompleted+=async (s,a)=>{
                    ready=a.IsSuccess;
                    if(!ready){Program.Error(new Exception(a.WebErrorStatus.ToString()));return;}
                    #if TEST
                    try{await Tests.Run(web,lib);}catch(Exception ex){Program.Error(ex);}
                    Close();
                    #else
                    await Task.Yield();
                    #endif
                };
                core.Navigate("https://shici.example/index.html"+(Program.Review?"?review":""));
                signal.Tick+=delegate{
                    if(!ready||Program.Show==null)return;
                    bool review=Program.ReviewEvent.WaitOne(0);
                    if(!review&&!Program.Show.WaitOne(0))return;
                    if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
                    Activate();BringToFront();
                    if(review)core.PostWebMessageAsJson("{\"review\":true}");
                };
                signal.Start();
            }catch(Exception ex){Program.Error(ex);Close();}
        }
        async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e){
            if(!e.Source.StartsWith("https://shici.example/index.html",StringComparison.Ordinal))return;
            string token="";object data=null;string error=null;
            var json=Library.Json();
            bool held=false;
            try {
                var m=json.Deserialize<Dictionary<string,string>>(e.TryGetWebMessageAsString());
                token=m["token"];
                // Keep reading, looking up and saving available while a reply is pending.
                if(m["op"]!="explain"&&m["op"]!="edition"&&m["op"]!="testKey"){await gate.WaitAsync();held=true;}
                switch(m["op"]){
                    case "edition":
                        var issue=await Task.Run(()=>press.Fetch(m["mode"]=="next",m["sources"]));
                        if(exiting||IsDisposed)return;
                        await gate.WaitAsync();held=true;
                        if(exiting||IsDisposed)return;
                        data=new{status=issue.status,book=issue.article==null?null:lib.StoreEdition(issue.article)};
                        break;
                    case "editionFile":case "editionSource":
                        Press.Show(lib.ReadEdition(m["id"]),m["op"]=="editionSource");
                        data=true;break;
                    case "testKey":data=await ai.TestConnection(m["value"].Trim());break;
                    case "helpPage":
                        string page=m["page"]=="key"?"https://platform.deepseek.com/api_keys":"https://api-docs.deepseek.com/zh-cn/quick_start/pricing/";
                        #if !TEST
                        Process.Start(new ProcessStartInfo(page){UseShellExecute=true});
                        #endif
                        data=true;break;
                    case "aiStatus":data=ai.Configured;break;
                    case "billing":data=ai.Ledger.Report(m["period"]);break;
                    case "limits":ai.Ledger.SetLimits(m["daily"],m["monthly"]);break;
                    case "key":
                        ai.UpdateKey(m["value"].Trim());
                        data=ai.Configured;break;
                    case "cached":data=ai.Local(m["word"],m["sentence"]);break;
                    case "explain":
                        // Open the native modal outside WebView2's message callback.
                        await Task.Yield();
                        if(exiting||IsDisposed)return;
                        data=await ai.ConfirmAndAsk(this,m["word"],m["sentence"]);
                        break;
                    case "pick":
                        using(var dlg=new OpenFileDialog {Title="导入阅读材料",Multiselect=true,Filter="阅读材料|*.docx;*.pdf;*.txt|Word 文档|*.docx|PDF 文档|*.pdf|纯文本|*.txt"}){
                            if(dlg.ShowDialog(this)!=DialogResult.OK){data=new object[0];break;}
                            var paths=dlg.FileNames;
                            data=await Task.Run(()=>Batch(paths));
                        }break;
                    case "drop":
                        string[] files=e.AdditionalObjects.OfType<CoreWebView2File>().Select(f=>f.Path).ToArray();
                        if(files.Length==0)throw new ArgumentException("文件拖放失败，请点“导入文件”选择文件。");
                        data=await Task.Run(()=>Batch(files));
                        break;
                    case "export":
                        using(var dialog=new SaveFileDialog {FileName="拾词生词本.csv",Filter="CSV 文件|*.csv",DefaultExt="csv"}){
                            bool ok=dialog.ShowDialog(this)==DialogResult.OK;
                            if(ok)File.WriteAllText(dialog.FileName,m["csv"],new System.Text.UTF8Encoding(true));
                            data=ok;
                        }break;
                    case "time":
                        string time=m["value"];
                        if(time!=lib.Time){Daily.Register(time);lib.SetTime(time);}
                        data=time;
                        break;
                    default:data=lib.Run(m);break;
                }
            }catch(Exception ex){error=ex.Message;}
            finally{if(held)gate.Release();}
            if(!web.IsDisposed && !exiting)web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {token=token,data=data,error=error}));
        }
        object[] Batch(IEnumerable<string> paths){
            return paths.Select(path=>{
                try{return lib.Import(path);}catch(Exception ex){return (object)new{error=Path.GetFileName(path)+"  "+ex.Message};}
            }).ToArray();
        }
    }
}
