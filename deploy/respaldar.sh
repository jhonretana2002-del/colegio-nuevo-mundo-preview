#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ ${EUID} -eq 0 ]] || { printf 'Ejecute este respaldo con sudo.\n' >&2; exit 1; }
APP=/opt/colegio-nuevo-mundo
DATA=/var/lib/colegio-nuevo-mundo
CONF=/etc/colegio-nuevo-mundo
BACKUPS=/var/backups/colegio-nuevo-mundo
[[ ! -L "$BACKUPS" ]] || exit 1
install -d -m 700 "$BACKUPS"
exec 9>"$BACKUPS/.lock"
flock -n 9 || exit 0
# Dejar margen al panel y a los juegos durante la copia y la compresión.
SOURCE_BYTES=$(du -sB1 --apparent-size "$APP/current/." "$DATA" "$CONF" | awk '{sum += $1} END {printf "%.0f", sum}')
FREE_BYTES=$(df -B1 --output=avail "$BACKUPS" | tail -n 1)
if (( FREE_BYTES < 2 * SOURCE_BYTES + 5 * 1024**3 )); then
  echo 'Respaldo aplazado por espacio insuficiente para conservar el margen del dedicado.' >&2
  exit 1
fi
SNAPSHOT="$(mktemp -d "$BACKUPS/.staging.XXXXXXXX")"
cleanup(){ if [[ "$SNAPSHOT" == /var/backups/colegio-nuevo-mundo/.staging.* && -d "$SNAPSHOT" && ! -L "$SNAPSHOT" ]]; then rm -rf -- "$SNAPSHOT"; fi; }
trap cleanup EXIT
mkdir "$SNAPSHOT/data" "$SNAPSHOT/config"
# Capturar primero el puntero; las versiones y los medios son inmutables.
cp "$DATA/active.json" "$SNAPSHOT/data/active.json"
VERSION="$("$APP/node/current/bin/node" -e 'const fs=require("node:fs");const a=JSON.parse(fs.readFileSync(process.argv[1]));if(!/^[0-9a-f-]{36}$/.test(a.id))process.exit(1);console.log(a.id)' "$SNAPSHOT/data/active.json")"
mkdir "$SNAPSHOT/data/versions"
cp -a "$DATA/versions/$VERSION" "$SNAPSHOT/data/versions/$VERSION"
cp -a "$DATA/uploads" "$SNAPSHOT/data/uploads"
# SQLite ofrece una copia coherente mientras el formulario sigue recibiendo consultas.
python3 -IB - "$DATA/admissions.sqlite" "$SNAPSHOT/data/admissions.sqlite" <<'PY'
import sqlite3, sys
from contextlib import closing
from pathlib import Path
source = Path(sys.argv[1]).as_uri() + '?mode=ro'
with closing(sqlite3.connect(source, uri=True)) as db, closing(sqlite3.connect(sys.argv[2])) as copy:
    db.backup(copy, pages=128)
    if copy.execute('PRAGMA quick_check').fetchone() != ('ok',):
        raise SystemExit('No se pudo verificar la copia de admisiones.')
PY
cp -a "$APP/current/." "$SNAPSHOT/app"
cp -a "$CONF/." "$SNAPSHOT/config/"
cp /etc/nginx/sites-available/colegio-nuevo-mundo.conf "$SNAPSHOT/config/nginx.conf"
ARCHIVE="$BACKUPS/colegio-$(date -u +%Y%m%dT%H%M%SZ)-$$.tar.gz"
tar -czf "$SNAPSHOT/archive.tmp" -C "$SNAPSHOT" app data config
DIGEST=$(sha256sum "$SNAPSHOT/archive.tmp")
printf '%s  %s\n' "${DIGEST%% *}" "$ARCHIVE" > "$SNAPSHOT/checksum.tmp"
mv -- "$SNAPSHOT/checksum.tmp" "$ARCHIVE.sha256"
if ! mv -- "$SNAPSHOT/archive.tmp" "$ARCHIVE"; then
  rm -f -- "$ARCHIVE.sha256"
  exit 1
fi
# Solo elimina respaldos de este instalador, dentro de su carpeta fija.
find "$BACKUPS" -maxdepth 1 -type f -name 'colegio-*.tar.gz*' -mtime +13 -delete
printf 'Respaldo completado: %s\n' "$ARCHIVE"
