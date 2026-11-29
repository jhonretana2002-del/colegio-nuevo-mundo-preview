import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { ContentError } from './content-store.mjs';
import { verifyApprovedRelease } from './approved-release.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;

export async function getPublicationStatus({ pool, documentId, revisionId, role }) {
  if (role !== 'admin') throw new ContentError('FORBIDDEN_CHANGE', 'Solo Admin puede consultar una solicitud de publicación.');
  if (!pool || !uuid.test(documentId ?? '') || !uuid.test(revisionId ?? '')) {
    throw new ContentError('BAD_REQUEST', 'Documento o revisión inválidos.');
  }
  const [jobs] = await pool.execute(
    `SELECT id, status FROM publish_jobs WHERE document_id = ? AND revision_id = ?
      ORDER BY created_at DESC, id DESC LIMIT 1`, [documentId, revisionId],
  );
  return jobs.length ? { jobId: jobs[0].id, status: jobs[0].status } : { jobId: null, status: null };
}

// Registra una intención verificable. Ningún paso de esta función activa o despliega archivos.
export async function requestPublication({ pool, releaseRoot, documentId, revisionId, expectedVersion,
  releaseId, actorId, role, verifyRelease = verifyApprovedRelease }) {
  if (role !== 'admin') throw new ContentError('FORBIDDEN_CHANGE', 'Solo Admin puede solicitar una publicación.');
  if (!pool || !path.isAbsolute(releaseRoot ?? '') || typeof documentId !== 'string' || !uuid.test(documentId) ||
      typeof revisionId !== 'string' || !uuid.test(revisionId) || typeof actorId !== 'string' || !uuid.test(actorId) ||
      typeof releaseId !== 'string' || !digest.test(releaseId) ||
      !/^(0|[1-9]\d{0,19})$/.test(String(expectedVersion ?? ''))) {
    throw new ContentError('BAD_REQUEST', 'Documento, revisión, versión o paquete inválido.');
  }
  const proof = await verifyRelease({ pool, releaseRoot, releaseId });
  if (!digest.test(proof?.contentSha256 ?? '')) {
    throw new ContentError('INVALID_PACKAGE', 'El paquete no tiene un contenido verificado.');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [documents] = await connection.execute(
      'SELECT id, version FROM content_documents WHERE id = ? FOR UPDATE', [documentId],
    );
    if (!documents.length) throw new ContentError('NOT_FOUND', 'Documento inexistente.');
    if (BigInt(documents[0].version) !== BigInt(expectedVersion)) {
      throw new ContentError('CONFLICT', 'Otro editor guardó cambios. Recargue la página.');
    }
    const [revisions] = await connection.execute(
      `SELECT r.id, r.status, r.payload FROM content_working w
         JOIN content_revisions r ON r.document_id = w.document_id AND r.id = w.revision_id
        WHERE w.document_id = ? FOR UPDATE`, [documentId],
    );
    const revision = revisions[0];
    if (!revision || revision.id !== revisionId || revision.status !== 'aprobado') {
      throw new ContentError('CONFLICT', 'La revisión aprobada ya no es la actual. Recargue la página.');
    }
    const content = typeof revision.payload === 'string' ? JSON.parse(revision.payload) : revision.payload;
    const currentHash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    if (currentHash !== proof.contentSha256) {
      throw new ContentError('CONFLICT', 'El contenido aprobado cambió durante la comprobación.');
    }
    const [pending] = await connection.execute(
      `SELECT id, revision_id, release_id, status FROM publish_jobs
        WHERE document_id = ? AND status IN ('pendiente','ejecutando') FOR UPDATE`, [documentId],
    );
    if (pending.length) {
      if (pending.length !== 1 || pending[0].revision_id !== revisionId || pending[0].release_id !== releaseId) {
        throw new ContentError('CONFLICT', 'Ya existe otra solicitud de publicación en curso.');
      }
      await connection.commit();
      return { jobId: pending[0].id, status: pending[0].status, existing: true };
    }
    const jobId = randomUUID();
    await connection.execute(
      `INSERT INTO publish_jobs (id, document_id, revision_id, requested_by, status, release_id, content_sha256, document_version)
       VALUES (?, ?, ?, ?, 'pendiente', ?, ?, ?)`,
      [jobId, documentId, revisionId, actorId, releaseId, proof.contentSha256, expectedVersion],
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_id, action, target_type, target_id, metadata)
       VALUES (?, 'publication.requested', 'publish_job', ?, ?)`,
      [actorId, jobId, JSON.stringify({ documentId, revisionId, releaseId, version: String(expectedVersion) })],
    );
    await connection.commit();
    return { jobId, status: 'pendiente', existing: false };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
