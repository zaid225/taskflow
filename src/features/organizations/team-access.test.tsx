// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkspaceTeams } from './workspace-teams'
import { WorkspaceRules } from './workspace-rules'

vi.mock('@clerk/react',()=>({useAuth:()=>({userId:'owner',getToken:async()=>'fixture'})}))
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

const id=crypto.randomUUID()
const person={id:crypto.randomUUID(),userId:'Engineer'}
const directory={id,name:'Studio',ownerId:'owner',people:[person],invitations:[]}
function mountTeams(){
  const writes:unknown[]=[]
  vi.stubGlobal('fetch',async (_url:string,init:RequestInit)=>{
    if(init.body)writes.push(JSON.parse(String(init.body)))
    return Response.json({data:[]})
  })
  render(<QueryClientProvider client={new QueryClient()}><WorkspaceTeams directory={directory}/></QueryClientProvider>)
  return writes
}

it('defaults to private and keeps a filtered guest separate from editor grants',async()=>{
  const writes=mountTeams()
  const create=await screen.findByText('New team')
  await waitFor(()=>expect(create.hasAttribute('disabled')).toBe(false))
  fireEvent.click(create)
  fireEvent.change(screen.getByPlaceholderText('Engineering'),{target:{value:'Design'}})
  fireEvent.change(screen.getByPlaceholderText('ENG'),{target:{value:'des'}})
  fireEvent.change(screen.getByLabelText('Role for Engineer'),{target:{value:'Guest'}})
  fireEvent.change(screen.getByLabelText('Find workspace members'),{target:{value:'absent'}})
  expect(screen.getByText('No matching members.')).toBeTruthy()
  fireEvent.click(screen.getByText('Save team'))
  await waitFor(()=>expect(writes).toMatchObject([{members:[],space:{prefix:'DES',private:true,guests:[person.id]}}]))
})

it('cancels workspace-wide preview without writing',async()=>{
  const writes=mountTeams()
  vi.spyOn(window,'confirm').mockReturnValue(false)
  const create=await screen.findByText('New team')
  await waitFor(()=>expect(create.hasAttribute('disabled')).toBe(false))
  fireEvent.click(create)
  fireEvent.change(screen.getByPlaceholderText('Engineering'),{target:{value:'Design'}})
  fireEvent.change(screen.getByPlaceholderText('ENG'),{target:{value:'DES'}})
  fireEvent.click(screen.getByLabelText(/Private team/))
  fireEvent.click(screen.getByText('Save team'))
  expect(window.confirm).toHaveBeenCalledOnce()
  expect(writes).toEqual([])
})

it('reorders custom statuses within a stage without changing IDs',async()=>{
  const lanes=['Review','Verify'].map(name=>({id:crypto.randomUUID(),name,color:'indigo',base:'in_progress'}))
  const writes:unknown[]=[]
  vi.stubGlobal('fetch',async (_url:string,init:RequestInit)=>{
    if(init.body)writes.push(JSON.parse(String(init.body)))
    return Response.json({data:{lanes,revision:0,labels:[],rule:null,names:{todo:'Todo',in_progress:'Started',done:'Done'}}})
  })
  render(<QueryClientProvider client={new QueryClient()}><WorkspaceRules org={id} userId="owner" team={crypto.randomUUID()}/></QueryClientProvider>)
  fireEvent.click(await screen.findByLabelText('Move Verify up'))
  fireEvent.click(screen.getByText('Save rules'))
  await waitFor(()=>expect(writes).toMatchObject([{lanes:[lanes[1],lanes[0]]}]))
})
