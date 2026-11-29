# Verificación local de publicación y respaldo

Fecha: 29 de noviembre de 2026. Rama: `codex/admin-permisos-contenido`.

## Alcance probado

Estas comprobaciones usan contenido y conexiones de prueba. No hubo MariaDB real, servidor público ni cambio en GitHub Pages.

- [x] Una revisión de trabajo aprobada genera páginas con la ruta pública actual y conserva el diseño generado desde las plantillas del sitio.
- [x] El manifiesto identifica documento, revisión, versión de lectura, ruta de salida, contenido y archivos mediante hashes SHA-256.
- [x] Dos aprobaciones con el mismo contenido producen paquetes distintos porque proceden de revisiones distintas.
- [x] El verificador rechaza un borrador, una revisión que dejó de ser la vigente, un paquete de otra revisión y páginas generadas con rutas de la vista previa privada.
- [x] Los medios cargados se copian cuando coinciden con su registro; un archivo alterado detiene la preparación.
- [x] Un respaldo local conserva todas las versiones y el registro de la activa y la anterior. Un archivo alterado cancela la copia parcial.
- [x] Una versión ausente se recupera desde el respaldo y vuelve a activarse. La comprobación posterior detecta paquetes inactivos dañados y referencias a versiones ausentes.
- [x] Un servidor HTTP limitado al equipo local muestra la activación y restauración; rechaza paquetes dañados y rutas de la vista previa privada.
- [x] Una solicitud de publicación de Admin verifica el paquete y registra trabajo y auditoría en una transacción simulada; Moderador, versiones obsoletas, otra solicitud en curso y archivos alterados se rechazan sin mover la publicación.
- [x] La reclamación de un trabajo vuelve a verificar paquete, revisión y versión; un fallo queda registrado y la publicación anterior permanece igual en la simulación.
- [x] La confirmación del trabajo requiere una comprobación positiva del despliegue. En la simulación, registra publicación, estado exitoso y auditoría juntos; una revisión obsoleta o un fallo de auditoría revierte la transacción.
- [x] Un trabajo iniciado no se cierra como fallido sin comprobar la revisión pública anterior y su hash; una revisión pública que cambió durante la comprobación cancela el cierre. Una solicitud pendiente sí puede cancelarse.
- [x] El ensayo local activa un paquete nuevo, rechaza cerrar el trabajo mientras sigue activo y permite registrar el fallo después de restaurar y verificar el paquete anterior. La base de prueba conserva el puntero público anterior.
- [x] La recuperación simulada de la única cuenta Admin exige dos códigos distintos, dos custodios, MFA nuevo y motivo; rota los códigos, revoca sesiones y audita en una transacción. Códigos erróneos, varios Admin o fallo de auditoría no confirman cambios. La herramienta se niega a ejecutarse sin terminal interactiva.
- [x] Revisión visual del panel de muestra a 390 píxeles y en escritorio: categorías y editor legibles, sin desbordamiento horizontal a 390 píxeles. Se aumentó el tamaño de texto, se nombraron las vistas de video, se asociaron las ayudas a sus controles y se evitó repetir el mismo aviso de cambios en cada tecla. La prueba con cuentas reales sigue pendiente.
- [x] El panel ofrece la solicitud solo a Admin con almacenamiento privado configurado; la ruta HTTP exige sesión y CSRF, prepara el paquete en el servidor y rechaza una versión obsoleta antes de registrar el trabajo. La lectura del estado también se limita a Admin y a la revisión solicitada.
- [x] El repositorio incluye un flujo de GitHub Actions que ejecuta la suite sin desplegar. La primera ejecución completó correctamente en la rama de desarrollo: `https://github.com/jhonretana2002-del/colegio-nuevo-mundo-preview/actions/runs/46308019505`.
- [x] El servidor privado y la vista previa rechazan enlaces que salen del área permitida; responden sin interrumpirse ante recursos vacíos, rangos de bytes imposibles y rutas HTTP malformadas.
- [x] La suite completa pasa: 211 pruebas, 0 fallos.

## Criterios pendientes antes de publicar

- [ ] Confirmar servidor privado, hosting, rutas de almacenamiento, respaldo operativo y mecanismo que servirá una versión activada.
- [ ] Conectar MariaDB real al final de la integración y repetir el recorrido con cuentas Admin y Moderador, MFA, medios y una revisión aprobada de prueba.
- [ ] Entregar los dos códigos de recuperación por separado a responsables del colegio y ensayar el procedimiento supervisado con una base de prueba respaldada.
- [ ] Probar que una activación confirmada cambia el sitio servido, que un fallo deja visible la versión anterior y que la restauración funciona en el hosting elegido.
- [ ] Verificar el respaldo y la recuperación de MariaDB y los medios privados, además de los paquetes estáticos.
- [ ] Obtener la revisión visual, de contenido, accesibilidad y aceptación de responsables del colegio antes de activar la publicación.

Los comandos y sus límites están en `backend/README.md`. El puntero `active.json` del ensayo local todavía no lo usa el sitio público.
