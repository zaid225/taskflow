import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { remembered } from './use-workspaces'

export function WorkspaceGettingStarted({userId,org,project,owner,team,onCreate}:{
  userId:string
  org:string
  project:string
  owner:boolean
  team:boolean
  onCreate:()=>void
}){
  const key='taskflow:getting-started:v1:'+userId+':'+org
  const [dismissed,setDismissed]=useState(()=>remembered(key)==='dismissed')
  if(dismissed)return null
  function people(section:'teams'|'invite'){
    return '/organizations/'+org+'?'+new URLSearchParams({
      view:'people',project,focus:section,...(team&&section==='teams'?{team:project}:{}),
    })
  }
  return <section aria-labelledby="workspace-start-title" className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="workspace-start-title" className="font-semibold">Get started</h2>
      <Button type="button" variant="ghost" size="sm" onClick={()=>{
        setDismissed(true)
        try{sessionStorage.setItem(key,'dismissed')}catch{/* Dismiss for this view if storage is unavailable. */}
      }}>Dismiss guide</Button>
    </div>
    <p className="text-sm text-muted-foreground">Create an issue to track a bug, request, or piece of work.</p>
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" onClick={onCreate}>Create your first issue</Button>
      <Button asChild variant="outline" size="sm"><Link to={people('teams')}>{owner?'Manage teams':'Find workspace members'}</Link></Button>
      {owner&&<Button asChild variant="outline" size="sm"><Link to={people('invite')}>Invite a teammate</Link></Button>}
    </div>
  </section>
}
