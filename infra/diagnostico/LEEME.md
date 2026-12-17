# Diagnóstico del dedicado para instalar la web

Este diagnóstico inventaría el servidor Linux para revisar y ajustar el instalador portable existente en `deploy/instalar-ubuntu.sh`. No instala paquetes, reinicia servicios, modifica el firewall ni cambia Minecraft, Wings o Pterodactyl. Escribe los informes en un directorio privado y, al usar `--serve`, abre temporalmente un puerto de loopback para consultarlos.

## Un comando desde tu ordenador

Requisitos: SSH en el ordenador; Linux, `curl` y Python 3.8 o superior en el dedicado. El acceso SSH debe permitir reenvío TCP. El puerto local y remoto 18765 deben estar disponibles. Si uno está ocupado, se informa del problema y no se detiene ningún servicio.

Desde PowerShell o una terminal de tu ordenador, reemplaza `USUARIO` e `IP_DEL_DEDICADO`:

```text
ssh -o ExitOnForwardFailure=yes -L 127.0.0.1:18765:127.0.0.1:18765 USUARIO@IP_DEL_DEDICADO "curl -fsSL https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/main/infra/diagnostico/bootstrap.sh | bash"
```

La variante fijada a un commit permite ejecutar exactamente la versión revisada. Sustituye `COMMIT` por el SHA completo de la versión publicada, tanto en la URL como después de `--`:

```text
ssh -o ExitOnForwardFailure=yes -L 127.0.0.1:18765:127.0.0.1:18765 USUARIO@IP_DEL_DEDICADO "curl -fsSL https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/COMMIT/infra/diagnostico/bootstrap.sh | bash -s -- COMMIT"
```

Si tu SSH utiliza otro puerto, añade `-p PUERTO_SSH` antes de `USUARIO@IP_DEL_DEDICADO`. Utiliza tu método habitual de autenticación; no es necesario compartir contraseñas ni claves privadas en el chat.

El script descarga el código en un directorio temporal, ejecuta el inventario e imprime un enlace como:

```text
ENLACE PRIVADO: http://127.0.0.1:18765/TOKEN_ALEATORIO/
```

Mantén abierta la terminal y abre **el enlace completo que imprima el comando**, desde el mismo ordenador que inició SSH. Ese enlace permite ver y descargar el diagnóstico por el túnel; no es una URL pública del dedicado. Puedes compartir el enlace en este chat mientras el túnel siga abierto para analizarlo desde este equipo. Si la sesión se cierra o caduca, conserva el JSON descargado para continuar el análisis.

El enlace caduca tras una hora. Ctrl+C cierra la conexión SSH; el proceso remoto termina como máximo al caducar. Los archivos del informe permanecen en el directorio `/tmp/cnm-diagnostico-…` que se indica en pantalla, con directorio privado y archivos de lectura exclusiva para su propietario. No se crea un servicio permanente de sistema.

## Qué contiene

- Distribución, kernel, arquitectura, CPU, carga, memoria y espacio disponible.
- Servicios y paquetes instalados. El inventario de paquetes admite Debian/Ubuntu y distribuciones con RPM; otros sistemas quedan identificados como no disponibles.
- Puertos TCP/UDP en escucha, direcciones de escucha y nombres de procesos cuando los permisos lo permiten.
- Contenedores, imágenes, puertos, consumo instantáneo y límites de memoria/CPU de Docker.
- Presencia del panel y Wings. Del Nginx del host se extraen solo `listen`, `server_name`, `root` y el destino de red de `proxy_pass`, descartando usuario, contraseña, ruta y query del proxy. No se vuelcan las configuraciones completas ni sus cabeceras.
- Datos que faltan y criterios para preparar el instalador.

El inventario suele ser más completo con un administrador que pueda leer servicios, sockets y Docker. Ejecutar sin esos permisos produce un informe parcial expresamente marcado; no autoriza a añadir al usuario al grupo Docker ni a cambiar permisos del servidor.

No se consultan `.env`, variables de entorno de los contenedores, claves SSH, tokens de Wings, archivos de jugadores ni contenido de bases de datos. El informe incluye topología técnica, dominios, rutas y versiones; su transporte permanece privado por SSH y no se sube automáticamente a ningún servicio.

## Qué no decide por sí solo

Los puertos libres en esta lectura pueden estar reservados en Pterodactyl para servidores apagados. Los límites y el consumo instantáneo tampoco demuestran capacidad disponible durante el pico de jugadores. Por eso `listo_para_instalacion_automatica` permanece en `false` hasta revisar el informe y confirmar dominio, tipo de aplicación, asignaciones y carga real.

No se ejecuta el build de la web en el dedicado. El instalador posterior deberá desplegar una versión ya compilada/exportada, preservar el proxy existente, aplicar límites si hay backend y contemplar validación y reversión. Este diagnóstico no mide los TPS de Minecraft.

## Uso directo en Linux

```text
python3 diagnostico.py
python3 diagnostico.py --output /ruta/nueva/informe
python3 diagnostico.py --serve --port 18765 --ttl 3600
```

El directorio de `--output` debe ser nuevo. No se sobrescriben informes anteriores. Si falta un programa del inventario, se registra la ausencia y se continúa; no se instala automáticamente.

## Pruebas

```text
python3 -m unittest discover -s infra/diagnostico -p 'test_*.py' -v
bash -n infra/diagnostico/bootstrap.sh
```

Las pruebas cubren sockets IPv4/IPv6/UDP, ocultación de credenciales de proxies, consultas incompletas, escape de HTML y acceso al informe únicamente a través de sus rutas con token. La ejecución real y el reenvío SSH deben comprobarse en el dedicado: no se ha realizado ninguna conexión a ese servidor durante el desarrollo.
