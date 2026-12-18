import importlib.util
import json
from pathlib import Path
import threading
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen

sys.path.insert(0, str(Path(__file__).parent))
spec = importlib.util.spec_from_file_location('diagnostico', Path(__file__).with_name('diagnostico.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class DiagnosticTests(unittest.TestCase):
    def test_termius_mode_saves_reports_without_opening_http(self):
        report = {key: {} for key in ['sistema', 'recursos', 'puertos', 'servicios', 'paquetes_instalados',
                                     'docker', 'web', 'plan_para_instalador', 'alcance']}
        report['fecha_utc'] = '2026-12-17'
        with tempfile.TemporaryDirectory() as folder:
            destination = str(Path(folder) / 'informe')
            argv = ['diagnostico.py', '--serve', '--no-serve', '--output', destination]
            with patch.object(sys, 'argv', argv), patch.object(audit.platform, 'system', return_value='Linux'), \
                    patch.object(audit, 'collect', return_value=report), \
                    patch.object(audit, 'ThreadingHTTPServer') as server, patch('builtins.print'):
                self.assertEqual(audit.main(), 0)
            server.assert_not_called()
            for filename in ['informe.html', 'informe.json', 'resumen.md']:
                self.assertTrue((Path(destination) / filename).is_file())
            self.assertIsNone(json.loads((Path(destination) / 'informe.json').read_text())['alcance']['puerto_temporal_loopback'])

    def test_ipv4_ipv6_udp_and_program_names(self):
        rows = audit.parse_sockets('''tcp LISTEN 0 511 0.0.0.0:443 0.0.0.0:* users:(("nginx",pid=123,fd=5))
tcp LISTEN 0 128 [::]:25565 [::]:* users:(("java",pid=77,fd=1))
udp UNCONN 0 0 127.0.0.1:19132 0.0.0.0:*
incomplete
''')
        self.assertEqual([row['puerto'] for row in rows], [443, 25565, 19132])
        self.assertEqual(rows[1]['direccion'], '::')
        self.assertEqual(rows[0]['procesos'], ['nginx'])
        self.assertEqual(rows[2]['protocolo'], 'udp')

    def test_proxy_credentials_path_and_query_are_not_reported(self):
        self.assertEqual(audit.sanitized_proxy('https://user:secret@example.org:8443/private?token=secret'),
                         'https://example.org:8443')
        self.assertNotIn('secret', audit.sanitized_proxy('http://user:secret@[::1]:3000/path'))
        self.assertIn('variable', audit.sanitized_proxy('http://$backend'))

    def test_no_environment_dump_when_command_unavailable(self):
        with patch.object(audit.shutil, 'which', return_value=None), patch.object(audit.subprocess, 'run') as run:
            self.assertEqual(audit.command(['docker', 'ps'])['status'], 'no_disponible')
            run.assert_not_called()

    def test_incomplete_memory_is_not_invented(self):
        memory = audit.parse_memory('MemTotal: 1024 kB\nSwapFree: 0 kB\n')
        self.assertEqual(memory['total_bytes'], 1024 * 1024)
        self.assertIsNone(memory['disponible_bytes'])
        self.assertEqual(memory['swap_libre_bytes'], 0)

    def test_denied_files_are_unknown_rather_than_absent(self):
        with patch.object(Path, 'is_file', side_effect=PermissionError()):
            self.assertIsNone(audit.probe('/private/config.yml', 'file'))

    def test_html_escapes_server_supplied_strings(self):
        report = {key: {} for key in ['sistema', 'recursos', 'puertos', 'servicios', 'paquetes_instalados',
                                     'docker', 'web', 'plan_para_instalador', 'alcance']}
        report['fecha_utc'] = '2026-12-16'
        report['sistema'] = {'texto': '<script>unsafe()</script>'}
        page = audit.report_html(report).decode()
        self.assertNotIn('<script>', page)
        self.assertIn('&lt;script&gt;', page)

    def test_report_server_requires_token_and_does_not_serve_files(self):
        server = audit.ThreadingHTTPServer(('127.0.0.1', 0), audit.ReportHandler)
        server.token = 'test-token'
        server.html = b'<p>test report</p>'
        server.json = json.dumps({'test': True}).encode()
        server.summary = b'# Resumen privado'
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        base = 'http://127.0.0.1:' + str(server.server_port)
        try:
            with urlopen(base + '/test-token/') as result:
                self.assertEqual(result.headers['Cache-Control'], 'no-store')
                self.assertIn("frame-ancestors 'none'", result.headers['Content-Security-Policy'])
            with urlopen(base + '/test-token/informe.json') as result:
                self.assertTrue(json.load(result)['test'])
            with urlopen(base + '/test-token/resumen.md') as result:
                self.assertEqual(result.headers['Content-Type'], 'text/plain; charset=utf-8')
                self.assertEqual(result.read(), b'# Resumen privado')
            for path in ['/', '/wrong/', '/test-token/../../etc/passwd', '/test-token/.env']:
                with self.assertRaises(HTTPError) as error:
                    urlopen(base + path)
                self.assertEqual(error.exception.code, 404)
        finally:
            server.shutdown()
            server.server_close()
            worker.join(timeout=3)


if __name__ == '__main__':
    unittest.main()
