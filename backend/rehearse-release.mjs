import { activateRelease, prepareRelease, restorePreviousRelease, verifyActiveRelease } from './release-store.mjs';

const [action, ...args] = process.argv.slice(2);
const usage = 'Uso: node rehearse-release.mjs preparar COPIA_ABSOLUTA VERSIONES_ABSOLUTAS | activar VERSIONES_ABSOLUTAS ID | restaurar VERSIONES_ABSOLUTAS | estado VERSIONES_ABSOLUTAS';
if (action === 'preparar' && args.length === 2) {
  const result = await prepareRelease({ stageRoot: args[0], releaseRoot: args[1] });
  console.log(`Versión ${result.existing ? 'ya preparada' : 'preparada'}: ${result.releaseId}. Carpeta: ${result.folder}`);
} else if (action === 'activar' && args.length === 2) {
  const state = await activateRelease(args[0], args[1]);
  console.log(`Versión activa en el ensayo local: ${state.releaseId}.`);
} else if (action === 'restaurar' && args.length === 1) {
  const state = await restorePreviousRelease(args[0]);
  console.log(`Versión restaurada en el ensayo local: ${state.releaseId}.`);
} else if (action === 'estado' && args.length === 1) {
  const state = await verifyActiveRelease(args[0]);
  console.log(state ? `Versión local íntegra: ${state.releaseId}. Anterior: ${state.previousReleaseId ?? 'ninguna'}.` : 'Todavía no hay una versión activa en el ensayo local.');
} else throw new Error(usage);
