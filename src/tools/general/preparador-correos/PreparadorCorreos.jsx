import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FileSpreadsheet, LogIn, Mail, Paperclip, RefreshCw, Trash2 } from 'lucide-react'
import { DEFAULT_BODY, DEFAULT_SUBJECT, MAX_EXCEL_BYTES, MAX_RECIPIENTS, checkPdf, fileKey, lockedRow, parseEmailRows, restoreWorkspace, rowProblem, validEmail } from './lib/model.js'
import { accessToken, authError, connectOutlook, disconnectOutlook, outlookConfigured, rememberedAccount } from './lib/outlook.js'
import { buildDraft, createDraft, pdfBase64, safeOutlookLink } from './lib/graph.js'
import './correos.css'

const STORAGE_KEY = 'portal-outlook-workspace-v1'
const OUTLOOK_URL = 'https://outlook.office.com/mail/drafts'
const statusLabels = { pending: 'Pendiente', creating: 'Creando…', created: 'Creado en Outlook', error: 'Error: se puede reintentar', unknown: 'Comprobar en Outlook' }
const emptyWorkspace = () => ({ rows: [], subject: DEFAULT_SUBJECT, body: DEFAULT_BODY })

function initialWorkspace() {
  try { return { data: restoreWorkspace(sessionStorage.getItem(STORAGE_KEY)) || emptyWorkspace(), error: '' } }
  catch { return { data: emptyWorkspace(), error: 'No se pudo recuperar el lote de esta pestaña. Revisa tus borradores en Outlook y pulsa «Nuevo lote» antes de continuar.' } }
}

export default function PreparadorCorreos() {
  const [initial] = useState(initialWorkspace)
  const [work, setWork] = useState(initial.data)
  const workRef = useRef(work)
  const [storageError, setStorageError] = useState(initial.error)
  const storageIssue = useRef(initial.error)
  const [account, setAccount] = useState(null)
  const [accountReady, setAccountReady] = useState(false)
  const [files, setFiles] = useState(new Map())
  const [book, setBook] = useState(null)
  const [sheet, setSheet] = useState(0)
  const [column, setColumn] = useState(0)
  const [hasHeader, setHasHeader] = useState(true)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState(null)
  const [previewKey, setPreviewKey] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const stop = useRef(false)
  const mounted = useRef(true)
  const disabled = busy || loading || connecting
  const rows = work.rows
  const matrix = book?.sheets[sheet]?.rows || []
  const parsed = parseEmailRows(matrix, column, hasHeader)
  const ownerMismatch = account && rows.some((row) => row.accountKey && row.accountKey !== account.homeAccountId)
  const ready = rows.filter((row) => !lockedRow(row) && !rowProblem(row, rows, files, work.subject, work.body))
  const created = rows.filter((row) => row.status === 'created').length

  useEffect(() => {
    mounted.current = true
    rememberedAccount().then((value) => { if (mounted.current) setAccount(value) }).catch((reason) => { if (mounted.current) setError(authError(reason)) }).finally(() => { if (mounted.current) setAccountReady(true) })
    return () => { mounted.current = false; stop.current = true }
  }, [])

  useEffect(() => {
    const file = files.get(previewKey)
    if (!file) { setPreviewUrl(''); return }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [previewKey, files])

  useEffect(() => {
    if (!busy) return
    const prevent = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [busy])

  function updateWork(next, requireStorage = false) {
    const value = typeof next === 'function' ? next(workRef.current) : next
    let saved = true
    try {
      if (storageIssue.current && requireStorage) throw new Error(storageIssue.current)
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, ...value }))
    } catch {
      const message = 'No se puede guardar el control del lote en esta pestaña. Habilita el almacenamiento del sitio y vuelve a cargar antes de crear borradores.'
      saved = false
      storageIssue.current = message
      setStorageError(message)
      if (requireStorage) throw new Error(message)
    }
    workRef.current = value
    setWork(value)
    return saved
  }

  function patchRow(id, patch, requireStorage = false) {
    return updateWork((current) => ({ ...current, rows: current.rows.map((row) => row.id === id ? { ...row, ...patch } : row) }), requireStorage)
  }

  async function authenticate(renew = false) {
    setConnecting(true); setError('')
    try {
      if (renew && account) { await accessToken(account, true); setNotice('Acceso renovado. Puedes continuar con los pendientes.') }
      else { const value = await connectOutlook(); setAccount(value); setNotice('Outlook conectado. Revisa la cuenta antes de crear borradores.') }
    } catch (reason) { setError(authError(reason)) }
    finally { setConnecting(false) }
  }

  async function disconnect() {
    setConnecting(true); setError('')
    try { await disconnectOutlook(account); setAccount(null); setNotice('Cuenta desconectada de esta herramienta.') }
    catch (reason) { setError(authError(reason)) }
    finally { setConnecting(false) }
  }

  async function loadExcel(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setLoading(true); setError(''); setNotice('')
    try {
      if (file.size > MAX_EXCEL_BYTES) throw new Error('El Excel no puede superar 10 MB.')
      const XLSX = await import('xlsx')
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', sheetRows: 5002 })
      const sheets = workbook.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', blankrows: true, range: 0 }) }))
      if (!sheets.length) throw new Error('El archivo no contiene hojas.')
      if (!mounted.current) return
      setBook({ name: file.name, sheets }); setSheet(0); setColumn(0)
      const first = String(sheets[0].rows[0]?.[0] ?? '').trim()
      setHasHeader(!validEmail(first) && !first.includes('@'))
    } catch (reason) { setError(reason.message) }
    finally { if (mounted.current) setLoading(false) }
  }

  function importEmails() {
    if (!parsed.emails.length) return setError('No hay correos válidos en la columna seleccionada.')
    if (matrix.length >= 5002 || parsed.emails.length > MAX_RECIPIENTS) return setError('Divide el archivo en lotes de hasta 500 correos (máximo 5 000 filas por hoja).')
    if (rows.length && !window.confirm('¿Reemplazar el lote actual? Sus borradores ya creados seguirán en Outlook. No vuelvas a incluirlos si quieres evitar duplicados.')) return
    updateWork((current) => ({ ...current, rows: parsed.emails.map((email) => ({ id: crypto.randomUUID(), email, fileKey: '', fileName: '', status: 'pending' })) }))
    setEditing(null); setFilter(''); setError('')
    setNotice(`${parsed.emails.length} correos importados. Se omitieron ${parsed.duplicates} repetidos y ${parsed.invalid.length} valores no válidos.`)
  }

  async function loadPdfs(event) {
    const selected = [...event.target.files]
    event.target.value = ''
    if (!selected.length) return
    setLoading(true); setError(''); setNotice('')
    try {
      const next = new Map(files)
      for (const file of selected) { await checkPdf(file); next.set(fileKey(file), file) }
      if (next.size > MAX_RECIPIENTS || [...next.values()].reduce((sum, file) => sum + file.size, 0) > 150000000) throw new Error('Carga como máximo 500 PDF y 150 MB en total por lote.')
      if (mounted.current) { setFiles(next); setNotice(`${next.size} PDF disponibles. Asigna cada archivo a su destinatario.`) }
    } catch (reason) { setError(reason.message) }
    finally { if (mounted.current) setLoading(false) }
  }

  async function runBatch() {
    if (!account || ownerMismatch || !ready.length || disabled || storageError) return
    if (!window.confirm(`Se crearán ${ready.length} borradores en ${account.username}. No se enviarán correos. ¿Continuar?`)) return
    setBusy(true); setError(''); setNotice('Creando borradores…'); stop.current = false
    let completed = 0
    try {
      for (const candidate of ready) {
        if (stop.current || !mounted.current) break
        const row = workRef.current.rows.find((item) => item.id === candidate.id)
        if (!row || lockedRow(row)) continue
        // Obtener token y leer PDF antes de marcar una operación remota en curso.
        const token = await accessToken(account)
        const file = files.get(row.fileKey)
        const payload = buildDraft(row, workRef.current.subject, workRef.current.body, file.name, await pdfBase64(file))
        if (stop.current || !mounted.current) break
        patchRow(row.id, { status: 'creating', accountKey: account.homeAccountId, accountEmail: account.username, error: '' }, true)
        let result
        try {
          result = await createDraft(token, payload)
        } catch (reason) {
          if (!mounted.current) return
          patchRow(row.id, { status: reason.uncertain ? 'unknown' : 'error', error: reason.message })
          if (reason.stopBatch || storageIssue.current) throw reason
          continue
        }
        if (!mounted.current) return
        const saved = patchRow(row.id, { status: 'created', draftId: result.id, webLink: result.webLink, subject: payload.subject, body: payload.body.content, error: '' })
        completed++
        if (!saved) throw new Error('El borrador se creó, pero no se pudo guardar su estado local. Se detuvo el lote; revisa Outlook antes de recargar.')
      }
      if (mounted.current) setNotice(`${completed} borradores creados en esta ejecución. ${stop.current ? 'Proceso detenido; puedes continuar con los pendientes.' : 'Revisa los estados de la tabla y abre Outlook para añadir la firma.'}`)
    } catch (reason) { if (mounted.current) { setError(authError(reason)); setNotice(`${completed} borradores confirmados en esta ejecución. Los ya creados no se volverán a procesar.`) } }
    finally { if (mounted.current) setBusy(false) }
  }

  function reset() {
    if (!window.confirm('¿Iniciar un nuevo lote? Se borrarán las asignaciones de esta pestaña. Los borradores existentes permanecerán en Outlook.')) return
    try {
      const next = emptyWorkspace()
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, ...next }))
      workRef.current = next; setWork(next); storageIssue.current = ''; setStorageError(''); setFiles(new Map()); setBook(null); setEditing(null); setPreviewKey(''); setFilter(''); setError(''); setNotice('Nuevo lote listo.')
    } catch { setStorageError('El navegador sigue bloqueando el almacenamiento de esta pestaña.') }
  }

  function allowRetry(row) {
    if (!window.confirm(`Primero busca el correo a ${row.email} en Borradores y Enviados de ${row.accountEmail}. Si ya existe, no reintentes. ¿Confirmas que no existe y quieres permitir otro intento?`)) return
    patchRow(row.id, { status: 'pending', error: '' })
  }

  const edited = rows.find((row) => row.id === editing)
  const fileList = [...files.entries()]
  const visible = rows.filter((row) => `${row.email} ${row.fileName}`.toLowerCase().includes(filter.toLowerCase()))

  return <main className="workspace correo-workspace">
    <header className="correo-heading"><div><p className="eyebrow">General / Outlook Microsoft 365</p><h1>Preparador de correos con adjuntos</h1><p>Carga tus destinatarios, asigna sus PDF y deja los correos listos en Borradores.</p></div><button className="button button-ghost" disabled={disabled} onClick={reset}><Trash2 size={16} /> Nuevo lote</button></header>

    <section className="correo-panel">
      <h2><Mail size={20} /> 1. Conectar Outlook</h2>
      {!outlookConfigured ? <div className="correo-note"><strong>Falta conectar esta aplicación con Microsoft Entra.</strong><p>Puedes preparar el lote y revisar los PDF. Para crear borradores, configura <code>VITE_OUTLOOK_CLIENT_ID</code> y <code>VITE_OUTLOOK_TENANT_ID</code> y vuelve a compilar.</p><p>Guía: <code>docs/OUTLOOK_CORREOS.md</code>. Se necesita un registro SPA con permiso delegado <code>Mail.ReadWrite</code>.</p></div> : <div className="correo-actions">
        <span>{!accountReady ? 'Recuperando cuenta…' : account ? <><strong>{account.name || 'Cuenta conectada'}</strong><br />{account.username}</> : 'Inicia sesión con la cuenta institucional desde la que prepararás los correos.'}</span>
        {account ? <><button className="button button-light" disabled={disabled} onClick={() => authenticate(true)}><RefreshCw size={16} /> Renovar acceso</button><button className="button button-ghost" disabled={disabled} onClick={disconnect}>Desconectar</button></> : <button className="button button-primary" disabled={disabled || !accountReady} onClick={() => authenticate()}><LogIn size={16} /> Conectar Outlook</button>}
      </div>}
      <p className="correo-help">La herramienta recuerda la cuenta en este navegador e intenta renovar el acceso sin interrumpirte. Microsoft puede volver a solicitar el Autenticador según las políticas de ITSQMET. «Desconectar» borra el acceso de esta app, no cierra Outlook.</p>
      {ownerMismatch && <p className="correo-error">Este lote tiene operaciones de otra cuenta. Conecta esa cuenta o inicia un nuevo lote para continuar.</p>}
    </section>

    {error && <p className="correo-error" role="alert">{error}</p>}
    {storageError && <p className="correo-error" role="alert">{storageError}</p>}
    {notice && <p className="correo-note" role="status">{notice}</p>}

    <div className="correo-columns">
      <section className="correo-panel">
        <h2><FileSpreadsheet size={20} /> 2. Importar correos</h2>
        <p>Excel sencillo con una columna de correos. Escoge la hoja y columna si tiene más datos. Hasta 500 destinatarios por lote.</p>
        <label className="correo-field"><span>Archivo Excel (.xlsx / .xls, hasta 10 MB)</span><input type="file" accept=".xlsx,.xls" disabled={disabled} onChange={loadExcel} /></label>
        {book && <>
          <label className="correo-field"><span>Hoja de {book.name}</span><select value={sheet} disabled={disabled} onChange={(event) => { const index = Number(event.target.value); setSheet(index); setColumn(0); const first = String(book.sheets[index].rows[0]?.[0] ?? ''); setHasHeader(!validEmail(first) && !first.includes('@')) }}>{book.sheets.map((item, index) => <option value={index} key={index}>{item.name}</option>)}</select></label>
          <label className="correo-field"><span>Columna de correos</span><select value={column} disabled={disabled} onChange={(event) => setColumn(Number(event.target.value))}>{Array.from({ length: Math.max(1, ...matrix.slice(0, 20).map((cells) => cells.length)) }, (_, index) => <option key={index} value={index}>Columna {index + 1} — {String(matrix[0]?.[index] ?? '').slice(0, 65)}</option>)}</select></label>
          <label className="correo-check"><input type="checkbox" checked={hasHeader} disabled={disabled} onChange={(event) => setHasHeader(event.target.checked)} /> La primera fila es un encabezado</label>
          <p>{parsed.emails.length} válidos · {parsed.duplicates} repetidos · {parsed.invalid.length} no válidos</p>
          {parsed.invalid.length > 0 && <details><summary>Ver valores omitidos</summary><ul>{parsed.invalid.slice(0, 50).map((item) => <li key={item.row}>Fila {item.row}: {item.value}</li>)}</ul>{parsed.invalid.length > 50 && <p>Mostrando los primeros 50.</p>}</details>}
          <button className="button button-light" disabled={disabled || !parsed.emails.length} onClick={importEmails}>Importar {parsed.emails.length} correos al lote</button>
        </>}
      </section>

      <section className="correo-panel">
        <h2><Paperclip size={20} /> 3. Cargar los PDF</h2><p>Selecciona todos los certificados. Después asigna un PDF distinto a cada destinatario. Los archivos nuevos se añaden a los ya cargados.</p>
        <label className="correo-field"><span>Archivos PDF (máximo 2,9 MB cada uno)</span><input type="file" multiple accept=".pdf,application/pdf" disabled={disabled} onChange={loadPdfs} /></label>
        <p><strong>{files.size}</strong> PDF cargados · {rows.filter((row) => files.has(row.fileKey)).length} correos con PDF disponible</p>
        <p className="correo-help">La sesión de Microsoft se recuerda en el navegador. El lote y los estados se conservan al recargar esta pestaña; los PDF quedan en memoria y debes volver a seleccionarlos tras una recarga. Al cerrar la pestaña, el lote puede perderse. Los borradores creados permanecen en Outlook.</p>
        <p className="correo-help">Versión inicial para certificados pequeños: hasta 150 MB de PDF por lote. Si uno supera 2,9 MB, reduce su tamaño antes de cargarlo.</p>
      </section>
    </div>

    <section className="correo-panel">
      <h2>4. Asunto y mensaje común</h2>
      <label className="correo-field"><span>Asunto</span><input maxLength={255} value={work.subject} disabled={disabled} onChange={(event) => updateWork((current) => ({ ...current, subject: event.target.value }))} /></label>
      <label className="correo-field"><span>Mensaje (texto con saltos de línea)</span><textarea rows={7} maxLength={20000} value={work.body} disabled={disabled} onChange={(event) => updateWork((current) => ({ ...current, body: event.target.value }))} /></label>
      <div className="correo-note"><strong>Firma de Yesenia</strong><p>Al abrir cada borrador en Outlook, selecciona <strong>Firma → YESENIA ORTEGA</strong>, como en tu captura. Esta versión no inserta automáticamente la firma guardada. Revisa que aparezca una sola vez antes de enviar.</p></div>
      <p className="correo-help">El mensaje común se aplica a los pendientes sin personalización. Los borradores ya creados en Outlook conservan el contenido que tenían al crearlos.</p>
    </section>

    <section className="correo-panel">
      <div className="correo-heading"><div><h2>5. Asignar y revisar</h2><p>{rows.length} destinatarios · {ready.length} listos · {created} creados en Outlook</p></div><label className="correo-field"><span>Buscar correo o PDF</span><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} /></label></div>
      {!rows.length ? <p className="correo-empty">Importa los correos del Excel para comenzar las asignaciones.</p> : <div className="correo-table-wrap"><table className="correo-table"><thead><tr><th>Destinatario</th><th>PDF asignado</th><th>Mensaje</th><th>Estado / revisión</th><th>Acciones</th></tr></thead><tbody>{visible.map((row) => {
        const problem = rowProblem(row, rows, files, work.subject, work.body)
        const link = safeOutlookLink(row.webLink)
        return <tr key={row.id}>
          <td><input aria-label={`Correo de destinatario ${row.email}`} value={row.email} disabled={disabled || lockedRow(row)} onChange={(event) => patchRow(row.id, { email: event.target.value.trim(), status: 'pending', error: '' })} />{row.accountEmail && <small>Cuenta: {row.accountEmail}</small>}</td>
          <td><select aria-label={`PDF para ${row.email}`} value={row.fileKey} disabled={disabled || lockedRow(row)} onChange={(event) => patchRow(row.id, { fileKey: event.target.value, fileName: files.get(event.target.value)?.name || '', status: 'pending', error: '' })}>
            <option value="">Seleccionar PDF…</option>{row.fileKey && !files.has(row.fileKey) && <option value={row.fileKey}>{row.fileName} (volver a cargar)</option>}{fileList.map(([key, file]) => <option key={key} value={key} disabled={rows.some((other) => other.id !== row.id && other.fileKey === key)}>{file.name}</option>)}
          </select>{files.has(row.fileKey) && <button className="correo-link" onClick={() => setPreviewKey(row.fileKey)}>Ver PDF</button>}</td>
          <td><button className="correo-link" onClick={() => setEditing(editing === row.id ? null : row.id)}>{row.subject != null || row.body != null ? 'Personalizado' : 'Mensaje común'}</button></td>
          <td><span className={`correo-status correo-status-${row.status}`}>{statusLabels[row.status] || 'Pendiente'}</span><small>{row.error || (!lockedRow(row) ? problem || 'Listo para crear' : '')}</small></td>
          <td>{row.status === 'created' && <a href={link || OUTLOOK_URL} target="_blank" rel="noreferrer">Abrir en Outlook <ExternalLink size={13} /></a>}{row.status === 'unknown' && <button className="correo-link" disabled={disabled || ownerMismatch} onClick={() => allowRetry(row)}>Ya comprobé: permitir reintento</button>}{!lockedRow(row) && <button className="correo-link" disabled={disabled} onClick={() => updateWork((current) => ({ ...current, rows: current.rows.filter((item) => item.id !== row.id) }))}>Quitar</button>}</td>
        </tr>
      })}</tbody></table></div>}

      {edited && <div className="correo-personal"><h3>Mensaje para {edited.email}</h3><p>{edited.status === 'created' ? 'Contenido del borrador al crearlo; los cambios posteriores se hacen en Outlook.' : 'Puedes ajustar este correo sin modificar los demás.'}</p><label className="correo-field"><span>Asunto individual</span><input maxLength={255} disabled={disabled || lockedRow(edited)} value={edited.subject ?? work.subject} onChange={(event) => patchRow(edited.id, { subject: event.target.value })} /></label><label className="correo-field"><span>Mensaje individual</span><textarea rows={7} maxLength={20000} disabled={disabled || lockedRow(edited)} value={edited.body ?? work.body} onChange={(event) => patchRow(edited.id, { body: event.target.value })} /></label><div className="correo-actions"><button className="button button-light" disabled={disabled || lockedRow(edited)} onClick={() => patchRow(edited.id, { subject: null, body: null })}>Usar mensaje común</button><button className="button button-ghost" onClick={() => setEditing(null)}>Cerrar</button></div></div>}

      <div className="correo-actions correo-bottom"><button className="button button-primary" disabled={disabled || !accountReady || !account || !ready.length || ownerMismatch || Boolean(storageError)} onClick={runBatch}><Mail size={16} /> {busy ? 'Creando borradores…' : `Crear ${ready.length} borradores en Outlook`}</button>{busy && <button className="button button-light" onClick={() => { stop.current = true; setNotice('Se detendrá al terminar el correo en curso.') }}>Detener después del actual</button>}<a href={OUTLOOK_URL} target="_blank" rel="noreferrer">Abrir Borradores en Outlook <ExternalLink size={14} /></a></div>
      <p className="correo-help">Solo se procesan las filas listas, aunque uses el buscador. Cada correo lleva un único PDF. Los ya creados no se repiten dentro de este lote. Si se interrumpe una solicitud, comprueba Outlook antes de reintentar. No se envían correos desde esta herramienta.</p>
    </section>

    {previewUrl && <section className="correo-panel"><div className="correo-heading"><h2>Vista previa: {files.get(previewKey)?.name}</h2><button className="button button-ghost" onClick={() => setPreviewKey('')}>Cerrar PDF</button></div><iframe className="correo-pdf" title="Vista previa del certificado PDF" src={previewUrl} /><a href={previewUrl} target="_blank" rel="noreferrer">Abrir PDF en otra pestaña</a></section>}
  </main>
}
