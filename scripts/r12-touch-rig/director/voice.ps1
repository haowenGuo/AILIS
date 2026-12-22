# Local Windows voice for the live rehearsal. Only validated beat text via stdin.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$parts = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$speaker = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $voices = $speaker.GetInstalledVoices() | Where-Object Enabled | ForEach-Object { $_.VoiceInfo }
    foreach ($part in $parts) {
        $lang = if ($part -match '[\u3040-\u30ff]') {'ja'} elseif ($part -match '[\u3400-\u9fff]') {'zh'} else {'en'}
        $pick = $voices | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $lang } | Select-Object -First 1
        if ($pick) { $speaker.SelectVoice($pick.Name) }
        $stream = [IO.MemoryStream]::new()
        try {
            $speaker.SetOutputToWaveStream($stream)
            $speaker.Speak([string]$part)
            $speaker.SetOutputToNull()
            [Console]::Out.WriteLine([Convert]::ToBase64String($stream.ToArray()))
        } finally { $stream.Dispose() }
    }
} finally { $speaker.Dispose() }
