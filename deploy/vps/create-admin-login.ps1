<#
.SYNOPSIS
  Creates (or resets the password of) your own SQL Server login with sysadmin rights (the same as sa) on the VPS.

.DESCRIPTION
  Asks for a login name and a password (twice, hidden). The password goes to the server only through the SSH
  connection's input: it is never shown, never put on a command line and never written to disk.
  Then connect with SSMS through the SSH tunnel (see README.md).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\create-admin-login.ps1
#>
param(
    [string]$VpsHost = "118.27.148.116",
    [string]$SshKey = (Join-Path $env:USERPROFILE ".ssh\hrms-vps")
)
$ErrorActionPreference = "Stop"

function Read-Plain([string]$prompt) {
    $secure = Read-Host $prompt -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

$login = (Read-Host "Login name (letters, digits, _ . -)").Trim()
if ($login -notmatch '^[A-Za-z][A-Za-z0-9_.-]{2,63}$') { throw "Login name: 3-64 characters, starting with a letter." }
if ($login -in @('sa', 'hrms_api')) { throw "Choose another name: $login is used by the system." }

$pw = Read-Plain "Password"
$pw2 = Read-Plain "Password again"
if ($pw -cne $pw2) { throw "The passwords do not match." }
if ($pw -match "[^ -~]") { throw "Use only English letters, digits and symbols (no spaces at the ends)." }
$classes = @('[A-Z]', '[a-z]', '[0-9]', '[^A-Za-z0-9]') | Where-Object { $pw -cmatch $_ }
if ($pw.Length -lt 12 -or $classes.Count -lt 3) {
    throw "Password: at least 12 characters and 3 of: upper case, lower case, digit, symbol."
}

$pwSql = $pw.Replace("'", "''")
$sql = @"
SET NOCOUNT ON;
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'$login')
    CREATE LOGIN [$login] WITH PASSWORD = N'$pwSql', CHECK_POLICY = ON, DEFAULT_DATABASE = [master];
ELSE
    ALTER LOGIN [$login] WITH PASSWORD = N'$pwSql';
ALTER SERVER ROLE [sysadmin] ADD MEMBER [$login];
SELECT 'OK: ' + name + ' is sysadmin' FROM sys.server_principals WHERE name = N'$login' AND IS_SRVROLEMEMBER('sysadmin', name) = 1;
GO
"@

$sql | & ssh -i $SshKey -o BatchMode=yes "root@$VpsHost" "docker exec -i hrms-sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -h -1 -W"
$code = $LASTEXITCODE
$pw = $null; $pw2 = $null; $pwSql = $null; $sql = $null
if ($code -ne 0) { throw "Creating the login failed." }
Write-Host ""
Write-Host "SSMS: open the tunnel, then connect to 127.0.0.1,14330 as $login (Encrypt Mandatory, Trust server certificate)." -ForegroundColor Green
