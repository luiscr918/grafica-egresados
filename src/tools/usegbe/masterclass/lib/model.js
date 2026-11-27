import { blankEvent, civilTime, clean, evaluatedRoster, nameKey, policyKey, recipientEmail, validRecipientEmail, windowOf, YESENIA_EMAIL } from '../../../uri/generador-certificados/lib/model.js'
import { organizerPerson } from '../../../uri/generador-certificados/lib/roster.js'

export const ORGANIZER = 'Magali Yesenia Ortega Flores'
export const HEADERS = ['Numero_identificacion', 'Nombre Categoria', 'Nombre Insignia', 'Titulo Documento 1', 'Codigo Documento 1', 'Link Documento 1', 'Titulo Documento 2', 'Codigo Documento 2', 'Link Documento 2', 'Titulo Documento 3', 'Codigo Documento 3', 'Link Documento 3', 'Periodo']

export function blankMasterclass() {
  const { date, startTime, endTime, windowConfirmed, percentage, tolerance } = blankEvent()
  return { title: '', badge: '', career: '', period: '', date, startTime, endTime, windowConfirmed, percentage, tolerance, organizerName: ORGANIZER, hours: { organizer: 40, speaker: 40, participant: 3 } }
}

export function masterclassPeople(people) {
  const isOrganizer = (p) => p.id === 'organizer' || nameKey(p.certificateName) === nameKey(ORGANIZER) || p.registration?.emails?.includes(YESENIA_EMAIL)
  const original = people.find((p) => p.id === 'organizer') || organizerPerson(ORGANIZER)
  const registration = original.registration || people.find((p) => isOrganizer(p) && p.registration)?.registration || null
  const organizer = { ...original, registration, certificateName: ORGANIZER, role: 'organizer', include: true, nameConfirmed: true }
  return [organizer, ...people.filter((p) => !isOrganizer(p))]
}

export function personHours(person, event) {
  return person.id === 'organizer' ? 40 : person.hours ?? event.hours[person.role]
}

export function validateMasterclass(event) {
  for (const [key, label] of [['title', 'Código Documento 1 / tema'], ['badge', 'Nombre Insignia'], ['career', 'Título Documento 3 / carrera'], ['period', 'Período']]) {
    if (!clean(event[key])) throw new Error(`Completa ${label}.`)
  }
  if (!Number.isFinite(civilTime(event.date, '00:00'))) throw new Error('Completa una fecha válida en Link Documento 1.')
  for (const role of ['speaker', 'participant']) if (clean(event.hours[role]) === '' || !Number.isFinite(Number(event.hours[role])) || Number(event.hours[role]) <= 0) throw new Error('Las horas deben ser mayores que cero.')
}

export function masterclassRows(event, people) {
  validateMasterclass(event)
  const ready = evaluatedRoster(masterclassPeople(people), event).filter((p) => p.evaluation.eligible)
  return ready.map((person) => {
    const email = recipientEmail(person), hours = personHours(person, event)
    if (!email || !validRecipientEmail(email)) throw new Error(`Completa un correo válido de Forms para ${person.certificateName} en Revisión.`)
    if (clean(hours) === '' || !Number.isFinite(Number(hours)) || Number(hours) <= 0) throw new Error(`Revisa las horas de ${person.certificateName}.`)
    const excelDate = civilTime(event.date, '00:00') / 86400 + 25569
    return ['-', 'MASTER CLASS', event.badge, String(hours), event.title, excelDate, '-', '-', email, event.career, '-', person.certificateName, event.period]
  })
}

export function createMasterclassBackup(event, people) {
  if (!clean(event.title)) throw new Error('Escribe el tema de la masterclass para identificar el respaldo.')
  let policy = null
  try { policy = windowOf(event) } catch { /* Un respaldo también admite una revisión incompleta. */ }
  const roster = evaluatedRoster(masterclassPeople(people), event)
  const recipients = roster.map((p) => {
    const email = recipientEmail(p)
    if (!validRecipientEmail(email)) throw new Error(`Revisa el correo de ${p.certificateName}.`)
    return {
      id: p.id, certificateName: p.certificateName, nameConfirmed: Boolean(p.nameConfirmed), role: p.role, include: Boolean(p.include),
      email, notes: clean(p.notes), consentReviewed: Boolean(p.consentReviewed), incomplete: Boolean(p.incomplete),
      originalTeams: p.originalTeams || '', originalForm: p.originalForm || '', matchMethod: p.matchMethod || '',
      ...(p.hours !== undefined ? { hours: p.hours } : {}),
      registration: p.registration ? { id: p.registration.id, name: p.registration.name, emails: p.registration.emails, ...(p.registration.affiliation ? { affiliation: p.registration.affiliation } : {}), consentIssue: Boolean(p.registration.consentIssue) } : null,
      snapshot: { ...p.evaluation, policyKey: p.snapshot?.policyKey ?? policyKey(event) },
      decision: { ...p.evaluation, status: p.evaluation.eligible ? 'aplica' : ['excluded', 'attendance', 'absent'].includes(p.evaluation.code) ? 'no aplica' : 'pendiente', formsLinked: Boolean(p.registration), strictSeconds: policy?.strict ?? null, minimumSeconds: policy?.minimum ?? null },
    }
  })
  return { schemaVersion: 1, kind: 'masterclass', event: JSON.parse(JSON.stringify(event)), recipients }
}
