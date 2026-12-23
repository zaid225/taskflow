import { z } from 'zod'
import { documentInput, type DocumentInput } from '../../../shared/schemas/workspace-tools'

const draftSchema = z.strictObject({
  version: z.literal(1),
  receipt: z.uuid(),
  expiresAt: z.int().positive(),
  draft: documentInput.extend({ title: z.string().max(120) }),
})
type LocalDraft = z.infer<typeof draftSchema>
const storeName = 'workspace-drafts'
const retentionMs = 7 * 24 * 60 * 60 * 1000

async function transact<T>(
  action: (store: IDBObjectStore, complete: (value: T) => void) => void,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Device storage is unavailable in this browser.'))
      return
    }
    const request = indexedDB.open('taskflow-document-drafts', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onerror = () => reject(new Error('Could not open device storage.'))
    request.onsuccess = () => resolve(request.result)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite')
      let result: T
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(new Error('Could not update the device draft. Check browser storage and try again.'))
      action(transaction.objectStore(storeName), value => { result = value })
    })
  } finally {
    db.close()
  }
}

function readRecord(raw: unknown) {
  const stored = draftSchema.safeParse(raw)
  if (stored.success && stored.data.expiresAt > Date.now()) return stored.data
}

export function readDeviceDraft(userId: string, org: string) {
  return transact<LocalDraft | null>((store, complete) => {
    const key = [userId, org]
    const request = store.get(key)
    request.onsuccess = () => {
      const record = readRecord(request.result)
      if (!record && request.result !== undefined) store.delete(key)
      complete(record ?? null)
    }
  })
}

export function saveDeviceDraft(userId: string, org: string, draft: DocumentInput, previous?: string) {
  const record = draftSchema.parse({
    version: 1, receipt: crypto.randomUUID(), expiresAt: Date.now() + retentionMs, draft,
  })
  return transact<LocalDraft | null>((store, complete) => {
    const key = [userId, org]
    const request = store.get(key)
    request.onsuccess = () => {
      if (readRecord(request.result)?.receipt !== previous) {
        complete(null)
        return
      }
      store.put(record, key)
      complete(record)
    }
  })
}

export function removeDeviceDraft(userId: string, org: string, receipt: string) {
  return transact<void>((store, complete) => {
    const key = [userId, org]
    const request = store.get(key)
    request.onsuccess = () => {
      if (readRecord(request.result)?.receipt === receipt) store.delete(key)
      complete(undefined)
    }
  })
}
