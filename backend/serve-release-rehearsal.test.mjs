import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stagePreview } from './stage-preview.mjs';
import { activateRelease, prepareRelease, restorePreviousRelease } from './release-store.mjs';
import { createReleaseRehearsalServer } from './serve-release-rehearsal.mjs';

const source = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const documentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const firstRevisionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const secondRevisionId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

test('el servidor local muestra activación, restauración y rechazo de una versión dañada', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-live-rehearsal-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const releaseRoot = path.join(folder, 'releases');
  const firstStage = path.join(folder, 'first-stage');
  await stagePreview({ content: source, outputRoot: firstStage,
    sourceRevision: { documentId, revisionId: firstRevisionId, version: '1' } });
  const first = await prepareRelease({ stageRoot: firstStage, releaseRoot });
  const changed = structuredClone(source);
  changed.presentacion += ' Cambio temporal de ensayo.';
  const secondStage = path.join(folder, 'second-stage');
  await stagePreview({ content: changed, outputRoot: secondStage,
    sourceRevision: { documentId, revisionId: secondRevisionId, version: '2' } });
  const second = await prepareRelease({ stageRoot: secondStage, releaseRoot });
  const server = createReleaseRehearsalServer({ releaseRoot, basePath: source.basePath });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}${source.basePath}`;

  assert.equal((await fetch(url)).status, 503);
  await activateRelease(releaseRoot, first.releaseId);
  const original = await (await fetch(url)).text();
  assert.ok(!original.includes('Cambio temporal de ensayo.'));
  await activateRelease(releaseRoot, second.releaseId);
  const updated = await (await fetch(url)).text();
  assert.ok(updated.includes('Cambio temporal de ensayo.'));
  await restorePreviousRelease(releaseRoot);
  assert.equal(await (await fetch(url)).text(), original);
  const privateStage = path.join(folder, 'private-stage');
  await stagePreview({ content: source, outputRoot: privateStage,
    sourceRevision: { documentId, revisionId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', version: '3' },
    previewBasePath: '/api/site-preview/dddddddd-dddd-4ddd-8ddd-dddddddddddd/' });
  const privateRelease = await prepareRelease({ stageRoot: privateStage, releaseRoot });
  await activateRelease(releaseRoot, privateRelease.releaseId);
  assert.equal((await fetch(url)).status, 503);
  await restorePreviousRelease(releaseRoot);
  assert.equal(await (await fetch(url)).text(), original);
  await writeFile(path.join(first.folder, 'fuentes.css'), 'archivo dañado');
  assert.equal((await fetch(url)).status, 503);
});
