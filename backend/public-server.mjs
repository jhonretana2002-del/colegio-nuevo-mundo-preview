import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateReleaseRoot, verifyActiveRelease } from './release-store.mjs';
import { verifyStageManifest } from './stage-manifest.mjs';
import { createReleaseRehearsalHandler } from './serve-release-rehearsal.mjs';
import { publicLocation, publicPathPattern } from './public-location.mjs';

export function createPublicSiteHandler({ releaseRoot, basePath }) {
  if (!path.isAbsolute(releaseRoot ?? '') || !publicPathPattern.test(basePath ?? '')) {
    throw new Error('Se requieren una carpeta absoluta y la ruta pública del sitio.');
  }
  const serveSite = createReleaseRehearsalHandler({ releaseRoot, basePath });
  const proofPath = `${basePath}__release-proof`;
  return async (req, res) => {
    let pathname;
    try { pathname = new URL(req.url, 'http://localhost').pathname; }
    catch { res.writeHead(400); res.end(); return; }
    if (pathname !== proofPath) return serveSite(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return;
    }
    try {
      const root = await validateReleaseRoot(releaseRoot);
      const active = await verifyActiveRelease(root);
      if (!active) throw new Error('No hay versión activa.');
      const manifest = await verifyStageManifest(path.join(root, 'versions', active.releaseId), null, null, basePath);
      if (!manifest.sourceRevision) throw new Error('La versión carece de revisión aprobada.');
      const body = JSON.stringify({ releaseId: active.releaseId,
        documentId: manifest.sourceRevision.documentId,
        revisionId: manifest.sourceRevision.revisionId,
        contentSha256: manifest.contentSha256 });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end();
    }
  };
}

export function createPublicSiteServer(options) {
  return createServer(createPublicSiteHandler(options));
}

export function publicSiteConfig(env = process.env) {
  if (!path.isAbsolute(env.RELEASE_ROOT ?? '') || !publicPathPattern.test(env.PUBLIC_BASE_PATH ?? '')) {
    throw new Error('Configure RELEASE_ROOT absoluto y PUBLIC_BASE_PATH.');
  }
  if (env.PUBLIC_SITE_URL && publicLocation(env.PUBLIC_SITE_URL).basePath !== env.PUBLIC_BASE_PATH) {
    throw new Error('PUBLIC_BASE_PATH debe coincidir con la ruta de PUBLIC_SITE_URL.');
  }
  const port = Number(env.PUBLIC_PORT ?? 4875);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PUBLIC_PORT inválido.');
  return { releaseRoot: env.RELEASE_ROOT, basePath: env.PUBLIC_BASE_PATH, port };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = publicSiteConfig();
  const server = createPublicSiteServer(config);
  server.listen(config.port, '127.0.0.1', () =>
    console.log(`Sitio público local escuchando en 127.0.0.1:${config.port}${config.basePath}`));
}
