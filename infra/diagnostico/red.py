"""Inventario de red y asignaciones. Sin cambios de firewall ni configuración.

La consulta MariaDB es opcional y local: sin archivos de credenciales, sin
contraseña y dentro de transacciones de solo lectura. No consulta otras filas
de la aplicación ni intenta reparar el acceso si falla.
"""
import ipaddress
import re

DB_VARIABLES = {'version', 'version_comment', 'port', 'socket', 'bind_address', 'skip_networking',
                'require_secure_transport', 'character_set_server', 'collation_server', 'max_connections',
                'max_allowed_packet', 'default_storage_engine', 'innodb_buffer_pool_size'}
DB_STATUS = {'threads_connected', 'threads_running', 'max_used_connections', 'uptime'}


def mariadb_read(command, sql):
    args = ['mariadb', '--no-defaults', '--protocol=socket', '--user=root', '--skip-password',
            '--connect-timeout=5', '--batch', '--raw', '--skip-column-names', '--skip-auto-rehash']
    return command(args + ['--execute', sql], timeout=12, clean_env=True)


def database_inventory(command, report, enabled=False):
    result = {'consulta_local_solicitada': enabled, 'status': 'no_solicitado',
              'inventario_servicios_status': report.get('servicios', {}).get('status', 'no_disponible'),
              'inventario_paquetes_status': report.get('paquetes_instalados', {}).get('status', 'no_disponible'),
              'servicios': [item for item in report.get('servicios', {}).get('items', [])
                            if re.search(r'mariadb|mysql|postgres|redis|mongo', item.get('unidad', ''), re.I)],
              'paquetes': [item for item in report.get('paquetes_instalados', {}).get('items', [])
                           if re.match(r'^(?:mariadb-server|mysql-server|postgresql|redis-server|mongodb)', item.get('paquete', ''))],
              'sockets_observados': [item for item in report.get('puertos', {}).get('items', [])
                                     if any(re.search(r'mariadb|mysqld|postgres|redis|mongo', name, re.I) for name in item.get('procesos', []))],
              'variables_permitidas': {}, 'estado_instantaneo': {},
              'nota': 'Solo inventario y metadatos permitidos. No lee usuarios, contraseñas, tablas de contenido ni credenciales del panel. No crea bases/cuentas ni cambia ajustes. No prueba todavía el acceso de una cuenta de la web.',
              'criterio_para_la_web': 'El servidor portable actual guarda el contenido en archivos. Si se implementan funciones con SQL, preparar una base y una cuenta exclusivas con permisos mínimos; no reutilizar la base/cuenta de Pterodactyl ni root. Conexión local por socket o loopback, sujeta a prueba, sin abrir 3306 para la web.'}
    if not enabled:
        return result
    allowed = ','.join("'" + value + "'" for value in sorted(DB_VARIABLES))
    status = ','.join("'" + value + "'" for value in sorted(DB_STATUS))
    sql = ('START TRANSACTION READ ONLY; SHOW GLOBAL VARIABLES WHERE LOWER(Variable_name) IN (' + allowed + '); '
           'SHOW GLOBAL STATUS WHERE LOWER(Variable_name) IN (' + status + '); ROLLBACK;')
    response = mariadb_read(command, sql)
    result['status'] = response['status']
    if response['status'] != 'ok':
        result['motivo'] = 'La consulta local sin contraseña no está disponible. No se intentan otros accesos ni se buscan claves.'
        return result
    malformed = False
    for line in response['data'].splitlines():
        parts = line.split('\t')
        if len(parts) != 2:
            malformed = True
            continue
        name, value = parts[0].lower(), parts[1]
        if name in DB_VARIABLES:
            result['variables_permitidas'][name] = value
        elif name in DB_STATUS:
            result['estado_instantaneo'][name] = value
    if malformed or not result['variables_permitidas'].get('version'):
        result['status'] = 'metadatos_parciales'
    return result


def parse_ufw(text):
    status = re.search(r'^Status:\s*(active|inactive)\s*$', text, re.MULTILINE)
    defaults = re.search(r'^Default:\s*(.+)$', text, re.MULTILINE)
    rules = []
    unparsed = 0
    for raw in text.splitlines():
        # No copiar comentarios: no son necesarios para revisar los puertos.
        line = raw.split('#', 1)[0].strip()
        if not re.search(r'\b(ALLOW|DENY|REJECT|LIMIT)\b', line):
            continue
        match = re.fullmatch(r'(.*?)\s{2,}(ALLOW|DENY|REJECT|LIMIT)(?:\s+(IN|OUT|FWD))?\s{2,}(.+)', line)
        if not match:
            unparsed += 1
            continue
        destination, action, direction, source = match.groups()
        rules.append({'destino': destination.strip(), 'accion': action,
                      'direccion': direction or 'IN', 'origen': source.strip(),
                      'familia': 'IPv6' if '(v6)' in destination or '(v6)' in source else 'IPv4',
                      'orden': len(rules) + 1})
    return {'status': 'ok' if status and not unparsed else 'formato_parcial',
            'activo': status[1] == 'active' if status else None,
            'politicas_predeterminadas': defaults[1].strip() if defaults else None,
            'reglas': rules, 'reglas_no_interpretadas': unparsed,
            'nota': 'Reglas declaradas por UFW, no prueba de acceso externo. Pueden intervenir IPv6, Docker/NAT, perfiles y firewall del proveedor. No se modifican reglas ni se deduce que un puerto esté libre por no aparecer aquí.'}


def allocation_rows(text):
    rows = []
    for line in text.splitlines():
        parts = line.split('\t')
        if len(parts) != 5:
            raise ValueError('Fila incompleta')
        allocation_id, node_id, address, port, server_id = parts
        allocation_id, node_id, port, server_id = int(allocation_id), int(node_id), int(port), int(server_id)
        if allocation_id < 1 or node_id < 1 or not 1 <= port <= 65535 or server_id < 0:
            raise ValueError('Valores fuera de rango')
        ipaddress.ip_address(address)
        rows.append({'id': allocation_id, 'nodo_id': node_id, 'ip': address, 'puerto': port,
                     'asignado_a_servidor': server_id != 0})
    if len({row['id'] for row in rows}) != len(rows):
        raise ValueError('Asignaciones duplicadas')
    return rows


def local_allocations(command, enabled=False):
    result = {'status': 'no_solicitado', 'items': [],
              'fuente': 'MariaDB local mediante socket, sin contraseña ni archivos de credenciales',
              'alcance': 'Todas las asignaciones de todos los nodos de la única base con estructura compatible; incluso puertos sin servidor asignado. No permite identificar por sí solo qué nodo corre en este host.',
              'modifica_datos': False}
    if not enabled:
        return result
    # --no-defaults debe ser el primer argumento. El entorno del cliente se
    # limpia para que MYSQL_PWD u opciones de autenticación heredadas no se usen.
    discovery = ("START TRANSACTION READ ONLY; "
                 "SELECT TABLE_SCHEMA FROM information_schema.COLUMNS WHERE "
                 "(TABLE_NAME='allocations' AND COLUMN_NAME IN ('id','node_id','ip','port','server_id')) OR "
                 "(TABLE_NAME='nodes' AND COLUMN_NAME IN ('id','uuid','fqdn')) OR "
                 "(TABLE_NAME='servers' AND COLUMN_NAME IN ('id','uuid','node_id','allocation_id')) "
                 "GROUP BY TABLE_SCHEMA HAVING COUNT(DISTINCT CONCAT(TABLE_NAME,':',COLUMN_NAME))=12 LIMIT 3; ROLLBACK;")
    response = mariadb_read(command, discovery)
    if response['status'] != 'ok':
        result.update(status=response['status'], motivo='No hay acceso local sin contraseña, falta el cliente MariaDB o la consulta no terminó. No se leerán .env, tokens ni archivos de credenciales para resolverlo.')
        return result
    databases = response['data'].splitlines()
    if len(databases) != 1 or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', databases[0]):
        result.update(status='base_no_identificada', motivo='No existe una única base con la estructura esperada; no se elige una por suposición.')
        return result
    query = ('START TRANSACTION READ ONLY; SELECT id,node_id,ip,port,COALESCE(server_id,0) '
             'FROM `' + databases[0] + '`.`allocations` ORDER BY node_id,id LIMIT 20001; ROLLBACK;')
    response = mariadb_read(command, query)
    if response['status'] != 'ok':
        result.update(status=response['status'], motivo='No se pudieron leer todas las asignaciones. No se modifica el panel ni su acceso.')
        return result
    try:
        rows = allocation_rows(response['data'])
    except ValueError:
        result.update(status='formato_no_interpretable', motivo='La respuesta no tiene el formato esperado; no se trata como una lista vacía.')
        return result
    if len(rows) > 20000:
        result.update(status='limite_de_filas', motivo='Hay más de 20000 asignaciones; la lectura se considera incompleta.')
        return result
    result.update(status='ok', items=rows, nodos_incluidos=sorted({row['nodo_id'] for row in rows}),
                  total=len(rows), asignadas=sum(row['asignado_a_servidor'] for row in rows),
                  sin_asignar=sum(not row['asignado_a_servidor'] for row in rows))
    return result


def collect_network(command, sockets, read_allocations=False, domain=None):
    response = command(['ufw', 'status', 'verbose'], clean_env=True)
    ufw = parse_ufw(response['data']) if response['status'] == 'ok' else {
        'status': response['status'], 'activo': None, 'reglas': [],
        'nota': 'No se pudo consultar UFW; no significa que el puerto esté permitido ni bloqueado.'}
    reservations = local_allocations(command, read_allocations)
    in_use = sorted({row['puerto'] for row in sockets.get('items', [])})
    reserved = sorted({row['puerto'] for row in reservations['items']})
    candidates = None
    if sockets.get('status') == 'ok' and reservations['status'] == 'ok':
        candidates = [port for port in range(14874, 14901) if port not in in_use and port not in reserved]
    domain_result = {'nombre': domain, 'status': 'no_solicitado', 'direcciones_observadas': []}
    if domain:
        lookup = command(['getent', 'ahosts', domain], timeout=10, clean_env=True)
        addresses = set()
        if lookup['status'] == 'ok':
            for line in lookup['data'].splitlines():
                try:
                    addresses.add(str(ipaddress.ip_address(line.split()[0])))
                except (ValueError, IndexError):
                    pass
        domain_result.update(status='ok' if addresses else 'sin_resolucion_confirmada',
                             direcciones_observadas=sorted(addresses),
                             nota='Resolución observada desde el dedicado, no prueba de propiedad, destino correcto o acceso HTTPS. Puede no mostrar todos los registros AAAA; un proxy o NAT requiere revisión adicional.')
    return {'ufw': ufw, 'pterodactyl_asignaciones': reservations,
            'puertos_en_escucha_tcp_udp': in_use, 'puertos_reservados_en_panel': reserved,
            'candidatos_loopback_14874_14900': candidates,
            'criterio_candidatos': 'Solo candidatos provisionales, no autorización: se excluyen todos los puertos TCP/UDP en escucha y todas las reservas de todos los nodos. No se elige puerto si falta una consulta. Repetir antes de instalar; no se comprueban sockets vinculados sin escucha ni acceso externo.',
            'dominio': domain_result}
