// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Documents } from './documents'
import { WorkspaceSearch } from './workspace-search'

const api=vi.hoisted(()=>vi.fn())
vi.mock('./use-workspaces',()=>({
  useOrganizationApi:()=>api,
  useProjects:()=>({isSuccess:true,data:[]}),
}))
afterEach(()=>{cleanup();api.mockReset()})

function setup(){
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}})
  return function page(content:React.ReactNode){
    return <QueryClientProvider client={client}><MemoryRouter initialEntries={['/organizations/org']}>{content}</MemoryRouter></QueryClientProvider>
  }
}

it('formats document content with slash commands and previews safe text without saving',async()=>{
  api.mockResolvedValue([])
  render(setup()(<Documents org="org" userId="a"/>))
  fireEvent.click(await screen.findByText('New document'))
  const field=screen.getByLabelText('Content') as HTMLTextAreaElement
  expect(field.maxLength).toBe(8000)
  fireEvent.change(field,{target:{value:'/bold'}})
  fireEvent.keyDown(field,{key:'Enter'})
  expect(field.value).toBe('**Text**')
  fireEvent.click(screen.getByText('Preview'))
  expect(screen.getByText('Text').tagName).toBe('STRONG')
  expect(api).toHaveBeenCalledTimes(1)
})

it('recovers a stale edit into a new document without overwriting the shared original',async()=>{
  const original={id:crypto.randomUUID(),title:'Shared',body:'First',revision:1}
  let latest=original
  api.mockImplementation(async(path,method,input)=>{
    if(method==='PUT'){
      if(input.revision)throw new Error('Conflict')
      return {...input,revision:1}
    }
    return path.endsWith('/documents')?[latest]:latest
  })
  render(setup()(<Documents org="org" userId="a" initial={original.id}/>))
  fireEvent.click(await screen.findByText('Edit document'))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Local edits'}})
  latest={...original,revision:2,body:'Another writer'}
  fireEvent.click(screen.getByText('Save document'))
  fireEvent.click(await screen.findByText(/Compare with latest/))
  expect(screen.getByText('Another writer')).toBeTruthy()
  fireEvent.click(screen.getByText('Keep my edits as a new draft'))
  fireEvent.click(screen.getByText('Save document'))
  await waitFor(()=>expect(api.mock.calls.filter(call=>call[1]==='PUT')).toHaveLength(2))
  const copy=api.mock.calls.filter(call=>call[1]==='PUT')[1][2]
  expect(copy).toMatchObject({body:'Local edits',revision:0})
  expect(copy.id).not.toBe(original.id)
  await screen.findByText('Local edits')
})

it('debounces content search, opens the matching issue and clears previous hits immediately',async()=>{
  api.mockImplementation(async path=>path.endsWith('/documents')?[]:{
    documents:[],descriptions:[],comments:[{id:'item',commentId:'msg',projectId:'project',title:'Review',excerpt:'Quick test'}],
  })
  const wrap=setup()
  const page=(search:string)=>wrap(<WorkspaceSearch org="org" userId="a" search={search}/>)
  const view=render(page('te'))
  view.rerender(page('test'))
  expect((await screen.findByRole('link')).getAttribute('href')).toBe('/organizations/org?project=project&issue=item&full=1')
  expect(screen.getByText('test').tagName).toBe('MARK')
  expect(api).toHaveBeenCalledWith('/org/search','POST',{text:'test'})
  view.rerender(page('t'))
  expect(screen.queryByRole('link')).toBeNull()
  expect(api.mock.calls.filter(call=>call[1]==='POST')).toHaveLength(1)
})

it('publishes edits only after opting in and continues on the saved revision',async()=>{
  let latest={id:crypto.randomUUID(),title:'Sync',body:'Draft',revision:1}
  api.mockImplementation(async(path,method,input)=>{
    if(method==='PUT'){latest={...input,revision:input.revision+1};return {...latest,updatedAt:'now'}}
    return path.endsWith('/documents')?[latest]:latest
  })
  render(setup()(<Documents org="org" userId="a" initial={latest.id}/>))
  fireEvent.click(await screen.findByText('Edit document'))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Second draft'}})
  expect(api.mock.calls.some(call=>call[1]==='PUT')).toBe(false)
  fireEvent.click(screen.getByLabelText(/Co-edit/))
  await screen.findByText('Up to date · v2',{}, {timeout:4000})
  expect(latest.body).toBe('Second draft')
  expect(api.mock.calls.filter(call=>call[1]==='PUT')).toHaveLength(1)
})
