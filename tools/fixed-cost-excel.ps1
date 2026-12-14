# 정산 엑셀 '대리운전 고정비' 표(DrivingFixedCosts)에 행 삭제(remove=비용명)·추가/수정(add={name,amount,who,date})를 적용하고, 적용한 항목을 돌려줍니다.
function Invoke-FixedCostActions([string]$ExcelPath, $Actions, [scriptblock]$Log) {
  $xl = New-Object -ComObject Excel.Application; $xl.Visible = $false; $xl.DisplayAlerts = $false
  $done = @()
  try {
    $wb = $xl.Workbooks.Open($ExcelPath)
    $lo = $wb.Worksheets.Item('대리운전 고정비').ListObjects.Item('DrivingFixedCosts')
    # 범위(Range)를 그대로 돌려주면 PowerShell이 셀 단위로 풀어 버리므로 행 번호로 주고받음
    $findRow = { param($nm) foreach ($lr in $lo.ListRows) { if ($lr.Range.Cells.Item(1,1).Text.Trim() -eq $nm) { return [int]$lr.Index } }; 0 }
    foreach ($a in $Actions) {
      if ($a.remove) { $i = & $findRow $a.remove; if ($i) { $r = $lo.ListRows.Item($i).Range; for ($c = 1; $c -le 5; $c++) { $r.Cells.Item(1,$c).ClearContents() | Out-Null } } }
      if ($a.add) {
        $ti = & $findRow $a.add.name; $target = $null; if ($ti) { $target = $lo.ListRows.Item($ti).Range }
        if ($null -eq $target) { foreach ($lr in $lo.ListRows) { $r = $lr.Range; $empty = $true; for ($c = 1; $c -le 5; $c++) { if ($r.Cells.Item(1,$c).Text.Trim() -ne '') { $empty = $false; break } }; if ($empty) { $target = $r; break } } }
        if ($null -eq $target) { & $Log '고정비 표에 빈 행이 없어 멈췄습니다. 표를 늘려 주세요.'; break }
        $target.Cells.Item(1,1).Value2 = [string]$a.add.name
        $target.Cells.Item(1,2).Value2 = [int]$a.add.amount
        $target.Cells.Item(1,3).Value2 = [string]$a.add.who
        $target.Cells.Item(1,4).Formula = [string]$a.add.date
        $target.Cells.Item(1,5).Formula = [string]$a.add.date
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
