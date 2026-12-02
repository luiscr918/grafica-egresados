import { jsPDF } from 'jspdf'
import { classMinutes, durationText, totalMinutes, validateReport } from './model.js'

// Distribución A4 del modelo: hoja financiera y tres evidencias por página.
export function generateClassPdf(report, logo) {
  validateReport(report)
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  pdf.setProperties({ title: 'Registro de pago de haberes y evidencias de clases', author: report.teacher })
  pdf.setLineWidth(0.2)
  const x = 13, width = 184
  function box(text, left, top, w, h, { bold = false, size = 7, align = 'center', border = true, fill = false } = {}) {
    if (fill) { pdf.setFillColor(222, 234, 246); pdf.rect(left, top, w, h, 'F') }
    if (border) pdf.rect(left, top, w, h)
    pdf.setFont('helvetica', bold ? 'bold' : 'normal')
    let lines, font = size
    for (; font >= 5; font -= 0.25) {
      pdf.setFontSize(font)
      lines = pdf.splitTextToSize(String(text || ''), w - 2)
      if (lines.length * font * 0.3528 * 1.15 <= h - 1) break
    }
    if (font < 5) throw new Error('Hay un texto que no cabe en el diseño institucional. Acorta el título, las materias, el concepto o las observaciones antes de generar el PDF.')
    const lineHeight = font * 0.3528 * 1.15
    const leftText = align === 'center' ? left + w / 2 : left + 1
    pdf.text(lines, leftText, top + (h - lines.length * lineHeight) / 2 + font * 0.3528, { align, lineHeightFactor: 1.15 })
  }
  const financialPages = Math.ceil(report.classes.length / 16)
  for (let page = 0; page < financialPages; page++) {
    if (page) pdf.addPage()
    pdf.rect(x, 12, width, 273)
    pdf.addImage(logo, 'JPEG', x + 1, 15, 139, 27, 'institutional-logo')
    box('INSTITUTO TECNOLOGICO SUPERIOR QUITO METROPOLITANO', x, 44, width, 7, { bold: true, size: 8, border: false })
    box('QUITO - ECUADOR', x, 51, width, 5, { bold: true, size: 8, border: false })
    box('REGISTRO DE PAGO DE HABERES DEL PERSONAL DIRECTIVO Y DOCENTE', x, 56, width, 6, { bold: true, size: 7.5, border: false })
    let y = 62
    for (const [label, value, height] of [
      ['PERIODO LECTIVO:', report.period, 5], ['APELLIDOS Y NOMBRES:', report.teacher, 5], ['CEDULA:', report.identity, 5],
      ['TITULO SUPERIOR:', report.qualification, 7], ['MATERIAS:', report.subjects, 14],
    ]) {
      box(label, x, y, 42, height, { align: 'left', bold: true, size: 6.5 })
      box(value, x + 42, y, width - 42, height, { size: 7 })
      y += height
    }
    const widths = [7, 42, 8, 8, 16, 22, 81]
    let left = x
    for (const [i, label] of ['No.', 'CONCEPTO', 'MES', 'DÍA', 'VALOR HORA', 'TOTAL HORAS\nEFECTIVAMENTE\nLABORADAS', 'OBSERVACIONES'].entries()) {
      if (i === 2) { box('FECHA', left, y, 16, 8, { bold: true, size: 6 }); box('MES', left, y + 8, 8, 6, { size: 6 }); left += 8; continue }
      if (i === 3) box(label, left, y + 8, 8, 6, { size: 6 })
      else box(label, left, y, widths[i], 14, { bold: true, size: 6 })
      left += widths[i]
    }
    y += 14
    const items = report.classes.slice(page * 16, (page + 1) * 16)
    const rowHeight = 94 / 16
    for (let row = 0; row < 16; row++) {
      const item = items[row]
      const values = item ? [String(page * 16 + row + 1), item.concept, String(Number(item.date.slice(5, 7))), String(Number(item.date.slice(8, 10))), String(item.rate), durationText(classMinutes(item)), item.observations] : [String(page * 16 + row + 1), '', '', '', '', '', '']
      left = x
      for (let col = 0; col < widths.length; col++) { box(values[col], left, y, widths[col], rowHeight, { size: 6.5 }); left += widths[col] }
      y += rowHeight
    }
    const last = page === financialPages - 1
    const minutes = last ? totalMinutes(report) : items.reduce((sum, item) => sum + classMinutes(item), 0)
    box(last ? 'TOTAL INFORME' : 'SUBTOTAL PÁGINA', x, y, 81, 6, { bold: true })
    box(durationText(minutes), x + 81, y, 22, 6, { bold: true, size: 6.5 })
    box('', x + 103, y, 81, 6)
    for (const [label, top] of [['FIRMA DOCENTE:', 239], ['COORDINADOR DE TITULACIÓN:', 259], ['VICERRECTORADO', 279]]) {
      box(label, x + 5, top - 5, 47, 7, { bold: true, size: 6.5, border: false, align: 'left' })
      pdf.line(x + 52, top, x + 135, top)
    }
  }
  for (let index = 0; index < report.classes.length; index++) {
    if (index % 3 === 0) pdf.addPage()
    const item = report.classes[index], top = 13 + (index % 3) * 89
    let y = top
    const labelWidth = 53
    for (const [label, value] of [['Docente:', report.evidenceTeacher || report.teacher], ['Carrera:', item.career]]) {
      box(label, x, y, labelWidth, 5, { size: 7 }); box(value, x + labelWidth, y, width - labelWidth, 5); y += 5
    }
    box(`Grabación ${index + 1}:`, x, y, width, 5, { fill: true }); y += 5
    for (const [label, value] of [['Fecha:', item.date.split('-').reverse().join('/')], ['Tiempo de clase dictado:', durationText(classMinutes(item))]]) {
      box(label, x, y, labelWidth, 5); box(value, x + labelWidth, y, width - labelWidth, 5); y += 5
    }
    box('Enlace o archivo de la grabación:', x, y, labelWidth, 56, { size: 7 })
    box('', x + labelWidth, y, width - labelWidth, 56)
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(0, 0, 128)
    const label = 'Abrir evidencia en SharePoint', center = x + labelWidth + (width - labelWidth) / 2
    pdf.textWithLink(label, center, y + 51, { align: 'center', url: item.url.trim() })
    const textWidth = pdf.getTextWidth(label)
    pdf.line(center - textWidth / 2, y + 51.5, center + textWidth / 2, y + 51.5)
    pdf.setTextColor(0, 0, 0)
  }
  return new Uint8Array(pdf.output('arraybuffer'))
}
