// Ruta real, sin datos remotos. Requiere Playwright instalado en un temporal existente.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import XLSX from 'xlsx'
import { PDFDocument } from 'pdf-lib'
import { importClassExcel } from '../src/tools/general/informe-clases/lib/excel.js'
import { createClassReportPayload } from '../src/tools/general/informe-clases/lib/storageModel.js'

const temp = process.argv[2]
if (!temp) throw new Error('Indica un directorio temporal existente con Playwright.')
const { chromium } = await import(pathToFileURL(join(temp, 'node_modules/playwright/index.mjs')))
const initial = []
for (const [month, title] of [['agosto', 'Agosto 2026 · Yesenia Ortega'], ['septiembre', 'Septiembre 2026 · Yesenia Ortega'], ['noviembre', 'Noviembre 2026 · Yesenia Ortega']]) {
  const { report } = await importClassExcel(await readFile(`borrar despusito/hoja_${month}.xlsx`))
  initial.push({ id: `revisado-2026-${month}`, ...createClassReportPayload(title, report), reviewed: true })
}
const virtual = '\0virtual:class-report-smoke.jsx', storage = '\0virtual:class-report-storage.js'
const server = await createServer({ server: { host: '127.0.0.1', port: 5191, strictPort: true, open: false }, plugins: [{
  name: 'class-report-smoke', enforce: 'pre',
  resolveId(id, importer) {
    if (id === 'virtual:class-report-smoke' || id === virtual) return virtual
    if (id === './lib/firestore.js' && importer?.replaceAll('\\', '/').endsWith('/informe-clases/InformeClases.jsx')) return storage
  },
  load(id) {
    if (id === virtual) return `import React from 'react';import{createRoot}from'react-dom/client';import{ClassReportWorkspace}from'/src/tools/general/informe-clases/InformeClases.jsx';import'/src/styles.css';createRoot(document.getElementById('root')).render(React.createElement(ClassReportWorkspace,{user:{uid:'local-class-test'}}));`
    if (id === storage) return `import{createClassReportPayload}from'/src/tools/general/informe-clases/lib/storageModel.js';
      const read=()=>JSON.parse(localStorage.getItem('class-report-smoke')||'null')||${JSON.stringify(initial)};
      export async function listClassReports(){if(window.denyList)throw Object.assign(Error('Permiso rechazado'),{code:'permission-denied'});return read()}
      export async function saveClassReport(uid,id,title,report){if(window.denySave)throw Object.assign(Error('Permiso rechazado'),{code:'permission-denied'});const saved={id,...createClassReportPayload(title,report)};localStorage.setItem('class-report-smoke',JSON.stringify([saved,...read().filter(x=>x.id!==id)]));return saved}
      export async function deleteClassReport(uid,id){if(window.denyDelete)throw Object.assign(Error('Permiso rechazado'),{code:'permission-denied'});localStorage.setItem('class-report-smoke',JSON.stringify(read().filter(x=>x.id!==id)))}`
  },
  configureServer(vite) {
    vite.middlewares.use('/__class_report_smoke', async (req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(await vite.transformIndexHtml('/__class_report_smoke', '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@id/__x00__virtual:class-report-smoke.jsx"></script></body></html>'))
    })
  },
}] })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  page.setDefaultTimeout(20000)
  page.on('dialog', (dialog) => dialog.accept())
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('http://127.0.0.1:5191/general/informe-clases')
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor()
  assert.equal(await page.locator('.class-saved-item').count(), 0)
  await page.goto('http://127.0.0.1:5191/__class_report_smoke')
  await page.getByRole('heading', { name: 'Informe de clases y hoja financiera', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Mis informes (3)', exact: true }).waitFor()
  const savedNovember = page.locator('.class-saved-item').filter({ hasText: 'Noviembre 2026' })
  await savedNovember.getByRole('button', { name: 'Abrir y preparar PDF', exact: true }).click()
  await page.getByTitle('Vista previa del informe de clases en PDF').waitFor()
  assert.equal(await page.getByLabel('Nombre del informe guardado').inputValue(), 'Noviembre 2026 · Yesenia Ortega')
  await page.getByRole('button', { name: 'Nuevo informe', exact: true }).click()
  await page.getByRole('button', { name: 'Descargar Excel', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Completa período' }).waitFor()
  await page.locator('input[type=file]').setInputFiles('borrar despusito/hoja_noviembre.xlsx')
  await page.getByRole('status').filter({ hasText: 'Se cargó hoja_noviembre.xlsx' }).waitFor()
  assert.match(await page.getByText('3 clases · Total:', { exact: false }).innerText(), /5 h 14 min/)
  assert.equal(await page.locator('.class-card').count(), 3)
  await page.getByLabel('Observaciones (opcional)', { exact: true }).first().fill('Revisión & corrección final')
  await page.getByLabel('Minutos', { exact: true }).first().fill('10')
  assert.match(await page.getByText('3 clases · Total:', { exact: false }).innerText(), /5 h 24 min/)
  const excelDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar Excel', exact: true }).click()
  const excel = await excelDownload, excelPath = join(temp, 'clases-ui.xlsx')
  await excel.saveAs(excelPath)
  const book = XLSX.read(await readFile(excelPath), { cellNF: true })
  assert.equal(Math.round(book.Sheets['HOJA FINANCIERA'].F37.v * 1440), 324)
  assert.equal(book.Sheets['HOJA FINANCIERA'].G21.v, 'Revisión & corrección final')
  await page.getByRole('button', { name: 'Preparar PDF / Vista previa', exact: true }).click()
  await page.getByTitle('Vista previa del informe de clases en PDF').waitFor()
  const previewBytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector('.class-pdf').src)).arrayBuffer())))
  const pdfDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar PDF', exact: true }).click()
  const pdf = await pdfDownload, pdfPath = join(temp, 'clases-ui.pdf')
  await pdf.saveAs(pdfPath)
  assert.deepEqual([...await readFile(pdfPath)], previewBytes)
  assert.equal((await PDFDocument.load(await readFile(pdfPath))).getPageCount(), 2)
  await page.screenshot({ path: join(temp, 'clases-escritorio.png'), fullPage: true })
  // Una edición invalida la vista para no descargar datos anteriores.
  await page.getByLabel('Carrera', { exact: true }).first().fill('Ventas corregida')
  assert.equal(await page.locator('.class-pdf').count(), 0)
  // Carga del Excel generado y conservación del formulario ante un archivo inválido.
  await page.locator('input[type=file]').setInputFiles(excelPath)
  await page.getByRole('status').filter({ hasText: 'Se cargó clases-ui.xlsx' }).waitFor()
  assert.match(await page.getByText('3 clases · Total:', { exact: false }).innerText(), /5 h 24 min/)
  assert.equal(await page.getByLabel('Observaciones (opcional)', { exact: true }).first().inputValue(), 'Revisión & corrección final', 'Observaciones al reimportar')
  await page.locator('input[type=file]').setInputFiles({ name: 'invalido.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('No es un Excel') })
  await page.getByRole('alert').waitFor()
  assert.equal(await page.locator('.class-card').count(), 3)
  await page.getByRole('button', { name: 'Agregar clase', exact: true }).click()
  assert.equal(await page.locator('.class-card').count(), 4)
  await page.getByRole('button', { name: 'Eliminar clase 4', exact: true }).click()
  assert.equal(await page.locator('.class-card').count(), 3)
  // Guardado/reapertura/actualización y errores sin pérdida, con adaptador simulado.
  await page.getByLabel('Nombre del informe guardado').fill('Informe de prueba guardado')
  await page.evaluate(() => { window.denySave = true })
  await page.getByRole('button', { name: 'Guardar en Firebase', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Firebase no permite' }).waitFor()
  assert.equal(await page.getByLabel('Observaciones (opcional)', { exact: true }).first().inputValue(), 'Revisión & corrección final')
  assert.equal(await page.locator('.class-saved-item').count(), 3)
  await page.evaluate(() => { window.denySave = false })
  await page.getByRole('button', { name: 'Actualizar en Firebase', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Informe guardado en Firebase' }).waitFor()
  assert.equal(await page.locator('.class-saved-item').count(), 4)
  const persistedId = await page.evaluate(() => JSON.parse(localStorage.getItem('class-report-smoke')).find(x => x.title === 'Informe de prueba guardado').id)
  await page.getByLabel('Observaciones (opcional)', { exact: true }).first().fill('Actualizado sin duplicados')
  await page.getByRole('button', { name: 'Actualizar en Firebase', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Informe guardado en Firebase' }).waitFor()
  assert.equal(await page.locator('.class-saved-item').count(), 4)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('class-report-smoke')).find(x => x.title === 'Informe de prueba guardado').id), persistedId)
  await page.reload()
  await page.getByRole('heading', { name: 'Mis informes (4)', exact: true }).waitFor()
  const savedTest = page.locator('.class-saved-item').filter({ hasText: 'Informe de prueba guardado' })
  await savedTest.getByRole('button', { name: 'Abrir', exact: true }).click()
  assert.equal(await page.getByLabel('Observaciones (opcional)', { exact: true }).first().inputValue(), 'Actualizado sin duplicados')
  await page.evaluate(() => { window.denyDelete = true })
  await savedTest.getByRole('button', { name: 'Eliminar informe Informe de prueba guardado', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Firebase no permite' }).waitFor()
  assert.equal(await page.locator('.class-saved-item').count(), 4)
  await page.evaluate(() => { window.denyDelete = false })
  await savedTest.getByRole('button', { name: 'Eliminar informe Informe de prueba guardado', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Informe eliminado de Firebase' }).waitFor()
  assert.equal(await page.locator('.class-saved-item').count(), 3)
  assert.equal(await page.getByLabel('Observaciones (opcional)', { exact: true }).first().inputValue(), 'Actualizado sin duplicados')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({ path: join(temp, 'clases-movil.png'), fullPage: true })
  await page.getByRole('button', { name: 'Nuevo informe', exact: true }).click()
  assert.equal(await page.getByLabel('Período lectivo', { exact: true }).inputValue(), '')
  assert.equal(await page.locator('.class-card').count(), 1)
  assert.deepEqual(errors, [])
  console.log('OK: login en ruta real, tres revisados, PDF directo, Excel/PDF, persistencia simulada guardar/reabrir/actualizar/eliminar sin duplicados, errores sin pérdida y móvil.')
} finally {
  await browser?.close()
  await server.close()
}
