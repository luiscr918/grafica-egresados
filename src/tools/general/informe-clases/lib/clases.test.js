import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import XLSX from 'xlsx'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { classMinutes, DURATION_FORMAT, durationText, newClass, totalMinutes, validateReport } from './model.js'
import { generateClassExcel, importClassExcel } from './excel.js'
import { generateClassPdf } from './pdf.js'
import { createClassReportPayload, restoreClassReport } from './storageModel.js'

const root = new URL('../../../../../', import.meta.url)
const template = await readFile(new URL('public/informe-clases/plantilla.xlsx', root))
const logo = await readFile(new URL('public/informe-clases/logo.jpeg', root))
const url = 'https://example.org/grabación?nav=a%2Bb%3D&e=x&otro=%26'
function sample(count = 3) {
  return { period: 'Mayo - Noviembre 2026', teacher: 'DOCENTE DE PRUEBA', evidenceTeacher: 'Docente de prueba', identity: '0012345678', qualification: 'Magíster en Educación & Comunicación', subjects: 'Ventas y R.L.', classes: Array.from({ length: count }, (_, i) => ({ ...newClass(), date: `2026-11-${String(1 + i % 28).padStart(2, '0')}`, concept: 'Clase de refuerzo PVC: May-Nov', career: 'Ventas y R.L.', hours: i ? '1' : '2', minutes: i ? '57' : '0', rate: '7', url: `${url}&clase=${i}`, observations: 'Revisión & práctica <final>' })) }
}
function read(bytes) { return XLSX.read(bytes, { type: 'array', cellNF: true }) }

test('suma en minutos: los tres meses no se suman como decimales', () => {
  for (const [values, expected] of [[[[1, 20], [1, 51], [1, 13]], '4 h 24 min'], [[[1, 57], [2, 0], [2, 0]], '5 h 57 min'], [[[2, 0], [1, 57], [1, 17]], '5 h 14 min']]) {
    assert.equal(durationText(values.reduce((sum, [h, m]) => sum + classMinutes({ hours: String(h), minutes: String(m) }), 0)), expected)
  }
  for (const minutes of ['60', '-1', '1.5', '']) assert.throws(() => classMinutes({ hours: '1', minutes }))
})

test('validación impide fechas imposibles, duraciones vacías y enlaces no web', () => {
  for (const patch of [{ date: '2026-02-30' }, { url: 'javascript:alert(1)' }, { url: '' }, { hours: '0', minutes: '0' }, { rate: '' }]) {
    const report = sample(); Object.assign(report.classes[0], patch)
    assert.throws(() => validateReport(report))
  }
})

test('snapshot Firebase conserva datos y enlaces al reabrir, recalcula totales y no incluye archivos', () => {
  const report = sample(), payload = createClassReportPayload('  Noviembre revisado  ', { ...report, file: 'archivo que no se guarda' })
  assert.equal(payload.title, 'Noviembre revisado')
  assert.equal(payload.totalMinutes, totalMinutes(report))
  assert.equal(payload.report.file, undefined)
  const restored = restoreClassReport(JSON.parse(JSON.stringify({ ...payload, totalMinutes: -1 })))
  assert.deepEqual(restored.report, report)
  assert.equal(totalMinutes(restored.report), totalMinutes(report))
  assert.equal(restored.report.classes[0].url, url + '&clase=0')
  restored.report.classes[0].concept = 'Corregido'
  assert.notEqual(payload.report.classes[0].concept, 'Corregido')
  assert.throws(() => createClassReportPayload('', report), /nombre/)
  assert.throws(() => restoreClassReport({ ...payload, schemaVersion: 99 }), /no compatible/)
  assert.throws(() => createClassReportPayload('Vacío', { ...report, classes: [] }), /clases/)
})

test('Excel conserva logo, geometría, estilos originales y datos sin texto histórico', async () => {
  const report = sample(), bytes = await generateClassExcel(template, report)
  const original = await JSZip.loadAsync(template), generated = await JSZip.loadAsync(bytes)
  for (const name of ['xl/media/image1.jpeg', 'xl/theme/theme1.xml', 'xl/printerSettings/printerSettings1.bin']) assert.deepEqual(await generated.file(name).async('uint8array'), await original.file(name).async('uint8array'))
  const xml = await generated.file('xl/worksheets/sheet1.xml').async('string')
  assert.match(xml, /<mergeCell ref="C14:J14"\/>/)
  assert.match(xml, /<mergeCell ref="C62:H62"\/>/)
  const sheet = read(bytes).Sheets['HOJA FINANCIERA']
  assert.equal(sheet.C16.v, '0012345678')
  assert.equal(sheet.C17.v, report.qualification)
  assert.equal(sheet.C62.v, 'Abrir evidencia en SharePoint')
  assert.equal((await importClassExcel(bytes)).report.classes[0].url, report.classes[0].url)
  assert.equal(sheet.F21.z, DURATION_FORMAT)
  assert.equal(Math.round(sheet.F37.v * 1440), totalMinutes(report))
  assert.match(sheet.F37.f, /^SUM\(/)
  assert.equal(sheet.C60.f, 'DATE(2026,C21,D21)')
  assert.equal(sheet.C61.f, 'F21')
  assert.match(await generated.file('xl/workbook.xml').async('string'), /'HOJA FINANCIERA'!\$A\$1:\$J\$77<\/definedName>/)
  const rawTemplate = await original.file('xl/sharedStrings.xml').async('string')
  assert.doesNotMatch(rawTemplate, /ORTEGA|sharepoint|1715295471/i)
  for (const entry of Object.values(original.files).filter((f) => /\.(xml|rels)$/.test(f.name))) assert.doesNotMatch(await entry.async('string'), /ORTEGA|1715295471|itsqmet\.sharepoint\.com|Febrero 2026 - Agosto 2026/i)
})

test('cargar Excel corregido respeta datos, duración real y destino del hipervínculo', async () => {
  const original = sample(), bytes = await generateClassExcel(template, original)
  const book = read(bytes), sheet = book.Sheets['HOJA FINANCIERA']
  sheet.C15.v = 'NOMBRE CORREGIDO'; sheet.F21.v = 134 / 1440; sheet.D21.v = 28
  sheet.G21.v = 'Texto corregido'; sheet.C62.l.Target = url + '&corregido=si'
  // No se depende de que Excel haya actualizado los valores cacheados de fórmulas.
  sheet.F37.v = 999; sheet.C61.v = 999
  const { report } = await importClassExcel(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
  assert.equal(report.teacher, 'NOMBRE CORREGIDO')
  assert.equal(report.classes[0].date, '2026-11-28')
  assert.equal(classMinutes(report.classes[0]), 134)
  assert.equal(report.classes[0].observations, 'Texto corregido')
  assert.equal(report.classes[0].url, url + '&corregido=si')
  assert.equal(totalMinutes(report), 368)
})

test('una clase y 41 clases se exportan e importan sin perder filas ni evidencias', async () => {
  for (const count of [1, 16, 17, 41, 100]) {
    const source = sample(count), bytes = await generateClassExcel(template, source)
    const { report } = await importClassExcel(bytes)
    assert.equal(report.classes.length, count)
    assert.equal(totalMinutes(report), totalMinutes(source))
    assert.deepEqual(report.classes.map((c) => c.url), source.classes.map((c) => c.url))
    const book = read(bytes), end = Math.ceil(count / 16) * 55 + 1 + count * 7
    assert.equal(book.Sheets['HOJA FINANCIERA']['!ref'], `A1:J${end}`)
    const sheet = book.Sheets['HOJA FINANCIERA']
    assert.equal(Math.round(sheet[`F${Math.ceil(count / 16) * 55 - 18}`].v * 1440), totalMinutes(source))
  }
})

test('PDF conserva cada URL exacta, logo y páginas según clases', async () => {
  for (const count of [1, 3, 17]) {
    const report = sample(count), bytes = generateClassPdf(report, logo), pdf = await PDFDocument.load(bytes)
    assert.equal(pdf.getPageCount(), Math.ceil(count / 16) + Math.ceil(count / 3))
    const urls = []
    for (const page of pdf.getPages()) {
      const annotations = page.node.Annots()
      for (let i = 0; i < (annotations?.size() || 0); i++) {
        const annotation = annotations.lookup(i), action = annotation.lookup(PDFName.of('A'))
        const uri = action?.lookup(PDFName.of('URI'), PDFString)
        if (uri) urls.push(uri.decodeText())
      }
    }
    assert.deepEqual(urls, report.classes.map((c) => c.url))
  }
})

test('importación rechaza una evidencia faltante sin inventar datos', async () => {
  const bytes = await generateClassExcel(template, sample()), book = read(bytes)
  delete book.Sheets['HOJA FINANCIERA'].A71
  await assert.rejects(importClassExcel(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })), /fecha válida|cantidad/)
})

for (const [month, expected] of [['agosto', 264], ['septiembre', 357], ['noviembre', 314]]) {
  const path = new URL(`borrar despusito/hoja_${month}.xlsx`, root)
  let bytes
  try { bytes = await readFile(path) } catch { /* Originales opcionales al clonar. */ }
  test(`original ${month}: importación real, total corregido y enlace exacto`, { skip: !bytes && 'Original no disponible' }, async () => {
    const { report, warnings } = await importClassExcel(bytes)
    assert.equal(report.classes.length, 3)
    assert.equal(totalMinutes(report), expected)
    assert.match(warnings[0], /antigua/)
    const source = read(bytes).Sheets[read(bytes).SheetNames[0]]
    assert.deepEqual(report.classes.map((c) => c.url), [62, 69, 76].map((r) => source[`C${r}`].v))
    const regenerated = await generateClassExcel(template, report)
    const roundTrip = await importClassExcel(regenerated)
    assert.equal(totalMinutes(roundTrip.report), expected)
    generateClassPdf(roundTrip.report, logo)
  })
}
