<#
.SYNOPSIS
    Installs (or updates) PC Monitor into C:\Program Files\PC Monitor.

.DESCRIPTION
    Builds the app from this source code, copies it into Program Files, and adds a Start Menu shortcut.
    Run it again after any change to the app. It asks for administrator approval once.
    The copy it makes carries its own .NET runtime, the same as the installer download, so the two can
    be used over each other. It does not install the PawnIO sensor driver; it tells you if that is missing.
#>
param(
    # Don't wait for Enter at the end (used when another script runs this one).
    [switch]$NoPause
)

$ErrorActionPreference = 'Stop'

$appName    = 'PC Monitor'
$installDir = Join-Path $env:ProgramFiles $appName
$exe        = Join-Path $installDir 'PcMonitor.exe'
$project    = Join-Path (Split-Path -Parent $PSScriptRoot) 'src\PcMonitor.App'
$shortcut   = Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs\$appName.lnk"

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    (New-Object Security.Principal.WindowsPrincipal $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Stop-WithMessage([string]$message) {
    Write-Host ''
    Write-Host $message -ForegroundColor Red
    if (-not $NoPause) { [void](Read-Host 'Press Enter to close') }
    exit 1
}

# Writing to Program Files needs administrator rights: ask once, in a new window.
if (-not (Test-Administrator)) {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    if ($NoPause) { $arguments += '-NoPause' }
    try {
        Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments
    }
    catch {
        Write-Host 'Not installed: the administrator approval was declined.' -ForegroundColor Yellow
        if (-not $NoPause) { [void](Read-Host 'Press Enter to close') }
        exit 1
    }
    exit 0
}

Write-Host "Installing $appName..." -ForegroundColor Cyan

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'The .NET SDK was not found. Install it with:  winget install Microsoft.DotNet.SDK.10'
}

# 1. Build into a temporary folder first, so a failed build leaves the installed copy untouched.
$staging = Join-Path ([IO.Path]::GetTempPath()) ("PcMonitor-install-" + [Guid]::NewGuid().ToString('N'))
$wasRunning = $false
$failure = $null
try {
    Write-Host 'Building...'
    & dotnet publish $project -c Release -r win-x64 --self-contained true -o $staging --nologo -v quiet
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $staging 'PcMonitor.exe'))) {
        throw 'The build failed, so nothing was changed.'
    }

    # 2. Stop the running copy, if there is one, so its files can be replaced.
    $wasRunning = [bool](Get-Process -Name PcMonitor -ErrorAction SilentlyContinue)
    if ($wasRunning) {
        Write-Host 'Stopping the running copy...'
        Get-Process -Name PcMonitor -ErrorAction SilentlyContinue | Stop-Process -Force
        Get-Process -Name PcMonitor -ErrorAction SilentlyContinue | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    }

    # 3. Copy into Program Files. Nothing already there is deleted.
    #    Windows can keep a program's files locked for a moment after it has stopped,
    #    so a refused copy is tried again for up to half a minute before giving up.
    Write-Host "Copying to $installDir..."
    New-Item -ItemType Directory -Path $installDir -Force | Out-Null
    for ($try = 1; ; $try++) {
        try {
            Copy-Item -Path (Join-Path $staging '*') -Destination $installDir -Recurse -Force -ErrorAction Stop
            if ($try -gt 1) { Write-Host "  Copied on try $try." }
            break
        }
        catch {
            if ($try -ge 15) { throw }
            if ($try -eq 1) { Write-Host '  The old copy has not let go of its files yet; waiting...' }
            Get-Process -Name PcMonitor -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 2
        }
    }

    # 4. Start Menu shortcut for everyone who uses this PC.
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($shortcut)
    $link.TargetPath = $exe
    $link.WorkingDirectory = $installDir
    $link.Description = 'Temperatures of the processor, graphics card, motherboard and drives'
    $link.Save()

    # 5. If "Start with Windows" is switched on, point it at the installed copy.
    $task = Get-ScheduledTask -TaskName $appName -TaskPath '\' -ErrorAction SilentlyContinue
    if ($task) {
        $xml = [xml](Export-ScheduledTask -TaskName $appName -TaskPath '\')
        if ($xml.Task.Actions.Exec.Command -eq $exe) {
            Write-Host 'Start with Windows: still on.'
        }
        else {
            # "$exe" in quotes: PowerShell refuses to put a path made by Join-Path into XML as it is.
            $xml.Task.Actions.Exec.Command = "$exe"
            Register-ScheduledTask -TaskName $appName -TaskPath '\' -Xml $xml.OuterXml -Force | Out-Null
            Write-Host 'Start with Windows: still on, now using the installed copy.'
        }
    }
}
catch {
    $failure = $_
}
finally {
    if (Test-Path $staging) { Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue }
}

if ($failure) {
    Write-Host ''
    Write-Host 'The install did not finish:' -ForegroundColor Red
    Write-Host "  $($failure.Exception.Message)" -ForegroundColor Red
    Write-Host 'Close PC Monitor if it is open (right-click its tray icon, Exit) and run this again.'
    if ($wasRunning -and (Test-Path $exe)) {
        Write-Host 'Starting PC Monitor again in the tray...'
        try { Start-Process -FilePath $exe -ArgumentList '--tray' } catch { Write-Host 'It could not be restarted; open it from the Start Menu.' -ForegroundColor Yellow }
    }
    if (-not $NoPause) { [void](Read-Host 'Press Enter to close') }
    exit 1
}

# 6. The sensor driver. Without it the app still opens, but with fewer readings.
if (-not (Get-Service -Name PawnIO -ErrorAction SilentlyContinue)) {
    Write-Host ''
    Write-Host 'The PawnIO sensor driver is not installed, so motherboard and processor readings will be missing.' -ForegroundColor Yellow
    Write-Host 'Install it with:  winget install namazso.PawnIO' -ForegroundColor Yellow
}

$version = (Get-Item $exe).VersionInfo.ProductVersion
Write-Host ''
Write-Host "$appName $version is installed in $installDir" -ForegroundColor Green
Write-Host 'Open it from the Start Menu: PC Monitor.'

if ($wasRunning) {
    Write-Host 'Starting it again in the tray...'
    Start-Process -FilePath $exe -ArgumentList '--tray'
}

if (-not $NoPause) { [void](Read-Host 'Press Enter to close') }
