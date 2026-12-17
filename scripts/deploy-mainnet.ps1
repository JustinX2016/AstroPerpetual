<#
.SYNOPSIS
    Stages, tests, simulates, and deploys AstroPerp v3 packages & realms to Gno.land Mainnet (gnoland-1).
.DESCRIPTION
    1. Runs pre-flight gno test on ./p/astroperp/... ./r/astroperp/... unless -SkipTests is passed.
    2. Stages the 8 AstroPerp packages under gno.land/{p,r}/$Namespace/$Prefix/ and rewrites
       AstroOracle imports to gno.land/{p,r}/$Namespace/$OraclePrefix/.
    3. Disables the public aUSDC faucet by default (-DisableAusdcFaucet:$true) so mainnet aUSDC
       starts with faucetEnabled = false.
    4. Supports -StageOnly, -SimulateOnly (-simulate only), and -ChainID gnoland-1 inert parking.
#>
param(
    [string]$Namespace = "nym-astro000",
    [string]$Prefix = "astroperp_v2",
    [string]$BasePrefix = "",
    [string]$StablecoinRealm = "",
    [string]$StablecoinSymbol = "",
    [string]$StablecoinSourceRoot = "",
    [string]$OracleNamespace = "",
    [string]$OraclePrefix = "astrooracle",
    [string]$ChainID = "gnoland-1",
    [string]$Remote = "https://rpc.gno.land:443",
    [string]$GasFee = "150000ugnot",
    [string]$GasWanted = "120000000",
    [string]$VaultGasFee = "350000ugnot",
    [string]$VaultGasWanted = "260000000",
    [string]$EngineGasFee = "600000ugnot",
    [string]$EngineGasWanted = "500000000",
    [string]$MaxDeposit = "100000000ugnot",
    [string]$KeyName = "",
    [string]$HomeDir = "",
    [string]$Password = "",
    [switch]$InsecurePasswordStdin,
    [switch]$StageOnly,
    [switch]$SimulateOnly,
    [switch]$AllowInert,
    [bool]$DisableAusdcFaucet = $true,
    [switch]$SkipTests,
    [string]$GnoBin = "",
    [string]$GnokeyBin = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$Namespace = $Namespace.Trim().Trim('/')
$Prefix = $Prefix.Trim().Trim('/')
$BasePrefix = $BasePrefix.Trim().Trim('/')
$StablecoinRealm = $StablecoinRealm.Trim().Trim('/')
$StablecoinSymbol = $StablecoinSymbol.Trim()
$StablecoinSourceRoot = $StablecoinSourceRoot.Trim()
$OraclePrefix = $OraclePrefix.Trim().Trim('/')
$EffectiveBasePrefix = if ([string]::IsNullOrWhiteSpace($BasePrefix)) { $Prefix } else { $BasePrefix }
if ([string]::IsNullOrWhiteSpace($OracleNamespace)) {
    $OracleNamespace = $Namespace
} else {
    $OracleNamespace = $OracleNamespace.Trim().Trim('/')
}
if ([string]::IsNullOrWhiteSpace($Namespace) -or [string]::IsNullOrWhiteSpace($Prefix) -or [string]::IsNullOrWhiteSpace($OracleNamespace) -or [string]::IsNullOrWhiteSpace($OraclePrefix)) {
    throw "Namespace, Prefix, OracleNamespace, and OraclePrefix must be non-empty."
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$GnoRoot = Join-Path $RepoRoot "gno"
$StageRoot = Join-Path $RepoRoot "build\gnoland-1-$Prefix\gno"
$ReportPath = Join-Path $RepoRoot "build\gnoland-1-$Prefix\deploy-report.json"
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

if ([string]::IsNullOrWhiteSpace($GnoBin)) {
    if (-not [string]::IsNullOrWhiteSpace($env:GNO_BIN)) {
        $GnoBin = $env:GNO_BIN
    } elseif (Get-Command gno -ErrorAction SilentlyContinue) {
        $GnoBin = "gno"
    } elseif (Test-Path "C:\Users\Hi\tools\gno.exe") {
        $GnoBin = "C:\Users\Hi\tools\gno.exe"
    } else {
        throw "gno binary not found via GNO_BIN, PATH, or C:\Users\Hi\tools\gno.exe"
    }
}

if ([string]::IsNullOrWhiteSpace($GnokeyBin)) {
    if (-not [string]::IsNullOrWhiteSpace($env:GNOKEY_BIN)) {
        $GnokeyBin = $env:GNOKEY_BIN
    } elseif (Get-Command gnokey -ErrorAction SilentlyContinue) {
        $GnokeyBin = "gnokey"
    } elseif (Test-Path "C:\Users\Hi\tools\gnokey.exe") {
        $GnokeyBin = "C:\Users\Hi\tools\gnokey.exe"
    } else {
        throw "gnokey binary not found via GNOKEY_BIN, PATH, or C:\Users\Hi\tools\gnokey.exe"
    }
}

$InertMode = $AllowInert -or ($ChainID.Trim() -eq "gnoland-1")

function Write-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Content
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }
    [System.IO.File]::WriteAllText($Path, $Content, $Utf8NoBom)
}

function Copy-StageDir {
    param(
        [Parameter(Mandatory = $true)][string]$SourceDir,
        [Parameter(Mandatory = $true)][string]$DestDir,
        [scriptblock]$Transform
    )
    if (-not (Test-Path $SourceDir)) {
        throw "Source directory not found: $SourceDir"
    }
    New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
    Get-ChildItem -Path $SourceDir -File | Where-Object {
        $_.Name -notlike "*_test.gno" -and $_.Name -notlike "*_filetest.gno"
    } | ForEach-Object {
        $text = [System.IO.File]::ReadAllText($_.FullName, $Utf8NoBom)
        if ($null -ne $Transform) {
            $text = & $Transform $text
        }
        Write-Utf8NoBom -Path (Join-Path $DestDir $_.Name) -Content $text
    }
}

$RewriteAstroOracle = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/$OraclePrefix/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/$OraclePrefix/")
    return $t
}

$RewriteAstroPerpBase = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/p/astroperp/", "gno.land/p/$Namespace/$EffectiveBasePrefix/")
    $t = $t.Replace("gno.land/r/astroperp/", "gno.land/r/$Namespace/$EffectiveBasePrefix/")
    $t = $t.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/$OraclePrefix/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/$OraclePrefix/")
    return $t
}

$RewriteAstroPerp = {
    param([string]$Text)
    $t = $Text
    if (-not [string]::IsNullOrWhiteSpace($StablecoinRealm)) {
        $t = $t.Replace('"gno.land/r/astroperp/ausdc"', ('ausdc "{0}"' -f $StablecoinRealm))
    }
    $t = $t.Replace("gno.land/p/astroperp/", "gno.land/p/$Namespace/$EffectiveBasePrefix/")
    $t = $t.Replace("gno.land/r/astroperp/oracle_adapter", "gno.land/r/$Namespace/$EffectiveBasePrefix/oracle_adapter")
    $t = $t.Replace("gno.land/r/astroperp/", "gno.land/r/$Namespace/$Prefix/")
    $t = $t.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/$OraclePrefix/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/$OraclePrefix/")
    return $t
}

if (-not $SkipTests) {
    Write-Host "==> [1/4] Pre-flight gno test ./p/astroperp/... ./r/astroperp/..." -ForegroundColor Cyan
    Push-Location $GnoRoot
    try {
        & $GnoBin test -v ./p/astroperp/... ./r/astroperp/...
        if ($LASTEXITCODE -ne 0) {
            throw "gno test failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "==> [1/4] Skipping pre-flight gno test (-SkipTests)" -ForegroundColor Yellow
}

Write-Host "==> [2/4] Staging AstroPerp v3 packages under gno.land/{p,r}/$Namespace/$Prefix (BasePrefix=$EffectiveBasePrefix)..." -ForegroundColor Cyan
if (Test-Path $StageRoot) {
    Remove-Item -Recurse -Force $StageRoot
}
New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null
Write-Utf8NoBom -Path (Join-Path $StageRoot "gnowork.toml") -Content ""

if (-not [string]::IsNullOrWhiteSpace($StablecoinSourceRoot)) {
    if (-not (Test-Path $StablecoinSourceRoot)) {
        throw "StablecoinSourceRoot not found: $StablecoinSourceRoot"
    }
    foreach ($mirrorRoot in @("p\nt", "r\nt", "p\moul", "p\onbloc", "p\$Namespace", "r\$Namespace")) {
        $srcMirror = Join-Path $StablecoinSourceRoot $mirrorRoot
        if (Test-Path $srcMirror) {
            Get-ChildItem -Path $srcMirror -Recurse -Filter "gnomod.toml" | ForEach-Object {
                $pkgDir = $_.Directory.FullName
                $relDir = $pkgDir.Substring($StablecoinSourceRoot.TrimEnd('\').Length + 1)
                Copy-StageDir -SourceDir $pkgDir -DestDir (Join-Path $StageRoot $relDir)
            }
        }
    }
}

if (Test-Path (Join-Path $GnoRoot "p\nt\avl\v0")) {
    Copy-StageDir -SourceDir (Join-Path $GnoRoot "p\nt\avl\v0") -DestDir (Join-Path $StageRoot "p\nt\avl\v0")
}

foreach ($oracleRel in @("p\astrooracle\types_v2", "p\astrooracle\verifier_v2", "p\astrooracle\ringbuf_v2", "p\astrooracle\gnoswap_twap", "r\astrooracle\oracle_v2")) {
    $srcO = Join-Path $GnoRoot $oracleRel
    if (Test-Path $srcO) {
        $kind = $oracleRel.Substring(0, 1)
        $leaf = Split-Path -Leaf $oracleRel
        Copy-StageDir -SourceDir $srcO -DestDir (Join-Path $StageRoot "$kind\$OracleNamespace\$OraclePrefix\$leaf") -Transform $RewriteAstroOracle
    }
}

$ReusedBaseMirrorPackages = @(
    @{ Kind = "p"; Name = "fp" },
    @{ Kind = "p"; Name = "ledger" },
    @{ Kind = "p"; Name = "types" },
    @{ Kind = "p"; Name = "math" },
    @{ Kind = "r"; Name = "oracle_adapter" }
)

if (-not [string]::IsNullOrWhiteSpace($BasePrefix)) {
    foreach ($bm in $ReusedBaseMirrorPackages) {
        $srcDir = Join-Path $GnoRoot "$($bm.Kind)\astroperp\$($bm.Name)"
        $dstDir = Join-Path $StageRoot "$($bm.Kind)\$Namespace\$EffectiveBasePrefix\$($bm.Name)"
        Copy-StageDir -SourceDir $srcDir -DestDir $dstDir -Transform $RewriteAstroPerpBase
    }
    $Packages = @(
        @{ Kind = "r"; Name = "lp_vault";     GasFee = $VaultGasFee;  GasWanted = $VaultGasWanted },
        @{ Kind = "r"; Name = "engine";       GasFee = $EngineGasFee; GasWanted = $EngineGasWanted }
    )
} else {
    $Packages = @(
        @{ Kind = "p"; Name = "fp";             GasFee = $GasFee;       GasWanted = $GasWanted },
        @{ Kind = "p"; Name = "ledger";         GasFee = $GasFee;       GasWanted = $GasWanted },
        @{ Kind = "p"; Name = "types";          GasFee = $GasFee;       GasWanted = $GasWanted },
        @{ Kind = "p"; Name = "math";           GasFee = $GasFee;       GasWanted = $GasWanted }
    )
    if ([string]::IsNullOrWhiteSpace($StablecoinRealm)) {
        $Packages += @{ Kind = "r"; Name = "ausdc"; GasFee = $GasFee; GasWanted = $GasWanted }
    }
    $Packages += @(
        @{ Kind = "r"; Name = "oracle_adapter"; GasFee = $GasFee;       GasWanted = $GasWanted },
        @{ Kind = "r"; Name = "lp_vault";       GasFee = $VaultGasFee;  GasWanted = $VaultGasWanted },
        @{ Kind = "r"; Name = "engine";         GasFee = $EngineGasFee; GasWanted = $EngineGasWanted }
    )
}

foreach ($pkg in $Packages) {
    $srcDir = Join-Path $GnoRoot "$($pkg.Kind)\astroperp\$($pkg.Name)"
    $dstDir = Join-Path $StageRoot "$($pkg.Kind)\$Namespace\$Prefix\$($pkg.Name)"
    Copy-StageDir -SourceDir $srcDir -DestDir $dstDir -Transform $RewriteAstroPerp
}

if ([string]::IsNullOrWhiteSpace($StablecoinRealm) -and [string]::IsNullOrWhiteSpace($BasePrefix) -and $DisableAusdcFaucet) {
    $ausdcFile = Join-Path $StageRoot "r\$Namespace\$Prefix\ausdc\ausdc.gno"
    $ausdcText = [System.IO.File]::ReadAllText($ausdcFile, $Utf8NoBom)
    $updatedAusdc = $ausdcText.Replace("faucetEnabled = true", "faucetEnabled = false")
    if ($updatedAusdc -eq $ausdcText) {
        throw "Failed to disable public faucet in staged $ausdcFile (expected 'faucetEnabled = true')."
    }
    Write-Utf8NoBom -Path $ausdcFile -Content $updatedAusdc
    Write-Host "    Patched staged ausdc.gno: faucetEnabled = false" -ForegroundColor Green
}

if (-not [string]::IsNullOrWhiteSpace($StablecoinSymbol)) {
    $vaultRenderFile = Join-Path $StageRoot "r\$Namespace\$Prefix\lp_vault\vault.gno"
    if (Test-Path $vaultRenderFile) {
        $vt = [System.IO.File]::ReadAllText($vaultRenderFile, $Utf8NoBom)
        $vtNew = $vt.Replace("LP Pool aUSDC:**", "LP Pool ${StablecoinSymbol}:**")
        $vtNew = $vtNew.Replace("Senior Pool aUSDC:**", "Senior Pool ${StablecoinSymbol}:**")
        $vtNew = $vtNew.Replace("Junior Pool aUSDC:**", "Junior Pool ${StablecoinSymbol}:**")
        $vtNew = $vtNew.Replace("Trader Margin aUSDC:**", "Trader Margin ${StablecoinSymbol}:**")
        $vtNew = $vtNew.Replace("Insurance Fund aUSDC:**", "Insurance Fund ${StablecoinSymbol}:**")
        $vtNew = $vtNew.Replace("Loss Rebate Pool aUSDC:**", "Loss Rebate Pool ${StablecoinSymbol}:**")
        $vtNew = $vtNew.Replace('6) + " aUSDC', ('6) + " ' + $StablecoinSymbol))
        Write-Utf8NoBom -Path $vaultRenderFile -Content $vtNew
    }
    $engRenderFile = Join-Path $StageRoot "r\$Namespace\$Prefix\engine\render.gno"
    if (Test-Path $engRenderFile) {
        $et = [System.IO.File]::ReadAllText($engRenderFile, $Utf8NoBom)
        $etNew = $et.Replace('6) + " aUSDC', ('6) + " ' + $StablecoinSymbol))
        Write-Utf8NoBom -Path $engRenderFile -Content $etNew
    }
    Write-Host "    Patched staged Render() human labels -> $StablecoinSymbol" -ForegroundColor Green
}

$leakHits = @()
foreach ($scanDir in @(
    (Join-Path $StageRoot "p\$Namespace\$Prefix"),
    (Join-Path $StageRoot "r\$Namespace\$Prefix"),
    (Join-Path $StageRoot "p\$Namespace\$EffectiveBasePrefix"),
    (Join-Path $StageRoot "r\$Namespace\$EffectiveBasePrefix")
) | Select-Object -Unique) {
    if (Test-Path $scanDir) {
        Get-ChildItem -Path $scanDir -Recurse -File | ForEach-Object {
            $content = [System.IO.File]::ReadAllText($_.FullName, $Utf8NoBom)
            if ($content -match 'gno\.land/(p|r)/astro(perp|oracle)/') {
                $leakHits += "$($_.FullName): matched $($Matches[0])"
            }
        }
    }
}
if ($leakHits.Count -gt 0) {
    throw ("Unrewritten dev imports detected:`n" + ($leakHits -join "`n"))
}

Write-Host "==> [3/4] Running gno list ./... pre-flight check on staged packages..." -ForegroundColor Cyan
Push-Location $StageRoot
try {
    & $GnoBin list ./...
    if ($LASTEXITCODE -ne 0) {
        throw "gno list ./... failed on staged packages with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host "==> Staged $($Packages.Count) AstroPerp packages cleanly in $StageRoot" -ForegroundColor Cyan

if ($StageOnly) {
    Write-Host "==> StageOnly complete." -ForegroundColor Green
    exit 0
}

if ([string]::IsNullOrWhiteSpace($KeyName)) {
    throw "Please provide -KeyName (or pass -StageOnly)."
}

function Test-PackageEnabled {
    param([string]$PkgPath)
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $null = & $GnokeyBin query -remote $Remote vm/qfile -data "$PkgPath/gnomod.toml" 2>&1
        return ($LASTEXITCODE -eq 0)
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

function Wait-PackageEnabled {
    param([string]$PkgPath, [int]$MaxWaitSec = 35)
    $deadline = (Get-Date).AddSeconds($MaxWaitSec)
    while ((Get-Date) -lt $deadline) {
        if (Test-PackageEnabled -PkgPath $PkgPath) {
            return $true
        }
        Start-Sleep -Seconds 3
    }
    return $false
}

function Invoke-AddPkg {
    param(
        [string]$PkgPath,
        [string]$PkgDir,
        [string]$Fee,
        [string]$Wanted
    )
    $cmdArgs = @(
        "maketx", "addpkg",
        "-pkgpath", $PkgPath,
        "-pkgdir", $PkgDir,
        "-gas-fee", $Fee,
        "-gas-wanted", $Wanted,
        "-max-deposit", $MaxDeposit,
        "-chainid", $ChainID,
        "-remote", $Remote
    )
    if ($SimulateOnly) {
        $cmdArgs += @("-simulate", "only")
    }
    if (-not [string]::IsNullOrWhiteSpace($HomeDir)) {
        $cmdArgs += @("-home", $HomeDir)
    }
    if ($InsecurePasswordStdin -or -not [string]::IsNullOrWhiteSpace($Password)) {
        $cmdArgs += "-insecure-password-stdin=true"
    }
    $cmdArgs += $KeyName

    $maxAttempts = 2
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            if ($InsecurePasswordStdin -or -not [string]::IsNullOrWhiteSpace($Password)) {
                $output = ($Password + "`n") | & $GnokeyBin @cmdArgs 2>&1
            } else {
                $output = & $GnokeyBin @cmdArgs 2>&1
            }
            $exitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevPref
        }

        $output | ForEach-Object { Write-Host $_ }
        if ($exitCode -eq 0) {
            $joinedOk = ($output | Out-String)
            $txHash = if ($joinedOk -match "TX HASH:\s*(\S+)") { $Matches[1] } else { "" }
            $height = if ($joinedOk -match "HEIGHT:\s*(\d+)") { $Matches[1] } else { "" }
            $gasUsed = if ($joinedOk -match "GAS USED:\s*(\d+)") { $Matches[1] } else { "" }
            return @{ TxHash = $txHash; Height = $height; GasUsed = $gasUsed; Output = $joinedOk }
        }
        $joined = ($output | Out-String)
        $isTransient = $joined -match "unexpected node|GetBlockNode|invalid sequence|timeout|EOF"
        if ($isTransient -and $attempt -lt $maxAttempts) {
            Write-Host "    Transient RPC error on attempt $attempt/$maxAttempts, retrying in 3s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 3
            continue
        }
        throw "gnokey maketx addpkg failed for $PkgPath (exit=$exitCode)"
    }
}

Write-Host "==> [4/4] Submitting AstroPerp v3 stack to $ChainID ($Remote) (InertMode=$InertMode SimulateOnly=$SimulateOnly)..." -ForegroundColor Cyan
$Results = @()
foreach ($pkg in $Packages) {
    $pkgPath = "gno.land/$($pkg.Kind)/$Namespace/$Prefix/$($pkg.Name)"
    $pkgDir = Join-Path $StageRoot "$($pkg.Kind)\$Namespace\$Prefix\$($pkg.Name)"

    if (-not $SimulateOnly -and (Test-PackageEnabled -PkgPath $pkgPath)) {
        Write-Host " -> SKIP $pkgPath (already ENABLED on-chain)" -ForegroundColor DarkGray
        $Results += [PSCustomObject]@{ Package = $pkgPath; Status = "ENABLED_EXISTING"; Height = ""; TxHash = "" }
        continue
    }

    Write-Host " -> DEPLOY $pkgPath (gas-fee=$($pkg.GasFee), gas-wanted=$($pkg.GasWanted))" -ForegroundColor Yellow
    $res = Invoke-AddPkg -PkgPath $pkgPath -PkgDir $pkgDir -Fee $pkg.GasFee -Wanted $pkg.GasWanted

    if ($SimulateOnly) {
        $Results += [PSCustomObject]@{ Package = $pkgPath; Status = "SIMULATED"; Height = ""; TxHash = ""; GasUsed = $res.GasUsed }
        continue
    }

    if ($InertMode) {
        if (Test-PackageEnabled -PkgPath $pkgPath) {
            Write-Host "    ENABLED $pkgPath (Height=$($res.Height) TX=$($res.TxHash))" -ForegroundColor Green
            $Results += [PSCustomObject]@{ Package = $pkgPath; Status = "ENABLED"; Height = $res.Height; TxHash = $res.TxHash }
        } elseif (-not [string]::IsNullOrWhiteSpace($res.TxHash) -and [int]$res.Height -gt 0) {
            Write-Host "    PARKED (inert) $pkgPath (Height=$($res.Height) TX=$($res.TxHash))" -ForegroundColor Cyan
            $Results += [PSCustomObject]@{ Package = $pkgPath; Status = "PARKED (inert)"; Height = $res.Height; TxHash = $res.TxHash }
        } else {
            throw "Missing TX HASH or HEIGHT after addpkg for $PkgPath"
        }
    } else {
        if (Wait-PackageEnabled -PkgPath $pkgPath -MaxWaitSec 35) {
            Write-Host "    ENABLED $pkgPath (Height=$($res.Height) TX=$($res.TxHash))" -ForegroundColor Green
            $Results += [PSCustomObject]@{ Package = $pkgPath; Status = "ENABLED"; Height = $res.Height; TxHash = $res.TxHash }
        } else {
            throw "Timed out waiting for $pkgPath activation via vm/qfile"
        }
    }
}

$reportJson = [PSCustomObject]@{
    chainId            = $ChainID
    remote             = $Remote
    namespace          = $Namespace
    prefix             = $Prefix
    basePrefix         = $EffectiveBasePrefix
    stablecoinRealm    = $StablecoinRealm
    stablecoinSymbol   = $StablecoinSymbol
    oraclePrefix       = $OraclePrefix
    disableAusdcFaucet = $DisableAusdcFaucet
    simulateOnly       = [bool]$SimulateOnly
    results            = $Results
} | ConvertTo-Json -Depth 5
Write-Utf8NoBom -Path $ReportPath -Content $reportJson

Write-Host "==> Summary ($ReportPath):" -ForegroundColor Green
$Results | Format-Table -AutoSize
