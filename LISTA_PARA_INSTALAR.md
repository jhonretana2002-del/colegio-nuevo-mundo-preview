# Colegio Nuevo Mundo · Criterios para instalar en el servidor

Este documento define qué significa **lista para instalar** en este repositorio. El desarrollo se completa y se prueba en GitHub antes de llevarlo al servidor. La conexión a MariaDB real y los datos privados se hacen allí como último paso. Subir la rama de desarrollo por sí solo no activa el panel ni la publicación.

## Debe quedar resuelto en el repositorio

- [x] Editor de texto y medios con permisos distintos para Admin y Moderador, revisión, aprobación y vista previa privada.
- [x] Preparación de paquetes públicos verificables, registro de solicitudes y operaciones internas para iniciar, confirmar o fallar un trabajo.
- [x] Ensayo local de activación, restauración y respaldo de paquetes, sin alterar el sitio visible.
- [x] Pruebas automáticas de permisos, contenido, seguridad básica y flujos de publicación simulados en GitHub Actions.
- [x] Codificar el mecanismo de servicio público y despliegue: el servicio entrega el paquete activo y una prueba HTTP; el servidor privado procesa solicitudes pendientes automáticamente, confirma la revisión y restaura la anterior si falla. El arranque inicial tiene un comando verificable.
- [x] Separar la dirección final y la ruta pública de los valores de GitHub Pages. `PUBLIC_SITE_URL` permite generar enlaces y URL canónicas del servidor, incluso en la raíz `/`, sin modificar el documento aprobado ni permitir que el panel edite estas rutas. Falta verificar el recorrido completo de instalación.
- [ ] Probar el recorrido completo con un adaptador de despliegue de prueba: solicitud Admin → paquete aprobado → activación → comprobación visible → confirmación; y el recorrido de fallo con restauración. Hay pruebas de arranque inicial, cola, servicio y trabajador con paquetes reales y HTTP local; falta la integración completa con MariaDB simulada.
- [ ] Revisar contenido, accesibilidad y regresión visual de las páginas y del panel; registrar resultados y corregir defectos antes de declarar lista la entrega.
- [x] Preparar instrucciones de instalación, actualización, respaldo y restauración acordes con el mecanismo elegido en `INSTALACION_SERVIDOR.md`. El proveedor deberá completar rutas, proxy y secretos, sin editar código fuente.

## Solo al llevarlo al servidor

- [ ] Configurar origen HTTPS y proxy, carpetas privadas de medios, vistas previas y versiones, permisos de archivos y FFmpeg.
- [ ] Crear MariaDB y credenciales privadas; ejecutar migraciones, crear Admin y cargar el contenido inicial. No guardar secretos en GitHub.
- [ ] Probar con datos de ensayo las cuentas Admin y Moderador, MFA, carga de medios, revisión, solicitud de publicación y recuperación supervisada de la única cuenta Admin.
- [ ] Confirmar respaldos recuperables de MariaDB, medios y versiones; ensayar fallo de despliegue y restauración en el servidor real.
- [ ] Obtener la revisión y aceptación de los responsables del colegio antes de activar el sitio público.

La elección del proveedor puede cambiar comandos de proxy y rutas de carpetas, pero no debería exigir programar de nuevo el panel. **Estado actual:** el proyecto todavía no cumple todos los criterios del primer bloque. Mantener la vista previa actual sin cambios hasta completar esas tareas.
