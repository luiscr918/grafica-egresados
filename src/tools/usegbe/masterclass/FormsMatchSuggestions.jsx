export default function FormsMatchSuggestions({ person, people, registrations, onConfirm }) {
  if (person.registration) return <>
    <small>Vínculo: {person.matchMethod || 'Forms guardado'}</small>
    {person.registration.affiliation && <small>{person.registration.affiliation}</small>}
  </>
  if (person.snapshot || !person.originalTeams || ['organizer', 'speaker'].includes(person.role)) return null
  const used = new Set(people.filter((p) => p.id !== person.id && p.originalTeams).map((p) => p.registration?.id).filter(Boolean))
  const candidates = registrations.filter((r) => person.candidateIds?.includes(r.id) && !used.has(r.id))
  if (!candidates.length) return null
  return <div className="message cert-warning">
    <small><strong>Posible Forms encontrado · confirmar vínculo</strong></small>
    {candidates.map((registration) => <div key={registration.id}>
      <small>{registration.name} · {registration.emails.join(' / ') || 'sin correo'}</small>
      <button type="button" className="cert-text-button" onClick={() => onConfirm(person, registration)}>Vincular Forms de {registration.name}</button>
    </div>)}
  </div>
}
