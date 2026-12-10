<#
.SYNOPSIS
  Installs (or reinstalls) Frame Notes for Windows. Paste this into PowerShell:
    irm https://raw.githubusercontent.com/cmotdibbler13/claude-apps/main/frame-notes/install.ps1 | iex
  It downloads the newest Frame Notes installer from this repository's releases and runs it.
  You can also download Frame-Notes-Setup-<version>.exe from the releases page yourself and double-click it.
  Notes are never stored with the program, so reinstalling is always safe.
#>
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$repo = 'cmotdibbler13/claude-apps'
$headers = @{ 'User-Agent' = 'frame-notes-installer' }

# Store the list first: Windows PowerShell 5.1 hands a directly-looped result over as one lump.
$releases = Invoke-RestMethod -Headers $headers "https://api.github.com/repos/$repo/releases?per_page=50"
$best = $null
foreach ($r in $releases) {
    if ($r.draft -or $r.prerelease -or $r.tag_name -notmatch '^frame-notes-v(\d+(\.\d+){1,3})$') { continue }
    $ver = $Matches[1]
    $asset = $r.assets | Where-Object { $_.name -eq "Frame-Notes-Setup-$ver.exe" } | Select-Object -First 1
    if ($asset -and (-not $best -or ([version]$ver -gt [version]$best.Version))) { $best = @{ Version = $ver; Asset = $asset } }
}
if (-not $best) { throw 'No Frame Notes installer has been published yet.' }

$file = Join-Path ([IO.Path]::GetTempPath()) $best.Asset.name
Write-Host "Downloading Frame Notes $($best.Version) (about $([math]::Round($best.Asset.size / 1MB)) MB)..." -ForegroundColor Yellow
Invoke-WebRequest -UseBasicParsing -Headers $headers -Uri $best.Asset.browser_download_url -OutFile $file
if ((Get-Item $file).Length -ne $best.Asset.size) { Remove-Item $file; throw 'The download was incomplete. Run this again.' }
Start-Process -FilePath $file -Wait
Remove-Item $file -ErrorAction SilentlyContinue
Write-Host "Frame Notes $($best.Version) is installed. Open it from the Frame Notes shortcut on your Desktop or in the Start menu." -ForegroundColor Green
