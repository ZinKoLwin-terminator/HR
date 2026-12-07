#!/bin/bash
# One-time setup of the HRMS mobile API on the UAT server, next to the web API (run as root; safe to run again).
#   - /opt/hrms/mobile-api (the release; filled by hrms-deploy-mobile-api)
#   - /etc/hrms/hrms-mobile.env (root 600): the port and a token signing key generated here, never printed
#   - systemd unit hrms-mobile-api on 127.0.0.1:5001, user hrms, reading /etc/hrms/hrms.env (shared with the web API:
#     connection string, grievance pseudonym key, file folders, AllowedHosts) and then hrms-mobile.env
#   - /var/lib/hrms/announcement-files, the folder both APIs share for announcement files
#   - /usr/local/sbin/hrms-deploy-mobile-api, from this folder
# nginx is not changed here: the /api/v1/ location is added separately (see deploy/uat/README.md).
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
[ -f /etc/hrms/hrms.env ] || { echo "/etc/hrms/hrms.env is missing: set up the web API first."; exit 1; }

install -d -o root -g hrms -m 750 /opt/hrms/mobile-api
install -d -o hrms -g hrms -m 750 /var/lib/hrms/announcement-files
[ -e /opt/hrms/mobile-api/appsettings.Production.json ] || ln -s /etc/hrms/appsettings.Production.json /opt/hrms/mobile-api/appsettings.Production.json

if [ ! -f /etc/hrms/hrms-mobile.env ]; then
  (
  umask 077
  {
    echo "ASPNETCORE_URLS=http://127.0.0.1:5001"
    echo "MobileAuth__SigningKey=$(openssl rand -base64 48 | tr -d '\n')"
  } > /etc/hrms/hrms-mobile.env
  chmod 600 /etc/hrms/hrms-mobile.env
  )
  echo "Created /etc/hrms/hrms-mobile.env with a new signing key."
fi

# Both APIs keep announcement files in the same folder.
if ! grep -q '^Announcement__FileFolder=' /etc/hrms/hrms.env; then
  cp -a /etc/hrms/hrms.env "/etc/hrms/hrms.env.bak.$(date +%Y%m%d%H%M%S)"
  echo "Announcement__FileFolder=/var/lib/hrms/announcement-files" >> /etc/hrms/hrms.env
  echo "Added Announcement__FileFolder to /etc/hrms/hrms.env (backup kept)."
fi

cat > /etc/systemd/system/hrms-mobile-api.service <<'UNIT'
[Unit]
Description=APEX HRMS mobile API
After=network-online.target
Wants=network-online.target

[Service]
User=hrms
Group=hrms
WorkingDirectory=/opt/hrms/mobile-api
EnvironmentFile=/etc/hrms/hrms.env
EnvironmentFile=/etc/hrms/hrms-mobile.env
Environment=ASPNETCORE_ENVIRONMENT=Production
Environment=DOTNET_NOLOGO=1
ExecStart=/usr/bin/dotnet /opt/hrms/mobile-api/Apex.Hrms.MobileApi.dll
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
chmod 644 /etc/systemd/system/hrms-mobile-api.service
systemctl daemon-reload
systemctl enable hrms-mobile-api >/dev/null

install -o root -g root -m 755 "$HERE/hrms-deploy-mobile-api" /usr/local/sbin/hrms-deploy-mobile-api
echo "Mobile API set up. The first release comes from GitHub Actions (deploy-uat-mobile-api.yml)."
