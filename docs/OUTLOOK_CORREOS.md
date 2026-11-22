# Preparador de correos con adjuntos — Outlook Microsoft 365

Ruta: `/general/preparador-correos` (sección **General**).

## Uso

1. Conectar la cuenta institucional de Outlook. Verificar el nombre y correo mostrados.
2. Subir un Excel `.xlsx` o `.xls` (hasta 10 MB). Escoger hoja y columna de correos e indicar si hay encabezado. Revisar válidos, repetidos y valores omitidos antes de importar. Máximo 500 destinatarios y 5 000 filas por hoja; dividir archivos mayores.
3. Subir todos los PDF. Esta versión admite hasta 2 900 000 bytes por archivo (2,9 MB), 500 archivos y 150 MB en total. Se comprueba extensión y cabecera PDF. No se descomprimen ZIP ni se usan sesiones de carga de adjuntos grandes.
4. Escribir el asunto y mensaje común; cada destinatario admite personalización individual. Los mensajes son texto plano con saltos de línea.
5. Asignar manualmente un PDF a cada correo, revisar su vista previa y comprobar la asociación. No se asignan por orden. Un mismo PDF no puede asignarse a dos destinatarios dentro del lote.
6. Pulsar **Crear borradores en Outlook** y confirmar la cuenta. Solo se procesan filas listas; el buscador no limita el lote. Se pueden crear primero algunas filas y continuar con otras.
7. Abrir los borradores en Outlook, revisar y seleccionar **Firma → YESENIA ORTEGA**, como en `evidencia_firma.jpg`. La firma guardada en Outlook no se recupera ni se añade automáticamente mediante Graph. Enviar desde Outlook después de revisar destinatario, archivo y firma.

La herramienta solo crea borradores: no llama a `sendMail` ni a operaciones de envío. Los correos y adjuntos se envían directamente del navegador a Microsoft Graph; no se guardan en Firebase.

## Configuración inicial de Microsoft Entra

Se necesita acceso al directorio institucional para registrar la aplicación o la ayuda de Sistemas. La política institucional determina si el usuario puede registrar aplicaciones y consentir los permisos.

1. Abrir [Microsoft Entra](https://entra.microsoft.com/) → **Identidad → Aplicaciones → Registros de aplicaciones → Nuevo registro**.
2. Dar un nombre, por ejemplo **ITSQMET — Preparador de borradores**. Elegir **Solo las cuentas de este directorio organizativo**.
3. En **Autenticación → Agregar una plataforma → Aplicación de página única (SPA)** registrar las direcciones exactas:
   - Desarrollo: `http://localhost:5173/outlook-auth.html` si Vite usa el puerto 5173.
   - Producción: `https://TU-DOMINIO/outlook-auth.html`.
   - Si se usa otro puerto/dominio, registrar también su URL exacta. `localhost` y `127.0.0.1` son orígenes distintos.
4. En **Permisos de API → Microsoft Graph → Permisos delegados**, agregar **`Mail.ReadWrite`**. Esta autorización permite crear los borradores y sus adjuntos en el buzón del usuario conectado. Aunque la herramienta no lee la lista de correos ni elimina mensajes, el alcance de Microsoft incluye lectura y escritura; Graph no tiene un permiso exclusivo para crear borradores. No usar permisos de aplicación ni agregar `Mail.Send` para esta versión. Si Sistemas lo requiere, conceder consentimiento administrativo.
5. Copiar **Id. de aplicación (cliente)** e **Id. de directorio (inquilino)** desde Información general a `.env`:

   ```dotenv
   VITE_OUTLOOK_CLIENT_ID=ID-DE-APLICACION
   VITE_OUTLOOK_TENANT_ID=ID-DE-DIRECTORIO
   ```

6. Reiniciar `npm run dev`. Para Netlify, añadir las dos variables en la configuración de entorno y ejecutar un nuevo despliegue. Vite incorpora sus valores durante la compilación.

Estos dos identificadores son configuración pública, no contraseñas. **No crear ni introducir un secreto de cliente** en la aplicación del navegador. Microsoft gestiona el inicio de sesión, MFA y consentimiento.

La página independiente `outlook-auth.html` implementa el puente de autenticación de MSAL Browser 5 para los flujos popup/silencioso. Vite la incluye como segunda entrada del build. Debe servirse como archivo real sin reemplazarla por el router de React. La regla SPA actual de Netlify respeta archivos existentes. No añadir un redirect forzado que sustituya ese archivo. Las ventanas emergentes deben estar permitidas para este sitio.

## Sesión y recuperación

- Autenticación con `@azure/msal-browser`, permisos delegados y caché `localStorage`. Se recupera la cuenta al abrir la herramienta y se solicita un token silenciosamente antes de cada operación. MSAL gestiona la renovación.
- La persistencia entre sesiones del navegador depende también de **Mantener la sesión iniciada**, las cookies y las políticas de Microsoft/ITSQMET. La aplicación no evita ni desactiva el Autenticador y no garantiza una duración fija de sesión.
- Si el acceso silencioso falla, el lote se detiene. **Renovar acceso** abre Microsoft cuando sea necesario; después se continúa con los pendientes. Un fallo de autorización nunca se trata como un borrador creado.
- **Desconectar** limpia la caché local de esta app para la cuenta. No cierra las sesiones de Outlook ni de otras aplicaciones Microsoft.
- El asunto, mensaje, correos, asignaciones y estados del lote se guardan en `sessionStorage` de esta pestaña. Se conservan al recargar, pero no constituyen un historial entre equipos ni garantizan recuperación al cerrar la pestaña. **Nuevo lote** descarta ese control local; no borra nada en Outlook.
- Los PDF solo están en memoria; tras recargar hay que seleccionarlos de nuevo. Se reconocen por nombre, tamaño y fecha de modificación para recuperar las asignaciones del mismo archivo.
- Los estados confirmados conservan el ID/enlace remoto y el asunto/mensaje usados. Editar el mensaje común no modifica los borradores existentes. No se procesan de nuevo las filas creadas.
- Antes de hacer el POST se guarda un estado «creando». Tras una recarga se convierte en «comprobar en Outlook». Errores de red, timeout, respuestas 5xx/408 o éxito sin identificador también quedan en comprobación y detienen el lote. No se reintentan automáticamente: buscar en Borradores y Enviados antes de habilitar un nuevo intento.
- Un error 429 detiene el lote e informa el `Retry-After`; esperar y volver a continuar. No hay reintentos automáticos de POST. Los errores definitivos pueden corregirse y reintentarse.
- La prevención de duplicados se limita al lote de esta pestaña. No busca duplicados entre lotes, pestañas o buzones. No abrir el mismo lote simultáneamente en varias pestañas.
- Si el almacenamiento local falla, se bloquea la creación o se detiene el proceso para no perder el control de las operaciones remotas.

## Comprobaciones

```bash
node --test src/tools/general/preparador-correos/lib/correos.test.js
npm run build
```

Prueba opcional de navegador con cuenta y Graph **simulados**, usando Playwright instalado fuera del proyecto:

```bash
node scripts/verify-outlook-ui.mjs <directorio-temporal-con-node_modules/playwright>
```

La prueba simulada no verifica inicio de sesión real, consentimiento, Autenticador, acceso al buzón, inserción manual de la firma ni entrega. Después de configurar Entra, comprobar con un destinatario de prueba: crear un borrador, abrirlo desde Outlook y verificar correo, asunto, texto y PDF antes de ampliar el lote.

Referencias oficiales: [crear mensajes](https://learn.microsoft.com/en-us/graph/api/user-post-messages), [adjuntos](https://learn.microsoft.com/en-us/graph/outlook-large-attachments), [MSAL Browser](https://github.com/AzureAD/microsoft-authentication-library-for-js/tree/dev/lib/msal-browser).
