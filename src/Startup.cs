using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;

[assembly:System.Reflection.AssemblyVersion("1.0.0.0")]
[assembly:System.Reflection.AssemblyProduct("Shici")]
namespace Shici {
    static class Startup {
        static bool Install(string name,string url){
            if(MessageBox.Show("拾词需要 "+name+"。是否在浏览器里打开微软官方下载页？安装后请重新打开拾词。",
                "拾词 · 运行环境",MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes)
                Process.Start(new ProcessStartInfo(url){UseShellExecute=true});
            return false;
        }
        static bool HasRuntime(){
            try{return !String.IsNullOrWhiteSpace(CoreWebView2Environment.GetAvailableBrowserVersionString());}
            catch(WebView2RuntimeNotFoundException){return false;}
        }
        internal static bool Check(){
            foreach(string file in new[]{@"runtime\WebView2Loader.dll",@"runtime\Microsoft.Web.WebView2.Core.dll",
                @"runtime\Microsoft.Web.WebView2.WinForms.dll",@"runtime\dictionary.sqlite",
                @"web\index.html",@"web\app.js",@"web\lib\pdf.min.js",@"web\lib\fsrs.js"}){
                if(!File.Exists(Path.Combine(Program.Root,file)))
                    throw new IOException("缺少 "+file+"。请完整解压发行包。");
            }
            if(Convert.ToInt32(Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full","Release",0))<528040)
                return Install(".NET Framework 4.8","https://dotnet.microsoft.com/download/dotnet-framework/net48");
            if(!HasRuntime())return Install("Microsoft Edge WebView2 Runtime","https://developer.microsoft.com/microsoft-edge/webview2/#download");
            #if !TEST
            Directory.CreateDirectory(Program.Data);
            using(File.Create(Path.Combine(Program.Data,Guid.NewGuid().ToString("N")+".tmp"),4096,FileOptions.DeleteOnClose)){}
            #endif
            return true;
        }
    }
}
