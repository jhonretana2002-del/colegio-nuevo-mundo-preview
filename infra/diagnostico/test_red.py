from pathlib import Path
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import red
import diagnostico as audit
from profundo import evaluate_report


class NetworkTests(unittest.TestCase):
    def test_ufw_rules_ipv6_ranges_profiles_and_comments(self):
        rules = red.parse_ufw('''Status: active
Default: deny (incoming), allow (outgoing), disabled (routed)
To                         Action      From
--                         ------      ----
22/tcp                     LIMIT IN    Anywhere # private-secret
25560:25580/tcp             ALLOW IN    10.0.0.0/8
Nginx Full                 ALLOW IN    Anywhere
443/tcp (v6)               ALLOW IN    Anywhere (v6)
80/tcp                     DENY OUT    Anywhere
''')
        self.assertEqual(rules['status'], 'ok')
        self.assertTrue(rules['activo'])
        self.assertEqual(len(rules['reglas']), 5)
        self.assertEqual(rules['reglas'][3]['familia'], 'IPv6')
        self.assertEqual(rules['reglas'][4]['direccion'], 'OUT')
        self.assertNotIn('private-secret', str(rules))

    def test_ufw_inactive_unknown_and_unparsed_are_distinct(self):
        self.assertFalse(red.parse_ufw('Status: inactive')['activo'])
        self.assertIsNone(red.parse_ufw('Permission denied')['activo'])
        self.assertEqual(red.parse_ufw('Status: active\n443 ALLOW IN Anywhere')['status'], 'formato_parcial')

    def test_allocations_disabled_never_queries_database(self):
        with patch('red.mariadb_read') as query:
            self.assertEqual(red.local_allocations(None)['status'], 'no_solicitado')
            query.assert_not_called()

    def test_local_allocations_includes_assigned_and_unassigned_all_nodes(self):
        calls = []
        def command(args, **kwargs):
            calls.append((args, kwargs))
            return {'status': 'ok', 'data': 'panel_db\n' if len(calls) == 1 else '1\t1\t192.0.2.1\t25565\t10\n2\t2\t::1\t14874\t0\n'}
        result = red.local_allocations(command, True)
        self.assertEqual(result['status'], 'ok')
        self.assertEqual(result['total'], 2)
        self.assertEqual(result['asignadas'], 1)
        self.assertEqual(result['sin_asignar'], 1)
        self.assertEqual(result['nodos_incluidos'], [1, 2])
        for args, options in calls:
            self.assertEqual(args[:3], ['mariadb', '--no-defaults', '--protocol=socket'])
            self.assertIn('--skip-password', args)
            self.assertTrue(options['clean_env'])
            sql = args[-1]
            self.assertTrue(sql.startswith('START TRANSACTION READ ONLY;'))
            self.assertTrue(sql.endswith('ROLLBACK;'))
            self.assertNotRegex(sql, r'\b(?:INSERT|UPDATE|DELETE|CREATE|GRANT|DROP|ALTER)\b')
            self.assertNotIn('notes', sql)

    def test_discovery_ambiguous_or_unsafe_never_constructs_query(self):
        for answer in ['', 'panel1\npanel2\n', 'panel`;DROP DATABASE panel;--']:
            with patch('red.mariadb_read', return_value={'status': 'ok', 'data': answer}) as query:
                self.assertEqual(red.local_allocations(None, True)['status'], 'base_no_identificada')
                self.assertEqual(query.call_count, 1)

    def test_denied_database_is_unknown_rather_than_no_reservations(self):
        with patch('red.mariadb_read', return_value={'status': 'sin_acceso_o_error', 'data': ''}):
            self.assertEqual(red.local_allocations(None, True)['status'], 'sin_acceso_o_error')

    def test_malformed_allocations_not_silently_accepted(self):
        for text in ['1\t1\t192.0.2.1\t70000\t0', '1\t1\tnot-an-ip\t25565\t0', 'incomplete',
                     '1\t1\t::1\t25565\t0\n1\t1\t::1\t25566\t0']:
            with self.assertRaises(ValueError):
                red.allocation_rows(text)

    def test_partial_query_never_produces_free_port(self):
        def command(args, **kwargs):
            return {'status': 'no_disponible', 'data': ''}
        result = red.collect_network(command, {'status': 'ok', 'items': []}, True)
        self.assertIsNone(result['candidatos_loopback_14874_14900'])
        self.assertEqual(result['ufw']['status'], 'no_disponible')

    def test_candidates_exclude_tcp_udp_and_unassigned_reservations(self):
        def command(args, **kwargs):
            if args[0] == 'getent':
                return {'status': 'ok', 'data': '192.0.2.1 STREAM colegio.example\n192.0.2.1 DGRAM colegio.example'}
            return {'status': 'ok', 'data': 'Status: active'}
        with patch('red.local_allocations', return_value={'status': 'ok', 'items': [{'puerto': 14874}]}):
            result = red.collect_network(command, {'status': 'ok', 'items': [{'puerto': 14875, 'protocolo': 'udp'}]}, True, 'colegio.example')
        self.assertEqual(result['candidatos_loopback_14874_14900'][0], 14876)
        self.assertEqual(result['dominio']['direcciones_observadas'], ['192.0.2.1'])

    def test_database_metadata_never_exports_unlisted_values(self):
        calls = []
        def command(args, **kwargs):
            calls.append(args[-1])
            return {'status': 'ok', 'data': 'version\t10.6.0\nport\t3306\nsocket\t/run/mysqld/mysqld.sock\nThreads_connected\t6\npassword\tsecret\n'}
        result = red.database_inventory(command, {}, True)
        self.assertEqual(result['status'], 'ok')
        self.assertEqual(result['variables_permitidas']['port'], '3306')
        self.assertEqual(result['estado_instantaneo']['threads_connected'], '6')
        self.assertNotIn('secret', str(result))
        self.assertNotIn('password', calls[0])

    def test_empty_database_metadata_is_partial_not_success(self):
        def command(args, **kwargs):
            return {'status': 'ok', 'data': ''}
        self.assertEqual(red.database_inventory(command, {}, True)['status'], 'metadatos_parciales')

    def test_clean_environment_drops_inherited_credentials(self):
        response = SimpleNamespace(returncode=0, stdout='', stderr='')
        with patch.object(audit.shutil, 'which', return_value='/usr/bin/mariadb'), \
                patch.object(audit.subprocess, 'run', return_value=response) as run:
            audit.command(['mariadb', '--version'], clean_env=True)
        self.assertEqual(set(run.call_args.kwargs['env']), {'PATH', 'LC_ALL'})

    def test_successful_reservations_do_not_authorize_installation(self):
        from test_profundo import base_report
        report = base_report()
        report['red_y_reservas'] = {'pterodactyl_asignaciones': {'status': 'ok', 'total': 2}, 'ufw': {'status': 'ok'}}
        result = evaluate_report(report)
        self.assertFalse(result['autoriza_instalacion'])
        codes = {row['codigo'] for row in result['hallazgos']}
        self.assertIn('asignaciones_leidas', codes)
        self.assertNotIn('asignaciones_pterodactyl', codes)


if __name__ == '__main__':
    unittest.main()
