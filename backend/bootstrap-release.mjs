import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabasePool } from './db.mjs';
import { getPublished } from './content-store.mjs';
import { mediaKeys, stagePreview } from './stage-preview.mjs';
import { activateRelease, prepareRelease, verifyActiveRelease, verifyPreparedRelease } from './release-store.mjs';
import { publicLocation } from './public-location.mjs';
import { verifyPublicProof } from './publication-worker.mjs';

// Instala una sola vez la revisión ya registrada como pública en MariaDB.
// Las publicaciones posteriores se realizan desde el panel y su cola automática.
export async function bootstrapRelease({ pool, mediaRoot, releaseRoot, outputPublicUrl,
  publicBaseUrl = outputPublicUrl, loadPublished = getPublished, fetchSite = fetch } = {}) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '')) throw new Error('Se requieren MariaDB y RELEASE_ROOT absoluto.');
  const location = publicLocation(outputPublicUrl);
  const [pending] = await pool.execute(
    "SELECT id FROM publish_jobs WHERE status IN ('pendiente','ejecutando') LIMIT 1",
  );
  if (pending.length) throw new Error('Hay una publicación en curso; no se puede instalar la versión inicial.');
  const published = await loadPublished(pool);
  const sourceRevision = { documentId: published.documentId, revisionId: published.revisionId,
    version: String(published.version) };
  const keys = mediaKeys(published.content);
  const [mediaRecords] = keys.length
    ? await pool.execute(`SELECT storage_key, checksum_sha256 FROM media_assets WHERE storage_key IN (${keys.map(() => '?').join(',')})`, keys)
    : [[]];
  const workspace = await mkdtemp(path.join(tmpdir(), 'cnm-inicial-'));
  try {
    const stageRoot = path.join(workspace, 'sitio');
    await stagePreview({ content: published.content, outputRoot: stageRoot, mediaRoot,
      mediaRecords, sourceRevision, outputPublicUrl: location.publicUrl });
    const release = await prepareRelease({ stageRoot, releaseRoot });
    const verified = await verifyPreparedRelease(releaseRoot, release.releaseId, published.content,
      sourceRevision, location.basePath);
    const current = await loadPublished(pool);
    if (current.revisionId !== published.revisionId || current.documentId !== published.documentId ||
        createHash('sha256').update(JSON.stringify(current.content)).digest('hex') !== verified.contentSha256) {
      throw new Error('La publicación registrada cambió durante la instalación inicial.');
    }
    const active = await verifyActiveRelease(releaseRoot);
    if (active && active.releaseId !== release.releaseId) {
      throw new Error('Ya existe otra versión activa. La instalación inicial no puede reemplazarla.');
    }
    if (!active) await activateRelease(releaseRoot, release.releaseId);
    await verifyPublicProof(publicBaseUrl, { releaseId: release.releaseId,
      documentId: published.documentId, revisionId: published.revisionId,
      contentSha256: verified.contentSha256 }, { fetchSite });
    return { releaseId: release.releaseId, revisionId: published.revisionId, existing: Boolean(active) };
  } finally { await rm(workspace, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pool = await createDatabasePool();
  try {
    const result = await bootstrapRelease({ pool, mediaRoot: process.env.MEDIA_ROOT,
      releaseRoot: process.env.RELEASE_ROOT, outputPublicUrl: process.env.PUBLIC_SITE_URL });
    console.log(`Versión pública inicial comprobada: ${result.releaseId}.`);
  } finally { await pool.end(); }
}
