$dst = Join-Path $env:LOCALAPPDATA 'pdfEdit'
$programs = [Environment]::GetFolderPath('Programs')
Set-Location $env:TEMP
foreach ($f in (Join-Path ([Environment]::GetFolderPath('Desktop')) 'PDF 편집기.lnk'),
               (Join-Path $programs 'PDF 편집기.lnk'),
               (Join-Path $programs 'PDF 편집기 제거.lnk')) {
    Remove-Item $f -Force -ErrorAction SilentlyContinue
}
Remove-Item $dst -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'PDF 편집기를 지웠습니다. 만들어 둔 PDF 파일은 그대로 있습니다.'
Start-Sleep -Seconds 3
