# Guardado y publicación portable

## Uso del panel

1. Abra `/admin/` y pulse **Conectar GitHub**. El propio panel enlaza a la configuración de accesos detallados de su cuenta.
2. Seleccione únicamente `colegio-nuevo-mundo-preview`, con **Contents: Read and write**, caducidad corta y sin permisos de administración ni workflows. Copie el acceso en el campo de contraseña del panel, nunca en un chat o en un archivo del proyecto.
3. Edite el contenido. El borrador se conserva automáticamente después de 2 segundos sin escribir. Con GitHub conectado, los cambios válidos se publican automáticamente tras 10 segundos sin editar, sin pulsar botones ni aceptar ventanas. Cada nueva edición reinicia esos tiempos.
4. Espere el mensaje **Cambios publicados**. El commit se guarda antes de que termine GitHub Pages; el panel comprueba la versión en las ocho páginas antes de anunciar éxito. Puede tardar varios minutos.

La credencial solo vive en la memoria de la pestaña y solo se envía a `https://api.github.com`. Al cerrar, desconectar o recargar debe autorizar de nuevo. Al conectar, un borrador con cambios válidos también puede publicarse automáticamente cuando se cumplan los 10 segundos de inactividad. No hay una clave compartida incrustada en el sitio. Se usa un acceso del propietario como solución de desarrollo sin servidor adicional; en el dedicado se recomienda autenticación del personal con sesiones y permisos en el servidor.

Los campos incompletos se conservan localmente y se recuperan al recargar, pero no se publican hasta corregirlos. Si hay una publicación pendiente, los nuevos cambios esperan a que se confirme antes de publicar otra versión. Un error no provoca reintentos automáticos en bucle: el borrador se conserva y el panel muestra el aviso. Corregir o editar de nuevo programa un nuevo intento; **Guardar cambios** permite reintentar manualmente y mantiene su confirmación. La publicación automática espera mientras se preparan archivos.

**Guardar solo borrador local** pide confirmación y conserva texto en localStorage; los medios se conservan en IndexedDB. Esto no publica. Exportar JSON y descargar archivos permite recuperar borradores. Los datos locales pertenecen al navegador y pueden perderse si se borra su almacenamiento; el commit publicado es el respaldo portable.

## Integridad y recuperación

- El publicador compara el contenido actual de GitHub con el que se abrió en el editor. Si cambió, conserva el borrador y pide recargar; no mezcla cambios automáticamente.
- Prepara JSON, CSS, respuestas de Lumi, ocho páginas, prueba de versión y medios nuevos en un solo árbol y commit. Actualiza `main` sin `force`; una edición concurrente impide sobrescribir la rama. Los blobs preparados que no llegaron a publicarse no cambian la página.
- No hay escritura parcial en la rama. Un fallo de despliegue de GitHub Pages es distinto de un fallo de guardado: revise Actions/Pages si la nueva versión sigue pendiente. No vuelva a publicar solo porque todavía no cambió la página.
- Ante una desconexión después de enviar el commit, se consulta la rama para comprobar si se guardó. Si no puede confirmarse, revise el historial antes de reintentar.
- Los medios nuevos no pueden sumar más de 50 MB por operación. Los archivos ya existentes se reutilizan. Los archivos antiguos no se borran automáticamente.
- Para recuperar una publicación anterior, revierta el commit correspondiente en GitHub y espere la publicación de Pages. Esta versión no incluye un botón de restauración en el panel.

## Traslado al dedicado

La fuente de verdad es `contenido/colegio.json`, junto con todos los recursos referenciados. Las páginas son archivos estáticos independientes de GitHub. El generador compartido está en `scripts/render-site.mjs` y `scripts/render-publication.mjs`; se usa tanto desde el navegador como desde Node.js. `admin/github-publisher.mjs` contiene la conexión específica de GitHub; el diseño del sitio y su contenido no dependen de ella.

1. Descargue o clone el repositorio completo, incluidos `assets/cargas/`, fuentes, video, estilos, scripts y plantillas. Conserve el historial o un respaldo aparte.
2. En la copia para el dedicado configure `publicUrl` con el dominio definitivo y `basePath` con `/` o la subcarpeta correspondiente.
3. Ejecute `node scripts/generar-sitio.mjs`, `node --test scripts/*.test.mjs` y `node scripts/verificar-sitio.mjs`.
4. Sirva los archivos generados y sus recursos mediante HTTPS. La web pública no requiere Node.js ni acceso a GitHub mientras se visita.
5. Para seguir editando desde el panel en el dedicado, conecte el guardado al servicio privado del servidor. Copiar los archivos estáticos no instala un servicio de escritura. El modo GitHub queda separado y puede retirarse sin rehacer el generador ni migrar el contenido a un proveedor.

`admin/publicador.json` solo contiene el repositorio y la rama de desarrollo. No contiene secretos. Las solicitudes privadas de admisiones y cuentas del personal no se incorporan al repositorio público.
