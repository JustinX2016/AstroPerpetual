param(
    [string]$SourceRepo = "C:\Users\Hi\AstroOracle"
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$SrcGno = Join-Path $SourceRepo "gno"
$DstGno = Join-Path $RepoRoot "gno"

if (-not (Test-Path $SrcGno)) {
    throw "Source AstroOracle gno directory not found: $SrcGno"
}

$Packages = @(
    "p\astrooracle\types_v2",
    "p\astrooracle\verifier_v2",
    "p\astrooracle\ringbuf_v2",
    "p\astrooracle\gnoswap_twap",
    "r\astrooracle\oracle_v2"
)

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

foreach ($rel in $Packages) {
    $srcDir = Join-Path $SrcGno $rel
    $dstDir = Join-Path $DstGno $rel
    if (-not (Test-Path $srcDir)) {
        throw "Missing upstream package directory: $srcDir"
    }
    if (Test-Path $dstDir) {
        Remove-Item -Recurse -Force $dstDir
    }
    New-Item -ItemType Directory -Force -Path $dstDir | Out-Null

    Get-ChildItem -Path $srcDir -File | Where-Object {
        $_.Name -eq "gnomod.toml" -or ($_.Extension -eq ".gno" -and $_.Name -notlike "*_test.gno" -and $_.Name -notlike "*_filetest.gno")
    } | ForEach-Object {
        $content = Get-Content -Raw -Path $_.FullName
        [System.IO.File]::WriteAllText((Join-Path $dstDir $_.Name), $content, $utf8NoBom)
    }
    Write-Host "Synced $rel" -ForegroundColor Cyan
}

# Sync gno.land/p/nt/avl/v0 from GNOROOT/examples (preferring gno@v1.8.1 in GOMODCACHE when GNOROOT unset) for offline gno test resolution (not deployed to Onyx).
$gnoRoot = $env:GNOROOT
if ([string]::IsNullOrWhiteSpace($gnoRoot)) {
    try {
        $goModCache = (& go env GOMODCACHE 2>$null | Out-String).Trim()
        if ($goModCache) {
            $v181Cand = Join-Path $goModCache "github.com\gnolang\gno@v1.8.1"
            if (Test-Path (Join-Path $v181Cand "examples\gno.land\p\nt\avl\v0")) {
                $gnoRoot = $v181Cand
            }
        }
    } catch {}
}
if ([string]::IsNullOrWhiteSpace($gnoRoot)) {
    try {
        $gnoRoot = (& gno env GNOROOT 2>$null | Out-String).Trim().Trim('"').Replace('\\', '\')
    } catch {}
}
if ([string]::IsNullOrWhiteSpace($gnoRoot) -or -not (Test-Path (Join-Path $gnoRoot "examples"))) {
    $gnoCmd = Get-Command gno -ErrorAction SilentlyContinue
    if ($gnoCmd) {
        $binDir = Split-Path -Parent $gnoCmd.Source
        foreach ($cand in @($binDir, (Join-Path $binDir "gno"))) {
            if (Test-Path (Join-Path $cand "examples")) {
                $gnoRoot = $cand
                break
            }
        }
    }
}
if (-not [string]::IsNullOrWhiteSpace($gnoRoot)) {
    $avlSrc = Join-Path $gnoRoot "examples\gno.land\p\nt\avl\v0"
    $avlDst = Join-Path $DstGno "p\nt\avl\v0"
    if (Test-Path $avlSrc) {
        if (Test-Path $avlDst) { Remove-Item -Recurse -Force $avlDst }
        New-Item -ItemType Directory -Force -Path $avlDst | Out-Null
        Get-ChildItem -Path $avlSrc -File | Where-Object {
            $_.Name -eq "gnomod.toml" -or ($_.Extension -eq ".gno" -and $_.Name -notlike "*_test.gno" -and $_.Name -notlike "*_filetest.gno")
        } | ForEach-Object {
            $content = Get-Content -Raw -Path $_.FullName
            [System.IO.File]::WriteAllText((Join-Path $avlDst $_.Name), $content, $utf8NoBom)
        }
        Write-Host "Synced p\nt\avl\v0 (local test mirror from $avlSrc)" -ForegroundColor Cyan
    }
}

Write-Host "AstroOracle v2 upstream mirror synced to $DstGno" -ForegroundColor Green
