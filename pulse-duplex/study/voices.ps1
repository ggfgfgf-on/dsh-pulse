$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Speech
$dest = Join-Path (Get-Location) "voice"
New-Item -ItemType Directory -Path $dest -ErrorAction Stop | Out-Null
$words=@("停止","继续","下一页","等一下","改一下","向下","返回","打开","先别动","往上翻","开始","看这里","中止","浏览","请稍等","现在开始","结束","检查一下","停下","再来一次","换目标","下一项","再等等","继续翻页")
$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice.SelectVoice("Microsoft Huihui Desktop")
  for($i=0;$i -lt $words.Length;$i++){
    foreach($rate in @(3,6)){
      $voice.Rate=$rate
      $voice.SetOutputToWaveFile((Join-Path $dest ("{0:D2}-{1}.wav" -f $i,$rate)))
      $voice.Speak($words[$i]); $voice.SetOutputToNull()
    }
  }
} finally { $voice.Dispose() }
Get-ChildItem $dest | Measure-Object Length -Sum
