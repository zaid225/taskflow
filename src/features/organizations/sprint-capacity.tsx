import { useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

const limit=z.coerce.number().int().positive().max(100000)

export function SprintCapacity({storageKey,points,unestimated}:{storageKey:string;points:number;unestimated:number}) {
  const [capacity,setCapacity]=useState(()=>{
    try {return limit.safeParse(localStorage.getItem(storageKey)).data}
    catch {return undefined}
  })
  const [draft,setDraft]=useState(String(capacity??''))
  function save(value?:number) {
    try {
      if(value===undefined) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey,String(value))
      setCapacity(value)
      setDraft(String(value??''))
    } catch {toast.error('Capacity could not be saved on this device.')}
  }
  return <details className="border-b px-4 py-2 text-sm">
    <summary className="control-focus cursor-pointer">
      Sprint capacity · {capacity ? points+' / '+capacity+' pts' : 'Set point limit'}
      {capacity && points>capacity && <strong className="text-destructive"> · {points-capacity} over capacity</strong>}
    </summary>
    <p className="my-2 text-xs text-muted-foreground">All estimated tickets, including completed work. {unestimated} unestimated. Limit saved on this device only.</p>
    {capacity && <progress className="w-full accent-primary" aria-label="Allocated sprint points" max={capacity} value={Math.min(points,capacity)}/>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{
      event.preventDefault()
      const value=limit.safeParse(draft)
      if(value.success) save(value.data)
    }}>
      <label>Point limit<Input type="number" required min={1} max={100000} value={draft} placeholder="e.g. 24" onChange={e=>setDraft(e.target.value)}/></label>
      <Button size="sm" disabled={!limit.safeParse(draft).success}>Save limit</Button>
      {capacity && <Button type="button" size="sm" variant="ghost" onClick={()=>save()}>Clear limit</Button>}
    </form>
  </details>
}
