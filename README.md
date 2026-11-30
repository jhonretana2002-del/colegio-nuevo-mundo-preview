# Colegio Nuevo Mundo · Vista previa

Visualización del diseño: https://jhonretana2002-del.github.io/colegio-nuevo-mundo-preview/

La rama `main` muestra la exportación estática de demostración. La rama `codex/admin-permisos-contenido` contiene además el desarrollo del panel administrativo, la API privada, migraciones, herramientas de publicación y pruebas. El panel operativo necesita un servidor y MariaDB; GitHub Pages solo muestra la vista previa estática. No se incluyen bases de datos, cuentas ni claves reales.

La información institucional y la restauración del escudo están sujetas a validación. La demostración solicita no indexación y no representa el lanzamiento oficial.

El inicio incluye una portada audiovisual de ancho completo, presentación breve, cuatro accesos a la oferta educativa, acompañamiento y consulta de admisiones. El video de archivo está identificado y acreditado; las imágenes ilustrativas no representan alumnado real ni instalaciones verificadas del colegio.

## Gestión de contenidos

El acceso `/admin/` incluye una muestra para explorar los campos y revisar cambios en GitHub Pages. Su conexión con la API privada para autenticación, guardado, revisión con devolución motivada e historial está preparada en `backend/`, pero aún no se ha desplegado ni probado con MariaDB real. El guardado en MariaDB y la publicación visible requieren instalar el servidor privado. Consultar `GUIA_GESTION_CONTENIDOS.md` para los campos disponibles y la validación institucional pendiente.

Las fases 1 y 2 del panel están concluidas en código y pruebas locales. La fase 3 ya incluye servicio público, publicación automática y restauración comprobada; falta cerrar el recorrido integral y la revisión final antes de declarar lista la entrega. La conexión a MariaDB real se hará como último paso técnico de la instalación. Consultar `AVANCE_PANEL_ADMINISTRATIVO.md`, `LISTA_PARA_INSTALAR.md` e `INSTALACION_SERVIDOR.md`.

## Lumi

El asistente de matrícula se llama Lumi. El botón conserva el personaje y el emblema de la imagen de referencia; la mano se recorta en una capa y gira suavemente sobre la muñeca. El aro dorado, la cabeza y el cuerpo permanecen estables. La preferencia de reducir movimiento desactiva el saludo.

## Adaptación por categorías

La portada compacta enlaza a Conócenos, Oferta educativa, Vida en el colegio, Admisiones y Contacto. Las listas extensas se consultan en acordeones de apertura única dentro de cada categoría. Noticias continúa como acceso secundario sin publicaciones de prueba.

Los contenidos compartidos se mantienen en `contenido/colegio.json`. Para regenerar la exportación y revisarla:

```powershell
node scripts/generar-sitio.mjs
node --test scripts/video-portada.test.mjs
python scripts/verificar-sitio.py
python scripts/servir-sitio.py --port 4873
```

Vista local: `http://127.0.0.1:4873/colegio-nuevo-mundo-preview/`.

Consultar `GUIA_ADAPTACION_CONTENIDOS.md` para edición, datos pendientes, limitaciones y fases de publicación. Esta implementación no activa el panel privado ni publica automáticamente en GitHub Pages.

La revisión aprobada en MariaDB también puede prepararse en una carpeta local independiente para comprobar todas las páginas con el diseño actual. El procedimiento y sus límites están en `backend/README.md`, sección «Vista previa local de una revisión aprobada».

La adaptación audiovisual del 15 de noviembre está documentada en `GUIA_PORTADA_AUDIOVISUAL.md`. Los textos e imágenes de portada se editan en `inicio`, dentro de la misma fuente JSON. Las fuentes y el video se sirven localmente; el video no se descarga automáticamente en móvil, con movimiento reducido o con ahorro de datos disponible en el navegador.
