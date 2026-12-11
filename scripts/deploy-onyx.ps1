<#
.SYNOPSIS
    Stages, verifies, deploys, and bootstraps AstroPerp (Gno.land Perpetuals) on Onyx Testnet (onyx-1).
.DESCRIPTION
    1. Runs pre-flight `gno test -v ./p/astroperp/... ./r/astroperp/...`.
    2. Stages non-test sources into build/onyx/gno with namespace rewrites:
       - AstroPerp packages -> gno.land/<p|r>/<Namespace>/<Prefix>/<pkg>
       - Live AstroOracle v2 mirrors -> gno.land/<p|r>/<OracleNamespace>/astrooracle/<pkg>
       - p/nt/avl/v0 preserved for local gno list resolution
    3. Asserts zero unrewritten gno.land/(p|r)/astro(perp|oracle)/ paths remain in staged AstroPerp sources.
    4. Runs `gno list ./...` inside build/onyx/gno.
    5. Optionally deploys idempotently with `gnokey maketx addpkg`, queries SelfAddress(),
       writes .env.onyx and updates web/public/network-config.json, and runs -Bootstrap.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Namespace,

    [string]$Prefix = "astroperp",

    [string]$OracleNamespace = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x",

    [string]$KeyName,
    [string]$Password,
    [switch]$InsecurePasswordStdin,
    [string]$HomeDir,

    [string]$ChainID = "onyx-1",
    [string]$Remote = "https://rpc.onyx.testnets.gno.land:443",
    [string]$GasFee = "1000000ugnot",
    [string]$GasWanted = "100000000",
    [string]$MaxDeposit = "200000000ugnot",
    [string]$GnokeyBin = "gnokey",
    [string]$GnoBin = "gno",
    [int]$EnableWaitSec = 180,

    [switch]$DeployTwap,
    [switch]$SkipTests,
    [switch]$StageOnly,
    [switch]$SimulateOnly,
    [switch]$Bootstrap
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$GnoRoot = Join-Path $RepoRoot "gno"
$StageRoot = Join-Path $RepoRoot "build\onyx\gno"
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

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
    $t = $Text.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/astrooracle/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/astrooracle/")
    return $t
}

$RewriteAstroPerp = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/p/astroperp/", "gno.land/p/$Namespace/$Prefix/")
    $t = $t.Replace("gno.land/r/astroperp/", "gno.land/r/$Namespace/$Prefix/")
    if ($DeployTwap) {
        $t = $t.Replace("gno.land/p/astrooracle/gnoswap_twap", "gno.land/p/$Namespace/$Prefix/gnoswap_twap")
    }
    $t = $t.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/astrooracle/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/astrooracle/")
    return $t
}

if (-not $SkipTests) {
    Write-Host "=== [1/5] Pre-flight gno test ===" -ForegroundColor Cyan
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
    Write-Host "=== [1/5] Skipping pre-flight gno test (-SkipTests) ===" -ForegroundColor Yellow
}

Write-Host "=== [2/5] Staging Onyx workspace in $StageRoot ===" -ForegroundColor Cyan
if (Test-Path $StageRoot) {
    Remove-Item -Recurse -Force $StageRoot
}
New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null
Write-Utf8NoBom -Path (Join-Path $StageRoot "gnowork.toml") -Content ""

# Verbatim standard library mirror used for offline gno list resolution
Copy-StageDir -SourceDir (Join-Path $GnoRoot "p\nt\avl\v0") -DestDir (Join-Path $StageRoot "p\nt\avl\v0")

# Live AstroOracle v2 mirrors under $OracleNamespace
foreach ($oracleRel in @("p\astrooracle\types_v2", "p\astrooracle\verifier_v2", "p\astrooracle\ringbuf_v2", "r\astrooracle\oracle_v2")) {
    $kind = $oracleRel.Substring(0, 1)
    $leaf = Split-Path -Leaf $oracleRel
    Copy-StageDir `
        -SourceDir (Join-Path $GnoRoot $oracleRel) `
        -DestDir (Join-Path $StageRoot "$kind\$OracleNamespace\astrooracle\$leaf") `
        -Transform $RewriteAstroOracle
}

# gnoswap_twap adapter (deployed under user namespace if -DeployTwap, else mirror under OracleNamespace)
if ($DeployTwap) {
    Copy-StageDir `
        -SourceDir (Join-Path $GnoRoot "p\astrooracle\gnoswap_twap") `
        -DestDir (Join-Path $StageRoot "p\$Namespace\$Prefix\gnoswap_twap") `
        -Transform $RewriteAstroPerp
} else {
    Copy-StageDir `
        -SourceDir (Join-Path $GnoRoot "p\astrooracle\gnoswap_twap") `
        -DestDir (Join-Path $StageRoot "p\$OracleNamespace\astrooracle\gnoswap_twap") `
        -Transform $RewriteAstroOracle
}

# AstroPerp packages & realms under $Namespace/$Prefix
$AstroPerpSources = @(
    @{ Kind = "p"; Name = "fp" },
    @{ Kind = "p"; Name = "ledger" },
    @{ Kind = "p"; Name = "types" },
    @{ Kind = "p"; Name = "math" },
    @{ Kind = "r"; Name = "ausdc" },
    @{ Kind = "r"; Name = "oracle_adapter" },
    @{ Kind = "r"; Name = "lp_vault" },
    @{ Kind = "r"; Name = "engine" }
)

foreach ($item in $AstroPerpSources) {
    $src = Join-Path $GnoRoot "$($item.Kind)\astroperp\$($item.Name)"
    $dst = Join-Path $StageRoot "$($item.Kind)\$Namespace\$Prefix\$($item.Name)"
    Copy-StageDir -SourceDir $src -DestDir $dst -Transform $RewriteAstroPerp
}

Write-Host "=== [3/5] Scanning staged files for unrewritten import paths ===" -ForegroundColor Cyan
$leakHits = @()
foreach ($scanDir in @(
    (Join-Path $StageRoot "p\$Namespace\$Prefix"),
    (Join-Path $StageRoot "r\$Namespace\$Prefix")
)) {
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
    throw ("Unrewritten import paths detected:`n" + ($leakHits -join "`n"))
}

Write-Host "=== [4/5] Verifying staged import graph with gno list ./... ===" -ForegroundColor Cyan
Push-Location $StageRoot
try {
    & $GnoBin list ./...
    if ($LASTEXITCODE -ne 0) {
        throw "gno list ./... failed inside staged workspace with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

if ($StageOnly) {
    Write-Host "StageOnly complete. Staged workspace verified at: $StageRoot" -ForegroundColor Green
    exit 0
}

if ([string]::IsNullOrWhiteSpace($KeyName)) {
    throw "-KeyName is required when not running with -StageOnly."
}

function Invoke-GnoKeyTx {
    param([string[]]$TxArgs)
    $fullArgs = @() + $TxArgs
    if ($HomeDir) { $fullArgs += @("-home", $HomeDir) }
    if ($InsecurePasswordStdin) { $fullArgs += "-insecure-password-stdin" }

    $maxAttempts = 6
    $transientRegex = 'unexpected node|GetBlockNode|invalid sequence|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout'

    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            if ($InsecurePasswordStdin) {
                $out = ($Password + "`n") | & $GnokeyBin @fullArgs 2>&1
            } else {
                $out = & $GnokeyBin @fullArgs 2>&1
            }
            $exitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevPref
        }

        $joined = ($out | Out-String)
        $out | ForEach-Object { Write-Host $_ }
        if ($exitCode -eq 0) {
            if (-not $SimulateOnly) {
                Start-Sleep -Seconds 3
            }
            return $joined
        }

        if ($joined -match $transientRegex -and $attempt -lt $maxAttempts) {
            Write-Host "Transient RPC error on attempt $attempt/$maxAttempts, retrying in 5s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 5
            continue
        }
        throw "gnokey transaction failed with exit code $exitCode"
    }
}

function Test-PkgDeployed {
    param([string]$PkgPath)
    $qArgs = @("query", "-remote", $Remote, "vm/qfile", "-data", "$PkgPath/gnomod.toml")
    if ($HomeDir) { $qArgs += @("-home", $HomeDir) }

    $maxAttempts = 5
    $transientRegex = 'unexpected node|GetBlockNode|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout'

    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $out = & $GnokeyBin @qArgs 2>&1
            $exitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevPref
        }
        if ($exitCode -eq 0) {
            return $true
        }
        $joined = ($out | Out-String)
        if ($joined -match $transientRegex -and $attempt -lt $maxAttempts) {
            Write-Host "Transient vm/qfile error on attempt $attempt/$maxAttempts for $PkgPath, retrying in 3s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 3
            continue
        }
        return $false
    }
    return $false
}

function Query-RealmEval {
    param([string]$Expr)
    $cliExpr = $Expr.Replace('"', '\"')
    $qArgs = @("query", "-remote", $Remote, "vm/qeval", "-data", $cliExpr)
    if ($HomeDir) { $qArgs += @("-home", $HomeDir) }

    $maxAttempts = 5
    $transientRegex = 'unexpected node|GetBlockNode|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout'

    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $out = & $GnokeyBin @qArgs 2>&1
            $exitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevPref
        }
        $joined = ($out | Out-String)
        if ($exitCode -eq 0) {
            return $joined
        }
        if ($joined -match $transientRegex -and $attempt -lt $maxAttempts) {
            Write-Host "Transient vm/qeval error on attempt $attempt/$maxAttempts, retrying in 3s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 3
            continue
        }
        throw "vm/qeval failed for $Expr`: $joined"
    }
}

function Query-RealmJSON {
    param([string]$Expr)
    $raw = Query-RealmEval $Expr
    if ($raw -match 'data:\s*\(?"((?:[^"\\]|\\.)*)"') {
        $jsonText = [System.Text.RegularExpressions.Regex]::Unescape($Matches[1])
        return ($jsonText | ConvertFrom-Json)
    }
    throw "Could not parse JSON string from vm/qeval output for $Expr`: $raw"
}

function Extract-GnoAddress {
    param([string]$EvalOutput)
    if ($EvalOutput -match '(g1[a-z0-9]{38,})') {
        return $Matches[1]
    }
    throw "Could not parse g1 address from qeval output: $EvalOutput"
}

$DeployPackages = @()
if ($DeployTwap) {
    $DeployPackages += @{
        PkgPath = "gno.land/p/$Namespace/$Prefix/gnoswap_twap"
        PkgDir  = (Join-Path $StageRoot "p\$Namespace\$Prefix\gnoswap_twap")
    }
}
foreach ($item in $AstroPerpSources) {
    $DeployPackages += @{
        PkgPath = "gno.land/$($item.Kind)/$Namespace/$Prefix/$($item.Name)"
        PkgDir  = (Join-Path $StageRoot "$($item.Kind)\$Namespace\$Prefix\$($item.Name)")
    }
}

$simFlag = if ($SimulateOnly) { "only" } else { "test" }

Write-Host "=== [5/5] Deploying packages to $ChainID ($Remote) [simulate=$simFlag] ===" -ForegroundColor Cyan
foreach ($pkg in $DeployPackages) {
    if (-not $SimulateOnly -and (Test-PkgDeployed -PkgPath $pkg.PkgPath)) {
        Write-Host "[SKIP] Already deployed: $($pkg.PkgPath)" -ForegroundColor Yellow
        continue
    }
    $addArgs = @(
        "maketx", "addpkg",
        "-pkgpath", $pkg.PkgPath,
        "-pkgdir", $pkg.PkgDir,
        "-chainid", $ChainID,
        "-remote", $Remote,
        "-gas-fee", $GasFee,
        "-gas-wanted", $GasWanted,
        "-simulate", $simFlag,
        "-broadcast"
    )
    if ($MaxDeposit) { $addArgs += @("-max-deposit", $MaxDeposit) }
    $addArgs += $KeyName

    Write-Host "[ADD] $($pkg.PkgPath)" -ForegroundColor Green
    $null = Invoke-GnoKeyTx -TxArgs $addArgs

    if (-not $SimulateOnly) {
        $deadline = (Get-Date).AddSeconds($EnableWaitSec)
        $activated = $false
        while ((Get-Date) -lt $deadline) {
            if (Test-PkgDeployed -PkgPath $pkg.PkgPath) {
                Write-Host "[ACTIVE] $($pkg.PkgPath)" -ForegroundColor Green
                $activated = $true
                break
            }
            Write-Host "[WAIT] Waiting for Onyx approver to enable $($pkg.PkgPath) ..." -ForegroundColor DarkYellow
            Start-Sleep -Seconds 6
        }
        if (-not $activated) {
            throw "Timed out after ${EnableWaitSec}s waiting for Onyx approver to enable $($pkg.PkgPath)"
        }
    }
}

if ($SimulateOnly) {
    Write-Host "SimulateOnly complete (no state mutated)." -ForegroundColor Green
    exit 0
}

$EnginePath  = "gno.land/r/$Namespace/$Prefix/engine"
$VaultPath   = "gno.land/r/$Namespace/$Prefix/lp_vault"
$AusdcPath   = "gno.land/r/$Namespace/$Prefix/ausdc"
$AdapterPath = "gno.land/r/$Namespace/$Prefix/oracle_adapter"
$OraclePath  = "gno.land/r/$OracleNamespace/astrooracle/oracle_v2"
$PorPath     = "gno.land/r/$OracleNamespace/astrooracle/por"

$EngineAddr = Extract-GnoAddress (Query-RealmEval "$EnginePath.SelfAddress()")
$VaultAddr  = Extract-GnoAddress (Query-RealmEval "$VaultPath.SelfAddress()")

Write-Host "Engine SelfAddress: $EngineAddr" -ForegroundColor Cyan
Write-Host "Vault  SelfAddress: $VaultAddr" -ForegroundColor Cyan

# Write .env.onyx
$EnvPath = Join-Path $RepoRoot ".env.onyx"
$EnvContent = @"
# Generated by scripts/deploy-onyx.ps1
GNO_CHAIN_ID=$ChainID
GNO_RPC_URL=$Remote
ASTROPERP_NAMESPACE=$Namespace
ASTROPERP_PREFIX=$Prefix
ASTROORACLE_NAMESPACE=$OracleNamespace
ASTROPERP_ENGINE_REALM=$EnginePath
ASTROPERP_VAULT_REALM=$VaultPath
ASTROPERP_AUSDC_REALM=$AusdcPath
ASTROPERP_ADAPTER_REALM=$AdapterPath
ASTROORACLE_REALM=$OraclePath
ASTROORACLE_POR_REALM=$PorPath
ASTROPERP_ENGINE_ADDR=$EngineAddr
ASTROPERP_VAULT_ADDR=$VaultAddr
"@
Write-Utf8NoBom -Path $EnvPath -Content $EnvContent
Write-Host "Wrote $EnvPath" -ForegroundColor Green

# Update web/public/network-config.json onyx block
$NetConfigPath = Join-Path $RepoRoot "web\public\network-config.json"
if (Test-Path $NetConfigPath) {
    $cfg = Get-Content -Raw -Path $NetConfigPath | ConvertFrom-Json
    foreach ($net in $cfg.networks) {
        if ($net.id -eq "onyx") {
            $net.chainId = $ChainID
            $net.rpcUrl = $Remote
            $net.engineRealm = $EnginePath
            $net.vaultRealm = $VaultPath
            $net.ausdcRealm = $AusdcPath
            $net.adapterRealm = $AdapterPath
            $net.oracleRealm = $OraclePath
            $net.porRealm = $PorPath
        }
    }
    $jsonOut = $cfg | ConvertTo-Json -Depth 10
    Write-Utf8NoBom -Path $NetConfigPath -Content ($jsonOut + "`n")
    Write-Host "Updated $NetConfigPath" -ForegroundColor Green
}

function Get-JsonProp {
    param($Obj, [string]$Name, $Default = $null)
    if ($null -eq $Obj) { return $Default }
    $prop = $Obj.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $Default }
    return $prop.Value
}

if ($Bootstrap) {
    Write-Host "=== Bootstrapping AstroPerp realms & markets ===" -ForegroundColor Cyan

    function Invoke-RealmCall {
        param(
            [string]$PkgPath,
            [string]$Func,
            [string[]]$CallArgs
        )
        $callCmd = @(
            "maketx", "call",
            "-pkgpath", $PkgPath,
            "-func", $Func
        )
        foreach ($ca in $CallArgs) {
            $callCmd += "-args=$ca"
        }
        $callCmd += @(
            "-chainid", $ChainID,
            "-remote", $Remote,
            "-gas-fee", $GasFee,
            "-gas-wanted", $GasWanted,
            "-simulate", "test",
            "-broadcast"
        )
        if ($MaxDeposit) { $callCmd += @("-max-deposit", $MaxDeposit) }
        $callCmd += $KeyName

        Write-Host "[CALL] $PkgPath.$Func($($CallArgs -join ', '))" -ForegroundColor Green
        $null = Invoke-GnoKeyTx -TxArgs $callCmd
    }

    # Resolve deployer address
    if ($Namespace -match '^(g1[a-z0-9]{38,})$') {
        $DeployerAddr = $Matches[1]
    } else {
        $listArgs = @("list")
        if ($HomeDir) { $listArgs += @("-home", $HomeDir) }
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $listOut = (& $GnokeyBin @listArgs 2>&1) | Out-String
        } finally {
            $ErrorActionPreference = $prevPref
        }
        $escapedKey = [regex]::Escape($KeyName)
        if ($listOut -match "$escapedKey[^\r\n]*?(g1[a-z0-9]{38,})") {
            $DeployerAddr = $Matches[1]
        } else {
            throw "Could not resolve address for key '$KeyName' from gnokey list."
        }
    }

    # Query current states for idempotent bootstrap
    $vaultState   = Query-RealmJSON "$VaultPath.ExportVaultJSON(`"`")"
    $engineState  = Query-RealmJSON "$EnginePath.ExportStateJSON()"
    $marketsState = Query-RealmJSON "$EnginePath.ExportMarketsJSON()"

    # 1. Cross-wire Engine <-> Vault (idempotent)
    if ($vaultState.engine -ne $EngineAddr) {
        Invoke-RealmCall -PkgPath $VaultPath -Func "SetEngine" -CallArgs @($EngineAddr)
    } else {
        Write-Host "[SKIP] Vault engine already wired to $EngineAddr" -ForegroundColor Yellow
    }
    if ($engineState.vault -ne $VaultAddr) {
        Invoke-RealmCall -PkgPath $EnginePath -Func "SetVaultAddress" -CallArgs @($VaultAddr)
    } else {
        Write-Host "[SKIP] Engine vault already wired to $VaultAddr" -ForegroundColor Yellow
    }

    # 2. Configure Oracle Adapter feeds (120s staleness for testnet relayers)
    foreach ($feed in @("BTC/USD", "ETH/USD", "ATOM/USD", "GNOT/USD", "USDC/USD")) {
        Invoke-RealmCall -PkgPath $AdapterPath -Func "ConfigureFeed" -CallArgs @(
            $feed, "120", "0", "false", "0", "0", "0"
        )
    }

    # 3. Register 4 perpetual markets (idempotent)
    $existingMarketIds = @()
    if ($null -ne $marketsState -and $null -ne $marketsState.markets) {
        foreach ($em in $marketsState.markets) {
            if ($null -ne $em.market_id) { $existingMarketIds += [string]$em.market_id }
        }
    }
    $markets = @(
        @("BTC-USD",  "BTC/USD",  "250000", "150", "6",  "50",  "800000000000000", "10000", "3000", "40000000000000", "40000000000000", "1000000000", "1", "6", "45"),
        @("ETH-USD",  "ETH/USD",  "200000", "200", "6",  "50",  "500000000000000", "10000", "3000", "35000000000000", "35000000000000", "1000000000", "1", "6", "45"),
        @("ATOM-USD", "ATOM/USD", "100000", "400", "8",  "100", "150000000000000", "15000", "4000", "20000000000000", "20000000000000", "1000000000", "1", "6", "45"),
        @("GNOT-USD", "GNOT/USD", "50000",  "800", "10", "150", "50000000000000",  "20000", "5000", "10000000000000", "10000000000000", "1000000000", "1", "6", "45")
    )
    foreach ($m in $markets) {
        if ($existingMarketIds -contains $m[0]) {
            Write-Host "[SKIP] Market already registered: $($m[0])" -ForegroundColor Yellow
            continue
        }
        Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterMarket" -CallArgs $m
        $existingMarketIds += $m[0]
    }

    $isV2Vault = ($null -ne $vaultState.PSObject.Properties["salp_total_supply"])
    if ($isV2Vault) {
        Write-Host "=== Bootstrapping Engine v2 modules (Ratio, Skew Incentives, Soft Liq, Two-Tranche) ===" -ForegroundColor Cyan
        $ratioMarkets = @(
            @("ETH-BTC",   "ETH/USD",  "BTC/USD",  "3", "200000", "200", "6",  "50",  "400000000000000", "10000", "3000", "25000000000000", "25000000000000", "1000000000", "1", "6", "45"),
            @("GNOT-ATOM", "GNOT/USD", "ATOM/USD", "3", "50000",  "800", "10", "150", "50000000000000",  "15000", "4000", "10000000000000", "10000000000000", "1000000000", "1", "6", "45"),
            @("BTC-GNOT",  "BTC/USD",  "GNOT/USD", "3", "50000",  "800", "10", "150", "75000000000000",  "15000", "4000", "10000000000000", "10000000000000", "1000000000", "1", "6", "45")
        )
        $ratioAdded = $false
        foreach ($rm in $ratioMarkets) {
            if ($existingMarketIds -contains $rm[0]) {
                Write-Host "[SKIP] Ratio market already registered: $($rm[0])" -ForegroundColor Yellow
                continue
            }
            Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterRatioMarket" -CallArgs $rm
            $ratioAdded = $true
        }
        if ($ratioAdded) {
            $marketsState = Query-RealmJSON "$EnginePath.ExportMarketsJSON()"
        }

        $mktMap = @{}
        if ($null -ne $marketsState -and $null -ne $marketsState.markets) {
            foreach ($em in $marketsState.markets) {
                if ($null -ne $em.market_id) {
                    $mktMap[[string]$em.market_id] = $em
                }
            }
        }

        $allMarketIds = @("BTC-USD", "ETH-USD", "ATOM-USD", "GNOT-USD", "ETH-BTC", "GNOT-ATOM", "BTC-GNOT")
        foreach ($mid in $allMarketIds) {
            $curMkt = $mktMap[$mid]
            if ([int64](Get-JsonProp $curMkt "loss_rebate_bps" 0) -eq 0) {
                Invoke-RealmCall -PkgPath $EnginePath -Func "SetSkewIncentives" -CallArgs @($mid, "5000", "0", "2000", "300", "1000")
            } else {
                Write-Host "[SKIP] Skew incentives already configured: $mid" -ForegroundColor Yellow
            }
        }

        $softConfigs = @(
            @("BTC-USD",   "15000", "2500", "30"),
            @("ETH-USD",   "15000", "2500", "30"),
            @("ETH-BTC",   "15000", "2500", "30"),
            @("ATOM-USD",  "15000", "2500", "50"),
            @("GNOT-USD",  "15000", "2500", "75"),
            @("GNOT-ATOM", "15000", "2500", "75"),
            @("BTC-GNOT",  "15000", "2500", "75")
        )
        foreach ($sc in $softConfigs) {
            $curMkt = $mktMap[$sc[0]]
            if ([int64](Get-JsonProp $curMkt "soft_liq_factor_bps" 0) -le 10000) {
                Invoke-RealmCall -PkgPath $EnginePath -Func "SetSoftLiqConfig" -CallArgs $sc
            } else {
                Write-Host "[SKIP] Soft partial liquidation already configured: $($sc[0])" -ForegroundColor Yellow
            }
        }

        Write-Host "=== Configuring P2 Commercial Growth modules (CoW Guard, ugnot Caps, RFQ, Reserve) ===" -ForegroundColor Cyan
        foreach ($mid in $allMarketIds) {
            $curMkt = $mktMap[$mid]
            if ($null -ne $curMkt) {
                if ($null -ne $curMkt.PSObject.Properties["cow_trader_window_sec"] -and [int64](Get-JsonProp $curMkt "cow_trader_window_sec" 0) -eq 0) {
                    Invoke-RealmCall -PkgPath $EnginePath -Func "SetCowDiscountGuard" -CallArgs @($mid, "3600", "25000000000000", "30", "120", "120")
                }
                if ($null -ne $curMkt.PSObject.Properties["max_ugnot_long_oi_usd"] -and [int64](Get-JsonProp $curMkt "max_ugnot_long_oi_usd" 0) -eq 0) {
                    $maxLongCap  = [int64]([decimal](Get-JsonProp $curMkt "max_long_oi_usd" 0) / 4)
                    $maxShortCap = [int64]([decimal](Get-JsonProp $curMkt "max_short_oi_usd" 0) / 4)
                    if ($maxLongCap -gt 0 -and $maxShortCap -gt 0) {
                        Invoke-RealmCall -PkgPath $EnginePath -Func "SetMarketUgnotOICaps" -CallArgs @($mid, "$maxLongCap", "$maxShortCap")
                    }
                }
            }
        }
        if ($null -ne $vaultState.PSObject.Properties["max_ugnot_oi_bps"] -and [int64](Get-JsonProp $vaultState "max_ugnot_oi_bps" 0) -eq 0) {
            Invoke-RealmCall -PkgPath $VaultPath -Func "SetUgnotRiskConfig" -CallArgs @("2000", "10000000000", "250000000000")
        }
        if ($null -ne $engineState.PSObject.Properties["rfq_enabled"] -and -not [bool]$engineState.rfq_enabled) {
            Invoke-RealmCall -PkgPath $EnginePath -Func "SetRFQConfig" -CallArgs @("true", "2", "1", "100")
        }
    }

    # 4. Seed initial 100,000 aUSDC Junior LP (ALP) + 150,000 aUSDC Senior LP (sALP) + Insurance + Loss Rebate Pool
    if ([int64]$vaultState.alp_total_supply -eq 0) {
        Invoke-RealmCall -PkgPath $AusdcPath  -Func "AdminMint"     -CallArgs @($DeployerAddr, "100000000000")
        Invoke-RealmCall -PkgPath $AusdcPath  -Func "Approve"       -CallArgs @($VaultAddr, "100000000000")
        Invoke-RealmCall -PkgPath $EnginePath -Func "DepositLP"     -CallArgs @("100000000000", "")
    } else {
        Write-Host "[SKIP] Junior LP pool already seeded (alp_total_supply=$($vaultState.alp_total_supply))" -ForegroundColor Yellow
    }

    if ($isV2Vault) {
        $salpSupply = [int64](Get-JsonProp $vaultState "salp_total_supply" 0)
        if ($salpSupply -eq 0) {
            Invoke-RealmCall -PkgPath $AusdcPath  -Func "AdminMint"        -CallArgs @($DeployerAddr, "150000000000")
            Invoke-RealmCall -PkgPath $AusdcPath  -Func "Approve"          -CallArgs @($VaultAddr, "150000000000")
            Invoke-RealmCall -PkgPath $EnginePath -Func "DepositLPTranche" -CallArgs @("SENIOR", "150000000000", "")
        } else {
            Write-Host "[SKIP] Senior LP pool already seeded (salp_total_supply=$salpSupply)" -ForegroundColor Yellow
        }
    }

    if ([int64]$vaultState.insurance_ausdc -lt 5000000000) {
        Invoke-RealmCall -PkgPath $AusdcPath  -Func "AdminMint"     -CallArgs @($DeployerAddr, "10000000000")
        Invoke-RealmCall -PkgPath $AusdcPath  -Func "Approve"       -CallArgs @($VaultAddr, "10000000000")
        Invoke-RealmCall -PkgPath $VaultPath  -Func "SeedInsurance" -CallArgs @("10000000000")
    } else {
        Write-Host "[SKIP] Insurance fund already seeded (insurance_ausdc=$($vaultState.insurance_ausdc))" -ForegroundColor Yellow
    }

    if ($isV2Vault) {
        $rebatePool = [int64](Get-JsonProp $vaultState "loss_rebate_ausdc" 0)
        if ($rebatePool -lt 1000000000) {
            Invoke-RealmCall -PkgPath $AusdcPath -Func "AdminMint"      -CallArgs @($DeployerAddr, "5000000000")
            Invoke-RealmCall -PkgPath $AusdcPath -Func "Approve"        -CallArgs @($VaultAddr, "5000000000")
            Invoke-RealmCall -PkgPath $VaultPath -Func "SeedLossRebate" -CallArgs @("5000000000")
        } else {
            Write-Host "[SKIP] Skew Loss Rebate Pool already seeded (loss_rebate_ausdc=$rebatePool)" -ForegroundColor Yellow
        }

        if ($null -ne $vaultState.PSObject.Properties["ugnot_reserve_ausdc"]) {
            $ugnotReserve = [int64](Get-JsonProp $vaultState "ugnot_reserve_ausdc" 0)
            if ($ugnotReserve -lt 1000000000) {
                Invoke-RealmCall -PkgPath $AusdcPath -Func "AdminMint"        -CallArgs @($DeployerAddr, "5000000000")
                Invoke-RealmCall -PkgPath $AusdcPath -Func "Approve"          -CallArgs @($VaultAddr, "5000000000")
                Invoke-RealmCall -PkgPath $VaultPath -Func "SeedUgnotReserve" -CallArgs @("5000000000")
            } else {
                Write-Host "[SKIP] ugnot Reserve already seeded (ugnot_reserve_ausdc=$ugnotReserve)" -ForegroundColor Yellow
            }
        }

        if ($null -ne $engineState.PSObject.Properties["lp_commit_required"] -and -not [bool]$engineState.lp_commit_required) {
            Invoke-RealmCall -PkgPath $EnginePath -Func "SetLPQueueConfig" -CallArgs @("true", "1", "6", "45")
        }
    }

    Write-Host "Bootstrap completed successfully." -ForegroundColor Green
}
