<#
.SYNOPSIS
  Installs (or reinstalls) Frame Notes from GitHub. Paste this into PowerShell:
    irm https://raw.githubusercontent.com/cmotdibbler13/claude-apps/main/frame-notes/install.ps1 | iex
  It downloads the app into %LOCALAPPDATA%\Programs\Frame Notes, checks for Node.js (offering to
  install it with winget), and adds Desktop and Start menu shortcuts. Later versions come through the
  app's own Update button. Notes are never stored in the app folder, so reinstalling is always safe.
#>
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$repo = 'cmotdibbler13/claude-apps'; $branch = 'main'; $folder = 'frame-notes'
$dest = if ($env:FRAME_NOTES_DIR) { $env:FRAME_NOTES_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\Frame Notes' }
$headers = @{ 'User-Agent' = 'frame-notes-installer' }

Write-Host "Installing Frame Notes into $dest" -ForegroundColor Yellow

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Frame Notes needs Node.js, which is not installed on this computer.'
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        $a = Read-Host 'Install Node.js (LTS) now with winget? (Y/N)'
        if ($a -match '^[Yy]') { winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements }
        else { Write-Host 'Install Node.js LTS from https://nodejs.org, then run this again.'; return }
    } else { Write-Host 'Install Node.js LTS from https://nodejs.org, then run this again.'; return }
}

function Get-Files([string]$path) {
    # Store the list first: Windows PowerShell 5.1 hands a directly-looped result over as one lump.
    $items = Invoke-RestMethod -Headers $headers "https://api.github.com/repos/$repo/contents/$path`?ref=$branch"
    foreach ($it in $items) {
        if ($it.type -eq 'dir') { Get-Files $it.path } elseif ($it.type -eq 'file') { $it }
    }
}
$stage = Join-Path ([IO.Path]::GetTempPath()) ('frame-notes-install-' + [Guid]::NewGuid().ToString('N'))
try {
    foreach ($f in Get-Files $folder) {
        $rel = $f.path.Substring($folder.Length + 1)
        $to = Join-Path $stage $rel
        New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
        Invoke-WebRequest -UseBasicParsing -Headers $headers -Uri $f.download_url -OutFile $to
        # Windows batch files need Windows line endings (GitHub stores them with Unix ones).
        if ($to -like '*.cmd' -or $to -like '*.vbs') { [IO.File]::WriteAllText($to, ([IO.File]::ReadAllText($to) -replace "`r?`n", "`r`n")) }
    }
    if (-not (Test-Path (Join-Path $stage 'VERSION'))) { throw 'The download looks incomplete; nothing was installed.' }
    New-Item -ItemType Directory -Force $dest | Out-Null
    Copy-Item -Path (Join-Path $stage '*') -Destination $dest -Recurse -Force
} finally { Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue }

& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dest 'Install-Shortcuts.ps1')
$v = (Get-Content (Join-Path $dest 'VERSION') -Raw).Trim()
Write-Host "Frame Notes $v is installed. Open it from the Frame Notes shortcut on your Desktop or in the Start menu." -ForegroundColor Green
