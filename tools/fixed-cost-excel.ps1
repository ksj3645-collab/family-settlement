# 정산 엑셀 '대리운전 고정비' 탭(2026-12-17 새 파일: A 비용명 · B 입금처 · C 구분 · D 월금액 · E 시작월 · F 종료월, 2~61행)에
# 행 삭제(remove=비용명)·추가/수정(add={name,amount,who,date})를 적용하고, 적용한 항목을 돌려줍니다. 여행비는 '일시불'로 적습니다.
function Invoke-FixedCostActions([string]$ExcelPath, $Actions, [scriptblock]$Log) {
  $xl = New-Object -ComObject Excel.Application; $xl.Visible = $false; $xl.DisplayAlerts = $false
  $done = @()
  $wb = $null
  try {
    $wb = $xl.Workbooks.Open($ExcelPath)
    $ws = $wb.Worksheets.Item('대리운전 고정비')
    if ($ws.Cells.Item(1, 1).Text.Trim() -ne '비용명' -or $ws.Cells.Item(1, 4).Text.Trim() -ne '월금액') { & $Log "대리운전 고정비 탭 머리글이 예상과 달라 멈췄습니다."; return @() }
    $first = 2; $last = 61
    $findRow = { param($nm) for ($r = $first; $r -le $last; $r++) { if ($ws.Cells.Item($r, 1).Text.Trim() -eq $nm) { return $r } }; 0 }
    $emptyRow = { for ($r = $first; $r -le $last; $r++) { $e = $true; for ($c = 1; $c -le 6; $c++) { if ($ws.Cells.Item($r, $c).Text.Trim() -ne '') { $e = $false; break } }; if ($e) { return $r } }; 0 }
    foreach ($a in $Actions) {
      if ($a.remove) { $r = & $findRow $a.remove; if ($r) { for ($c = 1; $c -le 6; $c++) { $ws.Cells.Item($r, $c).ClearContents() | Out-Null } } }
      if ($a.add) {
        $r = & $findRow $a.add.name; if (-not $r) { $r = & $emptyRow }
        if (-not $r) { & $Log '대리운전 고정비 탭(2~61행)에 빈 행이 없어 멈췄습니다.'; break }
        $ws.Cells.Item($r, 1).Value2 = [string]$a.add.name
        $ws.Cells.Item($r, 2).Value2 = [string]$a.add.who
        $ws.Cells.Item($r, 3).Value2 = '일시불'
        $ws.Cells.Item($r, 4).Value2 = [int]$a.add.amount
        $ws.Cells.Item($r, 5).Formula = [string]$a.add.date
        $ws.Cells.Item($r, 6).Formula = [string]$a.add.date
      }
      $done += $a
    }
    if ($done.Count) { $xl.CalculateFull(); $wb.Save() }
  } finally {
    if ($wb) { $wb.Close($false) }
    $xl.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
  }
  return $done
}
