import { collection, deleteDoc, doc, getDocs, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore'
import { allowedUid, db } from '../../../../lib/firebase'
import { createClassReportPayload } from './storageModel.js'

function reports(uid) {
  if (!uid || uid !== allowedUid) throw new Error('Esta cuenta no está autorizada para acceder a los informes de clases.')
  return collection(db, 'users', uid, 'classReports')
}

export async function listClassReports(uid) {
  const result = await getDocs(query(reports(uid), orderBy('updatedAt', 'desc')))
  return result.docs.map((entry) => ({ ...entry.data(), id: entry.id }))
}

export async function saveClassReport(uid, id, title, report) {
  const payload = createClassReportPayload(title, report)
  // ID generado antes de escribir; la interfaz lo conserva incluso si la respuesta falla.
  const reference = doc(reports(uid), id)
  await setDoc(reference, { ...payload, updatedAt: serverTimestamp() }, { merge: true })
  return { ...payload, id: reference.id }
}

export async function deleteClassReport(uid, id) {
  await deleteDoc(doc(reports(uid), id))
}
