function Get-ShiciArchiveDigest([string]$FilePath){
  $hasher=[Security.Cryptography.SHA256]::Create()
  $stream=[IO.File]::OpenRead($FilePath)
  try{return [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-','')}
  finally{$stream.Dispose();$hasher.Dispose()}
}
# Extract only the pinned official Windows embeddable interpreter and binary wheels.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target=Join-Path (Split-Path $PSScriptRoot) 'runtime\py'
$manifest=Join-Path $PSScriptRoot 'vendor.sha256'
$marker=Join-Path $target '.version'
$version=Get-ShiciArchiveDigest $manifest
if ((Test-Path $marker) -and (Get-Content $marker) -eq $version -and (Test-Path "$target\python.exe")){return}
if(Test-Path $target){throw 'Please move the old generated runtime/py directory away, then build again.'}
$files=foreach($row in Get-Content $manifest){
  $hash,$name=$row -split '  ',2
  if($name -notmatch '^[\w.-]+\.(zip|whl)$'){throw 'Bad vendor manifest'}
  $path=Join-Path $PSScriptRoot "vendor\$name"
  if((Get-ShiciArchiveDigest $path) -ne $hash){throw "Dependency hash mismatch $name"}
  $path
}
foreach($path in $files){
  $dest=if($path.EndsWith('.whl')){Join-Path $target 'packages'}else{$target}
  [IO.Compression.ZipFile]::ExtractToDirectory($path,$dest)
}
Set-Content -Path "$target\python313._pth" -Value @('python313.zip','.','packages') -Encoding ascii
Set-Content -Path $marker -Value $version -Encoding ascii

