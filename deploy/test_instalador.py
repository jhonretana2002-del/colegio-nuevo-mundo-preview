"""Pruebas del plan sin ejecutar cambios del host."""
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'infra/diagnostico'))
# fcntl solo existe en Linux. Este conjunto corre en CI Linux.
spec=importlib.util.spec_from_file_location('safe_installer',Path(__file__).with_name('instalar-seguro.py'))
installer=importlib.util.module_from_spec(spec);spec.loader.exec_module(installer)


def fixture():
    return {'sistema':{'distribucion':{'ID':'ubuntu','VERSION_ID':'22.04'}},
            'servicios':{'items':[{'unidad':'nginx.service','estado':'active'}]},
            'diagnostico_profundo':{'systemd_presente':True,'nginx_validacion':{'status':'ok'},
              'medicion':{'memoria_disponible_minima_bytes':10*1024**3,'cpu_media_porcentaje':25},
              'almacenamiento_por_ruta':[{'ruta':str(p),'status':'ok','montaje':{'solo_lectura':False},
                'disponible_para_usuario_bytes':10*1024**3} for p in ('/opt','/var','/tmp',installer.DATA,installer.BACKUP)]},
            'red_y_reservas':{'ufw':{'status':'ok','activo':True,'reglas':[{'familia':'IPv4','direccion':'IN',
                'destino':'80,443/tcp','accion':'ALLOW','origen':'Anywhere'}]},'pterodactyl_asignaciones':{'status':'ok'},
              'candidatos_loopback_14874_14900':[14874],'dominio':{'coincidencias_server_name_exactas':[]}}}


class InstallerTests(unittest.TestCase):
    def test_ready_plan(self):
        self.assertEqual(installer.gate(fixture(),{'144.217.255.175'},{'144.217.255.175'}),[])
    def test_private_dns_or_missing_disk_stops(self):
        self.assertTrue(installer.gate(fixture(),{'127.0.0.1'},{'127.0.0.1'}))
        report=fixture()
        report['diagnostico_profundo']['almacenamiento_por_ruta'].pop()
        self.assertTrue(installer.gate(report,{'144.217.255.175'},{'144.217.255.175'}))
    def test_ufw_requires_web_access_in_rule_order(self):
        ufw=fixture()['red_y_reservas']['ufw']
        allow=ufw['reglas'][0]
        deny=dict(allow,destino='443/tcp',accion='DENY')
        ufw['reglas']=[deny,allow]
        self.assertEqual(installer.unconfirmed_web_ports(ufw),[443])
        ufw['reglas']=[allow,deny]
        self.assertEqual(installer.unconfirmed_web_ports(ufw),[])
        for change in [dict(direccion='OUT'),dict(origen='10.0.0.1'),dict(destino='80,443/udp'),dict(familia='IPv6')]:
            ufw['reglas']=[dict(allow,**change)]
            self.assertEqual(installer.unconfirmed_web_ports(ufw),[80,443])
        ufw['reglas']=[dict(allow,destino='Nginx Full')]
        with patch.object(installer,'run',return_value='Profile: Nginx Full\nPorts:\n  80,443/tcp\n'):
            self.assertEqual(installer.unconfirmed_web_ports(ufw),[])
    def test_wrong_dns_cannot_apply(self):
        self.assertTrue(installer.gate(fixture(),{'8.8.8.8'},{'144.217.255.175'}))
    def test_partial_reservations_or_ufw_block(self):
        for key in ('ufw','pterodactyl_asignaciones'):
            report=fixture();report['red_y_reservas'][key]['status']='sin_acceso_o_error'
            self.assertTrue(installer.gate(report,{'144.217.255.175'},{'144.217.255.175'}))
    def test_no_free_port_blocks(self):
        report=fixture();report['red_y_reservas']['candidatos_loopback_14874_14900']=None
        self.assertTrue(installer.gate(report,{'144.217.255.175'},{'144.217.255.175'}))
    def test_resources_unknown_or_tight_block(self):
        for memory in [None,1024**3]:
            report=fixture();report['diagnostico_profundo']['medicion']['memoria_disponible_minima_bytes']=memory
            self.assertTrue(installer.gate(report,{'144.217.255.175'},{'144.217.255.175'}))
    def test_ipv6_and_existing_domain_need_explicit_integration(self):
        self.assertTrue(installer.gate(fixture(),{'2001:db8::1'},{'2001:db8::1'}))
        report=fixture();report['red_y_reservas']['dominio']['coincidencias_server_name_exactas']=['existing.conf']
        self.assertTrue(installer.gate(report,{'144.217.255.175'},{'144.217.255.175'}))
    def test_service_scope(self):
        unit=installer.unit_text('/opt/node/bin/node')
        for item in ['User=colegio-nm','MemoryMax=512M','CPUQuota=50%','NoNewPrivileges=true','ProtectSystem=strict']:
            self.assertIn(item,unit)
        self.assertNotIn('docker',unit)


if __name__=='__main__':unittest.main()
