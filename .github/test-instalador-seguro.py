"""Solo VM desechable de GitHub Actions; nunca ejecutar en el dedicado."""
import importlib.util
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import sqlite3
import tarfile
import uuid
from unittest.mock import patch

if os.environ.get('GITHUB_ACTIONS')!='true' or os.environ.get('CNM_INSTALLER_VM_TEST')!='1':
    raise SystemExit('Solo se permite en la VM de prueba de CI.')
source=Path('output/portable/colegio-portable/deploy/instalar-seguro.py').resolve()
spec=importlib.util.spec_from_file_location('safe',source);safe=importlib.util.module_from_spec(spec);spec.loader.exec_module(safe)
safe.validate_package()
safe.DOMAIN='colegio.example'
safe.PANEL='panel.example'
real=safe.run
cert=Path('/etc/letsencrypt/live/colegio-nuevo-mundo')
panel_dir=Path(tempfile.mkdtemp())
panel_cert=panel_dir/'panel.pem'
real(['openssl','req','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=panel.example',
      '-addext','subjectAltName=DNS:panel.example,DNS:sin-sitio.example','-keyout',panel_dir/'key.pem','-out',panel_cert])
default=Path('/etc/nginx/sites-enabled/default')
default.unlink(missing_ok=True)
Path('/etc/nginx/sites-enabled/pterodactyl.conf').write_text(
    f'server {{\n listen 80;\n listen 443 ssl http2;\n server_name panel.example;\n ssl_certificate {panel_cert};\n'
    f' ssl_certificate_key {panel_dir}/key.pem;\n return 200 "Panel de prueba";\n}}\n')
real(['nginx','-t'])
real(['systemctl','restart','nginx'])  # Solo el Nginx de esta VM desechable.
def check_default_site():
    for scheme,port in [('http',80),('https',443)]:
        result=real(['curl','-q','-fsS','--retry','3','--retry-all-errors','--cacert',panel_cert,'--noproxy','*','--resolve',
                     f'sin-sitio.example:{port}:127.0.0.1',f'{scheme}://sin-sitio.example/'])
        assert result=='Panel de prueba'
check_default_site()
# Ejecutar el lanzador con el tar real. Solo se sustituye su descarga desde
# GitHub, ya que la entrega no se publica hasta que termina esta prueba.
archive=source.parents[2]/'colegio-portable-ubuntu.tar.gz'
with tempfile.TemporaryDirectory() as tmp:
    curl=Path(tmp)/'curl'
    curl.write_text('#!/bin/sh\nwhile [ "$#" -gt 0 ]; do\n if [ "$1" = "-o" ]; then cp "$TEST_ARCHIVE" "$2"; exit $?; fi\n shift\ndone\nexit 1\n')
    curl.chmod(0o755)
    env=dict(os.environ,PATH=tmp+':'+os.environ['PATH'],TEST_ARCHIVE=str(archive))
    digest=hashlib.sha256(archive.read_bytes()).hexdigest()
    for mode,checksum,expected in [('--plan-only','0'*64,'integridad'),('--install',digest,'terminal interactiva'),
                                    ('--plan-only',digest,'No se aplicó la instalación')]:
        result=subprocess.run(['bash',source.parent/'iniciar.sh',mode,checksum],text=True,capture_output=True,
                              stdin=subprocess.DEVNULL,timeout=160,env=env)
        assert result.returncode!=0 and expected in result.stderr,(result.returncode,result.stderr)
        assert not any(safe.present(path) for path in safe.TARGETS)
def fixture_run(args,**kwargs):
    args=[str(x) for x in args]
    if args[0]=='certbot' and args[1]=='certonly':
        cert.mkdir(parents=True)
        real(['openssl','req','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=colegio.example','-addext','subjectAltName=DNS:colegio.example','-keyout',cert/'privkey.pem','-out',cert/'fullchain.pem'])
        return ''
    if args[0]=='certbot' and args[1]=='delete':return ''
    if args[0]=='curl' and any(str(x).startswith('https://colegio.example') for x in args):
        args[2:2]=['--cacert',str(cert/'fullchain.pem')]
    if args[0]=='curl' and any(str(x).startswith('https://panel.example') for x in args):
        args[2:2]=['--cacert',str(panel_cert)]
    return real(args,**kwargs)
safe.run=fixture_run
sys.path.insert(0,str(source.parent))
from test_instalador import fixture
report=fixture()
report['fecha_utc']='fixture'
public={'144.217.255.175'}
os.umask(0o077)  # Mismo entorno privado que el lanzador de Termius.
with patch.object(safe,'collect',return_value=report), patch.object(safe,'dns_addresses',return_value=public), patch.object(safe,'local_addresses',return_value=public):
    with patch.object(sys,'argv',['instalar-seguro.py','--plan-only']):
        assert safe.main()==0
    assert not any(safe.present(path) for path in safe.TARGETS)
    p=safe.plan()
baseline=p['protected']
op=safe.Operation()
try:
    safe.install(p,'fixture@example.org','administrador','Prueba "ü": $2026!',op)
except Exception:
    subprocess.run(['systemctl','status',safe.SERVICE,'--no-pager'])
    subprocess.run(['journalctl','-u',safe.SERVICE,'--no-pager','-n','40'])
    op.rollback()
    raise
assert op.state['status']=='instalado'
for root,dirs,files in os.walk(safe.APP):
    assert Path(root).stat().st_uid==0
    for name in files:
        assert (Path(root)/name).lstat().st_uid==0
assert safe.protected_hashes()==baseline
assert safe.panel_responses()==p['panel']
check_default_site()
assert real(['systemctl','is-active',safe.SERVICE]).strip()=='active'
archive,=safe.BACKUP.glob('*.tar.gz')
real(['sha256sum','--check',str(archive)+'.sha256'])
assert 'data/active.json' in real(['tar','-tzf',archive]).splitlines()
# Recorrer el flujo real por HTTPS en este sitio de prueba, incluida una restauración.
web='https://colegio.example'
client=['curl','-q','-fsS','--noproxy','*','--resolve','colegio.example:443:127.0.0.1','--cacert',cert/'fullchain.pem']
query={'id':str(uuid.uuid4()),'name':'Familia de prueba','role':'Estudiante','phone':'0000-0000',
       'email':'','level':'III Ciclo','message':'Consulta de la prueba de instalación','consent':True}
def submit(path,method,data,private=False):
    options=['-H','Origin: '+web,'-H','Content-Type: application/json','-X',method,'--data-binary','@-']
    if private: options+=auth+['-H','X-Colegio-Editor: 1']
    return json.loads(real(client+options+[web+path],input=json.dumps(data)))
auth=['-u','administrador:Prueba "ü": $2026!']  # Solo credencial ficticia de CI.
route='/api/admin/admissions'
assert submit('/api/admissions','POST',query)=={'id':query['id']}
assert json.loads(real(client+auth+[web+route]))['items'][0]['id']==query['id']
submit(route+'/'+query['id'],'PATCH',{'revision':1,'status':'en_contacto'},True)
real(['systemctl','restart',safe.SERVICE])
real(['systemctl','start','colegio-backup.service'])
saved=max(safe.BACKUP.glob('*.tar.gz'),key=lambda p:p.stat().st_mtime_ns)
with tempfile.TemporaryDirectory() as tmp,tarfile.open(saved) as tar:
    destination=Path(tmp)/'admissions.sqlite'
    destination.write_bytes(tar.extractfile('data/admissions.sqlite').read())
    with sqlite3.connect(destination) as db:
        assert db.execute('SELECT id,status FROM admissions').fetchall()==[(query['id'],'en_contacto')]
submit(route+'/'+query['id'],'DELETE',{'revision':2},True)
assert json.loads(real(client+auth+[web+route]))['total']==0
# Simular un fallo después de publicar: retirar únicamente recursos registrados.
op.rollback()
assert safe.protected_hashes()==baseline
assert not safe.LINK.exists() and not safe.VHOST.exists()
assert safe.DATA.is_dir() and safe.CONF.is_dir()
assert real(['systemctl','is-active','nginx']).strip()=='active'
check_default_site()
print('Instalación inicial, Node, systemd, HTTPS local, autenticación, copia y recuperación comprobados en VM aislada.')
