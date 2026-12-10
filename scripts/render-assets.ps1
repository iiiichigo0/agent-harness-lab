$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$repo = Split-Path -Parent $PSScriptRoot
$assetPath = Join-Path $repo 'assets'
New-Item -ItemType Directory -Force -Path $assetPath | Out-Null
$report = Get-Content -Raw -LiteralPath (Join-Path $repo 'examples/report.json') | ConvertFrom-Json
$draftReport = Get-Content -Raw -LiteralPath (Join-Path $repo 'examples/duplicate-draft/report.json') | ConvertFrom-Json
$artifactReport = Get-Content -Raw -LiteralPath (Join-Path $repo 'examples/artifact-proof/report.json') | ConvertFrom-Json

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

Draw-Image 'workflow.png' 1480 483 {
    param($g)
    Write-Copy $g 'WORKER / ONE SOURCE AT A TIME' 68 43 20 $amber $mono -Bold
    Write-Copy $g 'What survives a hard stop?' 66 76 52 $paper $sans -Bold

    $stages = @(
        @{ X = 69; Tag = '01 / MODEL'; Title = 'Request'; Detail = 'Send one dispatch.' }
        @{ X = 524; Tag = '02 / CONTRACT'; Title = 'Validate'; Detail = 'Check the summary format.' }
        @{ X = 979; Tag = '03 / SQLITE'; Title = 'Commit'; Detail = 'Save the accepted entry.' }
    )
    foreach ($stage in $stages) {
        $committed = $stage.Tag -eq '03 / SQLITE'
        $color = if ($committed) { $green } else { $amber }
        $fill = if ($committed) { '#223027' } else { '#28241f' }
        $edge = if ($committed) { '#4f6852' } else { '#614a3b' }
        Draw-Panel $g $stage.X 169 430 131 13 $fill $edge
        Write-Copy $g $stage.Tag ($stage.X + 22) 185 19 $color $mono -Bold
        Write-Copy $g $stage.Title ($stage.X + 21) 212 32 $paper $sans -Bold
        Write-Copy $g $stage.Detail ($stage.X + 22) 261 21 $dim
    }
    foreach ($x in @(499, 954)) {
        Draw-Rule $g ($x + 4) 235 ($x + 19) 235 '#b78267'
        Draw-Rule $g ($x + 12) 229 ($x + 19) 235 '#b78267'
        Draw-Rule $g ($x + 12) 241 ($x + 19) 235 '#b78267'
    }
    Draw-Rule $g 979 315 1409 315 '#6d9474'
    Draw-Rule $g 1194 305 1194 315 '#6d9474'
    Write-Copy $g 'REUSED AFTER RESTART' 983 328 19 $green $mono -Bold
    Write-Copy $g 'The next process reads this entry.' 982 359 21 $dim

    Draw-Panel $g 69 323 885 108 12 '#352921' '#624637'
    Write-Copy $g 'ONE EXTRA ATTEMPT' 91 340 18 $amber $mono -Bold
    Write-Copy $g 'Temporary HTTP error' 91 371 20 $paper $sans -Bold
    Write-Copy $g 'Wait and retry' 91 397 19 $dim
    Draw-Rule $g 496 355 496 415 '#695044'
    Write-Copy $g 'Invalid format' 519 371 20 $paper $sans -Bold
    Write-Copy $g 'Ask for a corrected summary' 519 397 19 $dim
}

Draw-Image 'drafts.png' 1480 429 {
    param($g)
    Write-Copy $g 'DRAFT LAB / REPLAYING A TOOL CALL' 68 38 20 $amber $mono -Bold
    Write-Copy $g 'One restart. Two drafts.' 66 72 56 $paper $sans -Bold
    Write-Copy $g 'At the moment of the crash, each worker has already created one file.' 70 143 25 $dim

    $panels = @(
        @{ X = 68; Name = 'UNKEYED REPLAY'; Count = $draftReport.unkeyed.draftsAfterRestart; Tone = $amber
           Fill = '#2e251f'; Edge = '#594135'; Detail = 'Creates a second draft.' }
        @{ X = 754; Name = 'STABLE KEY REPLAY'; Count = $draftReport.idempotent.draftsAfterRestart; Tone = $green
           Fill = '#222e25'; Edge = '#49604d'; Detail = 'Returns the existing draft.' }
    )
    foreach ($panel in $panels) {
        Draw-Panel $g $panel.X 198 658 159 14 $panel.Fill $panel.Edge
        Write-Copy $g $panel.Name ($panel.X + 24) 214 21 $panel.Tone $mono -Bold
        $countLabel = if ($panel.Count -eq 1) { '1 draft' } else { "$($panel.Count) drafts" }
        Write-Copy $g $countLabel ($panel.X + 22) 247 54 $paper $sans -Bold
        Write-Copy $g $panel.Detail ($panel.X + 25) 316 22 $dim

        for ($index = 0; $index -lt $panel.Count; $index++) {
            $x = $panel.X + 474 + 76 * $index
            Draw-Panel $g $x 236 55 74 7 $panel.Fill $panel.Tone
            Draw-Rule $g ($x + 12) 258 ($x + 42) 258 $panel.Tone
            Draw-Rule $g ($x + 12) 271 ($x + 42) 271 $panel.Tone
            Draw-Rule $g ($x + 12) 284 ($x + 32) 284 $panel.Tone
        }
    }

    Draw-Rule $g 69 378 1412 378 '#524338'
    Write-Copy $g 'CRASH POINT' 70 394 18 $amber $mono -Bold
    Write-Copy $g 'After the tool writes the draft, before SQLite records the action.' 218 391 22 $dim
}

Draw-Image 'lab-map.png' 1480 782 {
    param($g)
    $rateReport = Get-Content -Raw -LiteralPath (Join-Path $repo 'examples/rate-limit/report.json') | ConvertFrom-Json
    $repairReport = Get-Content -Raw -LiteralPath (Join-Path $repo 'examples/output-repair/report.json') | ConvertFrom-Json
    $wait = Select-String -LiteralPath (Join-Path $repo 'examples/rate-limit/recover.log') -Pattern '^WAIT.+ for (\d+) ms$'
    $seconds = [int]$wait.Matches[0].Groups[1].Value / 1000

    Write-Copy $g 'LAB MAP / RECORDED OFFLINE RUNS' 68 33 19 $amber $mono -Bold
    Write-Copy $g 'Five ways a run can fail' 65 66 56 $paper $sans -Bold
    Write-Copy $g 'Each lab changes one condition and checks the output.' 69 136 25 $dim

    $cards = @(
        @{ X = 69; Y = 191; Fault = '01  PROCESS KILL'; Name = 'Crash and resume'
           Result = "$($report.baseline.callsAfterRestart) to $($report.checkpoint.callsAfterRestart) calls after restart"
           Command = 'checkpoint' }
        @{ X = 752; Y = 191; Fault = '02  HTTP 429'; Name = 'Honor Retry-After'
           Result = "$seconds s wait, then $($rateReport.recover.savedEntries)/$($rateReport.sourceCount) sources saved"
           Command = 'rate-limit' }
        @{ X = 69; Y = 378; Fault = '03  MALFORMED REPLY'; Name = 'Repair invalid output'
           Result = "$($repairReport.recover.recoveries) correction, then $($repairReport.recover.savedEntries)/$($repairReport.sourceCount) sources saved"
           Command = 'output-repair' }
        @{ X = 752; Y = 378; Fault = '04  TOOL REPLAY'; Name = 'The duplicate draft'
           Result = "$($draftReport.unkeyed.draftsAfterRestart) drafts unkeyed, $($draftReport.idempotent.draftsAfterRestart) with a stable key"
           Command = 'duplicate-draft' }
        @{ X = 69; Y = 565; Width = 1341; Fault = '05  FALSE SUCCESS'; Name = 'Verify the output file'
           Result = 'Missing and stale outputs caught before the checkpoint'
           Command = 'artifact-proof' }
    )
    foreach ($card in $cards) {
        $width = if ($card.Width) { $card.Width } else { 658 }
        Draw-Panel $g $card.X $card.Y $width 170 14 '#241f1b' '#584337'
        Write-Copy $g $card.Fault ($card.X + 23) ($card.Y + 14) 17 $amber $mono -Bold
        Write-Copy $g $card.Name ($card.X + 22) ($card.Y + 42) 32 $paper $sans -Bold
        Write-Copy $g $card.Result ($card.X + 23) ($card.Y + 89) 22 $green $sans -Bold
        Draw-Rule $g ($card.X + 23) ($card.Y + 122) ($card.X + $width - 23) ($card.Y + 122) '#4c3b31'
        Write-Copy $g "node lab.mjs lab $($card.Command)" ($card.X + 23) ($card.Y + 135) 20 $dim $mono
    }
}

Draw-Image 'artifact-proof.png' 1480 435 {
    param($g)
    Write-Copy $g 'ARTIFACT LAB / CHECKING WHAT REACHED DISK' 68 36 19 $amber $mono -Bold
    Write-Copy $g 'The tool said success.' 65 70 56 $paper $sans -Bold
    Write-Copy $g 'The worker still has to read the file before saving completion.' 69 143 25 $dim

    $cases = $artifactReport.cases
    $panels = @(
        @{ X = 68; Title = 'TRUST THE REPLY'; Color = $amber; Fill = '#2e251f'; Edge = '#594135'
           Rows = @("Missing case   $($cases.missing.trust.artifact) file", "Stale case     $($cases.stale.trust.artifact) file")
           Footer = "$($cases.missing.trust.toolCalls) call per case" }
        @{ X = 754; Title = 'VERIFY THE FILE'; Color = $green; Fill = '#222e25'; Edge = '#49604d'
           Rows = @("Missing case   $($cases.missing.verify.artifact) file", "Stale case     $($cases.stale.verify.artifact) file")
           Footer = "$($cases.missing.verify.toolCalls) calls per case" }
    )
    foreach ($panel in $panels) {
        Draw-Panel $g $panel.X 194 658 162 14 $panel.Fill $panel.Edge
        Write-Copy $g $panel.Title ($panel.X + 23) 211 21 $panel.Color $mono -Bold
        Write-Copy $g $panel.Rows[0] ($panel.X + 23) 253 22 $paper $mono
        Write-Copy $g $panel.Rows[1] ($panel.X + 23) 286 22 $paper $mono
        Write-Copy $g $panel.Footer ($panel.X + 23) 324 18 $dim $mono
    }

    Draw-Rule $g 69 377 1412 377 '#524338'
    Write-Copy $g 'CHECKPOINT' 69 395 18 $green $mono -Bold
    Write-Copy $g 'Verified runs save completion after the current brief is on disk.' 207 391 22 $dim
}
