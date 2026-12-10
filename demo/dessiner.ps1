# Dessine de petits paysages JPEG pour la demonstration (aucune vraie photo).
param([Parameter(Mandatory)][string]$Dossier)
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $Dossier | Out-Null
$ciels = @('#f2a65a', '#6fa8dc', '#c97b84', '#8e9dcc', '#e8c468', '#4f7c8a')
$sols = @('#3d5a40', '#5b4636', '#2f3e46', '#6b705c', '#344e41', '#4a3f35')

function New-Brosse($couleur) { New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($couleur)) }

for ($scene = 0; $scene -lt 6; $scene++) {
    $alea = New-Object System.Random (100 + $scene)
    $image = New-Object System.Drawing.Bitmap 1200, 800
    $g = [System.Drawing.Graphics]::FromImage($image)
    $g.Clear([System.Drawing.ColorTranslator]::FromHtml($ciels[$scene]))
    $g.FillEllipse((New-Brosse '#fff3d6'), $alea.Next(150, 900), $alea.Next(60, 220), 140, 140)
    $points = New-Object 'System.Collections.Generic.List[System.Drawing.Point]'
    $points.Add((New-Object System.Drawing.Point 0, 800))
    for ($x = 0; $x -le 1200; $x += 100) { $points.Add((New-Object System.Drawing.Point $x, $alea.Next(380, 600))) }
    $points.Add((New-Object System.Drawing.Point 1200, 800))
    $g.FillPolygon((New-Brosse $sols[$scene]), $points.ToArray())
    $trait = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml('#1c1b19')), 3
    for ($i = 0; $i -lt 220; $i++) {
        $x = $alea.Next(0, 1200); $y = $alea.Next(600, 800)
        $g.DrawLine($trait, $x, $y, $x + $alea.Next(-14, 14), $y - $alea.Next(15, 60))
    }
    $g.Dispose()
    $image.Save((Join-Path $Dossier "scene$scene-nette.jpg"), [System.Drawing.Imaging.ImageFormat]::Jpeg)

    $petit = New-Object System.Drawing.Bitmap $image, 150, 100
    $flou = New-Object System.Drawing.Bitmap $petit, 1200, 800
    $flou.Save((Join-Path $Dossier "scene$scene-floue.jpg"), [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $petit.Dispose(); $flou.Dispose(); $image.Dispose()
}
