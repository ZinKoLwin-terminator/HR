<#
.SYNOPSIS
  Final export of the retired AWS UAT database (RDS core-uat-db, database HR) to a .bacpac on this PC, before the AWS
  resources are deleted.

.DESCRIPTION
  Asks for the RDS master password (hidden, kept in memory only) and writes
  %USERPROFILE%\HrmsBackup\aws-final\HR-rds-<time>.bacpac (schema + all data). It can be imported into any SQL Server
  later (SqlPackage /Action:Import) if the old UAT data is ever needed again.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\export-rds-final.ps1
#>
param(
    [string]$Server = "core-uat-db.cj2os02uoqvd.ap-southeast-1.rds.amazonaws.com,1433",
    [string]$User = "dbadmin",
    [string]$Database = "HR",
    [string]$Target = (Join-Path $env:USERPROFILE "HrmsBackup\aws-final")
)
$ErrorActionPreference = "Stop"

$sqlpackage = (Get-Command sqlpackage -ErrorAction SilentlyContinue).Source
if (-not $sqlpackage) { $sqlpackage = Join-Path $env:USERPROFILE ".dotnet\tools\sqlpackage.exe" }
if (-not (Test-Path $sqlpackage)) { throw "SqlPackage not found (dotnet tool install -g microsoft.sqlpackage)." }

New-Item -ItemType Directory -Force -Path $Target | Out-Null
$file = Join-Path $Target ("HR-rds-{0}.bacpac" -f (Get-Date -Format "yyyyMMdd-HHmmss"))

$secure = Read-Host "RDS master password for $User" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $pw = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    $conn = "Server=$Server;Database=$Database;User Id=$User;Password=$pw;Encrypt=True;TrustServerCertificate=True;Connect Timeout=30"
    Write-Host "Exporting [$Database] from RDS to $file (this can take several minutes)..." -ForegroundColor Cyan
    & $sqlpackage /Action:Export "/SourceConnectionString:$conn" "/TargetFile:$file"
    if ($LASTEXITCODE -ne 0) { throw "Export failed." }
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    $pw = $null; $conn = $null
}
$size = [math]::Round((Get-Item $file).Length / 1MB, 1)
Write-Host "Done: $file ($size MB)" -ForegroundColor Green
