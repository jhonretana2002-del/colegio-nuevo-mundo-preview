import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabasePool } from './db.mjs';
import { activateRelease, readActiveRelease, restorePreviousRelease, verifyActiveRelease } from './release-store.mjs';
import { startPublicationJob, completePublicationJob, failPublicationJob } from './publication-jobs.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function publicationWorkerConfig(env = process.env) {
  if (!path.isAbsolute(env.RELEASE_ROOT ?? '') || !uuid.test(env.PUBLICATION_JOB_ID ?? '')) {
    throw new Error('Configure RELEASE_ROOT absoluto y PUBLICATION_JOB_ID.');
  }
  const baseUrl = new URL(env.PUBLIC_SITE_URL ?? '');
  if (baseUrl.protocol !== 'https:' || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash ||
      !/^\/[a-zA-Z0-9/_-]+\/$/.test(baseUrl.pathname)) {
    throw new Error('PUBLIC_SITE_URL debe ser la dirección HTTPS pública con ruta final / y sin parámetros.');
  }
  return { releaseRoot: env.RELEASE_ROOT, jobId: env.PUBLICATION_JOB_ID, publicBaseUrl: baseUrl.href };
}

export async function verifyPublicProof(publicBaseUrl, expected, { fetchSite = fetch, timeoutMs = 15000 } = {}) {
  const endpoint = new URL('__release-proof', publicBaseUrl);
  const response = await fetchSite(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (response.status !== 200 || response.headers.get('cache-control') !== 'no-store') {
    throw new Error('El sitio público no confirmó la versión activa.');
  }
  const proof = await response.json();
  if (!expected || Object.entries(expected).some(([key, value]) => proof[key] !== value)) {
    throw new Error('La versión pública no coincide con la revisión solicitada.');
  }
  return { ...proof, confirmed: true };
}

// Se ejecuta una vez por trabajo. El servidor público lee active.json en cada solicitud.
export async function runPublicationJob({ pool, releaseRoot, jobId, publicBaseUrl, fetchSite = fetch,
  start = startPublicationJob, complete = completePublicationJob, fail = failPublicationJob,
  activate = activateRelease, restore = restorePreviousRelease } = {}) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '') || !uuid.test(jobId ?? '') || !publicBaseUrl) {
    throw new Error('Faltan los datos del trabajo de publicación.');
  }
  const previous = await verifyActiveRelease(releaseRoot);
  if (!previous) throw new Error('Instale y compruebe una versión inicial antes de procesar publicaciones.');
  const previousProof = await verifyPublicProof(publicBaseUrl, { releaseId: previous.releaseId }, { fetchSite });
  const started = await start({ pool, releaseRoot, jobId });
  try {
    await activate(releaseRoot, started.releaseId);
    return await complete({ pool, releaseRoot, jobId,
      verifyDeployment: expected => verifyPublicProof(publicBaseUrl, expected, { fetchSite }) });
  } catch (publicationError) {
    try {
      const active = await readActiveRelease(releaseRoot);
      if (active?.releaseId === started.releaseId && started.releaseId !== previous.releaseId) {
        if (active.previousReleaseId !== previous.releaseId) throw new Error('La versión anterior cambió durante el trabajo.');
        await restore(releaseRoot);
      } else if (active?.releaseId !== previous.releaseId) {
        throw new Error('Otra versión se activó durante el trabajo.');
      }
      await fail({ pool, jobId, reason: `Fallo al publicar: ${String(publicationError.message ?? publicationError)}`.slice(0, 1000),
        verifyRestored: expected => {
          for (const key of ['documentId', 'revisionId', 'contentSha256']) {
            if (expected[key] !== previousProof[key]) throw new Error('La versión previa no coincide con la publicación registrada.');
          }
          return verifyPublicProof(publicBaseUrl, {
            releaseId: previous.releaseId, documentId: expected.documentId,
            revisionId: expected.revisionId, contentSha256: expected.contentSha256,
          }, { fetchSite });
        } });
    } catch (restorationError) {
      throw new AggregateError([publicationError, restorationError],
        'No se pudo comprobar la restauración; el trabajo permanece en ejecución para revisión manual.');
    }
    return { jobId, status: 'fallido', reason: publicationError.message };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = publicationWorkerConfig();
  const pool = await createDatabasePool();
  try { console.log(JSON.stringify(await runPublicationJob({ pool, ...config }))); }
  finally { await pool.end(); }
}
