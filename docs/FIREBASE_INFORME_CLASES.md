# Informes de clases: guardado en Firebase

Ruta `/general/informe-clases`. Se utiliza la misma instancia Firebase, sesión persistente y UID autorizado de la bitácora y certificados. Una cuenta no autorizada no abre el espacio de trabajo.

## Uso

- **Mis informes → Abrir y preparar PDF** recupera un informe y genera su vista PDF directamente. Descargar desde esa vista.
- **Guardar en Firebase** crea un documento. El ID se reserva antes de enviar la escritura y se conserva ante errores para que un reintento no genere otra copia.
- **Actualizar en Firebase** reemplaza los campos del informe con el mismo ID. No guarda automáticamente cada pulsación.
- **Abrir** reemplaza el formulario tras confirmar si había cambios sin guardar. No se escriben datos por abrir o generar PDF.
- **Eliminar** pide confirmación, espera a que termine la eliminación remota y conserva el formulario abierto; si era el eliminado, el próximo guardado creará otro documento.
- **Cargar Excel corregido** inicia un nuevo informe (nuevo ID), manteniendo los informes anteriores. Un error de lectura o guardado conserva el trabajo.
- La lista se carga al entrar y se puede actualizar. El formulario indica cambios pendientes y avisa antes de abandonar con cambios sin guardar.

## Modelo

`users/{uid}/classReports/{reportId}`:

- `schemaVersion: 1`, `kind: class-report`, `title`.
- `report`: período, docente/nombre corto, cédula, título, materias y todas las clases (ID, fecha, concepto, carrera, horas, minutos, valor por hora, observaciones y URL exacta).
- `totalMinutes`: calculado desde las clases al guardar; al reabrir se vuelve a calcular para exportar.
- `updatedAt`: fecha del servidor. Los tres documentos iniciales también tienen `createdAt`, `reviewed: true` y metadatos del archivo de origen.
- No guarda PDF, Excel, bytes originales ni credenciales. Solo se guardan informes con los datos y duraciones válidos. Tamaño preventivo de 850 000 bytes.

## Permisos

El 2026-12-02 se consultaron las reglas desplegadas del proyecto indicado por `VITE_FIREBASE_PROJECT_ID` en `.env`: ya incluyen un `match /users/{uid}` con `match /{document=**}` que permite lectura/escritura exclusivamente al UID autorizado y dueño de la ruta. Esa regla recursiva ya cubre `classReports`; **no fue necesario cambiar ni desplegar reglas**.

Si se utiliza otra configuración que no cubre esta subcolección, la regla equivalente es, dentro de `match /databases/{database}/documents` y conservando las demás reglas:

```firestore-rules
match /users/{uid}/classReports/{reportId} {
  allow read, write: if request.auth != null
    && request.auth.uid == uid
    && request.auth.uid == 'UID_DE_LA_CUENTA_AUTORIZADA';
}
```

## Tres informes revisados

Se crearon y leyeron realmente en Firestore el 2026-12-02, usando la sesión administrativa existente de Firebase CLI renovada por el usuario:

| ID | Título | Total |
| --- | --- | --- |
| `revisado-2026-agosto` | Agosto 2026 · Yesenia Ortega | 4 h 24 min |
| `revisado-2026-septiembre` | Septiembre 2026 · Yesenia Ortega | 5 h 57 min |
| `revisado-2026-noviembre` | Noviembre 2026 · Yesenia Ortega | 5 h 14 min |

Se conservaron los datos de cada original, incluidos períodos tal como estaban escritos y destinos exactos de los hipervínculos. Las duraciones antiguas se convirtieron a horas/minutos reales y se recalculó el total. Los originales no se modificaron. Los datos se cargaron directamente a la colección privada, sin convertirlos en módulos JavaScript, JSON públicos ni plantillas con datos.

El script `scripts/firebase-class-reports.mjs` utiliza el proyecto/UID de `.env` y la sesión autenticada de Firebase CLI (sin imprimir tokens). La integración con esa CLI utiliza sus módulos internos ya instalados; `FIREBASE_TOOLS_PATH` permite indicar su `package.json` si está en otra ubicación. No es una dependencia de la aplicación.

```powershell
# Solo inspeccionar reglas y existencia de los tres documentos:
node scripts/firebase-class-reports.mjs

# Crear solo los que falten, con precondición exists:false y escritura atómica:
node scripts/firebase-class-reports.mjs --apply "--backup=C:\directorio-existente"

# Leer los tres informes reales, contrastar todos sus datos con los originales
# y generar PDF/Excel de comprobación en un directorio existente:
node scripts/firebase-class-reports.mjs "--output=C:\directorio-existente"
```

Repetir la carga no duplica ni sobrescribe informes ya existentes. La comprobación con `--output` se detiene si un documento fue modificado respecto del original revisado: no lo sustituye. El script no modifica reglas ni otros expedientes.

## Verificación

- `npm run test:clases`: cálculo, archivos reales, URL, PDF/Excel y snapshot JSON de Firebase.
- `scripts/verify-class-report-ui.mjs`: login real sin sesión y espacio de trabajo con adaptador de persistencia simulado; tres revisados, PDF directo, guardar/reabrir tras recarga/actualizar sin duplicados/eliminar y fallos sin pérdida.
- Carga administrativa y lectura de los tres documentos: operaciones reales contra Firestore. El inicio de sesión y CRUD del navegador con la cuenta autorizada no se sustituyen por la prueba simulada; quedan para comprobación interactiva con esa sesión.
