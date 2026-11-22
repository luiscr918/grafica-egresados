// Browser verification with synthetic auth and intercepted Graph. No real mailbox access.
// Usage: node scripts/verify-outlook-ui.mjs <existing-temporary-dir-with-playwright>
import assert from 'node:assert/strict'
import { stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import XLSX from 'xlsx'

const temporary = process.argv[2]
if (!temporary || !(await stat(temporary)).isDirectory()) throw new Error('Provide an existing temporary directory containing node_modules/playwright.')
const { chromium } = await import(pathToFileURL(join(temporary, 'node_modules/playwright/index.mjs')))
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const authMock = '\0virtual:outlook-auth-smoke'
const server = await createServer({
  root, server: { host: '127.0.0.1', port: 5189, strictPort: true, open: false },
  plugins: [{
    name: 'outlook-ui-auth-smoke', enforce: 'pre',
    resolveId(id, importer) {
      if (id === './lib/outlook.js' && importer?.includes('/preparador-correos/')) return authMock
    },
    load(id) {
      if (id !== authMock) return
      return `
        const account={homeAccountId:'test-account-only',name:'Cuenta de prueba simulada',username:'prueba@example.org'};
        window.outlookSmoke={requireInteraction:false};
        export const outlookConfigured=!location.search.includes('unconfigured=1');
        export async function rememberedAccount(){return localStorage.getItem('outlook-smoke-connected')?account:null}
        export async function connectOutlook(){localStorage.setItem('outlook-smoke-connected','1');return account}
        export async function disconnectOutlook(){localStorage.removeItem('outlook-smoke-connected')}
        export async function accessToken(value,interactive=false){if(interactive)window.outlookSmoke.requireInteraction=false;if(window.outlookSmoke.requireInteraction)throw new Error('Renueva el acceso de prueba.');return 'synthetic-token-not-valid'}
        export function authError(error){return error.message}
      `
    },
  }],
})

const workbook = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['Nombre', 'Correo'], ['Ana', 'ana@example.org'], [], ['Luis', 'luis@example.org'],
  ['Eva', 'eva@example.org'], ['Ana', 'ANA@example.org'], ['Error', 'no-es-correo'],
]), 'Destinatarios')
const excelPath = join(temporary, 'outlook-smoke-correos.xlsx')
await writeFile(excelPath, XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' }))
const pdfPaths = []
for (const name of ['ana', 'luis', 'eva']) {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([420, 240])
  page.drawText(`Certificado de prueba: ${name}`, { x: 35, y: 150, size: 18, font: await pdf.embedFont(StandardFonts.Helvetica) })
  const path = join(temporary, `outlook-${name}.pdf`)
  await writeFile(path, await pdf.save())
  pdfPaths.push(path)
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
  page.setDefaultTimeout(25000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('dialog', (dialog) => dialog.accept())
  const posts = []
  let limitedLuis = false
  let interruptedEva = false
  await page.route('https://graph.microsoft.com/**', async (route) => {
    assert.equal(route.request().url(), 'https://graph.microsoft.com/v1.0/me/messages')
    assert.equal(route.request().method(), 'POST')
    const data = route.request().postDataJSON()
    posts.push(data)
    const email = data.toRecipients[0].emailAddress.address
    if (email === 'luis@example.org' && !limitedLuis) {
      limitedLuis = true
      return route.fulfill({ status: 429, contentType: 'application/json', headers: { 'Retry-After': '1' }, body: JSON.stringify({ error: { message: 'limited' } }) })
    }
    if (email === 'eva@example.org' && !interruptedEva) {
      interruptedEva = true
      return route.abort('failed')
    }
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: `draft-${posts.length}`, webLink: `https://outlook.office.com/mail/id/${posts.length}` }) })
  })
  await page.goto('http://127.0.0.1:5189/general/preparador-correos')
  await page.getByRole('heading', { name: 'Preparador de correos con adjuntos', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Conectar Outlook', exact: true }).click()
  await page.getByText('prueba@example.org', { exact: false }).waitFor()
  await page.getByLabel('Archivo Excel', { exact: false }).setInputFiles(excelPath)
  await page.getByLabel('Columna de correos').selectOption('1')
  await page.getByText('3 válidos · 1 repetidos · 1 no válidos', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Importar 3 correos al lote' }).click()
  await page.getByLabel('Archivos PDF', { exact: false }).setInputFiles(pdfPaths)
  for (const name of ['ana', 'luis', 'eva']) {
    const select = page.getByLabel(`PDF para ${name}@example.org`, { exact: true })
    const option = select.getByRole('option', { name: `outlook-${name}.pdf`, exact: true })
    await select.selectOption(await option.getAttribute('value'))
  }
  assert.equal(await page.getByLabel('PDF para luis@example.org').getByRole('option', { name: 'outlook-ana.pdf', exact: true }).isDisabled(), true)
  const ana = page.locator('.correo-table tbody tr').filter({ hasText: 'outlook-ana.pdf' }).filter({ has: page.getByLabel('Correo de destinatario ana@example.org') })
  await ana.getByRole('button', { name: 'Ver PDF', exact: true }).click()
  assert.match(await page.getByTitle('Vista previa del certificado PDF').getAttribute('src'), /^blob:/)
  await page.getByRole('button', { name: 'Cerrar PDF', exact: true }).click()
  await ana.getByRole('button', { name: 'Mensaje común', exact: true }).click()
  await page.getByLabel('Asunto individual').fill('Certificado de Ana')
  await page.getByLabel('Mensaje individual').fill('Estimada Ana:\n\nAquí está tu certificado. <texto literal>')
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await page.getByLabel('Buscar correo o PDF').fill('luis')
  // Search is visual only: all three ready recipients are included.
  await page.getByRole('button', { name: 'Crear 3 borradores en Outlook' }).click()
  await page.getByRole('alert').filter({ hasText: 'limitó' }).waitFor()
  assert.equal(posts.length, 2)
  assert.equal(posts[0].subject, 'Certificado de Ana')
  assert.equal(posts[0].body.content, 'Estimada Ana:\n\nAquí está tu certificado. <texto literal>')
  assert.equal(posts[0].attachments[0].name, 'outlook-ana.pdf')
  assert.equal((await PDFDocument.load(Buffer.from(posts[0].attachments[0].contentBytes, 'base64'))).getPageCount(), 1)
  await page.evaluate(() => { window.outlookSmoke.requireInteraction = true })
  await page.getByRole('button', { name: 'Crear 2 borradores en Outlook' }).click()
  await page.getByRole('alert').filter({ hasText: 'Renueva el acceso' }).waitFor()
  assert.equal(posts.length, 2, 'Expired auth must not create drafts')
  await page.getByRole('button', { name: 'Renovar acceso', exact: true }).click()
  await page.getByRole('button', { name: 'Crear 2 borradores en Outlook' }).click()
  await page.getByRole('alert').filter({ hasText: 'No se pudo confirmar' }).waitFor()
  assert.equal(posts.length, 4)
  await page.getByLabel('Buscar correo o PDF').fill('')
  assert.equal(await page.getByText('Creado en Outlook', { exact: true }).count(), 2)
  assert.equal(await page.getByText('Comprobar en Outlook', { exact: true }).count(), 1)
  await page.reload()
  await page.getByRole('button', { name: 'Renovar acceso', exact: true }).waitFor()
  assert.equal(await page.getByText('Creado en Outlook', { exact: true }).count(), 2)
  assert.equal(await page.getByText('Comprobar en Outlook', { exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: 'Crear 0 borradores en Outlook' }).isDisabled(), true)
  await page.getByLabel('Archivos PDF', { exact: false }).setInputFiles(pdfPaths)
  await page.getByRole('button', { name: 'Ya comprobé: permitir reintento' }).click()
  await page.getByRole('button', { name: 'Crear 1 borradores en Outlook' }).click()
  await page.getByText('Creado en Outlook', { exact: true }).nth(2).waitFor()
  assert.equal(posts.length, 5)
  assert.equal(posts.filter((data) => data.toRecipients[0].emailAddress.address === 'ana@example.org').length, 1)
  await page.getByLabel('Asunto', { exact: true }).fill('Asunto posterior')
  await page.locator('.correo-table tbody tr').first().getByRole('button', { name: 'Personalizado' }).click()
  assert.equal(await page.getByLabel('Asunto individual').inputValue(), 'Certificado de Ana')
  assert.equal(await page.getByLabel('Asunto individual').isDisabled(), true)
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await page.screenshot({ path: join(temporary, 'outlook-escritorio.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'No horizontal overflow on mobile')
  await page.screenshot({ path: join(temporary, 'outlook-movil.png'), fullPage: true })
  await page.getByRole('button', { name: 'Desconectar', exact: true }).click()
  await page.getByRole('button', { name: 'Conectar Outlook', exact: true }).waitFor()
  assert.equal(await page.getByText('Creado en Outlook', { exact: true }).count(), 3)
  // A successful remote operation followed by quota failure must never become retryable.
  await page.evaluate(() => {
    const key = 'portal-outlook-workspace-v1'
    const value = JSON.parse(sessionStorage.getItem(key))
    value.rows = [{ ...value.rows[0], status: 'pending', draftId: null, webLink: '', accountKey: null }]
    sessionStorage.setItem(key, JSON.stringify(value))
  })
  await page.reload()
  await page.getByRole('button', { name: 'Conectar Outlook', exact: true }).click()
  await page.getByLabel('Archivos PDF', { exact: false }).setInputFiles(pdfPaths)
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'portal-outlook-workspace-v1' && JSON.parse(value).rows.some((row) => row.status === 'created')) throw new DOMException('Quota exceeded', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await page.getByRole('button', { name: 'Crear 1 borradores en Outlook' }).click()
  await page.getByRole('alert').filter({ hasText: 'El borrador se creó' }).waitFor()
  assert.equal(await page.getByText('Creado en Outlook', { exact: true }).count(), 1)
  assert.equal(posts.length, 6)
  await page.reload()
  await page.getByText('Comprobar en Outlook', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Crear 0 borradores en Outlook' }).isDisabled(), true)
  const unconfigured = await browser.newPage()
  await unconfigured.goto('http://127.0.0.1:5189/general/preparador-correos?unconfigured=1')
  await unconfigured.getByText('Falta conectar esta aplicación con Microsoft Entra.', { exact: true }).waitFor()
  assert.equal(await unconfigured.getByRole('button', { name: 'Conectar Outlook', exact: true }).count(), 0)
  await unconfigured.close()
  assert.deepEqual(errors, [])
  console.log('Outlook UI OK: Excel/columna/duplicados, PDF y asignación, vista previa, mensajes individuales, Graph simulado, 429, renovación, interrupción, recarga/reintento sin duplicar confirmados, snapshot, desconexión, móvil, cuota local tras éxito y configuración ausente. Sin acceso real a Microsoft.')
} finally {
  await browser?.close()
  await server.close()
}
