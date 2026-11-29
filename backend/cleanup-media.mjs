import { randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { uploadedMediaKeys } from '../lib/media-usage.mjs';
import { createDatabasePool } from './db.mjs';

const WAIT_MS = 7 * 24 * 60 * 60 * 1000;
const ASSET = /^uploads\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(?:jpg|png|webp|mp4)$/;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function contentOf(row) {
  if (typeof row.payload === 'string') return JSON.parse(row.payload);
  if (Buffer.isBuffer(row.payload)) return JSON.parse(row.payload.toString('utf8'));
  if (row.payload && typeof row.payload === 'object') return row.payload;
  throw new Error('Una revisión tiene contenido inválido; se detiene la limpieza.');
}

export function planUnusedMedia(assets, revisions, variants = [], now = new Date()) {
  const timestamp = new Date(now).getTime();
  if (!Number.isFinite(timestamp)) throw new Error('Fecha de revisión inválida.');
  const used = new Set(revisions.flatMap(row => uploadedMediaKeys(contentOf(row))));
  const byAsset = new Map();
  for (const row of variants) {
    if (!/^uploads\/[0-9a-f-]+-480\.webp$/.test(row.storage_key) || row.storage_key !== `uploads/${row.asset_id}-480.webp`) {
      throw new Error('Una variante tiene una ruta inválida; se detiene la limpieza.');
    }
    if (!byAsset.has(row.asset_id)) byAsset.set(row.asset_id, []);
    byAsset.get(row.asset_id).push(row.storage_key);
  }
  return assets.filter(row => {
    const match = ASSET.exec(row.storage_key);
    if (!match || match[1] !== row.id) throw new Error('Un medio tiene una ruta inválida; se detiene la limpieza.');
    const created = new Date(row.created_at).getTime();
    if (!Number.isFinite(created)) throw new Error('Un medio tiene una fecha inválida; se detiene la limpieza.');
    return timestamp - created >= WAIT_MS && !used.has(row.storage_key);
  }).map(row => ({ id: row.id, storageKey: row.storage_key, files: [row.storage_key, ...(byAsset.get(row.id) ?? [])] }));
}

async function inventory(pool, now) {
  const [assets] = await pool.execute('SELECT id, storage_key, created_at FROM media_assets ORDER BY created_at');
  const [revisions] = await pool.execute('SELECT payload FROM content_revisions');
  const [variants] = await pool.execute('SELECT asset_id, storage_key FROM media_variants');
  return planUnusedMedia(assets, revisions, variants, now);
}

export async function cleanupUnusedMedia(pool, { mediaRoot, apply = false, now = new Date() }) {
  if (!path.isAbsolute(mediaRoot ?? '')) throw new Error('MEDIA_ROOT debe ser una carpeta absoluta dedicada fuera del repositorio.');
  const storageRoot = await realpath(mediaRoot);
  const actualProjectRoot = await realpath(projectRoot);
  if (storageRoot === path.parse(storageRoot).root || storageRoot === actualProjectRoot || storageRoot.startsWith(actualProjectRoot + path.sep)) {
    throw new Error('MEDIA_ROOT debe ser una carpeta absoluta dedicada fuera del repositorio.');
  }
  const candidates = await inventory(pool, now);
  if (!apply) return { candidates, removed: [], dryRun: true };
  const removed = [];
  const warnings = [];
  for (const candidate of candidates) {
    const connection = await pool.getConnection();
    const quarantine = path.join(storageRoot, `.cleanup-${randomUUID()}`);
    if (!quarantine.startsWith(storageRoot + path.sep)) throw new Error('Carpeta temporal fuera de MEDIA_ROOT.');
    const moved = [];
    let committed = false;
    let commitStarted = false;
    let safeToRemoveQuarantine = true;
    try {
      await connection.beginTransaction();
      const [assets] = await connection.execute('SELECT id, storage_key, created_at FROM media_assets WHERE id = ? FOR UPDATE', [candidate.id]);
      if (!assets.length) { await connection.rollback(); continue; }
      const [revisions] = await connection.execute('SELECT payload FROM content_revisions');
      const [variants] = await connection.execute('SELECT asset_id, storage_key FROM media_variants WHERE asset_id = ? FOR UPDATE', [candidate.id]);
      const current = planUnusedMedia(assets, revisions, variants, now)[0];
      if (!current || current.storageKey !== candidate.storageKey) { await connection.rollback(); continue; }
      await mkdir(quarantine, { recursive: false });
      for (const key of current.files) {
        const name = key.slice('uploads/'.length);
        const source = path.join(storageRoot, name);
        if (!(await lstat(source)).isFile()) throw new Error(`Archivo no regular: ${key}`);
        const destination = path.join(quarantine, name);
        await rename(source, destination);
        moved.push({ source, destination });
      }
      const [deleted] = await connection.execute('DELETE FROM media_assets WHERE id = ?', [candidate.id]);
      if (deleted.affectedRows !== 1) throw new Error('El medio cambió durante la limpieza.');
      await connection.execute("INSERT INTO audit_events (actor_id, action, target_type, target_id) VALUES (NULL, 'media.orphan_cleaned', 'media_asset', ?)", [candidate.id]);
      commitStarted = true;
      await connection.commit();
      committed = true;
      removed.push(candidate.id);
    } catch (error) {
      if (commitStarted && !committed) {
        safeToRemoveQuarantine = false;
        throw new Error(`No se pudo confirmar el estado de la base; revise ${quarantine} antes de continuar.`, { cause: error });
      }
      if (!committed) {
        await connection.rollback();
        try { for (const file of moved.reverse()) await rename(file.destination, file.source); }
        catch (restoreError) {
          safeToRemoveQuarantine = false;
          throw new AggregateError([error, restoreError], `No se pudieron restaurar todos los archivos de ${quarantine}.`);
        }
      }
      throw error;
    } finally {
      connection.release();
      if (safeToRemoveQuarantine) await rm(quarantine, { recursive: true, force: true }).catch(() => warnings.push(`Revise la carpeta temporal ${quarantine}.`));
    }
  }
  return { candidates, removed, warnings, dryRun: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const apply = process.argv.slice(2).includes('--apply');
  if (process.argv.slice(2).some(arg => arg !== '--apply')) throw new Error('Uso: node cleanup-media.mjs [--apply]');
  const pool = await createDatabasePool();
  try {
    const result = await cleanupUnusedMedia(pool, { mediaRoot: process.env.MEDIA_ROOT, apply });
    console.log(apply ? `Archivos huérfanos retirados: ${result.removed.length}.` : `Inspección: ${result.candidates.length} cargas huérfanas antiguas. Use --apply solo con el panel detenido y un respaldo reciente.`);
    if (!apply) for (const item of result.candidates) console.log(`- ${item.storageKey} · ${item.files.length} archivo(s)`);
    for (const warning of result.warnings ?? []) console.warn(warning);
  } finally { await pool.end(); }
}
