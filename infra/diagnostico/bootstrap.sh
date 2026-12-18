#!/usr/bin/env bash
# Descarga una versión del diagnóstico y la ejecuta; no instala paquetes.
set -euo pipefail
umask 077
ref="${1:-main}"
if [[ $# -gt 0 ]]; then shift; fi
if [[ ! "$ref" =~ ^(main|[a-f0-9]{40})$ ]]; then
  echo 'Referencia de descarga inválida.' >&2; exit 1
fi
if [[ "$(uname -s)" != Linux ]]; then
  echo 'Ejecute el diagnóstico en el dedicado Linux mediante SSH.' >&2; exit 1
fi
for program in curl python3; do
  if ! command -v "$program" >/dev/null 2>&1; then
    echo "Falta $program. No se instalará automáticamente ni se modificará el servidor." >&2
    exit 1
  fi
done
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' || {
  echo 'Se necesita Python 3.8 o superior. No se instalará ni actualizará automáticamente.' >&2
  exit 1
}
work_dir="$(mktemp -d /tmp/cnm-audit-code.XXXXXXXX)"
trap 'rm -f -- "$work_dir/diagnostico.py" "$work_dir/profundo.py" "$work_dir/red.py"; rmdir -- "$work_dir"' EXIT
for script in diagnostico.py profundo.py red.py; do
  curl --fail --silent --show-error --location --connect-timeout 10 --max-time 60 \
    "https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/$ref/infra/diagnostico/$script" \
    --output "$work_dir/$script"
done
# Evitar __pycache__ en el directorio temporal para poder limpiarlo al salir.
python3 -B "$work_dir/diagnostico.py" --serve --port 18765 --ttl 3600 "$@"
