# Dessine l'icone (un diaphragme ambre sur fond sombre) et l'enregistre en .ico.
Add-Type -AssemblyName System.Drawing
$image = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($image)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::Transparent)

$fond = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 56
$fond.AddArc(8, 8, $r, $r, 180, 90)
$fond.AddArc(248 - $r, 8, $r, $r, 270, 90)
$fond.AddArc(248 - $r, 248 - $r, $r, $r, 0, 90)
$fond.AddArc(8, 248 - $r, $r, $r, 90, 90)
$fond.CloseFigure()
$sombre = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#222222'))
$ambre = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#e8a33d'))
$g.FillPath($sombre, $fond)
$g.FillEllipse($ambre, 40, 40, 176, 176)

function Point-Cercle($angle, $rayon) {
    $a = $angle * [Math]::PI / 180
    New-Object System.Drawing.PointF ([single](128 + $rayon * [Math]::Cos($a))), ([single](128 + $rayon * [Math]::Sin($a)))
}
$trait = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml('#222222')), 9
$sommets = @()
for ($i = 0; $i -lt 6; $i++) { $sommets += Point-Cercle (60 * $i) 38 }
$g.FillPolygon($sombre, [System.Drawing.PointF[]]$sommets)
for ($i = 0; $i -lt 6; $i++) { $g.DrawLine($trait, $sommets[$i], (Point-Cercle (60 * $i - 55) 90)) }
$g.Dispose()

$png = New-Object System.IO.MemoryStream
$image.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$octets = $png.ToArray()
$ico = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $ico
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$octets.Length); $w.Write([uint32]22)
$w.Write($octets)
[System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'icon.ico'), $ico.ToArray())
$image.Save((Join-Path $PSScriptRoot 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$image.Dispose()
