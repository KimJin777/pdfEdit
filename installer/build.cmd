@echo off
rem Build dist\pdfEdit-setup.exe: zip the app files, embed the zip, compile installer\Setup.cs
setlocal
cd /d "%~dp0.."
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist dist mkdir dist
if exist dist\app.zip del dist\app.zip
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; $root=(Get-Location).Path; $z=[IO.Compression.ZipFile]::Open((Join-Path $root 'dist\app.zip'),'Create'); $files=@('index.html','app.js','style.css','changelog.js','README.md','LICENSE' | ForEach-Object { Get-Item $_ }) + @(Get-ChildItem vendor -Recurse -File); foreach($f in $files){ $name=$f.FullName.Substring($root.Length+1).Replace('\','/'); [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z,$f.FullName,$name) }; $z.Dispose()"
if errorlevel 1 exit /b 1
"%CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /out:dist\pdfEdit-setup.exe /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /resource:dist\app.zip,app.zip installer\Setup.cs
if errorlevel 1 exit /b 1
echo Built dist\pdfEdit-setup.exe
