' Frame Notes: opens the app in its own window with no console window.
' The Desktop and Start menu shortcuts run this. A folder or video dropped on the shortcut opens straight away.
Set sh = CreateObject("WScript.Shell")
here = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
If sh.Run("cmd /c where node", 0, True) <> 0 Then
  MsgBox "Frame Notes needs Node.js." & vbCrLf & vbCrLf & "Install the LTS version from https://nodejs.org, then open Frame Notes again.", vbExclamation, "Frame Notes"
  WScript.Quit 1
End If
target = ""
If WScript.Arguments.Count > 0 Then target = WScript.Arguments(0)
sh.Run "cmd /c """"" & here & "\app.cmd"" """ & target & """""", 0, False
