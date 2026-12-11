<#
.SYNOPSIS
  Copies the newest nightly backup of the VPS (database + files/settings) to this PC and keeps the last 14 days.

.DESCRIPTION
  The VPS writes HR-<date>.bak and files-<date>.tar.gz to /var/lib/hrms-mssql/backup every night at 02:30.
  This script downloads the newest pair over SSH into $Target\<date>\ and deletes folders older than $KeepDays.
  files-*.tar.gz holds /etc/hrms (database passwords, Grievance__PseudonymKey): keep $Target private.
  Register it as a daily Windows task once:
      powershell -ExecutionPolicy Bypass -File .\pull-backup.ps1 -Register

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\pull-backup.ps1
#>
param(
    [string]$VpsHost = "118.27.148.116",
    [string]$SshKey = (Join-Path $env:USERPROFILE ".ssh\hrms-vps"),
    [string]$Target = (Join-Path $env:USERPROFILE "HrmsBackup"),
    [int]$KeepDays = 14,
    [switch]$Register
)
$ErrorActionPreference = "Stop"

if ($Register) {
    $action = New-ScheduledTaskAction -Execute "powershell.exe" `
        -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`""
    $trigger = New-ScheduledTaskTrigger -Daily -At "10:00"
    # StartWhenAvailable: if the PC was off at 10:00, run as soon as it is on again.
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
    Register-ScheduledTask -TaskName "APEX HRMS VPS backup" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
    Write-Host "Scheduled task 'APEX HRMS VPS backup' registered (daily 10:00, or when the PC is next on)." -ForegroundColor Green
    return
}

New-Item -ItemType Directory -Force -Path $Target | Out-Null
$log = Join-Path $Target "pull-backup.log"
function Write-Log([string]$text) { "$(Get-Date -Format s) $text" | Add-Content -Path $log; Write-Host $text }

try {
    $latest = & ssh -i $SshKey -o BatchMode=yes -o ConnectTimeout=20 "root@$VpsHost" `
        "cd /var/lib/hrms-mssql/backup && ls -1t HR-*.bak | head -1"
    if ($LASTEXITCODE -ne 0 -or -not $latest) { throw "No backup found on the VPS." }
    $latest = $latest.Trim()
    $stamp = $latest -replace '^HR-(.+)\.bak$', '$1'
    $dest = Join-Path $Target $stamp
    if (Test-Path (Join-Path $dest $latest)) { Write-Log "Already have $stamp."; return }

    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    foreach ($name in @($latest, "files-$stamp.tar.gz")) {
        & scp -q -i $SshKey -o BatchMode=yes "root@${VpsHost}:/var/lib/hrms-mssql/backup/$name" (Join-Path $dest $name)
        if ($LASTEXITCODE -ne 0) { throw "Download of $name failed." }
    }
    Write-Log "Copied backup $stamp to $dest."

    Get-ChildItem $Target -Directory | Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-$KeepDays) } |
        ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Write-Log "Removed old backup $($_.Name)." }
}
catch {
    Write-Log "FAILED: $($_.Exception.Message)"
    exit 1
}
