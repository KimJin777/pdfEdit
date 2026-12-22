$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
$dst = Join-Path $env:LOCALAPPDATA 'pdfEdit'

if (-not (Test-Path (Join-Path $src 'vendor'))) {
    Write-Host 'vendor 폴더가 없습니다. 받은 ZIP을 "모두 압축 풀기" 한 뒤, 풀린 폴더에서 다시 실행하세요.'
    exit 1
}

if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
New-Item -ItemType Directory $dst | Out-Null
foreach ($name in 'index.html', 'app.js', 'style.css', 'README.md', 'uninstall.ps1', 'vendor') {
    Copy-Item (Join-Path $src $name) $dst -Recurse
}
Get-ChildItem $dst -Recurse -File | Unblock-File

$page = Join-Path $dst 'index.html'
$edge = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe' -ErrorAction SilentlyContinue).'(default)'
$shell = New-Object -ComObject WScript.Shell
$programs = [Environment]::GetFolderPath('Programs')

foreach ($dir in [Environment]::GetFolderPath('Desktop'), $programs) {
    $lnk = $shell.CreateShortcut((Join-Path $dir 'PDF 편집기.lnk'))
    if ($edge) { $lnk.TargetPath = $edge; $lnk.Arguments = '"' + ([Uri]$page).AbsoluteUri + '"' }
    else { $lnk.TargetPath = $page }
    $lnk.Save()
}

$un = $shell.CreateShortcut((Join-Path $programs 'PDF 편집기 제거.lnk'))
$un.TargetPath = 'powershell.exe'
$un.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $dst 'uninstall.ps1') + '"'
$un.Save()

Write-Host ''
Write-Host "설치했습니다: $dst"
Write-Host '바탕 화면과 시작 메뉴의 "PDF 편집기"를 눌러 여세요.'
