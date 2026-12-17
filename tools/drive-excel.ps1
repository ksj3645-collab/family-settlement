# 대리운전 웹 입력 → 새 정산 엑셀(2026-12-17)에 적고, 적은 항목을 돌려줍니다.
# 액션: type=day(date, point, cash, account, supplies, other, kind) → 숨김 '대리운전입력' 시트(A 날짜 ~ G 실적/예상). 그 날짜 행이 없으면 빈 행에 추가
#       type=pay-month(month, sj[], ar[]) → '대리운전' 탭 입력표(머리글 '월'·'성진 지급')의 그 달 행 E(성진 지급)·F(아라 지급)에 합계 식(=30000+20000), 없으면 비움. row 를 돌려줌
function Invoke-DriveActions([string]$ExcelPath, $Actions, [scriptblock]$Log) {
  $xl = New-Object -ComObject Excel.Application; $xl.Visible = $false; $xl.DisplayAlerts = $false
  $done = @()
  $wb = $null
  try {
    $wb = $xl.Workbooks.Open($ExcelPath)
    $ds = $wb.Worksheets.Item('대리운전입력'); $dv = $wb.Worksheets.Item('대리운전')
    $findDay = {
      param([datetime]$d)
      $oa = $d.ToOADate()
      for ($r = 2; $r -le 3000; $r++) {
        $v = $ds.Cells.Item($r, 1).Value2
        if ($null -eq $v -or "$v" -eq '') { return -$r }   # 첫 빈 행(음수로 표시)
        if ($v -eq $oa) { return $r }
      }
      0
    }
    $hdr = 0
    for ($r = 30; $r -le 80; $r++) { if ($dv.Cells.Item($r, 2).Text.Trim() -eq '월' -and $dv.Cells.Item($r, 5).Text.Trim() -eq '성진 지급') { $hdr = $r; break } }
    $sumFormula = { param($xs) $a = @($xs | Where-Object { $_ }); if (-not $a.Count) { return $null }; if ($a.Count -eq 1) { return [string][double]$a[0] }; '=' + (($a | ForEach-Object { [string][double]$_ }) -join '+') }
    foreach ($a in $Actions) {
      if ($a.type -eq 'day') {
        $r = & $findDay ([datetime]::ParseExact($a.date, 'yyyy-MM-dd', $null))
        if ($r -eq 0) { & $Log '대리운전입력 시트에 빈 행이 없어 멈췄습니다.'; break }
        if ($r -lt 0) { $r = -$r; $ds.Cells.Item($r, 1).Value2 = ([datetime]::ParseExact($a.date, 'yyyy-MM-dd', $null)).ToOADate(); $ds.Cells.Item($r, 1).NumberFormat = 'yyyy-mm-dd' }
        $ds.Cells.Item($r, 2).Value2 = [double]$a.point
        $ds.Cells.Item($r, 3).Value2 = [double]$a.cash
        $ds.Cells.Item($r, 4).Value2 = [double]$a.account
        $ds.Cells.Item($r, 5).Value2 = [double]$a.supplies
        $ds.Cells.Item($r, 6).Value2 = [double]$a.other
        $ds.Cells.Item($r, 7).Value2 = [string]$a.kind
        $done += $a
      } elseif ($a.type -eq 'pay-month') {
        if (-not $hdr) { & $Log "대리운전 탭에서 입력표(월·성진 지급) 머리글을 찾지 못했습니다."; continue }
        $oa = ([datetime]::ParseExact($a.month, 'yyyy-MM-dd', $null)).ToOADate()
        $row = 0
        for ($r = $hdr + 1; $r -le $hdr + 400; $r++) { if ($dv.Cells.Item($r, 2).Value2 -eq $oa) { $row = $r; break } }
        if (-not $row) { & $Log ("대리운전 탭 입력표에 " + $a.month.Substring(0, 7) + " 행이 없어 건너뜁니다."); continue }
        foreach ($p in @(@(5, $a.sj), @(6, $a.ar))) {
          $f = & $sumFormula $p[1]
          if ($null -eq $f) { $dv.Cells.Item($row, $p[0]).ClearContents() | Out-Null } else { $dv.Cells.Item($row, $p[0]).Formula = $f }
        }
        $a | Add-Member -NotePropertyName row -NotePropertyValue $row -Force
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
