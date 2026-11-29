import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareApprovedRelease, verifyApprovedRelease } from './approved-release.mjs';
import { prepareRelease, readActiveRelease } from './release-store.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';
import { stagePreview } from './stage-preview.mjs';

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
  const provenance = { documentId: approved.documentId, revisionId, version: '7' };
  const verified = await verifyStageManifest(versionFolder, content, provenance);
  assert.equal(verified.contentSha256, first.contentSha256);
  assert.deepEqual(verified.sourceRevision, provenance);
  assert.equal(verified.outputBasePath, content.basePath);
  await assert.rejects(verifyStageManifest(versionFolder, content,
    { ...provenance, revisionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }), /revisión aprobada/);
  const page = await readFile(path.join(versionFolder, 'index.html'), 'utf8');
  assert.ok(page.includes('/colegio-nuevo-mundo-preview/'));
  assert.ok(!page.includes('/api/site-preview/'));
  assert.deepEqual(await prepareApprovedRelease(input), { ...first, existing: true });
  assert.equal((await readdir(path.join(releaseRoot, 'versions'))).length, 1);
  assert.equal((await verifyApprovedRelease({ ...input, releaseId: first.releaseId })).releaseId, first.releaseId);
  let checks = 0;
  await assert.rejects(verifyApprovedRelease({ ...input, releaseId: first.releaseId,
    loadWorking: async () => (++checks === 1 ? approved : { ...approved, version: '8' }) }), /cambió/);
  await assert.rejects(verifyApprovedRelease({ ...input, releaseId: first.releaseId,
    loadWorking: async () => ({ ...approved, revisionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }) }),
  /revisión aprobada/);
  await assert.rejects(verifyApprovedRelease({ ...input, releaseId: first.releaseId,
    loadWorking: async () => ({ ...approved, status: 'borrador' }) }), /aprobada/);
  const manifestPath = path.join(versionFolder, 'stage-manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.sourceRevision.version = '8';
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(verifyApprovedRelease({ ...input, releaseId: first.releaseId }), /revisión aprobada/);
});

test('un paquete con rutas de vista previa privada no pasa la verificación pública', async t => {
  const folder = await workspace(t);
  const stageRoot = path.join(folder, 'private-stage');
  const sourceRevision = { documentId: approved.documentId, revisionId, version: approved.version };
  await stagePreview({ content, outputRoot: stageRoot, sourceRevision,
    previewBasePath: `/api/site-preview/${revisionId}/` });
  const releaseRoot = path.join(folder, 'releases');
  const release = await prepareRelease({ stageRoot, releaseRoot });
  await assert.rejects(verifyApprovedRelease({ pool: {}, releaseRoot, releaseId: release.releaseId,
    loadWorking: async () => approved }), /ruta pública esperada/);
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

test('dos aprobaciones del mismo contenido conservan identidades de paquete distintas', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const pool = {};
  const first = await prepareApprovedRelease({ pool, releaseRoot, loadWorking: async () => approved });
  const another = { ...approved, revisionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', version: '8' };
  const second = await prepareApprovedRelease({ pool, releaseRoot, loadWorking: async () => another });
  assert.notEqual(first.releaseId, second.releaseId);
  assert.equal(first.contentSha256, second.contentSha256);
  assert.equal((await readdir(path.join(releaseRoot, 'versions'))).length, 2);
});

test('advierte si la aprobación cambia al terminar de copiar el paquete', async t => {
  const folder = await workspace(t);
  let reads = 0;
  await assert.rejects(prepareApprovedRelease({ pool: {}, releaseRoot: path.join(folder, 'releases'),
    loadWorking: async () => (++reads === 3 ? { ...approved, version: '8' } : approved),
    storeRelease: async () => ({ folder, releaseId: 'a'.repeat(64), existing: false }),
  }), /cambió/);
});

test('un fallo al generar la copia retira el trabajo temporal', async t => {
  const folder = await workspace(t);
  let stageRoot;
  await assert.rejects(prepareApprovedRelease({ pool: {}, releaseRoot: path.join(folder, 'releases'),
    loadWorking: async () => approved,
    buildStage: async input => { stageRoot = input.outputRoot; throw new Error('fallo de generación'); } }), /fallo de generación/);
  await assert.rejects(stat(path.dirname(stageRoot)), { code: 'ENOENT' });
});

test('incluye un archivo visual registrado y rechaza una copia alterada', async t => {
  const folder = await workspace(t);
  const mediaRoot = path.join(folder, 'media');
  await mkdir(mediaRoot);
  const filename = '11111111-1111-4111-8111-111111111111.webp';
  const key = `uploads/${filename}`;
  const bytes = await readFile(new URL('../logo-240.webp', import.meta.url));
  await writeFile(path.join(mediaRoot, filename), bytes);
  const changed = structuredClone(content);
  changed.paginas.navegacion.imagen = key;
  const row = { storage_key: key, checksum_sha256: createHash('sha256').update(bytes).digest() };
  const pool = { execute: async (_query, keys) => {
    assert.deepEqual(keys, [key]);
    return [[row]];
  } };
  const releaseRoot = path.join(folder, 'releases');
  const input = { pool, mediaRoot, releaseRoot, loadWorking: async () => ({ ...approved, content: changed }) };
  const result = await prepareApprovedRelease(input);
  assert.deepEqual(await readFile(path.join(releaseRoot, 'versions', result.releaseId, key)), bytes);
  assert.equal(await readActiveRelease(releaseRoot), null);

  await writeFile(path.join(mediaRoot, filename), 'archivo alterado');
  await assert.rejects(prepareApprovedRelease(input), /no coincide con MariaDB/);
  assert.equal((await readdir(path.join(releaseRoot, 'versions'))).length, 1);
});
