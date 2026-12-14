import { useEffect, useState } from 'react'
import { creationKey, readDraft, readLedger, workflowKey } from '@/features/workflows/storage'

function readLocalWorkflow(userId: string) {
  try {
    return { draft: readDraft(localStorage, userId), links: readLedger(localStorage, userId), unavailable: false }
  } catch {
    return { draft: undefined, links: {}, unavailable: true }
  }
}

export function useLocalWorkflow(userId: string) {
  const [workflow, setWorkflow] = useState(() => readLocalWorkflow(userId))
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!event.key || event.key === workflowKey(userId) || event.key === creationKey(userId)) setWorkflow(readLocalWorkflow(userId))
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [userId])
  return workflow
}
