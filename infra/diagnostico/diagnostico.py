#!/usr/bin/env python3
"""Inventario de solo lectura para planificar la web junto a Pterodactyl.

Solo escribe los informes en su directorio de salida y, con --serve, escucha
temporalmente en loopback. No lee .env, claves, contraseñas ni entornos Docker.
Python 3.8+; biblioteca estándar; no instala dependencias.
"""
import argparse
import datetime
import html
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from profundo import collect_deep, evaluate_report
from red import collect_network, database_inventory

VERSION = '2.2.0'


def command(args, timeout=18, include_stderr=False, clean_env=False):
    executable = shutil.which(args[0])
    if not executable:
        return {'status': 'no_disponible', 'data': ''}
    try:
        result = subprocess.run([executable] + args[1:], capture_output=True, text=True,
                                errors='replace', timeout=timeout, check=False,
                                env={'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C'} if clean_env else None)
        if result.returncode:
            return {'status': 'sin_acceso_o_error', 'data': '', 'exit_code': result.returncode}
        output = result.stdout + (result.stderr if include_stderr else '')
        if len(output) > 2_000_000:
            return {'status': 'salida_demasiado_grande', 'data': ''}
        return {'status': 'ok', 'data': output}
    except (OSError, subprocess.TimeoutExpired):
        return {'status': 'no_se_pudo_consultar', 'data': ''}


def text_file(path):
    try:
        return Path(path).read_text(errors='replace')
    except OSError:
        return ''


def probe(path, kind='exists'):
    """None significa que no se pudo comprobar, no que el archivo esté ausente."""
    try:
        return {'exists': Path.exists, 'dir': Path.is_dir, 'file': Path.is_file}[kind](Path(path))
    except OSError:
        return None


def parse_sockets(text):
    rows = []
    for line in text.splitlines():
        fields = line.split()
        if len(fields) < 6:
            continue
        local = fields[4]
        address, _, port = local.rpartition(':')
        if not port.isdigit():
            continue
        rows.append({'protocolo': fields[0], 'direccion': address.strip('[]'),
                     'puerto': int(port),
                     'procesos': sorted(set(re.findall(r'\(\("([^\"]+)"', line)))})
    return rows


def parse_memory(text):
    values = {}
    for line in text.splitlines():
        match = re.match(r'^(\w+):\s+(\d+)', line)
        if match:
            values[match[1]] = int(match[2]) * 1024
    return {'total_bytes': values.get('MemTotal'),
            'disponible_bytes': values.get('MemAvailable'),
            'swap_total_bytes': values.get('SwapTotal'),
            'swap_libre_bytes': values.get('SwapFree')}


def sanitized_proxy(value):
    """Conservar destino de red, descartando usuario, contraseña, ruta y query."""
    try:
        parsed = urlsplit(value)
        if not parsed.hostname or '$' in parsed.hostname:
            return '[destino variable o socket; revisar manualmente]'
        host = '[' + parsed.hostname + ']' if ':' in parsed.hostname else parsed.hostname
        return parsed.scheme + '://' + host + (':' + str(parsed.port) if parsed.port else '')
    except ValueError:
        return '[destino no interpretable]'


def nginx_inventory():
    records = []
    candidates = []
    for folder in ['/etc/nginx/sites-enabled', '/etc/nginx/conf.d']:
        path = Path(folder)
        accessible = probe(path, 'dir')
        if accessible is None:
            records.append({'directorio': folder, 'legible': False})
        if accessible:
            try:
                candidates.extend(path.iterdir())
            except OSError:
                records.append({'directorio': folder, 'legible': False})
    # No se vuelcan archivos de configuración completos ni cabeceras HTTP.
    for path in sorted(candidates):
        if not probe(path, 'file') or (path.parent.name == 'conf.d' and path.suffix != '.conf'):
            continue
        directives = []
        source = text_file(path)
        for line in source.splitlines():
            match = re.match(r'^\s*(listen|server_name|root|proxy_pass)\s+([^;#]+);', line)
            if match:
                key, value = match.groups()
                directives.append({'directiva': key, 'valor': sanitized_proxy(value.strip())
                                   if key == 'proxy_pass' else value.strip()})
        records.append({'archivo': str(path), 'legible': bool(source), 'directivas': directives})
    return records


def tabular(result, columns):
    if result['status'] != 'ok':
        return {'status': result['status'], 'items': []}
    items = []
    for line in result['data'].splitlines():
        fields = line.split('\t')
        if len(fields) == len(columns):
            items.append(dict(zip(columns, fields)))
    return {'status': 'ok', 'items': items}


def collect(sample_seconds=30, sample_interval=5, read_allocations=False, domain=None, database_metadata=False):
    distro = {}
    for line in text_file('/etc/os-release').splitlines():
        if '=' in line:
            key, value = line.split('=', 1)
            if key in ['ID', 'ID_LIKE', 'VERSION_ID', 'PRETTY_NAME']:
                distro[key] = value.strip('"')
    memory = parse_memory(text_file('/proc/meminfo'))
    cpu_match = re.search(r'^(?:model name|Hardware)\s*:\s*(.+)$', text_file('/proc/cpuinfo'), re.MULTILINE)
    processes_result = command(['ps', '-eo', 'comm=,pcpu=,pmem=,rss=', '--sort=-rss'])
    processes = []
    for line in processes_result['data'].splitlines()[:30]:
        fields = line.rsplit(None, 3)
        if len(fields) == 4:
            processes.append(dict(zip(['programa_sin_argumentos', 'cpu_reportada_ps', 'memoria_porcentaje', 'rss_kib'], fields)))
    disks = []
    for path in ['/', '/var/www', '/var/lib/docker', '/var/lib/pterodactyl']:
        if probe(path):
            try:
                usage = shutil.disk_usage(path)
                disks.append({'ruta': path, 'total_bytes': usage.total, 'libre_bytes': usage.free})
            except OSError:
                disks.append({'ruta': path, 'status': 'sin_acceso'})
    sockets = command(['ss', '-H', '-lntup'])
    services_result = command(['systemctl', 'list-units', '--type=service', '--all',
                               '--no-legend', '--no-pager', '--plain'])
    services = []
    for line in services_result['data'].splitlines():
        parts = line.lstrip('● ').split()
        if len(parts) >= 4 and parts[0].endswith('.service'):
            services.append(dict(zip(['unidad', 'carga', 'estado', 'subestado'], parts[:4])))
    packages = {'status': 'no_disponible', 'items': []}
    for program, args in [
        ('dpkg-query', ['dpkg-query', '-W', '-f=${binary:Package}\t${Version}\n']),
        ('rpm', ['rpm', '-qa', '--qf', '%{NAME}\t%{VERSION}-%{RELEASE}\n'])]:
        if shutil.which(program):
            packages = tabular(command(args), ['paquete', 'version'])
            break
    containers = tabular(command(['docker', 'ps', '-a', '--format',
                                  '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}']),
                         ['id', 'nombre', 'imagen', 'estado', 'puertos'])
    stats = tabular(command(['docker', 'stats', '--no-stream', '--format',
                             '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.PIDs}}'], 25),
                    ['nombre', 'cpu', 'memoria', 'porcentaje_memoria', 'procesos'])
    limits = {'status': 'no_aplica', 'items': []}
    ids = [item['id'] for item in containers['items']]
    if ids:
        limits = tabular(command(['docker', 'inspect', '--format',
                                  '{{.Name}}\t{{.HostConfig.Memory}}\t{{.HostConfig.NanoCpus}}\t{{.HostConfig.CpuQuota}}\t{{.HostConfig.CpuPeriod}}'] + ids),
                          ['nombre', 'limite_memoria_bytes', 'nano_cpus', 'cuota_cpu', 'periodo_cpu'])
    active = {item['unidad'] for item in services if item['estado'] == 'active'}
    protected = sorted(name for name in active if re.search(r'nginx|apache|caddy|docker|containerd|wings|ptero|colegio|mysql|mariadb|redis', name))
    warnings = []
    if os.geteuid() != 0:
        warnings.append('Ejecución sin root: algunos servicios, procesos y contenedores pueden quedar sin identificar.')
    for label, result in [('Puertos', sockets), ('Servicios', services_result), ('Contenedores', containers)]:
        if result['status'] != 'ok':
            warnings.append(label + ': inventario incompleto (' + result['status'] + ').')
    if memory['disponible_bytes'] is not None and memory['disponible_bytes'] < 768 * 1024**2:
        warnings.append('Menos de 768 MiB disponibles: no alcanza la comprobación mínima del instalador portable existente.')
    if disks and disks[0].get('libre_bytes', 5 * 1024**3) < 5 * 1024**3:
        warnings.append('Menos de 5 GiB libres en la raíz; revisar espacio antes de instalar.')
    report = {
        'version_diagnostico': VERSION,
        'fecha_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'sistema': {'distribucion': distro, 'kernel': platform.release(),
                    'arquitectura': platform.machine(), 'cpu_logicas': os.cpu_count(),
                    'modelo_cpu': cpu_match.group(1).strip() if cpu_match else None,
                    'carga_1_5_15_min': list(os.getloadavg()),
                    'virtualizacion': command(['systemd-detect-virt'])['data'].strip(),
                    'privilegios_root': os.geteuid() == 0},
        'recursos': {'memoria': memory, 'discos': disks,
                     'procesos_mayor_memoria': {'status': processes_result['status'], 'items': processes}},
        'puertos': {'status': sockets['status'], 'items': parse_sockets(sockets['data'])},
        'servicios': {'status': services_result['status'], 'items': services},
        'paquetes_instalados': packages,
        'docker': {'contenedores': containers, 'consumo_instantaneo': stats, 'limites': limits},
        'web': {'nginx_directivas_permitidas': nginx_inventory(),
                'ruta_panel_detectada': probe('/var/www/pterodactyl', 'dir'),
                'configuracion_wings_presente': probe('/etc/pterodactyl/config.yml', 'file'),
                'rutas_portables_existentes': {path: probe(path) for path in
                    ['/opt/colegio-nuevo-mundo', '/var/lib/colegio-nuevo-mundo', '/etc/colegio-nuevo-mundo']},
                'compatible_so_instalador_actual': distro.get('ID') == 'ubuntu' and distro.get('VERSION_ID') in
                    ['20.04', '22.04', '24.04', '26.04'] and platform.machine() in ['x86_64', 'aarch64']},
        'plan_para_instalador': {
            'listo_para_instalacion_automatica': False,
            'servicios_existentes_a_preservar': protected,
            'instalador_base': 'deploy/instalar-ubuntu.sh',
            'rango_loopback_del_instalador': [14874, 14900],
            'limites_del_servicio_portable': {'memoria_bytes': 512 * 1024**2, 'cpu_nucleos': 0.5},
            'advertencias': warnings,
            'revisiones_necesarias': [
                'Confirmar dominio, sitio estático frente a backend y ubicación del proyecto privado.',
                'Confirmar puertos reservados en las asignaciones de Pterodactyl: ss solo muestra los que escuchan ahora.',
                'Comprobar carga con Minecraft activo en horario de uso; esta lectura no mide TPS ni picos históricos.',
                'Revisar virtual hosts y recursos antes de elegir un proxy, puerto interno y límites de CPU/RAM.',
                'Preparar copia de configuración, validación y reversión antes de modificar el proxy existente.'],
            'opciones': ['Mantener la web estática fuera del dedicado.',
                         'Servir archivos estáticos en un virtual host independiente del servidor web existente.',
                         'Si necesita backend: servicio separado con límites de recursos, proxy existente y puerto loopback confirmado.']},
        'alcance': {'lee_entornos_o_claves': False, 'instala_paquetes': False,
                    'reinicia_servicios': False, 'modifica_firewall': False,
                    'consulta_asignaciones_bd_solo_lectura': read_allocations,
                    'consulta_metadatos_bd_solo_lectura': database_metadata,
                    'nota': 'No se leen .env, claves SSH, tokens de Wings, variables Docker, usuarios, contraseñas ni archivos de jugadores. La consulta opcional de asignaciones solo lee estructura y puertos/IP/estado de asignación del panel.'}}
    deep = collect_deep(command, text_file, sample_seconds, sample_interval)
    report['diagnostico_profundo'] = deep
    report['red_y_reservas'] = collect_network(command, report['puertos'], read_allocations, domain)
    if domain:
        report['red_y_reservas']['dominio']['coincidencias_server_name_exactas'] = [
            record.get('archivo') for record in report['web']['nginx_directivas_permitidas']
            if any(item.get('directiva') == 'server_name' and domain in item.get('valor', '').split()
                   for item in record.get('directivas', []))]
    report['base_de_datos'] = database_inventory(command, report, database_metadata)
    report['evaluacion'] = evaluate_report(report)
    return report


def human_bytes(value):
    return 'No disponible' if value is None else ('%.2f GiB' % (value / 1024**3))


def planning_summary(report):
    network = report.get('red_y_reservas', {})
    ufw = network.get('ufw', {})
    allocations = network.get('pterodactyl_asignaciones', {})
    db = report.get('base_de_datos', {})
    values = db.get('variables_permitidas', {})
    domain = network.get('dominio', {})
    firewall_text = ('Activo; %s reglas inventariadas' % len(ufw.get('reglas', []))) if ufw.get('activo') is True else ('Inactivo' if ufw.get('activo') is False else 'Sin confirmar')
    if ufw.get('status') != 'ok':
        firewall_text += '; lectura incompleta'
    allocation_text = ('%s asignaciones consultadas; incluye todos los nodos' % allocations.get('total', 0)) if allocations.get('status') == 'ok' else 'Pendiente: no se completó la lectura local'
    db_text = ('MariaDB/MySQL ' + values['version']) if values.get('version') else 'Versión de servidor sin confirmar; revisar inventario y permisos'
    return [('Dominio de la web', domain.get('nombre') or 'Sin indicar'),
            ('Firewall UFW', firewall_text), ('Reservas de Pterodactyl', allocation_text),
            ('Base de datos actual', db_text),
            ('Acceso de MariaDB', ('Puerto ' + values.get('port', 'sin confirmar') + '; socket ' + values.get('socket', 'sin confirmar'))),
            ('Conexión de la página', 'Aún no configurada. El contenido actual utiliza archivos; una función SQL futura requiere base y cuenta propias.')]


def summary_markdown(report):
    evaluation = report.get('evaluacion', {})
    sample = report.get('diagnostico_profundo', {}).get('medicion', {})
    def percent(value):
        return 'No disponible' if value is None else str(value) + '%'
    rows = ['# Diagnóstico del dedicado - Colegio Nuevo Mundo', '',
            'Fecha UTC: ' + report['fecha_utc'], '',
            '**Solo diagnóstico. No autoriza ni ejecuta la instalación.**', '',
            '## Mediciones observadas', '',
            '- RAM total: ' + human_bytes(report.get('recursos', {}).get('memoria', {}).get('total_bytes')),
            '- RAM disponible mínima: ' + human_bytes(sample.get('memoria_disponible_minima_bytes')),
            '- CPU media: ' + percent(sample.get('cpu_media_porcentaje')),
            '- CPU máxima en un núcleo: ' + percent(sample.get('nucleo_maximo_porcentaje')),
            '- Espera de I/O media: ' + percent(sample.get('cpu_espera_io_media_porcentaje')),
            '- Duración real: ' + str(sample.get('duracion_real_segundos', 'No disponible')) + ' segundos', '',
            '## Hallazgos y verificaciones', '']
    for finding in evaluation.get('hallazgos', []):
        rows.append('- [' + finding['nivel'].upper() + '] ' + finding['titulo'] + ': ' + finding['detalle'])
    rows += ['', '## Datos para preparar la instalación', '']
    rows += ['- ' + label + ': ' + value for label, value in planning_summary(report)]
    rows += ['', '## Límites de la revisión', '']
    rows += ['- ' + item for item in evaluation.get('limitaciones', [])]
    rows += ['', '## Próximo paso', '', evaluation.get('siguiente_paso', ''), '',
             'El JSON completo conserva inventario, mediciones y estados de acceso. Compartir solo por un canal privado.', '']
    return '\n'.join(rows).encode('utf-8')


def report_html(report):
    labels = {'sistema': 'Sistema operativo', 'recursos': 'CPU, memoria y almacenamiento',
              'puertos': 'Puertos en escucha', 'servicios': 'Servicios',
              'paquetes_instalados': 'Programas instalados', 'docker': 'Contenedores y recursos',
              'web': 'Servidor web y Pterodactyl', 'diagnostico_profundo': 'Mediciones y comprobaciones profundas',
              'evaluacion': 'Evaluación y datos pendientes', 'plan_para_instalador': 'Contexto para planificar después',
              'red_y_reservas': 'Puertos, reglas de UFW y reservas de Pterodactyl',
              'base_de_datos': 'Base de datos y criterios de conexión para la web',
              'alcance': 'Alcance del diagnóstico'}
    sections = ''.join('<details' + (' open' if key == 'plan_para_instalador' else '') +
                       '><summary>' + label + '</summary><pre>' +
                       html.escape(json.dumps(report.get(key, {}), ensure_ascii=False, indent=2)) +
                       '</pre></details>' for key, label in labels.items())
    sample = report.get('diagnostico_profundo', {}).get('medicion', {})
    metrics = [('Memoria total', human_bytes(report.get('recursos', {}).get('memoria', {}).get('total_bytes'))),
               ('Memoria disponible mínima', human_bytes(sample.get('memoria_disponible_minima_bytes'))),
               ('Uso medio del procesador', str(sample['cpu_media_porcentaje']) + '%' if sample.get('cpu_media_porcentaje') is not None else 'No disponible'),
               ('Tiempo de observación', str(sample.get('duracion_real_segundos', 'No disponible')) + ' s')]
    cards = '<section class="metrics">' + ''.join('<article><small>' + html.escape(label) + '</small><strong>' + html.escape(value) + '</strong></article>' for label, value in metrics) + '</section>'
    level_labels = {'alerta': 'ATENCIÓN', 'revision': 'REQUIERE REVISIÓN', 'pendiente': 'POR COMPROBAR', 'informativo': 'DATO OBSERVADO'}
    findings = ''.join('<article class="finding ' + html.escape(item['nivel'], quote=True) + '"><b>' + html.escape(level_labels.get(item['nivel'], item['nivel']) + ' · ' + item['titulo']) + '</b><p>' + html.escape(item['detalle']) + '</p></article>' for item in report.get('evaluacion', {}).get('hallazgos', []))
    planning = '<section class="finding"><h2>Datos para preparar la instalación</h2>' + ''.join('<p><b>' + html.escape(label) + ':</b> ' + html.escape(value) + '</p>' for label, value in planning_summary(report)) + '</section>'
    return ('''<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Diagnóstico del dedicado · Nuevo Mundo</title><style>
body{margin:0;background:#f2f5fa;color:#183456;font:16px/1.65 system-ui,sans-serif}main{max-width:1100px;margin:auto;padding:40px 24px}h1{line-height:1.2}header{border-bottom:3px solid #e4b553;padding-bottom:20px}a{color:#18376f;font-weight:650;margin-right:20px}details,.finding{margin:16px 0;background:white;border:1px solid #d6e0ed;border-radius:7px;padding:18px}summary{cursor:pointer;font-weight:650}pre{font-size:13px;overflow:auto;max-height:600px;white-space:pre-wrap;overflow-wrap:anywhere}.note{background:#fff7df;padding:16px;border-radius:6px}small{color:#53657a}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin:24px 0}.metrics article{background:#183456;color:white;padding:20px;border-radius:7px}.metrics small{color:#d6e0ed}.metrics strong{display:block;font-size:25px}.finding{border-left:5px solid #64748b}.finding p{margin:6px 0}.alerta{border-left-color:#b42318}.revision{border-left-color:#b7791f}.informativo{border-left-color:#137c80}</style><main><header><small>DIAGNÓSTICO PROFUNDO / LECTURA PASIVA</small><h1>Diagnóstico del servidor dedicado.</h1><p>Informe privado para estudiar después cómo instalar la página junto a Minecraft y Pterodactyl.</p><a href="informe.json" download>Descargar informe JSON</a><a href="resumen.md" download>Descargar resumen</a></header><p class="note">Esta etapa no instala la página ni cambia servicios. Las mediciones describen el período observado; los datos desconocidos permanecen pendientes de comprobación.</p>''' +
            '<p>Fecha UTC: ' + html.escape(report['fecha_utc']) + '</p>' + cards + planning + '<h2>Qué se encontró</h2><p>No necesitas interpretar todos los detalles: descarga el informe JSON y compártelo por un canal privado para preparar las opciones de instalación.</p>' + findings + '<h2>Detalles para la revisión técnica</h2><p>Abre una categoría solo si quieres consultar su contenido.</p>' + sections + '</main></html>').encode('utf-8')


class ReportHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # No registrar la URL con el token.

    def do_GET(self):
        routes = {'/' + self.server.token + '/': ('text/html; charset=utf-8', self.server.html),
                  '/' + self.server.token + '/informe.json': ('application/json; charset=utf-8', self.server.json)}
        if hasattr(self.server, 'summary'):
            routes['/' + self.server.token + '/resumen.md'] = ('text/plain; charset=utf-8', self.server.summary)
        item = routes.get(urlsplit(self.path).path)
        if item is None:
            self.send_error(404)
            return
        mime, content = item
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', help='Directorio nuevo para el informe; no se sobrescriben informes anteriores.')
    parser.add_argument('--serve', action='store_true', help='Abrir enlace temporal solo en 127.0.0.1.')
    parser.add_argument('--no-serve', dest='serve', action='store_false', default=False,
                        help='Guardar los informes y terminar, sin abrir puerto temporal (Termius/SFTP).')
    parser.add_argument('--port', type=int, default=18765)
    parser.add_argument('--ttl', type=int, default=3600, help='Segundos de disponibilidad del enlace (60–14400).')
    parser.add_argument('--sample-seconds', type=int, default=30, help='Muestreo pasivo de recursos, en segundos (0-900; 0 omite la medición de CPU).')
    parser.add_argument('--sample-interval', type=int, default=5, help='Intervalo de muestras (1-30 segundos).')
    parser.add_argument('--pterodactyl-allocations', action='store_true',
                        help='Consultar asignaciones del panel por MariaDB local, solo lectura y sin contraseñas.')
    parser.add_argument('--domain', help='Dominio de la web para observar su resolución DNS, sin modificarla.')
    parser.add_argument('--database-metadata', action='store_true', help='Consultar versión y ajustes permitidos de MariaDB local, sin contraseñas.')
    parser.add_argument('--extended', action='store_true', help='Incluir asignaciones y metadatos MariaDB mediante consultas locales de solo lectura.')
    args = parser.parse_args()
    if platform.system() != 'Linux':
        parser.error('El diagnóstico debe ejecutarse en el dedicado Linux, no en Windows.')
    if not 1024 <= args.port <= 65535 or not 60 <= args.ttl <= 14400:
        parser.error('Puerto o duración fuera de rango.')
    if not 0 <= args.sample_seconds <= 900 or not 1 <= args.sample_interval <= 30:
        parser.error('Muestreo fuera de rango: duración 0-900 e intervalo 1-30 segundos.')
    if args.domain:
        args.domain = args.domain.lower().rstrip('.')
        if len(args.domain) > 253 or not re.fullmatch(r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', args.domain):
            parser.error('El dominio debe ser un nombre válido sin https:// ni rutas.')
    if args.output:
        output = Path(args.output).expanduser().absolute()
        try:
            output.mkdir(mode=0o700, parents=True, exist_ok=False)
        except OSError as error:
            parser.error('No se pudo crear un directorio de salida nuevo: ' + str(error))
    else:
        output = Path(tempfile.mkdtemp(prefix='cnm-diagnostico-'))
    print('Consultando sistema, puertos, servicios, Docker y almacenamiento. No se modifican servicios.', flush=True)
    print('La observación pasiva de recursos dura ' + str(args.sample_seconds) + ' segundos, además del inventario.', flush=True)
    if args.pterodactyl_allocations or args.database_metadata or args.extended:
        print('Se harán las consultas locales solicitadas de asignaciones/metadatos, de solo lectura y sin buscar contraseñas.', flush=True)
    report = collect(args.sample_seconds, args.sample_interval, args.pterodactyl_allocations or args.extended,
                     args.domain, args.database_metadata or args.extended)
    report['alcance']['puerto_temporal_loopback'] = args.port if args.serve else None
    json_bytes = (json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
    page = report_html(report)
    summary = summary_markdown(report)
    for name, content in [('informe.json', json_bytes), ('informe.html', page), ('resumen.md', summary)]:
        file = output / name
        with file.open('xb') as handle:
            handle.write(content)
        file.chmod(0o600)
    print('Informes guardados en: ' + str(output), flush=True)
    if not args.serve:
        print('Descarga informe.html para verlo en tu navegador e informe.json para compartir el diagnóstico.', flush=True)
        return 0
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), ReportHandler)
    except OSError as error:
        print('No se pudo abrir el puerto local: ' + str(error) + '. Los informes ya están guardados.', file=sys.stderr)
        return 2
    server.token = secrets.token_urlsafe(24)
    server.html, server.json, server.summary = page, json_bytes, summary
    server.timeout = 0.5
    stopped = [False]
    signal.signal(signal.SIGTERM, lambda *_: stopped.__setitem__(0, True))
    link = 'http://127.0.0.1:' + str(args.port) + '/' + server.token + '/'
    print('\nENLACE PRIVADO: ' + link, flush=True)
    print('Ábralo en el equipo que inició SSH con -L. Mantenga esta terminal abierta.', flush=True)
    print('Caduca en ' + str(args.ttl // 60) + ' minutos. Ctrl+C cierra el enlace; los informes quedan en el dedicado.', flush=True)
    deadline = time.monotonic() + args.ttl
    try:
        while not stopped[0] and time.monotonic() < deadline:
            server.handle_request()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
