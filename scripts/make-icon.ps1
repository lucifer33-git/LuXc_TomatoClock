# Generate app icon: 512x512 PNG (Electron window icon; electron-builder converts to ico)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root "resources"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$size = 512
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)

# Tomato body
$bodyBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#DF5448"))
$g.FillEllipse($bodyBrush, 62, 96, 388, 348)

# Soft highlight on top-left
$highlight = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46, 255, 255, 255))
$g.FillEllipse($highlight, 132, 158, 132, 92)

# Stem
$stemBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#2F8F65"))
$g.FillEllipse($stemBrush, 246, 26, 20, 96)

# Five leaves rotated around the center
$leafBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#2F8F65"))
for ($i = 0; $i -lt 5; $i++) {
    $state = $g.Save()
    $g.TranslateTransform(256, 140)
    $g.RotateTransform($i * 72)
    $g.FillEllipse($leafBrush, -21, -80, 42, 88)
    $g.Restore($state)
}

# Leaf center
$centerBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#257A55"))
$g.FillEllipse($centerBrush, 232, 116, 48, 48)

$g.Dispose()
$bmp.Save((Join-Path $outDir "icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

Write-Output "icon generated: $(Join-Path $outDir 'icon.png')"
