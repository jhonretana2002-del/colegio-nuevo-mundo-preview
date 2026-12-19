"""Pruebas del plan sin ejecutar cambios del host."""
import importlib.util
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'infra/diagnostico'))
# fcntl solo existe en Linux. Este conjunto corre en CI Linux.
spec=importlib.util.spec_from_file_location('safe_installer',Path(__file__).with_name('instalar-seguro.py'))
installer=importlib.util.module_from_spec(spec);spec.loader.exec_module(installer)


def fixture():
    return {'sistema':{'distribucion':{'ID':'ubuntu','VERSION_ID':'22.04'}},
            'servicios':{'items':[{'unidad':'nginx.service','estado':'active'}]},
            'diagnostico_profundo':{'systemd_presente':True,'nginx_validacion':{'status':'ok'},
              'medicion':{'memoria_disponible_minima_bytes':10*1024**3,'cpu_media_porcentaje':25},
              'almacenamiento_por_ruta':[{'ruta':'/opt','status':'ok','disponible_para_usuario_bytes':10*1024**3}]},
            'red_y_reservas':{'ufw':{'status':'ok','activo':True},'pterodactyl_asignaciones':{'status':'ok'},
              'candidatos_loopback_14874_14900':[14874],'dominio':{'coincidencias_server_name_exactas':[]}}}


class InstallerTests(unittest.TestCase):
    def test_ready_plan(self):
        self.assertEqual(installer.gate(fixture(),{'192.0.2.1'},{'192.0.2.1'}),[])
    def test_wrong_dns_cannot_apply(self):
        self.assertTrue(installer.gate(fixture(),{'192.0.2.2'},{'192.0.2.1'}))
    def test_partial_reservations_or_ufw_block(self):
        for key in ('ufw','pterodactyl_asignaciones'):
            report=fixture();report['red_y_reservas'][key]['status']='sin_acceso_o_error'
            self.assertTrue(installer.gate(report,{'192.0.2.1'},{'192.0.2.1'}))
    def test_no_free_port_blocks(self):
        report=fixture();report['red_y_reservas']['candidatos_loopback_14874_14900']=None
        self.assertTrue(installer.gate(report,{'192.0.2.1'},{'192.0.2.1'}))
    def test_resources_unknown_or_tight_block(self):
        for memory in [None,1024**3]:
            report=fixture();report['diagnostico_profundo']['medicion']['memoria_disponible_minima_bytes']=memory
            self.assertTrue(installer.gate(report,{'192.0.2.1'},{'192.0.2.1'}))
    def test_ipv6_and_existing_domain_need_explicit_integration(self):
        self.assertTrue(installer.gate(fixture(),{'2001:db8::1'},{'2001:db8::1'}))
        report=fixture();report['red_y_reservas']['dominio']['coincidencias_server_name_exactas']=['existing.conf']
        self.assertTrue(installer.gate(report,{'192.0.2.1'},{'192.0.2.1'}))
    def test_service_scope(self):
        unit=installer.unit_text('/opt/node/bin/node')
        for item in ['User=colegio-nm','MemoryMax=512M','CPUQuota=50%','NoNewPrivileges=true','ProtectSystem=strict']:
            self.assertIn(item,unit)
        self.assertNotIn('docker',unit)


if __name__=='__main__':unittest.main()
