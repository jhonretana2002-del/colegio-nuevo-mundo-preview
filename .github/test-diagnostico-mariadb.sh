#!/usr/bin/env bash
# Solo CI: base ficticia en contenedor desechable, nunca el dedicado del usuario.
set -Eeuo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux ]] || { echo 'Solo se permite en GitHub Actions Linux.' >&2; exit 1; }
CID=''
cleanup(){ if [[ "$CID" =~ ^[a-f0-9]{64}$ ]]; then docker rm -f "$CID" >/dev/null; fi; }
trap cleanup EXIT
CID="$(docker run -d --label colegio.diagnostico.test=true -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 mariadb:10.6)"
for attempt in {1..60}; do
  if docker exec "$CID" mariadb --no-defaults --user=root --skip-password -e 'SELECT 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec -i "$CID" mariadb --no-defaults --user=root --skip-password <<'SQL'
CREATE DATABASE cnm_diagnostic_fixture;
USE cnm_diagnostic_fixture;
CREATE TABLE allocations (id INT PRIMARY KEY,node_id INT,ip VARCHAR(45),port INT,server_id INT NULL);
CREATE TABLE nodes (id INT,uuid VARCHAR(36),fqdn VARCHAR(255));
CREATE TABLE servers (id INT,uuid VARCHAR(36),node_id INT,allocation_id INT);
INSERT INTO allocations VALUES (1,1,'192.0.2.1',25565,1),(2,1,'192.0.2.1',14874,NULL),(3,2,'2001:db8::1',25566,NULL);
SQL
# Instalar Python únicamente dentro del contenedor ficticio.
docker exec "$CID" sh -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3'
docker exec "$CID" mkdir /tmp/cnm-diagnostic-code
for file in diagnostico.py profundo.py red.py; do docker cp "infra/diagnostico/$file" "$CID:/tmp/cnm-diagnostic-code/$file"; done
docker exec -i "$CID" python3 -B - <<'PY'
import sys
sys.path.insert(0, '/tmp/cnm-diagnostic-code')
from diagnostico import command
from red import local_allocations, database_inventory, collect_network
r=local_allocations(command, True)
assert r['status']=='ok', r
assert r['total']==3 and r['asignadas']==1 and r['sin_asignar']==2, r
db=database_inventory(command, {}, True)
assert db['status']=='ok', db
assert db['variables_permitidas']['version'].startswith('10.6.'), db
assert 'socket' in db['variables_permitidas'] and 'port' in db['variables_permitidas'], db
assert 'threads_connected' in db['estado_instantaneo'], db
network=collect_network(command, {'status':'ok','items':[{'puerto':14875}]}, True)
assert network['candidatos_loopback_14874_14900'][0]==14876, network
# Mismos datos al terminar las consultas; no se añadieron ni modificaron filas.
again=local_allocations(command, True)
assert again['items']==r['items']
print('Asignaciones, metadatos, estados y exclusión de puertos comprobados sobre MariaDB real de prueba.')
PY
