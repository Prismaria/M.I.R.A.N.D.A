$ErrorActionPreference = 'Stop'

$root = Join-Path $env:LOCALAPPDATA 'MIRANDA\chatterbox'
$python = Join-Path $root '.venv\Scripts\python.exe'
New-Item -ItemType Directory -Force -Path $root | Out-Null

if (!(Test-Path $python)) {
    if ($env:MIRANDA_CHATTERBOX_PYTHON) {
        & $env:MIRANDA_CHATTERBOX_PYTHON -m venv (Join-Path $root '.venv')
    } else {
        & py -3.11 -m venv (Join-Path $root '.venv')
    }
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not create the Chatterbox Python 3.11 environment.'
    }
}

& $python -m pip install --extra-index-url https://download.pytorch.org/whl/cpu 'chatterbox-tts==0.1.7'
if ($LASTEXITCODE -ne 0) {
    throw 'Could not install Chatterbox Nano and its CPU dependencies.'
}

$project = Split-Path -Parent $PSScriptRoot
& $python (Join-Path $project 'backend\nano_voice.py') --download
if ($LASTEXITCODE -ne 0) {
    throw 'Could not download the Chatterbox Nano model.'
}
