import path from 'node:path';
import { publicLocation } from './public-location.mjs';
import { runPublicationJob } from './publication-worker.mjs';
import { failPublicationJob } from './publication-jobs.mjs';

// Una sola tarea a la vez por proceso. La transacción de inicio impide que otro
// proceso reclame el mismo trabajo; el servidor consulta la cola al arrancar.
export function createPublicationRunner({ pool, releaseRoot, publicBaseUrl,
  intervalMs = 5000, run = runPublicationJob, fail = failPublicationJob,
  onError = console.error }) {
  if (!pool || !path.isAbsolute(releaseRoot ?? '') || !Number.isInteger(intervalMs) || intervalMs < 100 ||
      typeof run !== 'function' || typeof fail !== 'function' || typeof onError !== 'function') {
    throw new Error('Configuración inválida del procesador de publicaciones.');
  }
  publicLocation(publicBaseUrl);
  let timer = null;
  let current = null;
  let running = false;
  let stopped = false;

  async function poll() {
    if (current) return current;
    current = (async () => {
      const [jobs] = await pool.execute(
        "SELECT id FROM publish_jobs WHERE status = 'pendiente' ORDER BY created_at, id LIMIT 1",
      );
      if (!jobs.length) return null;
      try { return await run({ pool, releaseRoot, jobId: jobs[0].id, publicBaseUrl }); }
      catch (error) {
        const [currentJob] = await pool.execute('SELECT status FROM publish_jobs WHERE id = ?', [jobs[0].id]);
        if (currentJob[0]?.status !== 'pendiente') throw error;
        await fail({ pool, jobId: jobs[0].id,
          reason: `No se pudo iniciar la publicación: ${String(error.message ?? error)}`.slice(0, 1000) });
        return { jobId: jobs[0].id, status: 'fallido' };
      }
    })();
    try { return await current; }
    finally { current = null; }
  }

  function schedule() {
    if (!running || stopped) return;
    timer = setTimeout(async () => {
      timer = null;
      try { await poll(); }
      catch (error) { onError(error); }
      finally { schedule(); }
    }, intervalMs);
  }

  return {
    poll,
    start() {
      if (running || stopped) return;
      running = true;
      timer = setTimeout(async () => {
        timer = null;
        try { await poll(); }
        catch (error) { onError(error); }
        finally { schedule(); }
      }, 0);
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (current) await current.catch(() => {});
    },
  };
}
