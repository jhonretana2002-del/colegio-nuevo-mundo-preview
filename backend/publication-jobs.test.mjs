import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ContentError } from './content-store.mjs';
import { completePublicationJob, failPublicationJob, startPublicationJob } from './publication-jobs.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const contentSha256 = createHash('sha256').update(JSON.stringify(content)).digest('hex');
const jobId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const documentId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const revisionId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const releaseId = 'd'.repeat(64);
const base = { jobId, releaseRoot: path.resolve('local-release-test'),
  verifyRelease: async () => ({ contentSha256 }) };

function fakeDatabase({ status = 'pendiente', version = 7, jobVersion = 7, jobHash = contentSha256,
  revisionStatus = 'aprobado', payload = content, failAudit = false } = {}) {
  const calls = [];
  const job = { id: jobId, document_id: documentId, revision_id: revisionId, requested_by: documentId, release_id: releaseId,
    content_sha256: jobHash, document_version: jobVersion, status };
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM content_documents')) return [[{ id: documentId, version }]];
      if (sql.includes('FROM publish_jobs') && sql.includes('FOR UPDATE')) return [[job]];
      if (sql.includes('FROM content_working')) return [[{ id: revisionId, status: revisionStatus, payload: JSON.stringify(payload) }]];
      if (failAudit && sql.includes('INSERT INTO audit_events')) throw new Error('auditoría fallida');
      return [{ affectedRows: 1 }];
    },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
  };
  return { calls, pool: {
    async execute() { return [[job]]; },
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
  assert.deepEqual(await failPublicationJob({ pool, jobId, reason: 'Falló la comprobación del hosting.' }),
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
