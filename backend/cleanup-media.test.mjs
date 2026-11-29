import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanupUnusedMedia, planUnusedMedia } from './cleanup-media.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const key = `uploads/${id}.webp`;
const variant = `uploads/${id}-480.webp`;
const old = { id, storage_key: key, created_at: '2026-11-01T00:00:00Z' };
const now = new Date('2026-11-29T00:00:00Z');

function fakePool({ failAudit = false, addedReference = false } = {}) {
  let assets = [old];
  let revisions = [];
  let pendingDelete = null;
  let revisionReads = 0;
  const variants = [{ asset_id: id, storage_key: variant }];
  const execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT id, storage_key, created_at FROM media_assets')) return [sql.includes('WHERE id') ? assets.filter(row => row.id === params[0]) : assets];
    if (sql.startsWith('SELECT payload FROM content_revisions')) {
      revisionReads++;
      return [addedReference && revisionReads > 1 ? [{ payload: JSON.stringify({ hero: { imagen: key } }) }] : revisions];
    }
    if (sql.startsWith('SELECT asset_id, storage_key FROM media_variants')) return [sql.includes('WHERE asset_id') ? variants.filter(row => row.asset_id === params[0]) : variants];
    if (sql.startsWith('DELETE FROM media_assets')) { pendingDelete = params[0]; return [{ affectedRows: 1 }]; }
    if (sql.startsWith('INSERT INTO audit_events')) {
      if (failAudit) throw new Error('auditoría fallida');
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  };
  const connection = {
    async beginTransaction() {}, execute,
    async commit() { assets = assets.filter(row => row.id !== pendingDelete); pendingDelete = null; },
    async rollback() { pendingDelete = null; },
    release() {},
  };
  return {
    pool: { execute, async getConnection() { return connection; } },
    setRevisions(value) { revisions = value; },
    assets() { return assets; },
  };
}

test('solo considera cargas antiguas nunca usadas en una revisión', () => {
  const recent = { ...old, id: '22222222-2222-4222-8222-222222222222', storage_key: 'uploads/22222222-2222-4222-8222-222222222222.webp', created_at: '2026-11-28T00:00:00Z' };
  assert.deepEqual(planUnusedMedia([old, recent], [], [{ asset_id: id, storage_key: variant }], now), [{ id, storageKey: key, files: [key, variant] }]);
  assert.deepEqual(planUnusedMedia([old], [{ payload: JSON.stringify({ noticia: { imagen: key } }) }], [], now), []);
  assert.throws(() => planUnusedMedia([{ ...old, storage_key: 'uploads/../fuera.webp' }], [], [], now), /ruta inválida/);
});

test('la inspección no borra archivos y la aplicación retira original y variante', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-cleanup-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(path.join(folder, `${id}.webp`), 'original');
  await writeFile(path.join(folder, `${id}-480.webp`), 'variante');
  const db = fakePool();
  const preview = await cleanupUnusedMedia(db.pool, { mediaRoot: folder, now });
  assert.equal(preview.dryRun, true);
  assert.equal(preview.candidates.length, 1);
  assert.equal(await readFile(path.join(folder, `${id}.webp`), 'utf8'), 'original');
  const applied = await cleanupUnusedMedia(db.pool, { mediaRoot: folder, apply: true, now });
  assert.deepEqual(applied.removed, [id]);
  assert.deepEqual(db.assets(), []);
  assert.deepEqual(await readdir(folder), []);
});

test('un fallo de auditoría restaura los archivos y la fila', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-cleanup-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(path.join(folder, `${id}.webp`), 'original');
  await writeFile(path.join(folder, `${id}-480.webp`), 'variante');
  const db = fakePool({ failAudit: true });
  await assert.rejects(cleanupUnusedMedia(db.pool, { mediaRoot: folder, apply: true, now }), /auditoría fallida/);
  assert.equal(db.assets().length, 1);
  assert.deepEqual((await readdir(folder)).sort(), [`${id}.webp`, `${id}-480.webp`].sort());
});

test('una variante ausente restaura el original antes de cancelar', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-cleanup-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(path.join(folder, `${id}.webp`), 'original');
  const db = fakePool();
  await assert.rejects(cleanupUnusedMedia(db.pool, { mediaRoot: folder, apply: true, now }), /ENOENT/);
  assert.equal(db.assets().length, 1);
  assert.deepEqual(await readdir(folder), [`${id}.webp`]);
});

test('una referencia guardada durante la inspección cancela la limpieza', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-cleanup-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(path.join(folder, `${id}.webp`), 'original');
  const db = fakePool({ addedReference: true });
  const result = await cleanupUnusedMedia(db.pool, { mediaRoot: folder, apply: true, now });
  assert.deepEqual(result.removed, []);
  assert.equal(db.assets().length, 1);
  assert.equal(await readFile(path.join(folder, `${id}.webp`), 'utf8'), 'original');
});
