import {readFile, writeFile, mkdir, access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {renderPublication} from './render-publication.mjs';
import {mediaPaths} from '../lib/portable-content.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(await readFile(path.join(root, 'contenido/colegio.json'), 'utf8'));
for (const resource of mediaPaths(data)) await access(path.join(root, resource));
const lumi = await readFile(path.join(root, 'partials/lumi.html'), 'utf8');
for (const [name, content] of (await renderPublication(data, lumi)).files) {
 const destination = path.join(root, name);
 await mkdir(path.dirname(destination), {recursive:true});
 await writeFile(destination, content);
}
console.log('Generadas 7 páginas, página 404 y respuestas de Lumi desde contenido/colegio.json.');
