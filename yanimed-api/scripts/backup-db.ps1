$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $root 'backups'
if (-not (Test-Path -LiteralPath $backupDir)) {
  New-Item -ItemType Directory -Path $backupDir | Out-Null
}

function Read-DotEnv([string]$name) {
  foreach ($file in @('.env.local', '.env')) {
    $path = Join-Path $root $file
    if (-not (Test-Path -LiteralPath $path)) { continue }
    foreach ($line in Get-Content -LiteralPath $path) {
      if ($line -match "^\s*$name\s*=\s*(.*?)\s*$") {
        $value = $Matches[1].Trim()
        if ($value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')) {
          $value = $value.Substring(1, $value.Length - 2)
        }
        return $value
      }
    }
  }
  return $null
}

$url = [Environment]::GetEnvironmentVariable('DIRECT_URL')
if (-not $url) { $url = Read-DotEnv 'DIRECT_URL' }
if (-not $url) { $url = [Environment]::GetEnvironmentVariable('DATABASE_URL') }
if (-not $url) { $url = Read-DotEnv 'DATABASE_URL' }
if (-not $url) { throw 'No DIRECT_URL or DATABASE_URL found. Cannot back up.' }

$pgDump = Get-Command pg_dump -ErrorAction SilentlyContinue
$pgRestore = Get-Command pg_restore -ErrorAction SilentlyContinue
if (-not $pgDump -or -not $pgRestore) { throw 'pg_dump and pg_restore must be on PATH (PostgreSQL client tools).' }

$uri = [Uri]$url
if (-not $uri.UserInfo) { throw 'Connection URL has no credentials.' }
$credentialParts = [Uri]::UnescapeDataString($uri.UserInfo).Split(':', 2)
$env:PGHOST = $uri.Host
$env:PGPORT = if ($uri.Port -gt 0) { $uri.Port } else { '5432' }
$env:PGUSER = $credentialParts[0]
$env:PGPASSWORD = if ($credentialParts.Length -gt 1) { $credentialParts[1] } else { '' }
$env:PGDATABASE = $uri.AbsolutePath.TrimStart('/')
$env:PGSSLMODE = 'require'

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file = Join-Path $backupDir "yanimed-$stamp.dump"
& $pgDump.Source '--format=custom' '--no-owner' '--no-privileges' "--file=$file" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE." }

$contents = (& $pgRestore.Source '--list' $file 2>$null | Out-String)
foreach ($table in @('Document', 'Chunk', 'MockQuestion', 'AiCallLog')) {
  if ($contents -notmatch $table) { throw "Backup is missing expected table $table." }
}

$size = (Get-Item -LiteralPath $file).Length
"Backup complete: $file ($size bytes; custom format, includes chunks and embeddings)"
