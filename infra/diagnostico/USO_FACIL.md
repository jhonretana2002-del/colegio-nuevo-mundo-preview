# Revisar tu dedicado con un comando

Si utilizas **Termius**, sigue la [guía de Termius](USO_TERMIUS.md): utiliza la conexión y la clave SSH que ya tienes guardadas.

El asistente de esta página está pensado para Windows. No necesitas instalar programas de diagnóstico ni conocer comandos de Linux. Solo necesitas los datos con los que normalmente accedes a tu servidor.

## 1. Abre PowerShell

En Windows, busca **PowerShell** y ábrelo. No hace falta abrirlo como administrador.

Copia esta línea completa y pulsa Enter:

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/main/infra/diagnostico/iniciar.ps1')))
```

El comando descarga y ejecuta el asistente de este proyecto. Para ejecutar una versión revisada y fija, se sustituye `main` por su identificador completo y se añade `-Revision IDENTIFICADOR` al final. Las instrucciones entregadas con una versión concreta deben usar ese identificador en ambos lugares.

## 2. Responde tres datos

- **Dirección del dedicado:** la IP o el nombre que te dio el proveedor.
- **Usuario:** tu cuenta de acceso. Si es `root`, puedes pulsar Enter.
- **Puerto:** normalmente `22`. Si nunca lo cambiaste, pulsa Enter.

SSH puede pedirte comprobar la identidad del servidor y escribir tu contraseña habitual. Confirma la identidad únicamente si coincide con la de tu dedicado. Al escribir la contraseña no se muestran letras ni asteriscos: es normal. Si ya usas una clave SSH, se utiliza tu método habitual. No debes pegar contraseñas en el chat.

Si accedes con un usuario sin permisos de administración, algunas comprobaciones quedarán pendientes. El asistente no cambia permisos ni intenta conseguir privilegios automáticamente.

## 3. Espera el informe

La observación de recursos dura unos 30 segundos, además de las consultas del inventario. El navegador se abre cuando el informe está listo. Si no abre, copia el enlace que aparezca.

Verás memoria disponible, uso del procesador, observaciones y puntos por comprobar. Los detalles técnicos quedan en categorías que puedes abrir y cerrar.

**Mantén PowerShell abierto mientras lo lees.** El enlace es privado: funciona en ese ordenador durante una hora. No es una dirección pública para compartir con cualquiera. Al cerrar la conexión, puede dejar de funcionar.

## 4. Descarga el informe

Pulsa **Descargar informe JSON**. Ese archivo contiene los datos para analizar el dedicado y proponer después cómo instalar la página. También hay un resumen descargable. Comparte esos archivos únicamente por un canal privado: incluyen versiones, dominios, rutas y puertos del servidor.

No publiques el informe en GitHub ni en un enlace abierto. Un enlace de `127.0.0.1` solo se puede revisar desde el ordenador que mantiene la conexión; para continuar en otro equipo, utiliza el archivo descargado.

## Qué hará el sistema

Revisar programas, servicios, puertos, contenedores, memoria, procesador, almacenamiento y actividad de red. Observar brevemente su uso y señalar datos faltantes o incidencias. Algunas consultas generan registros normales del sistema; los informes se guardan en una carpeta temporal privada del dedicado.

## Qué no hará

Instalar la web, cambiar configuraciones activas, reiniciar servicios, actualizar paquetes, leer contraseñas, modificar Minecraft/Pterodactyl ni ejecutar pruebas de estrés. El diagnóstico también consume una pequeña cantidad de recursos mientras consulta el sistema; no es una prueba de carga.

Las asignaciones de Pterodactyl para servidores apagados, el comportamiento en hora pico y la calidad real de los respaldos se revisarán después. El informe no promete ausencia absoluta de problemas ni autoriza una instalación por sí solo.

## Si aparece un error

- **No conecta:** comprueba dirección, usuario, puerto y acceso SSH con el proveedor.
- **Falta OpenSSH, curl o Python:** el asistente lo indica y no los instala automáticamente. Se debe revisar cómo habilitarlos sin afectar al servidor.
- **El enlace no abre:** conserva PowerShell abierto y utiliza la dirección completa que apareció. Si el navegador no abre automáticamente, pégala manualmente.
- **El puerto del informe está ocupado:** no se detiene el programa que lo utiliza. El informe puede haber quedado guardado en la ruta indicada; se ajusta el diagnóstico antes de repetirlo.
- **Hay comprobaciones pendientes:** no significa necesariamente que haya una avería. Puede faltar permiso para consultar un dato.

El diagnóstico es el primer paso. Con sus resultados se prepara una propuesta concreta de instalación y recuperación antes de ejecutar cualquier cambio en la web.
