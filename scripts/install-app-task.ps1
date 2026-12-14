<#
Starts the app automatically when you log on to Windows (IMPLEMENTATION_PLAN Phase 12). It answers on this PC only
(http://localhost:3000). Run once, in PowerShell opened with "Run as administrator", AFTER npm run build:

  powershell -ExecutionPolicy Bypass -File scripts\install-app-task.ps1 [-Port 3000]
  powershell -ExecutionPolicy Bypass -File scripts\install-app-task.ps1 -Remove

It runs as you, without a window and without storing your Windows password, and is started again (3 times, a minute apart)
if it stops. If it does not start, run  npm start  in a PowerShell window to see why (for example the key check).
Add -WhatIf to see what would happen without changing anything.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [ValidateRange(1024, 65535)][int]$Port = 3000,
  [switch]$Remove
)
. (Join-Path $PSScriptRoot 'backup-common.ps1')

$taskName = 'Asyut Members - app'
try {
  $admin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $admin -and -not $WhatIfPreference) { throw 'Open PowerShell with "Run as administrator" and run this again.' }
  if ($Remove) {
    if ($PSCmdlet.ShouldProcess($taskName, 'Remove the scheduled task')) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; Write-Host 'The app no longer starts at logon.' }
    exit 0
  }

  # A task that can only fail is worse than no task: check first.
  if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot '.env'))) { throw '.env was not found in the project folder.' }
  if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot '.next\BUILD_ID'))) { throw 'There is no production build. Run  npm run build  first.' }
  $next = Join-Path $ProjectRoot 'node_modules\next\dist\bin\next'
  if (-not (Test-Path -LiteralPath $next)) { throw 'node_modules is missing. Run  npm ci  first.' }
  $node = Get-Command 'node.exe' -ErrorAction SilentlyContinue
  if (-not $node) { throw 'Node.js was not found. Install it (docs/SETUP.md).' }

  # -H localhost: never reachable from the network.
  $action = New-ScheduledTaskAction -Execute $node.Source -Argument "`"$next`" start -H localhost -p $Port" -WorkingDirectory $ProjectRoot
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
  $options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Limited
  $task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $options -Principal $principal -Description "Members system on http://localhost:$Port (next start)"
  if ($PSCmdlet.ShouldProcess("$taskName, at logon, port $Port", 'Register the scheduled task')) {
    [void](Register-ScheduledTask -TaskName $taskName -InputObject $task -Force)
    Write-Host "Done: the app starts when you log on. Start it now with:  Start-ScheduledTask -TaskName '$taskName'"
    Write-Host "Then open http://localhost:$Port"
  }
}
catch { Write-Host "FAILED: $($_.Exception.Message)"; exit 1 }
