export const MAX_PDF_BYTES = 2900000
export const MAX_EXCEL_BYTES = 10 * 1024 * 1024
export const MAX_RECIPIENTS = 500
export const DEFAULT_SUBJECT = 'Entrega de certificado de participación'
export const DEFAULT_BODY = 'Estimado/a participante:\n\nAdjunto encontrará su certificado de participación.\n\nGracias por acompañarnos.\n\nSaludos cordiales.'

export function validEmail(value) {
  return /^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(value) && value.length <= 254
}

// Solo lee la columna escogida; nunca interpreta otras columnas como destinatarios.
export function parseEmailRows(matrix, column = 0, hasHeader = true) {
  const seen = new Set()
  const emails = []
  const invalid = []
  let duplicates = 0
  matrix.slice(hasHeader ? 1 : 0).forEach((cells, index) => {
    const email = String(cells[column] ?? '').trim()
    if (!email) return
    if (!validEmail(email)) {
      invalid.push({ row: index + (hasHeader ? 2 : 1), value: email })
      return
    }
    const key = email.toLowerCase()
    if (seen.has(key)) { duplicates++; return }
    seen.add(key)
    emails.push(email)
  })
  return { emails, invalid, duplicates }
}

export function fileKey(file) {
  return JSON.stringify([file.name, file.size, file.lastModified])
}

export function lockedRow(row) {
  return ['created', 'creating', 'unknown'].includes(row.status)
}

export function rowProblem(row, rows, files, subject, body) {
  if (!validEmail(row.email)) return 'Correo no válido.'
  if (rows.some((other) => other.id !== row.id && other.email.toLowerCase() === row.email.toLowerCase())) return 'Correo repetido.'
  if (!row.fileKey || !files.has(row.fileKey)) return 'Asigna o vuelve a cargar su PDF.'
  if (rows.some((other) => other.id !== row.id && other.fileKey === row.fileKey)) return 'Este PDF ya está asignado a otro correo.'
  if (!(row.subject ?? subject).trim()) return 'Falta el asunto.'
  if (!(row.body ?? body).trim()) return 'Falta el mensaje.'
  if ((row.subject ?? subject).length > 255) return 'El asunto supera 255 caracteres.'
  if ((row.body ?? body).length > 20000) return 'El mensaje supera 20 000 caracteres.'
  return ''
}

export async function checkPdf(file) {
  if (!/\.pdf$/i.test(file.name)) throw new Error(`${file.name}: solo se admiten PDF.`)
  if (!file.size || file.size > MAX_PDF_BYTES) throw new Error(`${file.name}: el PDF debe pesar como máximo 2,9 MB.`)
  const header = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer())
  if (header !== '%PDF-') throw new Error(`${file.name}: el contenido no parece un PDF válido.`)
}

export function restoreWorkspace(raw) {
  if (!raw) return null
  const data = JSON.parse(raw)
  if (data.version !== 1 || !Array.isArray(data.rows) || data.rows.length > MAX_RECIPIENTS) throw new Error('El lote guardado no es compatible.')
  const ids = new Set()
  for (const row of data.rows) {
    if (!row || typeof row.id !== 'string' || ids.has(row.id) || typeof row.email !== 'string' || typeof row.fileKey !== 'string' || typeof row.fileName !== 'string' || !['pending', 'creating', 'created', 'error', 'unknown'].includes(row.status)) throw new Error('El lote guardado contiene filas no válidas.')
    if ((row.subject != null && typeof row.subject !== 'string') || (row.body != null && typeof row.body !== 'string')) throw new Error('El mensaje guardado no es válido.')
    ids.add(row.id)
  }
  return {
    subject: typeof data.subject === 'string' ? data.subject : DEFAULT_SUBJECT,
    body: typeof data.body === 'string' ? data.body : DEFAULT_BODY,
    rows: data.rows.map((row) => ({
      ...row,
      status: row.status === 'creating' ? 'unknown' : row.status,
      error: row.status === 'creating' ? 'La página se cerró durante la creación. Revisa Borradores antes de reintentar.' : row.error,
    })),
  }
}
