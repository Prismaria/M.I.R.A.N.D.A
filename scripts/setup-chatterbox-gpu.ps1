$ErrorActionPreference = 'Stop'
$python = Join-Path $env:LOCALAPPDATA 'MIRANDA\chatterbox\.venv\Scripts\python.exe'
if (!(Test-Path $python)) {
    throw 'Run npm.cmd run setup:chatterbox first.'
}
& $python -m pip install 'onnxruntime-directml==1.24.4'
if ($LASTEXITCODE -ne 0) { throw 'Could not install ONNX Runtime DirectML.' }

$env:HF_HUB_DISABLE_XET = '1'
$project = Split-Path -Parent $PSScriptRoot
& $python (Join-Path $project 'backend\nano_directml.py')
if ($LASTEXITCODE -ne 0) { throw 'Could not download the DirectML Nano model.' }
