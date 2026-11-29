import path from 'node:path';
import { verifyReleaseStore } from './release-store.mjs';

const folder = process.argv[2];
if (!path.isAbsolute(folder ?? '') || process.argv.length !== 3) {
  throw new Error('Uso: node backend/verify-release-store.mjs VERSIONES_O_RESPALDO_ABSOLUTOS');
}
const result = await verifyReleaseStore(folder);
console.log(`Almacén íntegro: ${result.versions} versión(es). Activa: ${result.activeReleaseId ?? 'ninguna'}. Anterior: ${result.previousReleaseId ?? 'ninguna'}.`);
