# Instalar la web en el dedicado: guía para empezar

Este paquete incluye la página, el editor y un servicio de guardado portable. No necesita GitHub para funcionar una vez instalado. El panel guarda el contenido en el dedicado; pulsar **Guardar cambios** aplica la versión a la página sin pedir tokens. El autoguardado también permanece disponible. Para entrar al panel se utiliza la cuenta elegida durante la instalación.

## Tu servidor con Minecraft y Pterodactyl

El instalador está diseñado para añadir una web independiente al Nginx del servidor, con un **dominio o subdominio diferente** del panel Pterodactyl. No se ejecuta dentro de un servidor de Minecraft ni necesita un egg de Pterodactyl.

- No modifica MariaDB, Wings, Docker, los servidores de juegos, sus archivos ni sus asignaciones.
- No cambia el firewall ni los puertos **25565 y 19132**, sean TCP o UDP.
- Crea su propio servicio, usuario y carpetas. Usa un puerto interno libre entre 14874 y 14900, accesible solo desde el mismo servidor.
- Nginx comparte 80/443 mediante nombres de dominio. Solo se añade `colegio-nuevo-mundo.conf`; se valida la configuración y se hace una recarga, no se reinicia Nginx.
- Si detecta otro servidor web en 80/443 sin Nginx, o un dominio ya utilizado, se detiene y pide revisión en lugar de reemplazarlo.
- La web queda limitada a 512 MB de RAM y medio núcleo de CPU; antes de instalar exige al menos 768 MB de memoria disponible y 1 GB libre en los volúmenes de instalación. Esto no sustituye medir la carga real del dedicado.

Antes de la primera instalación, guarda un snapshot/respaldo del dedicado desde el proveedor. El instalador aún debe probarse en tu servidor concreto; no se ha ejecutado aquí sobre tu instalación de Pterodactyl.

## 1. Lo que necesitas

1. Acceso SSH al **Ubuntu del dedicado**, con `root` o un usuario que pueda usar `sudo`. La consola del servidor Minecraft no sirve para instalar la web.
2. Ubuntu **20.04** (también contempla 22.04/24.04/26.04), arquitectura x86_64 o arm64 y systemd. Ubuntu 20.04 terminó el soporte estándar en mayo de 2025: necesita Ubuntu Pro/ESM para cobertura de seguridad vigente. Este script no actualiza la distribución.
3. Un dominio o subdominio nuevo. Ejemplo: `colegio.tudominio.com`, mientras Pterodactyl sigue en `panel.tudominio.com`.
4. En el proveedor del dominio, crea un registro **A** para ese subdominio con la IP pública del dedicado. Si existe un registro AAAA, también debe apuntar al IPv6 correcto. Si usas Cloudflare, empieza con el registro en modo **Solo DNS**.
5. El dominio debe llegar a Nginx por los puertos 80 y 443. Si Pterodactyl ya los utiliza, normalmente ya están habilitados. Si hace falta abrirlos en el proveedor, agrega esos dos sin eliminar las reglas de Minecraft, SSH o Wings.

No compartas contraseñas de SSH ni del panel en un chat. No necesitas generar claves de GitHub para instalar.

## 2. Subir el paquete

Descarga `colegio-portable-ubuntu.tar.gz` y su archivo `.sha256`. En Windows puedes usar WinSCP con protocolo **SFTP**, el host/IP y tu usuario SSH. Sube ambos a tu carpeta personal del dedicado, por ejemplo `/home/tuusuario/`. No los subas a la carpeta de un servidor de Minecraft ni al gestor de archivos de Pterodactyl.

Abre una terminal SSH al dedicado. En Windows Terminal puedes ejecutar `ssh tuusuario@IP_DEL_DEDICADO`. Entra en la carpeta donde subiste el paquete y verifica:

```bash
sha256sum -c colegio-portable-ubuntu.tar.gz.sha256
```

Debe mostrar `OK`. Si no coincide, descarga y sube de nuevo el archivo.

## 3. Instalar

Desde esa misma carpeta ejecuta:

```bash
tar -xzf colegio-portable-ubuntu.tar.gz
cd colegio-portable
sudo bash deploy/instalar-ubuntu.sh
```

La primera ejecución te pide cuatro datos: **dominio, correo para HTTPS, usuario y contraseña del panel**. El correo no configura un buzón; se usa para el certificado. Al escribir la contraseña no aparecen caracteres: es normal. Elige una contraseña larga y guárdala en un gestor de contraseñas.

El instalador verifica el paquete, instala una copia privada de Node.js 24, prepara Nginx y el certificado del nuevo dominio, crea el servicio y los respaldos diarios. No instala una base de datos ni ejecuta actualizaciones generales del sistema. Solo descarga paquetes necesarios para esta web. Si hay un error, conserva los datos; no ejecutes comandos de borrado para volver a empezar.

Al terminar verás las direcciones:

```text
https://TU_DOMINIO/
https://TU_DOMINIO/admin/
```

## 4. Probar el guardado

1. Abre `/admin/`. El navegador pide el usuario y contraseña creados al instalar; los reutiliza durante la sesión.
2. Debe aparecer **Guardado directo en el servidor**. No aparece la ventana de acceso a GitHub.
3. Cambia una frase y pulsa **Guardar cambios**. Comprueba el mensaje **Cambios guardados y aplicados a la página** y abre la portada. Los cambios de texto se aplican al completar el guardado, sin esperar un despliegue de GitHub Pages.
4. Las imágenes y videos pueden tardar según el tamaño y la conexión. Los campos inválidos no se publican.
5. Comprueba también que puedes entrar en Pterodactyl y en Minecraft Java/Bedrock como antes.

La categoría **Testimonios y valoraciones** permite agregar, editar y quitar entradas del carrusel. Las valoraciones de muestra se mantienen inicialmente. Puede elegir mostrar ejemplos, testimonios reales revisados o ambos; los testimonios recibidos directamente no necesitan un enlace de Facebook. Nombre, comentario y estrellas se editan desde el panel. Para incorporar la opción a una instalación anterior, actualice el código con el paquete nuevo; el instalador conserva el contenido guardado.

El servidor anterior de GitHub Pages sigue siendo una copia independiente; esta instalación no sincroniza automáticamente los cambios del dedicado a GitHub. Los respaldos del dedicado son los que conservan el contenido editado allí.

## 5. Dónde queda todo

| Ruta | Contenido |
| --- | --- |
| `/opt/colegio-nuevo-mundo` | Código y Node.js, separados del resto del servidor. |
| `/var/lib/colegio-nuevo-mundo` | Versiones publicadas y medios subidos. |
| `/etc/colegio-nuevo-mundo` | Configuración privada, clave interna y contraseña del panel hasheada. |
| `/etc/nginx/sites-available/colegio-nuevo-mundo.conf` | Solo la configuración web del colegio. Contiene una clave interna; no se comparte. |
| `/var/backups/colegio-nuevo-mundo` | Respaldos diarios privados, conservados durante 14 días. |

Los respaldos incluyen la versión activa, los medios, el código y la configuración de **esta web**, no la base de Pterodactyl ni los mundos de Minecraft. Contienen secretos: no los publiques en GitHub ni en una carpeta web. Copia periódicamente uno a otro equipo; un respaldo en el mismo disco no protege frente a la pérdida del dedicado.

Respaldo manual:

```bash
sudo colegio-respaldar
```

## 6. Si algo falla

Estos comandos solo consultan la web del colegio y Nginx:

```bash
sudo systemctl status colegio-nuevo-mundo --no-pager
sudo journalctl -u colegio-nuevo-mundo -n 50 --no-pager
sudo nginx -t
```

- **DNS/certificado:** revisa que A y AAAA apunten al dedicado y que el proveedor permita llegar al puerto 80. No se usa el modo `standalone` de Certbot: no se detiene Nginx para obtener el certificado.
- **Dominio ya utilizado:** elige otro subdominio; no reemplaces el host de Pterodactyl.
- **Sin memoria disponible:** no fuerces la instalación mientras Minecraft necesita esa memoria. Libera recursos o amplía el dedicado.
- **Nginx previo con errores:** corrige su configuración antes de instalar; el script no intenta repararla ni reiniciar Pterodactyl.

Si necesitas ayuda, comparte únicamente el mensaje de error. No envíes `service.env`, contraseñas, claves de Nginx ni respaldos privados.

## Actualizar o mover la web

Para actualizar el código, genera/sube un paquete nuevo y ejecuta el mismo instalador desde la nueva carpeta extraída. Conserva el contenido y la cuenta. No borres `/var/lib/colegio-nuevo-mundo`. Antes de actualizar, crea un respaldo manual.

Para moverla a otro dedicado hay que llevar código, datos y configuración privada, no solamente las páginas HTML. Un respaldo incluye esos componentes. Su restauración requiere revisar permisos, DNS y rutas con el servicio detenido; no se incluye aún una restauración automática de respaldos. La web no depende de una base de datos o servicio propietario.

Este paquete edita el contenido público. No incluye almacenamiento de expedientes, matrículas ni solicitudes privadas de estudiantes. Esas funciones requieren una instalación y revisión específicas.
