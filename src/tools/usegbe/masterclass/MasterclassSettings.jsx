import { formatDuration, windowOf } from '../../uri/generador-certificados/lib/model.js'
import { ORGANIZER } from './lib/model.js'

export default function MasterclassSettings({ event, onChange, suggestion, onSuggestion }) {
  let interval, error
  try { interval = windowOf(event) } catch (issue) { error = issue.message }
  const field = (key, value) => onChange({ ...event, [key]: value, ...(['date', 'startTime', 'endTime', 'percentage', 'tolerance'].includes(key) ? { windowConfirmed: false } : {}) })
  return <>
    <h2>Datos de la masterclass</h2>
    <p>Los encabezados se conservan exactamente como los solicita software. Los campos con «-» y la categoría MASTER CLASS son fijos.</p>
    <div className="cert-fields">
      {[['badge', 'Nombre Insignia'], ['title', 'Codigo Documento 1 · Tema'], ['career', 'Titulo Documento 3 · Carrera / área'], ['period', 'Periodo']].map(([key, label]) => <label className="cert-full" key={key}>{label}<input value={event[key]} onChange={(e) => field(key, e.target.value)} /></label>)}
      <label>Link Documento 1 · Fecha<input type="date" value={event.date} onChange={(e) => field('date', e.target.value)} /></label>
      <label>Titulo Documento 1 · Horas de participantes<input type="number" min="0.5" step="0.5" value={event.hours.participant} onChange={(e) => field('hours', { ...event.hours, participant: e.target.value })} /></label>
      <label>Titulo Documento 1 · Horas de ponentes<input type="number" min="0.5" step="0.5" value={event.hours.speaker} onChange={(e) => field('hours', { ...event.hours, speaker: e.target.value })} /></label>
    </div>
    <p className="message message-info">Siempre incluida: {ORGANIZER} · 40 horas · magaliyeseniaortega1212@gmail.com. Link Documento 2 contiene el correo de Forms y Link Documento 3 el nombre revisado de cada persona.</p>
    <div className="cert-subpanel"><h3>Tramo efectivo y asistencia</h3>
      {suggestion && <p className="message message-info">Sugerencia de {suggestion.reference}: {suggestion.date}, {suggestion.startTime}–{suggestion.endTime}. <button type="button" className="cert-text-button" onClick={onSuggestion}>Usar este tramo</button></p>}
      <div className="cert-fields cert-fields-four">
        <label>Inicio efectivo<input type="time" step="1" value={event.startTime} onChange={(e) => field('startTime', e.target.value)} /></label>
        <label>Fin efectivo<input type="time" step="1" value={event.endTime} onChange={(e) => field('endTime', e.target.value)} /></label>
        <label>Asistencia requerida (%)<input type="number" min="1" max="100" value={event.percentage} onChange={(e) => field('percentage', e.target.value)} /></label>
        <label>Tolerancia (minutos, sin máximo)<input type="number" min="0" step="0.5" value={event.tolerance} onChange={(e) => field('tolerance', e.target.value)} /></label>
      </div>
      {interval ? <p>Duración: <strong>{formatDuration(interval.duration)}</strong> · mínimo estricto: <strong>{formatDuration(interval.strict)}</strong> · con tolerancia: <strong>{formatDuration(interval.minimum)}</strong></p> : <p className="cert-help">{error}</p>}
      <label className="cert-checkbox"><input type="checkbox" checked={event.windowConfirmed} disabled={!interval} onChange={(e) => field('windowConfirmed', e.target.checked)} /> Confirmo el tramo efectivo de la masterclass.</label>
    </div>
  </>
}
