# 최초 1회: Firebase 서비스 계정 키(JSON)를 이 PC 사용자 전용 암호화로 저장하고, 여행비 자동 반영을 시험합니다.
# 키 받는 곳: Firebase 콘솔 → 프로젝트 설정 → 서비스 계정 → '새 비공개 키 생성'
$ErrorActionPreference = 'Stop'
$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$autoSync = Join-Path (Split-Path -Parent (Split-Path -Parent $toolsDir)) 'auto-sync'
. (Join-Path $autoSync 'common.ps1')
Write-Host ''
Write-Host '=== 여행비 → 정산 엑셀 자동 반영 설정 ===' -ForegroundColor Cyan
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'Firebase 서비스 계정 키(JSON) 선택'; $dlg.Filter = 'JSON (*.json)|*.json'
$dlg.InitialDirectory = [Environment]::GetFolderPath('UserProfile') + '\Downloads'
if ($dlg.ShowDialog() -ne 'OK') { Write-Host '취소했습니다.'; exit 1 }
$raw = Get-Content -LiteralPath $dlg.FileName -Raw -Encoding UTF8
$j = $raw | ConvertFrom-Json
if (-not $j.private_key -or -not $j.client_email) { throw '서비스 계정 키 파일이 아닙니다.' }
ConvertTo-SecureString $raw -AsPlainText -Force | Export-Clixml -Path (Join-Path $autoSync 'secrets-travel.xml')
$raw = $null
Write-Host ('저장했습니다 (프로젝트: ' + $j.project_id + ').') -ForegroundColor Green
Write-Host ('보안을 위해 내려받은 키 파일을 지워 주세요: ' + $dlg.FileName) -ForegroundColor Yellow
Write-Host '시험 실행…'
& (Join-Path $toolsDir 'travel-sync.ps1')
Write-Host '완료. 자동 반영 프로그램이 10분마다 확인합니다(다음 Windows 로그인부터, 또는 트레이 아이콘 끝내기 후 설치.bat 다시 실행).'
Read-Host '엔터를 누르면 닫힙니다'
