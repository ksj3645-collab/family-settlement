# 대리운전 웹 입력(가족 앱 '입력' 메뉴) ↔ 정산 엑셀 연동. travel-sync.ps1 이 10분마다 부르고, 직접 실행해도 됩니다. (2026-12-16)
# 1) 엑셀 DATA·지급기록 값을 웹에 올림(mirror, 엑셀이 열려 있어도 됨)
# 2) 웹에서 입력해 '반영 대기'인 것을 엑셀에 적음(엑셀 창이 열려 있으면 다음 차례로 미룸) → 3) 웹에 '반영' 기록 → 4) 정산 앱 반영
param([switch]$Quiet)
$ErrorActionPreference = 'Stop'
$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$autoSync = Join-Path (Split-Path -Parent (Split-Path -Parent $toolsDir)) 'auto-sync'
. (Join-Path $autoSync 'common.ps1')
$keyFile = Join-Path $autoSync 'secrets-travel.xml'
if (-not (Test-Path $keyFile)) { if (-not $Quiet) { Write-Host '연동 키가 없습니다. travel-sync-setup.ps1 을 먼저 실행하세요.' }; exit 3 }
$log = Join-Path $autoSync 'sync.log'
function Log($t) { Add-Content -Path $log -Value ((Get-Date).ToString() + '  [대리입력] ' + $t) -Encoding UTF8; if (-not $Quiet) { Write-Host $t } }

$node = Get-NodePath
# node 출력(한글)이 로그에서 깨지지 않게
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
# travel-sync.ps1 이 부를 때는 이미 키가 들어 있음 → 끝나고 지우지 않고 되돌림(여행비 반영이 이어서 씀)
$prevSA = $env:FIREBASE_SA
$env:FIREBASE_SA = ConvertTo-Plain (Import-Clixml $keyFile)
$planFile = Join-Path $env:TEMP 'drive-sync-plan.json'
$doneFile = Join-Path $env:TEMP 'drive-sync-done.json'
try {
  & $node (Join-Path $toolsDir 'drive-sync.js') mirror | ForEach-Object { Log $_ }
  & $node (Join-Path $toolsDir 'drive-sync.js') plan $planFile | Out-Null
  if ($LASTEXITCODE -ne 0) { Log '웹 입력을 읽지 못했습니다.'; exit 1 }
  $acts = @((Get-Content $planFile -Raw -Encoding UTF8 | ConvertFrom-Json) | ForEach-Object { $_ })
  if (-not $acts.Count) { exit 0 }
  if (Get-Process EXCEL -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle }) { Log "엑셀이 열려 있어 웹 입력 $($acts.Count)건을 다음에 반영합니다."; exit 4 }
  $cfg = Get-SettleConfig
  . (Join-Path $toolsDir 'drive-excel.ps1')
  $done = @(Invoke-DriveActions -ExcelPath $cfg.excelPath -Actions $acts -Log ${function:Log})
  if (-not $done.Count) { exit 1 }
  ConvertTo-Json -InputObject @($done) -Depth 5 | Set-Content -Path $doneFile -Encoding UTF8
  & $node (Join-Path $toolsDir 'drive-sync.js') commit $doneFile | ForEach-Object { Log $_ }
  if ($LASTEXITCODE -ne 0) { Log '엑셀에는 넣었지만 웹 기록에 실패했습니다. 다음 차례에 다시 맞춥니다.' }
  $r = Invoke-SettleSync
  Log ('정산 앱 반영: ' + $r.LastLog)
} finally {
  if ($prevSA) { $env:FIREBASE_SA = $prevSA } else { Remove-Item Env:FIREBASE_SA -ErrorAction SilentlyContinue }
  Remove-Item $planFile, $doneFile -ErrorAction SilentlyContinue
}
