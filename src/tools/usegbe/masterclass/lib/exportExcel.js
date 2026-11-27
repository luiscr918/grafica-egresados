import JSZip from 'jszip'
import { masterclassRows } from './model.js'

const xml = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

export async function generateMasterclassExcel(template, event, people) {
  const values = masterclassRows(event, people)
  const zip = await JSZip.loadAsync(template)
  let sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
  const rows = sheet.match(/<row\b[^>]*>.*?<\/row>/g)
  if (!rows || rows.length < 3) throw new Error('La plantilla de masterclass no tiene las filas de formato esperadas.')
  const output = values.map((row, index) => {
    const number = index + 2
    const styleRow = rows[index === 0 ? 1 : 2]
    const styles = [...styleRow.matchAll(/<c\b[^>]*r="([A-M])\d+"[^>]*>/g)].map((m) => /\bs="(\d+)"/.exec(m[0])?.[1])
    const cells = row.map((value, col) => {
      const address = `${String.fromCharCode(65 + col)}${number}`, style = styles[col] ? ` s="${styles[col]}"` : ''
      return col === 5 ? `<c r="${address}"${style}><v>${value}</v></c>` : `<c r="${address}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`
    }).join('')
    return `<row r="${number}" spans="1:13" ht="14.4">${cells}</row>`
  }).join('')
  sheet = sheet.replace(/<sheetData>.*?<\/sheetData>/, () => `<sheetData>${rows[0]}${output}</sheetData>`)
    .replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:M${values.length + 1}"/>`)
  // Enlace de correo actualizado; nunca se conserva el destinatario del ejemplo.
  const links = values.map((row, i) => `<hyperlink ref="I${i + 2}" r:id="mail${i + 1}"/>`).join('')
  sheet = sheet.replace('<pageMargins', `<hyperlinks>${links}</hyperlinks><pageMargins`)
  const relPath = 'xl/worksheets/_rels/sheet1.xml.rels'
  const rels = await zip.file(relPath).async('string')
  zip.file(relPath, rels.replace('</Relationships>', values.map((row, i) => `<Relationship Id="mail${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="mailto:${xml(row[8])}" TargetMode="External"/>`).join('') + '</Relationships>'))
  zip.file('xl/worksheets/sheet1.xml', sheet)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

export async function downloadMasterclassExcel(event, people) {
  const response = await fetch(`${import.meta.env.BASE_URL}masterclass/datos-template.xlsx`)
  if (!response.ok) throw new Error('No se pudo cargar la plantilla de masterclass.')
  const bytes = await generateMasterclassExcel(await response.arrayBuffer(), event, people)
  const { saveAs } = await import('file-saver')
  saveAs(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Datos_vehiculo.xlsx')
}
