# Colegio Nuevo Mundo · Vista previa

Visualización del diseño: https://jhonretana2002-del.github.io/colegio-nuevo-mundo-preview/

Este repositorio contiene el sitio estático portable y un editor en `/admin/`. La vista incluye portada, diseño de noticias vacío y recursos gráficos. El panel permite guardar y publicar versiones completas en GitHub con un acceso detallado del propietario, sin base de datos ni servidor adicional. La gestión privada de solicitudes requiere el servidor de la aplicación. No se incluyen bases de datos, cuentas ni claves reales.

La información institucional y la restauración del escudo están sujetas a validación. La demostración solicita no indexación y no representa el lanzamiento oficial.

El inicio incluye una portada audiovisual de ancho completo, presentación breve, cuatro accesos a la oferta educativa, acompañamiento y consulta de admisiones. El video de archivo está identificado y acreditado; las imágenes ilustrativas no representan alumnado real ni instalaciones verificadas del colegio.

## Gestión de contenidos

Para revisar el dedicado con Minecraft/Pterodactyl, consulta el [asistente de uso fácil](infra/diagnostico/USO_FACIL.md): un comando en PowerShell pregunta los datos de acceso y abre un informe privado en el navegador. El diagnóstico profundo observa CPU, memoria, disco y red, revisa servicios y contenedores y marca datos pendientes, sin instalar la web ni cambiar configuraciones activas. La documentación técnica está en [`infra/diagnostico/LEEME.md`](infra/diagnostico/LEEME.md). Primero se recopila el informe; después se propone la instalación.

**Instalación portable en Ubuntu, junto a Pterodactyl:** consulte `INSTALAR_EN_UBUNTU.md`. Genere el paquete con `node scripts/crear-paquete.mjs`; incluya el archivo `.sha256` al transferirlo. El instalador añade un dominio independiente en Nginx, prepara HTTPS, un servicio sin base de datos y respaldos diarios. En el dedicado el panel guarda directamente, sin claves de GitHub. No modifica MariaDB, Docker, Wings ni los puertos de Minecraft. Debe probarse primero con un subdominio y respaldo del dedicado.

El acceso `/admin/` permite editar textos, elegir imágenes y videos de reemplazo, ajustar colores y modificar respuestas de Lumi. El borrador se conserva automáticamente tras **2 segundos** sin escribir, incluso si hay campos incompletos. Pulse **Conectar GitHub** y configure un acceso detallado limitado a este repositorio con **Contents: Read and write**; los cambios válidos se publicarán automáticamente tras **10 segundos** sin editar. No hay confirmaciones en el modo automático; **Guardar cambios → Aceptar** permanece como alternativa manual. La credencial permanece solo en memoria hasta cerrar, desconectar o recargar la pestaña. Nunca se guarda en el repositorio, localStorage, sessionStorage, URLs ni exportaciones. El panel valida los archivos, genera las ocho páginas y Lumi, y crea un único commit sin forzar la rama. Confirma la publicación al comprobar la versión de las ocho páginas en GitHub Pages. Los archivos nuevos pueden sumar hasta 50 MB por operación; reduzca los videos antes de publicarlos.

**Guardar solo borrador local** y **Exportar JSON** siguen disponibles y no publican. La publicación depende de que GitHub Pages esté habilitado para `main` y de que el propietario autorice el acceso; la conexión de Codex a GitHub no autoriza automáticamente al navegador. Consulte `GUIA_PUBLICACION_PORTABLE.md` para configuración, recuperación y traslado al dedicado.

La bandeja `/admin/admisiones.html` está preparada para el servicio privado de solicitudes. En esta vista previa no recibe datos personales: el formulario de admisiones actual prepara un mensaje que la familia decide enviar por WhatsApp.

En **Testimonios y valoraciones** puede editar nombres, comentarios y estrellas, agregar entradas y quitarlas con confirmación. Se conservan las tres valoraciones actuales con su identificación de ejemplos de diseño. Los testimonios reales se gestionan por separado: nombre, comentario, fecha, calificación opcional, enlace de origen opcional cuando se reciben directamente y confirmación del vínculo familiar. El selector permite mostrar ejemplos, testimonios revisados o ambos. Los cambios usan el mismo guardado manual y automático del panel, tanto en GitHub como en el dedicado; quitar una entrada puede deshacerse antes de publicarla.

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

Consultar `GUIA_ADAPTACION_CONTENIDOS.md` para edición y datos pendientes. El guardado autenticado del panel publica el sitio en GitHub Pages; las funciones privadas de personal y admisiones continúan pendientes del servidor.

La adaptación audiovisual del 15 de noviembre está documentada en `GUIA_PORTADA_AUDIOVISUAL.md`. Los textos e imágenes de portada se editan en `inicio`, dentro de la misma fuente JSON. Las fuentes y el video se sirven localmente; el video no se descarga automáticamente en móvil, con movimiento reducido o con ahorro de datos disponible en el navegador.
