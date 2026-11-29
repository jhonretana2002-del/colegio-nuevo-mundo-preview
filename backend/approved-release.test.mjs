import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareApprovedRelease } from './approved-release.mjs';
import { readActiveRelease } from './release-store.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const revisionId = '12345678-1234-4123-8123-123456789abc';
const approved = { documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', revisionId,
  status: 'aprobado', version: '7', content };

async function workspace(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-approved-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('prepara la revisión aprobada con rutas públicas, íntegra y sin activarla', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const pool = { execute: async () => { throw new Error('No se esperaban medios nuevos.'); } };
  const input = { pool, releaseRoot, loadWorking: async () => approved };
  const first = await prepareApprovedRelease(input);
  assert.equal(first.revisionId, revisionId);
  assert.equal(first.version, '7');
  assert.equal(first.existing, false);
  assert.match(first.releaseId, /^[0-9a-f]{64}$/);
  assert.equal(await readActiveRelease(releaseRoot), null);
  const versionFolder = path.join(releaseRoot, 'versions', first.releaseId);
  assert.equal((await verifyStageManifest(versionFolder, content)).contentSha256, first.contentSha256);
  const page = await readFile(path.join(versionFolder, 'index.html'), 'utf8');
  assert.ok(page.includes('/colegio-nuevo-mundo-preview/'));
  assert.ok(!page.includes('/api/site-preview/'));
  assert.deepEqual(await prepareApprovedRelease(input), { ...first, existing: true });
  assert.equal((await readdir(path.join(releaseRoot, 'versions'))).length, 1);
});

test('rechaza borradores y cambios de revisión sin dejar una versión preparada', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const pool = { execute: async () => [[], []] };
  await assert.rejects(prepareApprovedRelease({ pool, releaseRoot,
    loadWorking: async () => ({ ...approved, status: 'borrador' }) }), /aprobada/);
  let reads = 0;
  await assert.rejects(prepareApprovedRelease({ pool, releaseRoot,
    loadWorking: async () => (++reads === 1 ? approved : { ...approved, version: '8' }) }), /cambió/);
  await assert.rejects(stat(releaseRoot), { code: 'ENOENT' });
});

test('un fallo al generar la copia retira el trabajo temporal', async t => {
  const folder = await workspace(t);
  let stageRoot;
  await assert.rejects(prepareApprovedRelease({ pool: {}, releaseRoot: path.join(folder, 'releases'),
    loadWorking: async () => approved,
    buildStage: async input => { stageRoot = input.outputRoot; throw new Error('fallo de generación'); } }), /fallo de generación/);
  await assert.rejects(stat(path.dirname(stageRoot)), { code: 'ENOENT' });
});
