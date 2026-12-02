@echo off
setlocal
rem Frame Notes: double-click to choose a folder, or drag a folder or video onto this file.
set "HERE=%~dp0"
set "TARGET=%~1"
if "%TARGET%"=="" for /f "usebackq delims=" %%F in (`powershell -NoProfile -STA -ExecutionPolicy Bypass -File "%HERE%pick-folder.ps1"`) do set "TARGET=%%F"
if "%TARGET%"=="" exit /b 0
where node >nul 2>nul
if errorlevel 1 (
  echo Frame Notes needs Node.js. Install the LTS version from https://nodejs.org and try again.
  pause
  exit /b 1
)
title Frame Notes
set "PORTFILE=%TEMP%\frame-notes-%RANDOM%%RANDOM%.port"
set "OPEN="
:run
node "%HERE%server.mjs" "%TARGET%" --port-file "%PORTFILE%" %OPEN%
rem Exit code 3: Frame Notes updated itself, so start the new version (the open page reloads by itself).
if errorlevel 3 if not errorlevel 4 (
  set "OPEN=--no-open"
  goto run
)
del "%PORTFILE%" >nul 2>nul
pause
