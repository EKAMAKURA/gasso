# 合奏しまshow 合格判定（仕様 docs/01_spec.md §9 の受け入れ基準）。試験を足したら Invoke-Step を足す
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$results = @()
function Invoke-Step($name, [scriptblock]$block) {
  Write-Host "== $name" -ForegroundColor Cyan
  & $block
  $ok = ($LASTEXITCODE -eq 0)
  $script:results += [pscustomobject]@{ 項目 = $name; 判定 = $(if ($ok) { 'pass' } else { 'FAIL' }) }
}
Invoke-Step '1 ビルド' { node build.cjs }
Invoke-Step '1 HTML 検査（外部参照なし・構文・🏠）' { node tests/check_html.cjs }
Invoke-Step '1 ルール（模擬RTDB・全ゲーム分）' { node --experimental-eventsource --test tests/rules.test.cjs }
Invoke-Step '2 楽譜' { node --test tests/songs.test.cjs }
Invoke-Step '3 判定・一致率・称号・表彰' { node --test tests/judge.test.cjs }
Invoke-Step '4 進行の再生' { node --test tests/engine.test.cjs }
Invoke-Step '5 音の合成' { node --test tests/audio.test.cjs }
Invoke-Step '6 模擬RTDBで実ルールの通し' { node --experimental-eventsource --test tests/integration.test.cjs }
Invoke-Step '7 画面の通し（DOM 代役・2人＋観戦）' { node --experimental-eventsource --test tests/ui_smoke.test.cjs }
$results | Format-Table -AutoSize
if ($results.判定 -contains 'FAIL') { Write-Host 'verify: FAIL' -ForegroundColor Red; exit 1 }
Write-Host 'verify: PASS' -ForegroundColor Green
exit 0
