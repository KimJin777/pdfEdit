$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$exe = Join-Path $env:TEMP 'pdfEdit-setup.exe'
Write-Host 'PDF 편집기 설치 프로그램을 받는 중입니다 (약 11MB)...'
Invoke-WebRequest 'https://github.com/KimJin777/pdfEdit/releases/latest/download/pdfEdit-setup.exe' -OutFile $exe -UseBasicParsing
$p = Start-Process $exe -ArgumentList '/silent' -Wait -PassThru
Remove-Item $exe -Force
if ($p.ExitCode -ne 0) { Write-Host '설치하지 못했습니다. 잠시 뒤 다시 해 보세요.'; return }
Write-Host ''
Write-Host '설치했습니다. 바탕 화면과 시작 메뉴의 "PDF 편집기"를 눌러 여세요.'
