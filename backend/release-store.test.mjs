import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stagePreview } from './stage-preview.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';
import { activateRelease, prepareRelease, readActiveRelease, restorePreviousRelease, verifyActiveRelease } from './release-store.mjs';

const source = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));

async function workspace(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-release-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('prepara versiones íntegras, activa y restaura sin borrar la anterior', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const firstStage = path.join(folder, 'stage-one');
  await stagePreview({ content: source, outputRoot: firstStage });
  const first = await prepareRelease({ stageRoot: firstStage, releaseRoot });
  assert.match(first.releaseId, /^[0-9a-f]{64}$/);
  assert.equal(first.existing, false);
  assert.equal(await readActiveRelease(releaseRoot), null);
  assert.deepEqual(await prepareRelease({ stageRoot: firstStage, releaseRoot }), { ...first, existing: true });
  await activateRelease(releaseRoot, first.releaseId);
  assert.equal((await verifyActiveRelease(releaseRoot)).releaseId, first.releaseId);

  const changed = structuredClone(source);
  changed.mision = 'Nueva misión revisada por el colegio.';
  const secondStage = path.join(folder, 'stage-two');
  await stagePreview({ content: changed, outputRoot: secondStage });
  const second = await prepareRelease({ stageRoot: secondStage, releaseRoot });
  assert.notEqual(first.releaseId, second.releaseId);
  assert.deepEqual(await verifyStageManifest(second.folder, changed), await verifyStageManifest(secondStage, changed));
  const active = await activateRelease(releaseRoot, second.releaseId);
  assert.equal(active.previousReleaseId, first.releaseId);
  assert.equal((await readActiveRelease(releaseRoot)).releaseId, second.releaseId);
  const restored = await restorePreviousRelease(releaseRoot);
  assert.equal(restored.releaseId, first.releaseId);
  assert.equal(restored.previousReleaseId, second.releaseId);
  assert.equal((await readdir(path.join(releaseRoot, 'versions'))).length, 2);
});

test('rechaza copias alteradas sin cambiar la versión activa', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const stage = path.join(folder, 'stage');
  await stagePreview({ content: source, outputRoot: stage });
  const release = await prepareRelease({ stageRoot: stage, releaseRoot });
  await activateRelease(releaseRoot, release.releaseId);
  await writeFile(path.join(stage, 'fuentes.css'), 'alterado');
  await assert.rejects(prepareRelease({ stageRoot: stage, releaseRoot }), /alterado o incompleto/);
  assert.equal((await readActiveRelease(releaseRoot)).releaseId, release.releaseId);
  await writeFile(path.join(release.folder, 'fuentes.css'), 'alterado');
  await assert.rejects(verifyActiveRelease(releaseRoot), /alterado o incompleto/);
  await assert.rejects(activateRelease(releaseRoot, release.releaseId), /alterado o incompleto/);
  assert.equal((await readActiveRelease(releaseRoot)).releaseId, release.releaseId);
  assert.equal((await readdir(releaseRoot)).includes('.activation.lock'), false);
});

test('el bloqueo impide dos activaciones a la vez y permite reintentar', async t => {
  const folder = await workspace(t);
  const releaseRoot = path.join(folder, 'releases');
  const stage = path.join(folder, 'stage');
  await stagePreview({ content: source, outputRoot: stage });
  const release = await prepareRelease({ stageRoot: stage, releaseRoot });
  const lock = path.join(releaseRoot, '.activation.lock');
  await writeFile(lock, 'otra activación');
  await assert.rejects(activateRelease(releaseRoot, release.releaseId), /Otra activación/);
  assert.equal(await readActiveRelease(releaseRoot), null);
  await rm(lock);
  assert.equal((await activateRelease(releaseRoot, release.releaseId)).releaseId, release.releaseId);
});

test('rechaza carpetas peligrosas y restauración sin anterior', async t => {
  const folder = await workspace(t);
  await assert.rejects(prepareRelease({ stageRoot: folder, releaseRoot: path.join(folder, 'inside') }), /separada/);
  await assert.rejects(restorePreviousRelease(path.join(folder, 'empty')), /No hay una versión anterior/);
  await assert.rejects(activateRelease(folder, '../otro'), /Identificador/);
});
