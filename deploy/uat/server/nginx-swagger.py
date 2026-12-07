#!/usr/bin/env python3
"""Serves the web API's Swagger UI (/swagger) and OpenAPI document (/openapi/) on the Let's Encrypt host
54-251-230-240.sslip.io too, so a browser opens them without a certificate warning (UAT only: OpenApi__Enabled=true).
The mobile API's (/api/v1/swagger) already passes through /api/v1/. Run as root; safe to run again. Backs the site up,
tests the configuration and reloads nginx; puts the backup back when the test fails. Never prints the origin secret.
"""
import shutil
import subprocess
import sys
import time

SITE = subprocess.run(['readlink', '-f', '/etc/nginx/sites-enabled/hrms-cloudfront'],
                      capture_output=True, text=True, check=True).stdout.strip()
CATCH_ALL = '    location / { return 404; }'
BLOCK = (
    '    # OpenAPI document and Swagger UI of the web API (UAT only, OpenApi__Enabled=true)\n'
    '    location ~ ^/(swagger|openapi/) {\n'
    '        proxy_pass http://127.0.0.1:5000;\n'
    '        proxy_http_version 1.1;\n'
    '        proxy_set_header Host              $host;\n'
    '        proxy_set_header X-Forwarded-For   $remote_addr;\n'
    '        proxy_set_header X-Forwarded-Proto https;\n'
    '    }\n\n'
)


def main() -> int:
    text = open(SITE).read()
    if 'location ~ ^/(swagger|openapi/)' in text:
        print('nginx: /swagger is already served on the sslip.io host.')
        return 0
    if CATCH_ALL not in text:
        print('hrms-cloudfront: catch-all location not found; nothing changed.')
        return 1
    backup = f'/root/hrms-cloudfront.nginx.bak.{time.strftime("%Y%m%d%H%M%S")}'
    shutil.copy2(SITE, backup)
    open(SITE, 'w').write(text.replace(CATCH_ALL, BLOCK + CATCH_ALL, 1))
    if subprocess.run(['nginx', '-t'], capture_output=True).returncode != 0:
        shutil.copy2(backup, SITE)
        print('nginx -t failed; the backup was put back.')
        return 1
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    print(f'nginx: /swagger and /openapi/ now served on the sslip.io host (backup {backup}).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
