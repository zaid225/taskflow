import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { kinds, type AlertSettings, type AlertKind } from '../../../shared/schemas/notifications'
import { useOrganizationApi } from './use-workspaces'

const labels:Record<AlertKind,string>={
  assignment:'Assignments', status:'Status changes', priority:'Priority changes',
  due:'Due today (IST)', mention:'Mentions', reply:'Replies to me', comment:'Other comments',
}

export function NotificationSettings({org,user}:{org:string;user:string}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const path='/'+org+'/notifications/settings'
  const queryKey=['notification-settings',user,org]
  const settings=useQuery({queryKey,queryFn:()=>api<AlertSettings>(path),gcTime:0,retry:false})
  const save=useMutation({
    mutationFn:(muted:AlertKind[])=>api(path,'PUT',{muted}),
    onSuccess:async()=>{
      await cache.invalidateQueries({queryKey})
      toast.success('Notification preferences saved')
    },
    onError:()=>toast.error('Could not save preferences. Try again.'),
  })
  if(settings.isPending) return <p role="status">Loading preferences…</p>
  if(settings.isError) return <Button onClick={()=>void settings.refetch()}>Retry preferences</Button>
  const {muted,publicKey,deviceCount}=settings.data
  return <section className="space-y-4 border-b bg-muted/30 p-4">
    <fieldset disabled={save.isPending} className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-4">
      <legend className="mb-1 font-semibold">Notify me in this workspace</legend>
      {kinds.map(kind=><label key={kind} className="flex min-h-10 items-center gap-2">
        <input type="checkbox" className="size-4 accent-primary" checked={!muted.includes(kind)}
          onChange={e=>save.mutate(e.target.checked?muted.filter(k=>k!==kind):[...muted,kind])}/>
        {labels[kind]}
      </label>)}
    </fieldset>
    <p className="text-xs text-muted-foreground">Changes apply to future notifications on all devices. Status and priority alerts cover assigned and followed issues. Mentions take precedence over replies.</p>
    <PushControl key={user+':'+org} org={org} user={user} publicKey={publicKey} deviceCount={deviceCount}/>
  </section>
}

function PushControl({org,user,publicKey,deviceCount}:{org:string;user:string;publicKey:string|null;deviceCount:number}) {
  const supported=window.isSecureContext && 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator
  const path='/'+org+'/notifications/push/'
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const queryKey=['browser-push',user,org]
  const state=useQuery({queryKey,enabled:supported,retry:false,gcTime:0,queryFn:async()=>{
    const registration=await navigator.serviceWorker.getRegistration('/')
    const sub=await registration?.pushManager.getSubscription()
    return sub ? api<boolean>(path+'check','POST',{endpoint:sub.endpoint}) : false
  }})
  const [cooldown,setCooldown]=useState(false)
  useEffect(()=>{
    if(!cooldown) return
    const timer=setTimeout(()=>setCooldown(false),60000)
    return ()=>clearTimeout(timer)
  },[cooldown])
  const testPush=useMutation({
    retry:false,
    mutationFn:async()=>{
      const registration=await navigator.serviceWorker.getRegistration('/')
      const sub=await registration?.pushManager.getSubscription()
      if(!sub || Notification.permission!=='granted') throw new Error('Check browser permissions and enable push again.')
      setCooldown(true)
      const result=await api<{accepted:boolean}>(path+'test','POST',{endpoint:sub.endpoint})
      if(result?.accepted!==true) throw new Error('The provider did not confirm acceptance.')
    },
  })
  const change=useMutation({
    onMutate:()=>{testPush.reset();preview.reset()},
    mutationFn:async(enable:boolean|'all')=>{
      if(enable==='all'){
        await api(path+'disable-all','POST',{confirm:true})
        return false
      }
      if(enable && await Notification.requestPermission()!=='granted') throw new Error()
      await navigator.serviceWorker.register('/taskflow-push.js')
      const manager=(await navigator.serviceWorker.ready).pushManager
      const current=await manager.getSubscription()
      const sub=current ?? (enable && publicKey ? await manager.subscribe({
        userVisibleOnly:true,applicationServerKey:publicKey,
      }) : null)
      if(!sub) return false
      return api<boolean>(path+(enable?'enable':'disable'),'POST',{endpoint:sub.endpoint})
    },
    onSuccess:async(enabled,action)=>{
      await cache.cancelQueries({queryKey})
      cache.setQueryData(queryKey,enabled)
      await cache.invalidateQueries({queryKey:['notification-settings',user,org]})
      toast.success(action==='all'?'Push disabled on all your browsers for this workspace':enabled?'Browser push enabled':'Browser push disabled for this workspace')
    },
    onError:()=>toast.error('Could not update push. Check browser permissions and try again.'),
  })
  const preview=useMutation({
    mutationFn:async()=>{
      const registration=await navigator.serviceWorker.getRegistration('/')
      if(!registration || Notification.permission!=='granted') throw new Error()
      await registration.showNotification('TaskFlow preview',{
        body:'Local browser preview only. Open your workspace inbox.',
        icon:'/taskflow.svg',tag:'taskflow-preview',
      })
    },
    onError:()=>toast.error('Preview unavailable. Check browser and system notification permissions.'),
  })
  const revoke = deviceCount>0 && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
    <span>{deviceCount} registered {deviceCount===1?'browser':'browsers'} in this workspace</span>
    <Button size="sm" variant="outline" disabled={change.isPending || testPush.isPending} onClick={()=>{
      if(window.confirm('Disable push on all your browsers for this workspace? You can enable each browser again later.')) change.mutate('all')
    }}>Disable on all browsers</Button>
  </div>
  if(!supported) return <>{revoke}<p>Browser push requires a supported browser and secure connection.</p></>
  if(state.isError) return <>{revoke}<Button onClick={()=>void state.refetch()}>Retry browser settings</Button></>
  if(state.isPending) return <p role="status">Checking this browser…</p>
  return <><div className="flex flex-wrap items-center gap-3 border-t pt-3">
    <div className="mr-auto max-w-lg">
      <strong>Browser push</strong>
      <p className="text-xs text-muted-foreground">Generic alerts on this device, even after sign-out. Disable before sharing this browser. Muting in-app alerts does not mute push.</p>
    </div>
    {!state.data && !publicKey ? <span>Push is not configured</span> :
      !state.data && Notification.permission==='denied' ? <span>Allow notifications in browser settings</span> :
      <Button size="sm" variant="outline" disabled={change.isPending || state.isFetching || testPush.isPending}
        onClick={()=>change.mutate(!state.data)}>{change.isPending?'Updating…':state.data?'Disable push':'Enable push'}</Button>}
    {state.data && <Button size="sm" variant="outline" disabled={preview.isPending || change.isPending}
      onClick={()=>preview.mutate()}>Preview on this browser</Button>}
    {state.data && publicKey && <Button size="sm" disabled={testPush.isPending || change.isPending || cooldown}
      onClick={()=>testPush.mutate()}>{testPush.isPending?'Sending…':cooldown?'Test available in a minute':'Send test push'}</Button>}
    {testPush.isSuccess && <p role="status" className="w-full text-xs text-muted-foreground">
      Provider accepted the test. Check this device for a TaskFlow notification.
    </p>}
    {testPush.isError && <p role="alert" className="w-full text-sm text-destructive">{testPush.error.message}</p>}
    {preview.isSuccess && <p role="status" className="w-full text-xs text-muted-foreground">
      Preview requested locally. Use Send test push to check provider delivery.
    </p>}
  </div>{revoke}</>
}
