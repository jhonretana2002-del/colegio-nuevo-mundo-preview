# Diagnóstico del dedicado para instalar la web

**Si usas Termius y clave privada:** consulta [`USO_TERMIUS.md`](USO_TERMIUS.md). Ejecutas un comando en tu conexión habitual y descargas el HTML/JSON por SFTP, sin PowerShell ni túnel. `--no-serve` guarda los informes y termina sin abrir el puerto temporal.

**Uso sencillo desde Windows:** abre [`USO_FACIL.md`](USO_FACIL.md). Un comando inicia un asistente que pregunta dirección, usuario y puerto, utiliza SSH y abre el informe en el navegador. No es necesario escribir los comandos de las secciones técnicas siguientes.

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

El script descarga el código en un directorio temporal, ejecuta el inventario, observa recursos durante 30 segundos e imprime un enlace como:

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

## Revisión profunda (versión 2)

Además del inventario anterior, el informe incluye:

- CPU global y por núcleo, espera de I/O y steal, calculados por diferencias de contadores durante una observación pasiva. No se suman de nuevo los tiempos guest ya incluidos por el kernel.
- Memoria disponible mínima, actividad de swap y variación del contador de OOM cuando existen esos datos.
- Presión de CPU, memoria y disco (PSI), si el kernel la ofrece.
- Capacidad disponible e inodos en las rutas de instalación, datos, juegos y copias. Se identifica el sistema de archivos compartido; no se cuentan como discos independientes carpetas del mismo volumen.
- Inventario de dispositivos con `lsblk` si está disponible y actividad de lectura/escritura de `/proc/diskstats`. El porcentaje aproximado de tiempo de I/O no es una prueba de saturación ni de salud física. No sumar particiones, discos y capas RAID/LVM.
- Tráfico, errores y descartes por interfaz durante la muestra. No se mide ancho de banda contratado ni conectividad externa.
- Versiones de servicios, presencia de systemd y estado de `nginx -t`, sin recargar ni volcar configuraciones completas. Sin permisos no se considera una configuración validada.
- Estado parcial del firewall: políticas de filtrado IPv4 y presencia de UFW/nftables. No se vuelcan reglas completas ni se decide si un puerto es accesible desde internet.
- Conteos de patrones OOM, errores de I/O y de sistemas de archivos en hasta 2000 líneas del kernel de las últimas 24 horas. Los textos del registro no se incorporan al informe; falta de acceso o de mensajes no equivale a ausencia de problemas.
- Tareas con nombres de respaldo, sin leer sus contenidos ni afirmar que sean restaurables.

El HTML presenta un resumen en lenguaje sencillo y categorías técnicas desplegables. Se guardan `informe.html`, `informe.json` y `resumen.md`, con permisos privados. El enlace permite descargar los dos últimos.

La evaluación distingue alertas observadas, puntos de revisión, datos pendientes e información. Sus umbrales están en `profundo.py` y son criterios orientativos: 768 MiB disponibles, CPU media del 85%, espera de I/O del 10%, steal del 5%, un núcleo al 95%, menos de 5 GiB o del 10% de espacio, menos del 10% de inodos, y PSI full avg10 de memoria/disco del 5%. No son un SLA ni una política universal de dimensionamiento. Los conteos de errores de kernel requieren interpretación.

`autoriza_instalacion` y `listo_para_instalacion_automatica` permanecen en `false`. Esta etapa no elige ni ejecuta la instalación. Con el informe se revisarán después las alternativas sobre el dedicado.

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
python3 diagnostico.py --sample-seconds 300 --sample-interval 5
```

El directorio de `--output` debe ser nuevo. No se sobrescriben informes anteriores. Si falta un programa del inventario, se registra la ausencia y se continúa; no se instala automáticamente.

`--sample-seconds` admite 0-900 segundos y `--sample-interval` 1-30. La duración cero omite las diferencias de CPU y no inventa valores. El bootstrap acepta estos argumentos después del commit; por ejemplo, `bash -s -- COMMIT --sample-seconds 300`. El muestreo se hace dentro del proceso del diagnóstico; no instala agentes permanentes. Para una hora pico diferente se toma otro informe y se comparan sus fechas y resultados.

### Fuentes de las métricas

- [Linux: /proc y contadores de CPU/memoria](https://docs.kernel.org/filesystems/proc.html).
- [Linux: estadísticas de disco y reinicio de contadores](https://docs.kernel.org/admin-guide/iostats.html).
- [Linux: información de presión PSI](https://docs.kernel.org/accounting/psi.html).
- [Nginx: validación y recarga de configuración](https://nginx.org/en/docs/control.html).

## Pruebas

```text
python3 -m unittest discover -s infra/diagnostico -p 'test_*.py' -v
bash -n infra/diagnostico/bootstrap.sh
```

Las pruebas cubren sockets IPv4/IPv6/UDP, ocultación de credenciales de proxies, consultas incompletas, escape de HTML y acceso al informe únicamente a través de sus rutas con token. La ejecución real y el reenvío SSH deben comprobarse en el dedicado: no se ha realizado ninguna conexión a ese servidor durante el desarrollo.

El asistente Windows se prueba sin servidor real ni navegador con `./infra/diagnostico/test_iniciar.ps1` desde PowerShell. El workflow ejecuta pruebas Python y una recopilación real en Linux, además del asistente simulado en Windows. No se ha ejecutado contra el dedicado del propietario.
