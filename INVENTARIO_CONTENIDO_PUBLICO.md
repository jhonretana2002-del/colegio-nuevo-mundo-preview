# Inventario del contenido público editable

Revisión local de las ocho páginas generadas, sus plantillas y scripts. El contenido inicial está en `contenido/colegio.json`; `scripts/generar-sitio.mjs` crea las páginas y los archivos de apoyo. El panel obtiene los campos desde `admin/field-catalog.mjs` y el servidor aplica `lib/content-policy.mjs` antes de guardar.

| Apartado público | Texto editable | Visual editable por Admin |
| --- | --- | --- |
| Encabezado y pie | Nombre, menú, avisos, enlaces y datos de contacto | Logotipo |
| Inicio | Portada, oferta, acompañamiento, video, opiniones y admisiones | Video, póster, tarjetas, foto de acompañamiento y fondo de matrícula |
| Conócenos, Oferta y Vida en el colegio | Presentaciones, secciones, listas, horarios y galería | Fotografías de galería y otras imágenes vinculadas al contenido |
| Admisiones y Contacto | Pasos, requisitos, costos, formularios, ubicación, horarios y enlaces | Imágenes compartidas desde Inicio |
| Noticias | Presentación, publicaciones, resumen y texto | Imagen opcional por noticia |
| Lumi | Preguntas, respuestas, avisos, botones y mensajes | Imagen del asistente; una sustitución común se muestra fija dentro del marco |
| Página no encontrada | Título, explicación y enlace de regreso | Logotipo compartido |

Moderador recibe los campos de texto permitidos. Admin también recibe los campos de medios y estructura autorizados. Las pruebas de `admin/field-catalog.test.mjs` comparan todos los valores editables del JSON con la política de ambos roles; las pruebas de vista previa comprueban el resultado generado.

En las páginas generadas, los textos que no son un valor único del JSON se forman con valores editables, como la etiqueta de WhatsApp y el número, o son símbolos de interfaz, separadores, formato de fecha y año actual. Los mensajes de error del generador y las instrucciones operativas del panel permanecen en código porque describen el funcionamiento del sistema. Las aclaraciones sobre opiniones ficticias y datos no confirmados tienen validaciones para evitar que una edición elimine su sentido.

Este inventario cubre el contenido público preparado en el repositorio. Quedan por verificar en la fase 2 las vistas de escritorio y móvil con usuarios del colegio, y completar el ciclo de publicación y limpieza de medios. La conexión a MariaDB real corresponde a la fase final.
