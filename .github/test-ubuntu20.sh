#!/usr/bin/env bash
# Prueba aislada de CI: nunca ejecutar en el dedicado del usuario.
set -Eeuo pipefail
[[ -f /.dockerenv && ${COLEGIO_TEST_CONTAINER:-} == 1 ]] || { echo 'Solo se permite en el contenedor de prueba de CI.' >&2; exit 1; }
printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d
chmod 755 /usr/sbin/policy-rc.d
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl ca-certificates xz-utils nginx apache2-utils openssl
cd /tmp
curl -fsSLO https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt
archive=$(awk '$2 ~ /^node-v24\.[0-9]+\.[0-9]+-linux-x64\.tar\.xz$/ {print $2}' SHASUMS256.txt)
curl -fsSLO "https://nodejs.org/dist/latest-v24.x/$archive"
grep -F "  $archive" SHASUMS256.txt | sha256sum -c -
tar -xJf "$archive"
export PATH="/tmp/${archive%.tar.xz}/bin:$PATH"
cd /project
bash -n deploy/instalar-ubuntu.sh
bash -n deploy/respaldar.sh
node --test server/*.test.mjs
mkdir -p /etc/letsencrypt/live/colegio-nuevo-mundo /var/www/colegio-acme
openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj /CN=colegio.example -keyout /etc/letsencrypt/live/colegio-nuevo-mundo/privkey.pem -out /etc/letsencrypt/live/colegio-nuevo-mundo/fullchain.pem >/dev/null 2>&1
export SITE_ORIGIN=https://colegio.example PORT=14874 DATA_ROOT=/tmp/colegio-data
EDITOR_KEY=$(printf '%064d' 0); export EDITOR_KEY
node deploy/nginx-config.mjs > /etc/nginx/sites-enabled/colegio-nuevo-mundo.conf
chmod 600 /etc/nginx/sites-enabled/colegio-nuevo-mundo.conf
htpasswd -bcB /etc/nginx/colegio-nuevo-mundo.htpasswd administrador solo-prueba
chown root:www-data /etc/nginx/colegio-nuevo-mundo.htpasswd
chmod 640 /etc/nginx/colegio-nuevo-mundo.htpasswd
nginx -t
node server/portable-server.mjs >/tmp/colegio-server.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; nginx -s quit 2>/dev/null || true' EXIT
for attempt in {1..15}; do if curl -fsS http://127.0.0.1:14874/healthz >/dev/null; then break; fi; sleep 1; done
nginx
alias_curl(){ curl --noproxy '*' --resolve colegio.example:443:127.0.0.1 -ksS "$@"; }
[[ $(alias_curl -o /dev/null -w '%{http_code}' https://colegio.example/admin/) == 401 ]]
alias_curl -f -u administrador:solo-prueba https://colegio.example/api/editor/runtime.js | grep -q 'enabled:true'
alias_curl -f https://colegio.example/contenido/colegio.json > /tmp/content.json
alias_curl -f https://colegio.example/contenido/publicacion.json > /tmp/proof.json
node --input-type=module -e 'import fs from "node:fs";const c=JSON.parse(fs.readFileSync("/tmp/content.json"));c.inicio.antetitulo="Guardado verificado en Ubuntu 20.04";const p=JSON.parse(fs.readFileSync("/tmp/proof.json"));console.log(JSON.stringify({content:c,expectedHash:p.contentHash}));' > /tmp/publish.json
alias_curl -f -u administrador:solo-prueba -H 'Origin: https://colegio.example' -H 'X-Colegio-Editor: 1' -H 'Content-Type: application/json' --data-binary @/tmp/publish.json https://colegio.example/api/editor/publish >/tmp/result.json
alias_curl -f https://colegio.example/ | grep -q 'Guardado verificado en Ubuntu 20.04'
[[ $(alias_curl -o /dev/null -w '%{http_code}' https://colegio.example/server/portable-server.mjs) == 404 ]]
echo 'Ubuntu 20.04: sintaxis, Node.js 24, Nginx, HTTPS de prueba, autenticación y Guardar -> página visible comprobados.'
