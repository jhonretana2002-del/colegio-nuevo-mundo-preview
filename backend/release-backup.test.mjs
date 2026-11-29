import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stagePreview } from './stage-preview.mjs';
import { activateRelease, prepareRelease, readActiveRelease, restorePreviousRelease, verifyActiveRelease, verifyReleaseStore } from './release-store.mjs';
import { backupReleaseStore } from './release-backup.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';

const source = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));

async function workspace(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-backup-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('respalda todas las versiones verificadas y conserva el puntero activo', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const firstStage = path.join(folder, 'stage-one');
  await stagePreview({ content: source, outputRoot: firstStage });
  const first = await prepareRelease({ stageRoot: firstStage, releaseRoot });
  await activateRelease(releaseRoot, first.releaseId);
  const changed = structuredClone(source);
  changed.mision = 'Misión preparada para respaldo.';
  const nextStage = path.join(folder, 'stage-two');
  await stagePreview({ content: changed, outputRoot: nextStage });
  const second = await prepareRelease({ stageRoot: nextStage, releaseRoot });
  await activateRelease(releaseRoot, second.releaseId);

  const backupRoot = path.join(folder, 'backup');
  const result = await backupReleaseStore({ releaseRoot, backupRoot });
  assert.deepEqual(result, { backupRoot, versions: 2, activeReleaseId: second.releaseId });
  assert.deepEqual(await readActiveRelease(backupRoot), await readActiveRelease(releaseRoot));
  assert.equal((await verifyActiveRelease(backupRoot)).releaseId, second.releaseId);
  assert.deepEqual(await verifyReleaseStore(backupRoot), {
    versions: 2, activeReleaseId: second.releaseId, previousReleaseId: first.releaseId,
  });
  assert.deepEqual((await readdir(path.join(backupRoot, 'versions'))).sort(), [first.releaseId, second.releaseId].sort());
  await verifyStageManifest(path.join(backupRoot, 'versions', first.releaseId), source);
  await verifyStageManifest(path.join(backupRoot, 'versions', second.releaseId), changed);
  await assert.rejects(backupReleaseStore({ releaseRoot, backupRoot }), /ya existe/);

  await rm(first.folder, { recursive: true });
  await assert.rejects(restorePreviousRelease(releaseRoot));
  assert.equal((await readActiveRelease(releaseRoot)).releaseId, second.releaseId);
  const recovered = await prepareRelease({
    stageRoot: path.join(backupRoot, 'versions', first.releaseId), releaseRoot,
  });
  assert.equal(recovered.releaseId, first.releaseId);
  assert.equal((await restorePreviousRelease(releaseRoot)).releaseId, first.releaseId);
  await verifyActiveRelease(releaseRoot);
  await writeFile(path.join(backupRoot, 'versions', first.releaseId, 'fuentes.css'), 'dañado después del respaldo');
  await assert.rejects(verifyReleaseStore(backupRoot), /alterado o incompleto/);
});

test('un archivo alterado cancela el respaldo sin dejar carpeta parcial', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const stageRoot = path.join(folder, 'stage');
  await stagePreview({ content: source, outputRoot: stageRoot });
  const release = await prepareRelease({ stageRoot, releaseRoot });
  await writeFile(path.join(release.folder, 'fuentes.css'), 'alterado');
  const backupRoot = path.join(folder, 'backup');
  await assert.rejects(backupReleaseStore({ releaseRoot, backupRoot }), /alterado o incompleto/);
  await assert.rejects(stat(backupRoot), { code: 'ENOENT' });
  assert.equal((await readdir(folder)).some(name => name.startsWith('.cnm-respaldo-')), false);
});

test('rechaza respaldos dentro del almacén original', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const stageRoot = path.join(folder, 'stage');
  await stagePreview({ content: source, outputRoot: stageRoot });
  await prepareRelease({ stageRoot, releaseRoot });
  await assert.rejects(backupReleaseStore({ releaseRoot, backupRoot: path.join(releaseRoot, 'inside') }), /separado/);
});
