import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { listMedia, openMediaPreview, uploadMedia } from './media-store.mjs';
import sharp from 'sharp';

const jpeg = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#18376f' } }).jpeg().toBuffer();
function mp4Box(type, payload) {
  const box = Buffer.alloc(8 + payload.length);
  box.writeUInt32BE(box.length, 0);
  box.write(type, 4, 4, 'ascii');
  payload.copy(box, 8);
  return box;
}
function mp4WithVideoFormat(format, configuration = true, dimensions = true, parameterSets = false, sampleTable = null) {
  const visual = Buffer.alloc(78);
  if (dimensions) { visual.writeUInt16BE(640, 24); visual.writeUInt16BE(480, 26); }
  const avcConfig = parameterSets ? Buffer.from([1, 66, 0, 30, 255, 225, 0, 2, 103, 66, 1, 0, 2, 104, 206]) : Buffer.alloc(7);
  const sample = mp4Box(format, Buffer.concat([visual, ...(configuration ? [mp4Box('avcC', avcConfig)] : [])]));
  const count = Buffer.alloc(8);
  count.writeUInt32BE(1, 4);
  const table = mp4Box('stbl', Buffer.concat([mp4Box('stsd', Buffer.concat([count, sample])), ...(sampleTable ? [sampleTable] : [])]));
  const handler = mp4Box('hdlr', Buffer.concat([Buffer.alloc(8), Buffer.from('vide')]));
  return Buffer.concat([
    mp4Box('ftyp', Buffer.from('isom0000isom')),
    mp4Box('moov', mp4Box('trak', mp4Box('mdia', Buffer.concat([handler, mp4Box('minf', table)])))),
    mp4Box('mdat', Buffer.from('frame-data')),
  ]);
}
const mp4 = Buffer.concat([
  mp4Box('ftyp', Buffer.from('isom0000isom', 'ascii')),
  mp4Box('mdat', Buffer.from('frame-data', 'ascii')),
  mp4Box('moov', Buffer.from('movie-data', 'ascii')),
]);

function request(bytes, mime = 'image/jpeg') {
  const stream = Readable.from([bytes]);
  stream.headers = { 'content-type': mime };
  return stream;
}

function fakePool({ failAudit = false, noVariant = false } = {}) {
  const queries = [];
  let row = null;
  let variantRow = null;
  const connection = {
    async beginTransaction() {},
    async execute(sql, params) {
      queries.push({ sql, params });
      if (sql.startsWith('INSERT INTO media_assets')) row = { id: params[0], storage_key: params[2], mime_type: params[3], width: params[5], height: params[6] };
      if (sql.startsWith('INSERT INTO media_variants')) variantRow = { storage_key: params[2], mime_type: params[3], width: params[5], height: params[6] };
      if (failAudit && sql.startsWith('INSERT INTO audit_events')) throw new Error('auditoría fallida');
      return [{ affectedRows: 1 }];
    },
    async commit() {}, async rollback() { row = null; variantRow = null; }, release() {},
  };
  return { pool: { async getConnection() { return connection; }, async execute(sql) {
    if (sql.includes('FROM media_variants')) return [[noVariant ? null : variantRow].filter(Boolean)];
    if (sql.includes('WHERE id')) return [[row].filter(Boolean)];
    return [row ? [row] : []];
  } }, queries };
}

test('Admin sube imagen validada, la registra y puede previsualizarla', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const db = fakePool();
    const uploaded = await uploadMedia(db.pool, request(jpeg), { actorId: 'user-1', role: 'admin', mediaRoot });
    assert.match(uploaded.storageKey, /^uploads\/[0-9a-f-]{36}\.webp$/);
    assert.equal(uploaded.mimeType, 'image/webp');
    assert.equal(uploaded.width, 640);
    assert.equal(uploaded.height, 480);
    assert.equal(uploaded.previewUrl, `/api/media/preview/${uploaded.id}?size=small`);
    assert.ok(uploaded.bytes > 0);
    assert.equal((await listMedia(db.pool)).some(item => item.id === uploaded.id && item.storageKey === uploaded.storageKey), true);
    const preview = await openMediaPreview(db.pool, uploaded.id, mediaRoot);
    const chunks = [];
    for await (const chunk of preview.stream) chunks.push(chunk);
    const output = await readFile(path.join(mediaRoot, path.basename(uploaded.storageKey)));
    assert.deepEqual(Buffer.concat(chunks), output);
    assert.equal((await sharp(output).metadata()).format, 'webp');
    const small = await openMediaPreview(db.pool, uploaded.id, mediaRoot, null, 'small');
    const smallChunks = [];
    for await (const chunk of small.stream) smallChunks.push(chunk);
    const thumbnail = Buffer.concat(smallChunks);
    assert.equal((await sharp(thumbnail).metadata()).width, 480);
    assert.ok(thumbnail.length < output.length);
    assert.equal(db.queries.some(item => item.sql.startsWith('INSERT INTO media_variants')), true);
    const inserted = db.queries.find(item => item.sql.startsWith('INSERT INTO media_assets')).params;
    assert.deepEqual(inserted[7], createHash('sha256').update(output).digest());
    const ranged = await openMediaPreview(db.pool, uploaded.id, mediaRoot, 'bytes=0-2');
    assert.equal(ranged.range, `bytes 0-2/${output.length}`);
    const pieces = [];
    for await (const chunk of ranged.stream) pieces.push(chunk);
    assert.deepEqual(Buffer.concat(pieces), output.subarray(0, 3));
    assert.equal(db.queries.some(item => item.sql.includes('audit_events')), true);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('Admin puede registrar un video MP4 con su tipo correcto', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const actualVideo = await readFile(new URL('../assets/portada/portada-optimizada.mp4', import.meta.url));
    const db = fakePool();
    let decoded = false;
    const result = await uploadMedia(db.pool, request(actualVideo, 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot,
      videoDecoder: async file => { assert.equal((await readFile(file)).length, actualVideo.length); decoded = true; } });
    assert.equal(decoded, true);
    assert.equal(result.mimeType, 'video/mp4');
    assert.match(result.storageKey, /\.mp4$/);
    assert.equal(result.bytes, actualVideo.length);
    assert.ok(result.width > 0 && result.height > 0);
    const recorded = db.queries.find(item => item.sql.startsWith('INSERT INTO media_assets')).params;
    assert.deepEqual([recorded[5], recorded[6]], [result.width, result.height]);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('un video que falla al decodificarse no se registra ni deja archivos', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const actualVideo = await readFile(new URL('../assets/portada/portada-optimizada.mp4', import.meta.url));
    const db = fakePool();
    await assert.rejects(uploadMedia(db.pool, request(actualVideo, 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot,
      videoDecoder: async () => { throw new Error('fotograma dañado'); } }), /no se puede reproducir/);
    assert.equal(db.queries.some(item => item.sql.startsWith('INSERT INTO media_assets')), false);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('sin decodificador de video informa configuración pendiente y limpia la carga', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const actualVideo = await readFile(new URL('../assets/portada/portada-optimizada.mp4', import.meta.url));
    const db = fakePool();
    const missing = new Error('ffmpeg ausente'); missing.code = 'ENOENT';
    await assert.rejects(uploadMedia(db.pool, request(actualVideo, 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot,
      videoDecoder: async () => { throw missing; } }), error => error.code === 'VIDEO_DECODER_UNAVAILABLE');
    assert.equal(db.queries.some(item => item.sql.startsWith('INSERT INTO media_assets')), false);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('rechaza MP4 truncado, sin datos o con solo audio antes de registrarlo', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const db = fakePool();
    await assert.rejects(uploadMedia(db.pool, request(mp4.subarray(0, -5), 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot }), /incompleto o dañado/);
    const noData = Buffer.concat([mp4Box('ftyp', Buffer.from('isom0000isom')), mp4Box('moov', Buffer.from('movie-data'))]);
    await assert.rejects(uploadMedia(db.pool, request(noData, 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot }), /incompleto o dañado/);
    const audioHandler = Buffer.concat([Buffer.alloc(8), Buffer.from('soun')]);
    const audioOnly = Buffer.concat([
      mp4Box('ftyp', Buffer.from('isom0000isom')),
      mp4Box('moov', mp4Box('trak', mp4Box('mdia', mp4Box('hdlr', audioHandler)))),
      mp4Box('mdat', Buffer.from('audio-data')),
    ]);
    await assert.rejects(uploadMedia(db.pool, request(audioOnly, 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot }), /incompleto o dañado/);
    assert.equal(db.queries.some(item => item.sql.startsWith('INSERT INTO media_assets')), false);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('rechaza un video sin muestra H.264, parámetros AVC, dimensiones o fotogramas declarados', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const db = fakePool();
    const incompleteSamples = Buffer.alloc(12);
    incompleteSamples.writeUInt32BE(1, 8);
    const invalidVideos = [
      mp4WithVideoFormat('hvc1'),
      mp4WithVideoFormat('avc1', false),
      mp4WithVideoFormat('avc1'),
      mp4WithVideoFormat('avc1', true, false),
      mp4WithVideoFormat('avc1', true, true, true),
      mp4WithVideoFormat('avc1', true, true, true, mp4Box('stsz', incompleteSamples)),
    ];
    for (const bytes of invalidVideos) {
      await assert.rejects(uploadMedia(db.pool, request(bytes, 'video/mp4'), { actorId: 'user-1', role: 'admin', mediaRoot }), /H\.264/);
    }
    assert.equal(db.queries.some(item => item.sql.startsWith('INSERT INTO media_assets')), false);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('una imagen anterior sin miniatura conserva la vista previa original', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const db = fakePool({ noVariant: true });
    const uploaded = await uploadMedia(db.pool, request(jpeg), { actorId: 'user-1', role: 'admin', mediaRoot });
    const preview = await openMediaPreview(db.pool, uploaded.id, mediaRoot, null, 'small');
    const chunks = [];
    for await (const chunk of preview.stream) chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks), await readFile(path.join(mediaRoot, path.basename(uploaded.storageKey))));
    await assert.rejects(openMediaPreview(db.pool, uploaded.id, mediaRoot, null, 'unknown'), /no encontrado/);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('Moderador y archivos con firma incorrecta no crean medios', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const db = fakePool();
    await assert.rejects(uploadMedia(db.pool, request(jpeg), { actorId: 'user-2', role: 'moderador', mediaRoot }), /Solo Admin/);
    await assert.rejects(uploadMedia(db.pool, request(Buffer.from('texto')), { actorId: 'user-1', role: 'admin', mediaRoot }), /formato/);
    await assert.rejects(uploadMedia(db.pool, request(Buffer.from('ffd8ff001122', 'hex')), { actorId: 'user-1', role: 'admin', mediaRoot }), /abrirse correctamente/);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('reduce una imagen grande y rechaza una demasiado pequeña sin dejar archivos', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const large = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#e4b553' } }).png().toBuffer();
    const result = await uploadMedia(fakePool().pool, request(large, 'image/png'), { actorId: 'user-1', role: 'admin', mediaRoot });
    assert.equal(result.width, 1600);
    assert.equal(result.height, 800);
    assert.equal(result.mimeType, 'image/webp');
    const small = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#fff' } }).png().toBuffer();
    await assert.rejects(uploadMedia(fakePool().pool, request(small, 'image/png'), { actorId: 'user-1', role: 'admin', mediaRoot }), /320 × 240/);
    assert.deepEqual((await readdir(mediaRoot)).sort(), [`${result.id}-480.webp`, path.basename(result.storageKey)].sort());
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('el archivo publicado no conserva metadatos EXIF de la imagen original', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const input = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#fff' } })
      .jpeg().withExif({ IFD0: { ImageDescription: 'Dato privado de prueba' } }).toBuffer();
    assert.ok((await sharp(input).metadata()).exif);
    const result = await uploadMedia(fakePool().pool, request(input), { actorId: 'user-1', role: 'admin', mediaRoot });
    const output = await readFile(path.join(mediaRoot, path.basename(result.storageKey)));
    assert.equal((await sharp(output).metadata()).exif, undefined);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('fallo de base elimina el archivo y revierte la operación', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const db = fakePool({ failAudit: true });
    await assert.rejects(uploadMedia(db.pool, request(jpeg), { actorId: 'user-1', role: 'admin', mediaRoot }), /auditoría/);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});

test('rechaza imagen mayor al límite y limpia la carga parcial', async () => {
  const mediaRoot = await mkdtemp(path.join(tmpdir(), 'cnm-media-'));
  try {
    const bytes = Buffer.concat([jpeg, Buffer.alloc(12 * 1024 * 1024)]);
    await assert.rejects(uploadMedia(fakePool().pool, request(bytes), { actorId: 'user-1', role: 'admin', mediaRoot }), /tamaño permitido/);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally { await rm(mediaRoot, { recursive: true, force: true }); }
});
