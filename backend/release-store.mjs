import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { verifyStageManifest } from './stage-manifest.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseIdPattern = /^[0-9a-f]{64}$/;

async function checkedRoot(folder) {
  if (!path.isAbsolute(folder ?? '')) throw new Error('Se requiere una carpeta absoluta.');
  const declared = path.resolve(folder);
  const item = await lstat(declared).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (item && !item.isDirectory()) throw new Error('Se requiere una carpeta normal, sin enlaces.');
  const root = path.join(await realpath(path.dirname(declared)), path.basename(declared));
  if (root === path.parse(root).root || root === repository || root.startsWith(repository + path.sep)) {
    throw new Error('Las versiones deben guardarse fuera del repositorio en una carpeta dedicada.');
  }
  return root;
}

export const validateReleaseRoot = checkedRoot;

function releaseFolder(root, releaseId) {
  if (!releaseIdPattern.test(releaseId ?? '')) throw new Error('Identificador de versión inválido.');
  return path.join(root, 'versions', releaseId);
}

async function checkedVersions(root, create = false) {
  const versions = path.join(root, 'versions');
  if (create) await mkdir(versions, { recursive: true });
  const item = await lstat(versions);
  if (!item.isDirectory()) throw new Error('La carpeta de versiones debe ser una carpeta normal, sin enlaces.');
  return versions;
}

export async function listReleaseVersions(releaseRoot) {
  const root = await checkedRoot(releaseRoot);
  const entries = await readdir(await checkedVersions(root), { withFileTypes: true });
  if (entries.some(entry => !entry.isDirectory() || !releaseIdPattern.test(entry.name))) {
    throw new Error('La carpeta de versiones contiene una entrada inválida.');
  }
  return entries.map(entry => entry.name).sort();
}

async function releaseDigest(folder) {
  await verifyStageManifest(folder);
  return createHash('sha256').update(await readFile(path.join(folder, 'stage-manifest.json'))).digest('hex');
}

export async function prepareRelease({ stageRoot, releaseRoot }) {
  const stage = await checkedRoot(stageRoot);
  const root = await checkedRoot(releaseRoot);
  if (root === stage || root.startsWith(stage + path.sep) || stage.startsWith(root + path.sep)) {
    throw new Error('La carpeta de versiones debe estar separada de la copia preparada.');
  }
  const releaseId = await releaseDigest(stage);
  const versions = await checkedVersions(root, true);
  const destination = releaseFolder(root, releaseId);
  const existing = await lstat(destination).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing && !existing.isDirectory()) throw new Error('La ruta de la versión existente no es una carpeta normal.');
  if (existing) {
    if (await releaseDigest(destination) !== releaseId) throw new Error('La versión existente cambió en disco.');
    return { releaseId, folder: destination, existing: true };
  }
  const temporary = path.join(versions, `.preparando-${randomUUID()}`);
  try {
    await cp(stage, temporary, { recursive: true, errorOnExist: true, force: false });
    if (await releaseDigest(temporary) !== releaseId) throw new Error('La copia de la versión cambió durante la preparación.');
    await rename(temporary, destination);
    return { releaseId, folder: destination, existing: false };
  } catch (error) {
    if (temporary.startsWith(versions + path.sep)) await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

export async function readActiveRelease(releaseRoot) {
  const root = await checkedRoot(releaseRoot);
  let state;
  try { state = JSON.parse(await readFile(path.join(root, 'active.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!state || state.format !== 1 || !releaseIdPattern.test(state.releaseId) ||
      (state.previousReleaseId !== null && !releaseIdPattern.test(state.previousReleaseId))) {
    throw new Error('El registro de versión activa es inválido.');
  }
  return state;
}

export async function verifyActiveRelease(releaseRoot) {
  const root = await checkedRoot(releaseRoot);
  const state = await readActiveRelease(root);
  if (!state) return null;
  await checkedVersions(root);
  if (await releaseDigest(releaseFolder(root, state.releaseId)) !== state.releaseId) {
    throw new Error('La versión activa cambió en disco.');
  }
  return state;
}

export async function verifyPreparedRelease(releaseRoot, releaseId, content, sourceRevision, outputBasePath = content?.basePath ?? null) {
  const root = await checkedRoot(releaseRoot);
  await checkedVersions(root);
  const folder = releaseFolder(root, releaseId);
  const verified = await verifyStageManifest(folder, content, sourceRevision, outputBasePath);
  const actualId = createHash('sha256').update(await readFile(path.join(folder, 'stage-manifest.json'))).digest('hex');
  if (actualId !== releaseId) throw new Error('El identificador del paquete no coincide con su manifiesto.');
  return { releaseId, ...verified };
}

export async function verifyReleaseStore(releaseRoot) {
  const root = await checkedRoot(releaseRoot);
  const ids = await listReleaseVersions(root);
  for (const releaseId of ids) {
    if (await releaseDigest(releaseFolder(root, releaseId)) !== releaseId) {
      throw new Error(`El paquete ${releaseId} no coincide con su manifiesto.`);
    }
  }
  const state = await readActiveRelease(root);
  if (state && (!ids.includes(state.releaseId) ||
      (state.previousReleaseId !== null && !ids.includes(state.previousReleaseId)))) {
    throw new Error('El registro activo señala una versión ausente.');
  }
  return { versions: ids.length, activeReleaseId: state?.releaseId ?? null,
    previousReleaseId: state?.previousReleaseId ?? null };
}

async function switchRelease(root, choose) {
  const lockPath = path.join(root, '.activation.lock');
  let lock;
  try { lock = await open(lockPath, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Otra activación está en curso. Revise el bloqueo antes de reintentar.');
    throw error;
  }
  try {
    const previous = await readActiveRelease(root);
    const releaseId = choose(previous);
    await checkedVersions(root);
    const folder = releaseFolder(root, releaseId);
    if (await releaseDigest(folder) !== releaseId) throw new Error('La versión solicitada cambió en disco.');
    if (previous?.releaseId === releaseId) return previous;
    const state = { format: 1, releaseId, previousReleaseId: previous?.releaseId ?? null };
    const temporary = path.join(root, `.active-${randomUUID()}.json`);
    try {
      await writeFile(temporary, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' });
      await rename(temporary, path.join(root, 'active.json'));
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    return state;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

export async function activateRelease(releaseRoot, releaseId) {
  const root = await checkedRoot(releaseRoot);
  releaseFolder(root, releaseId);
  return switchRelease(root, () => releaseId);
}

export async function restorePreviousRelease(releaseRoot) {
  const root = await checkedRoot(releaseRoot);
  if (!(await readActiveRelease(root))?.previousReleaseId) throw new Error('No hay una versión anterior para restaurar.');
  return switchRelease(root, state => {
    if (!state?.previousReleaseId) throw new Error('No hay una versión anterior para restaurar.');
    return state.previousReleaseId;
  });
}
