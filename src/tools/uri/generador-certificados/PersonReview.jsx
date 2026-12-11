import { useEffect, useRef, useState } from 'react'
import { Eye, Merge, RotateCw, X } from 'lucide-react'
import { clean, formatDuration, hasFixedEmail, recipientEmail, ROLE_LABELS, titleCase, validRecipientEmail } from './lib/model.js'

export default function PersonReview({ person, people, registrations, onChange, onLink, onMerge, onPreview, onClose, masterclass = false, hours }) {
  const [mergeId, setMergeId] = useState('')
  const [rotateCount, setRotateCount] = useState(2)
  const panelRef = useRef(null)
  const headingRef = useRef(null)
  useEffect(() => {
    const trigger = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    headingRef.current?.focus({ preventScroll: true })
    const keepFocus = (e) => {
      // Las confirmaciones y avisos existentes deben poder recibir el foco.
      if (!panelRef.current?.contains(e.target) && !e.target.closest('.swal2-container')) headingRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener('focusin', keepFocus)
    return () => {
      document.removeEventListener('focusin', keepFocus)
      document.body.style.overflow = previousOverflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  function handleKeyDown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
    if (e.key !== 'Tab') return
    const controls = [...panelRef.current.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter((node) => !node.matches(':disabled') && node.getClientRects().length)
    const first = controls[0], last = controls.at(-1)
    if (e.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) { e.preventDefault(); last?.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
  }
  const update = (key, value) => onChange({ ...person, [key]: value })
  const used = new Set(people.filter((p) => p.id !== person.id && p.originalTeams).map((p) => p.registration?.id).filter(Boolean))
  const originalOptions = [...new Set([person.originalForm, person.originalTeams].filter(Boolean))]
  return <div className="cert-review-backdrop" onKeyDown={handleKeyDown} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <section ref={panelRef} className="cert-review-panel" role="dialog" aria-modal="true" aria-labelledby="cert-review-title" aria-describedby="cert-review-description">
    <div className="cert-panel-heading cert-review-heading"><div><p className="eyebrow">Revisión individual</p><h3 id="cert-review-title" ref={headingRef} tabIndex={-1}>{person.certificateName || 'Persona sin nombre'}</h3><p id="cert-review-description">Revisa y ajusta los datos de esta persona.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar revisión"><X size={19} /></button></div>
    <div className="cert-review-body">
    <div className="cert-fields">
      <label className="cert-full">Correo para enviar el certificado<input type="email" value={recipientEmail(person)} readOnly={hasFixedEmail(person)} onChange={(e) => update('email', e.target.value)} placeholder="nombre@ejemplo.com" aria-invalid={!validRecipientEmail(recipientEmail(person))} />
        <span className="cert-help">{hasFixedEmail(person) ? 'Correo fijo de Yesenia Ortega.' : 'Se toma inicialmente de Forms. Puedes corregirlo o completarlo manualmente, también para ponentes. Guarda el evento para conservar el cambio.'}</span>
      </label>
      {!validRecipientEmail(recipientEmail(person)) && <p className="message message-error cert-full" role="alert">Escribe un correo válido o deja el campo vacío para completarlo después.</p>}
      {person.registration?.emails?.length > 0 && <p className="cert-help cert-full">Correos originales de Forms: {person.registration.emails.join(' / ')}. Editar el correo de envío conserva estos datos.</p>}
      {masterclass && <label className="cert-full">Titulo Documento 1 · Horas de esta persona<input type="number" min="0.5" step="0.5" value={person.hours ?? hours} readOnly={person.id === 'organizer'} onChange={(e) => update('hours', e.target.value)} /><span className="cert-help">Puedes ajustar las horas individualmente. Yesenia conserva siempre 40.</span>{person.hours !== undefined && person.id !== 'organizer' && <button type="button" className="cert-text-button" onClick={() => { const next = { ...person }; delete next.hours; onChange(next) }}>Usar horas comunes del rol</button>}</label>}
      <label className="cert-full">Nombre que se imprimirá (nombres primero y apellidos después)<input value={person.certificateName} readOnly={masterclass && person.id === 'organizer'} onChange={(e) => onChange({ ...person, certificateName: e.target.value, nameConfirmed: false })} /></label>
      <div className="cert-full cert-name-tools">{originalOptions.map((original, i) => <button type="button" className="cert-text-button" key={i} onClick={() => onChange({ ...person, certificateName: titleCase(original), nameConfirmed: false })}>Usar original {i === 0 && person.originalForm ? 'Forms' : 'Teams'}</button>)}<label>Palabras iniciales a mover<select value={rotateCount} onChange={(e) => setRotateCount(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label><button type="button" className="button button-light" onClick={() => { const words = clean(person.certificateName).split(' '); if (words.length > rotateCount) onChange({ ...person, certificateName: [...words.slice(rotateCount), ...words.slice(0, rotateCount)].join(' '), nameConfirmed: false }) }}><RotateCw size={14} /> Mover al final</button></div>
      <label className="cert-checkbox cert-full"><input type="checkbox" checked={person.nameConfirmed} onChange={(e) => update('nameConfirmed', e.target.checked)} /> Revisé el nombre, su orden y ortografía.</label>
      <label>Tipo de certificado<select value={person.role} onChange={(e) => update('role', e.target.value)}>{Object.entries(ROLE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="cert-checkbox"><input type="checkbox" checked={person.include} onChange={(e) => update('include', e.target.checked)} /> Incluir si cumple los requisitos</label>
      <label className="cert-full">Observaciones<textarea rows={2} value={person.notes || ''} onChange={(e) => update('notes', e.target.value)} /></label>
    </div>
    <div className="cert-originals"><p><strong>Teams:</strong> {person.originalTeams || 'Sin registro'} {person.teamsRole && `· ${person.teamsRole}`}</p><p><strong>Forms:</strong> {person.originalForm || 'Sin registro vinculado'}</p><p><strong>Evaluación:</strong> {person.evaluation.label} · {formatDuration(person.evaluation.seconds)} dentro del tramo · {person.evaluation.percentage?.toFixed(2) || '0.00'} %</p><p><strong>Total reportado en Teams:</strong> {formatDuration(person.evaluation.totalSeconds)}</p></div>
    {person.snapshot ? <p className="cert-help">Registro recuperado de Firebase. Para revisar vínculos o recalcular otro tramo, vuelve a cargar los archivos originales.</p> : <>
      <label className="cert-field">Inscripción de Forms vinculada<select value={person.registration?.id || ''} onChange={(e) => onLink(registrations.find((r) => r.id === e.target.value) || null)}><option value="">Sin vincular</option>{registrations.map((r) => <option key={r.id} value={r.id} disabled={used.has(r.id)}>{person.candidateIds?.includes(r.id) ? '★ Sugerencia · ' : ''}{r.name} · {r.emails[0] || 'sin correo'}{used.has(r.id) ? ' (ya vinculada)' : ''}</option>)}</select></label>
      <p className="cert-help">Una sugerencia por nombre requiere tu confirmación. Un correo diferente no se corrige automáticamente.</p>
      <div className="cert-merge"><label>Otro registro de la misma persona<select value={mergeId} onChange={(e) => setMergeId(e.target.value)}><option value="">Seleccionar para fusionar…</option>{people.filter((p) => p.id !== person.id && !p.snapshot).map((p) => <option key={p.id} value={p.id}>{p.certificateName} · {p.originalTeams ? 'Teams' : 'Forms'}</option>)}</select></label><button type="button" className="button button-ghost" disabled={!mergeId} onClick={() => { onMerge(mergeId); setMergeId('') }}><Merge size={15} /> Fusionar en este registro</button></div>
    </>}
    {person.registration?.consentIssue && <div className="message cert-warning"><p>Forms contiene una respuesta negativa o contradictoria de autorización. Revisa el registro original y documenta la resolución en observaciones.</p><label className="cert-checkbox"><input type="checkbox" checked={person.consentReviewed} onChange={(e) => update('consentReviewed', e.target.checked)} /> He revisado y resuelto esta observación.</label></div>}
    </div>
    <div className="cert-review-footer"><p className="cert-help">Los cambios se aplican al momento. Guarda {masterclass ? 'el respaldo' : 'el evento'} para conservarlos.</p><div className="cert-button-row">{!masterclass && <button type="button" className="button button-light" disabled={!person.evaluation.eligible} onClick={onPreview}><Eye size={16} /> Vista previa de su certificado</button>}<button type="button" className="button button-primary" onClick={onClose}>Listo</button></div></div>
  </section>
  </div>
}
