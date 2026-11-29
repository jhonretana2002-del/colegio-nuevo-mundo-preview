import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const NAME = 'stage-manifest.json';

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

export async function writeStageManifest(root, content) {
  const files = [];
  for (const item of await inventory(root)) files.push({ path: item.relative, ...await digest(item.file) });
  const contentSha256 = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  const manifest = { format: 1, contentSha256, files };
  await writeFile(path.join(root, NAME), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}

export async function verifyStageManifest(root, content = null) {
  const manifest = JSON.parse(await readFile(path.join(root, NAME), 'utf8'));
  if (manifest.format !== 1 || !Array.isArray(manifest.files) || !/^[0-9a-f]{64}$/.test(manifest.contentSha256)) {
    throw new Error('El manifiesto de la copia es inválido.');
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
  return { files: actual.length, contentSha256: manifest.contentSha256 };
}
