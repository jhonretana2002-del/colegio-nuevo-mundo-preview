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

// Registra un fallo del trabajador o una cancelación operativa sin mover content_publications.
export async function failPublicationJob({ pool, jobId, reason }) {
  if (!pool || typeof jobId !== 'string' || !uuid.test(jobId) ||
      typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 1000) {
    throw new ContentError('BAD_REQUEST', 'Trabajo o motivo de fallo inválido.');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [jobs] = await connection.execute('SELECT id, status FROM publish_jobs WHERE id = ? FOR UPDATE', [jobId]);
    if (!jobs.length) throw new ContentError('NOT_FOUND', 'Trabajo inexistente.');
    if (!['pendiente', 'ejecutando'].includes(jobs[0].status)) {
      throw new ContentError('CONFLICT', 'El trabajo ya terminó.');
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
