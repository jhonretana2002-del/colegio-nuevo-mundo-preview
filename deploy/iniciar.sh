#!/usr/bin/env bash
# Descarga una entrega preparada; nunca compila ni instala paquetes en el host.
set -euo pipefail
umask 077
release=colegio-installer-v1.0.0-rc5
[[ $# == 2 && ( $1 == --plan-only || $1 == --install ) && $2 =~ ^[a-f0-9]{64}$ ]] || {
  echo 'Indique --plan-only o --install y la huella SHA-256 publicada para esta entrega.' >&2; exit 1;
}
mode=$1
digest=$2
[[ "$EUID" == 0 && "$(uname -s)" == Linux ]] || { echo 'Conecta con una cuenta administradora root del dedicado Linux.' >&2; exit 1; }
for program in curl python3; do command -v "$program" >/dev/null || { echo "Falta $program. No se instalará automáticamente." >&2; exit 1; }; done
if [[ $mode == --install && ! -t 0 ]]; then echo 'La instalación requiere una terminal interactiva como Termius.' >&2; exit 1; fi
work="$(mktemp -d /var/tmp/cnm-paquete.XXXXXXXX)"
trap 'rm -rf -- "$work"' EXIT
base="https://github.com/jhonretana2002-del/colegio-nuevo-mundo-preview/releases/download/$release"
curl -q -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 300 "$base/colegio-portable-ubuntu.tar.gz" -o "$work/paquete.tar.gz"
python3 -IB - "$work" "$digest" <<'PY'
import hashlib,sys,tarfile
from pathlib import Path
p=Path(sys.argv[1])
if hashlib.sha256((p/'paquete.tar.gz').read_bytes()).hexdigest()!=sys.argv[2]:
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
if [[ $mode == --plan-only ]]; then
  python3 -IB "$work/colegio-portable/deploy/instalar-seguro.py" --plan-only
else
  python3 -IB "$work/colegio-portable/deploy/instalar-seguro.py"
fi
