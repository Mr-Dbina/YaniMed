<#PSScriptInfo
.VERSION 1.0
.GUID a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d
.AUTHOR YaniMed Automation
.COPYRIGHT (c) 2026
.TAGS YaniMed, Automation, Update, Deploy
.LICENSE UNLICENSED
.PROJECTURI https://github.com/YaniMed
#>
<#
.SYNOPSIS
Builds and restarts YaniMed API and Web servers with zero-downtime safety.

.DESCRIPTION
Runs production builds for both yanimed-api and yanimed-web while existing servers
continue running. On build failure: exits non-zero, leaves live servers untouched.
On success: stops servers via stop-yanimed.ps1, starts via start-yanimed.ps1,
polls HTTP readiness on 127.0.0.1:3000 (API) and 127.0.0.1:3001 (Web) for ~60s.

.NOTES
- IMPORTANT: Next.js bakes NEXT_PUBLIC_* environment variables at BUILD TIME.
  Whenever any NEXT_PUBLIC_* variable changes, you MUST run this script to rebuild
  the web application. The API does not have this constraint (variables read at runtime).
- Run this script after any code changes to deploy updates.
- Requires: Node.js, npm, and both projects already built once (for initial start).
#>

#Requires -Version 5.1
Set-StrictMode -Version Latest
# Note: $ErrorActionPreference intentionally 'Continue' here so npm warnings on stderr
# don't abort the script. Build failures are detected via $LASTEXITCODE in Invoke-Build.
$ErrorActionPreference = 'Continue'

# ── Configuration ──────────────────────────────────────────────────────────
$ProjectRoot  = 'C:\Projects\YaniMed'
$ApiDir       = Join-Path $ProjectRoot 'yanimed-api'
$WebDir       = Join-Path $ProjectRoot 'yanimed-web'
$ScriptsDir   = Join-Path $ProjectRoot 'scripts'
$LogsDir      = Join-Path $ProjectRoot 'logs'

$ApiHealthUrl = 'http://127.0.0.1:3000'          # Root endpoint responds (any HTTP = listening)
$WebHealthUrl = 'http://127.0.0.1:3001'          # Next.js root page
$HealthTimeout = 60                              # seconds
$PollInterval  = 2                               # seconds

# ── Helpers ────────────────────────────────────────────────────────────────
function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] [$Level] $Message"
}

function Invoke-Build {
    param([string]$Name, [string]$Dir, [string]$Script = 'build')
    Write-Log "Building $Name in $Dir..."
    Push-Location $Dir
    try {
        $result = & npm run $Script 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($exitCode -ne 0) {
        Write-Log "$Name BUILD FAILED (exit $exitCode):" 'ERROR'
        $result | ForEach-Object { Write-Log "  $_" 'ERROR' }
        return $false
    }
    Write-Log "$Name build succeeded"
    return $true
}

function Test-HealthEndpoint {
    param([string]$Url, [string]$Label)
    try {
        $response = Invoke-WebRequest -Uri $Url -Method Head -TimeoutSec 5 -ErrorAction Stop -UseBasicParsing
        # Any HTTP response (200, 3xx, 401, 404, 500) means server is listening
        return $true
    } catch {
        return $false
    }
}

function Wait-ForHealthy {
    param([string]$Url, [string]$Label, [int]$TimeoutSeconds)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    Write-Log "Polling $Label at $Url (timeout ${TimeoutSeconds}s)..."
    while ((Get-Date) -lt $deadline) {
        if (Test-HealthEndpoint $Url $Label) {
            Write-Log "$Label is HEALTHY"
            return $true
        }
        Start-Sleep -Seconds $PollInterval
    }
    Write-Log "$Label FAILED to become healthy within ${TimeoutSeconds}s" 'ERROR'
    return $false
}

# ── Main ───────────────────────────────────────────────────────────────────
Write-Log "=== update-yanimed.ps1 starting ==="
Write-Log "Project root: $ProjectRoot"
Write-Log "NOTE: NEXT_PUBLIC_* variables are baked at build time. Rebuild required on change."

# Step 1: Build API (while servers run)
if (-not (Invoke-Build -Name 'yanimed-api' -Dir $ApiDir)) {
    Write-Log "API build failed. Live servers left running. Check logs in $LogsDir" 'ERROR'
    exit 1
}

# Step 2: Build Web (while servers run)
if (-not (Invoke-Build -Name 'yanimed-web' -Dir $WebDir)) {
    Write-Log "Web build failed. Live servers left running. Check logs in $LogsDir" 'ERROR'
    exit 1
}

# Both builds succeeded - now restart servers
Write-Log "Both builds succeeded. Restarting servers..."

# Step 3: Stop existing servers
Write-Log "Stopping existing servers..."
& "$ScriptsDir\stop-yanimed.ps1"
if ($LASTEXITCODE -ne 0) {
    Write-Log "stop-yanimed.ps1 returned non-zero, continuing anyway..." 'WARN'
}

# Step 4: Start new servers
Write-Log "Starting updated servers..."
& "$ScriptsDir\start-yanimed.ps1"
if ($LASTEXITCODE -ne 0) {
    Write-Log "start-yanimed.ps1 failed to launch supervisors" 'ERROR'
    exit 1
}

# Give supervisors a moment to spawn child processes
Start-Sleep -Seconds 3

# Step 5: Poll health endpoints
$apiOk = Wait-ForHealthy -Url $ApiHealthUrl -Label 'API' -TimeoutSeconds $HealthTimeout
$webOk = Wait-ForHealthy -Url $WebHealthUrl -Label 'Web' -TimeoutSeconds $HealthTimeout

if ($apiOk -and $webOk) {
    Write-Log ""
    Write-Log "=================================================="
    Write-Log "Update complete. Hard-refresh the app (Ctrl+Shift+R) or reopen the PWA."
    Write-Log "=================================================="
    Write-Log ""
    exit 0
} else {
    Write-Log ""
    Write-Log "=================================================="
    Write-Log "UPDATE FAILED: One or more services did not become healthy."
    Write-Log "Check logs in: $LogsDir"
    Write-Log "  API stdout:  $LogsDir\api.stdout.log"
    Write-Log "  API stderr:  $LogsDir\api.stderr.log"
    Write-Log "  Web stdout:  $LogsDir\web.stdout.log"
    Write-Log "  Web stderr:  $LogsDir\web.stderr.log"
    Write-Log "=================================================="
    Write-Log ""
    exit 1
}