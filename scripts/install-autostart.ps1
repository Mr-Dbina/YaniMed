<#PSScriptInfo
.VERSION 1.0
.GUID b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e
.AUTHOR YaniMed Automation
.COPYRIGHT (c) 2026
.TAGS YaniMed, Automation, TaskScheduler, Autostart
.LICENSE UNLICENSED
.PROJECTURI https://github.com/YaniMed
#>
<#
.SYNOPSIS
Registers a per-user Windows Task Scheduler task to start YaniMed at logon.

.DESCRIPTION
Creates a scheduled task that runs start-yanimed.ps1 at user logon. The task runs
hidden (no console window), uses the current user's credentials (Interactive/S4U),
ignores new instances if already running (IgnoreNew), and restarts on failure.

.NOTES
- REQUIRES USER AUTHORIZATION: Run this script once to register the task.
- No administrator elevation required for per-user logon task.
- If PowerShell execution policy blocks scripts, run first:
    Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
- To remove: run uninstall-autostart.ps1
#>

#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ── Configuration ──────────────────────────────────────────────────────────
$TaskName       = 'YaniMed AutoStart'
$ProjectRoot    = 'C:\Projects\YaniMed'
$ScriptsDir     = Join-Path $ProjectRoot 'scripts'
$StartScript    = Join-Path $ScriptsDir 'start-yanimed.ps1'
$PowerShellExe  = (Get-Command powershell).Source  # Use current PowerShell (usually 5.1)

# ── Helpers ────────────────────────────────────────────────────────────────
function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] [$Level] $Message"
}

# ── Main ───────────────────────────────────────────────────────────────────
Write-Log "=== install-autostart.ps1 starting ==="
Write-Log "Task name: $TaskName"
Write-Log "Script to run: $StartScript"

# Verify start script exists
if (-not (Test-Path $StartScript)) {
    Write-Log "ERROR: start-yanimed.ps1 not found at $StartScript" 'ERROR'
    exit 1
}

# Check execution policy
$policy = Get-ExecutionPolicy -Scope CurrentUser
if ($policy -in @('Restricted', 'AllSigned')) {
    Write-Log ""
    Write-Log "WARNING: CurrentUser execution policy is '$policy'." 'WARN'
    Write-Log "Scripts may not run. To fix, run (one time):" 'WARN'
    Write-Log "  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned" 'WARN'
    Write-Log ""
}

# Check if task already exists
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Log "Task '$TaskName' already exists. Updating..."
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
}

# Define the action: run PowerShell with -WindowStyle Hidden -File start-yanimed.ps1
$action = New-ScheduledTaskAction `
    -Execute $PowerShellExe `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`""

# Trigger: at logon of current user
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

# Settings: hidden, ignore new instance, restart on failure
$settings = New-ScheduledTaskSettingsSet `
    -Hidden `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 0) `
    -MultipleInstances IgnoreNew

# Principal: current user, interactive (S4U), highest available (but not admin required)
$principal = New-ScheduledTaskPrincipal `
    -UserId $env:USERNAME `
    -LogonType Interactive `
    -RunLevel Limited

# Register the task
try {
    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $action `
        -Trigger $trigger `
        -Settings $settings `
        -Principal $principal `
        -Description "Starts YaniMed API and Web servers at user logon (hidden, auto-restart)." `
        -Force `
        -ErrorAction Stop

    Write-Log ""
    Write-Log "SUCCESS: Task '$TaskName' registered."
    Write-Log "It will run at next logon of user '$env:USERNAME'."
    Write-Log ""
    Write-Log "To test now without logging off, run:"
    Write-Log "  Start-ScheduledTask -TaskName '$TaskName'"
    Write-Log ""
    Write-Log "To verify: Task Scheduler > Task Scheduler Library > $TaskName"
    Write-Log "To remove: run uninstall-autostart.ps1"
} catch {
    Write-Log "ERROR: Failed to register task: $_" 'ERROR'
    exit 1
}

Write-Log "=== install-autostart.ps1 complete ==="