import path from 'node:path';
import { createDatabasePool } from './db.mjs';
import { verifyApprovedRelease } from './approved-release.mjs';

const [releaseRoot, releaseId] = process.argv.slice(2);
if (!path.isAbsolute(releaseRoot ?? '') || !/^[0-9a-f]{64}$/.test(releaseId ?? '') || process.argv.length !== 4) {
  throw new Error('Uso: node backend/verify-approved-release.mjs VERSIONES_ABSOLUTAS ID_DE_PAQUETE');
}
const pool = await createDatabasePool();
try {
  const result = await verifyApprovedRelease({ pool, releaseRoot, releaseId });
  console.log(`Paquete íntegro de la revisión aprobada vigente: ${result.releaseId}. Archivos: ${result.files}.`);
  console.log('Esta comprobación no activa ni publica el paquete.');
} finally {
  await pool.end();
}
