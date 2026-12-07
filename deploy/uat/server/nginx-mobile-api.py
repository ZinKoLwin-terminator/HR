#!/usr/bin/env python3
"""Routes /api/v1/ (the mobile API, 127.0.0.1:5001) in the two nginx sites of the UAT server. Run as root; safe to run again.

- hrms-api (the IP, self-signed): /api/v1/ goes to the mobile API.
- hrms-cloudfront (54-251-230-240.sslip.io, Let's Encrypt): the CloudFront origin check moves from the server level into
  location /api/ (CloudFront still needs it), and /api/v1/ is added without it, so the phone app can reach the mobile API
  directly over a trusted certificate.

Backs both files up, tests the configuration and reloads nginx; restores the backups when the test fails. Never prints the
CloudFront origin secret.
"""
import re
import shutil
import subprocess
import sys
import time

API = '/etc/nginx/sites-available/hrms-api'
CLOUDFRONT = '/etc/nginx/sites-available/hrms-cloudfront'
CATCH_ALL = '    location / { return 404; }'


def block(forwarded_for: str, proto: str) -> str:
    return (
        '    # Mobile API (the phone app), 127.0.0.1:5001\n'
        '    location /api/v1/ {\n'
        '        proxy_pass http://127.0.0.1:5001;\n'
        '        proxy_http_version 1.1;\n'
        '        proxy_set_header Host              $host;\n'
        f'        proxy_set_header X-Forwarded-For   {forwarded_for};\n'
        f'        proxy_set_header X-Forwarded-Proto {proto};\n'
        '        proxy_read_timeout 120s;\n'
        '    }\n\n'
    )


def real(path: str) -> str:
    return subprocess.run(['readlink', '-f', path.replace('sites-available', 'sites-enabled')],
                          capture_output=True, text=True, check=True).stdout.strip() or path


def main() -> int:
    paths = [real(API), real(CLOUDFRONT)]
    stamp = time.strftime('%Y%m%d%H%M%S')
    backups = {p: f'/root/{p.rsplit("/", 1)[1]}.nginx.bak.{stamp}' for p in paths}
    for path, backup in backups.items():
        shutil.copy2(path, backup)

    api = open(paths[0]).read()
    if 'location /api/v1/' not in api:
        if CATCH_ALL not in api:
            print('hrms-api: catch-all location not found; nothing changed.')
            return 1
        api = api.replace(CATCH_ALL, block('$remote_addr', '$scheme') + CATCH_ALL, 1)

    cf = open(paths[1]).read()
    if 'location /api/v1/' not in cf:
        check = re.search(r'^    if \(\$http_x_origin_verify != "[^"]+"\) \{ return 403; \}\n', cf, re.M)
        if not check or CATCH_ALL not in cf or '    location /api/ {\n' not in cf:
            print('hrms-cloudfront: expected lines not found; nothing changed.')
            return 1
        line = check.group(0)
        cf = cf.replace(line, '', 1)
        cf = cf.replace('    location /api/ {\n', '    location /api/ {\n    ' + line, 1)
        cf = cf.replace(CATCH_ALL, block('$remote_addr', 'https') + CATCH_ALL, 1)

    open(paths[0], 'w').write(api)
    open(paths[1], 'w').write(cf)
    test = subprocess.run(['nginx', '-t'], capture_output=True, text=True)
    if test.returncode != 0:
        for path, backup in backups.items():
            shutil.copy2(backup, path)
        print('nginx -t failed; the backups were put back. Check nginx -t on the server.')
        return 1
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    print('nginx: /api/v1/ now goes to the mobile API (backups in /root/*.nginx.bak.%s).' % stamp)
    return 0


if __name__ == '__main__':
    sys.exit(main())
