"""Lecturas pasivas para el diagnóstico. Python 3.8+, sin dependencias externas.

No ejecuta benchmarks, consultas a bases de datos ni comandos de configuración.
Los umbrales son señales para revisión, nunca una autorización de instalación.
"""
import datetime
import json
import os
from pathlib import Path
import re
import time

GIB = 1024 ** 3


def parse_cpu(text):
    result = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 5 and re.fullmatch(r'cpu\d*', parts[0]):
            try:
                # guest/guest_nice ya están incluidos en user/nice.
                values = [int(value) for value in parts[1:9]]
                values += [0] * (8 - len(values))
                result[parts[0]] = values
            except ValueError:
                continue
    return result


def cpu_delta(before, after):
    result = {}
    for name in before.keys() & after.keys():
        delta = [b - a for a, b in zip(before[name], after[name])]
        total = sum(delta)
        if total <= 0 or any(value < 0 for value in delta):
            continue
        result[name] = {
            'ocupacion_porcentaje': round(100 * (total - delta[3] - delta[4]) / total, 2),
            'espera_io_porcentaje': round(100 * delta[4] / total, 2),
            'steal_porcentaje': round(100 * delta[7] / total, 2)}
    return result


def parse_pressure(text):
    result = {}
    for line in text.splitlines():
        parts = line.split()
        if not parts or parts[0] not in ('some', 'full'):
            continue
        values = {}
        for item in parts[1:]:
            key, sep, value = item.partition('=')
            if sep and key in ('avg10', 'avg60', 'avg300', 'total'):
                try:
                    number = int(value) if key == 'total' else float(value)
                    if number >= 0:
                        values[key] = number
                except ValueError:
                    pass
        result[parts[0]] = values
    return {'status': 'ok' if result else 'no_disponible', 'valores': result}


def parse_vmstat(text):
    result = {}
    for line in text.splitlines():
        fields = line.split()
        if len(fields) == 2 and fields[0] in ('pswpin', 'pswpout', 'oom_kill'):
            try:
                result[fields[0]] = int(fields[1])
            except ValueError:
                pass
    return result


def parse_diskstats(text):
    result = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 14 or parts[2].startswith(('loop', 'ram')):
            continue
        try:
            values = [int(value) for value in parts[3:14]]
            result[parts[2]] = {'lecturas': values[0], 'sectores_leidos': values[2],
                               'escrituras': values[4], 'sectores_escritos': values[6],
                               'tiempo_io_ms': values[9]}
        except ValueError:
            continue
    return result


def disk_delta(before, after, elapsed):
    result = []
    if elapsed <= 0:
        return result
    for name in sorted(before.keys() & after.keys()):
        delta = {key: after[name][key] - value for key, value in before[name].items()}
        if any(value < 0 for value in delta.values()):
            result.append({'dispositivo': name, 'status': 'contador_reiniciado'})
            continue
        result.append({'dispositivo': name, 'status': 'ok',
                       'lectura_bytes_por_segundo': round(delta['sectores_leidos'] * 512 / elapsed, 2),
                       'escritura_bytes_por_segundo': round(delta['sectores_escritos'] * 512 / elapsed, 2),
                       'operaciones_por_segundo': round((delta['lecturas'] + delta['escrituras']) / elapsed, 2),
                       'tiempo_io_porcentaje_aproximado': round(100 * delta['tiempo_io_ms'] / (elapsed * 1000), 2)})
    return result


def parse_network(text):
    result = {}
    for line in text.splitlines():
        name, sep, counters = line.partition(':')
        values = counters.split()
        if not sep or len(values) < 16:
            continue
        try:
            numbers = [int(value) for value in values[:16]]
            result[name.strip()] = {'recibidos_bytes': numbers[0], 'errores_rx': numbers[2],
                                    'descartados_rx': numbers[3], 'enviados_bytes': numbers[8],
                                    'errores_tx': numbers[10], 'descartados_tx': numbers[11]}
        except ValueError:
            continue
    return result


def network_delta(before, after, elapsed):
    if elapsed <= 0:
        return []
    rows = []
    for name in sorted(before.keys() & after.keys()):
        delta = {key: after[name][key] - value for key, value in before[name].items()}
        if any(value < 0 for value in delta.values()):
            rows.append({'interfaz': name, 'status': 'contador_reiniciado'})
            continue
        rows.append({'interfaz': name, 'status': 'ok',
                     'recepcion_bytes_por_segundo': round(delta['recibidos_bytes'] / elapsed, 2),
                     'envio_bytes_por_segundo': round(delta['enviados_bytes'] / elapsed, 2),
                     'errores': delta['errores_rx'] + delta['errores_tx'],
                     'descartados': delta['descartados_rx'] + delta['descartados_tx']})
    return rows


def parse_mounts(text):
    rows = []
    for line in text.splitlines():
        fields = line.split()
        if len(fields) < 7 or '-' not in fields:
            continue
        separator = fields.index('-')
        if len(fields) <= separator + 1:
            continue
        # Omitir origen y opciones de montaje: podrían contener credenciales.
        mount = re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1], 8)), fields[4])
        rows.append({'punto_montaje': mount, 'tipo': fields[separator + 1],
                     'dispositivo_id': fields[2], 'solo_lectura': 'ro' in fields[5].split(',')})
    return rows


def storage_inventory(mounts):
    rows = []
    for target in ('/', '/opt', '/var', '/tmp', '/var/lib/docker', '/var/lib/pterodactyl',
                   '/var/www/pterodactyl', '/opt/colegio-nuevo-mundo',
                   '/var/lib/colegio-nuevo-mundo', '/var/backups/colegio-nuevo-mundo'):
        path = Path(target)
        try:
            # Buscar el ancestro existente sin confundir permiso denegado con ausencia.
            exists = True
            while True:
                try:
                    stat = path.stat()
                    break
                except FileNotFoundError:
                    exists = False
                    if path == path.parent:
                        raise
                    path = path.parent
            fs = os.statvfs(str(path))
            matching = [m for m in mounts if str(path) == m['punto_montaje'] or
                        str(path).startswith(m['punto_montaje'].rstrip('/') + '/')]
            mount = max(matching, key=lambda m: len(m['punto_montaje'])) if matching else {}
            rows.append({'ruta': target, 'status': 'ok', 'ruta_existente': exists,
                         'medido_en': str(path), 'sistema_archivos_id': str(stat.st_dev),
                         'montaje': mount, 'total_bytes': fs.f_blocks * fs.f_frsize,
                         'disponible_para_usuario_bytes': fs.f_bavail * fs.f_frsize,
                         'inodos_total': fs.f_files, 'inodos_disponibles': fs.f_favail})
        except (OSError, AttributeError):
            rows.append({'ruta': target, 'status': 'sin_acceso_o_no_disponible'})
    return rows


def snapshot(read):
    mem = {}
    for line in read('/proc/meminfo').splitlines():
        match = re.match(r'^(MemAvailable|MemTotal|SwapTotal|SwapFree):\s+(\d+)', line)
        if match:
            mem[match[1]] = int(match[2]) * 1024
    return {'cpu': parse_cpu(read('/proc/stat')), 'memoria': mem,
            'vm': parse_vmstat(read('/proc/vmstat')),
            'discos': parse_diskstats(read('/proc/diskstats')),
            'red': parse_network(read('/proc/net/dev')),
            'presion': {name: parse_pressure(read('/proc/pressure/' + name)) for name in ('cpu', 'memory', 'io')}}


def sample_resources(read, seconds=30, interval=5):
    started = time.monotonic()
    previous_time = started
    previous = snapshot(read)
    first = previous
    intervals = []
    memories = [previous['memoria'].get('MemAvailable')]
    pressure = previous['presion']
    while previous_time - started < seconds:
        time.sleep(min(interval, seconds - (previous_time - started)))
        current_time = time.monotonic()
        current = snapshot(read)
        elapsed = current_time - previous_time
        cpus = cpu_delta(previous['cpu'], current['cpu'])
        cores = [value['ocupacion_porcentaje'] for key, value in cpus.items() if key != 'cpu']
        intervals.append({'segundo': round(current_time - started, 2), 'duracion_segundos': round(elapsed, 3),
                          'cpu_total': cpus.get('cpu'),
                          'cpu_por_nucleo': {key: value for key, value in cpus.items() if key != 'cpu'},
                          'nucleo_mas_ocupado_porcentaje': max(cores) if cores else None,
                          'memoria_disponible_bytes': current['memoria'].get('MemAvailable'),
                          'presion': current['presion']})
        memories.append(current['memoria'].get('MemAvailable'))
        pressure = current['presion']
        previous, previous_time = current, current_time
    duration = previous_time - started
    weighted = [(row['cpu_total'], row['duracion_segundos']) for row in intervals if row['cpu_total']]
    def average(key):
        return round(sum(cpu[key] * dt for cpu, dt in weighted) / sum(dt for _, dt in weighted), 2) if weighted else None
    swap = {key: previous['vm'][key] - value for key, value in first['vm'].items()
            if key in previous['vm'] and previous['vm'][key] >= value}
    return {'status': 'ok' if weighted else 'parcial_sin_cpu',
            'duracion_real_segundos': round(duration, 2), 'intervalo_solicitado_segundos': interval,
            'muestras': intervals, 'memoria_disponible_minima_bytes': min(v for v in memories if v is not None)
            if any(v is not None for v in memories) else None,
            'cpu_media_porcentaje': average('ocupacion_porcentaje'),
            'cpu_espera_io_media_porcentaje': average('espera_io_porcentaje'),
            'cpu_steal_media_porcentaje': average('steal_porcentaje'),
            'cpu_maxima_porcentaje': max(cpu['ocupacion_porcentaje'] for cpu, _ in weighted) if weighted else None,
            'nucleo_maximo_porcentaje': max(row['nucleo_mas_ocupado_porcentaje'] for row in intervals
                                          if row['nucleo_mas_ocupado_porcentaje'] is not None)
            if any(row['nucleo_mas_ocupado_porcentaje'] is not None for row in intervals) else None,
            'variacion_vm_paginas_o_eventos': swap,
            'presion_ultima': pressure,
            'discos': disk_delta(first['discos'], previous['discos'], duration),
            'red': network_delta(first['red'], previous['red'], duration),
            'nota': 'Observación pasiva; no es benchmark, capacidad máxima ni historial de hora pico. No sumar discos, particiones y capas RAID/LVM.'}


def first_line(result):
    # Los comandos de versión se consultan sin archivos ni parámetros del usuario.
    return {'status': result['status'], 'version': result['data'].splitlines()[0][:240] if result['data'] else None}


def collect_deep(command, read, seconds=30, interval=5):
    mounts = parse_mounts(read('/proc/self/mountinfo'))
    versions = {}
    for name, args in [('systemd', ['systemctl', '--version']), ('docker', ['docker', 'version', '--format', '{{.Server.Version}}']),
                       ('nginx', ['nginx', '-v']), ('apache', ['apache2', '-v']),
                       ('caddy', ['caddy', 'version']), ('wings', ['wings', '--version'])]:
        versions[name] = first_line(command(args, include_stderr=name == 'nginx'))
    nginx_test = command(['nginx', '-t'])
    blocks = command(['lsblk', '--json', '--bytes', '--output', 'NAME,TYPE,SIZE,ROTA,FSTYPE,MOUNTPOINT'])
    block_devices = {'status': blocks['status'], 'items': []}
    if blocks['status'] == 'ok':
        try:
            block_devices['items'] = json.loads(blocks['data'])['blockdevices']
        except (ValueError, KeyError, TypeError):
            block_devices['status'] = 'formato_no_interpretable'
    # Conservar estado, nunca volcar configuraciones, mensajes o cabeceras con claves.
    firewall = command(['iptables', '-S'])
    policies = []
    if firewall['status'] == 'ok':
        for line in firewall['data'].splitlines():
            if re.fullmatch(r'-P (INPUT|OUTPUT|FORWARD) (ACCEPT|DROP)', line):
                policies.append(line)
    ufw = command(['ufw', 'status'])
    nft = command(['nft', 'list', 'tables'])
    logs = command(['journalctl', '--quiet', '-k', '--since', '24 hours ago', '-n', '2000', '--no-pager', '-o', 'cat'])
    patterns = {'memoria_oom': r'out of memory|oom-kill|killed process \d+',
                'errores_io': r'\bI/O error\b|Buffer I/O error|blk_update_request.*error',
                'errores_sistema_archivos': r'EXT4-fs error|XFS.*corrupt|BTRFS.*error'}
    events = {key: sum(bool(re.search(pattern, line, re.I)) for line in logs['data'].splitlines())
              for key, pattern in patterns.items()}
    timers = command(['systemctl', 'list-units', '--type=timer', '--all', '--no-legend', '--no-pager', '--plain'])
    backup_units = sorted(set(re.findall(r'\b[\w.@-]*(?:backup|respaldo)[\w.@-]*\.timer\b', timers['data'], re.I)))
    uptime = read('/proc/uptime').split()
    cgroup = {name: read('/sys/fs/cgroup/' + name).strip()[:160]
              for name in ('cpu.max', 'memory.max', 'memory.current')}
    try:
        affinity = len(os.sched_getaffinity(0))
    except (OSError, AttributeError):
        affinity = None
    return {'fecha_inicio_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'versiones': versions, 'uptime_segundos': float(uptime[0]) if uptime else None,
            'cpu_afinidad_del_diagnostico': affinity, 'cgroup_v2_raiz_visible': cgroup,
            'systemd_presente': Path('/run/systemd/system').is_dir(),
            'almacenamiento_por_ruta': storage_inventory(mounts),
            'dispositivos_almacenamiento': block_devices,
            'nginx_validacion': {'status': nginx_test['status'], 'exit_code': nginx_test.get('exit_code'),
                                 'nota': 'nginx -t comprueba configuración sin recargar; si faltan permisos el resultado no demuestra que esté rota.'},
            'firewall': {'iptables_status': firewall['status'], 'politicas_filtrado_ipv4': policies,
                         'ufw_status': ufw['status'],
                         'ufw_estado': ufw['data'].splitlines()[0][:120] if ufw['data'] else None,
                         'nft_status': nft['status'], 'cantidad_tablas_nft': len(nft['data'].splitlines()) if nft['status'] == 'ok' else None,
                         'nota': 'Lectura parcial: no evalúa todas las cadenas, IPv6, NAT, firewall del proveedor ni acceso desde internet. No cambia reglas.'},
            'eventos_kernel': {'status': logs['status'], 'coincidencias_por_linea': events if logs['status'] == 'ok' else None,
                               'lineas_revisadas': len(logs['data'].splitlines()),
                               'nota': 'Solo conteos de patrones, sin textos del registro; hasta las últimas 2000 líneas de kernel de 24 h. Ausencia de mensajes no prueba ausencia de fallos; sin root puede estar incompleto.'},
            'respaldos': {'timers_status': timers['status'], 'unidades_con_nombre_de_respaldo': backup_units,
                          'restauracion_verificada': False,
                          'nota': 'Encontrar una tarea no confirma copias completas, externas ni restaurables.'},
            'medicion': sample_resources(read, seconds, interval)}


def evaluate_report(report):
    findings = []
    def finding(level, code, title, detail):
        findings.append({'nivel': level, 'codigo': code, 'titulo': title, 'detalle': detail})
    deep = report.get('diagnostico_profundo', {})
    sample = deep.get('medicion', {})
    available = sample.get('memoria_disponible_minima_bytes')
    if available is None:
        finding('pendiente', 'ram_desconocida', 'Memoria disponible sin confirmar', 'No se inventa margen a partir de RAM total menos un uso informado.')
    elif available < 768 * 1024**2:
        finding('alerta', 'ram_minima', 'Memoria por debajo del mínimo del instalador', 'El mínimo observado no llega a 768 MiB; no añadir la aplicación en estas condiciones.')
    else:
        finding('informativo', 'ram_observada', 'Memoria disponible medida', 'Mínimo durante la muestra: %.2f GiB. No equivale a reserva permanente para la web.' % (available / GIB))
    for key, threshold, code, title in [
            ('cpu_media_porcentaje', 85, 'cpu_alta', 'Ocupación media de CPU elevada'),
            ('cpu_espera_io_media_porcentaje', 10, 'espera_io', 'Espera de disco que requiere revisión'),
            ('cpu_steal_media_porcentaje', 5, 'cpu_steal', 'Tiempo de CPU retenido por el hipervisor')]:
        value = sample.get(key)
        if value is not None and value >= threshold:
            finding('revision', code, title, 'Se observó %.2f%%; umbral orientativo de revisión: %s%%, no diagnóstico de causa.' % (value, threshold))
    if sample.get('cpu_media_porcentaje') is None:
        finding('pendiente', 'cpu_desconocida', 'CPU no medida', 'Faltan dos lecturas válidas de contadores de CPU.')
    if (sample.get('nucleo_maximo_porcentaje') or 0) >= 95:
        finding('revision', 'nucleo_alto', 'Se observó un núcleo con ocupación alta', 'Un promedio global bajo puede ocultar saturación de un hilo; contrastar con MSPT/TPS de Minecraft.')
    seen_filesystems = set()
    if not deep.get('almacenamiento_por_ruta'):
        finding('pendiente', 'almacenamiento_desconocido', 'Almacenamiento sin confirmar', 'Faltan mediciones de las rutas que utilizaría la web.')
    for item in deep.get('almacenamiento_por_ruta', []):
        if item.get('status') != 'ok':
            finding('pendiente', 'disco_desconocido', 'Ruta sin medición: ' + item['ruta'], 'Comprobar acceso y sistema de archivos antes de planificar.')
            continue
        fs_id = item.get('sistema_archivos_id')
        if fs_id is not None and fs_id in seen_filesystems:
            continue
        seen_filesystems.add(fs_id)
        total, free = item.get('total_bytes', 0), item.get('disponible_para_usuario_bytes', 0)
        if free < 5 * GIB or (total and free / total < 0.10):
            finding('revision', 'espacio_bajo', 'Espacio reducido: ' + item['ruta'], 'Disponible %.2f GiB; señal de revisión por menos de 5 GiB o del 10%%. Rutas con el mismo ID comparten capacidad.' % (free / GIB))
        if item.get('inodos_total') and item['inodos_disponibles'] / item['inodos_total'] < 0.10:
            finding('revision', 'inodos_bajos', 'Pocos inodos: ' + item['ruta'], 'Menos del 10% de inodos disponibles, aunque queden bytes libres.')
        if item.get('montaje', {}).get('solo_lectura'):
            finding('alerta', 'montaje_ro', 'Sistema de archivos de solo lectura: ' + item['ruta'], 'No se propone escribir ni remountar; revisar el estado del almacenamiento.')
    vm = sample.get('variacion_vm_paginas_o_eventos', {})
    if vm.get('oom_kill', 0) > 0:
        finding('alerta', 'oom_durante_muestra', 'El kernel registró OOM durante la muestra', 'Se detectó un incremento del contador oom_kill. Investigar antes de añadir carga.')
    if vm.get('pswpout', 0) > 0:
        finding('revision', 'swap_activa', 'Hubo salida de páginas a swap', 'Contrastar presión de memoria, latencia y actividad del juego; no vaciar swap automáticamente.')
    for resource, label in [('memory', 'memoria'), ('io', 'disco')]:
        values = [row.get('presion', {}).get(resource, {}).get('valores', {}).get('full', {}).get('avg10')
                  for row in sample.get('muestras', [])]
        values = [value for value in values if value is not None]
        if values and max(values) >= 5:
            finding('revision', 'presion_' + resource, 'Presión observada de ' + label,
                    'PSI full avg10 alcanzó %.2f%%; revisar los períodos de espera. Umbral orientativo: 5%%.' % max(values))
    kernel = deep.get('eventos_kernel', {})
    if any((kernel.get('coincidencias_por_linea') or {}).values()):
        finding('revision', 'kernel_eventos', 'Patrones de error en registros del kernel', 'Revisar el servidor directamente; el informe conserva conteos y no expone mensajes potencialmente sensibles.')
    if not report.get('web', {}).get('compatible_so_instalador_actual') or not deep.get('systemd_presente'):
        finding('revision', 'compatibilidad', 'Compatibilidad del instalador por revisar', 'El instalador existente requiere Ubuntu compatible, arquitectura admitida y systemd.')
    if report.get('sistema', {}).get('distribucion', {}).get('VERSION_ID') == '20.04':
        finding('revision', 'so_soporte', 'Verificar cobertura de soporte de Ubuntu 20.04', 'Confirmar ESM y mantenimiento; el diagnóstico no modifica ni actualiza la distribución.')
    if deep.get('nginx_validacion', {}).get('status') != 'ok':
        finding('pendiente', 'nginx_validacion', 'Nginx sin validación satisfactoria', 'Puede faltar Nginx, permisos o existir un error. No reemplazar el servidor web para resolverlo automáticamente.')
    for label in ('puertos', 'servicios'):
        if report.get(label, {}).get('status') != 'ok':
            finding('pendiente', label + '_incompletos', 'Inventario incompleto: ' + label, 'La falta de acceso no demuestra ausencia de recursos o servicios.')
    for section in ('contenedores', 'limites'):
        if report.get('docker', {}).get(section, {}).get('status') not in ('ok', 'no_aplica'):
            finding('pendiente', 'docker_' + section, 'Docker incompleto: ' + section, 'Confirmar con el administrador sin cambiar permisos ni grupos automáticamente.')
    failed = [row['unidad'] for row in report.get('servicios', {}).get('items', []) if row.get('estado') == 'failed']
    if failed:
        finding('revision', 'servicios_fallidos', 'Hay servicios en estado fallido', 'Revisar su importancia antes de añadir cambios: ' + ', '.join(failed[:10]))
    if not report.get('sistema', {}).get('privilegios_root'):
        finding('pendiente', 'permisos', 'Lectura sin privilegios de administrador', 'Servicios, sockets, validación de Nginx y registros pueden estar incompletos aunque algún comando termine correctamente.')
    network = report.get('red_y_reservas', {})
    reservations = network.get('pterodactyl_asignaciones', {})
    if reservations.get('status') == 'ok':
        finding('informativo', 'asignaciones_leidas', 'Reservas del panel consultadas',
                'Se leyeron %s asignaciones de todos los nodos de la base compatible identificada. Se consideran reservadas también las que no tienen servidor asignado. Confirmar que corresponde al panel de este host.' % reservations.get('total', 0))
    else:
        finding('pendiente', 'asignaciones_pterodactyl', 'Reservas de Pterodactyl pendientes',
                'Los sockets no incluyen todas las reservas. La consulta local opcional no se solicitó o no pudo completarse; no se buscan credenciales ni se interpreta el resultado como una lista vacía.')
    if network and network.get('ufw', {}).get('status') != 'ok':
        finding('pendiente', 'ufw_incompleto', 'Reglas de UFW sin confirmar', 'La lectura de las reglas no se completó; no se cambia el firewall ni se deduce acceso externo.')
    domain = network.get('dominio', {})
    if domain.get('nombre') and domain.get('status') != 'ok':
        finding('pendiente', 'dominio_dns', 'Resolución del dominio por confirmar', 'La lectura no confirmó direcciones para ' + domain['nombre'] + '. No se cambió el DNS.')
    db = report.get('base_de_datos', {})
    if db.get('consulta_local_solicitada') and db.get('status') != 'ok':
        finding('pendiente', 'metadatos_bd', 'Metadatos de MariaDB sin confirmar', 'El inventario no completó la consulta local sin contraseña. No se presupone que falte el servidor ni se intenta obtener acceso adicional.')
    finding('pendiente', 'hora_pico', 'Comportamiento en hora pico pendiente', 'Identificar cuándo se tomó la muestra y contrastar una hora de máxima actividad. No se ha medido TPS/MSPT.')
    finding('pendiente', 'restauracion', 'Respaldos y restauración pendientes', 'Verificar copias de configuración, contenido y recuperación antes de diseñar la instalación.')
    counts = {level: sum(row['nivel'] == level for row in findings) for level in ('alerta', 'revision', 'pendiente', 'informativo')}
    return {'estado': 'requiere_atencion' if counts['alerta'] or counts['revision'] else 'faltan_verificaciones',
            'autoriza_instalacion': False, 'conteos': counts, 'hallazgos': findings,
            'siguiente_paso': 'Analizar este informe junto con reservas de Pterodactyl, horario de carga, dominio y respaldos; proponer después las alternativas de instalación.',
            'limitaciones': ['No ejecuta instalación, reparación, benchmark ni prueba de estrés.',
                            'Una muestra breve no demuestra estabilidad histórica ni capacidad máxima.',
                            'No mide TPS/MSPT, latencia externa, capacidad contratada de red ni firewall del proveedor.',
                            'No certifica salud física SMART/RAID ni restaurabilidad de backups.',
                            'El estado de puertos y servicios puede cambiar después del informe.',
                            'Los umbrales orientativos no constituyen un SLA ni garantizan ausencia de incidentes.']}
