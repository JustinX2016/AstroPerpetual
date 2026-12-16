<#
.SYNOPSIS
    Starts local AstroPerp off-chain services (astro-keeper, astro-indexer) and the React UI dev server.
.DESCRIPTION
    Defaults keeper to -DryRun so no transactions are broadcast without explicit -Broadcast.
#>
[CmdletBinding()]
param(
    [string]$RpcUrl = "https://gno.rpc.testnet.cumulo.me:443,https://gnoland-testnet-rpc.itrocket.net:443,https://rpc.onyx.testnets.gno.land:443",
    [string]$ChainID = "onyx-1",
    [string]$EngineRealm = "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
    [string]$VaultRealm = "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/lp_vault",
    [string]$PullUrl = "https://astro-oracle-six.vercel.app/api/pull",
    [string]$BoltUrl = "https://astro-oracle-six.vercel.app/api/bolt",
    [string]$IndexerAddr = "127.0.0.1:8092",
    [string]$KeeperListen = "127.0.0.1:8091",
    [string]$GnokeyBin = "",
    [string]$HomeDir = "",
    [string]$KeyName = "deployer",
    [string]$Password = "",
    [switch]$Broadcast,
    [switch]$SkipWeb
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$OffchainDir = Join-Path $RepoRoot "offchain"
$WebDir = Join-Path $RepoRoot "web"
$EnvOnyx = Join-Path $RepoRoot ".env.onyx"

if (-not $GnokeyBin) {
    $v181 = "C:\Users\Hi\.astrooracle-onyx-home\bin\gnokey.exe"
    if (Test-Path $v181) {
        $GnokeyBin = $v181
    } else {
        $GnokeyBin = "gnokey"
    }
}

# Load overrides from .env.onyx if present (prepending GNO_RPC_URL rather than dropping fallbacks)
if (Test-Path $EnvOnyx) {
    Get-Content $EnvOnyx | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $k = $parts[0].Trim()
            $v = $parts[1].Trim()
            switch ($k) {
                "GNO_RPC_URL" {
                    if (-not $PSBoundParameters.ContainsKey("RpcUrl") -and $v) {
                        $existing = @($RpcUrl.Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -ne $v })
                        $RpcUrl = (@($v) + $existing) -join ","
                    }
                }
                "GNO_CHAIN_ID"           { if (-not $PSBoundParameters.ContainsKey("ChainID") -and $v) { $ChainID = $v } }
                "ASTROPERP_ENGINE_REALM" { if (-not $PSBoundParameters.ContainsKey("EngineRealm") -and $v) { $EngineRealm = $v } }
                "ASTROPERP_VAULT_REALM"  { if (-not $PSBoundParameters.ContainsKey("VaultRealm") -and $v) { $VaultRealm = $v } }
            }
        }
    }
}

$BinDir = Join-Path $RepoRoot "build\bin"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

Write-Host "=== Building off-chain Go binaries (CGO_ENABLED=0) ===" -ForegroundColor Cyan
Push-Location $OffchainDir
try {
    $env:CGO_ENABLED = "0"
    & go build -o (Join-Path $BinDir "astro-keeper.exe") .\cmd\astro-keeper
    if ($LASTEXITCODE -ne 0) { throw "Failed building astro-keeper" }
    & go build -o (Join-Path $BinDir "astro-indexer.exe") .\cmd\astro-indexer
    if ($LASTEXITCODE -ne 0) { throw "Failed building astro-indexer" }
    & go build -o (Join-Path $BinDir "astro-solvency.exe") .\cmd\astro-solvency
    if ($LASTEXITCODE -ne 0) { throw "Failed building astro-solvency" }
} finally {
    Pop-Location
}

$dryRunFlag = if ($Broadcast) { "false" } else { "true" }
$keeperArgs = @(
    "-rpc", $RpcUrl,
    "-chain-id", $ChainID,
    "-engine", $EngineRealm,
    "-vault", $VaultRealm,
    "-agg-url", $PullUrl,
    "-bolt-url", $BoltUrl,
    "-gnokey-bin", $GnokeyBin,
    "-key", $KeyName,
    "-listen", $KeeperListen,
    "-dry-run=$dryRunFlag"
)
if ($HomeDir) {
    $keeperArgs += @("-home", $HomeDir)
}

$indexerArgs = @(
    "-rpc", $RpcUrl,
    "-engine", $EngineRealm,
    "-vault", $VaultRealm,
    "-agg-url", $PullUrl,
    "-bolt-url", $BoltUrl,
    "-listen", $IndexerAddr
)

$prevKeeperPw = $env:ASTROPERP_KEEPER_PASSWORD
$procs = @()
try {
    if ($Password) {
        $env:ASTROPERP_KEEPER_PASSWORD = $Password
    }

    Write-Host "Starting astro-indexer on $IndexerAddr ..." -ForegroundColor Green
    $procs += Start-Process -FilePath (Join-Path $BinDir "astro-indexer.exe") -ArgumentList $indexerArgs -NoNewWindow -PassThru

    Write-Host "Starting astro-keeper (dry-run=$dryRunFlag, listen=$KeeperListen) ..." -ForegroundColor Green
    $procs += Start-Process -FilePath (Join-Path $BinDir "astro-keeper.exe") -ArgumentList $keeperArgs -NoNewWindow -PassThru

    if (-not $SkipWeb) {
        Write-Host "Starting AstroPerp web dev server (Vite) ..." -ForegroundColor Green
        Push-Location $WebDir
        try {
            & npm run dev
        } finally {
            Pop-Location
        }
    } else {
        Write-Host "Services running in background. Press Ctrl+C to stop." -ForegroundColor Yellow
        while ($true) { Start-Sleep -Seconds 2 }
    }
} finally {
    if ($null -eq $prevKeeperPw) {
        Remove-Item Env:\ASTROPERP_KEEPER_PASSWORD -ErrorAction SilentlyContinue
    } else {
        $env:ASTROPERP_KEEPER_PASSWORD = $prevKeeperPw
    }
    foreach ($p in $procs) {
        if ($null -ne $p -and -not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
