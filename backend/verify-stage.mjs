import path from 'node:path';
import { verifyStageManifest } from './stage-manifest.mjs';

const folder = process.argv[2];
if (!path.isAbsolute(folder ?? '') || process.argv.length !== 3) {
  throw new Error('Uso: node verify-stage.mjs RUTA_ABSOLUTA_DE_LA_COPIA');
}
const result = await verifyStageManifest(folder);
console.log(`Copia íntegra: ${result.files} archivos. Contenido SHA-256: ${result.contentSha256}.`);
if (result.sourceRevision) {
  console.log(`Origen: revisión ${result.sourceRevision.revisionId}, versión de lectura ${result.sourceRevision.version}, ruta ${result.outputBasePath}.`);
}
