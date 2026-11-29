import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createPublicationRunner } from './publication-runner.mjs';

const jobId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const settings = { releaseRoot: path.resolve('releases'), publicBaseUrl: 'https://colegio.example/' };

test('la cola no procesa dos veces el mismo trabajo a la vez', async () => {
  let queries = 0;
  let executions = 0;
  let finish;
  const pool = { execute: async () => { queries++; return [[{ id: jobId }]]; } };
  const runner = createPublicationRunner({ ...settings, pool, run: async args => {
    executions++;
    assert.equal(args.jobId, jobId);
    await new Promise(resolve => { finish = resolve; });
  } });
  const first = runner.poll();
  const second = runner.poll();
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  assert.equal(queries, 1);
  assert.equal(executions, 1);
  finish();
  await Promise.all([first, second]);
  await runner.stop();
});

test('recoge un trabajo pendiente al iniciar y detiene las consultas al cerrar', async () => {
  let queries = 0;
  let wake;
  const completed = new Promise(resolve => { wake = resolve; });
  const pool = { execute: async () => { queries++; return [[{ id: jobId }]]; } };
  const runner = createPublicationRunner({ ...settings, pool, intervalMs: 100,
    run: async () => { wake(); }, onError: error => { throw error; } });
  runner.start();
  await completed;
  await runner.stop();
  const stoppedAt = queries;
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(queries, stoppedAt);
  assert.equal(queries, 1);
});

test('una solicitud inválida antes de iniciar deja de esperar y registra el fallo', async () => {
  let failed = false;
  const pool = { execute: async sql => sql.includes('SELECT status')
    ? [[{ status: 'pendiente' }]] : [[{ id: jobId }]] };
  const runner = createPublicationRunner({ ...settings, pool,
    run: async () => { throw new Error('La revisión cambió.'); },
    fail: async ({ reason }) => { assert.match(reason, /revisión cambió/); failed = true; } });
  const result = await runner.poll();
  assert.equal(result.status, 'fallido');
  assert.equal(failed, true);
  await runner.stop();
});
