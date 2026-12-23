// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DocumentPresence } from './document-presence'
import { summarizePresence } from './document-presence-state'

const socket=vi.hoisted(()=>({
  channel:vi.fn(), disconnect:vi.fn(), track:vi.fn(async()=> 'ok'),
  subscribe:vi.fn<(value:string)=>void>(), sync:vi.fn(), state:vi.fn(),
}))
vi.mock('@clerk/react',()=>({useAuth:()=>({getToken:async()=> 'fixture'})}))
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({
  realtime:{setAuth:async()=>{},disconnect:socket.disconnect},removeAllChannels:async()=>{},
  channel:socket.channel.mockImplementation(()=>{
    const room={
      on:(_type:string,_filter:unknown,handler:()=>void)=>{socket.sync.mockImplementation(handler);return room},
      subscribe:(handler:(value:string)=>void)=>socket.subscribe.mockImplementation(handler),
      track:socket.track,presenceState:socket.state,
    }
    return room
  }),
})}))
afterEach(()=>{cleanup();vi.unstubAllEnvs()})

it('tracks no identity or content, counts other sessions and clears the connection on exit',async()=>{
  vi.stubEnv('VITE_SUPABASE_URL','https://fixture.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','sb_publishable_fixture')
  const id=crypto.randomUUID()
  const view=render(<DocumentPresence documentId={id} revision={7} lineCount={3}/>)
  await waitFor(()=>expect(socket.channel).toHaveBeenCalledOnce())
  const own=socket.channel.mock.calls[0][1].config.presence.key
  expect(socket.channel).toHaveBeenCalledWith('taskflow:document:'+id,{config:{private:true,presence:{key:own}}})
  const other=crypto.randomUUID()
  socket.state.mockReturnValue({[own]:[{}],[other]:[{revision:7,line:2}]})
  await act(async()=>{socket.subscribe('SUBSCRIBED')})
  expect(socket.track).toHaveBeenCalledWith({})
  expect(screen.getByText('1 other editing session connected.')).toBeTruthy()
  expect(screen.getByText(/on line 2/)).toBeTruthy()
  socket.state.mockReturnValue({[own]:[{}],[other]:[{revision:8,line:2}]})
  act(()=>socket.sync())
  expect(screen.queryByText(/on line 2/)).toBeNull()
  view.rerender(<DocumentPresence documentId={id} revision={7} line={3} lineCount={3}/>)
  await waitFor(()=>expect(socket.track).toHaveBeenLastCalledWith({revision:7,line:3}),{timeout:1800})
  view.rerender(<DocumentPresence documentId={id} revision={undefined} line={3} lineCount={3}/>)
  await waitFor(()=>expect(socket.track).toHaveBeenLastCalledWith({}),{timeout:1800})
  act(()=>socket.subscribe('CHANNEL_ERROR'))
  expect(screen.getByText('Editor presence unavailable.')).toBeTruthy()
  view.unmount()
  await waitFor(()=>expect(socket.disconnect).toHaveBeenCalledOnce())
})


it('ignores invalid session keys and positions outside the wire format',()=>{
  const own=crypto.randomUUID(), other=crypto.randomUUID()
  expect(summarizePresence({
    [own]:[{revision:3,line:1}],
    [other]:[{revision:3,line:0}],
    invalid:[{revision:3,line:2}],
    [crypto.randomUUID()]:[{revision:2,line:4,name:'untrusted text'}],
  },own)).toEqual({count:2,positions:[{revision:2,line:4}]})
})
