#!/bin/bash
# One-time setup of the APEX HRMS VPS (z.com): web API, mobile API, Angular UI and SQL Server on one Ubuntu server.
# Run as root from the folder that holds this script and the other files in deploy/vps/server/; safe to run again:
#     bash setup-vps.sh <public IPv4> <CI public key file>
#
# What it sets up:
#   - OS: updates, unattended security upgrades, 2 GB swap (if none), ufw (SSH port, 80, 443), fail2ban
#   - SQL Server 2022 Express in Docker (container hrms-sql), on 127.0.0.1:1433 only; data in /var/lib/hrms-mssql;
#     the sa password is generated here into /etc/hrms/mssql.env (root 600) and never printed; nightly backups
#   - ASP.NET Core 10 runtime; service user hrms; systemd units hrms-api (127.0.0.1:5000) and hrms-mobile-api (5001)
#   - /var/lib/hrms: the file folders (KPI evidence, grievance and announcement files, Excel uploads, employee photos)
#     and the data protection key ring
#   - /etc/hrms/hrms.env (root 600): settings and a new Grievance pseudonym key. The connection string is added later by
#     create-db-login.sh. An existing hrms.env is never overwritten; a setting added since it was made (such as
#     Employee__PhotoFolder) is appended to it, with a backup, and the running APIs are restarted.
#   - nginx + Let's Encrypt for <ip-with-dashes>.sslip.io: UI at /, web API at /api/, mobile API at /api/v1/
#   - CI user "deploy": SSH key login only, forced to hrms-ci-gate, which may only run hrms-deploy (sudo)
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
PUBLIC_IP="${1:-}"
CI_KEY_FILE="${2:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
[[ "$PUBLIC_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "Usage: bash setup-vps.sh <public IPv4> <CI public key file>"; exit 1; }
[ -f "$CI_KEY_FILE" ] && grep -qE '^ssh-ed25519 [A-Za-z0-9+/=]+' "$CI_KEY_FILE" || { echo "CI public key file (ssh-ed25519) missing."; exit 1; }
for f in hrms-deploy hrms-ci-gate hrms-db-backup create-db-login.sh; do
  [ -f "$HERE/$f" ] || { echo "$HERE/$f is missing: copy the whole deploy/vps/server folder."; exit 1; }
done
. /etc/os-release
[ "$ID" = ubuntu ] || { echo "This script is written for Ubuntu (found $PRETTY_NAME)."; exit 1; }

HOST="${PUBLIC_IP//./-}.sslip.io"
export DEBIAN_FRONTEND=noninteractive
step() { echo; echo "== $*"; }

step "1/9  Packages"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get install -y -q curl ca-certificates rsync jq openssl nginx certbot ufw fail2ban unattended-upgrades docker.io \
  software-properties-common
systemctl enable --now docker fail2ban >/dev/null

step "2/9  Swap and firewall"
if ! swapon --show --noheadings | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "2 GB swap added."
fi
# Allow the port(s) sshd really listens on before enabling the firewall, so this session is not cut off.
for p in $(sshd -T 2>/dev/null | awk '$1=="port"{print $2}' | sort -u); do ufw allow "$p/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,12p'

step "3/9  ASP.NET Core 10 runtime"
if ! dotnet --list-runtimes 2>/dev/null | grep -q '^Microsoft.AspNetCore.App 10\.'; then
  if ! apt-get install -y -q aspnetcore-runtime-10.0 2>/dev/null; then
    add-apt-repository -y ppa:dotnet/backports
    apt-get update -q
    apt-get install -y -q aspnetcore-runtime-10.0
  fi
fi
dotnet --list-runtimes | grep AspNetCore

step "4/9  SQL Server 2022 Express (Docker, 127.0.0.1:1433)"
install -d -o root -g root -m 755 /etc/hrms
if [ ! -f /etc/hrms/mssql.env ]; then
  # Upper case, lower case, digits and a symbol: SQL Server's password policy. SQLCMDPASSWORD lets
  # "docker exec hrms-sql sqlcmd -U sa" log in without the password ever appearing on a command line.
  pw="Sa-$(openssl rand -hex 20)"
  ( umask 077; printf 'MSSQL_SA_PASSWORD=%s\nSQLCMDPASSWORD=%s\n' "$pw" "$pw" > /etc/hrms/mssql.env )
  unset pw
  echo "Generated the sa password in /etc/hrms/mssql.env."
fi
install -d -o 10001 -g 0 -m 770 /var/lib/hrms-mssql /var/lib/hrms-mssql/backup
if ! docker inspect hrms-sql >/dev/null 2>&1; then
  docker run -d --name hrms-sql --restart unless-stopped \
    -p 127.0.0.1:1433:1433 \
    -e ACCEPT_EULA=Y -e MSSQL_PID=Express -e MSSQL_MEMORY_LIMIT_MB=2048 \
    --env-file /etc/hrms/mssql.env \
    -v /var/lib/hrms-mssql:/var/opt/mssql \
    mcr.microsoft.com/mssql/server:2022-latest >/dev/null
fi
for _ in $(seq 1 40); do
  docker exec hrms-sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -Q "SELECT 1" >/dev/null 2>&1 && break
  sleep 3
done
docker exec hrms-sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -h -1 -Q "SET NOCOUNT ON; SELECT @@VERSION" \
  | head -1
install -o root -g root -m 755 "$HERE/hrms-db-backup" /usr/local/sbin/hrms-db-backup
echo '30 2 * * * root /usr/local/sbin/hrms-db-backup >> /var/log/hrms-db-backup.log 2>&1' > /etc/cron.d/hrms-db-backup
install -o root -g root -m 755 "$HERE/create-db-login.sh" /usr/local/sbin/hrms-create-db-login

step "5/9  Service user, folders and settings"
id hrms >/dev/null 2>&1 || useradd --system --home-dir /var/lib/hrms --shell /usr/sbin/nologin hrms
install -d -o root -g hrms -m 750 /opt/hrms /opt/hrms/api /opt/hrms/mobile-api
install -d -o hrms -g hrms -m 750 /var/lib/hrms
for d in keys kpi-evidence grievance-files announcement-files excel-uploads; do
  install -d -o hrms -g hrms -m 750 "/var/lib/hrms/$d"
done
# Employee profile photos are personal data: only the service user can read them.
install -d -o hrms -g hrms -m 700 /var/lib/hrms/employee-photos
install -d -o hrms -g hrms -m 700 /var/lib/hrms/company-logos
ENV_CHANGED=0
if [ ! -f /etc/hrms/hrms.env ]; then
  (
  umask 077
  cat > /etc/hrms/hrms.env <<ENV
# APEX HRMS settings, shared by hrms-api and hrms-mobile-api. root 600. Never commit or print this file.
AllowedHosts=$HOST
Cors__AllowedOrigins__0=https://$HOST
Hosting__ForwardedHeaders__Enabled=true
Hosting__ForwardedHeaders__KnownProxies__0=127.0.0.1
DataProtection__KeysPath=/var/lib/hrms/keys
Kpi__EvidenceFolder=/var/lib/hrms/kpi-evidence
Grievance__FileFolder=/var/lib/hrms/grievance-files
Announcement__FileFolder=/var/lib/hrms/announcement-files
Excel__StorageFolder=/var/lib/hrms/excel-uploads
Employee__PhotoFolder=/var/lib/hrms/employee-photos
Company__LogoFolder=/var/lib/hrms/company-logos
# Moving data from another server? Replace this with that server's key, or anonymous grievances lose their submitter.
Grievance__PseudonymKey=$(openssl rand -base64 48 | tr -d '\n')
OpenApi__Enabled=false
# Password-reset mail (fill in, then: systemctl restart hrms-api)
#Email__Smtp__Host=
#Email__Smtp__FromAddress=
#Email__Smtp__UserName=
#Email__Smtp__Password=
# ConnectionStrings__Hrms is added by hrms-create-db-login.
ENV
  )
  echo "Created /etc/hrms/hrms.env (new Grievance pseudonym key)."
fi
# Settings added after a server was first set up: appended to an existing hrms.env (one backup per run). Without
# Employee__PhotoFolder the APIs fall back to a folder inside the read-only release, and photo uploads fail.
add_env() {
  if ! grep -q "^$1=" /etc/hrms/hrms.env; then
    [ "$ENV_CHANGED" = 1 ] || cp -a /etc/hrms/hrms.env "/etc/hrms/hrms.env.bak.$(date +%Y%m%d%H%M%S)"
    echo "$1=$2" >> /etc/hrms/hrms.env
    ENV_CHANGED=1
    echo "Added $1 to /etc/hrms/hrms.env (backup kept)."
  fi
}
add_env Employee__PhotoFolder /var/lib/hrms/employee-photos
add_env Company__LogoFolder /var/lib/hrms/company-logos
if [ ! -f /etc/hrms/hrms-mobile.env ]; then
  ( umask 077; printf 'MobileAuth__SigningKey=%s\n' "$(openssl rand -base64 48 | tr -d '\n')" > /etc/hrms/hrms-mobile.env )
  echo "Created /etc/hrms/hrms-mobile.env (new token signing key)."
fi
if [ ! -f /etc/hrms/appsettings.Production.json ]; then
  cat > /etc/hrms/appsettings.Production.json <<'JSON'
{
  "Logging": {
    "LogLevel": {
      "Default": "Warning",
      "Apex.Hrms": "Information",
      "Microsoft.Hosting.Lifetime": "Information"
    }
  }
}
JSON
  chmod 644 /etc/hrms/appsettings.Production.json
fi
for app in api mobile-api; do
  [ -e "/opt/hrms/$app/appsettings.Production.json" ] || ln -s /etc/hrms/appsettings.Production.json "/opt/hrms/$app/appsettings.Production.json"
done

step "6/9  systemd units"
unit() { # name, description, folder, dll, port, extra EnvironmentFile line
  cat > "/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=$2
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=hrms
Group=hrms
WorkingDirectory=/opt/hrms/$3
Environment=ASPNETCORE_ENVIRONMENT=Production
Environment=ASPNETCORE_URLS=http://127.0.0.1:$5
Environment=DOTNET_NOLOGO=1
EnvironmentFile=/etc/hrms/hrms.env
$6
ExecStart=/usr/bin/dotnet /opt/hrms/$3/$4
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/hrms

[Install]
WantedBy=multi-user.target
UNIT
}
unit hrms-api "APEX HRMS web API" api Apex.Hrms.Api.dll 5000 ""
unit hrms-mobile-api "APEX HRMS mobile API" mobile-api Apex.Hrms.MobileApi.dll 5001 "EnvironmentFile=/etc/hrms/hrms-mobile.env"
systemctl daemon-reload
systemctl enable hrms-api hrms-mobile-api >/dev/null 2>&1
echo "hrms-api and hrms-mobile-api enabled (they start with the first release from GitHub Actions)."
# A running API reads hrms.env only when it starts: restart the ones already running so an added setting takes effect.
if [ "$ENV_CHANGED" = 1 ]; then
  systemctl try-restart hrms-api hrms-mobile-api
  echo "Restarted the running APIs to apply the new settings."
fi

step "7/9  nginx and HTTPS for $HOST"
install -d -o root -g root -m 755 /var/www/acme /var/www/hrms /var/www/hrms/releases
if [ ! -e /var/www/hrms/current ]; then
  install -d -m 755 /var/www/hrms/releases/placeholder
  echo '<!doctype html><title>APEX HRMS</title><p>APEX HRMS: waiting for the first UI deployment.</p>' \
    > /var/www/hrms/releases/placeholder/index.html
  ln -sfn /var/www/hrms/releases/placeholder /var/www/hrms/current
fi
rm -f /etc/nginx/sites-enabled/default
# The HTTPS site is rewritten below; until then only the port 80 site is enabled (a re-run must not fail on an old copy).
rm -f /etc/nginx/sites-enabled/hrms
cat > /etc/nginx/sites-available/hrms-http <<NGINX
# Port 80: Let's Encrypt challenges, everything else goes to HTTPS.
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    location ^~ /.well-known/acme-challenge/ { root /var/www/acme; }
    location / { return 301 https://$HOST\$request_uri; }
}
NGINX
# Compress the UI bundle and the API responses. "gzip on" is in Ubuntu's nginx.conf (a second one would be a
# duplicate directive). API compression is safe from BREACH-style attacks here: the web API logs in with a
# SameSite=Strict cookie (another site cannot send authenticated requests) and the mobile API with a bearer
# header. Excel, PDF and images are already compressed and are left out.
cat > /etc/nginx/conf.d/hrms-gzip.conf <<'NGINX'
gzip_vary on;
gzip_proxied any;
gzip_comp_level 6;
gzip_min_length 1024;
gzip_types text/css text/javascript application/javascript application/manifest+json image/svg+xml
           application/json application/problem+json text/plain text/csv application/xml;
NGINX
ln -sfn /etc/nginx/sites-available/hrms-http /etc/nginx/sites-enabled/hrms-http
nginx -t -q
systemctl reload nginx
if [ ! -f "/etc/letsencrypt/live/$HOST/fullchain.pem" ]; then
  certbot certonly --webroot -w /var/www/acme -d "$HOST" --agree-tos --register-unsafely-without-email -n
fi
install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx

proxy() { # location, port
  cat <<LOC
    location ^~ $1 {
        proxy_pass http://127.0.0.1:$2;
        proxy_http_version 1.1;
        proxy_set_header Host              \$host;
        proxy_set_header X-Forwarded-For   \$remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 120s;
    }
LOC
}
{
cat <<NGINX
# APEX HRMS: UI (static), web API (/api/, 127.0.0.1:5000) and mobile API (/api/v1/, 127.0.0.1:5001), one origin so the
# __Host- session cookie works. Written by deploy/vps/server/setup-vps.sh.
server {
    listen 443 ssl http2 default_server;
    listen [::]:443 ssl http2 default_server;
    server_name $HOST;

    ssl_certificate     /etc/letsencrypt/live/$HOST/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$HOST/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_session_cache   shared:SSL:10m;
    server_tokens off;
    client_max_body_size 30m;

NGINX
proxy /api/v1/ 5001
proxy /api/ 5000
proxy /health/ 5000
proxy /swagger 5000
proxy /openapi/ 5000
cat <<'NGINX'

    root /var/www/hrms/current;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    add_header Strict-Transport-Security "max-age=31536000" always;

    # Employee app: the newest APK from build-uat-apk.yml (hrms-deploy apk), not the copy inside the UI release.
    location = /downloads/apex-hrms.apk {
        alias /var/www/hrms-downloads/apex-hrms.apk;
        types { }
        default_type application/vnd.android.package-archive;
        add_header Cache-Control "no-cache" always;
        add_header X-Content-Type-Options nosniff always;
    }

    # Hashed bundles (new names on every build): cache for a year.
    location ~* "^/(media/.+|[^/]+-[A-Za-z0-9]{8}\.(js|css))$" {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        try_files $uri =404;
    }
    # Files with an extension must exist; app routes (no extension) get index.html.
    location ~ \.[A-Za-z0-9]+$ { try_files $uri =404; }
    location = /index.html {
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header X-Content-Type-Options nosniff always;
        add_header Referrer-Policy strict-origin-when-cross-origin always;
        add_header Strict-Transport-Security "max-age=31536000" always;
    }
    location / { try_files $uri /index.html; }
}
NGINX
} > /etc/nginx/sites-available/hrms
ln -sfn /etc/nginx/sites-available/hrms /etc/nginx/sites-enabled/hrms
nginx -t -q
systemctl reload nginx
echo "nginx serves https://$HOST"

step "8/9  Deploy scripts"
install -o root -g root -m 755 "$HERE/hrms-deploy" /usr/local/sbin/hrms-deploy
install -o root -g root -m 755 "$HERE/hrms-ci-gate" /usr/local/sbin/hrms-ci-gate

step "9/9  CI user 'deploy' (GitHub Actions)"
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/sh deploy
passwd -l deploy >/dev/null
install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
# restrict: no shell, forwarding or pty; the key can only run hrms-ci-gate.
printf 'restrict,command="/usr/local/sbin/hrms-ci-gate" %s\n' "$(awk '{print $1" "$2" github-actions"}' "$CI_KEY_FILE")" \
  > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
echo 'deploy ALL=(root) NOPASSWD: /usr/local/sbin/hrms-deploy' > /etc/sudoers.d/hrms-deploy
chmod 440 /etc/sudoers.d/hrms-deploy
visudo -cf /etc/sudoers.d/hrms-deploy >/dev/null

echo
echo "Done. Next (see deploy/vps/README.md):"
echo "  1. Publish the schema through an SSH tunnel, then run: hrms-create-db-login"
echo "  2. Add the GitHub secrets and push to uat_deploy."
echo "  Site: https://$HOST"
