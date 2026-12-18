# Generar el diagnóstico desde Termius

Utiliza tu conexión guardada y tu clave privada habituales. No necesitas PowerShell, otra cuenta ni compartir la clave.

## 1. Conéctate al dedicado

En Termius, abre tu servidor como lo haces normalmente. El comando siguiente se pega en la terminal del dedicado, no en la consola de un servidor Minecraft.

## 2. Copia una sola línea

```bash
curl -fsSL --connect-timeout 10 --max-time 60 https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/main/infra/diagnostico/bootstrap.sh | bash -s -- main --no-serve
```

Este comando descarga y ejecuta el diagnóstico del proyecto. Para fijar una versión revisada, sustituye los dos `main` por su identificador completo; el comando que se entregue para una versión concreta ya los incluirá.

Espera hasta que aparezca **Informes guardados en:**, seguido de una carpeta como `/tmp/cnm-diagnostico-XXXXXXXX`. La observación dura 30 segundos, además de las consultas del inventario. Este modo termina automáticamente y no abre un puerto para consultar el informe.

El diagnóstico no instala paquetes, cambia configuraciones activas ni reinicia servicios. Si falta un requisito o un permiso, lo indica. No intenta instalar programas ni cambiar permisos para solucionarlo. Los informes contienen información técnica privada del servidor.

## 3. Descarga los archivos

Abre la sección **SFTP** de Termius y conecta con el mismo servidor y usuario. Ve a la carpeta exacta que indicó el diagnóstico y descarga:

- **informe.html:** ábrelo con doble clic en tu ordenador para ver el resultado en el navegador.
- **informe.json:** conserva este archivo para compartirlo por el chat y analizar la instalación.

También hay un `resumen.md` opcional. Los archivos solo son accesibles con la cuenta que ejecutó el diagnóstico; no hay que publicarlos ni abrir el firewall. Si usaste otra cuenta para ejecutarlo, usa esa misma para descargarlos.

Si el comando se ejecuta sin permisos de administrador, algunas comprobaciones pueden quedar pendientes. Eso no confirma por sí solo que exista un problema.

## 4. Revisar antes de instalar

Comparte el archivo JSON por un canal privado. Primero se analiza el dedicado y se aclaran las reservas de Pterodactyl, el comportamiento en hora pico y los respaldos. Con esos datos se proponen las formas de instalar la página; este comando no la instala.

## Modo ampliado: UFW, reservas, base de datos y dominio

Para el diagnóstico previo a la instalación, el comando puede incluir:

```bash
curl -fsSL --connect-timeout 10 --max-time 60 https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/main/infra/diagnostico/bootstrap.sh | bash -s -- main --no-serve --extended --domain colegionuevomundo.com --sample-seconds 900
```

Espera **15 minutos más las consultas del inventario**, manteniendo Termius conectado. Descarga los informes de la carpeta que aparezca al terminar, igual que antes.

Este modo añade:

- Las reglas declaradas por UFW, con dirección, origen y familia IPv4/IPv6. No abre ni cierra puertos.
- Consulta opcional de las asignaciones del panel mediante MariaDB local, incluidas las no asignadas a un servidor. Considera las de todos los nodos como reservadas de forma conservadora; no identifica automáticamente el nodo físico correspondiente.
- Versión de MariaDB, puerto, socket, configuración de escucha, codificación, cifrado obligatorio si se informa, límites y contadores básicos de conexiones.
- Resolución de `colegionuevomundo.com` desde el dedicado y coincidencias exactas de ese nombre en los sitios Nginx inventariados. No cambia DNS ni verifica todavía HTTPS o todos los registros IPv6.
- Una lista provisional de puertos internos que no aparecen en escucha ni en las reservas leídas. No se genera esa lista si falta una consulta y no autoriza una instalación.

**La lectura local de MariaDB usa la cuenta root solo si el acceso por socket sin contraseña ya está permitido.** No lee `.env`, contraseñas guardadas, claves SSH ni tokens para conseguir acceso. Las consultas usan transacciones de solo lectura y campos permitidos; no leen usuarios, contraseñas ni contenido de la aplicación. Si no se puede acceder, se indica como pendiente y no se cambian permisos.

La base actual de Pterodactyl se consulta únicamente para inventariar sus asignaciones. No se reutilizará como base de la página. La web portable actual guarda su contenido en archivos; cualquier función futura con SQL debe tener una base y una cuenta propias.

El estado de UFW no prueba por sí solo la exposición a internet: también pueden intervenir reglas de Docker/NAT, IPv6 y el firewall del proveedor. Los respaldos y su recuperación siguen necesitando verificación independiente.

[Termius: transferencia de archivos mediante la conexión guardada](https://termius.com/free-ssh-client-for-windows).
