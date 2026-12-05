$ErrorActionPreference = 'Stop'

$project = Split-Path -Parent $PSScriptRoot
$python = Join-Path $env:LOCALAPPDATA 'MIRANDA\chatterbox\.venv\Scripts\python.exe'
$kokoroPython = Join-Path $project '.venv-tts\Scripts\python.exe'

if (!(Test-Path $python)) {
    throw 'Chatterbox is not installed. Run npm.cmd run setup:chatterbox first.'
}
if (!(Test-Path $kokoroPython)) {
    throw 'Kokoro is not installed. Run npm.cmd run setup:tts first.'
}

& $python (Join-Path $PSScriptRoot 'chatterbox-audition.py')
if ($LASTEXITCODE -ne 0) {
    throw 'Chatterbox audition generation failed.'
}

$page = Join-Path $env:LOCALAPPDATA 'MIRANDA\chatterbox\audition\index.html'
Start-Process $page
