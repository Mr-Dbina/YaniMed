<#PSScriptInfo
.VERSION 1.0
.GUID 8f3a7b2c-9d4e-4f1a-8b6c-2e5f7a9b1c3d
.AUTHOR YaniMed Automation
.COPYRIGHT (c) 2026
.TAGS YaniMed, Automation, Startup
.LICENSE UNLICENSED
.PROJECTURI https://github.com/YaniMed
#>
<#
.SYNOPSIS
Starts YaniMed API and Web servers as hidden background processes.

.DESCRIPTION
Launches production builds of yanimed-api (127.0.0.1:3000) and yanimed-web (127.0.0.1:3001)
as hidden background processes. Implements single-instance guards, size-based log rotation,
and PID tracking for clean shutdown via stop-yanimed.ps1.

.NOTES
- Run directly or via Task Scheduler at user logon.
- Requires: npm run build completed in both yanimed-api and yanimed-web.
- Logs written to C:\Projects\YaniMed\logs\ with rotation at 5 MB.
- PID tracking file: C:\Projects\YaniMed\logs\.yanimed-pids.json
- Backoff/restart supervision handled by Task Scheduler restart on failure.
#>

#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ── Configuration ──────────────────────────────────────────────────────────
$ProjectRoot   = 'C:\Projects\YaniMed'
$ApiDir        = Join-Path $ProjectRoot 'yanimed-api'
$WebDir        = Join-Path $ProjectRoot 'yanimed-web'
$LogsDir       = Join-Path $ProjectRoot 'logs'
$PidFile       = Join-Path $LogsDir '.yanimed-pids.json'

$ApiPort       = 3000
$WebPort       = 3001
$BindHost      = '127.0.0.1'

$LogMaxBytes   = 5MB

if (-not (Test-Path $LogsDir)) { New-Item -ItemType Directory -Path $LogsDir | Out-Null }

# ── Helpers ────────────────────────────────────────────────────────────────
function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] [$Level] $Message"
}

function Test-PortListening {
    param([string]$HostName, [int]$Port)
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Parse($HostName), $Port)
        $listener.Start()
        $listener.Stop()
        return $false
    } catch {
        return $true
    }
}

function Rotate-LogIfNeeded {
    param([string]$LogPath)
    if (Test-Path $LogPath) {
        $size = (Get-Item $LogPath).Length
        if ($size -ge $LogMaxBytes) {
            $rotated = "$LogPath.1"
            if (Test-Path $rotated) { Remove-Item $rotated -Force -ErrorAction SilentlyContinue }
            Move-Item $LogPath $rotated -Force -ErrorAction SilentlyContinue
            Write-Log "Rotated log: $LogPath -> $rotated ($([math]::Round($size/1MB,1)) MB)"
        }
    }
}

function Load-PidState {
    if (Test-Path $PidFile) {
        try {
            $json = Get-Content $PidFile -Raw | ConvertFrom-Json
            return @{
                api = $json.api
                web = $json.web
            }
        } catch {
            Write-Log "Failed to parse PID file, starting fresh" 'WARN'
        }
    }
    return @{ api = $null; web = $null }
}

function Save-PidState {
    param($stateMap)
    $ht = @{
        api = $stateMap['api']
        web = $stateMap['web']
    }
    $ht | ConvertTo-Json -Depth 3 | Set-Content $PidFile -Encoding utf8
}

function Is-ProcessAlive {
    param([int]$ProcessId)
    if ($null -eq $ProcessId -or $ProcessId -le 0) { return $false }
    try {
        $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
        return $null -ne $proc -and -not $proc.HasExited
    } catch { return $false }
}

# ── Single-Instance Guard ──────────────────────────────────────────────────
$state = Load-PidState
$apiSupervisorAlive = Is-ProcessAlive -ProcessId $state['api']
$webSupervisorAlive = Is-ProcessAlive -ProcessId $state['web']

$apiPortHeld = Test-PortListening -HostName $BindHost -Port $ApiPort
$webPortHeld = Test-PortListening -HostName $BindHost -Port $WebPort

$startApi = $true
$startWeb = $true

if ($apiSupervisorAlive -and $apiPortHeld) {
    Write-Log "API server (PID $($state['api'])) already running on ${BindHost}:${ApiPort}, skipping start"
    $startApi = $false
} elseif ($apiPortHeld -and -not $apiSupervisorAlive) {
    Write-Log "Port ${BindHost}:${ApiPort} is held by external process; skipping API launch" 'WARN'
    $startApi = $false
}

if ($webSupervisorAlive -and $webPortHeld) {
    Write-Log "Web server (PID $($state['web'])) already running on ${BindHost}:${WebPort}, skipping start"
    $startWeb = $false
} elseif ($webPortHeld -and -not $webSupervisorAlive) {
    Write-Log "Port ${BindHost}:${WebPort} is held by external process; skipping Web launch" 'WARN'
    $startWeb = $false
}

if (-not $startApi -and -not $startWeb) {
    Write-Log "Both services already running or ports held. Exiting."
    exit 0
}

# ── Launch Hidden Processes Direct ──────────────────────────────────────────
# Launches node.exe directly using Start-Process with -WindowStyle Hidden for
# zero visible windows and file redirection for logs.

if ($startApi) {
    $stdoutLog = Join-Path $LogsDir 'api.stdout.log'
    $stderrLog = Join-Path $LogsDir 'api.stderr.log'
    Rotate-LogIfNeeded $stdoutLog
    Rotate-LogIfNeeded $stderrLog

    $nodeExe = (Get-Command node).Source
    $proc = Start-Process -FilePath $nodeExe `
        -ArgumentList 'dist/main.js' `
        -WorkingDirectory $ApiDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $stdoutLog `
        -RedirectStandardError $stderrLog `
        -PassThru

    $state['api'] = $proc.Id
    Write-Log "API server launched with process ID $($proc.Id)"
}

if ($startWeb) {
    $stdoutLog = Join-Path $LogsDir 'web.stdout.log'
    $stderrLog = Join-Path $LogsDir 'web.stderr.log'
    Rotate-LogIfNeeded $stdoutLog
    Rotate-LogIfNeeded $stderrLog

    $nodeExe = (Get-Command node).Source
    $proc = Start-Process -FilePath $nodeExe `
        -ArgumentList 'node_modules/next/dist/bin/next', 'start', '--port', '3001', '-H', '127.0.0.1' `
        -WorkingDirectory $WebDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $stdoutLog `
        -RedirectStandardError $stderrLog `
        -PassThru

    $state['web'] = $proc.Id
    Write-Log "Web server launched with process ID $($proc.Id)"
}

Save-PidState $state
Write-Log "Start complete. Tracked PIDs: API=$($state['api']), Web=$($state['web'])"
exit 0