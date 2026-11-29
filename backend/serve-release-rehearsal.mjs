import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateReleaseRoot, verifyActiveRelease } from './release-store.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';
import { createPreviewHandler } from '../scripts/servir-vista-previa.mjs';

export function createReleaseRehearsalHandler({ releaseRoot, basePath }) {
  if (!path.isAbsolute(releaseRoot ?? '') || !/^(?:\/|\/[a-zA-Z0-9/_-]+\/)$/.test(basePath ?? '')) {
    throw new Error('Se requieren una carpeta absoluta y la ruta pública del sitio.');
  }
  return async (req, res) => {
    try {
      const root = await validateReleaseRoot(releaseRoot);
      const active = await verifyActiveRelease(root);
      if (!active) {
        res.writeHead(503, { 'Cache-Control': 'no-store' });
        res.end('No hay una versión activa para el ensayo local.');
        return;
      }
      const folder = path.join(root, 'versions', active.releaseId);
      const manifest = await verifyStageManifest(folder, null, null, basePath);
      if (!manifest.sourceRevision) throw new Error('La versión no tiene una revisión aprobada identificada.');
      return createPreviewHandler(folder, basePath)(req, res);
    } catch {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end('La versión activa no supera la verificación local.');
    }
  };
}

export function createReleaseRehearsalServer(options) {
  return createServer(createReleaseRehearsalHandler(options));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const releaseRoot = process.argv[2];
  const port = Number(process.argv[3] ?? 4875);
  if (!path.isAbsolute(releaseRoot ?? '') || !Number.isInteger(port) || port < 1 || port > 65535 || process.argv.length > 4) {
    throw new Error('Uso: node backend/serve-release-rehearsal.mjs VERSIONES_ABSOLUTAS [PUERTO]');
  }
  const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url), 'utf8'));
  const server = createReleaseRehearsalServer({ releaseRoot, basePath: content.basePath });
  server.listen(port, '127.0.0.1', () => console.log(`Ensayo local: http://127.0.0.1:${port}${content.basePath}`));
}
