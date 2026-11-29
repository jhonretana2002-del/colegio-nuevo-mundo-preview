import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bootstrapRelease } from './bootstrap-release.mjs';
import { createPublicSiteServer } from './public-server.mjs';
import { readActiveRelease } from './release-store.mjs';

const content = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url)));
const published = { documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  revisionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', version: '1', content };

test('instala y verifica por HTTP la primera versión; repetir no la reemplaza', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'cnm-bootstrap-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const releaseRoot = path.join(folder, 'releases');
  const server = createPublicSiteServer({ releaseRoot, basePath: '/' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const pool = { execute: async () => [[]] };
  const options = { pool, releaseRoot, outputPublicUrl: 'https://colegio.example/',
    publicBaseUrl: `http://127.0.0.1:${server.address().port}/`, loadPublished: async () => published };
  const first = await bootstrapRelease(options);
  assert.equal(first.existing, false);
  assert.equal((await readActiveRelease(releaseRoot)).releaseId, first.releaseId);
  const repeated = await bootstrapRelease(options);
  assert.equal(repeated.existing, true);
  assert.equal(repeated.releaseId, first.releaseId);
  assert.equal((await fetch(options.publicBaseUrl)).status, 200);
});

test('no instala mientras exista un trabajo en curso', async () => {
  const pool = { execute: async () => [[{ id: 'pendiente' }]] };
  await assert.rejects(bootstrapRelease({ pool, releaseRoot: path.resolve('releases'),
    outputPublicUrl: 'https://colegio.example/' }), /en curso/);
});
