import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ContentError } from './content-store.mjs';
import { completePublicationJob, failPublicationJob, startPublicationJob } from './publication-jobs.mjs';
import { stagePreview } from './stage-preview.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';
import { activateRelease, prepareRelease, restorePreviousRelease, verifyActiveRelease } from './release-store.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const contentSha256 = createHash('sha256').update(JSON.stringify(content)).digest('hex');
const jobId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const documentId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const revisionId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const releaseId = 'd'.repeat(64);
const base = { jobId, releaseRoot: path.resolve('local-release-test'),
  verifyRelease: async () => ({ contentSha256 }) };

function fakeDatabase({ status = 'pendiente', version = 7, jobVersion = 7, jobHash = contentSha256,
  revisionStatus = 'aprobado', payload = content, failAudit = false,
  publishedRevisionId = documentId, prePublishedRevisionId = publishedRevisionId } = {}) {
  const calls = [];
  const job = { id: jobId, document_id: documentId, revision_id: revisionId, requested_by: documentId, release_id: releaseId,
    content_sha256: jobHash, document_version: jobVersion, status };
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM content_documents')) return [[{ id: documentId, version }]];
      if (sql.includes('FROM publish_jobs') && sql.includes('FOR UPDATE')) return [[job]];
      if (sql.includes('FROM content_publications')) return [[{ revision_id: publishedRevisionId }]];
      if (sql.includes('FROM content_working')) return [[{ id: revisionId, status: revisionStatus, payload: JSON.stringify(payload) }]];
      if (failAudit && sql.includes('INSERT INTO audit_events')) throw new Error('auditoría fallida');
      return [{ affectedRows: 1 }];
    },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
  };
  return { calls, pool: {
    async execute(sql) { return sql.includes('FROM content_publications p')
      ? [[{ revision_id: prePublishedRevisionId, payload: JSON.stringify(content) }]] : [[job]]; },
    async getConnection() { return connection; },
  } };
}

test('el trabajador reclama un paquete vigente y audita sin mover la publicación', async () => {
  const { pool, calls } = fakeDatabase();
  assert.deepEqual(await startPublicationJob({ ...base, pool }),
    { jobId, releaseId, status: 'ejecutando' });
  assert.ok(calls.some(call => call.sql?.includes("status = 'ejecutando'")));
  assert.ok(calls.some(call => call.sql?.includes('publication.started')));
  assert.equal(calls.some(call => call.sql?.includes('UPDATE content_publications')), false);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('un trabajo obsoleto o ya reclamado no puede iniciarse', async () => {
  const changed = structuredClone(content);
  changed.mision = 'Otro contenido.';
  for (const options of [
    { status: 'ejecutando' }, { jobVersion: 6 }, { jobHash: 'e'.repeat(64) },
    { revisionStatus: 'borrador' }, { payload: changed },
  ]) {
    const { pool, calls } = fakeDatabase(options);
    await assert.rejects(startPublicationJob({ ...base, pool }),
      error => error instanceof ContentError && error.code === 'CONFLICT');
    assert.equal(calls.some(call => call.sql?.includes("status = 'ejecutando'")), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
  }
});

test('un paquete sin prueba se rechaza antes de abrir la transacción', async () => {
  const { pool, calls } = fakeDatabase();
  await assert.rejects(startPublicationJob({ ...base, pool, verifyRelease: async () => ({}) }),
    error => error instanceof ContentError && error.code === 'INVALID_PACKAGE');
  assert.equal(calls.length, 0);
});

test('registrar un fallo conserva el puntero público y revierte si falla la auditoría', async () => {
  const { pool, calls } = fakeDatabase({ status: 'ejecutando' });
  const verifyRestored = async () => ({ revisionId: documentId, contentSha256, confirmed: true });
  assert.deepEqual(await failPublicationJob({ pool, jobId, reason: 'Falló la comprobación del hosting.', verifyRestored }),
    { jobId, status: 'fallido' });
  assert.ok(calls.some(call => call.sql?.includes("status = 'fallido'")));
  assert.ok(calls.some(call => call.sql?.includes('publication.failed')));
  assert.equal(calls.some(call => call.sql?.includes('UPDATE content_publications')), false);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);

  const failed = fakeDatabase({ failAudit: true });
  await assert.rejects(failPublicationJob({ pool: failed.pool, jobId, reason: 'Falló el despliegue.' }), /auditoría fallida/);
  assert.deepEqual(failed.calls.slice(-2), ['rollback', 'release']);
  const alreadyDone = fakeDatabase({ status: 'exitoso' });
  await assert.rejects(failPublicationJob({ pool: alreadyDone.pool, jobId, reason: 'Motivo claro.' }),
    error => error instanceof ContentError && error.code === 'CONFLICT');
});

test('un trabajo iniciado no se cierra como fallido sin restauración comprobada', async () => {
  for (const verifyRestored of [undefined, async () => ({ revisionId, contentSha256, confirmed: true }),
    async () => ({ revisionId: documentId, contentSha256, confirmed: false }),
    async () => ({ revisionId: documentId, contentSha256: 'e'.repeat(64), confirmed: true })]) {
    const { pool, calls } = fakeDatabase({ status: 'ejecutando' });
    await assert.rejects(failPublicationJob({ pool, jobId, reason: 'Falló el despliegue.', verifyRestored }),
      error => error instanceof ContentError && error.code === 'CONFLICT');
    assert.equal(calls.length, 0);
  }
});

test('la restauración obsoleta no cierra el trabajo; uno pendiente sí puede cancelarse', async () => {
  const stale = fakeDatabase({ status: 'ejecutando', prePublishedRevisionId: documentId,
    publishedRevisionId: revisionId });
  await assert.rejects(failPublicationJob({ pool: stale.pool, jobId, reason: 'Falló el despliegue.',
    verifyRestored: async () => ({ revisionId: documentId, contentSha256, confirmed: true }) }),
  error => error instanceof ContentError && error.code === 'CONFLICT');
  assert.deepEqual(stale.calls.slice(-2), ['rollback', 'release']);
  assert.equal(stale.calls.some(call => call.sql?.includes("status = 'fallido'")), false);

  const pending = fakeDatabase();
  assert.deepEqual(await failPublicationJob({ pool: pending.pool, jobId, reason: 'Solicitud cancelada.' }),
    { jobId, status: 'fallido' });
  assert.ok(pending.calls.some(call => call.sql?.includes('publication.failed')));
});

test('el ensayo local solo cierra el fallo después de restaurar la versión anterior íntegra', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-job-restore-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const releaseRoot = path.join(folder, 'releases');
  const oldStage = path.join(folder, 'old-stage');
  await stagePreview({ content, outputRoot: oldStage });
  const oldRelease = await prepareRelease({ stageRoot: oldStage, releaseRoot });
  await activateRelease(releaseRoot, oldRelease.releaseId);
  const changed = structuredClone(content);
  changed.mision = 'Texto aprobado para el siguiente paquete.';
  const newStage = path.join(folder, 'new-stage');
  await stagePreview({ content: changed, outputRoot: newStage });
  const newRelease = await prepareRelease({ stageRoot: newStage, releaseRoot });
  await activateRelease(releaseRoot, newRelease.releaseId);
  const changedHash = createHash('sha256').update(JSON.stringify(changed)).digest('hex');
  const { pool, calls } = fakeDatabase({ status: 'ejecutando', payload: changed, jobHash: changedHash });
  const verifyRestored = async ({ revisionId: previousId, contentSha256: expectedHash }) => {
    const active = await verifyActiveRelease(releaseRoot);
    if (active.releaseId !== oldRelease.releaseId) return { confirmed: false };
    const manifest = await verifyStageManifest(oldRelease.folder, content);
    return { revisionId: previousId, contentSha256: manifest.contentSha256, confirmed: manifest.contentSha256 === expectedHash };
  };
  await assert.rejects(failPublicationJob({ pool, jobId, reason: 'Falló el despliegue.', verifyRestored }),
    error => error instanceof ContentError && error.code === 'CONFLICT');
  assert.equal(calls.length, 0);
  await restorePreviousRelease(releaseRoot);
  assert.deepEqual(await failPublicationJob({ pool, jobId, reason: 'Versión anterior restaurada.', verifyRestored }),
    { jobId, status: 'fallido' });
  assert.equal((await verifyActiveRelease(releaseRoot)).releaseId, oldRelease.releaseId);
  assert.equal(calls.some(call => call.sql?.includes('INSERT INTO content_publications')), false);
});

test('solo una comprobación positiva del hosting permite confirmar la publicación', async () => {
  const { pool, calls } = fakeDatabase({ status: 'ejecutando' });
  const verifyDeployment = async () => ({ releaseId, confirmed: true });
  assert.deepEqual(await completePublicationJob({ ...base, pool, verifyDeployment }),
    { jobId, releaseId, status: 'exitoso' });
  const publication = calls.find(call => call.sql?.includes('INSERT INTO content_publications'));
  assert.deepEqual(publication.params, [documentId, revisionId, documentId]);
  assert.ok(calls.some(call => call.sql?.includes("status = 'exitoso'")));
  assert.ok(calls.some(call => call.sql?.includes('publication.completed')));
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('sin despliegue confirmado no se abre transacción ni se mueve la publicación', async () => {
  for (const verifyDeployment of [undefined, async () => ({ releaseId, confirmed: false }),
    async () => ({ releaseId: 'e'.repeat(64), confirmed: true })]) {
    const { pool, calls } = fakeDatabase({ status: 'ejecutando' });
    await assert.rejects(completePublicationJob({ ...base, pool, verifyDeployment }),
      error => error instanceof ContentError && ['BAD_REQUEST', 'CONFLICT'].includes(error.code));
    assert.equal(calls.length, 0);
  }
});

test('un trabajo obsoleto o una auditoría fallida no confirma la publicación', async () => {
  const verifyDeployment = async () => ({ releaseId, confirmed: true });
  for (const options of [{ status: 'pendiente' }, { jobVersion: 6 }, { jobHash: 'e'.repeat(64) },
    { revisionStatus: 'borrador' }, { failAudit: true }]) {
    const { pool, calls } = fakeDatabase({ status: 'ejecutando', ...options });
    await assert.rejects(completePublicationJob({ ...base, pool, verifyDeployment }));
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    assert.equal(calls.includes('commit'), false);
    if (!options.failAudit) assert.equal(calls.some(call => call.sql?.includes('INSERT INTO content_publications')), false);
  }
});
