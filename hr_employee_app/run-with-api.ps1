<#
.SYNOPSIS
  Runs the employee app against the real mobile API (USE_MOCK_DATA=false).

.DESCRIPTION
  1. Starts the mobile API (mobile-api, Development profile, local SQL Server
     database "HR") if http://127.0.0.1:5000 is not already answering.
  2. Starts `flutter run` with the right --dart-define values for the target.

  Target:
    web      Browser preview on http://127.0.0.1:5080 (default). 5080 is the only
             CORS origin the Development API allows.
    emulator Android emulator. The emulator reaches this PC as 10.0.2.2.
    phone    A real phone on the same Wi-Fi. The API is started on 0.0.0.0 and the
             app is pointed at this PC's LAN address (override with -ApiHost).

  Sign in with an employee code and password from
  customer-data/"APEX user accounts.csv" (e.g. APEX-001).

.EXAMPLE
  .\run-with-api.ps1
  .\run-with-api.ps1 -Target emulator
  .\run-with-api.ps1 -Target phone -ApiHost 192.168.1.20
#>
[CmdletBinding()]
param(
  [ValidateSet('web', 'emulator', 'phone')]
  [string]$Target = 'web',
  [string]$ApiHost,
  [int]$ApiPort = 5000,
  [string]$Device,
  # By default saving a file under lib/ hot-reloads the app (tool/flutter_autoreload.mjs
  # sends the `r` key). Pass this to run plain `flutter run` instead.
  [switch]$NoAutoReload
)

$ErrorActionPreference = 'Stop'
$appDir = $PSScriptRoot
$apiProject = Join-Path $appDir '..\mobile-api\src\Apex.Hrms.MobileApi'

# --- Where will the app find the API? -------------------------------------
switch ($Target) {
  'web'      { $hostName = '127.0.0.1' }   # not "localhost": ::1 is unreachable on some PCs
  'emulator' { $hostName = '10.0.2.2' }
  'phone' {
    if (-not $ApiHost) {
      $ApiHost = (Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -match '^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))\.' -and $_.InterfaceAlias -notmatch 'vEthernet|Loopback|VPN' } |
        Select-Object -First 1).IPAddress
    }
    if (-not $ApiHost) { throw 'Could not find a LAN address. Pass -ApiHost <this PC''s IP>.' }
    $hostName = $ApiHost
  }
}
if ($ApiHost -and $Target -ne 'phone') { $hostName = $ApiHost }
$apiBase = "http://${hostName}:$ApiPort/api/v1"

# --- Start the API if needed ----------------------------------------------
function Test-Api {
  try {
    (Invoke-WebRequest -Uri "http://127.0.0.1:$ApiPort/health/ready" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200
  } catch { $false }
}

if (Test-Api) {
  Write-Host "Mobile API already running on port $ApiPort." -ForegroundColor Green
} else {
  $profileName = if ($Target -eq 'phone') { 'lan' } else { 'http' }
  Write-Host "Starting the mobile API (profile '$profileName')..." -ForegroundColor Cyan
  Start-Process -FilePath 'dotnet' -WorkingDirectory $apiProject `
    -ArgumentList @('run', '--launch-profile', $profileName) -WindowStyle Minimized | Out-Null
  $deadline = (Get-Date).AddSeconds(120)
  while (-not (Test-Api)) {
    if ((Get-Date) -gt $deadline) { throw 'The mobile API did not become ready within 2 minutes.' }
    Start-Sleep -Seconds 2
  }
  Write-Host 'Mobile API is ready.' -ForegroundColor Green
}

if ($Target -eq 'phone') {
  Write-Host "Phone: allow inbound TCP $ApiPort in Windows Firewall if the app cannot connect." -ForegroundColor Yellow
}

# --- Run the app -----------------------------------------------------------
$defines = @(
  '--dart-define=APP_ENV=development',
  '--dart-define=USE_MOCK_DATA=false',
  "--dart-define=API_BASE_URL=$apiBase"
)
$flutterArgs = @('run') + $defines
switch ($Target) {
  'web'      { $flutterArgs += @('-d', 'web-server', '--web-hostname', '127.0.0.1', '--web-port', '5080') }
  'emulator' { if ($Device) { $flutterArgs += @('-d', $Device) } }
  'phone'    { if ($Device) { $flutterArgs += @('-d', $Device) } }
}

Write-Host "App -> $apiBase" -ForegroundColor Cyan
if ($Target -eq 'web') { Write-Host 'Open http://127.0.0.1:5080 once flutter reports it is serving.' -ForegroundColor Cyan }
Set-Location $appDir
if (-not $NoAutoReload -and (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Auto hot reload is on: saving a file under lib/ reloads the app. (-NoAutoReload to turn off)' -ForegroundColor Cyan
  & node (Join-Path $appDir 'tool\flutter_autoreload.mjs') @($flutterArgs[1..($flutterArgs.Length - 1)])
} else {
  & flutter @flutterArgs
}
