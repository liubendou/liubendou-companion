#!/usr/bin/env bash
# Deploy / update the optional self-hosted liubendou-relay (E2E sync + SSE push) on your Linux server.
# Required env vars:
#   LBD_SERVER_HOST       e.g. root@relay.example.com
# Optional env vars:
#   LBD_SSH_KEY           path to SSH private key (default: ~/.ssh/id_ed25519)
#   LBD_PUBLIC_BASE_URL   e.g. https://relay.example.com/liubendou
#
# Usage:
#   LBD_SERVER_HOST=root@relay.example.com LBD_PUBLIC_BASE_URL=https://relay.example.com/liubendou \
#     ./server/install_on_server.sh
set -euo pipefail

HOST="${LBD_SERVER_HOST:?Set LBD_SERVER_HOST (e.g. root@relay.example.com)}"
KEY="${LBD_SSH_KEY:-$HOME/.ssh/id_ed25519}"
PUBLIC_URL="${LBD_PUBLIC_BASE_URL:-http://127.0.0.1:18765}"
SSH_OPTS=(-i "$KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10)
PROJ="$(cd "$(dirname "$0")/.." && pwd)"

echo "1/3 Uploading relay server and systemd unit..."
ssh "${SSH_OPTS[@]}" "$HOST" "mkdir -p /opt/liubendou-relay /etc/liubendou /var/lib/liubendou-relay /etc/nginx/snippets && chmod 700 /etc/liubendou"
scp "${SSH_OPTS[@]}" "$PROJ/server/liubendou_relay.py" "$HOST:/opt/liubendou-relay/liubendou_relay.py"
scp "${SSH_OPTS[@]}" "$PROJ/server/liubendou-relay.service" "$HOST:/etc/systemd/system/liubendou-relay.service"
scp "${SSH_OPTS[@]}" "$PROJ/server/nginx-liubendou.conf" "$HOST:/etc/nginx/snippets/liubendou-relay.conf"

echo "2/3 Ensuring admin token exists and starting systemd service..."
ssh "${SSH_OPTS[@]}" "$HOST" "
  set -e
  getent group liubendou >/dev/null 2>&1 || groupadd --system liubendou
  id -u liubendou >/dev/null 2>&1 || useradd --system -g liubendou --no-create-home --shell /usr/sbin/nologin liubendou
  if [[ ! -f /etc/liubendou/admin.token ]]; then
    (umask 077 && python3 -c 'import secrets; print(secrets.token_hex(24))' > /etc/liubendou/admin.token)
  fi
  chown -R liubendou:liubendou /var/lib/liubendou-relay
  chown root:liubendou /etc/liubendou /etc/liubendou/admin.token
  chmod 750 /etc/liubendou
  chmod 640 /etc/liubendou/admin.token
  chmod 755 /opt/liubendou-relay /opt/liubendou-relay/liubendou_relay.py
  systemctl daemon-reload
  systemctl enable --now liubendou-relay
  systemctl restart liubendou-relay
  sleep 0.8
  curl -sf http://127.0.0.1:18765/api/health && echo ''
"

echo "3/3 Done."
echo "Add 'include /etc/nginx/snippets/liubendou-relay.conf;' inside your Nginx HTTPS server {} block,"
echo "then run 'nginx -t && systemctl reload nginx' and verify: ${PUBLIC_URL}/api/health"
