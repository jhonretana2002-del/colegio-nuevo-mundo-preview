#!/usr/bin/env python3
"""Primera instalación con plan previo. No actualiza instalaciones existentes.

No instala paquetes, abre firewall, modifica MariaDB ni reinicia servicios ajenos.
El recuperador solo retira recursos propios registrados; preserva datos/código.
"""
import argparse
import contextlib
import fcntl
import getpass
import grp
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import platform
import pwd
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.request import urlopen

SOURCE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SOURCE / 'infra/diagnostico'))
from diagnostico import collect

DOMAIN = 'colegionuevomundo.com'
PANEL = 'panel.minespazio.net'
APP = Path('/opt/colegio-nuevo-mundo')
DATA = Path('/var/lib/colegio-nuevo-mundo')
CONF = Path('/etc/colegio-nuevo-mundo')
USER = 'colegio-nm'
SERVICE = 'colegio-nuevo-mundo.service'
VHOST = Path('/etc/nginx/sites-available/colegio-nuevo-mundo.conf')
LINK = Path('/etc/nginx/sites-enabled/zz-colegio-nuevo-mundo.conf')
AUTH = Path('/etc/nginx/colegio-nuevo-mundo.htpasswd')
UNIT = Path('/etc/systemd/system') / SERVICE
ACME = Path('/var/www/colegio-acme')
BACKUP = Path('/var/backups/colegio-nuevo-mundo')
BACKUP_BIN = Path('/usr/local/sbin/colegio-respaldar')
BACKUP_UNIT = Path('/etc/systemd/system/colegio-backup.service')
BACKUP_TIMER = Path('/etc/systemd/system/colegio-backup.timer')
HOOK = Path('/etc/letsencrypt/renewal-hooks/deploy/colegio-nuevo-mundo.sh')
TARGETS = [APP, DATA, CONF, VHOST, LINK, AUTH, UNIT, ACME, BACKUP, BACKUP_BIN, BACKUP_UNIT, BACKUP_TIMER, HOOK]
LEGACY_LINK = LINK.with_name('colegio-nuevo-mundo.conf')
CERT_PATHS = [Path('/etc/letsencrypt') / kind / name for kind,name in
              [('live','colegio-nuevo-mundo'),('archive','colegio-nuevo-mundo'),('renewal','colegio-nuevo-mundo.conf')]]
ENV = {'PATH':'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL':'C'}


class Stop(RuntimeError): pass


def run(args, timeout=60, input=None, env=None):
    result = subprocess.run([str(x) for x in args], input=input, text=True, capture_output=True,
                            timeout=timeout, env=env or ENV)
    if result.returncode:
        # No imprimir stdout/stderr: podrían contener configuración privada.
        raise Stop('Falló ' + Path(str(args[0])).name + '. No se mostrarán claves ni configuración privada.')
    return result.stdout


def present(path): return path.exists() or path.is_symlink()


def validate_package():
    manifest = SOURCE / 'deploy/manifest.sha256'
    if not manifest.is_file(): raise Stop('Use la entrega preparada; falta el manifiesto.')
    for row in manifest.read_text().splitlines():
        match = re.fullmatch(r'([0-9a-f]{64})  (.+)', row)
        if not match: raise Stop('Manifiesto inválido.')
        relative = Path(match[2])
        if relative.is_absolute() or '..' in relative.parts: raise Stop('Ruta inválida en el paquete.')
        file = SOURCE / relative
        if file.is_symlink() or not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=match[1]:
            raise Stop('El paquete está incompleto o modificado.')


def local_addresses():
    rows=json.loads(run(['ip','-j','address','show']))
    return {str(ipaddress.ip_address(item['local'])) for row in rows for item in row.get('addr_info',[])
            if item.get('family') in ('inet','inet6')}


def dns_addresses(domain):
    script='import socket,json,sys; print(json.dumps(sorted({x[4][0] for x in socket.getaddrinfo(sys.argv[1],None,0,socket.SOCK_STREAM)})))'
    return set(json.loads(run([sys.executable,'-c',script,domain],timeout=15)))


def web_ports(destination):
    # Un perfil UFW puede redefinirse. Leer sus puertos efectivos por nombre.
    spec=destination.split(' (',1)[0]
    if spec=='Anywhere': return {80,443}
    if not re.fullmatch(r'[0-9,:/|a-z]+',spec) or not spec[0].isdigit():
        if not re.fullmatch(r'[A-Za-z][\w .-]{0,80}',spec): return None
        try: profile=run(['ufw','app','info',spec])
        except Stop: return None
        match=re.search(r'(?m)^Ports?:\s*([\d,:/a-z| \t\n]+)\Z',profile.strip())
        if not match: return None
        spec='|'.join(match[1].split())
    result=set()
    for group in spec.split('|'):
        numbers,_,protocol=group.partition('/')
        if protocol=='udp': continue
        if protocol not in ('','tcp'): return None
        for item in numbers.split(','):
            bounds=item.split(':')
            if len(bounds)>2 or not all(x.isdigit() for x in bounds): return None
            result.update(port for port in (80,443) if int(bounds[0])<=port<=int(bounds[-1]))
    return result


def unconfirmed_web_ports(ufw):
    pending={80,443}
    blocked=set()
    for rule in ufw.get('reglas',[]):
        if rule['familia']!='IPv4' or rule['direccion']!='IN': continue
        destination,*interface=rule['destino'].split(' on ',1)
        ports=web_ports(destination)
        if rule['accion']=='ALLOW':
            if ports is not None and not interface and rule['origen'] in ('Anywhere','0.0.0.0/0'):
                pending-=ports
        elif pending:
            blocked.update(pending if ports is None else pending & ports)
        if not pending: break
    if (ufw.get('politicas_predeterminadas') or '').startswith('allow (incoming)'):
        pending.clear()
    return sorted(pending | blocked)


def gate(report, resolved, local):
    reasons=[];deep=report['diagnostico_profundo'];measurement=deep['medicion'];network=report['red_y_reservas']
    if report['sistema']['distribucion'].get('ID')!='ubuntu' or report['sistema']['distribucion'].get('VERSION_ID')!='22.04':
        reasons.append('Esta primera entrega se ha acotado a Ubuntu 22.04.')
    if not deep.get('systemd_presente') or deep['nginx_validacion']['status']!='ok': reasons.append('systemd/Nginx sin validación correcta.')
    if not any(x.get('unidad')=='nginx.service' and x.get('estado')=='active' for x in report.get('servicios',{}).get('items',[])):
        reasons.append('Nginx debe estar ya activo; no se arrancará un servidor web compartido automáticamente.')
    if network['ufw']['status']!='ok' or network['ufw']['activo'] is not True: reasons.append('Las reglas activas de UFW no quedaron verificadas.')
    else:
        missing=unconfirmed_web_ports(network['ufw'])
        if missing: reasons.append('UFW: falta confirmar acceso web IPv4 por TCP '+', '.join(map(str,missing))+'. Revise las reglas existentes.')
    if network['pterodactyl_asignaciones']['status']!='ok': reasons.append('No se pudieron confirmar todas las reservas de Pterodactyl.')
    if not network['candidatos_loopback_14874_14900']: reasons.append('No hay un puerto interno candidato confirmado.')
    available=measurement.get('memoria_disponible_minima_bytes')
    if available is None or available < int(4.75*1024**3): reasons.append('No se conserva el margen propuesto de memoria para el host.')
    if measurement.get('cpu_media_porcentaje') is None or measurement['cpu_media_porcentaje']>=85: reasons.append('CPU desconocida o carga media elevada.')
    if measurement.get('variacion_vm_paginas_o_eventos',{}).get('oom_kill',0)>0: reasons.append('El servidor agotó su memoria durante la muestra.')
    if not resolved or not resolved.issubset(local): reasons.append('El dominio no resuelve exclusivamente a direcciones locales del dedicado. Revise DNS/proxy/NAT.')
    if any(not ipaddress.ip_address(x).is_global for x in resolved): reasons.append('El dominio debe apuntar a una dirección pública del dedicado.')
    if any(ipaddress.ip_address(x).version==6 for x in resolved): reasons.append('Esta entrega publica por IPv4; hay registros IPv6 que requieren una integración específica.')
    if network['dominio'].get('coincidencias_server_name_exactas'): reasons.append('El dominio ya aparece en un sitio Nginx.')
    storage={row['ruta']:row for row in deep['almacenamiento_por_ruta']}
    for path in ('/opt','/var','/tmp',str(DATA),str(BACKUP)):
        item=storage.get(path,{})
        if (item.get('status')!='ok' or item.get('disponible_para_usuario_bytes',0)<5*1024**3
            or item.get('montaje',{}).get('solo_lectura') is not False):
            reasons.append('Almacenamiento sin confirmar, de solo lectura o inferior a 5 GiB en '+path)
    return reasons


def plan():
    validate_package()
    run([sys.executable,'-IB','-c','import sqlite3'])
    if platform.machine() not in ('x86_64','aarch64'): raise Stop('Arquitectura no compatible con el runtime.')
    for program in ['nginx','certbot','curl','ip','ss','systemctl','useradd','runuser','openssl','flock','tar','sha256sum']:
        if not shutil.which(program): raise Stop('Falta '+program+'. No se instalarán ni actualizarán paquetes automáticamente.')
    for target in TARGETS+CERT_PATHS+[LEGACY_LINK]:
        if present(target): raise Stop('Ya existe '+str(target)+'. Esta entrega no sobrescribe ni actualiza instalaciones existentes.')
    try: pwd.getpwnam(USER)
    except KeyError: pass
    else: raise Stop('La cuenta del colegio ya existe; requiere revisión.')
    try: grp.getgrnam(USER)
    except KeyError: pass
    else: raise Stop('El grupo del colegio ya existe; requiere revisión.')
    for unit in (UNIT,BACKUP_UNIT,BACKUP_TIMER):
        state=subprocess.run(['systemctl','show','--property=LoadState','--value',unit.name],
                             env=ENV,capture_output=True,text=True,timeout=10)
        if state.returncode not in (0,4) or state.stdout.strip()!='not-found':
            raise Stop('systemd ya conoce la unidad '+unit.name+'.')
    print('Revisando recursos durante 30 segundos, reservas, UFW y dominio...',flush=True)
    report=collect(30,5,True,DOMAIN,True)
    try: resolved=dns_addresses(DOMAIN);local=local_addresses()
    except Exception: resolved=set();local=set()
    reasons=gate(report,resolved,local)
    if reasons: raise Stop('No se aplicó la instalación:\n- '+'\n- '.join(reasons))
    port=report['red_y_reservas']['candidatos_loopback_14874_14900'][0]
    # Validar posibilidad real de bind, además de sockets en escucha/reservas.
    with socket.socket() as probe: probe.bind(('127.0.0.1',port))
    text=Path('/etc/nginx/nginx.conf').read_text()
    match=re.search(r'^\s*user\s+([\w-]+)(?:\s+([\w-]+))?\s*;',text,re.M)
    if not match: raise Stop('No se pudo identificar la cuenta de Nginx.')
    nginx_gid=grp.getgrnam(match[2]).gr_gid if match[2] else pwd.getpwnam(match[1]).pw_gid
    return {'domain':DOMAIN,'port':port,'nginx_gid':nginx_gid,'runtime':json.loads((SOURCE/'deploy/runtime.json').read_text()),
            'protected':protected_hashes(),'panel':panel_responses(),'report_date':report['fecha_utc']}


def protected_hashes(candidate=False):
    # nginx -T entrega los includes en orden de lectura; solo conservamos huellas.
    dump=run(['nginx','-T'])
    result={}
    seen=False
    parts=re.split(r'^# configuration file (/.+):\n',dump,flags=re.M)
    for name,content in zip(parts[1::2],parts[2::2]):
        if Path(name) in (LINK,VHOST):
            seen=True
            continue
        if candidate and seen and re.search(r'(?m)^\s*server\s*\{',content):
            raise Stop('El colegio quedaría antes de otro sitio de Nginx. Se detiene la publicación para conservar el sitio predeterminado.')
        result[name]=hashlib.sha256(content.encode()).hexdigest()
    if not result or (candidate and not seen): raise Stop('No se confirmó el orden de la configuración activa de Nginx.')
    return result


def panel_responses():
    codes=[]
    for scheme,port in [('http',80),('https',443)]:
        code=run(['curl','-q','-sS','--noproxy','*','--max-time','8','--head','--resolve',
                  f'{PANEL}:{port}:127.0.0.1','-o','/dev/null','-w','%{http_code}',f'{scheme}://{PANEL}/'])
        if not (code.startswith(('2','3')) or code in ('401','403')):
            raise Stop('El panel existente no respondió normalmente por '+scheme.upper()+'.')
        codes.append(code)
    return codes


def reload_site(p,op):
    if protected_hashes(candidate=True)!=p['protected'] or panel_responses()!=p['panel']:
        raise Stop('Cambió la configuración compartida o la respuesta del panel antes de la recarga.')
    op.state['reload_attempted']=True
    op.save()
    run(['systemctl','reload','nginx'])


def write_new(path, content, mode=0o600, gid=None):
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('x') as file: file.write(content)
    path.chmod(mode)
    if gid is not None: os.chown(path,0,gid)


def get_json(url):
    with urlopen(url,timeout=10) as response: return json.load(response)


class Operation:
    def __init__(self, directory=None):
        self.directory=Path(directory or tempfile.mkdtemp(prefix='cnm-operacion-',dir='/var/tmp'))
        self.file=self.directory/'estado.json'
        self.state={'owner':'colegio-installer-v1','status':'preparando','files':[],'user':False,'service':False,'cert_attempt':False}
        self.save()
    def save(self):
        temporary=self.directory/'estado.tmp'
        temporary.write_text(json.dumps(self.state,indent=2)+'\n');temporary.chmod(0o600);temporary.replace(self.file)
    def remember(self,path): self.state['files'].append(str(path));self.save()
    def step(self,name): self.state['stage']=name;self.save();print('Etapa: '+name,flush=True)
    def rollback(self):
        self.state['status']='recuperando';self.save();errors=[]
        def attempt(args):
            try: run(args)
            except Exception: errors.append(Path(str(args[0])).name)
        if self.state['service']:
            attempt(['systemctl','disable','--now',SERVICE])
        for unit in ['colegio-backup.timer','colegio-backup.service']:
            if str(BACKUP_TIMER) in self.state['files']: attempt(['systemctl','disable','--now',unit])
        removed_site=False
        for name in reversed(self.state['files']):
            path=Path(name)
            if path not in TARGETS or path in (APP,DATA,CONF,ACME,BACKUP): continue
            try:
                if present(path):path.unlink()
                if path in (LINK,VHOST):removed_site=True
            except OSError: errors.append('retirar '+str(path))
        attempt(['systemctl','daemon-reload'])
        if removed_site and self.state.get('reload_attempted'):
            try:run(['nginx','-t']);run(['systemctl','reload','nginx'])
            except Exception:errors.append('recarga de nginx')
        if self.state['cert_attempt'] and any(present(x) for x in CERT_PATHS):
            attempt(['certbot','delete','--config','/dev/null','--no-directory-hooks','--non-interactive','--cert-name','colegio-nuevo-mundo'])
        # Se conservan código/configuración/datos privados para revisión. No se
        # borra la cuenta si hay datos que deban conservar su propietario.
        self.state['status']='fallido';self.state['recovery_errors']=errors;self.save()
        print('Se intentó retirar la publicación del colegio. Se conservaron sus datos. Estado privado: '+str(self.file))
        if errors: print('La recuperación necesita revisión adicional: '+', '.join(errors))


def unit_text(node):
    return '''[Unit]
Description=Colegio Nuevo Mundo - web independiente
After=network.target
[Service]
Type=simple
User=colegio-nm
Group=colegio-nm
WorkingDirectory=/opt/colegio-nuevo-mundo/current
EnvironmentFile=/etc/colegio-nuevo-mundo/service.env
ExecStart=%s /opt/colegio-nuevo-mundo/current/server/portable-server.mjs
Restart=on-failure
RestartSec=3
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/colegio-nuevo-mundo
MemoryMax=512M
CPUQuota=50%%
TasksMax=64
Nice=10
[Install]
WantedBy=multi-user.target
''' % node


def install(p,email,admin,password,op):
    op.step('Preparar runtime y carpetas propias')
    for path in (APP,CONF,ACME):path.mkdir(mode=0o750);op.remember(path)
    APP.chmod(0o755);ACME.chmod(0o755)
    arch={'x86_64':'x64','aarch64':'arm64'}.get(platform.machine())
    if not arch: raise Stop('Arquitectura no soportada.')
    version=p['runtime']['version'];archive='node-'+version+'-linux-'+arch+'.tar.xz'
    dest=op.directory/archive
    run(['curl','-q','-fsSL','--proto','=https','--proto-redir','=https','--connect-timeout','15','--max-time','300','https://nodejs.org/dist/'+version+'/'+archive,'-o',dest],timeout=320)
    if hashlib.sha256(dest.read_bytes()).hexdigest()!=p['runtime']['sha256'][arch]:raise Stop('Runtime inválido.')
    runtime_dir=APP/'node';runtime_dir.mkdir(mode=0o755)
    with tarfile.open(dest) as tar:
        for item in tar.getmembers():
            # El paquete oficial Node incluye enlaces internos; comprobar destinos.
            location=(runtime_dir/item.name).resolve()
            if runtime_dir not in location.parents: raise Stop('Ruta de runtime inválida.')
            if Path(item.name).is_absolute() or '..' in Path(item.name).parts or item.isdev() or item.isfifo():raise Stop('Ruta de runtime inválida.')
            if item.issym() or item.islnk():
                target=(runtime_dir/item.linkname) if item.islnk() else (runtime_dir/item.name).parent/item.linkname
                if runtime_dir not in target.resolve().parents:raise Stop('Enlace de runtime inválido.')
        tar.extractall(runtime_dir)
    node=runtime_dir/('node-'+version+'-linux-'+arch)/'bin/node'
    (runtime_dir/'current').symlink_to(node.parent.parent,target_is_directory=True)
    release=APP/'release';shutil.copytree(SOURCE,release,ignore=shutil.ignore_patterns('.git','__pycache__','tmp','output'))
    for root,dirs,files in os.walk(APP):
        os.chown(root,0,0)
        Path(root).chmod(0o755)
        for file in files:
            path=Path(root)/file
            os.chown(path,0,0,follow_symlinks=False)
            if not path.is_symlink():path.chmod(0o755 if path==node else 0o644)
    (APP/'current').symlink_to(release,target_is_directory=True)
    op.step('Crear cuenta, datos y autenticación del colegio')
    run(['useradd','--system','--user-group','--home-dir',DATA,'--shell','/usr/sbin/nologin',USER]);op.state['user']=True;op.save()
    account=pwd.getpwnam(USER);DATA.mkdir(mode=0o750);op.remember(DATA);os.chown(DATA,account.pw_uid,account.pw_gid)
    os.chown(CONF,0,account.pw_gid)
    key=secrets.token_hex(32)
    environment='SITE_ORIGIN=https://'+DOMAIN+'\nDATA_ROOT='+str(DATA)+'\nEDITOR_KEY='+key+'\nPORT='+str(p['port'])+'\n'
    write_new(CONF/'service.env',environment,0o640,account.pw_gid)
    hashed=run(['openssl','passwd','-6','-stdin'],input=password+'\n').strip()
    write_new(AUTH,admin+':'+hashed+'\n',0o640,p['nginx_gid']);op.remember(AUTH)
    write_new(CONF/'password.file',admin+':'+hashed+'\n')
    write_new(CONF/'plan.json',json.dumps({k:v for k,v in p.items() if k!='protected'},indent=2))
    write_new(UNIT,unit_text(node),0o644);op.remember(UNIT)
    # Secretos solo en memoria/env del proceso, nunca argumentos o salidas.
    env=dict(ENV,SITE_ORIGIN='https://'+DOMAIN,DATA_ROOT=str(DATA),EDITOR_KEY=key,PORT=str(p['port']))
    run(['runuser','-u',USER,'--',node,release/'server/portable-server.mjs','--init'],env=env)
    op.state['service']=True;op.save();run(['systemctl','daemon-reload']);run(['systemctl','enable','--now',SERVICE])
    ready=False
    for _ in range(20):
        try:
            if get_json('http://127.0.0.1:'+str(p['port'])+'/healthz').get('ready') is True:ready=True;break
        except Exception:time.sleep(1)
    if not ready:raise Stop('La web no superó su comprobación de salud.')
    op.step('Preparar únicamente el sitio del colegio y HTTPS')
    write_new(VHOST,'# managed-by-colegio-nuevo-mundo\nserver {\nlisten 80;\nserver_name '+DOMAIN+';\nlocation ^~ /.well-known/acme-challenge/ { root '+str(ACME)+'; }\nlocation / { return 503; }\n}\n');op.remember(VHOST)
    LINK.symlink_to(VHOST);op.remember(LINK)
    reload_site(p,op)
    # Confirmar que el nuevo vhost atiende el webroot, antes de pedir el certificado.
    challenge=ACME/'.well-known/acme-challenge'
    challenge.mkdir(parents=True)
    challenge.parent.chmod(0o755);challenge.chmod(0o755)
    token=secrets.token_hex(16)
    probe=challenge/token
    write_new(probe,token,0o644)
    try:
        for _ in range(10):
            try:
                result=run(['curl','-q','-fsS','--noproxy','*','--max-time','3','--resolve',
                            DOMAIN+':80:127.0.0.1','http://'+DOMAIN+'/.well-known/acme-challenge/'+token])
                if result==token: break
            except Stop: pass
            time.sleep(0.5)
        else: raise Stop('Nginx no sirvió la comprobación HTTP del colegio.')
    finally: probe.unlink()
    if panel_responses()!=p['panel']: raise Stop('Cambió la respuesta del panel después de habilitar HTTP.')
    op.state['cert_attempt']=True;op.save()
    run(['certbot','certonly','--config','/dev/null','--no-directory-hooks','--webroot','-w',ACME,'--non-interactive','--agree-tos','--cert-name','colegio-nuevo-mundo','-m',email,'-d',DOMAIN],timeout=180)
    config=run([node,release/'deploy/nginx-config.mjs'],env=env)
    with tempfile.NamedTemporaryFile(mode='w',dir=VHOST.parent,prefix='.colegio-',delete=False) as file:
        temporary=Path(file.name)
        try:
            file.write(config);file.flush()
            os.replace(temporary,VHOST)
        finally: temporary.unlink(missing_ok=True)
    reload_site(p,op)
    # Probar proxy HTTPS local sin depender de hairpin/NAT.
    target='https://'+DOMAIN
    base=['curl','-q','-fsS','--noproxy','*','--max-time','8','--resolve',DOMAIN+':443:127.0.0.1']
    for _ in range(10):
        try:
            if json.loads(run(base+[target+'/healthz']))=={'ready':True}: break
        except (ValueError,Stop): pass
        time.sleep(0.5)
    else: raise Stop('La página del colegio no respondió correctamente por HTTPS.')
    status=run(['curl','-q','-sS','--noproxy','*','--resolve',DOMAIN+':443:127.0.0.1','-o','/dev/null','-w','%{http_code}',target+'/admin/'])
    if status!='401':raise Stop('El editor no quedó protegido por autenticación.')
    # Credencial temporal para probar el acceso, por stdin, sin argv ni logs.
    auth_config='user = '+json.dumps(admin+':'+password,ensure_ascii=False)+'\n'
    if run(base+['--config','-','-o','/dev/null','-w','%{http_code}',target+'/admin/'],input=auth_config)!='200':
        raise Stop('El editor no respondió correctamente con su cuenta.')
    for route in ('/admin/admisiones.html','/api/admin/admissions'):
        check=['curl','-q','-sS','--max-time','8','--noproxy','*','--resolve',DOMAIN+':443:127.0.0.1',
               '-o','/dev/null','-w','%{http_code}',target+route]
        if run(check)!='401' or run(check+['--config','-'],input=auth_config)!='200':
            raise Stop('No se pudo confirmar el acceso privado a la bandeja de admisiones.')
    inbox=json.loads(run(base+['--config','-',target+'/api/admin/admissions'],input=auth_config))
    if not isinstance(inbox.get('items'),list) or not isinstance(inbox.get('total'),int):
        raise Stop('La bandeja de admisiones no respondió correctamente.')
    if protected_hashes(candidate=True)!=p['protected'] or panel_responses()!=p['panel']:
        raise Stop('Cambió una configuración ajena o la respuesta del panel durante la instalación.')
    op.step('Respaldar y finalizar')
    write_new(HOOK,'#!/bin/sh\n[ "${RENEWED_LINEAGE:-}" = "/etc/letsencrypt/live/colegio-nuevo-mundo" ] || exit 0\nnginx -t && systemctl reload nginx\n',0o750);op.remember(HOOK)
    write_new(BACKUP_BIN,(release/'deploy/respaldar.sh').read_text(),0o750);op.remember(BACKUP_BIN)
    for path,source in [(BACKUP_UNIT,'colegio-backup.service'),(BACKUP_TIMER,'colegio-backup.timer')]:
        write_new(path,(release/'deploy'/source).read_text(),0o644);op.remember(path)
    run(['systemctl','daemon-reload'])
    run(['systemctl','start','colegio-backup.service'],timeout=300);op.remember(BACKUP)
    run(['systemctl','enable','--now','colegio-backup.timer'])
    write_new(CONF/'installed','instalador-seguro-v1\n')
    op.state['status']='instalado';op.save()
    print('\nINSTALACIÓN COMPLETADA\nPágina: https://'+DOMAIN+'\nPanel: https://'+DOMAIN+'/admin/\nAdmisiones: https://'+DOMAIN+'/admin/admisiones.html\nUsuario: '+admin)
    print('Para entrar use la contraseña que eligió en Termius. Guárdela en su gestor de contraseñas.')
    print('Conserve el estado privado: '+str(op.file)+'\nIncluya los nuevos respaldos en su copia externa. Verifique el acceso desde otra conexión.')


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--plan-only',action='store_true')
    args=parser.parse_args()
    if os.geteuid()!=0:raise Stop('Se requiere la cuenta root del dedicado.')
    os.nice(10)
    with open('/run/lock/colegio-instalador.lock','a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise Stop('Otra instalación del colegio está en ejecución.')
        p=plan()
        print('\nPLAN: '+DOMAIN+'\nBackend: 127.0.0.1:'+str(p['port'])+'\nMemoria máxima: 512 MiB; CPU: medio núcleo.\nSe crearán cuenta, servicio, carpetas y sitio propios.\nNo se instalarán paquetes ni se cambiarán UFW, MariaDB, PHP, Docker o Wings.')
        print('El runtime será '+p['runtime']['version']+'. Nginx se validará y recargará; sigue siendo un servicio compartido.')
        if args.plan_only:return 0
        if not sys.stdin.isatty():raise Stop('Falta una terminal interactiva.')
        if input('Confirma que tienes respaldo externo restaurable y que revisaste el juego en hora pico. Escribe RESPALDO VERIFICADO: ')!='RESPALDO VERIFICADO':raise Stop('Se canceló sin aplicar la instalación.')
        email=input('Correo para avisos HTTPS: ').strip()
        if not re.fullmatch(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}',email):raise Stop('Correo inválido.')
        admin=input('Usuario del editor [administrador]: ').strip() or 'administrador'
        if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{2,31}',admin):raise Stop('Usuario inválido.')
        password=getpass.getpass('Contraseña del editor (mínimo 14 caracteres): ')
        if len(password)<14 or len(password)>128 or any(ord(x)<32 for x in password) or password!=getpass.getpass('Repite la contraseña: '):raise Stop('Contraseña inválida o diferente.')
        if input('Para aplicar este plan escribe INSTALAR: ')!='INSTALAR':raise Stop('Se canceló sin aplicar la instalación.')
        # Revalidar el plan después de las respuestas; no heredar un puerto/DNS viejo.
        fresh=plan()
        if fresh['port']!=p['port'] or fresh['protected']!=p['protected']:raise Stop('El plan cambió mientras se revisaba. Vuelva a ejecutarlo.')
        op=Operation()
        def interrupted(*_):raise Stop('La operación fue interrumpida.')
        for sig in (signal.SIGTERM,signal.SIGHUP,signal.SIGINT):signal.signal(sig,interrupted)
        try: install(fresh,email,admin,password,op)
        except BaseException:
            # Evitar una segunda interrupción a mitad de la recuperación.
            for sig in (signal.SIGTERM,signal.SIGHUP,signal.SIGINT):signal.signal(sig,signal.SIG_IGN)
            op.rollback();raise
    return 0


if __name__=='__main__':
    try:sys.exit(main())
    except (Stop,OSError,subprocess.SubprocessError) as error:
        print('\nINSTALACIÓN DETENIDA: '+str(error),file=sys.stderr);sys.exit(2)
