import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPublicSiteServer, publicSiteConfig } from './public-server.mjs';
import { stagePreview } from './stage-preview.mjs';
import { activateRelease, prepareRelease } from './release-store.mjs';
import { verifyPreparedRelease } from './release-store.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const documentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const revisionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('configuración del sitio público exige carpeta y ruta de salida', () => {
  assert.throws(() => publicSiteConfig({}), /RELEASE_ROOT/);
  assert.throws(() => publicSiteConfig({ RELEASE_ROOT: path.resolve('releases'), PUBLIC_BASE_PATH: '/bad path/' }), /PUBLIC_BASE_PATH/);
  assert.throws(() => publicSiteConfig({ RELEASE_ROOT: path.resolve('releases'), PUBLIC_BASE_PATH: '/',
    PUBLIC_SITE_URL: 'https://colegio.example/otra/' }), /coincidir/);
  assert.equal(publicSiteConfig({ RELEASE_ROOT: path.resolve('releases'), PUBLIC_BASE_PATH: content.basePath, PUBLIC_PORT: '4898' }).port, 4898);
});

test('sirve la versión activa y permite comprobarla por HTTP sin alterar el sitio fuente', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-public-server-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const releaseRoot = path.join(folder, 'releases');
  const stageRoot = path.join(folder, 'stage');
  await stagePreview({ content, outputRoot: stageRoot, sourceRevision: { documentId, revisionId, version: '7' } });
  const release = await prepareRelease({ stageRoot, releaseRoot });
  const server = createPublicSiteServer({ releaseRoot, basePath: content.basePath });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}${content.basePath}`;
  assert.equal((await fetch(base)).status, 503);
  await activateRelease(releaseRoot, release.releaseId);
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<main id="contenido">/);
  const proof = await fetch(base + '__release-proof', { cache: 'no-store' });
  assert.equal(proof.status, 200);
  assert.equal(proof.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(await proof.json()).sort(), ['contentSha256', 'documentId', 'releaseId', 'revisionId']);
  assert.equal((await fetch(base + '__release-proof', { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(base + '__release-proof', { method: 'POST' })).status, 405);
  assert.equal((await fetch(base + 'backend/.env.example')).status, 404);
  await writeFile(path.join(release.folder, 'fuentes.css'), 'alterado');
  assert.equal((await fetch(base + '__release-proof')).status, 503);
  assert.equal((await fetch(base)).status, 503);
});

test('genera la ruta y URL final del servidor sin modificar el contenido aprobado', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-public-root-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const stageRoot = path.join(folder, 'stage');
  const releaseRoot = path.join(folder, 'releases');
  const sourceRevision = { documentId, revisionId, version: '8' };
  await stagePreview({ content, outputRoot: stageRoot, sourceRevision,
    outputPublicUrl: 'https://colegio.example/' });
  const release = await prepareRelease({ stageRoot, releaseRoot });
  const result = await verifyPreparedRelease(releaseRoot, release.releaseId, content, sourceRevision, '/');
  assert.equal(result.outputBasePath, '/');
  const home = await readFile(path.join(release.folder, 'index.html'), 'utf8');
  assert.match(home, /rel="canonical" href="https:\/\/colegio\.example\/"/);
  assert.match(home, /href="\/admisiones\/"/);
  assert.match(home, /href="\/admin\/"/);
  assert.doesNotMatch(home, /noindex,nofollow|data-static-preview/);
  assert.equal(content.basePath, '/colegio-nuevo-mundo-preview/');
  const server = createPublicSiteServer({ releaseRoot, basePath: '/' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  await activateRelease(releaseRoot, release.releaseId);
  const base = `http://127.0.0.1:${server.address().port}/`;
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(base + '__release-proof')).status, 200);
});
