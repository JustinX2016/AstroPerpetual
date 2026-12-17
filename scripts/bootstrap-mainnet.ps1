<#
.SYNOPSIS
    Idempotent post-activation Mainnet (gnoland-1) bootstrap script for AstroPerp v3.1.
.DESCRIPTION
    Run ONLY after all 8 AstroPerp packages and AstroOracle oracle_v2 are ENABLED on gnoland-1.
    Verifies AstroOracle chain-id domain alignment, wires engine <-> lp_vault, configures feeds,
    enables commit-reveal LP Queue, registers all 7 markets + risk guards + CoW/ugnot/RFQ settings,
    and optionally sets a governance timelock delay or seeds LP from existing deployer aUSDC balance.
#>
[CmdletBinding()]
param(
    [string]$Namespace = "nym-astro000",
    [string]$Prefix = "astroperp_v2",
    [string]$BasePrefix = "",
    [string]$StablecoinRealm = "",
    [string]$OracleNamespace = "",
    [string]$OraclePrefix = "astrooracle",
    [string]$ChainID = "gnoland-1",
    [string]$Remote = "https://rpc.gno.land:443",
    [string]$BoltUrl = "https://astroteam.site/api/mainnet/bolt",
    [Parameter(Mandatory = $true)][string]$KeyName,
    [string]$HomeDir = "",
    [string]$Password = "",
    [switch]$InsecurePasswordStdin,
    [string]$GasFee = "100000ugnot",
    [string]$GasWanted = "25000000",
    [string]$MaxDeposit = "20000000ugnot",
    [int64]$TimelockDelaySec = 0,
    [uint64]$SeedLPJuniorAusdc = 0,
    [uint64]$SeedLPSeniorAusdc = 0,
    [string]$GnokeyBin = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$Namespace = $Namespace.Trim().Trim('/')
$Prefix = $Prefix.Trim().Trim('/')
$BasePrefix = $BasePrefix.Trim().Trim('/')
$StablecoinRealm = $StablecoinRealm.Trim().Trim('/')
$OraclePrefix = $OraclePrefix.Trim().Trim('/')
$EffectiveBasePrefix = if ([string]::IsNullOrWhiteSpace($BasePrefix)) { $Prefix } else { $BasePrefix }
if ([string]::IsNullOrWhiteSpace($OracleNamespace)) {
    $OracleNamespace = $Namespace
} else {
    $OracleNamespace = $OracleNamespace.Trim().Trim('/')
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

$AusdcPath   = if (-not [string]::IsNullOrWhiteSpace($StablecoinRealm)) { $StablecoinRealm } else { "gno.land/r/$Namespace/$Prefix/ausdc" }
$AdapterPath = "gno.land/r/$Namespace/$EffectiveBasePrefix/oracle_adapter"
$VaultPath   = "gno.land/r/$Namespace/$Prefix/lp_vault"
$EnginePath  = "gno.land/r/$Namespace/$Prefix/engine"
$OraclePath  = "gno.land/r/$OracleNamespace/$OraclePrefix/oracle_v2"

function Query-QEvalRaw {
    param([string]$Expr)
    $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($Expr))
    $body = @{ jsonrpc = "2.0"; id = "boot"; method = "abci_query"; params = @{ path = "vm/qeval"; data = $b64 } } | ConvertTo-Json -Compress
    $resp = Invoke-RestMethod -Uri $Remote -Method Post -ContentType "application/json" -Body $body -TimeoutSec 12
    $rpcErr = Get-PropVal $resp "error"
    if ($rpcErr) { throw "RPC error querying $Expr : $(Get-PropVal $rpcErr 'message' $rpcErr)" }
    $rb = $resp.result.response.ResponseBase
    $rbErr = Get-PropVal $rb "Error"
    if ($rbErr) { throw "QEval error on $Expr : $($rbErr | ConvertTo-Json -Compress)" }
    $rawB64 = [string](Get-PropVal $rb "Data" "")
    if ([string]::IsNullOrWhiteSpace($rawB64)) { return "" }
    return [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($rawB64)).Trim()
}

function Query-QEvalJSON {
    param([string]$Expr)
    $raw = Query-QEvalRaw -Expr $Expr
    if ($raw -match '^\((.+)\s+string\)$') {
        $unq = $Matches[1] | ConvertFrom-Json
        return ($unq | ConvertFrom-Json)
    }
    return ($raw | ConvertFrom-Json)
}

function Get-PropVal {
    param($Obj, [string]$Name, $Default = $null)
    if ($null -eq $Obj -or $null -eq $Obj.PSObject.Properties[$Name]) { return $Default }
    return $Obj.$Name
}

function Invoke-RealmCall {
    param([string]$PkgPath, [string]$Func, [string[]]$CallArgs = @())
    $cmdArgs = @("maketx", "call", "-pkgpath", $PkgPath, "-func", $Func)
    foreach ($a in $CallArgs) { $cmdArgs += "-args=$a" }
    $cmdArgs += @("-gas-fee", $GasFee, "-gas-wanted", $GasWanted, "-max-deposit", $MaxDeposit, "-chainid", $ChainID, "-remote", $Remote, "-broadcast")
    if (-not [string]::IsNullOrWhiteSpace($HomeDir)) { $cmdArgs += @("-home", $HomeDir) }
    if ($InsecurePasswordStdin -or -not [string]::IsNullOrWhiteSpace($Password)) { $cmdArgs += "-insecure-password-stdin=true" }
    $cmdArgs += $KeyName

    Write-Host " -> $PkgPath.$Func($($CallArgs -join ', '))" -ForegroundColor Yellow
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if ($InsecurePasswordStdin -or -not [string]::IsNullOrWhiteSpace($Password)) {
            $out = ($Password + "`n") | & $GnokeyBin @cmdArgs 2>&1
        } else {
            $out = & $GnokeyBin @cmdArgs 2>&1
        }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    $out | ForEach-Object { Write-Host "    $_" }
    if ($code -ne 0) { throw "gnokey call failed for $PkgPath.$Func (exit=$code)" }
}

Write-Host "==> [1/5] Checking enabled realms & AstroOracle domain for $ChainID..." -ForegroundColor Cyan
$engineState = Query-QEvalJSON "$EnginePath.ExportStateJSON()"
$vaultState  = Query-QEvalJSON "$VaultPath.ExportVaultJSON(`"`")"
$marketsWrap = Query-QEvalJSON "$EnginePath.ExportMarketsJSON()"

try {
    $oraState = Query-QEvalJSON "$OraclePath.ExportStateJSON()"
    $oraChain = [string](Get-PropVal $oraState "chain_id" "")
    if ($oraChain -and $oraChain -ne $ChainID) {
        Write-Warning "AstroOracle on-chain chain_id '$oraChain' differs from '$ChainID'! Signed ticks must match '$ChainID'."
    }
} catch {
    Write-Warning "Could not query $OraclePath.ExportStateJSON() - ensure AstroOracle oracle_v2 is enabled and relayers sign for chain_id '$ChainID'."
}

try {
    $ticksResp = Invoke-RestMethod -Uri ($BoltUrl.TrimEnd('/') + "/v1/ticks") -TimeoutSec 8
    $ticksArr = Get-PropVal $ticksResp "ticks" @()
    $firstChain = if ($ticksArr -and $ticksArr.Count -gt 0) { [string](Get-PropVal $ticksArr[0] "chain_id" "") } else { "" }
    if ($firstChain -and $firstChain -ne $ChainID) {
        Write-Warning "AstroOracle Bolt relayer ($BoltUrl) appears bound to chain_id '$firstChain' instead of '$ChainID'! Deploy/point a '$ChainID' AstroOracle relayer before trading."
    }
} catch {
    Write-Warning "Bolt relayer pre-check skipped ($BoltUrl unreachable)."
}

Write-Host "==> [2/5] Wiring lp_vault <-> engine and configuring Oracle feeds..." -ForegroundColor Cyan
$engineAddr = [string]$engineState.self_address
$vaultAddr  = [string]$vaultState.self_address
if ([string]$vaultState.engine -ne $engineAddr) {
    Invoke-RealmCall -PkgPath $VaultPath -Func "SetEngine" -CallArgs @($engineAddr)
} else {
    Write-Host "[SKIP] Vault engine already set to $engineAddr" -ForegroundColor DarkGray
}
if ([string]$engineState.vault -ne $vaultAddr) {
    Invoke-RealmCall -PkgPath $EnginePath -Func "SetVaultAddress" -CallArgs @($vaultAddr)
} else {
    Write-Host "[SKIP] Engine vault already set to $vaultAddr" -ForegroundColor DarkGray
}

$configuredFeeds = New-Object 'System.Collections.Generic.HashSet[string]'
try {
    $adapterJson = Query-QEvalJSON "$AdapterPath.ExportAdapterJSON()"
    if ($adapterJson -and $adapterJson.policies) {
        foreach ($pol in $adapterJson.policies) {
            if ([int64](Get-PropVal $pol "max_age_sec" 0) -gt 0 -and $pol.feed_id) {
                [void]$configuredFeeds.Add([string]$pol.feed_id)
            }
        }
    }
} catch {
    Write-Warning "Could not read $AdapterPath.ExportAdapterJSON() ($_); will call ConfigureFeed."
}

foreach ($feed in @("BTC/USD", "ETH/USD", "ATOM/USD", "GNOT/USD", "USDC/USD")) {
    if ($configuredFeeds.Contains($feed)) {
        Write-Host "[SKIP] Oracle adapter feed already configured: $feed" -ForegroundColor DarkGray
    } else {
        Invoke-RealmCall -PkgPath $AdapterPath -Func "ConfigureFeed" -CallArgs @($feed, "60", "0", "false", "0", "0", "0")
    }
}

Write-Host "==> [3/5] Registering 7 AstroPerp markets + risk guards (idempotent)..." -ForegroundColor Cyan
$existingIds = @()
if ($marketsWrap -and $marketsWrap.markets) {
    foreach ($em in $marketsWrap.markets) { $existingIds += [string]$em.market_id }
}

$markets = @(
    @("BTC-USD",  "BTC/USD",  "250000", "150", "6",  "50",  "800000000000000", "10000", "3000", "40000000000000", "40000000000000", "1000000000", "1", "6", "45"),
    @("ETH-USD",  "ETH/USD",  "200000", "200", "6",  "50",  "500000000000000", "10000", "3000", "35000000000000", "35000000000000", "1000000000", "1", "6", "45"),
    @("ATOM-USD", "ATOM/USD", "100000", "400", "8",  "100", "150000000000000", "15000", "4000", "20000000000000", "20000000000000", "1000000000", "1", "6", "45"),
    @("GNOT-USD", "GNOT/USD", "50000",  "800", "10", "150", "50000000000000",  "20000", "5000", "10000000000000", "10000000000000", "1000000000", "1", "6", "45")
)
foreach ($m in $markets) {
    if ($existingIds -contains $m[0]) {
        Write-Host "[SKIP] Market exists: $($m[0])" -ForegroundColor DarkGray
    } else {
        Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterMarket" -CallArgs $m
    }
}

$ratioMarkets = @(
    @("ETH-BTC",   "ETH/USD",  "BTC/USD",  "3", "200000", "200", "6",  "50",  "400000000000000", "10000", "3000", "25000000000000", "25000000000000", "1000000000", "1", "6", "45"),
    @("GNOT-ATOM", "GNOT/USD", "ATOM/USD", "3", "50000",  "800", "10", "150", "50000000000000",  "15000", "4000", "10000000000000", "10000000000000", "1000000000", "1", "6", "45"),
    @("BTC-GNOT",  "BTC/USD",  "GNOT/USD", "3", "50000",  "800", "10", "150", "75000000000000",  "15000", "4000", "10000000000000", "10000000000000", "1000000000", "1", "6", "45")
)
foreach ($rm in $ratioMarkets) {
    if ($existingIds -contains $rm[0]) {
        Write-Host "[SKIP] Ratio market exists: $($rm[0])" -ForegroundColor DarkGray
    } else {
        Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterRatioMarket" -CallArgs $rm
    }
}

$marketsWrap = Query-QEvalJSON "$EnginePath.ExportMarketsJSON()"
$mktMap = @{}
foreach ($em in $marketsWrap.markets) { $mktMap[[string]$em.market_id] = $em }

$softConfigs = @{
    "BTC-USD"   = @("15000", "2500", "30")
    "ETH-USD"   = @("15000", "2500", "30")
    "ETH-BTC"   = @("15000", "2500", "30")
    "ATOM-USD"  = @("15000", "2500", "50")
    "GNOT-USD"  = @("15000", "2500", "75")
    "GNOT-ATOM" = @("15000", "2500", "75")
    "BTC-GNOT"  = @("15000", "2500", "75")
}
foreach ($mid in $softConfigs.Keys) {
    $cur = $mktMap[$mid]
    if ([int64](Get-PropVal $cur "loss_rebate_bps" 0) -eq 0) {
        Invoke-RealmCall -PkgPath $EnginePath -Func "SetSkewIncentives" -CallArgs @($mid, "5000", "0", "2000", "300", "1000")
    }
    if ([int64](Get-PropVal $cur "soft_liq_factor_bps" 0) -le 10000) {
        $sc = $softConfigs[$mid]
        Invoke-RealmCall -PkgPath $EnginePath -Func "SetSoftLiqConfig" -CallArgs @($mid, $sc[0], $sc[1], $sc[2])
    }
    if ([int64](Get-PropVal $cur "cow_trader_window_sec" 0) -eq 0) {
        Invoke-RealmCall -PkgPath $EnginePath -Func "SetCowDiscountGuard" -CallArgs @($mid, "3600", "25000000000000", "30", "120", "120")
    }
    if ([int64](Get-PropVal $cur "max_ugnot_long_oi_usd" 0) -eq 0) {
        $lCap = [int64]([decimal](Get-PropVal $cur "max_long_oi_usd" 0) / 4)
        $sCap = [int64]([decimal](Get-PropVal $cur "max_short_oi_usd" 0) / 4)
        if ($lCap -gt 0 -and $sCap -gt 0) {
            Invoke-RealmCall -PkgPath $EnginePath -Func "SetMarketUgnotOICaps" -CallArgs @($mid, "$lCap", "$sCap")
        }
    }
}

Write-Host "==> [4/5] Enabling LP commit-reveal queue, ugnot risk caps & RFQ..." -ForegroundColor Cyan
if (-not [bool](Get-PropVal $engineState "lp_commit_required" $false)) {
    Invoke-RealmCall -PkgPath $EnginePath -Func "SetLPQueueConfig" -CallArgs @("true", "1", "6", "45")
}
if ([int64](Get-PropVal $vaultState "max_ugnot_oi_bps" 0) -eq 0) {
    Invoke-RealmCall -PkgPath $VaultPath -Func "SetUgnotRiskConfig" -CallArgs @("2000", "10000000000", "250000000000")
}
if (-not [bool](Get-PropVal $engineState "rfq_enabled" $false)) {
    Invoke-RealmCall -PkgPath $EnginePath -Func "SetRFQConfig" -CallArgs @("true", "2", "1", "100")
}

Write-Host "==> [5/5] Optional LP seed & governance timelock activation..." -ForegroundColor Cyan
if ($SeedLPJuniorAusdc -gt 0 -and [int64]$vaultState.alp_total_supply -eq 0) {
    Invoke-RealmCall -PkgPath $AusdcPath -Func "Approve" -CallArgs @($vaultAddr, "$SeedLPJuniorAusdc")
    Invoke-RealmCall -PkgPath $EnginePath -Func "DepositLP" -CallArgs @("$SeedLPJuniorAusdc", "")
}
if ($SeedLPSeniorAusdc -gt 0 -and [int64](Get-PropVal $vaultState "salp_total_supply" 0) -eq 0) {
    Invoke-RealmCall -PkgPath $AusdcPath -Func "Approve" -CallArgs @($vaultAddr, "$SeedLPSeniorAusdc")
    Invoke-RealmCall -PkgPath $EnginePath -Func "DepositLPTranche" -CallArgs @("SENIOR", "$SeedLPSeniorAusdc", "")
}
if ($TimelockDelaySec -gt 0) {
    $curDelay = Query-QEvalRaw -Expr "$VaultPath.TimelockDelaySec()"
    if ($curDelay -match '^\((0)\s+int64\)') {
        Invoke-RealmCall -PkgPath $VaultPath -Func "SetTimelockDelay" -CallArgs @("$TimelockDelaySec")
    } else {
        Write-Host "[SKIP] Vault timelock delay already configured: $curDelay" -ForegroundColor DarkGray
    }
}

Write-Host "==> Mainnet bootstrap complete for $Namespace/$Prefix ($ChainID)." -ForegroundColor Green
