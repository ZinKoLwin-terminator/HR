#!/bin/bash
# Creates (or resets) the API's own SQL login hrms_api in role hrms_api (data access only, no DDL) on the VPS SQL Server,
# with a new random password, and writes the connection string into /etc/hrms/hrms.env. The password is never printed.
# Installed as /usr/local/sbin/hrms-create-db-login by setup-vps.sh. Run as root AFTER the schema is published
# (the HR database and its hrms_api role must exist). Safe to run again: it rotates the password.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
ENV_FILE=/etc/hrms/hrms.env
sql() { docker exec -i hrms-sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -h -1 "$@"; }

ok=$(sql -Q "SET NOCOUNT ON; SELECT CASE WHEN DB_ID(N'HR') IS NOT NULL THEN 1 ELSE 0 END" | tr -d '[:space:]')
[ "$ok" = 1 ] || { echo "Database HR not found: publish the schema first (deploy/vps/README.md)."; exit 1; }

pw="Hr-$(openssl rand -hex 24)"
# Through stdin, so the password never appears on a command line.
sql <<SQL
SET NOCOUNT ON;
USE [master];
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'hrms_api')
    CREATE LOGIN [hrms_api] WITH PASSWORD = N'$pw', CHECK_POLICY = ON, DEFAULT_DATABASE = [HR];
ELSE
    ALTER LOGIN [hrms_api] WITH PASSWORD = N'$pw';
GO
USE [HR];
IF DATABASE_PRINCIPAL_ID(N'hrms_api') IS NULL OR
   (SELECT type FROM sys.database_principals WHERE name = N'hrms_api') <> 'R'
    THROW 50000, 'Role hrms_api is missing in HR: publish the schema first.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'hrms_api_login')
    CREATE USER [hrms_api_login] FOR LOGIN [hrms_api];
ELSE
    ALTER USER [hrms_api_login] WITH LOGIN = [hrms_api];
ALTER ROLE [hrms_api] ADD MEMBER [hrms_api_login];
GO
SQL

conn="Server=127.0.0.1,1433;Database=HR;User Id=hrms_api;Password=$pw;Encrypt=True;TrustServerCertificate=True"
cp -p "$ENV_FILE" "$ENV_FILE.bak-$(date +%Y%m%d%H%M%S)"
# Single quotes: systemd strips them; bash "source" then reads ; literally.
( umask 077; { grep -v '^ConnectionStrings__Hrms=' "$ENV_FILE"; printf "ConnectionStrings__Hrms='%s'\n" "$conn"; } > "$ENV_FILE.new" )
mv "$ENV_FILE.new" "$ENV_FILE"
unset pw conn
echo "Login hrms_api ready; connection string saved in $ENV_FILE (backup kept)."

for s in hrms-api hrms-mobile-api; do
  if systemctl is-active --quiet "$s"; then systemctl restart "$s"; echo "Restarted $s."; fi
done
