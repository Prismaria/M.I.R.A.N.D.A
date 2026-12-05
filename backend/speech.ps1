# Windows PowerShell 5.1 exposes the installed desktop SAPI engines via .NET.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
function Send-Event($kind, $value) {
    [Console]::WriteLine((@{kind=$kind; value=$value} | ConvertTo-Json -Compress -Depth 5))
}
try {
    Add-Type -AssemblyName System.Speech
    $job = [Console]::In.ReadToEnd() | ConvertFrom-Json
    switch ($job.op) {
        'voices' {
            $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
            Send-Event 'result' @($synth.GetInstalledVoices() | Where-Object Enabled | ForEach-Object { $_.VoiceInfo.Name })
        }
        'speak' {
            $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
            if ($job.voice) { $synth.SelectVoice($job.voice) }
            $stream = New-Object IO.MemoryStream
            $synth.SetOutputToWaveStream($stream)
            $synth.Speak($job.text)
            $synth.SetOutputToNull()
            Send-Event 'result' ([Convert]::ToBase64String($stream.ToArray()))
        }
        'transcribe' {
            $engines = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
            $engine = $engines | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1
            if (!$engine) { throw 'Install an English speech recognition language pack in Windows Settings.' }
            $recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::new($engine)
            $recognizer.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
            $stream = [IO.MemoryStream]::new([Convert]::FromBase64String($job.audio))
            $recognizer.SetInputToWaveStream($stream)
            $parts = [Collections.Generic.List[string]]::new()
            while ($true) {
                try {
                    $phrase = $recognizer.Recognize()
                } catch [InvalidOperationException] {
                    # SAPI may detach a consumed WAV instead of returning null
                    # on the call after its final phrase.
                    if ($stream.Position -eq $stream.Length) { break }
                    throw
                }
                if (!$phrase) { break }
                $parts.Add($phrase.Text)
            }
            $text = ($parts -join ' ').Trim()
            if (!$text) { throw 'No words recognized. Hold the mic while speaking, or type a message.' }
            Send-Event 'result' $text
        }
    }
} catch {
    Send-Event 'error' $_.Exception.Message
} finally {
    if ($synth) { $synth.Dispose() }
    if ($recognizer) { $recognizer.Dispose() }
    if ($stream) { $stream.Dispose() }
}
