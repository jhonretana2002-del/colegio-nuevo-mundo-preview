import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getPublicationStatus, requestPublication } from './publication-request.mjs';
import { ContentError } from './content-store.mjs';
import { prepareApprovedRelease } from './approved-release.mjs';
import { CONTENT_SCHEMA_VERSION } from './content-schema.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const contentSha256 = createHash('sha256').update(JSON.stringify(content)).digest('hex');
const documentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const revisionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const actorId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const releaseId = 'd'.repeat(64);
const input = { releaseRoot: path.resolve('local-release-test'), documentId, revisionId,
  actorId, role: 'admin', releaseId, expectedVersion: '7',
  verifyRelease: async () => ({ contentSha256 }) };

test('el estado de publicación solo muestra el último trabajo de esa revisión a Admin', async () => {
  const queries = [];
  const pool = { execute: async (sql, params) => { queries.push({ sql, params }); return [[{ id: actorId, status: 'pendiente' }]]; } };
  await assert.rejects(getPublicationStatus({ pool, documentId, revisionId, role: 'moderador' }),
    error => error instanceof ContentError && error.code === 'FORBIDDEN_CHANGE');
  assert.equal(queries.length, 0);
  assert.deepEqual(await getPublicationStatus({ pool, documentId, revisionId, role: 'admin' }),
    { jobId: actorId, status: 'pendiente' });
  assert.deepEqual(queries[0].params, [documentId, revisionId]);
  assert.match(queries[0].sql, /ORDER BY created_at DESC/);
});

function fakeDatabase({ version = 7, currentId = revisionId, status = 'aprobado',
  payload = content, pending = [], failAudit = false } = {}) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM content_documents WHERE id')) return [[{ id: documentId, version }]];
      if (sql.includes('FROM content_working w')) return [[{ id: currentId, status, payload: JSON.stringify(payload) }]];
      if (sql.includes('FROM publish_jobs')) return [pending];
      if (failAudit && sql.includes('INSERT INTO audit_events')) throw new Error('auditoría fallida');
      return [{ affectedRows: 1 }];
    },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
  };
  return { calls, pool: { async getConnection() { return connection; } } };
}

test('solo Admin registra paquete aprobado y auditoría en una transacción', async () => {
  const { pool, calls } = fakeDatabase();
  const result = await requestPublication({ ...input, pool });
  assert.match(result.jobId, /^[0-9a-f-]{36}$/);
  assert.equal(result.status, 'pendiente');
  assert.equal(result.existing, false);
  const insert = calls.find(call => call.sql?.includes('INSERT INTO publish_jobs'));
  assert.deepEqual(insert.params.slice(1), [documentId, revisionId, actorId, releaseId, contentSha256, '7']);
  assert.ok(calls.some(call => call.sql?.includes('publication.requested')));
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
  let verified = false;
  await assert.rejects(requestPublication({ ...input, pool, role: 'moderador',
    verifyRelease: async () => { verified = true; } }), error => error instanceof ContentError && error.code === 'FORBIDDEN_CHANGE');
  assert.equal(verified, false);
});

test('repetir la solicitud devuelve el trabajo en curso sin crear otro', async () => {
  const existing = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', revision_id: revisionId,
    release_id: releaseId, status: 'ejecutando' };
  const { pool, calls } = fakeDatabase({ pending: [existing] });
  assert.deepEqual(await requestPublication({ ...input, pool }),
    { jobId: existing.id, status: 'ejecutando', existing: true });
  assert.equal(calls.some(call => call.sql?.includes('INSERT INTO publish_jobs')), false);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('conflictos de versión, revisión, contenido y otra solicitud no registran trabajo', async () => {
  const changed = structuredClone(content);
  changed.mision = 'Otro texto aprobado.';
  const cases = [
    fakeDatabase({ version: 8 }),
    fakeDatabase({ currentId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }),
    fakeDatabase({ status: 'borrador' }),
    fakeDatabase({ payload: changed }),
    fakeDatabase({ pending: [{ id: 'otro', revision_id: revisionId, release_id: 'e'.repeat(64), status: 'pendiente' }] }),
  ];
  for (const { pool, calls } of cases) {
    await assert.rejects(requestPublication({ ...input, pool }), error => error instanceof ContentError && error.code === 'CONFLICT');
    assert.equal(calls.some(call => call.sql?.includes('INSERT INTO publish_jobs')), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
  }
});

test('fallo de auditoría revierte la solicitud y un paquete sin prueba se rechaza', async () => {
  const { pool, calls } = fakeDatabase({ failAudit: true });
  await assert.rejects(requestPublication({ ...input, pool }), /auditoría fallida/);
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
  const invalid = fakeDatabase();
  await assert.rejects(requestPublication({ ...input, pool: invalid.pool,
    verifyRelease: async () => ({}) }), error => error instanceof ContentError && error.code === 'INVALID_PACKAGE');
  assert.equal(invalid.calls.length, 0);
});

test('el paquete aprobado real se puede solicitar y uno alterado no abre transacción', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-publication-request-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { pool, calls } = fakeDatabase();
  pool.execute = async () => [[{ document_id: documentId, version: 7, revision_id: revisionId,
    status: 'aprobado', author_id: actorId, schema_version: CONTENT_SCHEMA_VERSION,
    review_reason: null, payload: JSON.stringify(content) }]];
  const releaseRoot = path.join(folder, 'releases');
  const prepared = await prepareApprovedRelease({ pool, releaseRoot });
  const requested = await requestPublication({ pool, releaseRoot, documentId, revisionId,
    expectedVersion: '7', releaseId: prepared.releaseId, actorId, role: 'admin' });
  assert.equal(requested.status, 'pendiente');
  const before = calls.length;
  await writeFile(path.join(releaseRoot, 'versions', prepared.releaseId, 'fuentes.css'), 'alterado');
  await assert.rejects(requestPublication({ pool, releaseRoot, documentId, revisionId,
    expectedVersion: '7', releaseId: prepared.releaseId, actorId, role: 'admin' }), /alterado o incompleto/);
  assert.equal(calls.length, before);
});
