$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$tmp = Join-Path $env:TEMP ('pdfEdit-' + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
$zip = Join-Path $tmp 'pdfEdit.zip'
Write-Host 'PDF 편집기를 받는 중입니다 (약 20MB)...'
Invoke-WebRequest 'https://github.com/KimJin777/pdfEdit/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing
Expand-Archive $zip $tmp
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'pdfEdit-main\install.ps1')
Remove-Item $tmp -Recurse -Force
