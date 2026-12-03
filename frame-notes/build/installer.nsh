; Frame Notes 1.2 and earlier were loose script files in this same folder, started through Edge.
; Clear them away so only the program is left. (None of these names is used by the program itself.)
!macro customInstall
  Delete "$INSTDIR\Frame Notes.vbs"
  Delete "$INSTDIR\Frame Notes.cmd"
  Delete "$INSTDIR\app.cmd"
  Delete "$INSTDIR\server.mjs"
  Delete "$INSTDIR\updater.mjs"
  Delete "$INSTDIR\package.json"
  Delete "$INSTDIR\VERSION"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\install.ps1"
  Delete "$INSTDIR\Install-Shortcuts.ps1"
  Delete "$INSTDIR\pick-folder.ps1"
  Delete "$INSTDIR\frame-notes.ico"
  Delete "$INSTDIR\.setup-done"
  Delete "$INSTDIR\.gitattributes"
  Delete "$INSTDIR\.gitignore"
  RMDir /r "$INSTDIR\public"
  RMDir /r "$INSTDIR\tests"
!macroend
