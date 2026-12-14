import { useState } from 'react'
import { Check, Plus, Tags, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { labelOptions } from './issue-presets'
import { LabelDot } from './workspace-directory'

type Props = {
  catalog?: WorkflowSettings['labels']
  selected: string[]
  change: (values:string[])=>void
}

export function LabelPicker({catalog,selected,change}:Props) {
  const [search,setSearch]=useState('')
  const options=labelOptions(catalog)
  const query=search.trim().toLowerCase()
  const matches=options.filter(l=>[l.name,l.group,l.description].some(v=>v?.toLowerCase().includes(query)))
  const contains=(name:string)=>selected.some(l=>l.toLowerCase()===name.toLowerCase())
  const full=selected.length>=8
  const canAdd=query && !full && !query.includes(',') && !contains(query) && !options.some(l=>l.name.toLowerCase()===query)
  function toggle(name:string) {
    if(contains(name)) change(selected.filter(l=>l.toLowerCase()!==name.toLowerCase()))
    else if(!full) change([...selected,name])
    setSearch('')
  }
  return <section aria-label="Issue labels" className="min-w-0 space-y-2 text-sm">
    <div className="flex items-center gap-2 font-medium"><Tags className="size-4"/>Labels
      <span className="ml-auto text-xs text-muted-foreground">{selected.length}/8</span>
    </div>
    {!!selected.length && <div className="flex flex-wrap gap-1">{selected.map(name=>
      <Button key={name} type="button" size="sm" variant="outline" className="max-w-full rounded-full" aria-label={'Remove '+name} onClick={()=>toggle(name)}>
        <LabelDot name={name} labels={catalog}/><span className="truncate">{name}</span><X/>
      </Button>)}</div>}
    <Input type="search" aria-label="Find or add label" placeholder="Find or add a label…" maxLength={32}
      value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{
        if(e.key!=='Enter') return
        e.preventDefault()
        const exact=matches.find(l=>l.name.toLowerCase()===query)
        if(exact) toggle(exact.name)
        else if(canAdd) toggle(search.trim())
      }}/>
    <div className="max-h-48 overflow-y-auto rounded-lg border bg-card p-1">
      {[...new Set(matches.map(l=>l.group))].map(group=><div key={group}>
        <p className="px-2 py-1 text-xs text-muted-foreground">{group}</p>
        {matches.filter(l=>l.group===group).map(({name,description})=>
          <button key={name} type="button" title={description} aria-pressed={contains(name)}
            disabled={full&&!contains(name)} onClick={()=>toggle(name)}
            className="control-focus flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted disabled:opacity-50 aria-pressed:bg-accent">
            <LabelDot name={name} labels={catalog}/><span className="wrap-anywhere">{name}</span>
            {contains(name)&&<Check className="ml-auto size-4 text-primary"/>}
          </button>)}
      </div>)}
      {canAdd && <Button type="button" variant="ghost" className="max-w-full" onClick={()=>toggle(search.trim())}>
        <Plus/><span className="truncate">Add “{search.trim()}” to this issue</span>
      </Button>}
      {!matches.length&&!canAdd&&<p role="status" className="p-2">{full?'Remove a label to add another.':query.includes(',')?'Enter one label without commas.':'No matching labels.'}</p>}
    </div>
  </section>
}
