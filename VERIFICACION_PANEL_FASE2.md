# Verificación del panel: campos, roles y pantallas

Fecha: 29 de noviembre de 2026. Rama: `codex/admin-permisos-contenido`.

## Alcance

Se abrió el panel privado en Edge con respuestas locales simuladas para los roles Admin y Moderador. El contenido usado fue `contenido/colegio.json`; no se conectó MariaDB ni se guardaron cambios. Se probaron anchos de 390 y 1440 píxeles y las diez categorías del editor. Las pruebas automatizadas del catálogo comparan todos los campos editables con la política del servidor para cada rol.

| Categoría | Campos Admin | Campos Moderador | Medios de Admin |
| --- | ---: | ---: | ---: |
| Inicio | 44 | 34 | 8 |
| Menú y encabezado | 34 | 33 | 1 |
| Conócenos | 42 | 41 | 0 |
| Oferta educativa | 38 | 38 | 0 |
| Vida en el colegio | 57 | 50 | 6 |
| Admisiones | 105 | 95 | 0 |
| Contacto | 44 | 37 | 0 |
| Opiniones | 49 | 37 | 0 |
| Noticias | 7 | 7 | 0 |
| Lumi | 65 | 64 | 1 |

En ambos anchos, las diez categorías cargaron sin desbordamiento horizontal ni controles de formulario recortados. Al elegir una categoría, el foco pasó a su título y este quedó visible en la pantalla. Admin recibió selector y carga de archivo para cada uno de sus 16 campos visuales; Moderador no recibió selectores ni cargas de medios. Una edición textual en Inicio mostró un cambio sin guardar y habilitó **Revisar borrador** y **Guardar borrador** para ambos roles, sin errores de validación.

Esta verificación cubre el funcionamiento del formulario con respuestas simuladas y el contenido actual. La prueba con cuentas reales, guardado persistente, MariaDB, publicación y aceptación por responsables del colegio corresponde a la fase final.
