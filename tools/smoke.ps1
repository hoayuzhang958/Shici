param([string]$Zip="")
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if(!$Zip){$Zip="dist/Shici-v$(Get-Content VERSION)-Windows-x64.zip"}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dest=Join-Path (Get-Location) ("build/smoke-"+[guid]::NewGuid().ToString('N'))
[IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path $Zip).Path,$dest)
$dir=Join-Path $dest 'Shici'
if(Test-Path "$dir\data"){throw "Not a clean release"}
$old=$env:PATH
$env:PATH="$env:SystemRoot\System32;$env:SystemRoot"
& "$dir\runtime\py\python.exe" -I -B -X utf8 "$dir\press\edition.py" today --sources NASA --test | ForEach-Object {
  if(($_ | ConvertFrom-Json).status -ne "unavailable"){throw 'Unexpected worker output'}
}
if($LASTEXITCODE){throw "Embedded worker failed"}
$process=Start-Process -WindowStyle Hidden -FilePath "$dir\拾词.exe" -WorkingDirectory $dir -PassThru
$env:PATH=$old
try{
  for($i=0;$i -lt 60;$i++){
    Start-Sleep -Milliseconds 500
    if($process.HasExited){throw 'Unexpected exit. Close any other public Shici instance.'}
    if((Test-Path "$dir\data\study.sqlite") -and (Test-Path "$dir\data\WebView\EBWebView\Default")){break}
  }
  if($i -eq 60){throw 'Initialization failed'}
  Start-Sleep -Seconds 3
  if($process.HasExited -or (Test-Path "$dir\data\deepseek.dpapi") -or (Test-Path "$dir\data\press")){throw 'First-run privacy check failed'}
  Write-Host "Startup passed. Fresh directory, no bundled key, no press request, minimal PATH."
}finally{
  if(!$process.HasExited){
    [void]$process.CloseMainWindow()
    if(!$process.WaitForExit(5000)){$process.Kill()}
  }
}
