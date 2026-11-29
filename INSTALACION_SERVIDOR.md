# Instalación y operación del Colegio Nuevo Mundo

Esta guía se ejecutará **después** de aprobar el repositorio para entrega. No hay que editar código fuente en el servidor. Los ejemplos usan rutas ilustrativas; el administrador del servidor define las rutas reales. Hasta completar estas tareas, la vista previa de GitHub sigue siendo el único sitio visible.

## 1. Preparación privada

- [ ] Obtener el commit aprobado de la rama de desarrollo y fijarlo para el despliegue. Usar Node.js 24 y las dependencias de `backend` según su archivo de bloqueo.
- [ ] Crear tres carpetas privadas, separadas del repositorio y entre sí: medios (`MEDIA_ROOT`), vistas previas (`PREVIEW_ROOT`) y versiones (`RELEASE_ROOT`). Darles acceso solo a los procesos del sitio y a quienes administran respaldos.
- [ ] Instalar FFmpeg en una ruta absoluta (`FFMPEG_PATH`) para reemplazar videos.
- [ ] Preparar HTTPS y un proxy hacia dos procesos locales en `127.0.0.1`: el público (`PUBLIC_PORT`, predeterminado 4875) y el privado (`PORT`, predeterminado 4874). Ninguno debe exponerse directamente a internet.
- [ ] Elegir `PUBLIC_SITE_URL` con HTTPS y barra final, por ejemplo `https://www.example.test/`. `PUBLIC_BASE_PATH` debe ser exactamente su ruta (`/` en el ejemplo). `PUBLIC_ORIGIN` debe ser el origen HTTPS de ese mismo dominio, sin ruta ni barra final (`https://www.example.test`).

El proxy debe dirigir `/admin/`, `/api/` y `/lib/` al proceso privado. El resto de la ruta del sitio va al proceso público. Si se usa una subruta, el panel también necesita que `/fuentes.css`, `/logo-240.webp` y `/assets/` se dirijan al proceso privado; configure la raíz `/` para redirigir a la subruta pública. Bloquee el acceso exterior a los puertos locales. No permita que un caché del proxy guarde `/api/` ni `__release-proof`.

## 2. MariaDB y secretos

- [ ] Crear una base MariaDB con `utf8mb4` y una cuenta de aplicación con los permisos necesarios para migraciones y operación. Mantener las credenciales fuera del repositorio.
- [ ] Configurar las variables de `backend/.env.example` en el gestor de secretos del servidor. Los valores `MFA_ENCRYPTION_KEY`, `CSRF_SECRET` y `LOGIN_LIMIT_SECRET` deben ser aleatorios y privados. El archivo `.env.example` es solo una plantilla y no se carga automáticamente.
- [ ] Instalar dependencias con `pnpm --dir backend install --frozen-lockfile` y ejecutar `node backend/migrate.mjs` desde la raíz del proyecto.
- [ ] En una terminal privada e interactiva, ejecutar `node backend/setup-first-admin.mjs`. Guardar el ID de la cuenta y los dos códigos de recuperación con custodios distintos.
- [ ] Ejecutar `node backend/seed-content.mjs ID_DE_ADMIN`. Este paso importa el contenido inicial y lo registra como publicado en MariaDB; todavía no activa archivos públicos.

## 3. Primera versión pública

- [ ] Iniciar `node backend/public-server.mjs` como servicio supervisado, con `RELEASE_ROOT`, `PUBLIC_BASE_PATH` y `PUBLIC_PORT`. Antes de la primera activación puede responder 503.
- [ ] Comprobar que el proxy HTTPS llega al servicio público. Ejecutar **una vez** `node backend/bootstrap-release.mjs` con `DB_*`, `MEDIA_ROOT`, `RELEASE_ROOT` y `PUBLIC_SITE_URL`. El comando genera la revisión publicada, la activa y verifica por HTTPS el identificador, la revisión y el hash del contenido que ve el público. Repetirlo con el mismo contenido comprueba la versión existente sin reemplazarla.
- [ ] Abrir la portada y páginas interiores en la dirección final. Confirmar enlaces, imágenes, video, URL canónicas y ausencia de rutas de GitHub Pages. Revisar la página en móvil y escritorio.
- [ ] Iniciar `node backend/private-server.mjs` como servicio supervisado, con todas las variables privadas. En `/admin/` probar inicio de sesión Admin y Moderador. El servidor recoge trabajos pendientes automáticamente cada cinco segundos; Admin no necesita ejecutar comandos de publicación.

No inicie el servidor privado con `RELEASE_ROOT` antes de verificar la primera versión pública. Si el arranque inicial no confirma la respuesta HTTPS, revise el proxy y vuelva a ejecutar el mismo comando. No acepte nuevas solicitudes hasta que la comprobación pase.

## 4. Actualización y recuperación

- [ ] Antes de actualizar código o migraciones, respaldar MariaDB, `MEDIA_ROOT` y `RELEASE_ROOT` en almacenamiento separado. `node backend/backup-release.mjs RUTA_VERSIONES RUTA_RESPALDO_NUEVA` crea una copia verificada de las versiones. `node backend/verify-release-store.mjs RUTA_VERSIONES` comprueba su integridad.
- [ ] Detener el servidor privado, aplicar el commit aprobado e instalar dependencias bloqueadas. Ejecutar migraciones y, cuando cambie la estructura editorial, `node backend/upgrade-content.mjs` siguiendo su salida. Volver a iniciar los procesos y comprobar `/admin/` y la portada pública.
- [ ] Si una publicación nueva falla, el trabajador intenta restaurar la versión anterior y solo marca el trabajo como fallido después de comprobarla por HTTP. Si no logra comprobar la restauración, deja el trabajo en ejecución para intervención técnica; **no** se debe repetir la solicitud a ciegas. Revisar logs, estado de MariaDB y `node backend/verify-release-store.mjs RUTA_VERSIONES`.
- [ ] Para una restauración supervisada de versiones, detener el servidor privado, confirmar que no hay trabajo ejecutándose y usar `node backend/rehearse-release.mjs restaurar RUTA_VERSIONES`. Verificar por HTTPS la versión visible y conciliar el registro de publicación de MariaDB antes de volver a habilitar el panel. Los respaldos de MariaDB, medios y versiones deben corresponder al mismo punto de recuperación.

## 5. Aceptación

- [ ] Probar con datos de ensayo los dos roles, MFA, texto, imágenes, video, revisión y publicación; verificar que Moderador no pueda cambiar medios.
- [ ] Ensayar restauración desde los tres respaldos y documentar el resultado.
- [ ] Obtener aprobación del colegio para textos, imágenes, video y apertura pública.
