import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPublicSiteServer } from './public-server.mjs';
import { stagePreview } from './stage-preview.mjs';
import { activateRelease, prepareRelease, readActiveRelease } from './release-store.mjs';
import { publicationWorkerConfig, runPublicationJob, verifyPublicProof } from './publication-worker.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const documentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const revisions = ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'];
const jobId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

async function fixture(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-worker-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const releaseRoot = path.join(folder, 'releases');
  const releases = [];
  for (let i = 0; i < 2; i++) {
    const changed = structuredClone(content);
    if (i) changed.paginas.navegacion.aviso += ' Nueva edición.';
    const stageRoot = path.join(folder, `stage-${i}`);
    await stagePreview({ content: changed, outputRoot: stageRoot,
      sourceRevision: { documentId, revisionId: revisions[i], version: String(i + 1) } });
    releases.push(await prepareRelease({ stageRoot, releaseRoot }));
  }
  await activateRelease(releaseRoot, releases[0].releaseId);
  const server = createPublicSiteServer({ releaseRoot, basePath: content.basePath });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const publicBaseUrl = `http://127.0.0.1:${server.address().port}${content.basePath}`;
  const before = await verifyPublicProof(publicBaseUrl, { releaseId: releases[0].releaseId });
  const after = await (await fetch(publicBaseUrl + '__release-proof')).json();
  return { releaseRoot, releases, publicBaseUrl, before, after };
}

test('configuración del trabajador exige HTTPS y datos válidos', () => {
  const base = { RELEASE_ROOT: path.resolve('versions'), PUBLICATION_JOB_ID: jobId };
  assert.throws(() => publicationWorkerConfig({ ...base, PUBLIC_SITE_URL: 'http://example.test/sitio/' }), /HTTPS/);
  assert.equal(publicationWorkerConfig({ ...base, PUBLIC_SITE_URL: 'https://example.test/sitio/' }).jobId, jobId);
});

test('confirma el trabajo solamente después de observar la nueva versión por HTTP', async t => {
  const f = await fixture(t);
  let completed = false;
  const result = await runPublicationJob({ pool: {}, releaseRoot: f.releaseRoot, jobId,
    publicBaseUrl: f.publicBaseUrl,
    start: async () => ({ releaseId: f.releases[1].releaseId }),
    complete: async ({ verifyDeployment }) => {
      const proof = await verifyDeployment({ releaseId: f.releases[1].releaseId, documentId,
        revisionId: revisions[1] });
      assert.equal(proof.confirmed, true);
      completed = true;
      return { status: 'exitoso' };
    },
    fail: async () => { throw new Error('No debería fallar.'); },
  });
  assert.equal(completed, true);
  assert.equal(result.status, 'exitoso');
  assert.equal((await readActiveRelease(f.releaseRoot)).releaseId, f.releases[1].releaseId);
});

test('si la comprobación falla restaura el sitio antes de cerrar el trabajo', async t => {
  const f = await fixture(t);
  let restored = false;
  const result = await runPublicationJob({ pool: {}, releaseRoot: f.releaseRoot, jobId,
    publicBaseUrl: f.publicBaseUrl,
    start: async () => ({ releaseId: f.releases[1].releaseId }),
    complete: async () => { throw new Error('El proxy no confirmó la versión.'); },
    fail: async ({ verifyRestored }) => {
      const proof = await verifyRestored({ documentId, revisionId: revisions[0],
        contentSha256: f.before.contentSha256, failedRevisionId: revisions[1] });
      restored = proof.confirmed;
    },
  });
  assert.equal(result.status, 'fallido');
  assert.equal(restored, true);
  assert.equal((await readActiveRelease(f.releaseRoot)).releaseId, f.releases[0].releaseId);
});
