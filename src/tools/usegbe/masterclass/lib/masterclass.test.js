import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import JSZip from 'jszip'
import XLSX from 'xlsx'
import { blankMasterclass, createMasterclassBackup, HEADERS, masterclassPeople, masterclassRows, ORGANIZER } from './model.js'
import { generateMasterclassExcel } from './exportExcel.js'
import { civilTime, evaluatedRoster, YESENIA_EMAIL } from '../../../uri/generador-certificados/lib/model.js'
import { formTable, parseForms, parseTeams, readSheets } from '../../../uri/generador-certificados/lib/importFiles.js'
import { buildRoster, linkRegistration, organizerPerson } from '../../../uri/generador-certificados/lib/roster.js'

const root = new URL('../../../../../', import.meta.url)
const template = await readFile(new URL('public/masterclass/datos-template.xlsx', root))
const event = { ...blankMasterclass(), title: 'Redes & diagnóstico <2026> $&', badge: 'Pro en redes', career: 'TELECOMUNICACIONES', period: 'OCTUBRE 2026 - MARZO 2027', date: '2026-11-13', startTime: '15:00:00', endTime: '16:00:00', windowConfirmed: true }
const start = civilTime(event.date, event.startTime)
function person(id, seconds = 3600) {
  return { ...organizerPerson(`Persona ${id} Pérez`), id, role: 'participant', registration: { id: `forms-${id}`, name: `Pérez Persona ${id}`, emails: [`${id}@example.org`], consentIssue: false }, sessions: [{ start, end: start + seconds }] }
}

test('Forms real: selecciona la pregunta con correos, no la columna anonymous; pregunta variable irrelevante', { skip: !existsSync(new URL('registro_forms.xlsx', root)) }, async () => {
  const file = await readFile(new URL('registro_forms.xlsx', root))
  const rows = readSheets(file, 'registro_forms.xlsx')[0].rows
  const table = formTable(rows)
  assert.equal(table.mapping.personalEmail, 10)
  assert.equal(table.mapping.identity, 8)
  assert.equal(table.mapping.institution, 13)
  const parsed = parseForms(table)
  assert.equal(parsed.registrations.length, 10)
  assert.ok(parsed.registrations.every((p) => p.emails.length && !p.emails.includes('anonymous')))
  const altered = rows.map((row) => [...row]); altered[0][16] = '¿Otra pregunta específica para esta masterclass?'
  assert.deepEqual(parseForms(formTable(altered)), parsed)
  const email = parsed.registrations[0].emails[0]
  const teams = parseTeams([['Nombre', 'Hora de entrada', 'Hora de salida', 'Correo electrónico', 'Rol'], ['Nombre en Teams', '11/13/2026 15:00:00', '11/13/2026 16:00:00', email, 'Asistente']])
  const roster = buildRoster(parsed, teams, ORGANIZER)
  assert.equal(roster.find((p) => p.originalTeams === 'Nombre en Teams').registration.emails[0], email)
})

test('Teams y Forms reales: nombres completos enlazados y José abreviado propuesto sin inventar correo', { skip: !existsSync(new URL('registro_teams.csv', root)) || !existsSync(new URL('registro_forms.xlsx', root)) }, async () => {
  const forms = parseForms(formTable(readSheets(await readFile(new URL('registro_forms.xlsx', root)), 'registro_forms.xlsx')[0].rows))
  const teams = parseTeams(readSheets(await readFile(new URL('registro_teams.csv', root)), 'registro_teams.csv')[0].rows)
  const originalMode = buildRoster(forms, teams, ORGANIZER)
  assert.equal(originalMode.filter((p) => p.originalTeams && p.registration).length, 0, 'reproduce el cruce anterior solo por correo')
  let roster = buildRoster(forms, teams, ORGANIZER, { matchUniqueNames: true })
  assert.equal(roster.length, 15)
  const linked = roster.filter((p) => p.matchMethod === 'Nombre completo único')
  assert.equal(linked.length, 3)
  assert.deepEqual(linked.map((p) => p.registration.emails[0]).sort(), ['veintimilladayana19@gmail.com', 'edialex1999@gmail.com', 'katy2822orna@gmail.com'].sort())
  assert.ok(linked.every((p) => !p.nameConfirmed), 'vincular no sustituye revisión del nombre')
  const jose = roster.find((p) => p.originalTeams === 'Jose Pruna')
  const registration = forms.registrations.find((r) => r.name === 'Álvarez Pruna Juan José')
  assert.equal(jose.registration, null)
  assert.deepEqual(jose.candidateIds, [registration.id])
  const before = jose.sessions
  roster = linkRegistration(roster, jose.id, registration)
  assert.equal(roster.length, 14, 'el vínculo retira la fila de solo Forms sin duplicar persona')
  const confirmed = roster.find((p) => p.id === jose.id)
  assert.equal(confirmed.email, 'jospruna93@gmail.com')
  assert.equal(confirmed.certificateName, 'Juan José Álvarez Pruna')
  assert.deepEqual(confirmed.sessions, before)
  assert.equal(confirmed.nameConfirmed, false)
  const actualEvent = { ...event, ...teams.suggestion, windowConfirmed: true }
  const reviewed = roster.map((p) => ({ ...p, nameConfirmed: true }))
  const result = evaluatedRoster(reviewed, actualEvent).find((p) => p.id === jose.id)
  assert.equal(result.evaluation.seconds, 3196)
  assert.equal(result.evaluation.eligible, true)
  assert.ok(masterclassRows(actualEvent, reviewed).some((r) => r[8] === 'jospruna93@gmail.com' && r[11] === 'Juan José Álvarez Pruna'))
})

test('nombre completo exige unicidad en ambos archivos; correo tiene prioridad independientemente del orden', () => {
  const registration = { id: 'f1', name: 'Pérez López María José', names: ['Pérez López María José'], emails: ['personal@example.org'] }
  const forms = { registrations: [registration] }
  const attendee = (id, name = 'María José Pérez López', email = 'institutional@example.org') => ({ id, name, emails: email ? [email] : [], sessions: [], reportedSeconds: 0, teamsRole: 'Asistente' })
  const rosterFor = (registrations, attendees) => buildRoster({ registrations }, { people: attendees }, ORGANIZER, { matchUniqueNames: true })
  assert.equal(rosterFor([registration], [attendee('a')]).find((p) => p.id === 'a').registration.id, 'f1')
  assert.equal(rosterFor([registration, { ...registration, id: 'f2', emails: ['other@example.org'] }], [attendee('a')]).filter((p) => p.originalTeams && p.registration).length, 0, 'dos Forms homónimos requieren revisión')
  assert.equal(rosterFor([registration], [attendee('a'), attendee('b', undefined, 'b@example.org')]).filter((p) => p.originalTeams && p.registration).length, 0, 'dos asistentes homónimos requieren revisión')
  for (const attendees of [[attendee('a'), attendee('b', 'Nombre Distinto', 'personal@example.org')], [attendee('b', 'Nombre Distinto', 'personal@example.org'), attendee('a')]]) {
    const roster = rosterFor([registration], attendees)
    assert.equal(roster.find((p) => p.id === 'a').registration, null)
    assert.equal(roster.find((p) => p.id === 'b').registration.id, 'f1')
  }
  assert.equal(rosterFor([registration], [attendee('a', 'José Pérez', '')]).find((p) => p.id === 'a').registration, null, 'nombre parcial solo se sugiere')
  assert.equal(buildRoster(forms, { people: [attendee('a')] }, ORGANIZER).find((p) => p.id === 'a').registration, null, 'certificados conserva su política previa')
})

test('aprobación reutiliza asistencia, tolerancia, exclusión y exención; correo sale de Forms', () => {
  const good = person('apto', 2880), tolerance = person('tolerancia', 2820), short = person('insuficiente', 2819)
  const excluded = { ...person('excluido'), include: false }
  const pending = { ...person('pendiente'), nameConfirmed: false }
  const speaker = { ...person('ponente', 1), role: 'speaker' }
  const rows = masterclassRows(event, [good, tolerance, short, excluded, pending, speaker])
  assert.deepEqual(rows.map((r) => r[8]), [YESENIA_EMAIL, 'apto@example.org', 'tolerancia@example.org', 'ponente@example.org'])
  assert.deepEqual(rows.map((r) => r[3]), ['40', '3', '3', '40'])
  assert.ok(rows.every((r) => [0, 6, 7, 10].every((c) => r[c] === '-') && r[1] === 'MASTER CLASS'))
  assert.equal(rows[0][5], 46339)
  assert.equal(masterclassRows(event, [{ ...good, email: 'corregido@example.org', hours: 5 }])[1][8], 'corregido@example.org')
  assert.equal(masterclassRows(event, [{ ...good, hours: 5 }])[1][3], '5')
})

test('organizadora siempre fija y sin duplicado si también llena Forms', () => {
  const duplicate = { ...person('otra'), certificateName: 'Ortega Flores Magali Yesenia', registration: { id: 'yesenia', name: ORGANIZER, emails: [YESENIA_EMAIL] } }
  const people = masterclassPeople([{ ...organizerPerson('Cambiar'), role: 'excluded', include: false, nameConfirmed: false, hours: 7 }, duplicate])
  assert.equal(people.length, 1)
  assert.equal(people[0].certificateName, ORGANIZER)
  assert.equal(masterclassRows(event, people)[0][3], '40')
})

test('exportación exige datos comunes, fecha válida, correo y horas; respaldo admite revisión incompleta', () => {
  assert.throws(() => masterclassRows({ ...event, badge: '' }, []), /Insignia/)
  assert.throws(() => masterclassRows({ ...event, date: '2026-02-30' }, []), /fecha válida/)
  assert.throws(() => masterclassRows(event, [{ ...person('sin'), email: '' }]), /correo válido/)
  assert.throws(() => masterclassRows(event, [{ ...person('sin'), hours: '' }]), /horas/)
  assert.throws(() => createMasterclassBackup(event, [{ ...person('mal'), email: 'no' }]), /correo/)
  assert.equal(createMasterclassBackup({ ...blankMasterclass(), title: 'En revisión' }, [person('p')]).recipients.length, 2)
})

test('respaldo conserva todos los resultados, evidencia y decisiones; reapertura permite regenerar', () => {
  const people = [person('apto'), person('insuficiente', 600), { ...person('sinforms'), registration: null }, { ...person('excluido'), include: false }, { ...person('nombre'), nameConfirmed: false }]
  const backup = JSON.parse(JSON.stringify(createMasterclassBackup(event, people)))
  assert.equal(backup.kind, 'masterclass')
  assert.equal(backup.recipients.length, 6)
  assert.deepEqual(backup.recipients.map((p) => p.decision.status), ['aplica', 'aplica', 'no aplica', 'pendiente', 'no aplica', 'pendiente'])
  assert.equal(backup.recipients[2].decision.minimumSeconds, 2820)
  assert.equal(backup.recipients[2].decision.seconds, 600)
  assert.ok(backup.recipients.every((p) => !('sessions' in p) && !('evaluation' in p)))
  assert.deepEqual(masterclassRows(backup.event, backup.recipients), masterclassRows(event, people))
  const reopened = evaluatedRoster(backup.recipients, backup.event)
  assert.deepEqual(reopened.map((p) => p.evaluation), backup.recipients.map((p) => ({ ...p.snapshot, policyKey: undefined })).map(({ policyKey, ...evaluation }) => evaluation))
  const changed = { ...event, tolerance: 10 }
  const stale = createMasterclassBackup(changed, backup.recipients)
  assert.equal(stale.recipients[1].decision.code, 'review')
  assert.equal(evaluatedRoster(stale.recipients, changed)[1].evaluation.eligible, false, 'volver a guardar no valida una política sin originales')
})

test('XLSX conserva plantilla, estilos, columnas y partes intactas; 22 filas y caracteres especiales', async () => {
  const bytes = await generateMasterclassExcel(template, event, Array.from({ length: 21 }, (_, i) => person(`p${i}`)))
  const book = XLSX.read(bytes, { cellStyles: true, cellNF: true })
  assert.deepEqual(book.SheetNames, ['Hoja1'])
  const rows = XLSX.utils.sheet_to_json(book.Sheets.Hoja1, { header: 1, defval: '' })
  assert.deepEqual(rows[0], HEADERS)
  assert.equal(rows.length, 23)
  assert.equal(book.Sheets.Hoja1['!ref'], 'A1:M23')
  assert.equal(book.Sheets.Hoja1.F2.t, 'n')
  assert.equal(book.Sheets.Hoja1.F2.z, 'm/d/yy')
  assert.equal(book.Sheets.Hoja1.F2.v, 46339)
  assert.equal(book.Sheets.Hoja1.E2.v, event.title)
  assert.equal(book.Sheets.Hoja1.I23.l.Target, 'mailto:p20@example.org')
  const before = await JSZip.loadAsync(template), after = await JSZip.loadAsync(bytes)
  for (const name of Object.keys(before.files).filter((n) => !n.endsWith('/') && !['xl/worksheets/sheet1.xml', 'xl/worksheets/_rels/sheet1.xml.rels'].includes(n))) {
    assert.deepEqual(await after.file(name).async('uint8array'), await before.file(name).async('uint8array'), name)
  }
  const original = XLSX.read(template, { cellStyles: true })
  assert.deepEqual(book.Sheets.Hoja1['!cols'], original.Sheets.Hoja1['!cols'])
  const source = await before.file('xl/worksheets/sheet1.xml').async('string'), final = await after.file('xl/worksheets/sheet1.xml').async('string')
  assert.equal(final.match(/<row r="1".*?<\/row>/)[0], source.match(/<row r="1".*?<\/row>/)[0])
  assert.ok(!final.includes('<f>'), 'nunca interpretar los textos como fórmulas')
})

test('plantilla pública no contiene participantes históricos y conserva estilos originales byte por byte', { skip: !existsSync(new URL('Datos_vehiculo.xlsx', root)) }, async () => {
  const original = await JSZip.loadAsync(await readFile(new URL('Datos_vehiculo.xlsx', root)))
  const derived = await JSZip.loadAsync(template)
  for (const name of ['xl/styles.xml', 'xl/theme/theme1.xml', 'xl/printerSettings/printerSettings1.bin']) assert.deepEqual(await original.file(name).async('uint8array'), await derived.file(name).async('uint8array'))
  const strings = await derived.file('xl/sharedStrings.xml').async('string')
  assert.equal((strings.match(/<si>/g) || []).length, 13)
  assert.ok(!strings.includes('@') && !strings.includes('Magali') && !strings.includes('Bryan'))
  const originalSheet = await original.file('xl/worksheets/sheet1.xml').async('string'), finalSheet = await derived.file('xl/worksheets/sheet1.xml').async('string')
  assert.equal(originalSheet.match(/<cols>.*?<\/cols>/)[0], finalSheet.match(/<cols>.*?<\/cols>/)[0])
})
