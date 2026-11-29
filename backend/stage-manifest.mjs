import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const NAME = 'stage-manifest.json';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
import { publicPathPattern } from './public-location.mjs';

function validSource(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join(',') === 'documentId,revisionId,version' &&
    typeof value.documentId === 'string' && typeof value.revisionId === 'string' &&
    uuid.test(value.documentId) && uuid.test(value.revisionId) &&
    typeof value.version === 'string' && /^(0|[1-9]\d*)$/.test(value.version);
}

async function inventory(root, directory = root) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await inventory(root, file));
    else if (entry.isFile()) {
      const relative = path.relative(root, file).split(path.sep).join('/');
      if (relative !== NAME) files.push({ relative, file });
    } else throw new Error(`La copia contiene un enlace o archivo no permitido: ${entry.name}`);
  }
  return files.sort((a, b) => a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
}

async function digest(file) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(file)) { hash.update(chunk); bytes += chunk.length; }
  return { bytes, sha256: hash.digest('hex') };
}

export async function writeStageManifest(root, content, sourceRevision = null, outputBasePath = null) {
  if (sourceRevision !== null && !validSource(sourceRevision)) throw new Error('El origen de la revisión es inválido.');
  if (sourceRevision !== null && !publicPathPattern.test(outputBasePath ?? '')) {
    throw new Error('La ruta de salida de la revisión es inválida.');
  }
  const files = [];
  for (const item of await inventory(root)) files.push({ path: item.relative, ...await digest(item.file) });
  const contentSha256 = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  const manifest = sourceRevision === null ? { format: 1, contentSha256, files } :
    { format: 2, sourceRevision, outputBasePath, contentSha256, files };
  await writeFile(path.join(root, NAME), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}

export async function verifyStageManifest(root, content = null, expectedSource = null, expectedBasePath = null) {
  const manifest = JSON.parse(await readFile(path.join(root, NAME), 'utf8'));
  if (![1, 2].includes(manifest.format) || !Array.isArray(manifest.files) ||
      !/^[0-9a-f]{64}$/.test(manifest.contentSha256) ||
      (manifest.format === 2 && (!validSource(manifest.sourceRevision) ||
        !publicPathPattern.test(manifest.outputBasePath ?? ''))) ||
      (manifest.format === 1 && (manifest.sourceRevision !== undefined || manifest.outputBasePath !== undefined))) {
    throw new Error('El manifiesto de la copia es inválido.');
  }
  if (expectedSource !== null && (!validSource(expectedSource) ||
      manifest.sourceRevision?.documentId !== expectedSource.documentId ||
      manifest.sourceRevision?.revisionId !== expectedSource.revisionId ||
      manifest.sourceRevision?.version !== expectedSource.version)) {
    throw new Error('La copia no corresponde a la revisión aprobada esperada.');
  }
  if (expectedBasePath !== null && manifest.outputBasePath !== expectedBasePath) {
    throw new Error('La copia no usa la ruta pública esperada.');
  }
  if (content !== null && createHash('sha256').update(JSON.stringify(content)).digest('hex') !== manifest.contentSha256) {
    throw new Error('La copia no corresponde al contenido aprobado.');
  }
  const actual = await inventory(root);
  if (actual.length !== manifest.files.length) throw new Error('La cantidad de archivos de la copia cambió.');
  for (let index = 0; index < actual.length; index++) {
    const expected = manifest.files[index];
    if (!expected || actual[index].relative !== expected.path || !Number.isSafeInteger(expected.bytes) || expected.bytes < 0 ||
        !/^[0-9a-f]{64}$/.test(expected.sha256)) throw new Error('El manifiesto no coincide con los archivos de la copia.');
    const info = await stat(actual[index].file);
    if (!info.isFile() || info.size !== expected.bytes || (await digest(actual[index].file)).sha256 !== expected.sha256) {
      throw new Error(`Archivo alterado o incompleto: ${expected.path}`);
    }
  }
  return { files: actual.length, contentSha256: manifest.contentSha256,
    sourceRevision: manifest.sourceRevision ?? null, outputBasePath: manifest.outputBasePath ?? null };
}
