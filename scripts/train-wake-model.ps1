$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$python = Join-Path $root '.venv-tts\Scripts\python.exe'
if (!(Test-Path $python)) {
    throw 'Run npm.cmd run setup:wake and npm.cmd run setup:tts before training the wake model.'
}
& $python (Join-Path $root 'backend\train_wake_model.py')
if ($LASTEXITCODE -ne 0) { throw 'Wake model training or synthetic holdout evaluation failed.' }
