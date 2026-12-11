<#
.SYNOPSIS
    Two-step admin handover and guardian assignment helper for AstroPerp Onyx realms.
.DESCRIPTION
    Supports Propose (ProposeAdmin across 4 realms), Accept (AcceptAdmin across 4 realms),
    and SetGuardian (SetGuardian across oracle_adapter, lp_vault, engine — ausdc has no guardian).
    Defaults to -DryRun:$true so commands are printed without broadcasting.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("Propose", "Accept", "SetGuardian")]
    [string]$Action,
    [string]$Candidate = "",
    [string]$KeyName = "",
    [string]$HomeDir = "",
    [string]$GnokeyBin = "",
    [string]$RpcUrl = "https://gno.rpc.testnet.cumulo.me:443",
    [string]$ChainID = "onyx-1",
    [string]$Namespace = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x",
    [string]$Prefix = "astroperp_v3",
    [bool]$DryRun = $true
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not $GnokeyBin) {
    $v181 = "C:\Users\Hi\.astrooracle-onyx-home\bin\gnokey.exe"
    if (Test-Path $v181) {
        $GnokeyBin = $v181
    } else {
        $GnokeyBin = "gnokey"
    }
}

if (($Action -eq "Propose" -or $Action -eq "SetGuardian")) {
    if (-not $Candidate -or $Candidate -notmatch '^g1[a-z0-9]{38}$') {
        throw "Action '$Action' requires a valid g1... bech32 -Candidate address."
    }
}

if (-not $DryRun -and -not $KeyName) {
    throw "Broadcasting with -DryRun:`$false requires -KeyName."
}

$keyRef = if ($KeyName) { $KeyName } else { "<your-key>" }

switch ($Action) {
    "Propose" {
        $realms = @("ausdc", "oracle_adapter", "lp_vault", "engine")
        $func = "ProposeAdmin"
        $fnArgs = @($Candidate)
    }
    "Accept" {
        $realms = @("ausdc", "oracle_adapter", "lp_vault", "engine")
        $func = "AcceptAdmin"
        $fnArgs = @()
    }
    "SetGuardian" {
        $realms = @("oracle_adapter", "lp_vault", "engine")
        $func = "SetGuardian"
        $fnArgs = @($Candidate)
    }
}

$pw = ""
if (-not $DryRun) {
    $sec = Read-Host -Prompt "Enter gnokey password for '$keyRef'" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
        $pw = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

foreach ($r in $realms) {
    $pkgPath = "gno.land/r/$Namespace/$Prefix/$r"
    $cmdArgs = @(
        "maketx", "call",
        "-pkgpath", $pkgPath,
        "-func", $func
    )
    foreach ($a in $fnArgs) {
        $cmdArgs += "-args=$a"
    }
    $cmdArgs += @(
        "-gas-fee", "1000000ugnot",
        "-gas-wanted", "20000000",
        "-max-deposit", "5000000ugnot",
        "-chainid", $ChainID,
        "-remote", $RpcUrl,
        "-broadcast"
    )
    if ($HomeDir) {
        $cmdArgs += @("-home", $HomeDir)
    }
    if (-not $DryRun) {
        $cmdArgs += "-insecure-password-stdin=true"
    }
    $cmdArgs += $keyRef

    if ($DryRun) {
        $quoted = $cmdArgs | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }
        Write-Host "[DRY-RUN] $GnokeyBin $($quoted -join ' ')" -ForegroundColor Cyan
        continue
    }

    Write-Host "Executing $pkgPath.$func ..." -ForegroundColor Yellow
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $output = ($pw + "`n") | & $GnokeyBin @cmdArgs 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if ($code -ne 0) {
        throw "gnokey call failed for $pkgPath.$func (exit=$code): $($output -join ' ')"
    }
    Write-Host "OK: $($output -join ' ')" -ForegroundColor Green
}
