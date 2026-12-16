# 대리운전 웹 입력 → 정산 엑셀 DATA(일일 수입)·지급기록(송금)에 적고, 적은 항목을 돌려줍니다. (2026-12-16)
# 액션: type=day(date, point, cash, account, supplies, other, kind, has_charge/charge, has_toll/toll)
#       type=pay-add(paid, month, ar, sj, memo) → 빈 행에 추가하고 row 를 돌려줌
#       type=pay-del(row, paid) → 그 행의 날짜가 맞을 때만 A~E 를 비움
function Invoke-DriveActions([string]$ExcelPath, $Actions, [scriptblock]$Log) {
  $xl = New-Object -ComObject Excel.Application; $xl.Visible = $false; $xl.DisplayAlerts = $false
  $done = @()
  try {
    $wb = $xl.Workbooks.Open($ExcelPath)
    $ds = $wb.Worksheets.Item('DATA'); $ps = $wb.Worksheets.Item('지급기록')
    $base = [datetime]'2026-03-08'
    $findRow = {
      param([datetime]$d)
      $oa = $d.ToOADate()
      $g = [int]($d - $base).TotalDays + 2
      if ($g -ge 2 -and $g -le 1999 -and $ds.Cells.Item($g, 1).Value2 -eq $oa) { return $g }
      for ($r = 2; $r -le 1999; $r++) { if ($ds.Cells.Item($r, 1).Value2 -eq $oa) { return $r } }
      0
    }
    foreach ($a in $Actions) {
      if ($a.type -eq 'day') {
        $r = & $findRow ([datetime]::ParseExact($a.date, 'yyyy-MM-dd', $null))
        if (-not $r) { & $Log ("DATA 시트에 " + $a.date + " 날짜가 없어 건너뜁니다."); continue }
        $ds.Cells.Item($r, 4).Value2 = [double]$a.point
        $ds.Cells.Item($r, 5).Value2 = [double]$a.cash
        $ds.Cells.Item($r, 6).Value2 = [double]$a.account
        $ds.Cells.Item($r, 9).Value2 = [double]$a.supplies
        $ds.Cells.Item($r, 10).Value2 = [double]$a.other
        if ($a.has_charge) { if ($null -eq $a.charge) { $ds.Cells.Item($r, 7).ClearContents() | Out-Null } else { $ds.Cells.Item($r, 7).Value2 = [double]$a.charge } }
        if ($a.has_toll) { if ($null -eq $a.toll) { $ds.Cells.Item($r, 8).ClearContents() | Out-Null } else { $ds.Cells.Item($r, 8).Value2 = [double]$a.toll } }
        $ds.Cells.Item($r, 18).Value2 = [string]$a.kind
        $done += $a
      } elseif ($a.type -eq 'pay-add') {
        $row = 0
        for ($r = 6; $r -le 1005; $r++) {
          $empty = $true; for ($c = 1; $c -le 5; $c++) { if ($ps.Cells.Item($r, $c).Text.Trim() -ne '') { $empty = $false; break } }
          if ($empty) { $row = $r; break }
        }
        if (-not $row) { & $Log '지급기록 표에 빈 행이 없어 멈췄습니다.'; break }
        $ps.Cells.Item($row, 1).Value2 = ([datetime]::ParseExact($a.paid, 'yyyy-MM-dd', $null)).ToOADate()
        $ps.Cells.Item($row, 2).Value2 = ([datetime]::ParseExact($a.month, 'yyyy-MM-dd', $null)).ToOADate()
        $ps.Cells.Item($row, 3).Value2 = [double]$a.ar
        $ps.Cells.Item($row, 4).Value2 = [double]$a.sj
        if ($a.memo) { $ps.Cells.Item($row, 5).Value2 = [string]$a.memo }
        $a | Add-Member -NotePropertyName row -NotePropertyValue $row -Force
        $done += $a
      } elseif ($a.type -eq 'pay-del') {
        $r = [int]$a.row
        $want = ([datetime]::ParseExact($a.paid, 'yyyy-MM-dd', $null)).ToOADate()
        if ($ps.Cells.Item($r, 1).Value2 -ne $want) { & $Log ("지급기록 " + $r + "행 날짜가 달라 삭제하지 않았습니다."); continue }
        for ($c = 1; $c -le 5; $c++) { $ps.Cells.Item($r, $c).ClearContents() | Out-Null }
        $done += $a
      }
    }
    if ($done.Count) { $xl.CalculateFull(); $wb.Save() }
  } finally {
    if ($wb) { $wb.Close($false) }
    $xl.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
  }
  return $done
}
