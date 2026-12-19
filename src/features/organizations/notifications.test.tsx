// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { DiscussionInbox } from './discussion-inbox'

vi.mock('@clerk/react',()=>({useAuth:()=>({getToken:async()=>'fixture'})}))
vi.mock('./use-inbox',async importOriginal=>({...await importOriginal<typeof import('./use-inbox')>(),alertsEnabled:true}))
afterEach(()=>{cleanup(); localStorage.clear(); vi.unstubAllGlobals()})

function openInbox(){
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <DiscussionInbox org="org" userId="reader"/>
  </QueryClientProvider></MemoryRouter>)
}

it('filters mentions, marks the selected event read and navigates earlier history',async()=>{
  const entries=Array.from({length:50},(_,i)=>({
    id:crypto.randomUUID(),kind:i===0?'mention':'assignment',read:false,title:'Review '+i,body:'Alert '+i,
    itemId:'test',projectId:'project',project:'Launch',createdAt:new Date().toISOString(),
  }))
  const mark=vi.fn()
  vi.stubGlobal('fetch',async (url:string,init:RequestInit)=>{
    if(url.endsWith('/notifications/read')){
      mark(JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    if(url.endsWith('?before='+entries[49].id)) return Response.json({data:[{...entries[0],title:'Previous page'}]})
    return Response.json({data:entries})
  })
  openInbox()
  fireEvent.click(await screen.findByText('Mentions'))
  expect(screen.queryByText('Alert 2')).toBeNull()
  fireEvent.click(screen.getByText('Alert 0'))
  await waitFor(()=>expect(mark).toHaveBeenCalledWith({ids:[entries[0].id]}))
  expect(screen.getByText('Open issue').getAttribute('href')).toBe('/organizations/org?project=project&issue=test')
  fireEvent.click(screen.getByText('Older'))
  await screen.findByText('Alert 0')
  fireEvent.click(screen.getByText('Newer'))
  await screen.findByText('Older')
})

it('saves category preferences and requests push permission only after a click',async()=>{
  let muted:string[]=[]
  const permission=vi.fn(async()=>'granted')
  const endpoint='https://web.push.apple.com/'+'a'.repeat(64)
  const subscribe=vi.fn(async()=>({endpoint}))
  const manager={getSubscription:async()=>null,subscribe}
  vi.stubGlobal('isSecureContext',true)
  vi.stubGlobal('Notification',{requestPermission:permission})
  vi.stubGlobal('PushManager',class {})
  vi.stubGlobal('navigator',{serviceWorker:{register:vi.fn(),getRegistration:async()=>null,ready:Promise.resolve({pushManager:manager})}})
  const enable=vi.fn()
  vi.stubGlobal('fetch',async (url:string,init:RequestInit)=>{
    if(url.endsWith('/settings')){
      if(init.method==='PUT') muted=JSON.parse(String(init.body)).muted
      return Response.json({data:{muted,publicKey:'fixture'}})
    }
    if(url.endsWith('/push/enable')){
      enable(JSON.parse(String(init.body)))
      return Response.json({data:true})
    }
    return Response.json({data:[]})
  })
  openInbox()
  fireEvent.click(await screen.findByText('Preferences'))
  fireEvent.click(await screen.findByLabelText('Status changes'))
  await waitFor(()=>expect(muted).toEqual(['status']))
  expect(permission).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByText('Enable push'))
  await screen.findByText('Disable push')
  expect(enable).toHaveBeenCalledWith({endpoint})
  expect(permission).toHaveBeenCalledOnce()
})

it('allows remote removal only after confirmation even on a browser without push',async()=>{
  const confirm=vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm',confirm)
  vi.stubGlobal('isSecureContext',false)
  const remove=vi.fn()
  vi.stubGlobal('fetch',async (url:string,init:RequestInit)=>{
    if(url.endsWith('/settings')) return Response.json({data:{muted:[],publicKey:null,deviceCount:remove.mock.calls.length?0:2}})
    if(url.endsWith('/push/disable-all')){
      remove(url,init.method,JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    return Response.json({data:[]})
  })
  openInbox()
  fireEvent.click(await screen.findByText('Preferences'))
  const button=await screen.findByText('Disable on all browsers')
  fireEvent.click(button)
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(button)
  await waitFor(()=>expect(remove).toHaveBeenCalledWith('/api/v1/organizations/org/notifications/push/disable-all','POST',{confirm:true}))
  await waitFor(()=>expect(screen.queryByText('Disable on all browsers')).toBeNull())
})

it('previews locally without requesting permission or sending a server push',async()=>{
  const showNotification=vi.fn()
  const registration={showNotification,pushManager:{getSubscription:async()=>({endpoint:'fixture'})}}
  vi.stubGlobal('navigator',{serviceWorker:{getRegistration:async()=>registration}})
  vi.stubGlobal('Notification',{permission:'granted'})
  vi.stubGlobal('isSecureContext',true)
  vi.stubGlobal('PushManager',class {})
  const fetchMock=vi.fn(async(url:string)=>Response.json({data:url.endsWith('/settings')?
    {muted:[],publicKey:'fixture',deviceCount:1}:url.endsWith('/push/check')?true:[]}))
  vi.stubGlobal('fetch',fetchMock)
  openInbox()
  fireEvent.click(await screen.findByText('Preferences'))
  const preview=await screen.findByText('Preview on this browser')
  const before=fetchMock.mock.calls.length
  expect(showNotification).not.toHaveBeenCalled()
  fireEvent.click(preview)
  await screen.findByText(/Preview requested locally/)
  expect(showNotification).toHaveBeenCalledOnce()
  expect(fetchMock).toHaveBeenCalledTimes(before)
})

it.each([true,false])('only reports acceptance when the push gateway confirms it (%s)',async accepted=>{
  const endpoint='https://web.push.apple.com/'+crypto.randomUUID()
  const registration={pushManager:{getSubscription:async()=>({endpoint})}}
  vi.stubGlobal('navigator',{serviceWorker:{getRegistration:async()=>registration}})
  vi.stubGlobal('Notification',{permission:'granted'})
  vi.stubGlobal('isSecureContext',true)
  vi.stubGlobal('PushManager',class {})
  const send=vi.fn()
  vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
    if(url.endsWith('/push/test')){
      send(init.method,JSON.parse(String(init.body)))
      return accepted?Response.json({data:{accepted:true}}):Response.json({error:{message:'Provider unavailable'}},{status:502})
    }
    return Response.json({data:url.endsWith('/settings')?
      {muted:[],publicKey:'fixture',deviceCount:1}:url.endsWith('/push/check')?true:[]})
  })
  openInbox()
  fireEvent.click(await screen.findByText('Preferences'))
  const test=await screen.findByText('Send test push')
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(test)
  await screen.findByText(accepted?/Provider accepted the test/:/Provider unavailable/)
  expect(send).toHaveBeenCalledWith('POST',{endpoint})
  expect(send).toHaveBeenCalledOnce()
  expect(test.hasAttribute('disabled')).toBe(true)
  if(!accepted) expect(screen.queryByText(/Provider accepted/)).toBeNull()
})
