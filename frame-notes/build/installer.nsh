; Frame Notes 1.2 and earlier were loose script files in "Programs\Frame Notes", started through Edge.
; The program installs into "Programs\frame-notes", so clear the old files away: one Frame Notes, not two.
; Only the files 1.2 put there are deleted, and the folder itself only if that leaves it empty.
!macro customInstall
  StrCpy $R8 "$LOCALAPPDATA\Programs\Frame Notes"
  ${If} ${FileExists} "$R8\Frame Notes.vbs"
    Delete "$R8\Frame Notes.vbs"
    Delete "$R8\Frame Notes.cmd"
    Delete "$R8\app.cmd"
    Delete "$R8\server.mjs"
    Delete "$R8\updater.mjs"
    Delete "$R8\package.json"
    Delete "$R8\VERSION"
    Delete "$R8\README.md"
    Delete "$R8\install.ps1"
    Delete "$R8\Install-Shortcuts.ps1"
    Delete "$R8\pick-folder.ps1"
    Delete "$R8\frame-notes.ico"
    Delete "$R8\.setup-done"
    Delete "$R8\.gitattributes"
    Delete "$R8\.gitignore"
    Delete "$R8\public\index.html"
    RMDir "$R8\public"
    Delete "$R8\tests\server.test.mjs"
    RMDir "$R8\tests"
    RMDir "$R8"
  ${EndIf}
!macroend
