#!/usr/bin/env bash
# Descarga una versión del diagnóstico y la ejecuta; no instala paquetes.
set -euo pipefail
umask 077
ref="${1:-main}"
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
work_dir="$(mktemp -d /tmp/cnm-audit-code.XXXXXXXX)"
trap 'rm -f -- "$work_dir/diagnostico.py"; rmdir -- "$work_dir"' EXIT
curl --fail --silent --show-error --location --connect-timeout 10 --max-time 60 \
  "https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/$ref/infra/diagnostico/diagnostico.py" \
  --output "$work_dir/diagnostico.py"
python3 "$work_dir/diagnostico.py" --serve --port 18765 --ttl 3600
