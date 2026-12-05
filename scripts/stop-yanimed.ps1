<#PSScriptInfo
.VERSION 1.0
.GUID 9e4b8c3d-0e5f-4a2b-9c7d-3f6a8b0c2d4e
.AUTHOR YaniMed Automation
.COPYRIGHT (c) 2026
.TAGS YaniMed, Automation, Shutdown
.LICENSE UNLICENSED
.PROJECTURI https://github.com/YaniMed
#>
<#
.SYNOPSIS
Stops YaniMed API and Web servers using tracked PIDs only.

.DESCRIPTION
Reads the PID tracking file created by start-yanimed.ps1 and terminates ONLY the
supervisor processes and their child process trees. Does NOT kill unrelated node.exe
processes. Frees ports 3000 and 3001. Removes the PID tracking file on completion.

.NOTES
- Companion to start-yanimed.ps1 and update-yanimed.ps1.
- Safe to run multiple times (idempotent).
#>

#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'  # Continue on individual stop failures

# ── Configuration ──────────────────────────────────────────────────────────
$ProjectRoot = 'C:\Projects\YaniMed'
$LogsDir     = Join-Path $ProjectRoot 'logs'
$PidFile     = Join-Path $LogsDir '.yanimed-pids.json'

$ApiPort     = 3000
$WebPort     = 3001
$BindHost    = '127.0.0.1'

# ── Helpers ────────────────────────────────────────────────────────────────
function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] [$Level] $Message"
}

function Get-ProcessTree {
    param([int]$ParentPid)
    $children = @()
    try {
        $procs = Get-CimInstance Win32_Process -Filter "ParentProcessId = $ParentPid" -ErrorAction SilentlyContinue
        foreach ($proc in $procs) {
            $children += $proc.ProcessId
            $children += Get-ProcessTree -ParentPid $proc.ProcessId
        }
    } catch {}
    return $children
}

function Stop-ProcessTree {
    param([int]$ProcessId, [string]$Label)
    if ($null -eq $ProcessId -or $ProcessId -le 0) { return }
    $allPids = @($ProcessId) + (Get-ProcessTree -ParentPid $ProcessId)
    $stopped = @()
    foreach ($candidatePid in $allPids) {
        try {
            $proc = Get-Process -Id $candidatePid -ErrorAction SilentlyContinue
            if ($null -ne $proc -and -not $proc.HasExited) {
                Stop-Process -Id $candidatePid -Force -ErrorAction SilentlyContinue
                $stopped += $candidatePid
            }
        } catch {}
    }
    if ($stopped.Count -gt 0) {
        Write-Log "Stopped $Label process tree: $($stopped -join ', ')"
    } else {
        Write-Log "No living processes found for $Label (PID $ProcessId)"
    }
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

function Wait-PortFree {
    param([string]$HostName, [int]$Port, [int]$TimeoutSeconds = 10)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (-not (Test-PortListening -HostName $HostName -Port $Port)) { return $true }
        Start-Sleep -Seconds 1
    }
    return $false
}

# ── Main ───────────────────────────────────────────────────────────────────
Write-Log "=== stop-yanimed.ps1 starting ==="

if (-not (Test-Path $PidFile)) {
    Write-Log "PID file not found at $PidFile. Nothing to stop."
    # Still verify ports are free
    if (Test-PortListening -HostName $BindHost -Port $ApiPort) {
        Write-Log "WARNING: Port ${BindHost}:${ApiPort} still in use (not by tracked processes)" 'WARN'
    }
    if (Test-PortListening -HostName $BindHost -Port $WebPort) {
        Write-Log "WARNING: Port ${BindHost}:${WebPort} still in use (not by tracked processes)" 'WARN'
    }
    exit 0
}

$state = $null
try {
    $state = Get-Content $PidFile -Raw | ConvertFrom-Json
} catch {
    Write-Log "Failed to parse PID file: $_" 'ERROR'
    exit 1
}

if ($null -eq $state) {
    Write-Log "PID file empty or invalid" 'WARN'
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    exit 0
}

Write-Log "Loaded PID state: API=$($state.api), Web=$($state.web)"

# Stop API supervisor and its children
if ($state.api) {
    Stop-ProcessTree -ProcessId $state.api -Label 'API'
}

# Stop Web supervisor and its children
if ($state.web) {
    Stop-ProcessTree -ProcessId $state.web -Label 'Web'
}

# Wait for ports to be freed
Write-Log "Waiting for ports to be released..."
$apiFree = Wait-PortFree -HostName $BindHost -Port $ApiPort -TimeoutSeconds 10
$webFree = Wait-PortFree -HostName $BindHost -Port $WebPort -TimeoutSeconds 10

if ($apiFree) { Write-Log "Port ${BindHost}:${ApiPort} released" } else { Write-Log "WARNING: Port ${BindHost}:${ApiPort} still in use after stop" 'WARN' }
if ($webFree) { Write-Log "Port ${BindHost}:${WebPort} released" } else { Write-Log "WARNING: Port ${BindHost}:${WebPort} still in use after stop" 'WARN' }

# Remove PID file
try {
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Write-Log "PID tracking file removed"
} catch {
    Write-Log "Failed to remove PID file: $_" 'WARN'
}

# Also stop any background jobs from start-yanimed.ps1 (if running in same session)
$jobs = Get-Job -State Running -ErrorAction SilentlyContinue | Where-Object { $_.Command -like '*yanimed*' }
foreach ($job in $jobs) {
    Write-Log "Stopping background job: $($job.Id) - $($job.Command)"
    Stop-Job $job -Force -ErrorAction SilentlyContinue
    Remove-Job $job -Force -ErrorAction SilentlyContinue
}

Write-Log "=== stop-yanimed.ps1 complete ==="