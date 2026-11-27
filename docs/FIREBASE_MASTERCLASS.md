# Masterclass: Excel y respaldo manual

Herramienta: `/usegbe/masterclass`, en USEGBE → **Masterclass · Excel para certificados**. Comparte el acceso autorizado de informes y certificados.

## Uso

1. Completar insignia, tema (Codigo Documento 1), fecha (Link Documento 1), carrera/área (Titulo Documento 3), período y horas. Yesenia siempre tiene nombre/correo fijos y 40 horas. Ponentes: 40; participantes: 3 por defecto, editables por rol o persona.
2. Cargar Forms y Teams; revisar columnas, fechas, tramo efectivo y tolerancia. La pregunta variable de conocimientos del Forms no interviene en el cruce. Cuando hay dos columnas «Correo electrónico», se prioriza la pregunta con direcciones válidas sobre la columna de sistema `anonymous`.
3. Revisar nombres, roles, correos de Forms, coincidencias y conexiones. Masterclass cruza primero correos exactos y después nombres completos únicos en ambos archivos (mínimo tres palabras, sin depender de orden/tildes/mayúsculas), sin desplazar inscripciones que corresponden a otra asistencia por correo. Nombres abreviados o ambiguos se muestran como **Posible Forms encontrado · confirmar vínculo** en la tabla; usar **Vincular Forms de…** y confirmar ambos nombres. Por ejemplo, «Jose Pruna» requiere confirmar su vínculo con «Álvarez Pruna Juan José». Se conserva su asistencia, se toma el correo de Forms y se retira la fila de solo inscripción. Seleccionar o vincular no sustituye revisar nombre ni confirmar tramo. Correos/nombres finales se colocan en Link Documento 2 / Link Documento 3.
4. Descargar **Datos_vehiculo.xlsx**. No requiere guardar en Firebase. Solo incluye acreedores listos y requiere sus correos completos. Vista previa con las 13 columnas, sin hojas adicionales.
5. **Guardar respaldo** es manual y opcional. Guardar de nuevo actualiza el mismo expediente; abrir y eliminar disponibles en Mis eventos.

## Formato Excel

`public/masterclass/datos-template.xlsx` se deriva del original de la raíz con `python scripts/prepare-masterclass-template.py`. Conserva encabezados, estilos, anchos, formato de fecha, tema y configuración de impresión. Se retiran datos y enlaces históricos. El generador modifica las filas y los enlaces de correo dentro del XLSX mediante JSZip, preservando las demás partes del paquete. Conserva Hoja1 y sus 13 columnas exactas; A/G/H/K contienen `-`, B contiene `MASTER CLASS`. F contiene una fecha Excel numérica con el formato original. Las filas nuevas heredan los estilos de organizadora/resto, sin limitarse al número de ejemplos del original.

Los originales de la raíz no se modifican. El archivo generado conserva el formato de la plantilla; su contenido y cantidad de filas cambian con el evento.

## Datos del respaldo

Documento atómico `users/{uid}/masterclassEvents/{eventId}`: `schemaVersion`, `kind: masterclass`, `event`, `recipients`, `sourceInfo`, `updatedAt`.

- Toda la lista: aprobados, no aptos y pendientes. Nombre, correo final y originales de Forms, rol, selección, revisión del nombre, horas individuales opcionales y observaciones.
- `decision`: estado aplica/no aplica/pendiente, motivo/código, segundos dentro del tramo, total reportado, porcentaje, vínculo Forms, mínimo estricto y con tolerancia.
- `snapshot`: evaluación agregada y clave de la política de asistencia para impedir reevaluar sin evidencia original.
- Datos del evento y política: fecha, horario, confirmación, porcentaje, tolerancia, horas e información necesaria para regenerar el Excel.
- No guarda Excel generado, archivos originales, respuestas completas de Forms ni intervalos crudos de Teams.

Al abrir un respaldo se puede consultar toda la lista y corregir nombres/correos/horas/datos comunes, seleccionar o retirar personas y regenerar el Excel. Para reconstruir cruces, fusionar o cambiar la política temporal hay que recargar Forms y Teams; un tiempo agregado no permite recalcular conexiones. Se admite guardar una revisión incompleta identificada con su tema. Tamaño preventivo: 850 000 bytes; un error conserva el trabajo en pantalla.

## Reglas de Firestore

Si la configuración desplegada no cubre esta subcolección, añadir **dentro de** `match /databases/{database}/documents`, conservando las reglas existentes:

```firestore-rules
match /users/{uid}/masterclassEvents/{eventId} {
  allow read, write: if request.auth != null
    && request.auth.uid == uid
    && request.auth.uid == 'UID_DE_LA_CUENTA_AUTORIZADA';
}
```

Sustituir el UID por el configurado en `VITE_FIREBASE_ALLOWED_UID`. Las reglas del documento padre no se heredan a subcolecciones. La aplicación no despliega reglas. Un rechazo de permisos no impide trabajar ni descargar el Excel.

Comprobación real pendiente: con cuenta autorizada, guardar, abrir, corregir, actualizar y eliminar un respaldo de prueba. No confundir pruebas locales/simuladas con acceso remoto real.

Prueba de navegador con ambos archivos de la raíz: `node scripts/verify-masterclass-ui.mjs <directorio-temporal-con-playwright> --real-teams`. Comprueba cruce por nombre completo, propuesta/cancelación/confirmación de José, correo de Forms, asistencia, Excel y respaldo simulado. Sin la opción utiliza Teams sintético.
