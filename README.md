# Colegio Nuevo Mundo · Vista previa

Visualización del diseño: https://jhonretana2002-del.github.io/colegio-nuevo-mundo-preview/

Este repositorio contiene la exportación estática de demostración y un editor de borradores en `/admin/`. El proyecto completo permanece privado. La vista incluye portada, diseño de noticias vacío y recursos gráficos. La publicación directa desde el panel y la gestión de noticias requieren el servidor de la aplicación. No se incluyen bases de datos, cuentas, claves o publicaciones de prueba.

La información institucional y la restauración del escudo están sujetas a validación. La demostración solicita no indexación y no representa el lanzamiento oficial.

El inicio incluye una portada audiovisual de ancho completo, presentación breve, cuatro accesos a la oferta educativa, acompañamiento y consulta de admisiones. El video de archivo está identificado y acreditado; las imágenes ilustrativas no representan alumnado real ni instalaciones verificadas del colegio.

## Gestión de contenidos

El acceso `/admin/` permite editar textos, elegir imágenes y videos de reemplazo, ajustar colores y modificar respuestas de Lumi. Guarda el borrador y los archivos elegidos en este navegador; permite exportar el JSON y descargar cada archivo. No guarda en el servidor ni publica cambios. Consultar `GUIA_DESARROLLO_PRODUCCION.md` para las fases completas de edición, publicación privada y lanzamiento.

La bandeja `/admin/admisiones.html` está preparada para el servicio privado de solicitudes. En esta vista previa no recibe datos personales: el formulario de admisiones actual prepara un mensaje que la familia decide enviar por WhatsApp.

## Lumi

El asistente de matrícula se llama Lumi. El botón conserva el personaje y el emblema de la imagen de referencia; la mano se recorta en una capa y gira suavemente sobre la muñeca. El aro dorado, la cabeza y el cuerpo permanecen estables. La preferencia de reducir movimiento desactiva el saludo.

## Adaptación por categorías

La portada compacta enlaza a Conócenos, Oferta educativa, Vida en el colegio, Admisiones y Contacto. Las listas extensas se consultan en acordeones de apertura única dentro de cada categoría. Noticias continúa como acceso secundario sin publicaciones de prueba.

Los contenidos compartidos se mantienen en `contenido/colegio.json`. Para regenerar la exportación y revisarla:

```powershell
node scripts/generar-sitio.mjs
node --test scripts/*.test.mjs
node scripts/verificar-sitio.mjs
node scripts/servir-sitio.mjs --port 4873
```

Vista local: `http://127.0.0.1:4873/colegio-nuevo-mundo-preview/`.

Consultar `GUIA_ADAPTACION_CONTENIDOS.md` para edición, datos pendientes, limitaciones y fases de publicación. Esta implementación no activa el panel privado ni publica automáticamente en GitHub Pages.

La adaptación audiovisual del 15 de noviembre está documentada en `GUIA_PORTADA_AUDIOVISUAL.md`. Los textos e imágenes de portada se editan en `inicio`, dentro de la misma fuente JSON. Las fuentes y el video se sirven localmente; el video no se descarga automáticamente en móvil, con movimiento reducido o con ahorro de datos disponible en el navegador.
