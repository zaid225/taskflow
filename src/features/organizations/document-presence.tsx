import { useAuth } from '@clerk/react'
import { useEffect, useRef, useState } from 'react'
import { sessionKey, summarizePresence, type Position, type Snapshot } from './document-presence-state'

export function DocumentPresence({documentId,revision,line,lineCount}:{documentId:string;revision?:number;line?:number;lineCount?:number}) {
  const {getToken}=useAuth()
  const getTokenRef=useRef(getToken)
  useEffect(()=>{getTokenRef.current=getToken},[getToken])
  const publish=useRef<((position?:Position)=>void)|undefined>(undefined)
  const position=useRef<Position|undefined>(undefined)
  useEffect(()=>{
    position.current=revision!==undefined&&line!==undefined?{revision,line}:undefined
    const timer=setTimeout(()=>publish.current?.(position.current),750)
    return ()=>clearTimeout(timer)
  },[line,revision])
  const [attempt,reconnect]=useState(0)
  const [presence,setPresence]=useState<{attempt:number;snapshot:Snapshot|null}>()
  const snapshot=presence?.attempt===attempt?presence.snapshot:undefined
  const count=snapshot?.count
  const lines=[...new Set(snapshot?.positions.filter(p=>p.revision===revision&&p.line<=(lineCount??0)).map(p=>p.line))].sort((a,b)=>a-b)
  useEffect(()=>{
    let active=true
    let disconnect:(()=>void)|undefined
    const key=crypto.randomUUID()
    // Renew the room subscription periodically so Supabase rechecks workspace membership.
    const interval=setInterval(()=>reconnect(n=>n+1),60_000)
    const update=(snapshot:Snapshot|null)=>{if(active)setPresence({attempt,snapshot})}
    async function connect(){
      const url=import.meta.env.VITE_SUPABASE_URL
      const publishableKey=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
      if(!sessionKey.safeParse(documentId).success || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url??'') ||
        !/^sb_publishable_[\w-]+$/.test(publishableKey??'')){update(null);return}
      const {createClient}=await import('@supabase/supabase-js')
      if(!active)return
      const client=createClient(url,publishableKey,{accessToken:()=>getTokenRef.current()})
      disconnect=()=>{void client.removeAllChannels().finally(()=>client.realtime.disconnect()).catch(()=>{})}
      await client.realtime.setAuth()
      if(!active)return
      let tracked=false
      let generation=0
      let published:Position|undefined
      const room=client.channel('taskflow:document:'+documentId,{config:{private:true,presence:{key}}})
      function sync(){
        if(tracked)update(summarizePresence(room.presenceState(),key))
      }
      publish.current=value=>{
        if(!active||!tracked||(published?.revision===value?.revision&&published?.line===value?.line))return
        // Only revision and line are sent. Never send draft text or user identifiers.
        const expected=generation
        published=value
        const fail=()=>{if(active&&expected===generation){tracked=false;update(null)}}
        void room.track(value??{}).then(result=>{if(result!=='ok')fail()}).catch(fail)
      }
      room.on('presence',{event:'sync'},sync).subscribe(status=>{
        const subscription=++generation
        tracked=false
        if(!active)return
        if(status!=='SUBSCRIBED'){update(null);return}
        const initial=position.current
        void room.track(initial??{}).then(result=>{
          if(!active||subscription!==generation)return
          if(result==='ok'){published=initial;tracked=true;sync();if(position.current!==initial)publish.current?.(position.current)}
          else update(null)
        }).catch(()=>{if(subscription===generation)update(null)})
      })
    }
    void connect().catch(()=>update(null))
    return ()=>{active=false;publish.current=undefined;clearInterval(interval);disconnect?.()}
  },[attempt,documentId])
  return <><p role="status" className="text-xs text-muted-foreground">
    {snapshot===null?'Editor presence unavailable.':count===undefined?'Connecting editor presence…':
      count===0?'No other editing sessions connected.':count===1?'1 other editing session connected.':count+' other editing sessions connected.'}
  </p>
    {!!lines.length&&<p className="text-xs text-muted-foreground">
      Collaborator {lines.length===1?'on line':'positions on lines'} {lines.join(', ')} of the saved revision.
    </p>}
  </>
}
