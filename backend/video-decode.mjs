import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
export async function decodeVideoFrames(file, { binary = process.env.FFMPEG_PATH || 'ffmpeg', run = runFile } = {}) {
  const args = [
    '-hide_banner', '-nostdin', '-loglevel', 'error', '-xerror', '-stats_period', '1',
    '-protocol_whitelist', 'file,pipe', '-threads:v', '2', '-i', file,
    '-map', '0:v:0', '-an', '-f', 'null', '-', '-progress', 'pipe:1',
  ];
  const { stdout } = await run(binary, args, { encoding: 'utf8', timeout: 120_000, maxBuffer: 512 * 1024, windowsHide: true });
  const frames = [...stdout.matchAll(/^frame=\s*(\d+)\s*$/gm)].map(match => Number(match[1]));
  if (!frames.some(count => count > 0) || !/^progress=end\s*$/m.test(stdout)) {
    throw new Error('El video no produjo fotogramas decodificables.');
  }
}
