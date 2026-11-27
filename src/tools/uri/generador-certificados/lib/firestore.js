import { collection, deleteDoc, doc, getDocs, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore'
import { db, allowedUid } from '../../../../lib/firebase'

function eventCollection(uid, collectionName = 'certificateEvents') {
  if (!uid || uid !== allowedUid) throw new Error('Esta cuenta no está autorizada para guardar certificados.')
  return collection(db, 'users', uid, collectionName)
}

export async function listCertificateEvents(uid, collectionName) {
  const result = await getDocs(query(eventCollection(uid, collectionName), orderBy('updatedAt', 'desc')))
  return result.docs.map((entry) => ({ id: entry.id, ...entry.data() }))
}

export async function saveCertificateEvent(uid, id, payload, collectionName) {
  const reference = id ? doc(eventCollection(uid, collectionName), id) : doc(eventCollection(uid, collectionName))
  // One atomic document: event (including optimized shared PNG logos) + recipients.
  if (new TextEncoder().encode(JSON.stringify(payload)).length > 850000) throw new Error('El expediente supera el tamaño permitido. Reduce los logos o la redacción, o divide el evento en grupos antes de guardarlo.')
  await setDoc(reference, { ...payload, updatedAt: serverTimestamp() })
  return reference.id
}

export async function deleteCertificateEvent(uid, id, collectionName) {
  await deleteDoc(doc(eventCollection(uid, collectionName), id))
}
