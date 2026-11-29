param([string]$TextFile,[string]$WaveFile)
Add-Type -AssemblyName System.Speech
$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
try{
  $voice.Rate=1
  $voice.SetOutputToWaveFile($WaveFile)
  $voice.Speak([IO.File]::ReadAllText($TextFile))
}finally{$voice.Dispose()}
