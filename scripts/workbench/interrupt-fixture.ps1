$ErrorActionPreference = 'Stop'
trap {
  Write-Host "::error::Fixture line $($_.InvocationInfo.ScriptLineNumber) - $($_.Exception.Message)"
  exit 1
}
if (!$IsWindows) { throw 'Windows required' }
if ($env:P09_LOCAL_LAB -eq '1') {
  $root = (Resolve-Path 'output/workbench/p09review/p09-interrupt').Path
} elseif ($env:GITHUB_ACTIONS -eq 'true') {
  $root = Join-Path $env:RUNNER_TEMP 'p09-interrupt'
} else { throw 'Disposable Windows runner required' }
$dest = Join-Path $root 'installed'
$exe = Join-Path $dest 'P09InstallFixture.exe'
$profile = Join-Path $root 'profile.txt'
$payload = Join-Path $dest 'payload.txt'
$repair = Join-Path $root 'new\fixture.exe'
$trusted = (Get-FileHash -LiteralPath $repair).Hash
$expected = (Get-FileHash -LiteralPath "$root\stage\P09InstallFixture.exe").Hash
Set-Content -LiteralPath $profile -Value 'P09 offline draft'
$original = (Get-FileHash -LiteralPath $profile).Hash
function Invoke-FixtureInstall([string]$installer) {
  $p = Start-Process -FilePath $installer -WindowStyle Hidden -ArgumentList "/S /D=$dest" -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "$installer returned $($p.ExitCode)" }
}
Invoke-FixtureInstall "$root\old\fixture.exe"
if ((Get-Content $payload) -ne '0.0.1' -or !(Test-Path $exe)) { throw 'Initial install failed' }
$fault = Join-Path $root 'fault\fixture.exe'
$process = Start-Process -FilePath $fault -WindowStyle Hidden -ArgumentList "/S /D=$dest" -PassThru -Wait
if ($process.ExitCode -ne 73 -or (Get-Content -LiteralPath $payload) -ne '0.0.2' -or
    (Test-Path -LiteralPath $exe)) { throw "Wrong interruption point, code $($process.ExitCode)" }
Write-Host 'Fixture exited after first file, before executable copy'
# Only the lab orchestrator retries. No startup task or automatic consent.
if ((Get-FileHash -LiteralPath $repair).Hash -ne $trusted) { throw 'Repair package changed' }
Invoke-FixtureInstall $repair
if ((Get-Content $payload) -ne '0.0.3' -or (Get-FileHash $exe).Hash -ne $expected -or
    (Get-FileHash $profile).Hash -ne $original) { throw 'Recovery failed' }
$uninstall = Start-Process -FilePath "$dest\Uninstall P09InstallFixture.exe" -WindowStyle Hidden -ArgumentList '/S' -PassThru -Wait
if ($uninstall.ExitCode -ne 0 -or (Test-Path $exe)) { throw 'Cleanup failed' }
