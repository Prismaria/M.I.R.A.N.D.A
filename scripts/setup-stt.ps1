$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$speechRoot = Join-Path $env:LOCALAPPDATA 'MIRANDA\speech'
$venvPython = Join-Path $speechRoot '.venv\Scripts\python.exe'
$basePython = if ($env:MIRANDA_PYTHON) {
    $env:MIRANDA_PYTHON
} elseif ($env:MIRANDA_TTS_PYTHON) {
    $env:MIRANDA_TTS_PYTHON
} else {
    'python'
}

if (!(Test-Path $venvPython)) {
    New-Item -ItemType Directory -Force -Path $speechRoot | Out-Null
    & $basePython -m venv (Join-Path $speechRoot '.venv')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the local speech-recognition environment.' }
}

& $venvPython -m pip install -r (Join-Path $root 'backend\stt-requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Could not install faster-whisper.' }
& $venvPython (Join-Path $root 'backend\download_stt_models.py') base.en
if ($LASTEXITCODE -ne 0) { throw 'Could not download or verify the Whisper model.' }
