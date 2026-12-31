param([switch]$Test)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
& "$PSScriptRoot\restore.ps1"
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$opts=@('/nologo','/optimize+','/platform:x64','/codepage:65001','/r:System.dll','/r:System.Core.dll','/r:System.Drawing.dll','/r:System.IO.Compression.dll',
        '/r:System.Windows.Forms.dll','/r:System.Xml.dll','/r:System.Xml.Linq.dll','/r:System.Web.Extensions.dll','/r:Microsoft.CSharp.dll',
        '/r:runtime\Microsoft.Web.WebView2.Core.dll','/r:runtime\Microsoft.Web.WebView2.WinForms.dll')
$opts += '/r:System.Net.Http.dll','/r:System.Security.dll'
if(Test-Path -LiteralPath 'web\logo.ico'){ $opts += '/win32icon:web\logo.ico' }
if($Test){
  if(-not (Test-Path -LiteralPath 'build')){New-Item -ItemType Directory -Path 'build' | Out-Null}
  $opts += '/target:exe','/define:TEST','/out:check.exe','tests\Tests.cs'
} else {
  $opts += '/target:winexe','/out:拾词.exe'
}
& $compiler @opts 'src\*.cs'
if($LASTEXITCODE -ne 0){throw "Build failed ($LASTEXITCODE)"}
