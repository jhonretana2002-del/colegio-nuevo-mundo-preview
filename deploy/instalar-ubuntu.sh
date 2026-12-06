#!/usr/bin/env bash
# Sitio portable junto a Pterodactyl. Solo administra sus propios archivos y servicio.
set -Eeuo pipefail
umask 027
APP=/opt/colegio-nuevo-mundo
DATA=/var/lib/colegio-nuevo-mundo
CONF=/etc/colegio-nuevo-mundo
SERVICE=colegio-nuevo-mundo
USER_NAME=colegio-nm
NGINX_FILE=/etc/nginx/sites-available/colegio-nuevo-mundo.conf
NGINX_LINK=/etc/nginx/sites-enabled/colegio-nuevo-mundo.conf
SOURCE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
die(){ printf '\nERROR: %s\n' "$*" >&2; exit 1; }
trap 'printf "\nLa instalación se detuvo en la línea %s. No se han borrado los datos de la web ni de Pterodactyl.\n" "$LINENO" >&2' ERR
[[ ${EUID} -eq 0 ]] || die 'Ejecute: sudo bash deploy/instalar-ubuntu.sh'
source /etc/os-release
[[ ${ID:-} == ubuntu && ${VERSION_ID:-} =~ ^(20\.04|22\.04|24\.04|26\.04)$ ]] || die 'Se requiere Ubuntu 20.04, 22.04, 24.04 o 26.04.'
[[ -d /run/systemd/system ]] || die 'Se requiere Ubuntu con systemd.'
case "$(uname -m)" in x86_64) ARCH=x64;; aarch64) ARCH=arm64;; *) die 'Se requiere x86_64 o arm64.';; esac
for target in "$APP" "$DATA" "$CONF"; do [[ ! -L "$target" ]] || die "$target no puede ser un enlace."; done
[[ -f "$SOURCE/deploy/manifest.sha256" ]] || die 'Use el paquete portable generado, que incluye deploy/manifest.sha256.'
(cd "$SOURCE" && sha256sum --check --status deploy/manifest.sha256) || die 'El paquete está incompleto o fue modificado.'
AVAILABLE_KB="$(awk '/MemAvailable:/ {print $2}' /proc/meminfo)"
[[ ${AVAILABLE_KB:-0} -ge 786432 ]] || die 'Se requieren al menos 768 MB disponibles sin quitar memoria a Minecraft. Revise free -h.'
for volume in /opt /var /tmp; do FREE_KB="$(df -Pk "$volume" | awk 'NR==2 {print $4}')"; [[ ${FREE_KB:-0} -ge 1048576 ]] || die "Se requiere al menos 1 GB libre en $volume sin usar el espacio reservado a Minecraft."; done
if command -v nginx >/dev/null; then
  nginx -t || die 'Nginx ya tenía un error. No se modificará la configuración hasta corregirlo.'
elif ss -H -ltn '( sport = :80 or sport = :443 )' | grep -q .; then
  die 'Los puertos web pertenecen a otro servicio y no hay Nginx disponible. Requiere integrar el sitio manualmente.'
fi
if [[ -e "$NGINX_FILE" ]]; then grep -q '^# managed-by-colegio-nuevo-mundo$' "$NGINX_FILE" || die 'Ya existe una configuración de otra web con ese nombre. No se reemplazará.'; fi
if [[ -L "$NGINX_LINK" ]]; then [[ "$(readlink -f "$NGINX_LINK")" == "$NGINX_FILE" ]] || die 'El enlace de Nginx pertenece a otra web.'; elif [[ -e "$NGINX_LINK" ]]; then die 'Ya existe un archivo ajeno en sites-enabled.'; fi
if [[ -e "$CONF/configured" ]]; then
  [[ -f "$CONF/settings" && -f "$CONF/service.env" && -f "$CONF/password.file" ]] || die 'La configuración previa está incompleta.'
  printf 'Actualización: se conservarán dominio, cuenta y contenido.\n'
else
  for target in "$APP" "$DATA" "$CONF"; do [[ ! -e "$target" ]] || die "Ya existe $target y no está identificado como propio."; done
  for target in /etc/letsencrypt/renewal/colegio-nuevo-mundo.conf /etc/nginx/colegio-nuevo-mundo.htpasswd /etc/systemd/system/colegio-nuevo-mundo.service /usr/local/sbin/colegio-respaldar; do [[ ! -e "$target" ]] || die "Ya existe $target y no se reemplazará sin revisión."; done
  ! id "$USER_NAME" &>/dev/null || die "Ya existe el usuario $USER_NAME. No se reutilizará."
  [[ -t 0 ]] || die 'La primera instalación requiere una terminal interactiva.'
  read -r -p 'Dominio NUEVO de la web (sin https://; distinto al panel Pterodactyl): ' DOMAIN
  DOMAIN="${DOMAIN,,}"
  [[ ${#DOMAIN} -le 253 && "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$ ]] || die 'Use un dominio o subdominio válido, no una IP.'
  DOMAIN_PATTERN="${DOMAIN//./\\.}"
  if grep -R -E -q "^[[:space:]]*server_name[[:space:]]+([^;]*[[:space:]])?$DOMAIN_PATTERN([[:space:];])" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null; then die 'Ese dominio ya aparece en Nginx. Use otro subdominio para no afectar la web existente.'; fi
  read -r -p 'Correo para avisos del certificado HTTPS: ' EMAIL
  [[ "$EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$ ]] || die 'Correo inválido.'
  read -r -p 'Usuario del panel [administrador]: ' ADMIN_USER
  ADMIN_USER="${ADMIN_USER:-administrador}"
  [[ "$ADMIN_USER" =~ ^[a-zA-Z][a-zA-Z0-9_-]{2,31}$ ]] || die 'Usuario inválido: use entre 3 y 32 letras, números o guiones.'
  getent ahosts "$DOMAIN" >/dev/null || die 'Configure el DNS del dominio hacia este dedicado y vuelva a ejecutar.'
  PORT=14874
  while ss -H -ltn "sport = :$PORT" | grep -q .; do PORT=$((PORT+1)); [[ $PORT -le 14900 ]] || die 'No hay puerto interno disponible.'; done
fi
if [[ ${VERSION_ID} == 20.04 ]]; then printf '\nAVISO: Ubuntu 20.04 terminó su soporte estándar; mantenga Ubuntu Pro/ESM activo. No se actualizará el sistema operativo.\n'; fi
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
apt-get update
apt-get install -y ca-certificates curl xz-utils rsync apache2-utils
if ! command -v nginx >/dev/null; then apt-get install -y nginx; fi
if ! command -v certbot >/dev/null; then apt-get install -y certbot; fi
NGINX_USER="$(awk '$1=="user" {gsub(/;/,"",$2);print $2;exit}' /etc/nginx/nginx.conf)"
[[ -n "$NGINX_USER" ]] && id "$NGINX_USER" >/dev/null || die 'No se pudo identificar el usuario de Nginx.'
NGINX_GROUP="$(id -gn "$NGINX_USER")"
WORK="$(mktemp -d /tmp/colegio-install.XXXXXXXX)"
cleanup(){ if [[ "${WORK:-}" == /tmp/colegio-install.* && -d "$WORK" && ! -L "$WORK" ]]; then rm -rf -- "$WORK"; fi; }
trap cleanup EXIT
mkdir -p "$APP/releases" "$APP/node" "$CONF"
chmod 755 "$APP" "$APP/releases" "$APP/node"
if [[ ! -e "$CONF/configured" ]]; then
  useradd --system --user-group --home-dir "$DATA" --shell /usr/sbin/nologin "$USER_NAME"
  install -d -o "$USER_NAME" -g "$USER_NAME" -m 750 "$DATA"
  printf '\nElija la contraseña del panel; se pedirá dos veces y no se mostrará.\n'
  htpasswd -cB "$CONF/password.file" "$ADMIN_USER"
  EDITOR_KEY="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
  printf 'DOMAIN=%s\nEMAIL=%s\nADMIN_USER=%s\nPORT=%s\n' "$DOMAIN" "$EMAIL" "$ADMIN_USER" "$PORT" > "$CONF/settings"
  printf 'SITE_ORIGIN=https://%s\nDATA_ROOT=%s\nEDITOR_KEY=%s\nPORT=%s\n' "$DOMAIN" "$DATA" "$EDITOR_KEY" "$PORT" > "$CONF/service.env"
  unset EDITOR_KEY
  touch "$CONF/configured"
fi
source "$CONF/settings"
chown root:"$USER_NAME" "$CONF" "$CONF/service.env"
chmod 750 "$CONF"
chmod 640 "$CONF/service.env"
chmod 600 "$CONF/settings" "$CONF/password.file" "$CONF/configured"
install -o root -g "$NGINX_GROUP" -m 640 "$CONF/password.file" /etc/nginx/colegio-nuevo-mundo.htpasswd
NODE_BASE=https://nodejs.org/dist/latest-v24.x
curl --fail --silent --show-error --location --proto '=https' "$NODE_BASE/SHASUMS256.txt" -o "$WORK/SHASUMS256.txt"
NODE_ARCHIVE="$(awk -v arch="$ARCH" '$2 ~ ("^node-v24\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") {print $2}' "$WORK/SHASUMS256.txt")"
[[ "$NODE_ARCHIVE" =~ ^node-v24\.[0-9]+\.[0-9]+-linux-(x64|arm64)\.tar\.xz$ ]] || die 'No se pudo seleccionar Node.js 24 LTS.'
NODE_VERSION="${NODE_ARCHIVE%.tar.xz}"
if [[ ! -x "$APP/node/$NODE_VERSION/bin/node" ]]; then
  curl --fail --silent --show-error --location --proto '=https' "$NODE_BASE/$NODE_ARCHIVE" -o "$WORK/$NODE_ARCHIVE"
  (cd "$WORK" && grep -F "  $NODE_ARCHIVE" SHASUMS256.txt | sha256sum --check --status) || die 'No coincide la suma de Node.js.'
  tar -xJf "$WORK/$NODE_ARCHIVE" -C "$APP/node"
fi
[[ ! -e "$APP/node/current" || -L "$APP/node/current" ]] || die 'El acceso a Node no es un enlace administrado.'
ln -sfn "$APP/node/$NODE_VERSION" "$APP/node/current"
RELEASE="$(date -u +%Y%m%dT%H%M%SZ)-$$"
NEW_APP="$APP/releases/$RELEASE"
mkdir "$NEW_APP"
rsync -a --exclude=.git --exclude=node_modules --exclude=output --exclude=tmp "$SOURCE/" "$NEW_APP/"
find "$NEW_APP" -type d -exec chmod 755 {} +
find "$NEW_APP" -type f -exec chmod 644 {} +
chown -R root:root "$NEW_APP"
set -a; source "$CONF/service.env"; set +a
runuser -u "$USER_NAME" -- "$APP/node/current/bin/node" "$NEW_APP/server/portable-server.mjs" --init
mkdir -p /var/www/colegio-acme/.well-known/acme-challenge
chmod 755 /var/www/colegio-acme /var/www/colegio-acme/.well-known /var/www/colegio-acme/.well-known/acme-challenge
if [[ ! -e "$NGINX_FILE" ]]; then
  cat > "$NGINX_FILE" <<EOF
# managed-by-colegio-nuevo-mundo
server {
    listen 80;
    server_name $DOMAIN;
    location ^~ /.well-known/acme-challenge/ { root /var/www/colegio-acme; }
    location / { return 503; }
}
EOF
  ln -s "$NGINX_FILE" "$NGINX_LINK"
  if ! nginx -t; then rm -f -- "$NGINX_LINK" "$NGINX_FILE"; die 'Nginx rechazó el nuevo sitio; se retiraron únicamente los dos archivos recién creados por este instalador.'; fi
  systemctl reload nginx
fi
certbot certonly --webroot -w /var/www/colegio-acme --non-interactive --agree-tos --keep-until-expiring --cert-name colegio-nuevo-mundo -m "$EMAIL" -d "$DOMAIN"
cp -a "$NGINX_FILE" "$CONF/nginx.previous"
"$APP/node/current/bin/node" "$NEW_APP/deploy/nginx-config.mjs" > "$WORK/nginx.conf"
unset EDITOR_KEY
install -m 600 "$WORK/nginx.conf" "$NGINX_FILE"
if ! nginx -t; then cp -a "$CONF/nginx.previous" "$NGINX_FILE"; die 'La configuración nueva no pasó la validación; se restauró solo el vhost del colegio.'; fi
[[ ! -e "$APP/current" || -L "$APP/current" ]] || die 'El acceso al código no es un enlace administrado.'
PREVIOUS="$(readlink "$APP/current" 2>/dev/null || true)"
ln -sfn "$NEW_APP" "$APP/current"
cat > /etc/systemd/system/colegio-nuevo-mundo.service <<EOF
[Unit]
Description=Colegio Nuevo Mundo - sitio y editor portable
After=network.target
[Service]
Type=simple
User=$USER_NAME
Group=$USER_NAME
WorkingDirectory=$APP/current
EnvironmentFile=$CONF/service.env
ExecStart=$APP/node/current/bin/node $APP/current/server/portable-server.mjs
Restart=on-failure
RestartSec=3
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA
MemoryMax=512M
CPUQuota=50%
TasksMax=64
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$SERVICE.service"
systemctl restart "$SERVICE.service"
HEALTHY=0
for attempt in {1..15}; do if systemctl is-active --quiet "$SERVICE.service" && curl --fail --silent "http://127.0.0.1:$PORT/healthz" | grep -Fq '"ready":true'; then HEALTHY=1; break; fi; sleep 1; done
if [[ "$HEALTHY" != 1 ]]; then
  if [[ -n "$PREVIOUS" ]]; then ln -sfn "$PREVIOUS" "$APP/current"; systemctl restart "$SERVICE.service"; fi
  cp -a "$CONF/nginx.previous" "$NGINX_FILE"
  die 'El servicio no arrancó; se restauró la versión anterior si existía. Revise journalctl -u colegio-nuevo-mundo.'
fi
systemctl reload nginx
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nnginx -t && systemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/colegio-nuevo-mundo.sh
chmod 750 /etc/letsencrypt/renewal-hooks/deploy/colegio-nuevo-mundo.sh
if systemctl list-unit-files certbot.timer --no-legend | grep -q certbot.timer; then systemctl enable --now certbot.timer; fi
install -m 750 "$NEW_APP/deploy/respaldar.sh" /usr/local/sbin/colegio-respaldar
install -m 644 "$NEW_APP/deploy/colegio-backup.service" /etc/systemd/system/colegio-backup.service
install -m 644 "$NEW_APP/deploy/colegio-backup.timer" /etc/systemd/system/colegio-backup.timer
systemctl daemon-reload
systemctl enable --now colegio-backup.timer
nice -n 10 /usr/local/sbin/colegio-respaldar
touch "$CONF/installed"
printf '\nINSTALACIÓN COMPLETADA\nPágina: https://%s/\nPanel: https://%s/admin/\nUsuario: %s\n' "$DOMAIN" "$DOMAIN" "$ADMIN_USER"
printf 'Pterodactyl, MariaDB, Docker, el firewall y los puertos 25565/19132 no se han reconfigurado.\n'
printf 'Respaldos privados: /var/backups/colegio-nuevo-mundo (14 días). Copie uno fuera del dedicado.\n'
