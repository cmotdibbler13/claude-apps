# Shows a folder picker for Frame Notes, starting at the last folder used, and prints the choice.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
$store = Join-Path $env:LOCALAPPDATA 'FrameNotes'
$last = Join-Path $store 'last-folder.txt'
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Choose a film folder (or any folder with videos in it)'
$d.ShowNewFolderButton = $false
if (Test-Path $last) { $p = (Get-Content $last -Raw).Trim(); if ($p -and (Test-Path $p)) { $d.SelectedPath = $p } }
$top = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
if ($d.ShowDialog($top) -eq 'OK') {
    New-Item -ItemType Directory -Force $store | Out-Null
    Set-Content -Path $last -Value $d.SelectedPath -Encoding UTF8
    $d.SelectedPath
}
