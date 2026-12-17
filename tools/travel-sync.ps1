# 여행 메뉴에서 '월 고정비로 넣기'를 체크한 여행비를 정산 엑셀 '대리운전 고정비' 표에 반영합니다.
# auto-sync 의 watch.ps1 이 10분마다 부르고, 직접 실행해도 됩니다.
# 0) 엑셀 값을 가족 앱(Firestore settle·owner)에 올림(home-sync.js, 2026-12-17) 1) 여행 저장소에서 할 일 계산 → 2) Excel(COM)로 행 추가·삭제 → 3) 여행 저장소에 '반영' 기록 → 4) 정산 앱 반영
# 엑셀 창이 열려 있으면 이번 차례는 건너뜁니다(다음 차례에 다시 시도).
param([switch]$Quiet)
$ErrorActionPreference = 'Stop'
$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$autoSync = Join-Path (Split-Path -Parent (Split-Path -Parent $toolsDir)) 'auto-sync'
. (Join-Path $autoSync 'common.ps1')
$keyFile = Join-Path $autoSync 'secrets-travel.xml'
if (-not (Test-Path $keyFile)) { if (-not $Quiet) { Write-Host '여행 연동 키가 없습니다. travel-sync-setup.ps1 을 먼저 실행하세요.' }; exit 3 }
$log = Join-Path $autoSync 'sync.log'
function Log($t) { Add-Content -Path $log -Value ((Get-Date).ToString() + '  [여행비] ' + $t) -Encoding UTF8; if (-not $Quiet) { Write-Host $t } }

$node = Get-NodePath
$env:FIREBASE_SA = ConvertTo-Plain (Import-Clixml $keyFile)
$planFile = Join-Path $env:TEMP 'travel-sync-plan.json'
$doneFile = Join-Path $env:TEMP 'travel-sync-done.json'
try {
  # 엑셀 → 가족 앱(대리운전·가계) 올리기(2026-12-17 새 정산 파일, home-sync.js). 바뀐 게 없으면 올리지 않음. 실패해도 여행비 반영은 계속함
  $null = Invoke-SettleSync
  # 대리운전 웹 입력 ↔ 엑셀(2026-12-16 추가). 실패해도 여행비 반영은 계속함
  try { & (Join-Path $toolsDir 'drive-sync.ps1') -Quiet } catch { }
  & $node (Join-Path $toolsDir 'travel-sync.js') plan $planFile | Out-Null
  if ($LASTEXITCODE -ne 0) { Log '여행 저장소를 읽지 못했습니다.'; exit 1 }
  # PowerShell 5.1 은 JSON 배열을 한 덩어리로 돌려주므로 ForEach-Object 로 풀어서 받음
  $acts = @((Get-Content $planFile -Raw -Encoding UTF8 | ConvertFrom-Json) | ForEach-Object { $_ })
  if (-not $acts.Count) { exit 0 }
  if (Get-Process EXCEL -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle }) { Log "엑셀이 열려 있어 $($acts.Count)건을 다음에 반영합니다."; exit 4 }

  $cfg = Get-SettleConfig
  . (Join-Path $toolsDir 'fixed-cost-excel.ps1')
  $done = @(Invoke-FixedCostActions -ExcelPath $cfg.excelPath -Actions $acts -Log ${function:Log})
  if (-not $done.Count) { exit 1 }
  ConvertTo-Json -InputObject @($done) -Depth 5 | Set-Content -Path $doneFile -Encoding UTF8
  & $node (Join-Path $toolsDir 'travel-sync.js') commit $doneFile | ForEach-Object { Log $_ }
  if ($LASTEXITCODE -ne 0) { Log '엑셀에는 넣었지만 여행 저장소 기록에 실패했습니다. 다음 차례에 다시 맞춥니다.' }
  $r = Invoke-SettleSync
  Log ('정산 앱 반영: ' + $r.LastLog)
} finally {
  Remove-Item Env:FIREBASE_SA -ErrorAction SilentlyContinue
  Remove-Item $planFile, $doneFile -ErrorAction SilentlyContinue
}
