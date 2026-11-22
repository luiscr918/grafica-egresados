import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_BODY, DEFAULT_SUBJECT, MAX_PDF_BYTES, checkPdf, fileKey, parseEmailRows, restoreWorkspace, rowProblem } from './model.js'
import { buildDraft, createDraft, pdfBase64, safeOutlookLink } from './graph.js'

const makeRow = (id, email, key = '') => ({ id, email, fileKey: key, fileName: key ? 'certificado.pdf' : '', status: 'pending' })

test('importa solo la columna elegida, conserva filas y deduplica sin distinguir mayúsculas', () => {
  const result = parseEmailRows([['Nombre', 'Correo'], ['Ana', ' ANA@example.org '], [], ['Ana', 'ana@EXAMPLE.org'], ['Luis', 'luis@example.org;otro@example.org'], ['Eva', 'eva@example.org']], 1)
  assert.deepEqual(result, { emails: ['ANA@example.org', 'eva@example.org'], duplicates: 1, invalid: [{ row: 5, value: 'luis@example.org;otro@example.org' }] })
  assert.deepEqual(parseEmailRows([['ana@example.org'], ['luis@example.org']], 0, false).emails, ['ana@example.org', 'luis@example.org'])
})

test('bloquea correos o PDF duplicados, archivos ausentes y mensajes individuales vacíos', () => {
  const row = makeRow('a', 'ana@example.org', 'pdf-a')
  const files = new Map([['pdf-a', {}]])
  const problem = (rows, current = row) => rowProblem(current, rows, files, DEFAULT_SUBJECT, DEFAULT_BODY)
  assert.equal(problem([row]), '')
  assert.match(problem([row, makeRow('b', 'ANA@example.org')]), /Correo repetido/)
  assert.match(problem([row, makeRow('b', 'luis@example.org', 'pdf-a')]), /asignado a otro/)
  assert.match(rowProblem(row, [row], new Map(), DEFAULT_SUBJECT, DEFAULT_BODY), /vuelve a cargar/)
  assert.match(problem([row], { ...row, body: '' }), /Falta el mensaje/)
  assert.match(problem([row], { ...row, subject: 'x'.repeat(256) }), /255/)
})

test('valida PDF, tamaño y base64 sin cambiar los bytes', async () => {
  const file = new File(['%PDF-1.7\n\x00\xff'], 'certificado.pdf', { lastModified: 123 })
  await checkPdf(file)
  assert.equal(fileKey(file), fileKey(new File([await file.arrayBuffer()], 'certificado.pdf', { lastModified: 123 })))
  assert.deepEqual(Buffer.from(await pdfBase64(file), 'base64'), Buffer.from(await file.arrayBuffer()))
  await assert.rejects(checkPdf(new File(['no pdf'], 'falso.pdf')), /no parece un PDF/)
  await assert.rejects(checkPdf(new File(['%PDF-'], 'archivo.txt')), /solo se admiten PDF/)
  await assert.rejects(checkPdf(new File([new Uint8Array(MAX_PDF_BYTES + 1)], 'grande.pdf')), /2,9 MB/)
})

test('restaurar una operación interrumpida exige comprobación y conserva los creados', () => {
  const rows = [{ ...makeRow('a', 'ana@example.org'), status: 'creating' }, { ...makeRow('b', 'luis@example.org'), status: 'created', draftId: 'remote-id' }]
  const restored = restoreWorkspace(JSON.stringify({ version: 1, rows, subject: 'Asunto', body: 'Texto' }))
  assert.equal(restored.rows[0].status, 'unknown')
  assert.match(restored.rows[0].error, /Revisa Borradores/)
  assert.equal(restored.rows[1].status, 'created')
  assert.equal(restored.rows[1].draftId, 'remote-id')
  assert.throws(() => restoreWorkspace(JSON.stringify({ version: 1, rows: [rows[0], rows[0]] })), /no válidas/)
})

test('crea un borrador atómico de texto, un destinatario y su PDF, sin invocar envío', async () => {
  const payload = buildDraft({ email: 'ana@example.org', body: '<b>Texto literal</b>\nSaludos' }, 'Asunto común', 'Común', 'ana.pdf', 'JVBERi0=')
  let requests = 0
  const result = await createDraft('token-de-prueba', payload, async (url, options) => {
    requests++
    assert.equal(url, 'https://graph.microsoft.com/v1.0/me/messages')
    assert.equal(options.method, 'POST')
    const data = JSON.parse(options.body)
    assert.deepEqual(data.toRecipients, [{ emailAddress: { address: 'ana@example.org' } }])
    assert.equal(data.body.contentType, 'Text')
    assert.equal(data.body.content, '<b>Texto literal</b>\nSaludos')
    assert.equal(data.attachments.length, 1)
    assert.equal(data.attachments[0].name, 'ana.pdf')
    return Response.json({ id: 'draft-1', webLink: 'https://outlook.office.com/mail/id/1' }, { status: 201 })
  })
  assert.equal(requests, 1)
  assert.equal(result.id, 'draft-1')
})

test('no reintenta errores ambiguos y detiene por límites o permisos', async () => {
  let requests = 0
  await assert.rejects(createDraft('token', {}, async () => { requests++; throw new Error('network') }), (error) => error.uncertain && error.stopBatch)
  assert.equal(requests, 1)
  for (const status of [401, 403, 429, 500, 408]) {
    await assert.rejects(createDraft('token', {}, async () => Response.json({ error: {} }, { status, headers: { 'Retry-After': '20' } })), (error) => error.stopBatch && Boolean(error.uncertain) === (status >= 500 || status === 408))
  }
  await assert.rejects(createDraft('token', {}, async () => Response.json({}, { status: 201 })), (error) => error.uncertain)
})

test('solo permite enlaces HTTPS de Outlook y rechaza payloads que superan el límite', async () => {
  assert.equal(safeOutlookLink('javascript:alert(1)'), '')
  assert.equal(safeOutlookLink('https://outlook.office.com.ejemplo.org/mail'), '')
  assert.equal(safeOutlookLink('http://outlook.office.com/mail'), '')
  assert.equal(safeOutlookLink('https://outlook.office.com/mail'), 'https://outlook.office.com/mail')
  await assert.rejects(createDraft('token', { body: 'x'.repeat(4000000) }, () => { throw new Error('No debe llamar a red') }), /tamaño admitido/)
})
