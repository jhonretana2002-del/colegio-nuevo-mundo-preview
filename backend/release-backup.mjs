import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { activateRelease, listReleaseVersions, prepareRelease, readActiveRelease, validateReleaseRoot, verifyActiveRelease } from './release-store.mjs';

function sameState(left, right) {
  return left?.releaseId === right?.releaseId && left?.previousReleaseId === right?.previousReleaseId;
}

export async function backupReleaseStore({ releaseRoot, backupRoot }) {
  if (!path.isAbsolute(releaseRoot ?? '') || !path.isAbsolute(backupRoot ?? '')) {
    throw new Error('Se requieren rutas absolutas para versiones y respaldo.');
  }
  const source = await validateReleaseRoot(releaseRoot);
  const backup = await validateReleaseRoot(backupRoot);
  if (backup === source || backup.startsWith(source + path.sep) || source.startsWith(backup + path.sep)) {
    throw new Error('El respaldo debe estar separado de las versiones originales.');
  }
  if (await lstat(backup).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) {
    throw new Error('La carpeta de respaldo ya existe.');
  }
  const ids = await listReleaseVersions(source);
  if (!ids.length) throw new Error('No hay versiones para respaldar.');
  const original = await verifyActiveRelease(source);
  const temporary = path.join(path.dirname(backup), `.cnm-respaldo-${randomUUID()}`);
  await mkdir(temporary);
  try {
    for (const releaseId of ids) {
      const copy = await prepareRelease({ stageRoot: path.join(source, 'versions', releaseId), releaseRoot: temporary });
      if (copy.releaseId !== releaseId) throw new Error('Una versión cambió durante el respaldo.');
    }
    if (original?.previousReleaseId) await activateRelease(temporary, original.previousReleaseId);
    if (original) await activateRelease(temporary, original.releaseId);
    if (JSON.stringify(await listReleaseVersions(source)) !== JSON.stringify(ids)) {
      throw new Error('La lista de versiones cambió durante el respaldo.');
    }
    if (!sameState(await readActiveRelease(source), original)) throw new Error('La versión activa cambió durante el respaldo.');
    if (!sameState(await verifyActiveRelease(temporary), original)) throw new Error('El respaldo no conserva la versión activa.');
    await rename(temporary, backup);
    return { backupRoot: backup, versions: ids.length, activeReleaseId: original?.releaseId ?? null };
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}
