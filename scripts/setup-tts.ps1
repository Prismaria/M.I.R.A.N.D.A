$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$venvPython = Join-Path $root '.venv-tts\Scripts\python.exe'
$basePython = if ($env:MIRANDA_TTS_PYTHON) {
    $env:MIRANDA_TTS_PYTHON
} elseif ($env:MIRANDA_PYTHON) {
    $env:MIRANDA_PYTHON
} else {
    'python'
}

if (!(Test-Path $venvPython)) {
    & $basePython -m venv (Join-Path $root '.venv-tts')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the Kokoro Python environment.' }
}
& $venvPython -m pip install -r (Join-Path $root 'backend\tts-requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Could not install Kokoro dependencies.' }
& $venvPython (Join-Path $root 'backend\download_tts_model.py')
if ($LASTEXITCODE -ne 0) { throw 'Could not download the Kokoro model.' }
