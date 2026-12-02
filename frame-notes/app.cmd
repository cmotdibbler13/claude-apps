@echo off
rem Frame Notes app mode: started hidden by "Frame Notes.vbs" (the Desktop and Start menu shortcut).
rem Runs the engine with no console window; it opens its own app window and stops when that window closes.
setlocal
set "HERE=%~dp0"
set "SESSION=%TEMP%\frame-notes-%RANDOM%%RANDOM%.json"
set "OPEN="
:run
node "%HERE%server.mjs" "%~1" --app --port-file "%SESSION%" %OPEN%
rem Exit code 3: Frame Notes updated itself, so start the new version (the open window reloads by itself).
if errorlevel 3 if not errorlevel 4 (
  set "OPEN=--no-open"
  goto run
)
del "%SESSION%" >nul 2>nul
