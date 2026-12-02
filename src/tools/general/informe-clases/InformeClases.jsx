import { useEffect, useRef, useState } from 'react'
import { browserLocalPersistence, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { FileDown, FileSpreadsheet, FolderOpen, LogOut, Plus, RefreshCw, Save, Trash2, Upload } from 'lucide-react'
import { auth, allowedUid } from '../../../lib/firebase'
import { classMinutes, durationText, MAX_CLASSES, newClass, newReport, reportFilename, validateReport } from './lib/model.js'
import { deleteClassReport, listClassReports, saveClassReport } from './lib/firestore.js'
import { createClassReportPayload, restoreClassReport } from './lib/storageModel.js'
import './informeClases.css'

const reportFields = [['period', 'Período lectivo'], ['teacher', 'Apellidos y nombres del docente'], ['identity', 'Cédula'], ['qualification', 'Título superior'], ['subjects', 'Materias'], ['evidenceTeacher', 'Nombre corto para evidencias (opcional)']]

function Field({ label, value, onChange, type = 'text', ...props }) {
  return <label className="class-field"><span>{label}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} {...props} /></label>
}

async function asset(name) {
  const response = await fetch(`${import.meta.env.BASE_URL}informe-clases/${name}`)
  if (!response.ok) throw new Error('No se pudo cargar el diseño institucional. Intenta nuevamente.')
  return response.arrayBuffer()
}

function download(bytes, type, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export default function InformeClases() {
  const [user, setUser] = useState(undefined)
  useEffect(() => onAuthStateChanged(auth, (current) => setUser(current || null)), [])
  if (user === undefined) return <main className="workspace route-loading">Comprobando sesión…</main>
  if (!user || user.uid !== allowedUid) return <ClassReportLogin user={user} />
  return <ClassReportWorkspace key={user.uid} user={user} />
}

function ClassReportLogin({ user }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('')
    try { await setPersistence(auth, browserLocalPersistence); await signInWithEmailAndPassword(auth, email, password) }
    catch (issue) { setError(issue.code === 'auth/invalid-credential' ? 'Correo o contraseña incorrectos.' : issue.message) }
    finally { setBusy(false) }
  }
  return <main className="workspace login-workspace"><div className="login-card"><p className="eyebrow">General</p><h1>Informe de clases y hoja financiera</h1><p>Accede con la misma cuenta autorizada de informes y certificados para guardar y recuperar tus informes en Firebase.</p>{user ? <><p className="message message-error">Esta cuenta no está autorizada para la herramienta.</p><button type="button" className="button button-ghost" onClick={() => signOut(auth)}>Cambiar de cuenta</button></> : <form onSubmit={submit}><label><span>Correo electrónico</span><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label><span>Contraseña</span><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>{error && <p className="message message-error" role="alert">{error}</p>}<button className="button button-primary" disabled={busy}>{busy ? 'Ingresando…' : 'Iniciar sesión'}</button></form>}</div></main>
}

export function ClassReportWorkspace({ user }) {
  const [report, setReport] = useState(newReport)
  const [title, setTitle] = useState('')
  const [savedId, setSavedId] = useState(null)
  const [savedReports, setSavedReports] = useState([])
  const [dirty, setDirty] = useState(false)
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState('')
  const [reloadList, setReloadList] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [preview, setPreview] = useState(null)
  const input = useRef(null)
  const previewUrl = useRef(null)
  const lock = useRef(false)

  useEffect(() => {
    let active = true
    setLoadingList(true); setListError('')
    listClassReports(user.uid).then((items) => { if (active) setSavedReports(items) }).catch((error) => { if (active) setListError(friendlyError(error)) }).finally(() => { if (active) setLoadingList(false) })
    return () => { active = false }
  }, [user.uid, reloadList])
  useEffect(() => {
    if (!dirty) return
    const preventLoss = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventLoss)
    return () => window.removeEventListener('beforeunload', preventLoss)
  }, [dirty])

  useEffect(() => () => { if (previewUrl.current) URL.revokeObjectURL(previewUrl.current) }, [])

  function edit(next, changed = true) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = null; setPreview(null); setMessage(null)
    setReport(next)
    setDirty(changed)
  }
  function updateClass(id, key, value) {
    edit({ ...report, classes: report.classes.map((item) => item.id === id ? { ...item, [key]: value } : item) })
  }
  async function perform(action) {
    if (lock.current) return
    lock.current = true
    setBusy(true); setMessage(null)
    try { await action() } catch (error) { setMessage({ error: true, text: friendlyError(error) }) } finally { setBusy(false); lock.current = false }
  }
  async function save() {
    if (loadingList) return
    await perform(async () => {
      createClassReportPayload(title, report)
      const id = savedId || globalThis.crypto.randomUUID()
      setSavedId(id)
      const saved = await saveClassReport(user.uid, id, title, report)
      setSavedReports((items) => [{ ...items.find((item) => item.id === id), ...saved }, ...items.filter((item) => item.id !== id)])
      setDirty(false)
      setMessage({ text: 'Informe guardado en Firebase. Puedes abrirlo después desde «Mis informes».' })
    })
  }
  async function openSaved(entry, withPdf = false) {
    if (busy || loadingList || dirty && !window.confirm('Hay cambios sin guardar. ¿Abrir este informe y reemplazar el formulario actual?')) return
    await perform(async () => {
      const restored = restoreClassReport(entry)
      edit(restored.report, false); setTitle(restored.title); setSavedId(entry.id); setWarnings([])
      if (withPdf) await buildPreview(restored.report)
      else setMessage({ text: `Abierto: ${restored.title}. Listo para preparar el PDF.` })
    })
  }
  async function removeSaved(entry) {
    if (busy || loadingList || !window.confirm(`¿Eliminar «${entry.title}» de Firebase? Esta acción es permanente.`)) return
    await perform(async () => {
      await deleteClassReport(user.uid, entry.id)
      setSavedReports((items) => items.filter((item) => item.id !== entry.id))
      if (savedId === entry.id) { setSavedId(null); setDirty(true) }
      setMessage({ text: 'Informe eliminado de Firebase. El formulario actual se conserva.' })
    })
  }
  async function logout() {
    if (dirty && !window.confirm('Hay cambios sin guardar. ¿Salir de todos modos?')) return
    await perform(() => signOut(auth))
  }
  async function exportExcel() {
    await perform(async () => {
      validateReport(report)
      const { generateClassExcel } = await import('./lib/excel.js')
      const bytes = await generateClassExcel(await asset('plantilla.xlsx'), report)
      download(bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${reportFilename(report)}.xlsx`)
      setMessage({ text: 'Excel generado. Puedes corregir sus datos y cargarlo aquí para preparar el PDF.' })
    })
  }
  async function preparePdf() {
    await perform(() => buildPreview(report))
  }
  async function buildPreview(value) {
    validateReport(value)
    const { generateClassPdf } = await import('./lib/pdf.js')
    const bytes = generateClassPdf(value, new Uint8Array(await asset('logo.jpeg')))
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    setPreview({ url: previewUrl.current, bytes, name: `${reportFilename(value)}.pdf` })
    setMessage({ text: 'PDF preparado. Revisa la vista previa y descarga cuando esté correcto. Los enlaces son clicables.' })
  }
  async function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!/\.xlsx$/i.test(file.name) || file.size > 10 * 1024 * 1024) { setMessage({ error: true, text: 'Selecciona un archivo .xlsx de hasta 10 MB.' }); return }
    if (!window.confirm('Se cargarán los datos de este Excel y se reemplazará el formulario actual. ¿Continuar?')) return
    await perform(async () => {
      const { importClassExcel } = await import('./lib/excel.js')
      const result = await importClassExcel(await file.arrayBuffer())
      edit(result.report); setWarnings(result.warnings); setSavedId(null); setTitle(file.name.replace(/\.xlsx$/i, ''))
      setMessage({ text: `Se cargó ${file.name}: ${result.report.classes.length} clases. Revisa los datos y pulsa «Preparar PDF / Vista previa».` })
    })
  }
  function reset() {
    if (!window.confirm('¿Limpiar el informe actual? Guarda los cambios en Firebase o descarga los archivos que necesites antes de continuar.')) return
    edit(newReport(), false); setWarnings([]); setTitle(''); setSavedId(null)
  }
  let total = 'Revisa las duraciones'
  try { total = durationText(report.classes.reduce((sum, item) => sum + classMinutes(item), 0)) } catch { /* Se valida antes de exportar. */ }

  return <main className="workspace class-workspace">
    <header className="class-title class-section-title"><div><p className="eyebrow">General</p><h1>Informe de clases y hoja financiera</h1><p>Conserva el diseño institucional, suma horas y minutos y adjunta evidencias con enlaces clicables.</p></div><button type="button" className="button button-ghost" disabled={busy} onClick={logout}><LogOut size={16} /> Salir</button></header>
    <section className="class-panel"><div className="class-section-title"><h2>Mis informes ({savedReports.length})</h2><button type="button" className="button button-light" disabled={busy || loadingList} onClick={() => setReloadList((value) => value + 1)}><RefreshCw size={16} /> Actualizar lista</button></div><p className="class-help">Abre un informe guardado o prepara directamente su PDF. Los tres informes revisados de agosto, septiembre y noviembre se encuentran aquí.</p>{loadingList && <p role="status">Cargando informes de Firebase…</p>}{listError && <p className="class-message is-error" role="alert">{listError}</p>}{!loadingList && !listError && savedReports.length === 0 && <p>Todavía no hay informes guardados.</p>}<div className="class-saved-list">{savedReports.map((entry) => <article key={entry.id} className={`class-saved-item ${entry.id === savedId ? 'is-current' : ''}`}><div><h3>{entry.title}</h3><p>{entry.report?.classes?.length || 0} clases · {durationText(entry.totalMinutes || 0)}{entry.reviewed && ' · Datos originales revisados'}</p></div><div className="class-actions"><button type="button" className="button button-light" disabled={busy} onClick={() => openSaved(entry)}><FolderOpen size={16} /> Abrir</button><button type="button" className="button button-primary" disabled={busy} onClick={() => openSaved(entry, true)}><FileDown size={16} /> Abrir y preparar PDF</button><button type="button" className="button button-ghost" disabled={busy} aria-label={`Eliminar informe ${entry.title}`} onClick={() => removeSaved(entry)}><Trash2 size={16} /></button></div></article>)}</div></section>
    <section className="class-panel class-import"><div><h2>¿Ya revisaste el Excel?</h2><p>Carga el Excel corregido de esta herramienta o uno de los modelos originales para preparar su PDF.</p><p className="class-help">Edita los datos sin cambiar filas, columnas ni celdas combinadas. En la tabla financiera corrige el mes, día y duración; en evidencias, el año, la carrera y el enlace. Las fechas y duraciones de las evidencias se actualizan mediante fórmulas. En el Excel nuevo escribe las duraciones con dos puntos: <strong>1:57</strong> para 1 hora y 57 minutos.</p></div><button className="button button-light" type="button" disabled={busy} onClick={() => input.current.click()}><Upload size={17} /> Cargar Excel corregido</button><input ref={input} type="file" accept=".xlsx" hidden onChange={upload} disabled={busy} /></section>
    {message && <div className={`class-message ${message.error ? 'is-error' : ''}`} role={message.error ? 'alert' : 'status'}>{message.text}</div>}
    {warnings.length > 0 && <aside className="class-notice"><strong>Revisión del Excel cargado</strong><ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></aside>}
    <fieldset className="class-editor" disabled={busy}>
      <section className="class-panel"><h2>1. Datos del informe</h2><div className="class-fields"><Field label="Nombre del informe guardado" value={title} maxLength={180} placeholder="Ej.: Noviembre 2026 · Docente" onChange={(value) => { setTitle(value); setDirty(true); setMessage(null) }} />{reportFields.map(([key, label]) => <Field key={key} label={label} value={report[key]} maxLength={key === 'identity' ? 30 : 500} onChange={(value) => edit({ ...report, [key]: value })} />)}</div></section>
      <section className="class-panel"><div className="class-section-title"><h2>2. Clases y evidencias</h2><strong>{report.classes.length} clases · Total: {total}</strong></div><p className="class-help">Ingresa la duración real: 1 hora y 57 minutos se suma como 117 minutos, no como el decimal 1.57. El enlace completo se conserva detrás de «Abrir evidencia en SharePoint».</p>
        <div className="class-list">{report.classes.map((item, index) => <article className="class-card" key={item.id}><div className="class-section-title"><h3>Clase / Grabación {index + 1}</h3><button className="button button-ghost" type="button" aria-label={`Eliminar clase ${index + 1}`} disabled={report.classes.length === 1} onClick={() => { if (window.confirm(`¿Eliminar la clase ${index + 1}?`)) edit({ ...report, classes: report.classes.filter((other) => other.id !== item.id) }) }}><Trash2 size={16} /> Eliminar</button></div><div className="class-fields">
          <Field label="Fecha" type="date" value={item.date} onChange={(v) => updateClass(item.id, 'date', v)} />
          <Field label="Carrera" value={item.career} maxLength={300} onChange={(v) => updateClass(item.id, 'career', v)} />
          <Field label="Concepto" value={item.concept} maxLength={300} onChange={(v) => updateClass(item.id, 'concept', v)} />
          <Field label="Valor por hora ($)" type="number" min="0" step="0.01" value={item.rate} onChange={(v) => updateClass(item.id, 'rate', v)} />
          <div className="class-duration"><Field label="Horas" type="number" min="0" max="1000" step="1" value={item.hours} onChange={(v) => updateClass(item.id, 'hours', v)} /><Field label="Minutos" type="number" min="0" max="59" step="1" value={item.minutes} onChange={(v) => updateClass(item.id, 'minutes', v)} /></div>
          <Field label="Enlace de la grabación" type="url" value={item.url} onChange={(v) => updateClass(item.id, 'url', v)} />
          <label className="class-field class-full"><span>Observaciones (opcional)</span><textarea aria-label="Observaciones (opcional)" value={item.observations} maxLength={1500} rows="2" onChange={(e) => updateClass(item.id, 'observations', e.target.value)} /></label>
        </div></article>)}</div>
        <button className="button button-light" type="button" disabled={report.classes.length >= MAX_CLASSES} onClick={() => { const previous = report.classes.at(-1); edit({ ...report, classes: [...report.classes, { ...newClass(), concept: previous.concept, career: previous.career, rate: previous.rate }] }) }}><Plus size={17} /> Agregar clase</button><p className="class-help">Hasta {MAX_CLASSES} clases. Se agregan páginas financieras y de evidencias según la cantidad.</p>
      </section>
      <section className="class-panel"><h2>3. Guardar, revisar y descargar</h2><p className="class-save-state">{dirty ? 'Tienes cambios sin guardar.' : savedId ? 'Informe guardado abierto.' : 'Informe nuevo.'}</p><div className="class-actions"><button className="button button-primary" type="button" disabled={loadingList} onClick={save}><Save size={17} /> {savedId ? 'Actualizar en Firebase' : 'Guardar en Firebase'}</button><button className="button button-light" type="button" onClick={exportExcel}><FileSpreadsheet size={17} /> Descargar Excel</button><button className="button button-primary" type="button" onClick={preparePdf}><FileDown size={17} /> Preparar PDF / Vista previa</button><button className="button button-ghost" type="button" onClick={reset}><Trash2 size={16} /> Nuevo informe</button></div><p className="class-help">Firebase guarda los datos y enlaces del informe, no los Excel ni los PDF. Guarda los cambios antes de salir o recargar. Las descargas se generan en este navegador y el PDF queda listo para firmar en FirmaEC.</p></section>
    </fieldset>
    {busy && <p role="status">Procesando archivo…</p>}
    {preview && <section className="class-panel"><div className="class-section-title"><h2>Vista previa del PDF final</h2><button className="button button-primary" type="button" onClick={() => download(preview.bytes, 'application/pdf', preview.name)}><FileDown size={17} /> Descargar PDF</button></div><p className="class-help">Esta vista y la descarga usan el mismo PDF. Si cambias datos, prepara la vista nuevamente.</p><iframe className="class-pdf" src={preview.url} title="Vista previa del informe de clases en PDF" /><a href={preview.url} target="_blank" rel="noreferrer">Abrir el PDF en otra pestaña</a></section>}
  </main>
}

function friendlyError(error) {
  return error.code === 'permission-denied' ? 'Firebase no permite acceder a classReports con esta cuenta. Revisa tu sesión y las reglas de Firestore. El trabajo del formulario se conserva.' : error.message || 'No se pudo completar la operación.'
}
