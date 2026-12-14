<#
Daily backup (SPEC 13A): database + photos + ID card images -> one encrypted 7-Zip file in BACKUP_DIR, copied to the
external drive (BACKUP_EXTERNAL_DIR).

  npm run backup          or   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1

Exit code: 0 = done, 2 = the local backup is fine but the external copy is not, 1 = no backup was made.
The encryption keys of .env are NOT in the backup: keep them in another safe place.
#>
[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'backup-common.ps1')

$started = Get-Date
$step = 'settings'     # what was running, for the log (never data)
$work = $null
$lock = $null
$partial = $null
$logFile = $null
$external = 'NOT_SET'

# One line per run; the dashboard reads it (src/lib/backup-log.ts).
function Write-Log([string]$Result, [string]$Rest) {
  if ($logFile) { [IO.File]::AppendAllText($logFile, "$($started.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')) | $Result | $Rest`r`n", $Utf8NoBom) }
}

# New files only, so a second call adds what was saved after the first one.
function Copy-NewFiles([string]$From, [string]$To) {
  [void](New-Item -ItemType Directory -Path $To -Force)
  if (-not (Test-Path -LiteralPath $From)) { return }
  foreach ($file in Get-ChildItem -LiteralPath $From -File) {
    $target = Join-Path $To $file.Name
    if (Test-Path -LiteralPath $target) { continue }
    try { Copy-Item -LiteralPath $file.FullName -Destination $target }
    catch { if (Test-Path -LiteralPath $file.FullName) { throw } } # replaced in the app at this moment
  }
}

function Remove-ExpiredBackups([string]$Folder, [int]$Days) {
  $limit = $started.Date.AddDays(-$Days)
  $removed = 0
  foreach ($file in Get-Backups $Folder) {
    [void]($file.Name -match $BackupNamePattern)
    $made = [DateTime]::MinValue
    if (-not [DateTime]::TryParseExact($Matches[1], 'yyyy-MM-dd_HHmm', [Globalization.CultureInfo]::InvariantCulture, 'None', [ref]$made)) { continue }
    if ($made -lt $limit) { Remove-Item -LiteralPath $file.FullName -Force -Confirm:$false; $removed++ }
  }
  return $removed
}

try {
  $settings = Read-Settings
  $backupDir = Resolve-Folder $settings['BACKUP_DIR'] 'backups'
  [void](New-Item -ItemType Directory -Path $backupDir -Force)
  $logFile = Join-Path $backupDir 'backup-log.txt'
  $password = Get-BackupPassword $settings
  $database = Get-Database $settings
  $keepDays = 30
  if ($settings['BACKUP_KEEP_DAYS'] -ne '') {
    if ($settings['BACKUP_KEEP_DAYS'] -notmatch '^\d{1,4}$' -or [int]$settings['BACKUP_KEEP_DAYS'] -lt 1) { throw 'BACKUP_KEEP_DAYS in .env must be a number of days (1 or more).' }
    $keepDays = [int]$settings['BACKUP_KEEP_DAYS']
  }

  $step = 'programs'
  [void](Find-SevenZip $settings)
  $step = 'lock'
  $lock = Enter-Lock
  Remove-OldWorkFolders
  $work = New-WorkFolder
  $name = "members-backup-$($started.ToString('yyyy-MM-dd_HHmm')).7z"
  $file = Join-Path $backupDir $name
  if (Test-Path -LiteralPath $file) { throw 'A backup was already made in this minute. Try again in a minute.' }

  # Images before AND after the dump: an image named in the dump was saved before it, so it is in one of the two passes.
  $folders = @{ 'photos' = (Resolve-Folder $settings['PHOTO_DIR'] 'storage\photos'); 'id-cards' = (Resolve-Folder $settings['ID_CARD_DIR'] 'storage\id-cards') }
  $step = 'images'
  foreach ($f in $folders.Keys) { Copy-NewFiles $folders[$f] (Join-Path $work $f) }
  $step = 'pg_dump'
  $dump = Invoke-Postgres $settings $database 'pg_dump' @('--format=custom', '--no-owner', '--no-privileges', '--file', (Join-Path $work 'database.dump'), $database.Name)
  if ($dump.Code -ne 0) { throw 'pg_dump failed. Is PostgreSQL running, and is DATABASE_URL right?' }
  $step = 'images'
  foreach ($f in $folders.Keys) { Copy-NewFiles $folders[$f] (Join-Path $work $f) }

  # AES-256, file names hidden (-mhe). Images are compressed already, so a fast level is enough.
  $step = '7-zip'
  $partial = "$file.partial"
  $zip = Invoke-SevenZip $settings $password @('a', '-t7z', '-mhe=on', '-mx=3', $partial, 'database.dump', 'photos', 'id-cards') $work
  if ($zip.Code -ne 0) { throw "7-Zip failed (code $($zip.Code)). Is the disk full?" }
  $step = 'verify'
  if ((Invoke-SevenZip $settings $password @('t', $partial)).Code -ne 0) { throw 'The new backup file could not be read back.' }
  Move-Item -LiteralPath $partial -Destination $file
  $partial = $null
  $step = 'cleanup'
  Remove-WorkFolder $work
  $work = $null

  # The external drive. Any problem here never loses the local backup.
  $externalDir = $settings['BACKUP_EXTERNAL_DIR']
  $externalNote = 'BACKUP_EXTERNAL_DIR is not set in .env: there is no copy outside this PC.'
  if ($externalDir) {
    $copy = $null
    try {
      if ($externalDir -notmatch '^[A-Za-z]:[\\/]') { $external = 'FAILED'; throw 'BACKUP_EXTERNAL_DIR must be a full path such as E:\members-backups.' }
      $drive = [IO.Path]::GetPathRoot($externalDir)
      $external = 'NOT_CONNECTED'
      if (-not (Test-Path -LiteralPath $drive)) { throw "The external drive $drive is not connected." }
      $external = 'FAILED'
      [void](New-Item -ItemType Directory -Path $externalDir -Force)
      $copy = Join-Path $externalDir "$name.partial"
      Copy-Item -LiteralPath $file -Destination $copy
      if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $file).Hash) { throw 'The copy on the external drive is damaged.' }
      Move-Item -LiteralPath $copy -Destination (Join-Path $externalDir $name)
      $copy = $null
      $external = 'OK'
      $externalNote = "External copy: $(Join-Path $externalDir $name)"
      if ($drive -eq [IO.Path]::GetPathRoot($backupDir)) { $externalNote += "`nWARNING: this is the same drive as BACKUP_DIR. Use a drive you can unplug." }
    }
    catch {
      $externalNote = $_.Exception.Message
      if ($copy) { Remove-Item -LiteralPath $copy -Force -Confirm:$false -ErrorAction SilentlyContinue }
    }
  }

  $size = (Get-Item -LiteralPath $file).Length
  Write-Log 'OK' "external=$external | bytes=$size | file=$name"
  Write-Host "Backup made: $file ($([Math]::Round($size / 1MB, 1)) MB)"
  Write-Host $externalNote

  # Old files go only after a good new backup.
  try {
    $removed = Remove-ExpiredBackups $backupDir $keepDays
    if ($external -eq 'OK') { $removed += Remove-ExpiredBackups $externalDir $keepDays }
    if ($removed) { Write-Host "Deleted $removed backup file(s) older than $keepDays days." }
  }
  catch { Write-Host 'WARNING: some old backup files could not be deleted.' }
  if ($external -ne 'OK') { $exit = 2 } else { $exit = 0 }
}
catch {
  $exit = 1
  Write-Host "BACKUP FAILED ($step): $($_.Exception.Message)"
  try { Write-Log 'FAILED' "step=$step" } catch { Write-Host 'The log file could not be written.' }
}
finally {
  if ($partial) { Remove-Item -LiteralPath $partial -Force -Confirm:$false -ErrorAction SilentlyContinue }
  if ($work) { try { Remove-WorkFolder $work } catch { Write-Host $_.Exception.Message; $exit = 1 } }
  if ($lock) { $lock.Dispose() }
}
exit $exit
