export const MAX_CLASSES = 100
export const DURATION_FORMAT = '[h]" h "mm" min"'

export function newClass() {
  return { id: globalThis.crypto.randomUUID(), date: '', concept: 'Clase de refuerzo PVC', career: '', hours: '0', minutes: '0', rate: '7', observations: '', url: '' }
}

export function newReport() {
  return { period: '', teacher: '', evidenceTeacher: '', identity: '', qualification: '', subjects: '', classes: [newClass()] }
}

export function classMinutes(item) {
  const hours = Number(item.hours), minutes = Number(item.minutes)
  if (String(item.hours).trim() === '' || String(item.minutes).trim() === '' || !Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 1000 || minutes < 0 || minutes > 59) throw new Error('La duración debe tener horas enteras desde 0 y minutos entre 0 y 59.')
  return hours * 60 + minutes
}

export function durationText(minutes) {
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}

export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && Number(value.slice(0, 4)) >= 1900
}

export function validUrl(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && Boolean(url.hostname) } catch { return false }
}

export function validateReport(report) {
  for (const [key, label] of [['period', 'período'], ['teacher', 'nombre del docente'], ['identity', 'cédula'], ['qualification', 'título superior'], ['subjects', 'materias']]) {
    if (!String(report[key] || '').trim()) throw new Error(`Completa ${label}.`)
  }
  if (!Array.isArray(report.classes) || !report.classes.length || report.classes.length > MAX_CLASSES) throw new Error(`Registra entre 1 y ${MAX_CLASSES} clases.`)
  for (const [index, item] of report.classes.entries()) {
    const label = `Clase ${index + 1}: `
    if (!validDate(item.date)) throw new Error(label + 'revisa la fecha.')
    if (!item.concept?.trim() || !item.career?.trim()) throw new Error(label + 'completa el concepto y la carrera.')
    try { if (classMinutes(item) === 0) throw new Error('La duración debe ser mayor que cero.') } catch (error) { throw new Error(label + error.message) }
    if (String(item.rate).trim() === '' || !Number.isFinite(Number(item.rate)) || Number(item.rate) < 0) throw new Error(label + 'revisa el valor por hora.')
    if (!validUrl(item.url)) throw new Error(label + 'agrega un enlace completo http o https para la evidencia.')
    for (const key of ['concept', 'career', 'observations']) if (String(item[key] || '').length > 1500) throw new Error(label + 'el texto es demasiado largo (máximo 1500 caracteres por campo).')
  }
  return report
}

export function totalMinutes(report) {
  return report.classes.reduce((total, item) => total + classMinutes(item), 0)
}

export function excelDate(value) {
  return (Date.parse(`${value}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000
}

export function reportFilename(report) {
  return `Informe_clases_${report.classes[0]?.date?.slice(0, 7) || 'borrador'}`
}
