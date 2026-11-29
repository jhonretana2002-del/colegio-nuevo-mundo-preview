import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getWorking } from './content-store.mjs';
import { mediaKeys, stagePreview } from './stage-preview.mjs';
import { prepareRelease, verifyPreparedRelease } from './release-store.mjs';
import { ContentError } from './content-store.mjs';
import { publicLocation } from './public-location.mjs';

function approved(revision) {
  if (!revision || revision.status !== 'aprobado') {
    throw new ContentError('CONFLICT', 'La revisión actual debe estar aprobada antes de preparar una versión pública.');
  }
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(revision.revisionId ?? '')) {
    throw new ContentError('CONFLICT', 'El identificador de la revisión aprobada es inválido.');
  }
  return revision;
}

async function assertCurrent(pool, loadWorking, first) {
  const current = approved(await loadWorking(pool));
  if (current.revisionId !== first.revisionId || current.version !== first.version) {
    throw new ContentError('CONFLICT', 'La revisión aprobada cambió durante la preparación. Vuelva a intentarlo.');
  }
}

async function mediaRecords(pool, content) {
  const keys = mediaKeys(content);
  if (!keys.length) return [];
  const [rows] = await pool.execute(
    `SELECT storage_key, checksum_sha256 FROM media_assets WHERE storage_key IN (${keys.map(() => '?').join(',')})`, keys,
  );
  return rows;
}

// Prepara archivos públicos verificables; no activa una versión ni mueve content_publications.
export async function prepareApprovedRelease({ pool, mediaRoot, releaseRoot, loadWorking = getWorking,
  buildStage = stagePreview, storeRelease = prepareRelease, outputPublicUrl = process.env.PUBLIC_SITE_URL ?? null }) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '')) throw new Error('Se requieren MariaDB y una carpeta absoluta de versiones.');
  const first = approved(await loadWorking(pool));
  const sourceRevision = { documentId: first.documentId, revisionId: first.revisionId, version: first.version };
  const outputBasePath = outputPublicUrl === null ? first.content.basePath : publicLocation(outputPublicUrl).basePath;
  const workspace = await mkdtemp(path.join(tmpdir(), 'cnm-publicacion-'));
  const stageRoot = path.join(workspace, 'sitio');
  try {
    const records = await mediaRecords(pool, first.content);
    await buildStage({ content: first.content, outputRoot: stageRoot, mediaRoot, mediaRecords: records,
      sourceRevision, outputPublicUrl });
    await assertCurrent(pool, loadWorking, first);
    const release = await storeRelease({ stageRoot, releaseRoot });
    await assertCurrent(pool, loadWorking, first);
    const manifest = await verifyPreparedRelease(releaseRoot, release.releaseId, first.content, sourceRevision, outputBasePath);
    await assertCurrent(pool, loadWorking, first);
    return { documentId: first.documentId, revisionId: first.revisionId, version: first.version,
      releaseId: release.releaseId, contentSha256: manifest.contentSha256, existing: release.existing };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

export async function verifyApprovedRelease({ pool, releaseRoot, releaseId, loadWorking = getWorking,
  outputPublicUrl = process.env.PUBLIC_SITE_URL ?? null }) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '')) throw new Error('Se requieren MariaDB y una carpeta absoluta de versiones.');
  const revision = approved(await loadWorking(pool));
  const sourceRevision = { documentId: revision.documentId, revisionId: revision.revisionId, version: revision.version };
  const outputBasePath = outputPublicUrl === null ? revision.content.basePath : publicLocation(outputPublicUrl).basePath;
  const result = await verifyPreparedRelease(releaseRoot, releaseId, revision.content, sourceRevision, outputBasePath);
  await assertCurrent(pool, loadWorking, revision);
  return result;
}
