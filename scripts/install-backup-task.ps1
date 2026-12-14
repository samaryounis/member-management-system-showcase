<#
Registers the daily backup in Windows Task Scheduler (SPEC 13A). Run once, in PowerShell opened with "Run as administrator":

  powershell -ExecutionPolicy Bypass -File scripts\install-backup-task.ps1 [-At 02:00]
  powershell -ExecutionPolicy Bypass -File scripts\install-backup-task.ps1 -Remove

It runs as you, also when you are not logged in, without storing your Windows password. If the PC was off at that time it
runs at the next start. Add -WhatIf to see what would happen without changing anything.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')][string]$At = '02:00',
  [switch]$Remove
)
. (Join-Path $PSScriptRoot 'backup-common.ps1')

$taskName = 'Asyut Members - daily backup'
try {
  $admin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $admin -and -not $WhatIfPreference) { throw 'Open PowerShell with "Run as administrator" and run this again.' }
  if ($Remove) {
    if ($PSCmdlet.ShouldProcess($taskName, 'Remove the scheduled task')) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; Write-Host 'The daily backup is removed.' }
    exit 0
  }

  # A task that can only fail is worse than no task: check the settings first.
  $settings = Read-Settings
  [void](Get-BackupPassword $settings)
  [void](Get-Database $settings)
  [void](Find-SevenZip $settings)
  [void](Find-PostgresTool $settings 'pg_dump')

  $script = Join-Path $PSScriptRoot 'backup.ps1'
  $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$script`"" -WorkingDirectory $ProjectRoot
  $trigger = New-ScheduledTaskTrigger -Daily -At $At
  $options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
  $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Limited
  $task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $options -Principal $principal -Description 'Encrypted backup of the members system (scripts\backup.ps1)'
  if ($PSCmdlet.ShouldProcess("$taskName, every day at $At", 'Register the scheduled task')) {
    [void](Register-ScheduledTask -TaskName $taskName -InputObject $task -Force)
    Write-Host "Done: a backup every day at $At. Try it now with:  Start-ScheduledTask -TaskName '$taskName'"
    Write-Host 'Then look at the last line of backups\backup-log.txt.'
  }
}
catch { Write-Host "FAILED: $($_.Exception.Message)"; exit 1 }
