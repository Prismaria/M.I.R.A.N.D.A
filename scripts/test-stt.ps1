$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$python = if ($env:MIRANDA_SPEECH_PYTHON) {
    $env:MIRANDA_SPEECH_PYTHON
} else {
    Join-Path $env:LOCALAPPDATA 'MIRANDA\speech\.venv\Scripts\python.exe'
}
if (!(Test-Path $python)) { throw 'Run npm.cmd run setup:stt first.' }
& $python (Join-Path $root 'backend\test_stt.py')
if ($LASTEXITCODE -ne 0) { throw 'Speech-recognition smoke test failed.' }
