import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer, get as httpGet } from 'node:http';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createPrivateServer, privateConfig, servePrivateStatic } from './private-server.mjs';

const config = { pool: {}, origin: 'https://admin.example.test', csrfSecret: 'a'.repeat(32), mfaKey: 'b'.repeat(64), mediaRoot: path.resolve('uploads'), loginGate: async () => true };

test('servidor privado exige secretos, HTTPS y carpeta absoluta', () => {
  assert.throws(() => privateConfig({}), /Falta configuración/);
  assert.throws(() => privateConfig({ PUBLIC_ORIGIN: 'http://local', CSRF_SECRET: 'a'.repeat(32), MFA_ENCRYPTION_KEY: 'b'.repeat(64), LOGIN_LIMIT_SECRET: 'c'.repeat(32), MEDIA_ROOT: path.resolve('uploads'), PREVIEW_ROOT: path.join(tmpdir(), 'cnm-private-preview') }), /HTTPS/);
  assert.equal(privateConfig({ PUBLIC_ORIGIN: 'https://admin.example.test', CSRF_SECRET: 'a'.repeat(32), MFA_ENCRYPTION_KEY: 'b'.repeat(64), LOGIN_LIMIT_SECRET: 'c'.repeat(32), MEDIA_ROOT: path.resolve('uploads'), PREVIEW_ROOT: path.join(tmpdir(), 'cnm-private-preview'), PORT: '4899' }).port, 4899);
  assert.throws(() => privateConfig({ PUBLIC_ORIGIN: 'https://admin.example.test', CSRF_SECRET: 'a'.repeat(32), MFA_ENCRYPTION_KEY: 'b'.repeat(64), LOGIN_LIMIT_SECRET: 'c'.repeat(32), MEDIA_ROOT: path.resolve('uploads'), PREVIEW_ROOT: path.resolve('previews') }), /fuera del repositorio/);
  assert.throws(() => privateConfig({ PUBLIC_ORIGIN: 'https://admin.example.test', CSRF_SECRET: 'a'.repeat(32), MFA_ENCRYPTION_KEY: 'b'.repeat(64), LOGIN_LIMIT_SECRET: 'c'.repeat(32), MEDIA_ROOT: path.resolve('uploads'), PREVIEW_ROOT: path.join(tmpdir(), 'cnm-private-preview'), FFMPEG_PATH: 'ffmpeg' }), /FFMPEG_PATH/);
  const releaseEnv = { PUBLIC_ORIGIN: 'https://admin.example.test', CSRF_SECRET: 'a'.repeat(32), MFA_ENCRYPTION_KEY: 'b'.repeat(64), LOGIN_LIMIT_SECRET: 'c'.repeat(32), MEDIA_ROOT: path.resolve('uploads'), PREVIEW_ROOT: path.join(tmpdir(), 'cnm-private-preview') };
  assert.throws(() => privateConfig({ ...releaseEnv, RELEASE_ROOT: path.join(tmpdir(), 'cnm-private-releases') }), /PUBLIC_SITE_URL/);
  assert.equal(privateConfig({ ...releaseEnv, RELEASE_ROOT: path.join(tmpdir(), 'cnm-private-releases'), PUBLIC_SITE_URL: 'https://colegio.example/' }).releaseRoot, path.join(tmpdir(), 'cnm-private-releases'));
  assert.throws(() => privateConfig({ ...releaseEnv, RELEASE_ROOT: releaseEnv.PREVIEW_ROOT, PUBLIC_SITE_URL: 'https://colegio.example/' }), /RELEASE_ROOT/);
  assert.throws(() => privateConfig({ ...releaseEnv, RELEASE_ROOT: path.resolve('releases'), PUBLIC_SITE_URL: 'https://colegio.example/' }), /RELEASE_ROOT/);
});

test('sirve solo archivos necesarios del panel y respeta rangos de video', async () => {
  const server = createPrivateServer(config);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const admin = await fetch(`${base}/admin/`);
    assert.equal(admin.status, 200);
    assert.match(await admin.text(), /Gestión de contenidos/);
    assert.equal((await fetch(`${base}/admin/gestion.js`)).status, 200);
    assert.equal((await fetch(`${base}/lib/content-policy.mjs`)).status, 200);
    assert.equal((await fetch(`${base}/backend/.env.example`)).status, 404);
    assert.equal((await fetch(`${base}/contenido/colegio.json`)).status, 404);
    const malformed = await new Promise((resolve, reject) => {
      const request = httpGet({ hostname: '127.0.0.1', port: server.address().port, path: 'http://[' }, response => {
        response.resume(); resolve(response.statusCode);
      });
      request.on('error', reject);
    });
    assert.equal(malformed, 400);
    assert.equal((await fetch(`${base}/admin/gestion.js`)).status, 200);
    const lumiImage = await fetch(`${base}/colegio-nuevo-mundo-preview/assets/mundito-saludo-4frames.png`);
    assert.equal(lumiImage.status, 200);
    assert.equal(lumiImage.headers.get('content-type'), 'image/png');
    assert.ok((await lumiImage.arrayBuffer()).byteLength > 0);
    assert.equal((await fetch(`${base}/api/auth/me`)).status, 401);
    const video = await fetch(`${base}/colegio-nuevo-mundo-preview/assets/portada/portada-optimizada.mp4`, { headers: { range: 'bytes=0-15' } });
    assert.equal(video.status, 206);
    assert.equal((await video.arrayBuffer()).byteLength, 16);
    assert.match(video.headers.get('content-range'), /^bytes 0-15\//);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('rechaza un recurso permitido cuando un enlace sale de la carpeta del proyecto', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-static-root-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const siteRoot = path.join(folder, 'site');
  const external = path.join(folder, 'external');
  await mkdir(siteRoot);
  await mkdir(external);
  await writeFile(path.join(external, 'gestion.js'), 'contenido fuera del proyecto');
  await symlink(external, path.join(siteRoot, 'admin'), 'junction');
  const server = createServer((req, res) => servePrivateStatic(req, res, siteRoot));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/admin/gestion.js`;
  assert.equal((await fetch(url)).status, 404);
  await rm(path.join(siteRoot, 'admin'));
  await mkdir(path.join(siteRoot, 'admin'));
  await writeFile(path.join(siteRoot, 'admin', 'gestion.js'), 'recurso del proyecto');
  const valid = await fetch(url);
  assert.equal(valid.status, 200);
  assert.equal(await valid.text(), 'recurso del proyecto');
  await writeFile(path.join(siteRoot, 'admin', 'gestion.js'), '');
  const empty = await fetch(url);
  assert.equal(empty.status, 200);
  assert.equal(await empty.text(), '');
  assert.equal((await fetch(url, { headers: { range: 'bytes=0-1' } })).status, 416);
});
