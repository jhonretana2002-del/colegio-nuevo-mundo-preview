import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createDatabasePool } from './db.mjs';
import { createAdminHandler } from './http-api.mjs';
import { createLoginGate } from './login-limit.mjs';
import { getWorking } from './content-store.mjs';
import { publicLocation } from './public-location.mjs';
import { createPublicationRunner } from './publication-runner.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url), 'utf8'));
const mediaCatalog = JSON.parse(await readFile(new URL('../contenido/medios-disponibles.json', import.meta.url), 'utf8'));
const base = source.basePath;
const staticPaths = new Set([
  'admin/index.html', 'admin/gestion.js', 'admin/gestion.css', 'admin/validacion.mjs', 'admin/field-catalog.mjs',
  'lib/content-policy.mjs', 'lib/content-shape.mjs', 'lib/media-policy.mjs',
  'fuentes.css', 'logo-240.webp',
  ...mediaCatalog,
  ...Array.from({ length: 5 }, (_, index) => `assets/fuentes/kumbhsans-latin-${index}.woff2`),
  ...Array.from({ length: 4 }, (_, index) => `assets/fuentes/notosans-latin-${index}.woff2`),
]);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };

export function privateConfig(env = process.env) {
  const required = ['PUBLIC_ORIGIN', 'CSRF_SECRET', 'MFA_ENCRYPTION_KEY', 'LOGIN_LIMIT_SECRET', 'MEDIA_ROOT', 'PREVIEW_ROOT'];
  const missing = required.filter(key => !env[key]);
  if (missing.length) throw new Error(`Falta configuración privada: ${missing.join(', ')}`);
  let parsedOrigin;
  try { parsedOrigin = new URL(env.PUBLIC_ORIGIN); } catch { throw new Error('PUBLIC_ORIGIN debe ser una dirección HTTPS sin ruta.'); }
  if (parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== env.PUBLIC_ORIGIN || parsedOrigin.username || parsedOrigin.password) {
    throw new Error('PUBLIC_ORIGIN debe ser una dirección HTTPS sin ruta.');
  }
  if (env.CSRF_SECRET.length < 32 || env.LOGIN_LIMIT_SECRET.length < 32 || !/^[0-9a-fA-F]{64}$/.test(env.MFA_ENCRYPTION_KEY)) throw new Error('Los secretos privados son inválidos.');
  if (!path.isAbsolute(env.MEDIA_ROOT)) throw new Error('MEDIA_ROOT debe ser una ruta absoluta.');
  if (env.FFMPEG_PATH && !path.isAbsolute(env.FFMPEG_PATH)) throw new Error('FFMPEG_PATH debe ser una ruta absoluta.');
  if (!path.isAbsolute(env.PREVIEW_ROOT)) throw new Error('PREVIEW_ROOT debe ser una ruta absoluta.');
  const previewFolder = path.resolve(env.PREVIEW_ROOT);
  if (previewFolder === root || previewFolder.startsWith(root + path.sep) || previewFolder === path.parse(previewFolder).root) {
    throw new Error('PREVIEW_ROOT debe estar fuera del repositorio y dentro de una carpeta dedicada.');
  }
  if (env.RELEASE_ROOT) {
    if (!env.PUBLIC_SITE_URL) throw new Error('PUBLIC_SITE_URL es obligatoria al habilitar publicaciones.');
    publicLocation(env.PUBLIC_SITE_URL);
    if (!path.isAbsolute(env.RELEASE_ROOT)) throw new Error('RELEASE_ROOT debe ser una ruta absoluta.');
    const releaseFolder = path.resolve(env.RELEASE_ROOT);
    const mediaFolder = path.resolve(env.MEDIA_ROOT);
    if (releaseFolder === root || releaseFolder.startsWith(root + path.sep) || releaseFolder === path.parse(releaseFolder).root ||
        releaseFolder === previewFolder || releaseFolder.startsWith(previewFolder + path.sep) || previewFolder.startsWith(releaseFolder + path.sep) ||
        releaseFolder === mediaFolder || releaseFolder.startsWith(mediaFolder + path.sep) || mediaFolder.startsWith(releaseFolder + path.sep)) {
      throw new Error('RELEASE_ROOT debe ser una carpeta dedicada fuera del repositorio, los medios y la vista previa.');
    }
  }
  const port = Number(env.PORT ?? 4874);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido.');
  return { origin: env.PUBLIC_ORIGIN, csrfSecret: env.CSRF_SECRET, mfaKey: env.MFA_ENCRYPTION_KEY, loginLimitSecret: env.LOGIN_LIMIT_SECRET, mediaRoot: env.MEDIA_ROOT, previewRoot: env.PREVIEW_ROOT, releaseRoot: env.RELEASE_ROOT ?? null, publicSiteUrl: env.PUBLIC_SITE_URL ?? null, port };
}

export async function servePrivateStatic(req, res, assetRoot = root, publicSiteUrl = source.publicUrl) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
  let pathname;
  try { pathname = new URL(req.url, 'http://localhost').pathname; }
  catch { res.writeHead(400); res.end(); return; }
  if (pathname === '/') { res.writeHead(302, { Location: publicSiteUrl }); res.end(); return; }
  let relative = pathname === '/admin/' || pathname === '/admin' ? 'admin/index.html' : pathname.slice(1);
  if (pathname.startsWith(base)) relative = pathname.slice(base.length);
  if (!staticPaths.has(relative)) { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end(); return; }
  const folder = path.resolve(assetRoot);
  const file = path.resolve(folder, ...relative.split('/'));
  if (!file.startsWith(folder + path.sep)) { res.writeHead(404); res.end(); return; }
  try {
    const [canonicalRoot, canonicalFile] = await Promise.all([realpath(folder), realpath(file)]);
    if (!canonicalFile.startsWith(canonicalRoot + path.sep)) throw new Error('Ruta fuera del proyecto.');
    const info = await stat(canonicalFile);
    if (!info.isFile()) throw new Error('No es archivo.');
    const headers = { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Accept-Ranges': 'bytes' };
    const range = req.headers.range;
    if (info.size === 0 && !range) {
      res.writeHead(200, { ...headers, 'Content-Length': 0 }); res.end(); return;
    }
    let start = 0;
    let end = info.size - 1;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); res.end(); return; }
      start = Number(match[1]);
      end = match[2] ? Number(match[2]) : end;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end >= info.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); res.end(); return;
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    }
    headers['Content-Length'] = end - start + 1;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = createReadStream(canonicalFile, { start, end });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch { res.writeHead(404); res.end(); }
}

export function createPrivateServer(options) {
  const api = createAdminHandler(options);
  return createServer((req, res) => {
    let pathname;
    try { pathname = new URL(req.url, options.origin).pathname; }
    catch { res.writeHead(400); res.end(); return; }
    if (pathname.startsWith('/api/')) return api(req, res);
    return servePrivateStatic(req, res, root, options.publicSiteUrl ?? source.publicUrl);
  });
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const config = privateConfig();
  const pool = await createDatabasePool();
  try {
    await pool.query('SELECT 1');
    await getWorking(pool);
    const server = createPrivateServer({ pool, origin: config.origin, csrfSecret: config.csrfSecret, mfaKey: config.mfaKey, mediaRoot: config.mediaRoot, previewRoot: config.previewRoot, releaseRoot: config.releaseRoot, publicSiteUrl: config.publicSiteUrl, loginGate: createLoginGate(pool, config.loginLimitSecret), trustedProxy: true });
    await new Promise((resolve, reject) => server.once('error', reject).listen(config.port, '127.0.0.1', resolve));
    console.log(`Panel privado escuchando en 127.0.0.1:${config.port}, detrás de ${config.origin}`);
    const runner = config.releaseRoot ? createPublicationRunner({ pool, releaseRoot: config.releaseRoot,
      publicBaseUrl: config.publicSiteUrl, onError: error => console.error('Publicación pendiente:', error) }) : null;
    runner?.start();
    const shutdown = async () => { await new Promise(resolve => server.close(resolve)); await runner?.stop(); await pool.end(); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    await pool.end();
    throw error;
  }
}
