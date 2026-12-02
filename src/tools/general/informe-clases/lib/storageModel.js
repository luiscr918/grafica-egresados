import { newClass, newReport, totalMinutes, validateReport } from './model.js'

const fields = ['period', 'teacher', 'evidenceTeacher', 'identity', 'qualification', 'subjects']
const classFields = ['date', 'concept', 'career', 'hours', 'minutes', 'rate', 'observations', 'url']

export function reportSnapshot(report) {
  if (!report || !Array.isArray(report.classes)) throw new Error('El informe guardado no contiene una lista de clases válida.')
  const copy = newReport()
  for (const field of fields) copy[field] = String(report[field] ?? '')
  copy.classes = report.classes.map((item) => {
    const entry = newClass()
    if (typeof item.id === 'string' && item.id) entry.id = item.id
    for (const field of classFields) entry[field] = String(item[field] ?? '')
    return entry
  })
  validateReport(copy)
  return copy
}

export function createClassReportPayload(title, report) {
  const name = String(title || '').trim()
  if (!name || name.length > 180) throw new Error('Escribe un nombre para el informe (máximo 180 caracteres).')
  const snapshot = reportSnapshot(report)
  const payload = { schemaVersion: 1, kind: 'class-report', title: name, report: snapshot, totalMinutes: totalMinutes(snapshot) }
  if (new TextEncoder().encode(JSON.stringify(payload)).length > 850000) throw new Error('El informe supera el tamaño permitido para guardar. Reduce los textos o divide las clases en varios informes.')
  return payload
}

export function restoreClassReport(entry) {
  if (entry?.schemaVersion !== 1 || entry?.kind !== 'class-report') throw new Error('Este informe tiene un formato de respaldo no compatible.')
  return { title: String(entry.title || ''), report: reportSnapshot(entry.report) }
}
