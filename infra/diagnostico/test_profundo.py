import copy
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import profundo as deep
import diagnostico as audit


def base_report():
    return {'fecha_utc': '2026-12-16',
            'sistema': {'privilegios_root': True, 'distribucion': {'ID': 'ubuntu', 'VERSION_ID': '24.04'}},
            'recursos': {'memoria': {'total_bytes': 64 * deep.GIB}},
            'puertos': {'status': 'ok'}, 'servicios': {'status': 'ok'},
            'docker': {'contenedores': {'status': 'ok'}, 'limites': {'status': 'no_aplica'}},
            'web': {'compatible_so_instalador_actual': True},
            'diagnostico_profundo': {
                'systemd_presente': True, 'nginx_validacion': {'status': 'ok'},
                'eventos_kernel': {'coincidencias_por_linea': {}},
                'almacenamiento_por_ruta': [{'ruta': '/opt', 'status': 'ok', 'sistema_archivos_id': '1',
                                            'total_bytes': 100 * deep.GIB,
                                            'disponible_para_usuario_bytes': 50 * deep.GIB,
                                            'inodos_total': 1000, 'inodos_disponibles': 500, 'montaje': {}}],
                'medicion': {'memoria_disponible_minima_bytes': 32 * deep.GIB,
                             'cpu_media_porcentaje': 20, 'cpu_espera_io_media_porcentaje': 1,
                             'cpu_steal_media_porcentaje': 0, 'nucleo_maximo_porcentaje': 60,
                             'variacion_vm_paginas_o_eventos': {}, 'muestras': []}}}


class DeepDiagnosticTests(unittest.TestCase):
    def codes(self, report):
        return {row['codigo'] for row in deep.evaluate_report(report)['hallazgos']}

    def test_cpu_does_not_double_count_guest_and_separates_iowait(self):
        before = deep.parse_cpu('cpu 100 0 0 100 0 0 0 0 50 0\ncpu0 100 0 0 100 0 0 0 0 50 0')
        after = deep.parse_cpu('cpu 130 0 0 150 20 0 0 0 80 0\ncpu0 130 0 0 150 20 0 0 0 80 0')
        values = deep.cpu_delta(before, after)
        self.assertEqual(values['cpu']['ocupacion_porcentaje'], 30)
        self.assertEqual(values['cpu']['espera_io_porcentaje'], 20)
        self.assertEqual(values['cpu0'], values['cpu'])

    def test_cpu_reset_or_invalid_rows_are_not_reported_as_idle(self):
        self.assertEqual(deep.parse_cpu('cpu invalid values here 0'), {})
        self.assertEqual(deep.cpu_delta({'cpu': [10] * 8}, {'cpu': [9] * 8}), {})
        self.assertEqual(deep.cpu_delta({'cpu': [10] * 8}, {'cpu': [10] * 8}), {})

    def test_disk_rates_and_counter_reset(self):
        a = deep.parse_diskstats('8 0 sda 10 0 20 0 30 0 40 0 0 100 0\n7 0 loop0 1 0 1 0 1 0 1 0 0 1 0')
        b = deep.parse_diskstats('8 0 sda 12 0 24 0 33 0 46 0 0 1100 0')
        values = deep.disk_delta(a, b, 2)[0]
        self.assertNotIn('loop0', a)
        self.assertEqual(values['lectura_bytes_por_segundo'], 1024)
        self.assertEqual(values['escritura_bytes_por_segundo'], 1536)
        self.assertEqual(values['tiempo_io_porcentaje_aproximado'], 50)
        self.assertEqual(deep.disk_delta(b, a, 2)[0]['status'], 'contador_reiniciado')

    def test_network_rates_and_errors(self):
        a = deep.parse_network('eth0: 100 1 2 3 0 0 0 0 200 1 4 5 0 0 0 0')
        b = deep.parse_network('eth0: 300 1 3 4 0 0 0 0 600 1 6 8 0 0 0 0')
        row = deep.network_delta(a, b, 2)[0]
        self.assertEqual(row['recepcion_bytes_por_segundo'], 100)
        self.assertEqual(row['envio_bytes_por_segundo'], 200)
        self.assertEqual(row['errores'], 3)
        self.assertEqual(row['descartados'], 4)
        self.assertEqual(deep.network_delta(b, a, 2)[0]['status'], 'contador_reiniciado')

    def test_mount_options_and_sources_are_never_copied(self):
        mounts = deep.parse_mounts(r'24 1 8:1 / /var\040lib ro,password=secret - ext4 secret-host rw,token=secret')
        self.assertEqual(mounts[0]['punto_montaje'], '/var lib')
        self.assertTrue(mounts[0]['solo_lectura'])
        self.assertNotIn('secret', str(mounts))

    def test_pressure_missing_and_bad_values(self):
        values = deep.parse_pressure('some avg10=2.30 avg60=1.00 total=555\nfull avg10=bad avg60=-1')
        self.assertEqual(values['valores']['some']['avg10'], 2.3)
        self.assertEqual(values['valores']['full'], {})
        self.assertEqual(deep.parse_pressure('')['status'], 'no_disponible')

    def test_sampling_uses_actual_elapsed_time_and_minimum_ram(self):
        a = {'cpu': {'cpu': [0, 0, 0, 0, 0, 0, 0, 0], 'cpu0': [0] * 8},
             'memoria': {'MemAvailable': 32 * deep.GIB}, 'vm': {'pswpout': 1},
             'discos': {}, 'red': {}, 'presion': {}}
        b = copy.deepcopy(a)
        b['cpu'] = {'cpu': [20, 0, 0, 80, 0, 0, 0, 0], 'cpu0': [20, 0, 0, 80, 0, 0, 0, 0]}
        b['memoria']['MemAvailable'] = 30 * deep.GIB
        b['vm']['pswpout'] = 4
        with patch.object(deep, 'snapshot', side_effect=[a, b]), patch.object(deep.time, 'monotonic', side_effect=[10, 12]), patch.object(deep.time, 'sleep'):
            result = deep.sample_resources(lambda _: '', 2, 1)
        self.assertEqual(result['duracion_real_segundos'], 2)
        self.assertEqual(result['cpu_media_porcentaje'], 20)
        self.assertEqual(result['memoria_disponible_minima_bytes'], 30 * deep.GIB)
        self.assertEqual(result['variacion_vm_paginas_o_eventos']['pswpout'], 3)

    def test_zero_duration_does_not_fabricate_cpu(self):
        with patch.object(deep.time, 'sleep') as sleep:
            result = deep.sample_resources(lambda _: '', 0, 5)
        self.assertIsNone(result['cpu_media_porcentaje'])
        self.assertIsNone(result['memoria_disponible_minima_bytes'])
        self.assertEqual(result['status'], 'parcial_sin_cpu')
        sleep.assert_not_called()

    def test_plenty_of_memory_never_authorizes_installation(self):
        report = base_report()
        result = deep.evaluate_report(report)
        self.assertFalse(result['autoriza_instalacion'])
        self.assertEqual(result['estado'], 'faltan_verificaciones')
        self.assertIn('asignaciones_pterodactyl', self.codes(report))
        self.assertIn('hora_pico', self.codes(report))
        self.assertNotIn('ram_minima', self.codes(report))

    def test_memory_low_unknown_and_hot_core(self):
        report = base_report()
        sample = report['diagnostico_profundo']['medicion']
        sample['memoria_disponible_minima_bytes'] = 100 * 1024**2
        sample['nucleo_maximo_porcentaje'] = 100
        self.assertIn('ram_minima', self.codes(report))
        self.assertIn('nucleo_alto', self.codes(report))
        sample['memoria_disponible_minima_bytes'] = None
        self.assertIn('ram_desconocida', self.codes(report))

    def test_shared_filesystem_not_counted_as_multiple_problems(self):
        report = base_report()
        item = report['diagnostico_profundo']['almacenamiento_por_ruta'][0]
        item['disponible_para_usuario_bytes'] = deep.GIB
        report['diagnostico_profundo']['almacenamiento_por_ruta'].append(dict(item, ruta='/var'))
        findings = deep.evaluate_report(report)['hallazgos']
        self.assertEqual(sum(row['codigo'] == 'espacio_bajo' for row in findings), 1)

    def test_io_pressure_oom_and_unreadable_storage_require_review(self):
        report = base_report()
        sample = report['diagnostico_profundo']['medicion']
        sample['muestras'] = [{'presion': {'io': {'valores': {'full': {'avg10': 8}}}}}]
        sample['variacion_vm_paginas_o_eventos'] = {'oom_kill': 1}
        report['diagnostico_profundo']['almacenamiento_por_ruta'] = [{'ruta': '/opt', 'status': 'sin_acceso_o_no_disponible'}]
        self.assertTrue({'presion_io', 'oom_durante_muestra', 'disco_desconocido'} <= self.codes(report))
        self.assertEqual(deep.evaluate_report(report)['estado'], 'requiere_atencion')

    def test_missing_access_never_means_services_absent(self):
        report = base_report()
        report['sistema']['privilegios_root'] = False
        report['puertos']['status'] = 'sin_acceso_o_error'
        report['diagnostico_profundo']['nginx_validacion']['status'] = 'sin_acceso_o_error'
        self.assertTrue({'permisos', 'puertos_incompletos', 'nginx_validacion'} <= self.codes(report))

    def test_collect_keeps_only_kernel_counts_and_firewall_policies(self):
        calls = []
        def command(args, *pos, **kwargs):
            calls.append(args)
            data = ''
            if args[0] == 'journalctl':
                data = 'Out of memory secret-player-information\nordinary secret-token\nI/O error on disk'
            if args == ['iptables', '-S']:
                data = '-P INPUT DROP\n-A INPUT -m comment --comment secret-key -j ACCEPT'
            return {'status': 'ok', 'data': data}
        with patch.object(deep, 'storage_inventory', return_value=[]), patch.object(deep, 'sample_resources', return_value={}):
            result = deep.collect_deep(command, lambda _: '')
        self.assertEqual(result['eventos_kernel']['coincidencias_por_linea']['memoria_oom'], 1)
        self.assertNotIn('secret', str(result))
        self.assertEqual(result['firewall']['politicas_filtrado_ipv4'], ['-P INPUT DROP'])
        self.assertNotIn('restart', str(calls))
        self.assertNotIn('install', str(calls))

    def test_summary_and_findings_escape_server_text_in_html(self):
        report = base_report()
        report['evaluacion'] = deep.evaluate_report(report)
        report['evaluacion']['hallazgos'][0]['titulo'] = '<script>alert(1)</script>'
        page = audit.report_html(report).decode()
        self.assertIn('&lt;script&gt;', page)
        self.assertNotIn('<script>', page)
        self.assertIn('resumen.md', page)
        summary = audit.summary_markdown(report).decode()
        self.assertIn('32.00 GiB', summary)
        self.assertIn('No autoriza', summary)


if __name__ == '__main__':
    unittest.main()
