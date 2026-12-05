$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$python = Join-Path $root '.venv-tts\Scripts\python.exe'
if (!(Test-Path $python)) { throw 'Run npm.cmd run setup:wake before testing the wake worker.' }
& $python (Join-Path $root 'backend\test_wake_runtime.py')
if ($LASTEXITCODE -ne 0) { throw 'Wake runtime smoke tests failed.' }
