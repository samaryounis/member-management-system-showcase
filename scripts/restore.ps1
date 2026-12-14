<#
Restore a backup (SPEC 13A).

Monthly test - the pre-made database <name>_restore_test (scripts\db\create-db.sql; <name> is the database of DATABASE_URL) and
a temporary folder. The database is emptied before and after the test; it is never created or dropped here, so the app user
needs no right to create databases:
  npm run restore:test
  powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 [-File <backup.7z>] [-Keep]
(-Target <name>_restore_test may be given; any other target is refused.)

Real restore after a disaster - the database of DATABASE_URL, only when it is EMPTY and has no image files:
  powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Real [-File <backup.7z>]

Without -File the newest backup in BACKUP_DIR is used. .env must have the SAME keys as when the backup was made.
Nothing that exists is ever overwritten: a real restore into a database with tables is refused.
#>
[CmdletBinding()]
param(
  [string]$Target = '',
  [string]$File = '',
  [switch]$Keep,
  [switch]$Real
)
. (Join-Path $PSScriptRoot 'backup-common.ps1')

$work = $null
$lock = $null
$filled = $false
$exit = 1

# The test database: everything in it goes (schema public with its tables, types and the pg_trgm extension, which the backup
# brings back). Its owner may do this; no database is dropped or created.
$EmptySql = 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; REVOKE ALL ON SCHEMA public FROM PUBLIC'

# SQL through psql; the text has no user input except a checked database name.
function Invoke-Sql([string]$Db, [string]$Sql) {
  $r = Invoke-Postgres $settings $database 'psql' @('-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-d', $Db, '-c', $Sql)
  if ($r.Code -ne 0) { throw 'A database command failed. Is PostgreSQL running? Does the database exist (scripts\db\create-db.sql)?' }
  return $r.Out.Trim()
}

try {
  $settings = Read-Settings
  $password = Get-BackupPassword $settings
  $database = Get-Database $settings
  if ($Real) {
    if ($PSBoundParameters.ContainsKey('Target')) { throw 'Use -Real or -Target, not both. A real restore goes to the database of DATABASE_URL.' }
    $Target = $database.Name
  }
  else {
    if ($database.Name -notmatch '^[a-z0-9_]{1,40}$') { throw 'The database name in DATABASE_URL is not a plain name (a-z, 0-9, _).' }
    $testDb = "$($database.Name)_restore_test"
    if ($Target -and $Target -ne $testDb) { throw "The test database of this system is $testDb (made by scripts\db\create-db.sql). Other targets are refused." }
    $Target = $testDb
  }

  if ($File) { $backup = [IO.Path]::GetFullPath($File) }
  else {
    $newest = Get-Backups (Resolve-Folder $settings['BACKUP_DIR'] 'backups') | Select-Object -First 1
    if (-not $newest) { throw 'There is no backup in BACKUP_DIR. Use -File.' }
    $backup = $newest.FullName
  }
  if (-not (Test-Path -LiteralPath $backup -PathType Leaf)) { throw 'The backup file was not found.' }
  Write-Host "Backup:   $backup"
  Write-Host "Database: $Target"

  $photoDir = Resolve-Folder $settings['PHOTO_DIR'] 'storage\photos'
  $cardDir = Resolve-Folder $settings['ID_CARD_DIR'] 'storage\id-cards'
  $lock = Enter-Lock
  Remove-OldWorkFolders
  if ($Real) {
    $tables = Invoke-Sql $Target "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"
    if ($tables -ne '0') { throw 'The database is NOT empty, so nothing was changed. Make a new empty one first (docs/SETUP.md, real restore).' }
    foreach ($f in $photoDir, $cardDir) {
      if ((Test-Path -LiteralPath $f) -and @(Get-ChildItem -LiteralPath $f -Force).Count) { throw "The image folder is NOT empty, so nothing was changed. Rename it first: $f" }
    }
  }

  $work = New-WorkFolder
  Write-Host 'Opening the backup...'
  if ((Invoke-SevenZip $settings $password @('x', $backup, "-o$work")).Code -ne 0) { throw 'The backup could not be opened: wrong BACKUP_PASSWORD, or a damaged file.' }
  $dump = Join-Path $work 'database.dump'
  if (-not (Test-Path -LiteralPath $dump)) { throw 'This file is not a backup of the members system.' }

  if (-not $Real) {
    $exists = Invoke-Sql $database.Name "SELECT count(*) FROM pg_database WHERE datname = '$Target'"
    if ($exists -ne '1') { throw "The test database $Target does not exist. Make it with scripts\db\create-db.sql (docs/SETUP.md)." }
    $filled = $true
    [void](Invoke-Sql $Target $EmptySql)
  }
  Write-Host 'Restoring the database...'
  # All or nothing. Its messages are not shown: they can quote rows.
  $r = Invoke-Postgres $settings $database 'pg_restore' @('--no-owner', '--no-privileges', '--no-comments', '--exit-on-error', '--single-transaction', '-d', $Target, $dump)
  if ($r.Code -ne 0) { throw "pg_restore failed (code $($r.Code)). Nothing was left in the database." }

  $photos = Join-Path $work 'photos'
  $cards = Join-Path $work 'id-cards'
  if ($Real) {
    foreach ($pair in @(@($photos, $photoDir), @($cards, $cardDir))) {
      [void](New-Item -ItemType Directory -Path $pair[1] -Force)
      if (Test-Path -LiteralPath $pair[0]) { Get-ChildItem -LiteralPath $pair[0] -File | Copy-Item -Destination $pair[1] }
    }
    $photos = $photoDir
    $cards = $cardDir
  }

  Write-Host 'Checking...'
  $env:RESTORE_DB = $Target
  $env:RESTORE_PHOTO_DIR = $photos
  $env:RESTORE_ID_CARD_DIR = $cards
  Push-Location -LiteralPath $ProjectRoot
  try {
    & node --conditions=react-server --env-file=.env --import tsx scripts/check-restore.ts
    $checked = $LASTEXITCODE
  }
  finally {
    Pop-Location
    Remove-Item Env:RESTORE_DB, Env:RESTORE_PHOTO_DIR, Env:RESTORE_ID_CARD_DIR
  }
  if ($checked -ne 0) { throw 'The restored data did not pass the checks above.' }
  if ($Real) { Write-Host 'RESTORE DONE. Start the app and look at a few members.' }
  else { Write-Host 'RESTORE TEST PASSED. Write it in docs\RESTORE_TEST.md.' }
  $exit = 0
}
catch { Write-Host "RESTORE FAILED: $($_.Exception.Message)" }
finally {
  # The test leaves no second copy of the members behind, unless -Keep.
  if ($filled -and $Keep) { Write-Host "Kept, WITH ALL MEMBER DATA: database $Target. Empty it after looking: run the test again without -Keep." }
  elseif ($filled) { try { [void](Invoke-Sql $Target $EmptySql) } catch { Write-Host "WARNING: the test database $Target still holds data. Run the test again to empty it."; $exit = 1 } }
  if ($work) { try { Remove-WorkFolder $work } catch { Write-Host $_.Exception.Message; $exit = 1 } }
  if ($lock) { $lock.Dispose() }
}
exit $exit
