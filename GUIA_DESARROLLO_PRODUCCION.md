# Guía de desarrollo y paso a producción

> Actualización: el guardado y la publicación portable automáticos están implementados. Consulte `GUIA_PUBLICACION_PORTABLE.md` para el flujo vigente: borrador local tras 2 segundos y publicación tras 10 segundos sin editar con GitHub conectado, autorización por pestaña y migración al dedicado. El botón manual sigue disponible. Las secciones siguientes describen el plan del servicio privado y conservan referencias históricas al editor sin publicación; no sustituyen esa guía. La autenticación del personal y las solicitudes privadas siguen requiriendo el servidor.

Esta guía usa el repositorio de GitHub como base de desarrollo y conserva la posibilidad de trasladar el sitio a un servidor propio. El contenido fuente vive en `contenido/colegio.json`; `scripts/generar-sitio.mjs` produce las páginas, la configuración de Lumi y `visual.css`. Los archivos generados no se editan a mano.

## Estado actual

El sitio público sigue siendo una vista previa estática. `/admin/` permite editar y revisar borradores de texto, multimedia, colores y preguntas de Lumi; puede guardarlos en el navegador y exportar `colegio-borrador.json`. El selector multimedia conserva el archivo elegido en el almacenamiento local del navegador y permite descargarlo con el nombre indicado en el borrador. **Guardar o exportar no modifica GitHub ni publica el sitio.** Para incorporar un reemplazo hoy, exporte el JSON y descargue cada archivo seleccionado; un responsable debe añadirlos al repositorio respetando sus rutas. El panel público no solicita ni almacena claves de GitHub. La bandeja `/admin/admisiones.html` está preparada para el servidor privado; GitHub Pages no recibe solicitudes y el formulario público actual solo abre WhatsApp.

Para aplicar hoy un borrador aprobado, un responsable técnico debe incorporarlo a `contenido/colegio.json`, subir los archivos multimedia correspondientes, ejecutar la generación y las verificaciones, y publicar el commit en `main`. La publicación automática desde el panel pertenece a la fase 2.

## Fase 1 · Modelo de contenido y editor de desarrollo

**Implementado en esta entrega:**

- Fuente JSON independiente del alojamiento para identidad, multimedia, colores, contenido institucional, oferta, vida escolar, admisiones y configuración de Lumi.
- Selección y vista previa de reemplazos para escudo, favicon, video, póster, tarjetas, galería, imagen de admisiones y personaje de Lumi. Cada campo indica formatos y tamaño recomendados; el archivo local puede descargarse para acompañar el JSON. `visual.css` se regenera desde los colores y recursos de la fuente.
- Edición de la bienvenida, respuesta sin coincidencias, mensajes de asesor, preguntas, títulos cortos, palabras clave, respuestas y destinos de Lumi.
- Revisión de diferencias, validación básica, deshacer, guardado local y exportación JSON. El borrador local permanece identificado como **sin publicar**.
- Si cambia la versión del contenido y un borrador local deja de ser compatible, el panel permite descargarlo antes de continuar. La bandeja muestra un error de conexión si una API privada falla, en vez de sustituir solicitudes reales por ejemplos ficticios.
- Generación y pruebas del sitio con una sola fuente de contenido.

**Para cerrar la fase:**

1. Mover a JSON los titulares, botones, textos de ayuda y mensajes de Lumi que aún están escritos directamente en `scripts/generar-sitio.mjs`, `scripts/plantillas-portada.mjs`, `partials/lumi.html` y `matricula-chat.js`.
2. Conectar el selector multimedia a una biblioteca del servidor con texto alternativo, dimensiones, peso, tipo MIME y licencia. Conservar la versión original y generar variantes optimizadas. No permitir archivos remotos arbitrarios ni rutas fuera del almacén.
3. Añadir edición estructurada para crear, ordenar y retirar tarjetas, valores, servicios, experiencias, noticias y preguntas frecuentes; mantener los identificadores y enlaces internos válidos.
4. Añadir vista previa completa de cada página en escritorio y móvil, revisión de cambios y un estado explícito de borrador. Probar recarga, navegación entre categorías y recuperación del borrador.
5. Definir y validar un esquema versionado de `colegio.json` con migraciones. La validación del servidor debe repetir todas las reglas del navegador y comprobar que cada archivo multimedia existe.

**Salida de fase:** cualquier contenido visible y recurso visual de la página tiene un campo editorial o una entrada de biblioteca. No queda texto público oculto en plantillas salvo elementos técnicos y de accesibilidad.

## Fase 2 · Servicio privado, guardado y publicación

GitHub Pages no ejecuta un servidor ni acepta escrituras desde `/admin/`. El botón **Aplicar cambios** se habilitará cuando el panel se sirva con una API privada. La API debe ser independiente de GitHub; durante desarrollo puede guardar en el repositorio y, en producción, en el almacenamiento del servidor.

**Contrato inicial de API** (JSON sobre HTTPS, rutas de ejemplo):

| Operación | Propósito |
| --- | --- |
| `GET /api/admin/session` | Identidad, rol y estado de sesión. |
| `GET /api/admin/content` | Contenido publicado, revisión y catálogo multimedia. |
| `PUT /api/admin/drafts/{id}` | Guardar borrador con revisión de base; responde conflicto si el publicado cambió. |
| `POST /api/admin/media` | Subir archivo, validarlo y devolver un identificador estable. |
| `POST /api/admin/preview` | Generar una vista temporal del borrador, sin publicar. |
| `POST /api/admin/publish` | Validar, generar, verificar y promover una revisión aprobada. |
| `POST /api/admin/rollback` | Restaurar una revisión publicada anterior con trazabilidad. |
| `POST /api/admissions` | Registrar una solicitud de información tras consentimiento expreso y devolver un identificador. |
| `GET /api/admin/admissions` | Listar solicitudes para personal de Admisiones autenticado; filtros y paginación en servidor. |
| `PATCH /api/admin/admissions/{id}` | Cambiar estado con revisión para evitar sobrescribir trabajo de otra persona. |
| `DELETE /api/admin/admissions/{id}` | Eliminar una solicitud con confirmación, permiso específico y registro de auditoría. |

**Bandeja de admisiones:** la interfaz contempla solicitudes nuevas, en contacto y resueltas; búsqueda, filtro por nivel, orden y páginas de cinco registros. Mientras no haya API, muestra diez ejemplos ficticios con datos inválidos para contacto y sin opción de guardar cambios. Permite eliminar un ejemplo o vaciar y restaurar los diez; esas acciones solo afectan el navegador. Para cientos de registros, `GET /api/admin/admissions` debe aceptar `q`, `status`, `level`, `sort`, `page` y `limit`, filtrar y paginar en servidor y responder `{items,total}`; nunca descargar toda la base de datos al navegador. Cada solicitud incluye fecha, nombre, tipo de persona que consulta, teléfono, correo opcional, nivel y comentario. El servidor debe autenticar antes de devolver cualquier registro, limitar acceso por rol, validar longitudes y formatos, controlar abuso del formulario público, registrar cambios y fijar una política de conservación y eliminación. La página de GitHub no debe recibir ni guardar datos personales. El formulario público permite que estudiante o familiar escriba una consulta para WhatsApp; cambiará su acción a “Enviar solicitud” únicamente cuando `POST /api/admissions` esté operativo y haya información de privacidad y consentimiento aprobados.

**Flujo del botón:** editar → guardar borrador → revisar vista previa y diferencias → aplicar → mostrar revisión, estado y enlace público. El servidor debe rechazar borradores inválidos, conflictos de revisión y recursos faltantes. La operación de publicación debe ser idempotente y atómica: generar en un directorio temporal, ejecutar verificaciones, promover la versión completa y conservar la anterior para volver atrás. Una publicación fallida no debe dejar páginas mezcladas de dos versiones.

**Seguridad y permisos:** autenticación del personal en el servidor; roles de editor, revisor y publicador; sesiones con cookies `HttpOnly`, `Secure` y `SameSite`; protección CSRF; límites de tamaño y tipo de archivo; saneamiento de nombres; validación de URLs; registro de quién cambió, revisó y publicó cada revisión. Credenciales de GitHub, claves de almacenamiento y secretos de sesión permanecen exclusivamente en el servidor. El panel público no recibe tokens ni permite publicar sin sesión.

**Adaptadores de despliegue:**

- Desarrollo en GitHub: el publicador del servidor crea un commit de contenido y recursos, ejecuta el generador y publica la exportación verificada. No incluir credenciales en HTML o JavaScript.
- Producción: el mismo contrato de API puede escribir en almacenamiento local o de objetos y desplegar el directorio generado mediante una promoción atómica. `basePath` y `publicUrl` se configuran por entorno, sin cambiar el contenido editorial.

**Salida de fase:** el panel autenticado guarda y aplica cambios reales con un botón, muestra el resultado verificable y permite recuperar una revisión previa.

## Fase 3 · Validación institucional y lanzamiento

Antes de abrir el dominio definitivo:

1. **Contenido:** Dirección aprueba misión, visión, valores, historia, textos de portada, fotografías, video y derechos de uso; Coordinación confirma asignaturas e idiomas; Admisiones confirma fechas, requisitos y curso lectivo. Retirar notas de “vista previa” únicamente después de estas aprobaciones.
2. **Lumi:** revisar cada pregunta, palabra clave, respuesta y enlace con las áreas responsables. Probar preguntas previstas, ambigüedades, ausencia de coincidencia y cambios de contenido que puedan volver obsoleta una respuesta. La opción de asesor debe conectarse a un canal real o identificarse claramente como no disponible.
3. **Seguridad y privacidad:** probar permisos por rol, CSRF, carga de archivos, límites, XSS, CSP, copias de seguridad y restauración. Definir retención de borradores y registros; no recibir expedientes estudiantiles en la vista previa.
4. **Calidad:** ejecutar pruebas unitarias, verificación de enlaces y recursos, revisión de teclado, lector de pantalla, móvil, movimiento reducido, contraste, video y rendimiento. Probar publicación y rollback en un entorno de ensayo con el mismo tipo de servidor que producción.
5. **Operación:** configurar HTTPS, dominio, correo operativo, monitoreo de errores, alertas de publicación, respaldos automáticos, responsable de incidentes y procedimiento de actualización. Medir tiempos de carga y verificar la página publicada después de cada despliegue.

**Criterio de lanzamiento:** se puede editar, previsualizar, aprobar, publicar y revertir desde el panel privado; el contenido está validado; el dominio definitivo sirve una revisión identificable y el equipo tiene un procedimiento de recuperación probado.

## Comandos de desarrollo

```powershell
node scripts/generar-sitio.mjs
node --test scripts/*.test.mjs
node scripts/verificar-sitio.mjs
node scripts/servir-sitio.mjs --port 4873
```

La vista local se abre en `http://127.0.0.1:4873/colegio-nuevo-mundo-preview/`. Generación, pruebas, verificación y servidor local funcionan con Node, sin depender de Python.
