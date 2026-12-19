# Instalación inicial con plan previo

Esta entrega prepara **colegionuevomundo.com** en Ubuntu 22.04, reutilizando Nginx. Es una primera versión para instalación inicial: no actualiza ni sobrescribe una instalación existente. No implementa migraciones SQL ni cambios de DNS, firewall o del panel.

## Un comando en Termius

La entrega `colegio-installer-v1.0.0-rc5` se publica cuando pasan las pruebas. El comando de Termius descarga primero el lanzador desde el commit revisado. Recibe dos argumentos, el modo de ejecución y la huella SHA-256 del paquete de esa entrega.

Con `--plan-only` se comprueban las condiciones del dedicado y se termina antes de crear la cuenta del colegio o recargar Nginx. Con `--install` se repiten las comprobaciones y se piden las confirmaciones. El lanzador descarga el paquete en una carpeta privada, compara su huella con la indicada y elimina la descarga al salir.

El programa primero valida el plan. Si cumple las condiciones, muestra qué hará y pide confirmar el respaldo y la ejecución, correo para HTTPS y una cuenta propia del editor. La contraseña se introduce sin mostrarla y no se pasa por argumentos. La autenticación se comprueba antes de marcar la instalación como terminada.

## Acceso y seguimiento de admisiones

El [panel del colegio](https://colegionuevomundo.com/admin/) y la [bandeja de admisiones](https://colegionuevomundo.com/admin/admisiones.html) usan la misma cuenta. Al instalar, pulse Enter para aceptar el usuario `administrador` o escriba su propio nombre de usuario. Elija una contraseña de 14 a 128 caracteres y guárdela en su gestor. Termius muestra las direcciones y el usuario al finalizar.

En la página de Admisiones, la familia revisa su consulta, autoriza el uso de sus datos para seguimiento y pulsa **Enviar al colegio**. Recibe una referencia. WhatsApp sigue disponible como canal independiente. El personal puede buscar, filtrar, marcar **En contacto** o **Resuelta** y eliminar una solicitud. La vista estática de GitHub conserva los ejemplos y el envío por WhatsApp.

La capacidad de la bandeja activa es de 10 000 solicitudes. Si alcanza ese límite, el colegio puede revisar y eliminar registros desde el panel y WhatsApp sigue disponible. El servicio guarda las solicitudes en `/var/lib/colegio-nuevo-mundo/admissions.sqlite`. El respaldo incluye una copia coherente de esa base. Limite el acceso a los respaldos externos al personal autorizado. Eliminar una solicitud la retira de la bandeja activa. Las copias locales anteriores rotan a los 14 días y las externas siguen la retención del propietario.

## Condiciones que detienen la instalación

- Sistema distinto de Ubuntu 22.04 o arquitectura no compatible con la versión fijada de Node.
- Paquete incompleto o modificado; falta de herramientas del host. No instala ni actualiza paquetes automáticamente.
- Configuración Nginx inválida, dominio ya utilizado, cuenta o recursos propios preexistentes.
- UFW inactivo o acceso entrante IPv4 a 80 y 443 sin confirmar en sus reglas. Los perfiles se consultan por nombre. Las reglas particulares de interfaz, origen o destino pueden requerir revisión manual. El firewall del proveedor y la llegada externa se verifican por separado.
- Reservas del panel sin confirmar o ningún puerto interno disponible.
- Dominio que no resuelve exclusivamente a direcciones locales del dedicado. Proxy/NAT o IPv6 requieren una integración explícita; esta entrega publica por IPv4.
- Memoria disponible mínima inferior a 4,75 GiB, agotamiento de memoria durante la muestra, CPU media elevada o almacenamiento sin el margen propuesto.
- Falta de terminal interactiva o cancelación de la revisión del plan.

El diagnóstico se repite antes de aplicar cambios y se comprueba el enlace del puerto. Esto reduce carreras, pero un servicio externo todavía puede ocuparlo después: el inicio fallará y se intentará retirar la publicación del colegio. No se detienen servicios ajenos para liberar puertos.

## Cambios previstos

- Usuario `colegio-nm`, servicio `colegio-nuevo-mundo.service`, código/runtime en `/opt/colegio-nuevo-mundo`, datos en `/var/lib/colegio-nuevo-mundo` y configuración privada en `/etc/colegio-nuevo-mundo`.
- Node privado **v24.24.0**, con comprobantes x64/arm64 fijados en `runtime.json`; no sustituye el Node del sistema.
- Sitio Nginx propio, backend en loopback, autenticación y certificado propio con Certbot webroot. Antes de recargar se valida la configuración efectiva y el orden de los sitios. Se compara la respuesta local HTTP y HTTPS de `panel.minespazio.net` y se prueba el archivo de validación del colegio antes de solicitar el certificado. La renovación del certificado del colegio tiene una recarga limitada a ese certificado.
- Límites de la web: 512 MiB, cuota equivalente a medio núcleo, 64 tareas y prioridad reducida.
- Copia inicial y tarea diaria con CPU al 25% de un núcleo, memoria máxima de 256 MiB y prioridad de I/O reducida. Cada respaldo comprueba el margen de disco y publica el archivo terminado junto con su comprobante. Incluye la carpeta `/var/backups/colegio-nuevo-mundo` en tu copia externa.

No modifica MariaDB, Redis, PHP, Wings, Docker, las reglas UFW ni los datos de juegos. El contenido del editor sigue usando archivos. Compartir CPU, disco, red y Nginx mantiene riesgos comunes; una recarga o tarea del host no puede prometer impacto nulo. Se deben comparar las métricas de Minecraft antes y después.

## Si algo falla

El programa registra un estado privado en `/var/tmp/cnm-operacion-*/estado.json`. Ante errores o señales normales de interrupción intenta desactivar el servicio nuevo, retirar exclusivamente sus archivos publicados y validar/recargar Nginx. No restaura todo el dedicado.

Conserva código, configuración, cuenta y datos del colegio para revisión; no los borra para forzar otro intento. Si falla la recuperación lo comunica y registra las acciones pendientes. Una ejecución posterior se detiene si encuentra esos recursos: se requiere revisar el estado, sin usar `--force` ni borrar carpetas a ciegas. No hay reanudación automática tras SIGKILL, pérdida eléctrica o caída completa del host en esta primera entrega.

No se garantiza revertir certificados parciales o cambios concurrentes hechos por otros administradores. Se registran y comparan huellas de los sitios Nginx existentes; un cambio ajeno durante la ejecución detiene el cierre de la instalación y requiere revisión.

## Pruebas y límites de lo demostrado

El workflow `installer-release.yml` prueba el plan, el proyecto y una instalación en VM desechable Ubuntu 22.04 con systemd, Nginx y Node reales. Utiliza un certificado ficticio para probar HTTPS local; no acredita la emisión real de Let's Encrypt ni la llegada externa a tu dominio. Prueba 401 sin contraseña, acceso correcto, respaldo y recuperación sin retirar los sitios ajenos.

Estas pruebas no se ejecutan en el dedicado del propietario. Antes de producción quedan DNS real, UFW, copias externas restaurables y comportamiento en hora pico. El instalador no interpreta la confirmación del usuario como una comprobación automática de sus respaldos.
