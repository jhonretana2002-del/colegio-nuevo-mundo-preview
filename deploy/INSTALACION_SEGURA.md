# Instalación inicial con plan previo

Esta entrega prepara **colegionuevomundo.com** en Ubuntu 22.04, reutilizando Nginx. Es una primera versión para instalación inicial: no actualiza ni sobrescribe una instalación existente. No implementa migraciones SQL ni cambios de DNS, firewall o del panel.

## Un comando en Termius

Se publica una entrega `colegio-installer-v1.0.0-rc1` únicamente cuando las pruebas pasan. El comando que se entregue al propietario debe descargar `deploy/iniciar.sh` desde el SHA completo revisado y pasar ese nombre de entrega, no una rama variable.

El lanzador descarga el paquete preparado y su comprobante desde la entrega GitHub por HTTPS, verifica integridad y extrae rutas permitidas. No construye la web en el dedicado. Los archivos de descarga quedan en una carpeta privada `/var/tmp/cnm-paquete-*`.

El programa primero valida el plan. Si cumple las condiciones, muestra qué hará y pide confirmar el respaldo y la ejecución, correo para HTTPS y una cuenta propia del editor. La contraseña se introduce sin mostrarla y no se pasa por argumentos. La autenticación se comprueba antes de marcar la instalación como terminada.

## Condiciones que detienen la instalación

- Sistema distinto de Ubuntu 22.04 o arquitectura no compatible con la versión fijada de Node.
- Paquete incompleto o modificado; falta de herramientas del host. No instala ni actualiza paquetes automáticamente.
- Configuración Nginx inválida, dominio ya utilizado, cuenta o recursos propios preexistentes.
- UFW sin lectura completa o inactivo; reservas del panel sin confirmar; ningún puerto interno disponible.
- Dominio que no resuelve exclusivamente a direcciones locales del dedicado. Proxy/NAT o IPv6 requieren una integración explícita; esta entrega publica por IPv4.
- Memoria disponible mínima inferior a 4,75 GiB, CPU media elevada o almacenamiento sin el margen propuesto.
- Falta de terminal interactiva o cancelación de la revisión del plan.

El diagnóstico se repite antes de aplicar cambios y se comprueba el enlace del puerto. Esto reduce carreras, pero un servicio externo todavía puede ocuparlo después: el inicio fallará y se intentará retirar la publicación del colegio. No se detienen servicios ajenos para liberar puertos.

## Cambios previstos

- Usuario `colegio-nm`, servicio `colegio-nuevo-mundo.service`, código/runtime en `/opt/colegio-nuevo-mundo`, datos en `/var/lib/colegio-nuevo-mundo` y configuración privada en `/etc/colegio-nuevo-mundo`.
- Node privado **v24.24.0**, con comprobantes x64/arm64 fijados en `runtime.json`; no sustituye el Node del sistema.
- Sitio Nginx propio, backend en loopback, autenticación privada y certificado propio con Certbot webroot. Nginx se valida y recarga; no se reinicia.
- Límites de la web: 512 MiB, cuota equivalente a medio núcleo, 64 tareas y prioridad reducida.
- Copia inicial y tarea diaria propias: CPU al 25% de un núcleo, memoria máxima 256 MiB y prioridad de I/O reducida. Las copias locales deben incluirse después en el respaldo externo del propietario.

No modifica MariaDB, Redis, PHP, Wings, Docker, las reglas UFW ni los datos de juegos. El contenido del editor sigue usando archivos. Compartir CPU, disco, red y Nginx mantiene riesgos comunes; una recarga o tarea del host no puede prometer impacto nulo. Se deben comparar las métricas de Minecraft antes y después.

## Si algo falla

El programa registra un estado privado en `/var/tmp/cnm-operacion-*/estado.json`. Ante errores o señales normales de interrupción intenta desactivar el servicio nuevo, retirar exclusivamente sus archivos publicados y validar/recargar Nginx. No restaura todo el dedicado.

Conserva código, configuración, cuenta y datos del colegio para revisión; no los borra para forzar otro intento. Si falla la recuperación lo comunica y registra las acciones pendientes. Una ejecución posterior se detiene si encuentra esos recursos: se requiere revisar el estado, sin usar `--force` ni borrar carpetas a ciegas. No hay reanudación automática tras SIGKILL, pérdida eléctrica o caída completa del host en esta primera entrega.

No se garantiza revertir certificados parciales o cambios concurrentes hechos por otros administradores. Se registran y comparan huellas de los sitios Nginx existentes; un cambio ajeno durante la ejecución detiene el cierre de la instalación y requiere revisión.

## Pruebas y límites de lo demostrado

El workflow `installer-release.yml` prueba el plan, el proyecto y una instalación en VM desechable Ubuntu 22.04 con systemd, Nginx y Node reales. Utiliza un certificado ficticio para probar HTTPS local; no acredita la emisión real de Let's Encrypt ni la llegada externa a tu dominio. Prueba 401 sin contraseña, acceso correcto, respaldo y recuperación sin retirar los sitios ajenos.

Estas pruebas no se ejecutan en el dedicado del propietario. Antes de producción quedan DNS real, UFW, copias externas restaurables y comportamiento en hora pico. El instalador no interpreta la confirmación del usuario como una comprobación automática de sus respaldos.
