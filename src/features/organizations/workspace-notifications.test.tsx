// @vitest-environment jsdom
import { useContext } from 'react'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkspaceNotifications } from './workspace-notifications'
import { InboxContext, useInboxPreferences } from './use-inbox'

const socket = vi.hoisted(() => ({
  auth: vi.fn(async()=>{}),
  signal: vi.fn<(message: {event:string}) => void>(),
  status: vi.fn<(status: string) => void>(),
  channel: vi.fn(),
  disconnect: vi.fn(),
  alert: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: socket.alert }))
vi.mock('@clerk/react', () => ({ useAuth: () => ({ userId: 'member', getToken: async () => 'fixture' }) }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    realtime: { setAuth: socket.auth, disconnect: socket.disconnect },
    removeAllChannels: async () => {},
    channel: socket.channel.mockImplementation(() => ({
      on: (_type: string, _filter: unknown, signal: (message: {event:string}) => void) => {
        socket.signal.mockImplementation(signal)
        return { subscribe: (status: (value: string) => void) => socket.status.mockImplementation(status) }
      },
    })),
  }),
}))

function Indicator() {
  const {scope,live,unread,reconnect} = useContext(InboxContext)
  const {setMuted} = useInboxPreferences(scope)
  return <><button onClick={() => setMuted(true)}>{live ? 'Live' : 'Polling'} {unread}</button>{reconnect && <button onClick={reconnect}>Reconnect</button>}</>
}
function mount(enabled:boolean) {
  const org = crypto.randomUUID()
  const entries = [{id:crypto.randomUUID(),read:false}]
  const inbox = vi.fn(() => Response.json({data: entries}))
  vi.stubEnv('VITE_WORKSPACE_REALTIME_ENABLED', String(enabled))
  vi.stubEnv('VITE_SUPABASE_URL','https://test.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','sb_publishable_fixture')
  vi.stubGlobal('fetch', async (url:string) => url.endsWith(import.meta.env.VITE_ISSUE_ALERTS_ENABLED==='true'?'/notifications':'/inbox') ? inbox() :
    Response.json({data:[{id:org,ownerId:'member'}]}))
  const cache = new QueryClient()
  const view = render(<MemoryRouter><QueryClientProvider client={cache}>
    <WorkspaceNotifications><Indicator/></WorkspaceNotifications>
  </QueryClientProvider></MemoryRouter>)
  return {org,entries,inbox,cache,...view}
}
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

it('keeps polling available and suppresses historical alerts when disabled',async()=>{
  mount(false)
  await screen.findByText('Polling 1')
  expect(socket.channel).not.toHaveBeenCalled()
  expect(socket.alert).not.toHaveBeenCalled()
})

it('coalesces private broadcasts, reconciles on reconnect and respects mute and cleanup',async()=>{
  const {org,entries,inbox,unmount}=mount(true)
  await screen.findByText('Polling 1')
  await waitFor(()=>expect(socket.channel).toHaveBeenCalledWith('taskflow:inbox:'+org+':member',{config:{private:true}}))
  entries.push({id:crypto.randomUUID(),read:false})
  act(()=>{ socket.status('SUBSCRIBED'); socket.signal({event:'changed'}); socket.signal({event:'changed'}) })
  await screen.findByText('Live 2')
  expect(inbox).toHaveBeenCalledTimes(2)
  expect(socket.alert).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Live 2'))
  act(()=>socket.status('CHANNEL_ERROR'))
  await screen.findByText('Polling 2')
  entries.push({id:crypto.randomUUID(),read:false})
  act(()=>socket.status('SUBSCRIBED'))
  await screen.findByText('Live 3')
  expect(socket.alert).toHaveBeenCalledTimes(1)
  unmount()
  await waitFor(()=>expect(socket.disconnect).toHaveBeenCalledTimes(1))
})

it('recovers from initial authentication failure and closes old channels when back online',async()=>{
  socket.auth.mockRejectedValueOnce(new Error('offline'))
  const {unmount}=mount(true)
  await screen.findByText('Polling 1')
  await waitFor(()=>expect(socket.auth).toHaveBeenCalledOnce())
  expect(socket.channel).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Reconnect'))
  await waitFor(()=>expect(socket.channel).toHaveBeenCalledOnce())
  const stale=socket.status.getMockImplementation()!
  act(()=>window.dispatchEvent(new Event('online')))
  await waitFor(()=>expect(socket.channel).toHaveBeenCalledTimes(2))
  act(()=>stale('SUBSCRIBED'))
  expect(screen.queryByText('Live 1')).toBeNull()
  act(()=>socket.status('SUBSCRIBED'))
  await screen.findByText('Live 1')
  unmount()
  await waitFor(()=>expect(socket.disconnect).toHaveBeenCalledTimes(3))
  act(()=>window.dispatchEvent(new Event('online')))
  expect(socket.auth).toHaveBeenCalledTimes(3)
})

it('coalesces project and document events without refreshing another member, workspace or billing', async () => {
  const {org,cache} = mount(true)
  await waitFor(() => expect(socket.channel).toHaveBeenCalled())
  const current = [
    ['project-work','member',org,'list'], ['documents','member',org],
    ['workspace-content','member',org,'text'], ['issue-comments','member','/'+org+'/projects/one'],
  ]
  const isolated = [
    ['project-work','other',org], ['documents','member','elsewhere'],
    ['issue-comments','member','/'+org+'extra/projects/one'], ['billing','member',org],
  ]
  for (const key of [...current,...isolated]) cache.setQueryData(key, [])
  act(() => {
    socket.signal({event:'project'})
    socket.signal({event:'documents'})
  })
  await waitFor(() => {
    for (const key of current) expect(cache.getQueryState(key)?.isInvalidated).toBe(true)
  })
  for (const key of isolated) expect(cache.getQueryState(key)?.isInvalidated).toBe(false)
})

it('reconciles the current workspace on browser reconnect without a realtime channel',async()=>{
  const {org,cache,inbox,unmount}=mount(false)
  await screen.findByText('Polling 1')
  const current = ['workspace-content','member',org,'api']
  const other = ['workspace-content','member',org+'-other','api']
  const otherActor = ['project-work','other',org]
  const billing = ['billing','member',org]
  for(const key of [current,other,otherActor,billing]) cache.setQueryData(key, [])
  act(()=>{
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(()=>{
    expect(cache.getQueryState(current)?.isInvalidated).toBe(true)
    expect(inbox).toHaveBeenCalledTimes(2)
  })
  for(const key of [other,otherActor,billing]) expect(cache.getQueryState(key)?.isInvalidated).toBe(false)
  expect(socket.channel).not.toHaveBeenCalled()
  act(()=>window.dispatchEvent(new Event('online')))
  unmount()
  await new Promise(resolve=>setTimeout(resolve,300))
  expect(inbox).toHaveBeenCalledTimes(2)
})
