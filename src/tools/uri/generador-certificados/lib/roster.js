import { clean, emailKey, nameKey, normalize, proposeName } from './model.js'
import { possibleRegistrations } from './importFiles.js'

export function organizerPerson(name) {
  return { id: 'organizer', certificateName: name, nameConfirmed: true, role: 'organizer', include: true, registration: null, sessions: [], originalTeams: '', originalForm: '', notes: '', consentReviewed: false }
}

export function buildRoster(forms, teams, organizerName, { matchUniqueNames = false } = {}) {
  const registrations = forms?.registrations || [], used = new Set()
  const attendees = teams?.people || []
  const emailMatchesFor = (person) => registrations.filter((r) => r.emails.some((e) => person.emails.includes(emailKey(e))))
  const emailMatchesByPerson = new Map(attendees.map((p) => [p, emailMatchesFor(p)]))
  const matchesFullName = (person, registration) => {
    const key = nameKey(person.name)
    return key.split(' ').length >= 3 && (registration.names || [registration.name]).some((name) => nameKey(name) === key)
  }
  const organizer = organizerPerson(organizerName)
  const people = []
  for (const person of attendees) {
    if (nameKey(person.name) === nameKey(organizerName) || person.emails.includes('mortegaf@itsqmet.edu.ec')) {
      organizer.sessions.push(...person.sessions)
      organizer.reportedSeconds = (organizer.reportedSeconds || 0) + person.reportedSeconds
      organizer.originalTeams = person.name
      organizer.incomplete = person.incomplete || false
      continue
    }
    const emailMatches = emailMatchesByPerson.get(person)
    let registration = emailMatches.length === 1 && !used.has(emailMatches[0].id) ? emailMatches[0] : null
    let matchMethod = registration ? 'Correo exacto' : ''
    if (!registration && !emailMatches.length && matchUniqueNames) {
      const matches = registrations.filter((r) => matchesFullName(person, r))
      const candidate = matches.length === 1 ? matches[0] : null
      // No asignar homónimos ni robar un Forms que corresponde por correo a otro
      // asistente, independientemente del orden en el CSV.
      if (candidate && !used.has(candidate.id)
        && attendees.filter((other) => matchesFullName(other, candidate)).length === 1
        && !attendees.some((other) => other !== person && emailMatchesByPerson.get(other).some((r) => r.id === candidate.id))) {
        registration = candidate
        matchMethod = 'Nombre completo único'
      }
    }
    if (registration) used.add(registration.id)
    people.push({
      id: person.id, certificateName: proposeName(registration?.name, person.name), nameConfirmed: false,
      role: /moderador|presenter/.test(normalize(person.teamsRole)) ? 'review' : 'participant',
      include: true, registration, sessions: person.sessions, reportedSeconds: person.reportedSeconds, incomplete: Boolean(person.incomplete),
      originalTeams: person.name, originalForm: registration?.name || '', teamsRole: person.teamsRole,
      matchMethod, candidateIds: possibleRegistrations(person, registrations),
      notes: '', consentReviewed: false,
    })
  }
  for (const registration of registrations) if (!used.has(registration.id)) people.push({
    id: registration.id, certificateName: proposeName(registration.name), nameConfirmed: false,
    role: 'participant', include: true, registration, sessions: [], originalTeams: '', originalForm: registration.name,
    matchMethod: 'Solo inscripción', candidateIds: [], notes: '', consentReviewed: false,
  })
  return [organizer, ...people]
}

export function linkRegistration(people, personId, registration) {
  const previous = people.find((p) => p.id === personId)?.registration
  const owner = people.find((p) => p.id !== personId && p.registration?.id === registration?.id)
  if (owner?.originalTeams) throw new Error('Esta inscripción ya está vinculada a otra asistencia. Si son la misma persona, fusiona primero sus registros.')
  const linked = people.filter((p) => !registration || p.id === personId || p.id !== owner?.id).map((p) => p.id !== personId ? p : {
    ...p, registration, email: registration?.emails[0] || '', originalForm: registration?.name || '', matchMethod: registration ? 'Vínculo manual confirmado' : '',
    certificateName: registration ? proposeName(registration.name, p.originalTeams) : p.certificateName,
    nameConfirmed: false, consentReviewed: false,
  })
  if (previous && previous.id !== registration?.id && !linked.some((p) => p.registration?.id === previous.id)) {
    linked.push({ ...organizerPerson(proposeName(previous.name)), id: previous.id, role: 'participant', nameConfirmed: false, registration: previous, originalForm: previous.name, matchMethod: 'Solo inscripción' })
  }
  return linked
}

export function mergePeople(people, targetId, sourceId) {
  const target = people.find((p) => p.id === targetId), source = people.find((p) => p.id === sourceId)
  if (!target || !source || targetId === sourceId || target.snapshot || source.snapshot) throw new Error('Selecciona dos registros importados distintos para fusionar.')
  if (source.id === 'organizer' && target.id !== 'organizer') throw new Error('Para unir asistencia a la organizadora, abre su registro y selecciónala como destino.')
  if (target.registration && source.registration && target.registration.id !== source.registration.id) throw new Error('Los registros tienen inscripciones distintas. Desvincula primero la inscripción incorrecta.')
  const registration = target.registration || source.registration
  return people.filter((p) => p.id !== sourceId).map((p) => p.id !== targetId ? p : {
    ...p, registration, email: target.email ?? source.email ?? registration?.emails[0] ?? '', originalForm: registration?.name || '',
    originalTeams: [target.originalTeams, source.originalTeams].filter(Boolean).join(' / '),
    sessions: [...target.sessions, ...source.sessions], incomplete: Boolean(target.incomplete || source.incomplete),
    reportedSeconds: (target.reportedSeconds || 0) + (source.reportedSeconds || 0),
    matchMethod: 'Asistencias fusionadas manualmente', notes: [clean(target.notes), clean(source.notes)].filter(Boolean).join(' · '),
    consentReviewed: false,
  })
}

export function addPerson(role = 'speaker') {
  return { ...organizerPerson(''), id: `manual-${crypto.randomUUID()}`, nameConfirmed: false, role }
}
