import { backupReleaseStore } from './release-backup.mjs';

const [releaseRoot, backupRoot] = process.argv.slice(2);
if (!releaseRoot || !backupRoot || process.argv.length !== 4) {
  throw new Error('Uso: node backend/backup-release.mjs VERSIONES_ABSOLUTAS RESPALDO_ABSOLUTO_NUEVO');
}
const result = await backupReleaseStore({ releaseRoot, backupRoot });
console.log(`Respaldo verificado: ${result.versions} versión(es) en ${result.backupRoot}.`);
console.log(`Versión activa conservada: ${result.activeReleaseId ?? 'ninguna'}.`);
