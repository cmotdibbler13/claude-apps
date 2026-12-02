@echo off
setlocal
rem Frame Notes: double-click to choose a folder, or drag a folder or video onto this file.
set "HERE=%~dp0"
set "TARGET=%~1"
if "%TARGET%"=="" for /f "usebackq delims=" %%F in (`powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Choose a film folder (or any folder with videos in it)'; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }"`) do set "TARGET=%%F"
if "%TARGET%"=="" exit /b 0
where node >nul 2>nul
if errorlevel 1 (
  echo Frame Notes needs Node.js. Install the LTS version from https://nodejs.org and try again.
  pause
  exit /b 1
)
title Frame Notes
node "%HERE%server.mjs" "%TARGET%"
pause
