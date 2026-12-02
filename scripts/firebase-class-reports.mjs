// Administración puntual mediante la sesión ya autorizada de Firebase CLI.
// Sin argumentos inspecciona; --apply crea solo los tres documentos ausentes.
// Las reglas existentes del proyecto ya cubren subcolecciones del propietario.
// Nunca imprime tokens ni publica datos personales como recursos de la aplicación.
import { createRequire } from 'node:module'
import { readFile, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { loadEnv } from 'vite'
import { importClassExcel } from '../src/tools/general/informe-clases/lib/excel.js'
import { createClassReportPayload, restoreClassReport } from '../src/tools/general/informe-clases/lib/storageModel.js'
import { durationText, totalMinutes } from '../src/tools/general/informe-clases/lib/model.js'
import { generateClassPdf } from '../src/tools/general/informe-clases/lib/pdf.js'
import { generateClassExcel } from '../src/tools/general/informe-clases/lib/excel.js'

const apply = process.argv.includes('--apply')
const backupArg = process.argv.find((arg) => arg.startsWith('--backup='))?.slice(9)
const outputArg = process.argv.find((arg) => arg.startsWith('--output='))?.slice(9)
const env = loadEnv('development', process.cwd(), 'VITE_')
const project = env.VITE_FIREBASE_PROJECT_ID, uid = env.VITE_FIREBASE_ALLOWED_UID
if (!project || !uid || !/^[\w-]+$/.test(project) || !/^[\w-]+$/.test(uid)) throw new Error('Falta la configuración válida de proyecto/cuenta autorizada en .env.')
const cliPath = process.env.FIREBASE_TOOLS_PATH || join(process.env.APPDATA || '', 'npm/node_modules/firebase-tools/package.json')
const require = createRequire(cliPath)
const { getProjectDefaultAccount } = require('./lib/auth.js')
const { requireAuth } = require('./lib/requireAuth.js')
const { Client } = require('./lib/apiv2.js')
await requireAuth({ project, projectRoot: process.cwd(), ...getProjectDefaultAccount(process.cwd()), nonInteractive: true })
const firestore = new Client({ urlPrefix: 'https://firestore.googleapis.com', apiVersion: 'v1' })
const rulesApi = new Client({ urlPrefix: 'https://firebaserules.googleapis.com', apiVersion: 'v1' })
const base = `/projects/${project}/databases/(default)/documents`
const releasePath = `/projects/${project}/releases/cloud.firestore`
const release = (await rulesApi.get(releasePath)).body
const ruleset = (await rulesApi.get(`/${release.rulesetName}`)).body
const files = ruleset.source.files
console.log(`Proyecto confirmado: ${project}. Cuenta de aplicación tomada de VITE_FIREBASE_ALLOWED_UID.`)
console.log('Reglas actuales:', files.map((file) => ({ name: file.name, content: file.content.replaceAll(uid, 'UID_AUTORIZADO') })))

function encode(value) {
  if (value === null) return { nullValue: null }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)])) } }
}
function decode(value) {
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return value.doubleValue
  if ('booleanValue' in value) return value.booleanValue
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode)
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decode(item)]))
  return null
}
async function readDocument(id) {
  const result = await firestore.get(`${base}/users/${uid}/classReports/${id}`, { resolveOnHTTPError: true })
  if (result.status === 404) return null
  if (result.status !== 200) throw new Error(`No se pudo leer classReports (${result.status}).`)
  return result.body
}

const initial = []
for (const [month, title, minutes] of [['agosto', 'Agosto 2026 · Yesenia Ortega', 264], ['septiembre', 'Septiembre 2026 · Yesenia Ortega', 357], ['noviembre', 'Noviembre 2026 · Yesenia Ortega', 314]]) {
  const { report } = await importClassExcel(await readFile(`borrar despusito/hoja_${month}.xlsx`))
  if (totalMinutes(report) !== minutes) throw new Error(`Total inesperado en ${month}.`)
  // Identidades estables: repetir el comando no crea copias ni sustituye revisiones.
  report.classes.forEach((item, index) => { item.id = `${month}-2026-clase-${index + 1}` })
  const id = `revisado-2026-${month}`
  initial.push({ id, payload: { ...createClassReportPayload(title, report), reviewed: true, source: { filename: `hoja_${month}.xlsx`, totalCorrected: true } }, exists: Boolean(await readDocument(id)) })
}
console.log('Informes:', initial.map((entry) => ({ id: entry.id, existente: entry.exists, clases: entry.payload.report.classes.length, total: durationText(entry.payload.totalMinutes) })))
if (apply) {
  if (!backupArg || !(await stat(backupArg)).isDirectory()) throw new Error('Para aplicar, indica --backup=<directorio-existente> para respaldar las reglas anteriores.')
  await writeFile(join(backupArg, 'class-reports-rules-before.json'), JSON.stringify({ project, release, source: ruleset.source }, null, 2))
  console.log('Se conservan las reglas desplegadas: el proyecto ya tiene acceso recursivo limitado al propietario autorizado.')
  const writes = initial.filter((entry) => !entry.exists).map(({ id, payload }) => ({ update: { name: `projects/${project}/databases/(default)/documents/users/${uid}/classReports/${id}`, fields: encode(payload).mapValue.fields }, currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] }))
  if (writes.length) await firestore.post(`${base}:commit`, { writes })
  console.log(`Creados ${writes.length} informes. Los documentos existentes se conservaron.`)
  for (const { id, payload } of initial) {
    const saved = await readDocument(id)
    if (!saved) throw new Error(`No se confirmó el guardado de ${id}.`)
    const data = Object.fromEntries(Object.entries(saved.fields).map(([key, value]) => [key, decode(value)]))
    const restored = restoreClassReport(data)
    if (totalMinutes(restored.report) !== data.totalMinutes) throw new Error(`Total inconsistente en ${id}.`)
    if (data.totalMinutes !== payload.totalMinutes) console.log(`${id}: conserva una revisión existente con total distinto al original.`)
    console.log(`Confirmado en Firebase: ${restored.title}, ${durationText(totalMinutes(restored.report))}.`)
  }
}
if (outputArg) {
  if (!(await stat(outputArg)).isDirectory()) throw new Error('El directorio de salida debe existir.')
  const template = await readFile('public/informe-clases/plantilla.xlsx'), logo = await readFile('public/informe-clases/logo.jpeg')
  for (const entry of initial) {
    const saved = await readDocument(entry.id)
    if (!saved) throw new Error(`No existe el informe remoto ${entry.id}.`)
    const data = Object.fromEntries(Object.entries(saved.fields).map(([key, value]) => [key, decode(value)]))
    const { report } = restoreClassReport(data)
    if (totalMinutes(report) !== data.totalMinutes) throw new Error('El total remoto no coincide con sus clases.')
    if (JSON.stringify(report) !== JSON.stringify(entry.payload.report)) throw new Error(`${entry.id} tiene cambios respecto al original revisado; no se sustituirán.`)
    await writeFile(join(outputArg, `${entry.id}-firebase.pdf`), generateClassPdf(report, logo))
    await writeFile(join(outputArg, `${entry.id}-firebase.xlsx`), await generateClassExcel(template, report))
    console.log(`Regenerados PDF/Excel desde Firebase: ${data.title}, datos y enlaces exactos al original revisado.`)
  }
}
