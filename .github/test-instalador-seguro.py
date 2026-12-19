"""Solo VM desechable de GitHub Actions; nunca ejecutar en el dedicado."""
import importlib.util
import os
from pathlib import Path
import subprocess
import sys

if os.environ.get('GITHUB_ACTIONS')!='true' or os.environ.get('CNM_INSTALLER_VM_TEST')!='1':
    raise SystemExit('Solo se permite en la VM de prueba de CI.')
source=Path('output/portable/colegio-portable/deploy/instalar-seguro.py').resolve()
spec=importlib.util.spec_from_file_location('safe',source);safe=importlib.util.module_from_spec(spec);spec.loader.exec_module(safe)
safe.validate_package()
safe.DOMAIN='colegio.example'
real=safe.run
cert=Path('/etc/letsencrypt/live/colegio-nuevo-mundo')
def fixture_run(args,**kwargs):
    args=[str(x) for x in args]
    if args[0]=='certbot' and args[1]=='certonly':
        cert.mkdir(parents=True)
        real(['openssl','req','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=colegio.example','-addext','subjectAltName=DNS:colegio.example','-keyout',cert/'privkey.pem','-out',cert/'fullchain.pem'])
        return ''
    if args[0]=='certbot' and args[1]=='delete':return ''
    if args[0]=='curl' and any(str(x).startswith('https://colegio.example') for x in args):
        args[1:1]=['--cacert',str(cert/'fullchain.pem')]
    return real(args,**kwargs)
safe.run=fixture_run
baseline=safe.protected_hashes()
p={'port':14874,'domain':safe.DOMAIN,'nginx_gid':__import__('pwd').getpwnam('www-data').pw_gid,
   'runtime':__import__('json').loads((source.parent/'runtime.json').read_text()),'protected':baseline,'report_date':'fixture'}
op=safe.Operation()
try:
    safe.install(p,'fixture@example.org','administrador','Prueba segura 2026!',op)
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
assert real(['systemctl','is-active',safe.SERVICE]).strip()=='active'
assert list(safe.BACKUP.glob('*.tar.gz'))
# Simular un fallo después de publicar: retirar únicamente recursos registrados.
op.rollback()
assert safe.protected_hashes()==baseline
assert not safe.LINK.exists() and not safe.VHOST.exists()
assert safe.DATA.is_dir() and safe.CONF.is_dir()
assert real(['systemctl','is-active','nginx']).strip()=='active'
print('Instalación inicial, Node, systemd, HTTPS local, autenticación, copia y recuperación comprobados en VM aislada.')
