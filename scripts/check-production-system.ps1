<#
Helper of npm run check:production (scripts/check-production.ts): finds the programs the same way backup.ps1 does and looks
up the two scheduled tasks. Prints one "name=yes|no" line per item and nothing else: no path, setting or secret.
#>
. (Join-Path $PSScriptRoot 'backup-common.ps1')

function Test-Found([scriptblock]$Find) {
  try { [void](& $Find); return 'yes' } catch { return 'no' }
}
function Test-Task([string]$Name) {
  if (Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue) { return 'yes' } else { return 'no' }
}

$settings = @{ SEVEN_ZIP = ''; PG_BIN = '' }
try { $settings = Read-Settings } catch { }
"sevenZip=$(Test-Found { Find-SevenZip $settings })"
foreach ($tool in 'pg_dump', 'pg_restore', 'psql') { "$tool=$(Test-Found { Find-PostgresTool $settings $tool })" }
"backupTask=$(Test-Task 'Asyut Members - daily backup')"
"appTask=$(Test-Task 'Asyut Members - app')"
