$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if(Test-Path build/sandbox){
  $build=Join-Path (Get-Location).Path 'build'
  $testDir=Join-Path $build 'sandbox'
  if((Resolve-Path $testDir).Path -ne $testDir -or ((Get-Item $build,$testDir) | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint})){throw 'Unexpected test directory'}
  $backup=Join-Path $build ("previous-test-"+[Guid]::NewGuid().ToString("N"))
  if([IO.Path]::GetDirectoryName($backup) -ne $build){throw 'Unsafe destination'}
  Move-Item -LiteralPath $testDir -Destination $backup
}
& "$PSScriptRoot/build.ps1" -Test
foreach($script in 'tests/test_press.py','tests/fixtures.py'){
  & .\runtime\py\python.exe -I -B -X utf8 $script
  if($LASTEXITCODE){throw "Failed $script"}
}
& .\check.exe --verify
if($LASTEXITCODE){throw (Get-Content build/error.txt -Raw)}
& .\check.exe
if($LASTEXITCODE){throw (Get-Content build/error.txt -Raw)}
if((Get-Content build/test.log -Last 1) -ne '"ok"'){throw "Unexpected test result"}
Write-Host "Desktop integration tests passed."
