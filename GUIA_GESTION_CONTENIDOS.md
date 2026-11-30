# Gestión de contenidos · avance de implementación

## Entrega disponible

La ruta `/admin/` contiene un prototipo de edición de borradores. Organiza Inicio, Menú y encabezado, Conócenos, Oferta educativa, Vida en el colegio, Admisiones, Contacto, Opiniones, Noticias y Lumi. Dentro de cada categoría hay apartados que se abren al tocarlos, con nombres cotidianos. Los títulos, introducciones y resúmenes de las seis páginas interiores se editan en su categoría. También se editan enlaces de texto de Inicio, presentación e invitaciones de Opiniones, títulos de secciones, pasos y avisos de Admisiones, notas de Contacto, encabezados del pie, Noticias y las preguntas frecuentes de Lumi. El lema existente en Conócenos se refleja en el pie de todas las páginas. Admin puede modificar texto, estados e imágenes o videos; Moderador solo recibe campos textuales. Permite revisar diferencias y deshacer el último cambio. En el panel conectado, «Guardar cambios» conserva el trabajo en MariaDB; «Aplicar cambios a la página» inicia la publicación después de aprobarlo.

En Noticias, Admin agrega o quita publicaciones y puede elegir una imagen para cada una. Cada noticia requiere fecha, título, resumen y texto; la imagen es opcional y, si se usa, necesita una descripción. Moderador puede corregir los textos de una publicación existente, sin cambiar su fecha, imagen ni la cantidad de noticias. El panel admite hasta 30 noticias en una revisión. Prepararlas no modifica la página pública: el contenido aprobado se revisa en la vista previa privada y Admin decide cuándo publicarlo.

Lumi toma sus preguntas y respuestas del contenido generado a partir del borrador aprobado. Si ese archivo de datos no carga, el asistente no se ofrece al visitante; así no presenta respuestas antiguas incluidas en el código.

El menú y sus subapartados, el aviso superior y varios textos del pie también se editan. En Admisiones pueden ajustarse las etiquetas y opciones del formulario, los avisos de revisión, el mensaje preparado para WhatsApp y los títulos y textos de aranceles, reserva y matrícula. El mismo formulario aparece en Inicio y Admisiones, por lo que una edición se refleja en ambos lugares. Estos campos se agrupan con nombres comprensibles y límites de longitud para conservar la distribución.
En Contacto también pueden editarse las etiquetas y acciones de teléfono, correo y WhatsApp, los enlaces al mapa y redes sociales y el botón para preparar una consulta. Se añadieron los botones de invitación entre secciones, el aviso de la galería y los nombres de redes del pie. En Inicio pueden modificarse los textos de control, estado y crédito del video y las notas de las imágenes. En Opiniones pueden modificarse las invitaciones, botones y notas de procedencia; el panel exige conservar la distinción entre recomendaciones verificadas y reseñas ficticias. El menú permite editar las tres líneas del nombre junto al logotipo, sus descripciones accesibles, la descripción de los submenús, el rastro de Inicio y el enlace de consulta de temas. En Lumi se editan las preguntas, enlaces, bienvenida, botones y mensajes de interacción; los requisitos, montos y horarios se actualizan desde sus apartados principales. También se editan los títulos de las pestañas del navegador y, en Menú, los textos de la página «No encontrada». Admin también puede reemplazar la imagen del logotipo desde Menú y la foto de fondo de matrícula desde Inicio; Moderador solo edita los textos. Admin también puede cambiar la imagen de Lumi desde su apartado: una imagen nueva aparece fija dentro del marco, mientras la imagen original conserva su animación. El esquema de contenido actual es la versión 15; una instalación con contenido anterior debe ejecutar la actualización descrita abajo antes de abrir el panel privado.

En el panel privado, Admin puede agregar una imagen o un video y distinguir cada archivo nuevo por una referencia corta. El archivo aparece de inmediato en los demás campos visuales compatibles del borrador. Cada selector indica la orientación recomendada y muestra el archivo elegido. Las imágenes JPG, PNG y WebP se comprueban y se guardan como WebP, con un tamaño máximo de 1600 píxeles por lado; deben medir al menos 320 × 240 píxeles. También se genera una versión ligera de 480 píxeles para revisar la imagen en el panel. El MP4 debe tener estructura completa, una pista de video H.264 y configuración AVC; se rechazan otros formatos de imagen de video. Esta comprobación no decodifica todos los fotogramas: Admin debe revisar la reproducción antes de aprobar y queda pendiente el procesamiento adicional. Esto requiere el servidor privado; en la vista pública de GitHub Pages se conserva el modo de muestra.

En GitHub Pages el editor es una muestra: se pueden explorar campos y revisar cambios, pero no guardar ni publicar. La página vuelve a su estado original al recargar. Bajo un servidor privado del mismo origen, el editor consulta la sesión, carga el borrador de trabajo y puede guardarlo en MariaDB mediante la API preparada. Esa integración aún no se ha probado con una instancia real. No se deben introducir expedientes ni datos privados en la vista pública.

## Validación institucional

| Categoría | Confirmación necesaria | Responsable sugerido |
| --- | --- | --- |
| Inicio y Conócenos | Presentación, valores, misión y visión; historia documentada si se incorpora. | Dirección |
| Oferta educativa | Asignaturas de Diversificada, Física Matemática e idiomas/complementarias por nivel. | Coordinación académica |
| Vida en el colegio | Horarios, condiciones de alimentación y transporte; fotografías autorizadas. | Administración |
| Admisiones | Curso lectivo, fechas con años, reserva, aranceles y disponibilidad. | Admisiones |
| Contacto | Teléfonos, correo, horario administrativo y ubicación exacta. | Administración |
| Multimedia | Video y fotografías institucionales y autorización de uso. | Dirección |

El editor muestra la lista pendiente y no la convierte automáticamente en información aprobada. Un monto vacío representa pendiente; cero representa sin costo. Los aranceles requieren curso lectivo y los valores negativos se rechazan.

## Secuencia para el propietario

1. Elegir una categoría y editar sus campos.
2. En el panel conectado, pulsar «Guardar cambios». Si hay datos por corregir, el panel los muestra antes de guardar. La muestra de GitHub Pages solo permite revisar cambios.
3. Corregir los avisos de validación y volver a pulsar «Guardar cambios». No se descarga ningún archivo ni cambia todavía la página pública.
4. En el panel privado, enviar el borrador a revisión. Admin compara la versión guardada con el contenido público y la aprueba o la devuelve explicando qué corregir.
5. Si se devuelve, ajustar los campos, guardar una versión nueva y enviarla nuevamente. El historial muestra las últimas 20 versiones y el motivo de devolución.
6. Después de revisar la vista previa y aprobar el contenido, Admin pulsa «Aplicar cambios a la página». El servidor prepara la versión, la muestra públicamente, la comprueba y restaura la anterior si falla.

En GitHub Pages la recarga vuelve a los datos originales; el modo de muestra no conserva cambios. Allí se pueden seleccionar archivos ya incluidos en la muestra. En el servidor privado, Admin también puede elegir un archivo nuevo de su equipo, esperar a que termine la carga, revisar el cambio y guardar el borrador. Moderador no ve el control para subir archivos. La carga y el guardado se han probado con dobles de MariaDB, pero no con una instancia real ni con el despliegue final.

Antes de registrar un video nuevo, el servidor comprueba su estructura H.264 y pide a FFmpeg que decodifique todos sus fotogramas. Si el video falla, la carga se elimina y se muestra un aviso; si FFmpeg aún no está instalado en el servidor privado, se indica que debe intervenir la persona encargada. El ejecutable se configura con `FFMPEG_PATH` durante la instalación final.

## Integración privada pendiente

El desarrollo continúa en este repositorio de GitHub. Se necesita definir el alojamiento privado de producción antes de desplegar la integración. El servidor de referencia está en `backend/`; la conexión a una instancia MariaDB real se realizará en la fase final, según el orden acordado para el proyecto.

Si ya se importó contenido a MariaDB con una versión anterior del proyecto, el responsable técnico debe respaldar la base y ejecutar `pnpm db:upgrade-content <id-de-Admin>` desde `backend/` antes de abrir el panel. El comando conserva los valores existentes y añade solo campos nuevos a una revisión de trabajo. No publica el resultado; después de actualizar, debe repetirse la revisión institucional del borrador.

Para limpiar cargas que nunca llegaron a una versión guardada, el responsable técnico puede ejecutar `node cleanup-media.mjs` desde `backend/` después de configurar MariaDB y `MEDIA_ROOT`: primero muestra cuántos archivos cumplen las condiciones sin borrarlos. El comando considera todas las revisiones históricas y espera siete días desde la carga. Con el panel detenido y un respaldo reciente, `node cleanup-media.mjs --apply` retira cada original y su variante ligera; vuelve a comprobar las referencias antes de moverlos y registra la operación en auditoría. Esta rutina está preparada y probada con una base simulada, pero no se ha ejecutado en MariaDB real.

El panel privado preparado incluye acceso del personal, permisos de Admin y Moderador, guardado de borradores y transición a revisión, aprobación o devolución. Moderador puede enviar a revisión un borrador propio; solo Admin lo aprueba o devuelve, y debe explicar qué corregir. Antes de decidir, el panel compara la versión guardada con el contenido público; también muestra un historial de las últimas 20 versiones, sin restauración todavía. Aprobar todavía no cambia la página pública. La revisión aprobada puede verse desde el panel en una copia privada de todas las páginas con las plantillas actuales; la publicación automática está preparada en código y falta verificarla con MariaDB real en el servidor. El servidor regenera el sitio desde una versión aprobada y confirma el resultado visible. Las credenciales permanecen en el servidor; nunca se incluyen claves de GitHub en el navegador.

Al preparar una copia aprobada, el servidor verifica el hash de cada archivo cargado contra MariaDB y crea `stage-manifest.json` con el hash SHA-256 de todos los archivos finales. La copia se comprueba antes de quedar disponible. Este manifiesto permite detectar cambios accidentales antes de un futuro despliegue; todavía no ejecuta la publicación ni reemplaza el respaldo.
Si se vuelve a abrir una vista previa privada, el servidor comprueba otra vez que corresponde a la revisión aprobada y que sus archivos siguen íntegros. Si detecta una alteración, avisa a la persona encargada en vez de abrir esa copia.

Antes de entregar una carpeta preparada al mecanismo de despliegue, el responsable técnico puede comprobarla con `node verify-stage.mjs RUTA_ABSOLUTA_DE_LA_COPIA` desde `backend/`. El comando detecta archivos ausentes, adicionales o alterados. Para un paquete de publicación, `node verify-approved-release.mjs VERSIONES_ABSOLUTAS ID_DE_PAQUETE` comprueba además que los archivos, la revisión y la ruta pública correspondan a la aprobación vigente en MariaDB. Estos comandos no publican el sitio. La carpeta no debe modificarse después de verificarla; el futuro publicador deberá repetir la comprobación justo antes de usarla.

Los textos públicos de `contenido/colegio.json` aparecen en el editor; el inventario distingue las frases compuestas y los mensajes operativos que deben permanecer en código. La carga privada de medios, Noticias, la vista previa, el flujo de aprobación y la limpieza de cargas huérfanas están preparados en código, pero aún requieren pruebas con MariaDB real. El mecanismo de publicación está preparado; falta verificar el despliegue final en el servidor. No se inventan publicaciones ni registros de usuarios para simular una integración.

## Verificación

Ejecutar `node --test admin/*.test.mjs backend/*.test.mjs scripts/*.test.mjs lib/*.test.mjs`. Las pruebas cubren roles, cobertura de campos, medios disponibles, guardado, autenticación y validaciones del borrador. La generación con los textos actuales conserva el HTML visible; la hoja de estilos suma reglas que solo se aplican cuando existen publicaciones. Falta validar la edición de Noticias con usuarios y revisar sus tarjetas en escritorio y móvil.
