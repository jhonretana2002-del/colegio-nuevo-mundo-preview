import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeVideoFrames } from './video-decode.mjs';

test('decodifica todos los fotogramas sin intérprete de comandos y con tiempo limitado', async () => {
  let received;
  await decodeVideoFrames('C:/video de prueba.mp4', { binary: 'C:/herramientas/ffmpeg.exe', run: async (...args) => {
    received = args;
    return { stdout: 'frame=1\nprogress=continue\nframe=240\nprogress=end\n' };
  } });
  assert.equal(received[0], 'C:/herramientas/ffmpeg.exe');
  assert.ok(received[1].includes('-nostdin'));
  assert.ok(received[1].includes('file,pipe'));
  assert.ok(received[1].includes('-threads:v'));
  assert.deepEqual(received[1].slice(-8), ['-map', '0:v:0', '-an', '-f', 'null', '-', '-progress', 'pipe:1']);
  assert.ok(received[1].includes('pipe:1'));
  assert.equal(received[2].timeout, 120_000);
  assert.equal(received[2].windowsHide, true);
});

test('rechaza una ejecución sin fotogramas o sin cierre completo', async () => {
  await assert.rejects(decodeVideoFrames('video.mp4', { run: async () => ({ stdout: 'frame=0\nprogress=end\n' }) }), /fotogramas/);
  await assert.rejects(decodeVideoFrames('video.mp4', { run: async () => ({ stdout: 'frame=5\nprogress=continue\n' }) }), /fotogramas/);
});
