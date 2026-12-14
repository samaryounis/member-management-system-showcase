# Shared by backup.ps1, restore.ps1 and install-backup-task.ps1 (Windows PowerShell 5.1). Plain English text only:
# PowerShell 5.1 misreads other letters in a script file.
# Nothing here prints a password, a key, or data from the database.

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BackupNamePattern = '^members-backup-(\d{4}-\d{2}-\d{2}_\d{4})\.7z$'
$WorkNamePattern = '^members-work-[0-9a-f]{32}$'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# --- settings ---------------------------------------------------------------------------------------------------------

# .env as a table. A variable already set in the environment wins (like Next.js and Prisma do it).
function Read-Settings {
  $file = Join-Path $ProjectRoot '.env'
  if (-not (Test-Path -LiteralPath $file)) { throw '.env was not found in the project folder.' }
  $settings = @{}
  foreach ($line in [IO.File]::ReadAllLines($file, [Text.Encoding]::UTF8)) {
    if ($line -notmatch '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { continue }
    $name = $Matches[1]
    $value = $Matches[2]
    if ($value -match '^"([^"]*)"' -or $value -match "^'([^']*)'") { $value = $Matches[1] }
    else { $value = ($value -replace '\s+#.*$', '') -replace '^#.*$', '' }
    $settings[$name] = $value
  }
  foreach ($name in 'DATABASE_URL', 'PHOTO_DIR', 'ID_CARD_DIR', 'BACKUP_DIR', 'BACKUP_PASSWORD', 'BACKUP_EXTERNAL_DIR', 'BACKUP_KEEP_DAYS', 'SEVEN_ZIP', 'PG_BIN') {
    $fromEnvironment = [Environment]::GetEnvironmentVariable($name)
    if ($null -ne $fromEnvironment) { $settings[$name] = $fromEnvironment }
    if (-not $settings.ContainsKey($name)) { $settings[$name] = '' }
  }
  return $settings
}

# A folder setting as a full path; relative paths start at the project folder.
function Resolve-Folder([string]$Value, [string]$Default) {
  if ([string]::IsNullOrWhiteSpace($Value)) { $Value = $Default }
  if (-not [IO.Path]::IsPathRooted($Value)) { $Value = Join-Path $ProjectRoot $Value }
  return [IO.Path]::GetFullPath($Value)
}

function Get-BackupPassword($Settings) {
  $password = $Settings['BACKUP_PASSWORD']
  if ($password.Length -lt 20) { throw 'BACKUP_PASSWORD in .env must have at least 20 characters.' }
  if ($password -notmatch '^[\x21-\x7E]+$') { throw 'BACKUP_PASSWORD may only have English letters, digits and symbols, without spaces.' }
  return $password
}

# DATABASE_URL -> the parts the PostgreSQL tools need.
function Get-Database($Settings) {
  if ($Settings['DATABASE_URL'] -notmatch '^postgres(?:ql)?://([^:/@]+):([^@]*)@([^:/?]+)(?::(\d+))?/([^?]+)') { throw 'DATABASE_URL in .env is not in the expected form.' }
  $db = @{ User = [Uri]::UnescapeDataString($Matches[1]); Password = [Uri]::UnescapeDataString($Matches[2]); Server = $Matches[3]; Port = '5432'; Name = [Uri]::UnescapeDataString($Matches[5]) }
  if ($Matches.ContainsKey(4)) { $db.Port = $Matches[4] }
  return $db
}

# --- programs ---------------------------------------------------------------------------------------------------------

# In "Windows PowerShell (x86)" $env:ProgramFiles is the (x86) folder; ProgramW6432 is always the real one.
function Get-ProgramFolders {
  return @(@($env:ProgramW6432, $env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ } | Select-Object -Unique)
}

function Find-SevenZip($Settings) {
  $candidates = @($Settings['SEVEN_ZIP']) + @(Get-ProgramFolders | ForEach-Object { "$_\7-Zip\7z.exe" })
  # Installed in another folder: 7-Zip writes the place in the registry.
  foreach ($key in 'HKLM:\SOFTWARE\7-Zip', 'HKCU:\SOFTWARE\7-Zip') {
    $entry = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
    foreach ($name in 'Path64', 'Path') {
      if ($entry -and $entry.PSObject.Properties[$name]) { $candidates += [IO.Path]::Combine($entry.$name, '7z.exe') }
    }
  }
  foreach ($c in $candidates) { if ($c -and (Test-Path -LiteralPath $c -PathType Leaf)) { return $c } }
  throw '7-Zip was not found. Install it from https://www.7-zip.org (see docs/SETUP.md).'
}

function Find-PostgresTool($Settings, [string]$Name) {
  $folders = @($Settings['PG_BIN'])
  foreach ($installed in @(Get-ProgramFolders | ForEach-Object { "$_\PostgreSQL" })) {
    if (-not (Test-Path -LiteralPath $installed)) { continue }
    $folders += @(Get-ChildItem -LiteralPath $installed -Directory | Where-Object { $_.Name -match '^\d+$' } | Sort-Object { [int]$_.Name } -Descending | ForEach-Object { Join-Path $_.FullName 'bin' })
  }
  foreach ($f in $folders) {
    if (-not $f) { continue }
    $exe = Join-Path $f "$Name.exe"
    if (Test-Path -LiteralPath $exe -PathType Leaf) { return $exe }
  }
  $onPath = Get-Command "$Name.exe" -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  throw "$Name.exe was not found. Set PG_BIN in .env to the bin folder of PostgreSQL."
}

function ConvertTo-Argument([string]$Text) {
  if ($Text -ne '' -and $Text -notmatch '[\s"]') { return $Text }
  return '"' + (($Text -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"'
}

# Run a program and wait. Secrets go in through $Variables (its environment) or $InputText (its standard input), never
# through the command line, which other programs can read. The output is returned, not shown.
function Invoke-Program([string]$File, [string[]]$Arguments, [hashtable]$Variables = @{}, [string]$InputText = '', [string]$Folder = $ProjectRoot) {
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $File
  $info.Arguments = (@($Arguments | ForEach-Object { ConvertTo-Argument $_ }) -join ' ')
  $info.WorkingDirectory = $Folder
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.StandardOutputEncoding = $Utf8NoBom
  $info.StandardErrorEncoding = $Utf8NoBom
  foreach ($name in $Variables.Keys) { $info.EnvironmentVariables[$name] = $Variables[$name] }
  # .NET would put a byte order mark before the first character when the console is UTF-8: it would become part of the password.
  $consoleEncoding = $null
  try { $consoleEncoding = [Console]::InputEncoding; [Console]::InputEncoding = [Text.Encoding]::ASCII } catch { $consoleEncoding = $null }
  try { $process = [Diagnostics.Process]::Start($info) }
  finally { if ($consoleEncoding) { try { [Console]::InputEncoding = $consoleEncoding } catch { } } }
  try {
    $out = $process.StandardOutput.ReadToEndAsync()
    $err = $process.StandardError.ReadToEndAsync()
    try { $process.StandardInput.Write($InputText); $process.StandardInput.Close() } catch [IO.IOException] { }
    $process.WaitForExit()
    return [pscustomobject]@{ Code = $process.ExitCode; Out = $out.Result; Err = $err.Result }
  }
  finally { $process.Dispose() }
}

function Invoke-Postgres($Settings, $Database, [string]$Tool, [string[]]$Arguments) {
  $connection = @('-h', $Database.Server, '-p', $Database.Port, '-U', $Database.User, '--no-password')
  return Invoke-Program (Find-PostgresTool $Settings $Tool) ($connection + $Arguments) @{ PGPASSWORD = $Database.Password; PGCLIENTENCODING = 'UTF8'; PGCONNECT_TIMEOUT = '15' }
}

# 7-Zip asks for the password (twice when it makes a file) and reads it from its standard input. "-p" alone means "ask" only
# when making a file; when opening one it would mean an EMPTY password, and 7-Zip asks by itself.
function Invoke-SevenZip($Settings, [string]$Password, [string[]]$Arguments, [string]$Folder = $ProjectRoot) {
  if ($Arguments[0] -eq 'a') { $Arguments += '-p' }
  return Invoke-Program (Find-SevenZip $Settings) ($Arguments + @('-y', '-bd')) @{} "$Password`r`n$Password`r`n" $Folder
}

# --- files ------------------------------------------------------------------------------------------------------------

# A new private folder in the user's TEMP for files that are not encrypted.
function New-WorkFolder {
  $folder = Join-Path ([IO.Path]::GetTempPath()) ('members-work-' + [Guid]::NewGuid().ToString('N'))
  [void](New-Item -ItemType Directory -Path $folder)
  return $folder
}

# Deletes ONLY folders made by New-WorkFolder: directly in TEMP, with the exact name form.
function Remove-WorkFolder([string]$Folder) {
  if ([string]::IsNullOrWhiteSpace($Folder)) { return }
  $full = [IO.Path]::GetFullPath($Folder)
  $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
  if ((Split-Path -Leaf $full) -notmatch $WorkNamePattern -or (Split-Path -Parent $full) -ne $temp) { throw 'Refusing to delete a folder that is not a work folder.' }
  for ($i = 0; (Test-Path -LiteralPath $full) -and $i -lt 5; $i++) {
    if ($i) { Start-Sleep -Milliseconds 500 }
    Remove-Item -LiteralPath $full -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $full) { throw "Unencrypted temporary files could not be deleted. Delete this folder yourself: $full" }
}

# Left behind only when the PC lost power in the middle of a run. The caller holds the lock, so no other run is using them.
function Remove-OldWorkFolders {
  Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Directory -Filter 'members-work-*' | Where-Object { $_.Name -match $WorkNamePattern } | ForEach-Object { Remove-WorkFolder $_.FullName }
}

# One backup or restore at a time. Returns the open lock file; Windows frees it even when the script is killed.
function Enter-Lock {
  try { return [IO.File]::Open((Join-Path ([IO.Path]::GetTempPath()) 'members-backup.lock'), 'OpenOrCreate', 'ReadWrite', 'None') }
  catch [IO.IOException] { throw 'Another backup or restore is running.' }
}

# The backup files in a folder, newest first (by the date in the name).
function Get-Backups([string]$Folder) {
  if (-not (Test-Path -LiteralPath $Folder)) { return @() }
  return @(Get-ChildItem -LiteralPath $Folder -File | Where-Object { $_.Name -match $BackupNamePattern } | Sort-Object Name -Descending)
}
