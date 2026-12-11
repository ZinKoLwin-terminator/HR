<#
.SYNOPSIS
  Publishes the HR DBPJ schema to the SQL Server on the z.com VPS, without typing the sa password.

.DESCRIPTION
  1. Builds the DB project (unless -DacpacPath is given).
  2. Opens an SSH tunnel 127.0.0.1:14330 -> VPS 127.0.0.1:1433 (unless one is already open).
  3. Reads the sa password from the VPS (/etc/hrms/mssql.env) over SSH into memory only: never shown, never written.
  4. Writes the deployment script for review (HR-vps-deploy-<time>.sql). Nothing changes yet.
  5. Publishes only after you type "yes". The HR database is created if it does not exist.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\publish-schema.ps1
#>
param(
    [string]$VpsHost = "118.27.148.116",
    [string]$SshKey = (Join-Path $env:USERPROFILE ".ssh\hrms-vps"),
    [int]$LocalPort = 14330,
    [string]$Database = "HR",
    [string]$ProjectDir = (Join-Path $PSScriptRoot "..\..\HR DBPJ"),
    [string]$DacpacPath = ""
)
$ErrorActionPreference = "Stop"

# --- SqlPackage ---------------------------------------------------------------------------------
$sqlpackage = (Get-Command sqlpackage -ErrorAction SilentlyContinue).Source
if (-not $sqlpackage) { $sqlpackage = Join-Path $env:USERPROFILE ".dotnet\tools\sqlpackage.exe" }
if (-not (Test-Path $sqlpackage)) {
    dotnet tool install -g microsoft.sqlpackage
    if ($LASTEXITCODE -ne 0) { throw "SqlPackage install failed." }
}

# --- 1. dacpac ----------------------------------------------------------------------------------
if (-not $DacpacPath) {
    Write-Host "Building the DB project..." -ForegroundColor Cyan
    dotnet build (Join-Path $ProjectDir "HR DBPJ.sqlproj") -c Release -nologo -v q
    if ($LASTEXITCODE -ne 0) { throw "DB project build failed." }
    $DacpacPath = Join-Path $ProjectDir "bin\Release\HR DBPJ.dacpac"
}
if (-not (Test-Path $DacpacPath)) { throw "dacpac not found: $DacpacPath" }
Write-Host "dacpac: $DacpacPath"

# --- 2. tunnel ----------------------------------------------------------------------------------
$tunnel = $null
$open = (Test-NetConnection 127.0.0.1 -Port $LocalPort -WarningAction SilentlyContinue).TcpTestSucceeded
if (-not $open) {
    Write-Host "Opening SSH tunnel 127.0.0.1:$LocalPort -> ${VpsHost}:1433 ..." -ForegroundColor Cyan
    $tunnel = Start-Process ssh -PassThru -WindowStyle Hidden -ArgumentList @(
        "-i", "`"$SshKey`"", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
        "-N", "-L", "${LocalPort}:127.0.0.1:1433", "root@$VpsHost")
    for ($i = 0; $i -lt 20 -and -not $open; $i++) {
        Start-Sleep -Milliseconds 500
        $open = (Test-NetConnection 127.0.0.1 -Port $LocalPort -WarningAction SilentlyContinue).TcpTestSucceeded
    }
    if (-not $open) { throw "The SSH tunnel did not open." }
}

try {
    # --- 3. sa password, memory only --------------------------------------------------------------
    $pw = (& ssh -i $SshKey -o BatchMode=yes "root@$VpsHost" "sed -n 's/^MSSQL_SA_PASSWORD=//p' /etc/hrms/mssql.env").Trim()
    if (-not $pw) { throw "Could not read the sa password from the VPS." }
    $server = "127.0.0.1,$LocalPort"
    $conn = "Server=$server;Database=$Database;User Id=sa;Password=$pw;Encrypt=True;TrustServerCertificate=True;Connect Timeout=30"
    $common = @(
        "/SourceFile:$DacpacPath",
        "/TargetConnectionString:$conn",
        "/p:BlockOnPossibleDataLoss=True",
        "/p:DropObjectsNotInSource=False",
        "/p:IncludeTransactionalScripts=True",
        "/p:GenerateSmartDefaults=True",
        # The project's database options (e.g. PAGE_VERIFY) are not for this server.
        "/p:ScriptDatabaseOptions=False"
    )

    # --- 4. review script -------------------------------------------------------------------------
    $reviewFile = Join-Path $PSScriptRoot ("HR-vps-deploy-{0}.sql" -f (Get-Date -Format "yyyyMMdd-HHmmss"))
    Write-Host "Generating the deployment script for review..." -ForegroundColor Cyan
    & $sqlpackage /Action:Script @common "/OutputPath:$reviewFile"
    if ($LASTEXITCODE -ne 0) { throw "Script generation failed." }
    Write-Host ""
    Write-Host "Review: $reviewFile" -ForegroundColor Yellow
    Write-Host "Target: VPS $VpsHost / database [$Database]" -ForegroundColor Yellow

    # --- 5. publish -------------------------------------------------------------------------------
    $answer = Read-Host "Type yes to publish"
    if ($answer -ne "yes") { Write-Host "Not published."; exit 0 }
    & $sqlpackage /Action:Publish @common
    if ($LASTEXITCODE -ne 0) { throw "Publish failed." }
    Write-Host "Schema published to [$Database] on the VPS." -ForegroundColor Green
}
finally {
    $pw = $null; $conn = $null; $common = $null
    if ($tunnel -and -not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force }
}
