using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Shici {
    internal sealed class Press {
        internal class Block {
            public string kind {get;set;}
            public string text {get;set;}
        }
        internal class Article {
            public string title {get;set;}
            public string url {get;set;}
            public string source {get;set;}
            public string date {get;set;}
            public string day {get;set;}
            public string byline {get;set;}
            public int words {get;set;}
            public Block[] blocks {get;set;}
            public string pdf {get;set;}
        }
        internal class Result {
            public string status {get;set;}
            public string reason {get;set;}
            public Article article {get;set;}
        }
        public static readonly string Materials=
        #if TEST
            Path.Combine(Program.Root,"build","sandbox","materials");
        #else
            Path.GetFullPath(Path.Combine(Program.Root,"..","材料"));
        #endif
        readonly object sync=new object();
        Process running;
        bool closed;
        public void Stop(){
            lock(sync){
                closed=true;
                try {if(running!=null&&!running.HasExited)running.Kill();}catch(Exception){}
            }
        }
        public static string PdfPath(string name){
            if(String.IsNullOrEmpty(name)||!Regex.IsMatch(name,@"^外刊_\d{4}-\d\d-\d\d_(NASA|TIME|SciAm|Guardian|Economist)_[a-zA-Z0-9_]+\.pdf\z"))
                throw new InvalidDataException("外刊文件名无效。");
            return Path.Combine(Materials,name);
        }
        static string SourceLink(string link){
            Uri u;
            string[] hosts={"www.nasa.gov","time.com","www.theguardian.com","www.economist.com","www.scientificamerican.com"};
            if(!Uri.TryCreate(link,UriKind.Absolute,out u)||u.Scheme!="https"||!u.IsDefaultPort||
                u.UserInfo!=""||!hosts.Contains(u.Host)||u.Query!=""||u.Fragment!="")
                throw new InvalidDataException("原文链接无效。");
            return u.AbsoluteUri;
        }
        public static void Show(Article article,bool web){
            if(article==null)throw new ArgumentException("未找到这篇外刊。");
            string path=web?SourceLink(article.url):PdfPath(article.pdf);
            if(!web&&!File.Exists(path))throw new IOException("未找到对应的 PDF，可能已被移动或删除。");
            #if !TEST
            if(web)Process.Start(new ProcessStartInfo(path){UseShellExecute=true});
            else Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),
                "/select,\""+path+"\""){UseShellExecute=false});
            #endif
        }
        static string Interpreter(){
            string python=Path.Combine(Program.Resources,"py","python.exe");
            if(!File.Exists(python))throw new IOException("外刊组件不完整，请重新解压发行包。");
            return python;
        }
        internal Result Fetch(bool next,string sources){
            if(!Regex.IsMatch(sources,@"^(NASA|TIME|Guardian|Economist|SciAm)(,(NASA|TIME|Guardian|Economist|SciAm)){0,4}\z"))
                throw new ArgumentException("请选择外刊来源。");
            string file=Path.Combine(Program.Root,"press","edition.py");
            string action=next?"next":"today";
            #if TEST
            action+=" --test";
            #endif
            action+=" --sources "+sources;
            var info=new ProcessStartInfo(Interpreter(),"-I -B -X utf8 \""+file+"\" "+action){
                WorkingDirectory=Program.Root,UseShellExecute=false,CreateNoWindow=true,
                WindowStyle=ProcessWindowStyle.Hidden,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
            };
            string home=Path.GetDirectoryName(info.FileName);
            info.EnvironmentVariables["PATH"]=home+";"+Environment.SystemDirectory;
            using(var proc=new Process{StartInfo=info}){
                lock(sync){
                    if(closed)throw new OperationCanceledException();
                    if(running!=null)throw new InvalidOperationException("正在查找外刊，请稍候。");
                    proc.Start();
                    running=proc;
                }
                try {
                    var output=proc.StandardOutput.ReadToEndAsync();
                    var errors=proc.StandardError.ReadToEndAsync();
                    if(!proc.WaitForExit(90000)){
                        try{proc.Kill();}catch(Exception){}
                        throw new TimeoutException("外刊更新超时，请稍后重试。");
                    }
                    Task.WaitAll(output,errors);
                    if(proc.ExitCode!=0||output.Result.Length==0||output.Result.Length>1200000)
                        throw new IOException("外刊组件启动失败，请检查 Python、requests 和 lxml。");
                    Result response=Library.Json().Deserialize<Result>(output.Result);
                    if(response==null||response.status=="error")
                        throw new IOException("未能更新外刊或保存 PDF，请检查材料目录和运行环境。"+
                            (response==null?"":" ("+response.reason+")"));
                    var a=response.article;
                    if(a!=null){
                        SourceLink(a.url);
                        if(String.IsNullOrWhiteSpace(a.title)||a.blocks==null||a.blocks.Length<1||!File.Exists(PdfPath(a.pdf)))
                            throw new InvalidDataException("外刊正文或 PDF 不完整，请重试。");
                    }
                    return response;
                } finally{lock(sync){running=null;}}
            }
        }
    }
}
