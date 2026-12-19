#!/usr/bin/env bash
# Descarga una entrega preparada; nunca compila ni instala paquetes en el host.
set -euo pipefail
umask 077
release="${1:-colegio-installer-v1.0.0-rc1}"
[[ "$release" =~ ^colegio-installer-v[0-9]+\.[0-9]+\.[0-9]+(-rc[0-9]+)?$ ]] || { echo 'Versión inválida.' >&2; exit 1; }
[[ "$EUID" == 0 && "$(uname -s)" == Linux ]] || { echo 'Conecta con una cuenta administradora root del dedicado Linux.' >&2; exit 1; }
for program in curl python3; do command -v "$program" >/dev/null || { echo "Falta $program. No se instalará automáticamente." >&2; exit 1; }; done
[[ -r /dev/tty && -w /dev/tty ]] || { echo 'Se necesita una sesión interactiva como Termius.' >&2; exit 1; }
work="$(mktemp -d /var/tmp/cnm-paquete.XXXXXXXX)"
# Se conserva el paquete para poder consultar/reanudar el diagnóstico de errores.
base="https://github.com/jhonretana2002-del/colegio-nuevo-mundo-preview/releases/download/$release"
curl -fsSL --proto '=https' --connect-timeout 15 --max-time 300 "$base/colegio-portable-ubuntu.tar.gz" -o "$work/paquete.tar.gz"
curl -fsSL --proto '=https' --connect-timeout 15 --max-time 60 "$base/colegio-portable-ubuntu.tar.gz.sha256" -o "$work/paquete.sha256"
python3 -B - "$work" <<'PY'
import hashlib,re,sys,tarfile
from pathlib import Path
p=Path(sys.argv[1]);expected=(p/'paquete.sha256').read_text().split()[0]
if not re.fullmatch('[0-9a-f]{64}',expected) or hashlib.sha256((p/'paquete.tar.gz').read_bytes()).hexdigest()!=expected:
    raise SystemExit('El paquete no coincide con su comprobante de integridad.')
with tarfile.open(p/'paquete.tar.gz') as archive:
    members=archive.getmembers()
    if len(members)>20000 or sum(x.size for x in members)>1024**3: raise SystemExit('Paquete demasiado grande.')
    for item in members:
        path=Path(item.name)
        if path.is_absolute() or '..' in path.parts or not path.parts or path.parts[0]!='colegio-portable' or not (item.isfile() or item.isdir()):
            raise SystemExit('El paquete contiene una ruta o tipo de archivo no permitido.')
    archive.extractall(p)
PY
printf '\nPaquete descargado en %s\nSe preparará primero un plan; no se ejecutan cambios sin revisarlo.\n' "$work"
python3 -B "$work/colegio-portable/deploy/instalar-seguro.py" </dev/tty
