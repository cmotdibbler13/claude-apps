<#
.SYNOPSIS
  Adds a "Frame Notes" shortcut to the Desktop and the Start menu (or with -Remove, deletes them),
  and draws frame-notes.ico for them. install.ps1 runs this; you can run it again at any time.
  The shortcut opens Frame Notes in its own window (Frame Notes.vbs), with no console window.
  -RefreshOnly (run by the app after an update) only rewrites shortcuts that already open this copy.
#>
param([switch]$Remove, [switch]$RefreshOnly)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$name = 'Frame Notes.lnk'
$links = @((Join-Path ([Environment]::GetFolderPath('Desktop')) $name), (Join-Path ([Environment]::GetFolderPath('Programs')) $name))
if ($Remove) { foreach ($l in $links) { if (Test-Path $l) { Remove-Item $l; Write-Host "Removed $l" } }; return }
if ($RefreshOnly) {
    $shell0 = New-Object -ComObject WScript.Shell
    $links = @($links | Where-Object { (Test-Path $_) -and ($shell0.CreateShortcut($_).WorkingDirectory.TrimEnd('\') -eq $here.TrimEnd('\')) })
    if (-not $links.Count) { return }
}

# The icon: a navy tile with a film frame in ink and an amber note pin, in the Six Minutes On... colours.
$ico = Join-Path $here 'frame-notes.ico'
Add-Type -AssemblyName System.Drawing
$navy = [Drawing.ColorTranslator]::FromHtml('#091a2e'); $ink = [Drawing.ColorTranslator]::FromHtml('#eaebed'); $amber = [Drawing.ColorTranslator]::FromHtml('#e3a64a')
$pngs = foreach ($size in 16, 24, 32, 48, 256) {
    $bmp = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'; $s = [single]$size
    $g.Clear($navy)
    $w = [single][math]::Max(1.4, $s * 0.075)
    $pen = New-Object Drawing.Pen($ink, $w); $pen.LineJoin = 'Round'
    $g.DrawRectangle($pen, $s * 0.14, $s * 0.24, $s * 0.72, $s * 0.5)
    if ($size -ge 32) { for ($i = 0; $i -lt 4; $i++) { $g.FillRectangle((New-Object Drawing.SolidBrush $ink), $s * (0.2 + $i * 0.17), $s * 0.15, $s * 0.07, $s * 0.05) } }
    $r = $s * 0.13
    $g.FillEllipse((New-Object Drawing.SolidBrush $amber), $s * 0.6 - $r, $s * 0.46 - $r, 2 * $r, 2 * $r)
    $g.Dispose(); $pen.Dispose()
    $ms = New-Object IO.MemoryStream; $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
    , $ms.ToArray()
}
$out = New-Object IO.MemoryStream; $bw = New-Object IO.BinaryWriter($out)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$pngs.Count)
$offset = 6 + 16 * $pngs.Count; $sizes = 16, 24, 32, 48, 256
for ($i = 0; $i -lt $pngs.Count; $i++) {
    $sz = $sizes[$i]; $b = if ($sz -ge 256) { 0 } else { $sz }
    $bw.Write([byte]$b); $bw.Write([byte]$b); $bw.Write([byte]0); $bw.Write([byte]0)
    $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$pngs[$i].Length); $bw.Write([uint32]$offset)
    $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $bw.Write($p) }
[IO.File]::WriteAllBytes($ico, $out.ToArray()); $bw.Dispose()

$shell = New-Object -ComObject WScript.Shell
foreach ($l in $links) {
    New-Item -ItemType Directory -Force (Split-Path $l) | Out-Null
    $sc = $shell.CreateShortcut($l)
    $sc.TargetPath = Join-Path ([Environment]::GetFolderPath('System')) 'wscript.exe'
    $sc.Arguments = '"' + (Join-Path $here 'Frame Notes.vbs') + '"'
    $sc.WorkingDirectory = $here
    $sc.IconLocation = "$ico,0"
    $sc.Description = 'Watch a film, click on any frame and leave a note for Claude Code'
    $sc.Save()
    Write-Host "Shortcut: $l"
}
