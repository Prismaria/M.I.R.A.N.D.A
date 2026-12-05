$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = if ($env:MIRANDA_SPEECH_PYTHON) {
    $env:MIRANDA_SPEECH_PYTHON
} else {
    Join-Path $env:LOCALAPPDATA 'MIRANDA\speech\.venv\Scripts\python.exe'
}
if (!(Test-Path $python)) { throw 'Run npm.cmd run setup:stt first.' }
& $python (Join-Path $root 'backend\download_stt_models.py') all
if ($LASTEXITCODE -ne 0) { throw 'Could not download or verify the benchmark models.' }
& $python (Join-Path $root 'backend\benchmark_stt.py') @args
if ($LASTEXITCODE -ne 0) { throw 'Speech-recognition benchmark failed.' }
