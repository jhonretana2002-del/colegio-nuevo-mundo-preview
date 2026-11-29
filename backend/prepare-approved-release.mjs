import path from 'node:path';
import { createDatabasePool } from './db.mjs';
import { prepareApprovedRelease } from './approved-release.mjs';

const releaseRoot = process.argv[2];
if (!path.isAbsolute(releaseRoot ?? '') || process.argv.length !== 3) {
  throw new Error('Uso: node backend/prepare-approved-release.mjs RUTA_ABSOLUTA_DE_VERSIONES');
}
const pool = await createDatabasePool();
try {
  const result = await prepareApprovedRelease({ pool, mediaRoot: process.env.MEDIA_ROOT, releaseRoot });
  console.log(`Revisión aprobada ${result.revisionId}, versión ${result.version}: paquete ${result.releaseId} ${result.existing ? 'ya existente' : 'preparado'}.`);
  console.log('El paquete no se activó ni se publicó.');
} finally {
  await pool.end();
}
