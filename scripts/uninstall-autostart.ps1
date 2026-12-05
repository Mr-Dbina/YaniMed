<#PSScriptInfo
.VERSION 1.0
.GUID c3d4e5f6-a7b8-9c0d-1e2f-3a4b5c6d7e8f
.AUTHOR YaniMed Automation
.COPYRIGHT (c) 2026
.TAGS YaniMed, Automation, TaskScheduler, Uninstall
.LICENSE UNLICENSED
.PROJECTURI https://github.com/YaniMed
#>
<#
.SYNOPSIS
Unregisters the YaniMed per-user autostart Task Scheduler task.

.DESCRIPTION
Removes the scheduled task created by install-autostart.ps1. Does not stop
running servers (use stop-yanimed.ps1 for that).

.NOTES
- No administrator elevation required.
- Safe to run multiple times (idempotent).
#>

#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'

# ── Configuration ──────────────────────────────────────────────────────────
$TaskName = 'YaniMed AutoStart'

# ── Helpers ────────────────────────────────────────────────────────────────
function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] [$Level] $Message"
}

# ── Main ───────────────────────────────────────────────────────────────────
Write-Log "=== uninstall-autostart.ps1 starting ==="
Write-Log "Task name: $TaskName"

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $existing) {
    Write-Log "Task '$TaskName' not found. Nothing to do."
    exit 0
}

Write-Log "Task found. Unregistering..."

# Stop if currently running
$running = Get-ScheduledTask -TaskName $TaskName | Where-Object { $_.State -eq 'Running' }
if ($running) {
    Write-Log "Task is currently running. Stopping..."
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

# Verify removal
$verify = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $verify) {
    Write-Log "SUCCESS: Task '$TaskName' unregistered."
} else {
    Write-Log "WARNING: Task may still exist (check Task Scheduler)" 'WARN'
}

Write-Log "=== uninstall-autostart.ps1 complete ==="