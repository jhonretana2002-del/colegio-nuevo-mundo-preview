import { createHash } from 'node:crypto';
import path from 'node:path';
import { ContentError } from './content-store.mjs';
import { verifyApprovedRelease } from './approved-release.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;

// Reclama un trabajo tras comprobar de nuevo el paquete. No activa el sitio.
export async function startPublicationJob({ pool, releaseRoot, jobId, verifyRelease = verifyApprovedRelease }) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '') || typeof jobId !== 'string' || !uuid.test(jobId)) {
    throw new ContentError('BAD_REQUEST', 'Trabajo o carpeta de versiones inválida.');
  }
  const [candidates] = await pool.execute(
    'SELECT document_id, revision_id, release_id FROM publish_jobs WHERE id = ?', [jobId],
  );
  const candidate = candidates[0];
  if (!candidate || !digest.test(candidate.release_id ?? '')) {
    throw new ContentError('NOT_FOUND', 'El trabajo no tiene un paquete preparado.');
  }
  const proof = await verifyRelease({ pool, releaseRoot, releaseId: candidate.release_id });
  if (!digest.test(proof?.contentSha256 ?? '')) {
    throw new ContentError('INVALID_PACKAGE', 'El paquete no supera la verificación.');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [documents] = await connection.execute(
      'SELECT id, version FROM content_documents WHERE id = ? FOR UPDATE', [candidate.document_id],
    );
    if (!documents.length) throw new ContentError('NOT_FOUND', 'Documento inexistente.');
    const [jobs] = await connection.execute(
      `SELECT id, document_id, revision_id, release_id, content_sha256, document_version, status
         FROM publish_jobs WHERE id = ? FOR UPDATE`, [jobId],
    );
    const job = jobs[0];
    if (!job || job.document_id !== candidate.document_id || job.revision_id !== candidate.revision_id ||
        job.release_id !== candidate.release_id || job.status !== 'pendiente' ||
        job.content_sha256 !== proof.contentSha256 ||
        BigInt(job.document_version ?? -1) !== BigInt(documents[0].version)) {
      throw new ContentError('CONFLICT', 'El trabajo ya no corresponde al paquete aprobado vigente.');
    }
    const [revisions] = await connection.execute(
      `SELECT r.id, r.status, r.payload FROM content_working w
         JOIN content_revisions r ON r.document_id = w.document_id AND r.id = w.revision_id
        WHERE w.document_id = ? FOR UPDATE`, [job.document_id],
    );
    const revision = revisions[0];
    const content = typeof revision?.payload === 'string' ? JSON.parse(revision.payload) : revision?.payload;
    const currentHash = content && createHash('sha256').update(JSON.stringify(content)).digest('hex');
    if (!revision || revision.id !== job.revision_id || revision.status !== 'aprobado' ||
        currentHash !== proof.contentSha256) {
      throw new ContentError('CONFLICT', 'La revisión aprobada cambió antes de iniciar el trabajo.');
    }
    await connection.execute("UPDATE publish_jobs SET status = 'ejecutando' WHERE id = ?", [jobId]);
    await connection.execute(
      `INSERT INTO audit_events (actor_id, action, target_type, target_id, metadata)
       VALUES (NULL, 'publication.started', 'publish_job', ?, ?)`,
      [jobId, JSON.stringify({ releaseId: job.release_id, revisionId: job.revision_id })],
    );
    await connection.commit();
    return { jobId, releaseId: job.release_id, status: 'ejecutando' };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Un trabajo iniciado solo puede cerrarse como fallido tras comprobar que el hosting sirve la revisión anterior.
export async function failPublicationJob({ pool, jobId, reason, verifyRestored }) {
  if (!pool || typeof jobId !== 'string' || !uuid.test(jobId) ||
      typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 1000) {
    throw new ContentError('BAD_REQUEST', 'Trabajo o motivo de fallo inválido.');
  }
  const [candidates] = await pool.execute(
    'SELECT document_id, revision_id, status FROM publish_jobs WHERE id = ?', [jobId],
  );
  const candidate = candidates[0];
  if (!candidate) throw new ContentError('NOT_FOUND', 'Trabajo inexistente.');
  let restoredRevisionId = null;
  let restoredContentSha256 = null;
  if (candidate.status === 'ejecutando') {
    if (typeof verifyRestored !== 'function') {
      throw new ContentError('CONFLICT', 'Compruebe la restauración del sitio antes de cerrar el trabajo.');
    }
    const [published] = await pool.execute(
      `SELECT p.revision_id, r.payload FROM content_publications p
         JOIN content_revisions r ON r.document_id = p.document_id AND r.id = p.revision_id
        WHERE p.document_id = ?`, [candidate.document_id],
    );
    restoredRevisionId = published[0]?.revision_id;
    if (!uuid.test(restoredRevisionId ?? '')) {
      throw new ContentError('CONFLICT', 'No se encontró la revisión pública anterior.');
    }
    const previousContent = typeof published[0].payload === 'string'
      ? JSON.parse(published[0].payload) : published[0].payload;
    restoredContentSha256 = createHash('sha256').update(JSON.stringify(previousContent)).digest('hex');
    const proof = await verifyRestored({ documentId: candidate.document_id,
      revisionId: restoredRevisionId, contentSha256: restoredContentSha256,
      failedRevisionId: candidate.revision_id });
    if (proof?.confirmed !== true || proof?.revisionId !== restoredRevisionId ||
        proof?.contentSha256 !== restoredContentSha256) {
      throw new ContentError('CONFLICT', 'El hosting todavía no muestra la revisión pública anterior.');
    }
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [documents] = await connection.execute(
      'SELECT id FROM content_documents WHERE id = ? FOR UPDATE', [candidate.document_id],
    );
    if (!documents.length) throw new ContentError('NOT_FOUND', 'Documento inexistente.');
    const [jobs] = await connection.execute(
      'SELECT id, document_id, status FROM publish_jobs WHERE id = ? FOR UPDATE', [jobId],
    );
    if (!jobs.length) throw new ContentError('NOT_FOUND', 'Trabajo inexistente.');
    if (jobs[0].document_id !== candidate.document_id || !['pendiente', 'ejecutando'].includes(jobs[0].status) ||
        jobs[0].status !== candidate.status) {
      throw new ContentError('CONFLICT', 'El trabajo ya terminó.');
    }
    if (jobs[0].status === 'ejecutando') {
      const [published] = await connection.execute(
        'SELECT revision_id FROM content_publications WHERE document_id = ? FOR UPDATE', [candidate.document_id],
      );
      if (published[0]?.revision_id !== restoredRevisionId) {
        throw new ContentError('CONFLICT', 'La publicación anterior cambió durante la comprobación.');
      }
    }
    await connection.execute(
      "UPDATE publish_jobs SET status = 'fallido', error_message = ?, finished_at = UTC_TIMESTAMP(6) WHERE id = ?",
      [reason.trim(), jobId],
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_id, action, target_type, target_id, metadata)
       VALUES (NULL, 'publication.failed', 'publish_job', ?, ?)`,
      [jobId, JSON.stringify({ reason: reason.trim() })],
    );
    await connection.commit();
    return { jobId, status: 'fallido' };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Solo un trabajador privado puede llamar esta operación después de confirmar el despliegue real.
// La comprobación del hosting se inyecta deliberadamente: active.json local no prueba qué sitio ve el público.
export async function completePublicationJob({ pool, releaseRoot, jobId, verifyDeployment,
  verifyRelease = verifyApprovedRelease }) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '') || !uuid.test(jobId ?? '') ||
      typeof verifyDeployment !== 'function') {
    throw new ContentError('BAD_REQUEST', 'Faltan el trabajo o la comprobación del despliegue.');
  }
  const [candidates] = await pool.execute(
    'SELECT document_id, revision_id, release_id FROM publish_jobs WHERE id = ?', [jobId],
  );
  const candidate = candidates[0];
  if (!candidate || !digest.test(candidate.release_id ?? '')) {
    throw new ContentError('NOT_FOUND', 'El trabajo no tiene un paquete preparado.');
  }
  const proof = await verifyRelease({ pool, releaseRoot, releaseId: candidate.release_id });
  if (!digest.test(proof?.contentSha256 ?? '')) {
    throw new ContentError('INVALID_PACKAGE', 'El paquete no supera la verificación.');
  }
  const deployed = await verifyDeployment({ releaseId: candidate.release_id, documentId: candidate.document_id,
    revisionId: candidate.revision_id, contentSha256: proof.contentSha256 });
  if (deployed?.releaseId !== candidate.release_id || deployed?.confirmed !== true) {
    throw new ContentError('CONFLICT', 'El despliegue público aún no está confirmado.');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [documents] = await connection.execute(
      'SELECT id, version FROM content_documents WHERE id = ? FOR UPDATE', [candidate.document_id],
    );
    if (!documents.length) throw new ContentError('NOT_FOUND', 'Documento inexistente.');
    const [jobs] = await connection.execute(
      `SELECT id, document_id, revision_id, requested_by, release_id, content_sha256, document_version, status
         FROM publish_jobs WHERE id = ? FOR UPDATE`, [jobId],
    );
    const job = jobs[0];
    if (!job || job.status !== 'ejecutando' || job.document_id !== candidate.document_id ||
        job.revision_id !== candidate.revision_id || job.release_id !== candidate.release_id ||
        job.content_sha256 !== proof.contentSha256 ||
        BigInt(job.document_version ?? -1) !== BigInt(documents[0].version)) {
      throw new ContentError('CONFLICT', 'El trabajo o el contenido cambió antes de confirmar la publicación.');
    }
    const [revisions] = await connection.execute(
      `SELECT r.id, r.status, r.payload FROM content_working w
         JOIN content_revisions r ON r.document_id = w.document_id AND r.id = w.revision_id
        WHERE w.document_id = ? FOR UPDATE`, [job.document_id],
    );
    const revision = revisions[0];
    const content = typeof revision?.payload === 'string' ? JSON.parse(revision.payload) : revision?.payload;
    const currentHash = content && createHash('sha256').update(JSON.stringify(content)).digest('hex');
    if (!revision || revision.id !== job.revision_id || revision.status !== 'aprobado' ||
        currentHash !== proof.contentSha256) {
      throw new ContentError('CONFLICT', 'La aprobación cambió antes de confirmar la publicación.');
    }
    await connection.execute(
      `INSERT INTO content_publications (document_id, revision_id, published_by, published_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(6))
       ON DUPLICATE KEY UPDATE revision_id = VALUES(revision_id), published_by = VALUES(published_by),
         published_at = VALUES(published_at)`,
      [job.document_id, job.revision_id, job.requested_by],
    );
    await connection.execute(
      "UPDATE publish_jobs SET status = 'exitoso', finished_at = UTC_TIMESTAMP(6) WHERE id = ?", [jobId],
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_id, action, target_type, target_id, metadata)
       VALUES (NULL, 'publication.completed', 'publish_job', ?, ?)`,
      [jobId, JSON.stringify({ releaseId: job.release_id, revisionId: job.revision_id })],
    );
    await connection.commit();
    return { jobId, releaseId: job.release_id, status: 'exitoso' };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
