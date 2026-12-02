import JSZip from 'jszip'
import { classMinutes, DURATION_FORMAT, excelDate, MAX_CLASSES, newClass, totalMinutes, validDate, validateReport } from './model.js'

const xml = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const shift = (ref, offset) => ref.replace(/([A-Z]+)(\d+)/g, (_, col, row) => col + (Number(row) + offset))
const unxml = (value) => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
  if (entity[0] === '#') return String.fromCodePoint(parseInt(entity.slice(entity[1].toLowerCase() === 'x' ? 2 : 1), entity[1].toLowerCase() === 'x' ? 16 : 10))
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity.toLowerCase()]
})
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], unxml(m[2] ?? m[3])]))

// SheetJS 0.18 puede devolver targets sin decodificar entidades/UTF-8 en .rels.
// Se recupera el destino del XML original, sin normalizar ni reconstruir la URL.
async function exactHyperlinks(bytes, sheetName) {
  const zip = await JSZip.loadAsync(bytes)
  const workbook = await zip.file('xl/workbook.xml').async('string')
  const sheetTag = [...workbook.matchAll(/<sheet\b[^>]*\/>/g)].map((m) => attributes(m[0])).find((s) => s.name === sheetName)
  const relations = await zip.file('xl/_rels/workbook.xml.rels').async('string')
  const relation = [...relations.matchAll(/<Relationship\b[^>]*\/>/g)].map((m) => attributes(m[0])).find((r) => r.Id === sheetTag?.['r:id'])
  if (!relation) throw new Error('No se pudo localizar la hoja financiera dentro del Excel.')
  const path = relation.Target.startsWith('/') ? relation.Target.slice(1) : `xl/${relation.Target}`
  const sheetXml = await zip.file(path)?.async('string')
  if (!sheetXml) throw new Error('No se pudo leer la hoja financiera.')
  const parts = path.split('/'), filename = parts.pop()
  const relXml = await zip.file(`${parts.join('/')}/_rels/${filename}.rels`)?.async('string') || ''
  const targets = new Map([...relXml.matchAll(/<Relationship\b[^>]*\/>/g)].map((m) => attributes(m[0])).filter((r) => r.Type.endsWith('/hyperlink') && r.TargetMode === 'External').map((r) => [r.Id, r.Target]))
  return new Map([...sheetXml.matchAll(/<hyperlink\b[^>]*\/>/g)].map((m) => attributes(m[0])).map((link) => [link.ref, targets.get(link['r:id']) || '']))
}

function rowWithValues(source, number, values, durationStyle) {
  if (/\/>$/.test(source)) source = source.replace(/\/>$/, '></row>')
  const original = Number(/<row\b[^>]*\br="(\d+)"/.exec(source)[1])
  let row = source.replace(/\br="([A-Z]*)(\d+)"/g, (_, col, value) => `r="${col}${Number(value) + number - original}"`)
  for (const [col, value] of Object.entries(values)) {
    const address = `${col}${number}`
    const pattern = new RegExp(`<c\\b(?=[^>]*\\br="${address}")[^>]*?(?:/>|>.*?</c>)`)
    const existing = pattern.exec(row)?.[0]
    const style = value?.duration ? durationStyle : /\bs="(\d+)"/.exec(existing || '')?.[1]
    const open = `<c r="${address}"${style !== undefined ? ` s="${style}"` : ''}`
    const cell = typeof value === 'object' && value !== null
      ? `${open}>${value.formula ? `<f>${xml(value.formula)}</f>` : ''}<v>${value.value}</v></c>`
      : `${open} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`
    row = existing ? row.replace(pattern, () => cell) : row.replace('</row>', cell + '</row>')
  }
  return row
}

export async function generateClassExcel(template, report) {
  validateReport(report)
  const zip = await JSZip.loadAsync(template)
  let sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
  let styles = await zip.file('xl/styles.xml').async('string')
  const xfTag = /<cellXfs\b[^>]*count="(\d+)"[^>]*>/.exec(styles)
  const durationStyle = Number(xfTag[1])
  const formatId = Math.max(163, ...[...styles.matchAll(/numFmtId="(\d+)"/g)].map((m) => Number(m[1]))) + 1
  const numberFormat = `<numFmt numFmtId="${formatId}" formatCode="${xml(DURATION_FORMAT)}"/>`
  if (/<numFmts\b/.test(styles)) styles = styles.replace(/<numFmts\b([^>]*)count="(\d+)"([^>]*)>/, (_, a, count, b) => `<numFmts${a}count="${Number(count) + 1}"${b}>`).replace('</numFmts>', numberFormat + '</numFmts>')
  else styles = styles.replace(/(<styleSheet\b[^>]*>)/, `$1<numFmts count="1">${numberFormat}</numFmts>`)
  const xfs = /<cellXfs\b[^>]*>(.*?)<\/cellXfs>/.exec(styles)[1].match(/<xf\b[^>]*?(?:\/>|>.*?<\/xf>)/g)
  const originalDurationStyle = /<c\b[^>]*r="F21"[^>]*s="(\d+)"/.exec(sheet)?.[1] || 0
  let durationXf = xfs[Number(originalDurationStyle)].replace(/numFmtId="\d+"/, `numFmtId="${formatId}"`).replace(/ applyNumberFormat="[^"]*"/, '')
  durationXf = durationXf.replace('<xf ', '<xf applyNumberFormat="1" ')
  styles = styles.replace(xfTag[0], xfTag[0].replace(`count="${durationStyle}"`, `count="${durationStyle + 1}"`)).replace('</cellXfs>', durationXf + '</cellXfs>')
  zip.file('xl/styles.xml', styles)

  const rows = new Map([...sheet.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*?(?:\/>|>.*?<\/row>)/g)].map((m) => [Number(m[1]), m[0]]))
  const originalMerges = [...sheet.matchAll(/<mergeCell ref="([^"]+)"\/>/g)].map((m) => m[1])
  const financialPages = Math.ceil(report.classes.length / 16)
  const output = [], merges = [], links = [], breaks = [], durationCells = []
  for (let page = 0; page < financialPages; page++) {
    const offset = page * 55
    for (let row = 1; row <= 55; row++) {
      let values = {}
      if (row >= 14 && row <= 18) values.C = [report.period, report.teacher, report.identity, report.qualification, report.subjects][row - 14]
      if (row >= 21 && row <= 36) {
        const index = page * 16 + row - 21, item = report.classes[index]
        values = { A: String(index + 1), B: '', C: '', D: '', E: '', F: '', G: '' }
        if (item) {
          const minutes = classMinutes(item), address = `F${row + offset}`
          durationCells.push(address)
          values = { A: String(index + 1), B: item.concept, C: { value: Number(item.date.slice(5, 7)) }, D: { value: Number(item.date.slice(8, 10)) }, E: { value: Number(item.rate) }, F: { value: minutes / 1440, duration: true }, G: item.observations || '' }
        }
      }
      if (row === 37) {
        const last = page === financialPages - 1
        const minutes = last ? totalMinutes(report) : report.classes.slice(page * 16, (page + 1) * 16).reduce((sum, item) => sum + classMinutes(item), 0)
        values = { B: last ? 'TOTAL INFORME' : 'SUBTOTAL PÁGINA', F: { value: minutes / 1440, duration: true, formula: last ? `SUM(${durationCells.join(',')})` : `SUM(F${offset + 21}:F${offset + 36})` } }
      }
      output.push(rowWithValues(rows.get(row), row + offset, values, durationStyle))
    }
    merges.push(...originalMerges.filter((ref) => Number(/\d+/.exec(ref)[0]) < 56 && !/^G(?:2[1-9]|3[0-6]):/.test(ref)).map((ref) => shift(ref, offset)))
    for (let row = 21; row <= 36; row++) merges.push(`G${row + offset}:J${row + offset}`)
    breaks.push(55 + offset)
  }
  output.push(rowWithValues(rows.get(56), financialPages * 55 + 1, {}, durationStyle))
  for (const [index, item] of report.classes.entries()) {
    const start = financialPages * 55 + 2 + index * 7
    const financialRow = Math.floor(index / 16) * 55 + 21 + index % 16
    const year = Number(item.date.slice(0, 4))
    const values = [
      { C: report.evidenceTeacher || report.teacher }, { C: item.career }, { A: `Grabación ${index + 1}:` },
      { C: { value: excelDate(item.date), formula: `DATE(${year},C${financialRow},D${financialRow})` } },
      { C: { value: classMinutes(item) / 1440, formula: `F${financialRow}`, duration: true } },
      { C: 'Abrir evidencia en SharePoint' }, {},
    ]
    for (let i = 0; i < 7; i++) output.push(rowWithValues(rows.get(57 + i), start + i, values[i], durationStyle))
    merges.push(...originalMerges.filter((ref) => { const n = Number(/\d+/.exec(ref)[0]); return n >= 57 && n <= 63 }).map((ref) => shift(ref, start - 57)))
    links.push({ address: `C${start + 5}`, url: item.url.trim() })
    if ((index + 1) % 3 === 0 && index < report.classes.length - 1) breaks.push(start + 6)
  }
  const end = financialPages * 55 + 1 + report.classes.length * 7
  sheet = sheet.replace(/<sheetData>.*?<\/sheetData>/, () => `<sheetData>${output.join('')}</sheetData>`)
    .replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:J${end}"/>`)
    .replace(/<mergeCells\b[^>]*>.*?<\/mergeCells>/, `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`)
    .replace(/<hyperlinks>.*?<\/hyperlinks>/, '')
    .replace('<pageMargins', `<hyperlinks>${links.map((link, index) => `<hyperlink ref="${link.address}" r:id="evidence${index}"/>`).join('')}</hyperlinks><pageMargins`)
    .replace(/<rowBreaks\b[^>]*>.*?<\/rowBreaks>/, `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.map((id) => `<brk id="${id}" max="9" man="1"/>`).join('')}</rowBreaks>`)
    // No heredar un DEVMODE de la impresora del autor: puede imponer papel Carta.
    .replace(/<pageSetup\b[^>]*\/>/, '<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0" usePrinterDefaults="0"/>')
  zip.file('xl/worksheets/sheet1.xml', sheet)
  let relations = await zip.file('xl/worksheets/_rels/sheet1.xml.rels').async('string')
  relations = relations.replace(/<Relationship\b[^>]*Type="[^"]*\/hyperlink"[^>]*\/>/g, '').replace('</Relationships>', links.map((link, index) => `<Relationship Id="evidence${index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(link.url)}" TargetMode="External"/>`).join('') + '</Relationships>')
  zip.file('xl/worksheets/_rels/sheet1.xml.rels', relations)
  let workbook = await zip.file('xl/workbook.xml').async('string')
  workbook = workbook.replace(/(<definedName\b[^>]*name="_xlnm.Print_Area"[^>]*>).*?<\/definedName>/, (_, opening) => `${opening}'HOJA FINANCIERA'!$A$1:$J$${end}</definedName>`).replace(/<calcPr\b[^>]*\/>/, '<calcPr calcId="191029" fullCalcOnLoad="1"/>')
  zip.file('xl/workbook.xml', workbook)
  // El mismo logo se repite en las páginas financieras adicionales.
  let drawing = await zip.file('xl/drawings/drawing1.xml').async('string')
  const anchor = /<xdr:oneCellAnchor>.*?<\/xdr:oneCellAnchor>/.exec(drawing)[0]
  for (let page = 1; page < financialPages; page++) drawing = drawing.replace('</xdr:wsDr>', anchor.replace(/<xdr:row>(\d+)<\/xdr:row>/, (_, n) => `<xdr:row>${Number(n) + page * 55}</xdr:row>`).replace(/<xdr:cNvPr id="\d+" name="[^"]*"/, `<xdr:cNvPr id="${page + 2}" name="Logo ${page + 1}"`) + '</xdr:wsDr>')
  zip.file('xl/drawings/drawing1.xml', drawing)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

function legacyMinutes(cell, label) {
  const value = cell?.v
  if (typeof value === 'number') {
    if (/\[(?:h|m|s)\]|h.*m/i.test(cell.z || '')) return Math.round(value * 1440)
    const hours = Math.floor(value), minutes = Math.round((value - hours) * 100)
    if (!Number.isFinite(value) || hours < 0 || minutes > 59) throw new Error(`${label}: duración inválida. Usa horas:minutos, por ejemplo 1:57.`)
    return hours * 60 + minutes
  }
  const text = String(value ?? '').trim()
  let match = /^(\d+)\s*(?:h(?:ora)?s?)\s*(?:(\d{1,2})\s*(?:min(?:uto)?s?)?)?$/i.exec(text)
  if (!match) match = /^(\d+)[:.,](\d{1,2})$/.exec(text)
  if (!match || Number(match[2] || 0) > 59) throw new Error(`${label}: duración no reconocida. Usa 1:57 o 1 h 57 min.`)
  return Number(match[1]) * 60 + Number(match[2] || 0)
}

export async function importClassExcel(bytes) {
  const module = await import('xlsx')
  const XLSX = module.default || module
  const book = XLSX.read(bytes, { type: 'array', cellNF: true })
  const name = book.SheetNames.find((n) => n.trim().toUpperCase() === 'HOJA FINANCIERA')
  if (!name) throw new Error('Selecciona un Excel de esta herramienta o uno de los modelos originales con la hoja HOJA FINANCIERA.')
  const hyperlinks = await exactHyperlinks(bytes, name)
  const sheet = book.Sheets[name], range = XLSX.utils.decode_range(sheet['!ref'] || 'A1')
  if (range.e.r > 3000 || range.e.c > 50) throw new Error('La hoja supera el tamaño admitido para este informe.')
  const text = (address) => String(sheet[address]?.v ?? '').trim()
  const report = { period: text('C14'), teacher: text('C15'), identity: text('C16'), qualification: text('C17'), subjects: text('C18'), evidenceTeacher: '', classes: [] }
  const evidence = []
  for (let row = 1; row <= range.e.r + 1; row++) {
    if (/^Docente:$/i.test(text(`A${row}`))) {
      const dateCell = sheet[`C${row + 3}`]
      let date
      if (typeof dateCell?.v === 'number') {
        const parsed = XLSX.SSF.parse_date_code(dateCell.v, { date1904: Boolean(book.Workbook?.WBProps?.date1904) })
        if (parsed) date = `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
      } else {
        const value = text(`C${row + 3}`)
        if (validDate(value)) date = value
      }
      const linkCell = sheet[`C${row + 5}`]
      const target = hyperlinks.get(`C${row + 5}`) || (/^https?:\/\//i.test(String(linkCell?.v || '')) ? String(linkCell.v) : '')
      evidence.push({ date, career: text(`C${row + 1}`), teacher: text(`C${row}`), url: target })
    }
  }
  let inTable = false, legacy = false
  for (let row = 1; row <= range.e.r + 1; row++) {
    if (text(`B${row}`) === 'CONCEPTO') { inTable = true; continue }
    if (/^(TOTAL|SUBTOTAL)/i.test(text(`B${row}`))) { inTable = false; continue }
    if (!inTable || !text(`B${row}`) || row < 21) continue
    const index = report.classes.length, detail = evidence[index]
    if (!detail?.date) throw new Error(`Clase ${index + 1}: falta una fecha válida en el bloque de evidencia (usa una fecha real de Excel o AAAA-MM-DD).`)
    const month = Number(sheet[`C${row}`]?.v), day = Number(sheet[`D${row}`]?.v)
    const date = `${detail.date.slice(0, 4)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const cell = sheet[`F${row}`]
    if (!/\[(?:h|m|s)\]|h.*m/i.test(cell?.z || '')) legacy = true
    const minutes = legacyMinutes(cell, `Clase ${index + 1}`)
    report.classes.push({ ...newClass(), concept: text(`B${row}`), date, career: detail.career, hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60), rate: text(`E${row}`), observations: text(`G${row}`), url: detail.url })
    if (report.classes.length > MAX_CLASSES) throw new Error(`Se admiten hasta ${MAX_CLASSES} clases.`)
  }
  if (report.classes.length !== evidence.length) throw new Error('La cantidad de clases no coincide con sus bloques de evidencia. Revisa que cada clase tenga un bloque.')
  const teachers = [...new Set(evidence.map((item) => item.teacher))]
  if (teachers.length > 1) throw new Error('Los bloques de evidencia tienen docentes distintos. Usa un informe por docente.')
  report.evidenceTeacher = teachers[0] || report.teacher
  validateReport(report)
  return { report, warnings: [legacy ? 'Plantilla antigua: se interpretaron valores como 1.57 como 1 h 57 min. El total se recalculó a partir de las clases.' : 'Se recalculó el total a partir de las clases, sin depender del total guardado en Excel.', 'Fecha (mes y día) y duración se toman de la tabla financiera; el año, la carrera y el enlace se toman de cada evidencia.'] }
}
