$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$repo = Split-Path -Parent $PSScriptRoot
$assetPath = Join-Path $repo 'assets'
New-Item -ItemType Directory -Force -Path $assetPath | Out-Null
$report = Get-Content -Raw -LiteralPath (Join-Path $repo 'examples/report.json') | ConvertFrom-Json

$paper = '#f6eee4'
$dim = '#bdb1a4'
$amber = '#f49871'
$green = '#add6a9'
$mono = 'Consolas'
$sans = 'Segoe UI'

function New-Color([string]$Hex) {
    [System.Drawing.ColorTranslator]::FromHtml($Hex)
}

function New-RoundedPath([float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Radius) {
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = $Radius * 2
    $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
    $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
    $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    $path
}

function Draw-Panel($G, [float]$X, [float]$Y, [float]$W, [float]$H, [float]$R, [string]$Fill, [string]$Edge) {
    $path = New-RoundedPath $X $Y $W $H $R
    $brush = [System.Drawing.SolidBrush]::new((New-Color $Fill))
    $pen = [System.Drawing.Pen]::new((New-Color $Edge), 1)
    try {
        $G.FillPath($brush, $path)
        $G.DrawPath($pen, $path)
    } finally {
        $path.Dispose()
        $brush.Dispose()
        $pen.Dispose()
    }
}

function Write-Copy($G, [string]$Value, [float]$X, [float]$Y, [float]$Size, [string]$Fill,
                    [string]$Family = 'Segoe UI', [switch]$Bold) {
    $style = if ($Bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
    $font = [System.Drawing.Font]::new($Family, $Size, $style, [System.Drawing.GraphicsUnit]::Pixel)
    $brush = [System.Drawing.SolidBrush]::new((New-Color $Fill))
    $format = [System.Drawing.StringFormat]::GenericTypographic
    try {
        $G.DrawString($Value, $font, $brush, [System.Drawing.PointF]::new($X, $Y), $format)
    } finally {
        $font.Dispose()
        $brush.Dispose()
        $format.Dispose()
    }
}

function Draw-Rule($G, [float]$X, [float]$Y, [float]$X2, [float]$Y2, [string]$Color) {
    $pen = [System.Drawing.Pen]::new((New-Color $Color), 1)
    try { $G.DrawLine($pen, $X, $Y, $X2, $Y2) } finally { $pen.Dispose() }
}

function Draw-Backdrop($G, [int]$Width, [int]$Height) {
    $area = [System.Drawing.Rectangle]::new(0, 0, $Width, $Height)
    $gradient = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $area, (New-Color '#24201d'), (New-Color '#171817'), 28
    )
    $dot = [System.Drawing.SolidBrush]::new((New-Color '#40352e'))
    try {
        $G.FillRectangle($gradient, $area)
        for ($y = 20; $y -lt $Height; $y += 23) {
            for ($x = 18; $x -lt $Width; $x += 23) {
                $G.FillEllipse($dot, $x, $y, 1.3, 1.3)
            }
        }
    } finally {
        $gradient.Dispose()
        $dot.Dispose()
    }
}

function Draw-Image([string]$Name, [int]$Width, [int]$Height, [scriptblock]$Paint) {
    $bitmap = [System.Drawing.Bitmap]::new($Width, $Height)
    $g = [System.Drawing.Graphics]::FromImage($bitmap)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    try {
        Draw-Backdrop $g $Width $Height
        & $Paint $g
        $bitmap.Save((Join-Path $assetPath $Name), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $g.Dispose()
        $bitmap.Dispose()
    }
}

Draw-Image 'hero.png' 1480 544 {
    param($g)
    Draw-Panel $g 68 52 390 34 16 '#352921' '#594032'
    Write-Copy $g 'FIELD TESTS FOR AI WORKFLOWS' 88 60 17 $amber $mono -Bold

    Write-Copy $g 'Agent' 68 93 105 $paper $sans -Bold
    Write-Copy $g 'Harness' 68 194 105 $paper $sans -Bold
    Write-Copy $g 'Lab' 474 194 105 $amber $sans -Bold
    Write-Copy $g 'Break a workflow. Recover the run.' 73 325 32 $paper $sans -Bold
    Write-Copy $g 'Runnable labs with traces and verified output.' 74 372 22 $dim

    $labs = @(Get-ChildItem -LiteralPath (Join-Path $repo 'labs') -Filter '*.md').Count
    $cards = @(
        @{ X = 73; W = 151; Value = [string]$labs; Label = 'RUNNABLE LABS' }
        @{ X = 238; W = 157; Value = [string]$report.sourceCount; Label = 'FIXTURE SOURCES' }
        @{ X = 409; W = 151; Value = '0'; Label = 'API KEYS' }
    )
    foreach ($card in $cards) {
        Draw-Panel $g $card.X 431 $card.W 64 10 '#2e2621' '#554135'
        Write-Copy $g $card.Value ($card.X + 16) 439 29 $amber $mono -Bold
        Write-Copy $g $card.Label ($card.X + 16) 472 13 $dim $mono
    }

    Draw-Panel $g 841 101 558 353 20 '#2b2420' '#524035'
    Draw-Panel $g 825 116 558 353 20 '#211d1b' '#675043'
    Draw-Panel $g 804 132 558 353 19 '#121412' '#58483c'
    Write-Copy $g 'recovery.trace' 831 152 19 $paper $mono -Bold
    Write-Copy $g 'CHECKPOINT / OFFLINE' 1127 154 16 $dim $mono
    Draw-Rule $g 828 189 1338 189 '#43372f'

    Write-Copy $g '$ node lab.mjs lab checkpoint' 831 207 22 $paper $mono -Bold
    $stopLog = Get-Content -LiteralPath (Join-Path $repo 'examples/checkpoint-interrupted.log')
    $restartLog = Get-Content -LiteralPath (Join-Path $repo 'examples/checkpoint-restart.log')
    $trace = @($stopLog | Where-Object { $_ -like 'KILL*' })
    $trace += @($restartLog | Where-Object { $_ -like 'REUSE*' } | Select-Object -First 3)
    for ($index = 0; $index -lt $trace.Count; $index++) {
        $tint = if ($index -eq 0) { $amber } else { $green }
        Write-Copy $g $trace[$index] 833 (264 + 34 * $index) 22 $tint $mono
    }

    Draw-Rule $g 828 413 1338 413 '#43372f'
    Draw-Panel $g 832 433 68 30 8 '#243629' '#435b42'
    Write-Copy $g 'PASS' 847 438 17 $green $mono -Bold
    $footer = "$($report.sourceCount)/$($report.sourceCount) sources verified"
    Write-Copy $g $footer 917 438 18 $paper $mono
}

Draw-Image 'recovery.png' 1480 420 {
    param($g)
    Write-Copy $g 'CRASH LAB / AFTER RESTART' 68 42 20 $amber $mono -Bold
    Write-Copy $g 'Three sources were already done.' 66 75 52 $paper $sans -Bold
    Write-Copy $g 'The two workers restart against the same six dispatches.' 70 146 25 $dim

    $rows = @(
        @{ Y = 202; Name = 'In-memory baseline'; Stats = $report.baseline }
        @{ Y = 282; Name = 'SQLite checkpoint'; Stats = $report.checkpoint }
    )
    foreach ($row in $rows) {
        Write-Copy $g $row.Name 69 ($row.Y + 19) 26 $paper $sans -Bold
        for ($index = 0; $index -lt $report.sourceCount; $index++) {
            $reused = $index -lt $row.Stats.reusedAfterRestart
            $label = if ($reused) { 'REUSE' } else { 'CALL' }
            $tint = if ($reused) { $green } else { $amber }
            $fill = if ($reused) { '#26362a' } else { '#34271f' }
            $edge = if ($reused) { '#475c47' } else { '#634737' }
            $x = 421 + $index * 136
            Draw-Panel $g $x $row.Y 119 58 10 $fill $edge
            Write-Copy $g ('{0:00}' -f ($index + 1)) ($x + 13) ($row.Y + 8) 17 $dim $mono
            Write-Copy $g $label ($x + 13) ($row.Y + 29) 19 $tint $mono -Bold
        }
        Write-Copy $g ([string]$row.Stats.callsAfterRestart + ' calls') 1252 ($row.Y + 17) 24 $paper $mono -Bold
    }

    Draw-Rule $g 69 363 1415 363 '#524338'
    Write-Copy $g 'MATCHED' 70 382 18 $green $mono -Bold
    Write-Copy $g 'Both workers published the same verified digest.' 174 379 22 $dim
}
