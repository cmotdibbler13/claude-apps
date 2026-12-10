<#
.SYNOPSIS
  Draws Frame Notes' icon (public\icon.ico): a navy tile with a film frame in ink and an amber note pin,
  in the Six Minutes On... colours. Run it only to change the icon; the result is kept in the repository.
#>
$ErrorActionPreference = 'Stop'
$ico = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) 'public\icon.ico'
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
Write-Host "Wrote $ico"
