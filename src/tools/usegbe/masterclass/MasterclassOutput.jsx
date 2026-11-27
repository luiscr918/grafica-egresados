import { HEADERS, masterclassRows } from './lib/model.js'
import { evaluatedRoster } from '../../uri/generador-certificados/lib/model.js'

export default function MasterclassOutput({ event, people, onDownload }) {
  const omitted = evaluatedRoster(people, event).filter((p) => !p.evaluation.eligible).length
  let rows = [], error
  try { rows = masterclassRows(event, people) } catch (issue) { error = issue.message }
  return <>
    <h2>Excel para software</h2>
    <p>Plantilla Datos_vehiculo.xlsx: Hoja1, 13 columnas originales y sus formatos. Solo se exportan las personas que aplican; los filtros de Revisión no limitan la descarga.</p>
    {error && <p className="message cert-warning" role="alert">{error}</p>}
    {omitted > 0 && <p className="message cert-warning">Hay {omitted} personas pendientes o no aptas que no se incluirán en el Excel. Puedes consultar sus motivos en Revisión y conservarlas con Guardar respaldo.</p>}
    <button type="button" className="button button-primary" disabled={Boolean(error)} onClick={onDownload}>Descargar Datos_vehiculo.xlsx ({rows.length} personas)</button>
    <p className="cert-help">Vista previa de los valores. La fecha se guarda como fecha real con el formato de la plantilla.</p>
    <div className="cert-table-scroll"><table className="cert-roster-table"><thead><tr>{HEADERS.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, col) => <td key={col}>{col === 5 ? event.date : value}</td>)}</tr>)}</tbody></table></div>
  </>
}
