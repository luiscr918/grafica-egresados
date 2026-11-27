// Edge/Playwright smoke test with local persistence doubles; no real Firebase data.
// node scripts/verify-masterclass-ui.mjs <existing-temporary-dir-with-playwright>
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import XLSX from 'xlsx'

const temporary = process.argv[2]
const realTeams = process.argv.includes('--real-teams')
if (!temporary) throw new Error('Indica el directorio temporal existente con Playwright.')
process.env.TEMP = temporary; process.env.TMP = temporary
const { chromium } = await import(pathToFileURL(join(temporary, 'node_modules/playwright/index.mjs')))
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const virtual = '\0virtual:masterclass-smoke.jsx'
const storage = '\0virtual:masterclass-storage.js'
const server = await createServer({ root, server: { host: '127.0.0.1', port: 5188, strictPort: true, open: false }, plugins: [{
  name: 'masterclass-smoke',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id === 'virtual:masterclass-smoke' || id === virtual) return virtual
    if (id === './lib/firestore.js' && importer?.replaceAll('\\', '/').endsWith('/generador-certificados/GeneradorCertificados.jsx')) return storage
  },
  load(id) {
    if (id === virtual) return `import React from 'react'; import {createRoot} from 'react-dom/client'; import {CertificateWorkspace} from '/src/tools/uri/generador-certificados/GeneradorCertificados.jsx'; import '/src/styles.css'; createRoot(document.getElementById('root')).render(React.createElement(CertificateWorkspace,{masterclass:true,user:{uid:'masterclass-local-test',email:'local@example.org'}}));`
    if (id === storage) return `const read=()=>JSON.parse(localStorage.getItem('masterclass-smoke')||'[]');
      export async function listCertificateEvents(uid,name){if(name!=='masterclassEvents')throw Error('Colección incorrecta');return read()}
      export async function saveCertificateEvent(uid,id,payload,name){if(name!=='masterclassEvents')throw Error('Colección incorrecta');if(window.denySave){const e=new Error('Permiso rechazado');e.code='permission-denied';throw e}id=id||'local-backup';localStorage.setItem('masterclass-smoke',JSON.stringify([{id,...payload},...read().filter(x=>x.id!==id)]));return id}
      export async function deleteCertificateEvent(uid,id,name){if(name!=='masterclassEvents')throw Error('Colección incorrecta');localStorage.setItem('masterclass-smoke',JSON.stringify(read().filter(x=>x.id!==id)))}`
  },
  configureServer(vite) {
    vite.middlewares.use('/__masterclass_smoke', async (req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(await vite.transformIndexHtml('/__masterclass_smoke', '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@id/__x00__virtual:masterclass-smoke.jsx"></script></body></html>'))
    })
  },
}] })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge', headless: true, downloadsPath: temporary })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  page.setDefaultTimeout(15000)
  const errors = []; page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('http://127.0.0.1:5188/__masterclass_smoke')
  await page.getByRole('heading', { name: 'Masterclass · Excel para certificados' }).waitFor()
  await page.getByLabel('Nombre Insignia', { exact: true }).fill('Pro en redes inalámbricas')
  await page.getByLabel('Codigo Documento 1 · Tema', { exact: true }).fill('Diseño de redes modernas & conectividad')
  await page.getByLabel('Titulo Documento 3 · Carrera / área', { exact: true }).fill('REDES Y TELECOMUNICACIONES')
  await page.getByLabel('Periodo', { exact: true }).fill('OCTUBRE 2026 - MARZO 2027')
  await page.getByRole('button', { name: '2 Archivos', exact: true }).click()
  await page.locator('.cert-import-card input[type=file]').nth(0).setInputFiles(join(root, 'registro_forms.xlsx'))
  await page.getByRole('button', { name: 'Aplicar archivo y reconstruir cruces' }).nth(0).click()
  await page.locator('.cert-file-applied').first().waitFor()
  const forms = XLSX.utils.sheet_to_json(XLSX.read(await readFile(join(root, 'registro_forms.xlsx'))).Sheets.Sheet1, { header: 1 })
  const teamRows = [['Nombre', 'Hora de entrada', 'Hora de salida', 'Correo electrónico', 'Rol'], ...forms.slice(1).map((r, i) => [r[7], '11/13/2026 15:00:00', i === 0 ? '11/13/2026 16:00:00' : '11/13/2026 15:10:00', r[10], 'Asistente'])]
  const csv = '\ufeff' + teamRows.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')).join('\r\n')
  await page.locator('.cert-import-card input[type=file]').nth(1).setInputFiles(realTeams ? join(root, 'registro_teams.csv') : { name: 'teams-prueba.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: 'Aplicar archivo y reconstruir cruces' }).nth(1).click()
  await page.locator('.cert-file-applied').nth(1).waitFor()
  await page.getByRole('button', { name: '1 Evento', exact: true }).click()
  assert.equal(await page.getByLabel('Link Documento 1 · Fecha', { exact: true }).inputValue(), realTeams ? '2026-11-27' : '2026-11-13')
  await page.getByLabel('Confirmo el tramo efectivo de la masterclass.').check()
  await page.getByRole('button', { name: '3 Revisión', exact: true }).click()
  await page.getByRole('button', { name: 'Marcar nombres visibles como revisados' }).click()
  const rows = page.locator('.certificate-step:not([hidden]) .cert-roster-table tbody tr')
  assert.equal(await rows.count(), realTeams ? 15 : 11)
  assert.equal(await rows.nth(0).getByRole('checkbox').first().isDisabled(), true)
  if (realTeams) {
    const dayana = rows.filter({ hasText: 'Dayana Mishel Veintimilla' })
    assert.equal(await dayana.count(), 1)
    assert.match(await dayana.innerText(), /Forms vinculado[\s\S]*veintimilladayana19@gmail.com[\s\S]*Nombre completo único/)
    const jose = rows.filter({ hasText: 'Jose Pruna' })
    assert.match(await jose.innerText(), /Posible Forms encontrado/)
    const link = jose.getByRole('button', { name: 'Vincular Forms de Álvarez Pruna Juan José', exact: true })
    await page.screenshot({ path: join(temporary, 'masterclass-cruce-real-propuesta.png'), fullPage: true })
    await link.click()
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
    assert.equal(await rows.count(), 15)
    await link.click()
    await page.getByRole('button', { name: 'Sí, vincular', exact: true }).click()
    await page.getByLabel('Nombre revisado de Juan José Álvarez Pruna', { exact: true }).check()
    assert.equal(await rows.count(), 14)
    const confirmed = rows.filter({ hasText: 'Juan José Álvarez Pruna' })
    assert.match(await confirmed.innerText(), /Forms vinculado[\s\S]*jospruna93@gmail.com[\s\S]*0:53:16[\s\S]*Cumple asistencia/)
    await confirmed.getByRole('button', { name: /^Editar correo de/ }).click()
  } else {
    assert.match(await rows.nth(1).innerText(), /Cumple asistencia/)
    assert.match(await rows.nth(2).innerText(), /Asistencia insuficiente/)
    await rows.nth(1).getByRole('button', { name: /^Editar correo de/ }).click()
  }
  const outputEmail = realTeams ? 'jospruna93@gmail.com' : 'corregido@example.org'
  await page.getByLabel('Correo para enviar el certificado', { exact: false }).fill(outputEmail)
  await page.getByLabel('Titulo Documento 1 · Horas de esta persona', { exact: false }).fill('5')
  await page.getByRole('button', { name: 'Cerrar revisión' }).click()
  await page.getByRole('button', { name: 'Guardar respaldo', exact: true }).click()
  await page.getByText('Expediente guardado', { exact: true }).waitFor()
  const backup = await page.evaluate(() => JSON.parse(localStorage.getItem('masterclass-smoke'))[0])
  assert.equal(backup.recipients.length, realTeams ? 14 : 11)
  assert.equal(backup.recipients.filter((p) => p.decision.status === 'no aplica').length, realTeams ? 8 : 9)
  assert.ok(backup.recipients.some((p) => p.email === outputEmail))
  await page.reload()
  await page.locator('.cert-event-open').click()
  await page.getByText('Respaldo recuperado con toda la lista', { exact: false }).waitFor()
  await page.getByRole('button', { name: '4 Excel para software', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: /Descargar Datos_vehiculo/ }).count(), 1)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Descargar Datos_vehiculo/ }).click()
  const result = await download
  assert.equal(result.suggestedFilename(), 'Datos_vehiculo.xlsx')
  const output = join(temporary, realTeams ? 'masterclass-real-ui.xlsx' : 'masterclass-ui.xlsx'); await result.saveAs(output)
  const book = XLSX.read(await readFile(output))
  assert.equal(book.Sheets.Hoja1['!ref'], realTeams ? 'A1:M4' : 'A1:M3')
  assert.equal(book.Sheets.Hoja1[realTeams ? 'I4' : 'I3'].v, outputEmail)
  assert.equal(book.Sheets.Hoja1[realTeams ? 'D4' : 'D3'].v, '5')
  assert.equal(book.Sheets.Hoja1.L2.v, 'Magali Yesenia Ortega Flores')
  assert.equal(await page.getByRole('button', { name: /Vista previa PDF|Descargar PDF/ }).count(), 0)
  await page.screenshot({ path: join(temporary, 'masterclass-escritorio.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  for (const label of ['1 Evento', '2 Archivos', '3 Revisión', '4 Excel para software']) {
    await page.getByRole('button', { name: label, exact: true }).click()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `sin desbordamiento: ${label}`)
  }
  await page.screenshot({ path: join(temporary, 'masterclass-movil.png'), fullPage: true })
  await page.getByRole('button', { name: '1 Evento', exact: true }).click()
  await page.getByLabel('Nombre Insignia', { exact: true }).fill('Cambio no guardado')
  await page.evaluate(() => { window.denySave = true })
  await page.getByRole('button', { name: 'Guardar respaldo', exact: true }).click()
  await page.getByText('Firebase no permite guardar o consultar masterclassEvents.', { exact: false }).waitFor()
  await page.getByText('Firebase no permite guardar o consultar masterclassEvents.', { exact: false }).waitFor({ state: 'hidden' })
  assert.equal(await page.getByLabel('Nombre Insignia', { exact: true }).inputValue(), 'Cambio no guardado')
  await page.evaluate(() => { window.denySave = false })
  await page.getByRole('button', { name: 'Guardar respaldo', exact: true }).click()
  await page.getByText('Expediente guardado', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('masterclass-smoke')).length), 1)
  await page.getByRole('button', { name: /Eliminar evento/ }).click()
  await page.locator('.swal2-confirm').click()
  await page.locator('.cert-event-open').waitFor({ state: 'detached' })
  await page.reload()
  assert.equal(await page.locator('.cert-event-open').count(), 0)
  await page.goto('http://127.0.0.1:5188/usegbe/masterclass')
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log(`Masterclass UI OK: Forms real, Teams ${realTeams ? 'real (nombres completos y confirmación José)' : 'sintético'}, revisión, horas/correo, XLSX, respaldo simulado completo/reapertura/actualización/borrado/error, móvil y login.`)
} finally { await browser?.close(); await server.close() }
