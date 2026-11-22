export function buildDraft(row, subject, body, name, contentBytes) {
  return {
    subject: (row.subject ?? subject).trim(),
    body: { contentType: 'Text', content: row.body ?? body },
    toRecipients: [{ emailAddress: { address: row.email } }],
    attachments: [{
      '@odata.type': '#microsoft.graph.fileAttachment',
      name,
      contentType: 'application/pdf',
      contentBytes,
    }],
  }
}

export async function pdfBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let index = 0; index < bytes.length; index += 32768) {
    text += String.fromCharCode(...bytes.subarray(index, index + 32768))
  }
  return btoa(text)
}

// Un solo POST con adjunto: no deja borradores parciales si falla la carga del PDF.
// Nunca reintenta automáticamente un POST cuyo resultado podría ser incierto.
export async function createDraft(token, payload, fetcher = fetch) {
  const body = JSON.stringify(payload)
  if (new TextEncoder().encode(body).length > 4000000) throw new Error('El correo y su PDF superan el tamaño admitido para esta versión.')
  let response
  try {
    response = await fetcher('https://graph.microsoft.com/v1.0/me/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(90000),
    })
  } catch {
    throw Object.assign(new Error('No se pudo confirmar el resultado. Revisa Borradores en Outlook antes de permitir otro intento.'), { uncertain: true, stopBatch: true })
  }
  let result
  try { result = await response.json() } catch { result = null }
  if (!response.ok) {
    const messages = {
      401: 'La autorización expiró. Renueva el acceso antes de continuar.',
      403: 'Microsoft denegó el acceso al buzón. Revisa el permiso delegado Mail.ReadWrite y la autorización de la institución.',
      413: 'El correo supera el tamaño admitido por Microsoft.',
      429: `Microsoft limitó las solicitudes. Espera ${response.headers.get('Retry-After') || 'unos'} segundos antes de continuar.`,
    }
    throw Object.assign(new Error(messages[response.status] || result?.error?.message || `Error de Microsoft (${response.status}).`), {
      uncertain: response.status >= 500 || response.status === 408,
      stopBatch: [401, 403, 429].includes(response.status) || response.status >= 500 || response.status === 408,
    })
  }
  if (!result?.id) throw Object.assign(new Error('Microsoft respondió sin el identificador. Revisa Borradores antes de reintentar.'), { uncertain: true, stopBatch: true })
  return { id: result.id, webLink: safeOutlookLink(result.webLink) }
}

export function safeOutlookLink(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && ['outlook.office.com', 'outlook.office365.com', 'outlook.live.com'].includes(url.hostname) ? url.href : ''
  } catch { return '' }
}
