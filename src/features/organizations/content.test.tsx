// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { IssueThread } from './issue-thread'
import { Documents } from './documents'
import { WorkspaceApiError } from './use-workspaces'
import { WorkspaceSearch } from './workspace-search'

const deviceDraft = vi.hoisted(() => ({
  read: vi.fn<() => Promise<unknown>>().mockResolvedValue(null),
  write: vi.fn(),
  remove: vi.fn(),
}))
vi.mock('./document-drafts', () => ({
  readDeviceDraft: deviceDraft.read,
  saveDeviceDraft: deviceDraft.write,
  removeDeviceDraft: deviceDraft.remove,
}))

vi.mock('@clerk/react',()=>({useAuth:()=>({userId:'a',getToken:async()=> 'fixture'})}))

const api=vi.hoisted(()=>vi.fn())
vi.mock('./use-workspaces',async (original)=>({
  ...await original<typeof import('./use-workspaces')>(),
  useOrganizationApi:()=>api,
  useProjects:()=>({isSuccess:true,data:[]}),
}))
afterEach(()=>{
  cleanup()
  api.mockReset()
  deviceDraft.read.mockReset().mockResolvedValue(null)
  deviceDraft.write.mockReset()
  deviceDraft.remove.mockReset()
  vi.unstubAllGlobals()
})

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

it('saves an unfinished draft on this device and restores it without publishing',async()=>{
  api.mockImplementation(async path=>{
    if(path.endsWith('/documents'))return []
    throw new WorkspaceApiError('Document unavailable.','NOT_FOUND')
  })
  const view=render(setup()(<Documents org="org" userId="a"/>))
  fireEvent.click(await screen.findByText('New document'))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Work in progress'}})
  deviceDraft.write.mockImplementation(async(_user,_org,draft)=>{
    const stored={receipt:crypto.randomUUID(),draft}
    deviceDraft.read.mockResolvedValue(stored)
    return stored
  })
  const button=screen.getByRole<HTMLButtonElement>('button',{name:'Save on this device'})
  await waitFor(()=>expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await screen.findByText('On this device · Untitled draft')
  expect(deviceDraft.write).toHaveBeenCalledWith('a','org',expect.objectContaining({body:'Work in progress',revision:0}),undefined)
  view.unmount()
  render(setup()(<Documents org="org" userId="a"/>))
  fireEvent.click(await screen.findByRole('button',{name:'Restore draft'}))
  expect((await screen.findByLabelText<HTMLTextAreaElement>('Content')).value).toBe('Work in progress')
  expect(api.mock.calls.some(call=>call[1]==='PUT')).toBe(false)
})

it('recognizes a server-confirmed new draft after the original save response was lost',async()=>{
  const saved={id:crypto.randomUUID(),title:'Release notes',body:'Already published',revision:1}
  const receipt=crypto.randomUUID()
  deviceDraft.read.mockResolvedValue({receipt,draft:{...saved,revision:0}})
  deviceDraft.remove.mockImplementation(async()=>{deviceDraft.read.mockResolvedValue(null)})
  api.mockImplementation(async path=>path.endsWith('/documents')?[]:saved)
  render(setup()(<Documents org="org" userId="a"/>))
  fireEvent.click(await screen.findByRole('button',{name:'Restore draft'}))
  await screen.findByRole('heading',{name:'Release notes'})
  await waitFor(()=>expect(deviceDraft.remove).toHaveBeenCalledWith('a','org',receipt))
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Restore draft'})).toBeNull())
  expect(api).toHaveBeenCalledWith('/org/documents/'+saved.id)
  expect(api.mock.calls.some(call=>call[1]==='PUT')).toBe(false)
})

it('requires a fresh document read to restore an existing device draft',async()=>{
  const id=crypto.randomUUID()
  const latest={id,title:'Planning',body:'Remote changes',revision:2}
  deviceDraft.read.mockResolvedValue({receipt:crypto.randomUUID(),draft:{...latest,body:'Local changes',revision:1}})
  api.mockImplementation(async path=>{
    if(path.endsWith('/documents'))return []
    throw new WorkspaceApiError('Document unavailable.','NOT_FOUND')
  })
  render(setup()(<Documents org="org" userId="a"/>))
  fireEvent.click(await screen.findByRole('button',{name:'Restore draft'}))
  await screen.findByRole('alert')
  expect(screen.queryByLabelText('Content')).toBeNull()
  expect(api).toHaveBeenCalledWith('/org/documents/'+id)
  api.mockImplementation(async path=>path.endsWith('/documents')?[]:latest)
  fireEvent.click(screen.getByRole('button',{name:'Restore draft'}))
  expect((await screen.findByLabelText<HTMLTextAreaElement>('Content')).value).toBe('Local changes')
  await screen.findByText(/Another editor saved v2/)
  expect(screen.getByRole<HTMLButtonElement>('button',{name:'Save document'}).disabled).toBe(true)
  expect(api.mock.calls.some(call=>call[1]==='PUT')).toBe(false)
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

it('opens more workspace matches and resets the page for a new search',async()=>{
  api.mockImplementation(async(_path,_method,input)=>({
    projects:[],work:[],descriptions:[],comments:[],
    documents:[{id:'doc',title:input.pagination?.page===2?'Second result':'First result',excerpt:''}],
    more:input.pagination?[]:['documents'],
  }))
  const wrap=setup()
  function page(search:string){
    return wrap(<WorkspaceSearch org="org" userId="a" search={search}/>)
  }
  const view=render(page('budget'))
  fireEvent.click(await screen.findByRole('button',{name:'More documents'}))
  await screen.findByRole('link',{name:/Second result/})
  expect(api).toHaveBeenLastCalledWith('/org/search','POST',{text:'budget',pagination:{category:'documents',page:2}})
  fireEvent.click(screen.getByRole('button',{name:'Previous page'}))
  await screen.findByRole('link',{name:/First result/})
  expect(api).toHaveBeenLastCalledWith('/org/search','POST',{text:'budget',pagination:{category:'documents',page:1}})
  view.rerender(page('research'))
  await screen.findByRole('button',{name:'More documents'})
  expect(api).toHaveBeenLastCalledWith('/org/search','POST',{text:'research'})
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

it('keeps typing during a co-edit save and publishes the newer text on the next revision',async()=>{
  let latest={id:crypto.randomUUID(),title:'Sync',body:'Draft',revision:1}
  let finishFirstSave:(()=>void)|undefined
  api.mockImplementation(async(path,method,input)=>{
    if(method==='PUT'){
      if(input.revision===1)await new Promise<void>(resolve=>{finishFirstSave=resolve})
      latest={...input,revision:input.revision+1}
      return latest
    }
    return path.endsWith('/documents')?[latest]:latest
  })
  render(setup()(<Documents org="org" userId="a" initial={latest.id}/>))
  fireEvent.click(await screen.findByText('Edit document'))
  fireEvent.click(screen.getByLabelText(/Co-edit/))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'First edit'}})
  fireEvent.click(screen.getByRole('button',{name:'Save document'}))
  await waitFor(()=>expect(finishFirstSave).toBeDefined())
  const editor=screen.getByLabelText<HTMLTextAreaElement>('Content')
  expect(editor.disabled).toBe(false)
  fireEvent.change(editor,{target:{value:'Second edit typed during save'}})
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Updated title'}})
  finishFirstSave?.()
  await screen.findByText('Unpublished edits')
  expect(editor.value).toBe('Second edit typed during save')
  fireEvent.click(screen.getByRole('button',{name:'Save document'}))
  await screen.findByText('Up to date · v3')
  expect(api.mock.calls.filter(call=>call[1]==='PUT').map(call=>call[2])).toEqual([
    expect.objectContaining({revision:1,body:'First edit'}),
    expect.objectContaining({revision:2,title:'Updated title',body:'Second edit typed during save'}),
  ])
})

it('publishes a revision during continuous editing without waiting for an idle gap',async()=>{
  let latest={id:crypto.randomUUID(),title:'Sync',body:'Draft',revision:1}
  api.mockImplementation(async(path,method,input)=>{
    if(method==='PUT'){latest={...input,revision:input.revision+1};return latest}
    return path.endsWith('/documents')?[latest]:latest
  })
  render(setup()(<Documents org="org" userId="a" initial={latest.id}/>))
  fireEvent.click(await screen.findByText('Edit document'))
  vi.useFakeTimers()
  try{
    fireEvent.click(screen.getByLabelText(/Co-edit/))
    for(let step=1;step<=5;step++){
      fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Continuous edit '+step}})
      await act(async()=>{await vi.advanceTimersByTimeAsync(step===5?650:1100)})
      if(step<5)expect(api.mock.calls.filter(call=>call[1]==='PUT')).toHaveLength(0)
    }
    expect(latest).toMatchObject({revision:2,body:'Continuous edit 5'})
  }finally{vi.useRealTimers()}
})

it('merges separate edits from a live revision and publishes the combined draft',async()=>{
  const id=crypto.randomUUID()
  const client=new QueryClient()
  let latest={id,title:'Shared spec',body:'First\nSecond',revision:1}
  api.mockImplementation(async(path,method,input)=>{
    if(method==='PUT'){latest={...input,revision:input.revision+1};return latest}
    return path.endsWith('/documents')?[latest]:latest
  })
  render(<QueryClientProvider client={client}><MemoryRouter>
    <Documents org="org" userId="a" initial={id}/>
  </MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByText('Edit document'))
  fireEvent.click(screen.getByLabelText(/Co-edit/))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'My first\nSecond'}})
  latest={...latest,body:'First\nTheir second',revision:2}
  client.setQueryData(['documents','a','org',id],latest)
  await waitFor(()=>expect((screen.getByLabelText('Content') as HTMLTextAreaElement).value).toBe('My first\nTheir second'))
  await screen.findByText('Up to date · v3',{}, {timeout:4000})
  expect(api.mock.calls.filter(call=>call[1]==='PUT').map(call=>call[2])).toEqual([
    expect.objectContaining({revision:2,body:'My first\nTheir second'}),
  ])
})

it('rebases a stale save and retries with the latest revision without losing either edit',async()=>{
  const id=crypto.randomUUID()
  let latest={id,title:'Shared spec',body:'Monday and Friday',revision:1}
  api.mockImplementation(async(path,method,input)=>{
    if(method==='PUT'){
      if(latest.revision===1){
        latest={...latest,body:'Monday and Saturday',revision:2}
        throw new WorkspaceApiError('A newer version exists.','STALE_VERSION')
      }
      latest={...input,revision:3}
      return latest
    }
    return path.endsWith('/documents')?[latest]:latest
  })
  render(setup()(<Documents org="org" userId="a" initial={id}/>))
  fireEvent.click(await screen.findByText('Edit document'))
  fireEvent.click(screen.getByLabelText(/Co-edit/))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Tuesday and Friday'}})
  fireEvent.click(screen.getByRole('button',{name:'Save document'}))
  await screen.findByText('Up to date · v3',{}, {timeout:4500})
  expect(latest.body).toBe('Tuesday and Saturday')
  expect(api.mock.calls.filter(call=>call[1]==='PUT').map(call=>call[2].revision)).toEqual([1,2])
},6500)

it('posts formatted issue replies with mention tokens intact and renders them safely',async()=>{
  const id=crypto.randomUUID()
  const comments=[{id,body:'**Original update**',author:'a',parent:null,createdAt:'2026-12-19T10:00:00Z'}]
  api.mockImplementation(async(_path,method,input)=>{
    if(method==='POST'){comments.push({...input,author:'a',createdAt:'2026-12-19T10:01:00Z'});return}
    return [...comments]
  })
  const dirty=vi.fn()
  render(setup()(<IssueThread roster={new Map([['owner','Alex']])} path="/org/projects/project/items/issue/comments" onDirty={dirty}/>))
  expect((await screen.findByText('Original update')).closest('strong')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Reply'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Reply'}),{target:{value:'**Follow-up** '}})
  fireEvent.change(screen.getByLabelText('Mention a project member'),{target:{value:'owner'}})
  fireEvent.click(screen.getByRole('button',{name:'Post reply'}))
  await waitFor(()=>expect(api).toHaveBeenCalledWith('/org/projects/project/items/issue/comments','POST',
    expect.objectContaining({parent:id,body:'**Follow-up** @[owner] '})))
  expect((await screen.findByText('Follow-up')).closest('strong')).toBeTruthy()
  expect(screen.getByText('@Alex').tagName).toBe('STRONG')
  expect(dirty).toHaveBeenLastCalledWith(false)
})

it('uploads a PNG in a reply through the private issue endpoint and retains the draft on failure',async()=>{
  const comment=crypto.randomUUID(),image=crypto.randomUUID()
  const item='/org/projects/project/items/item'
  const comments=[{id:comment,author:'a',body:'Original',parent:null,createdAt:'2026-12-19T10:00:00Z'}]
  api.mockImplementation(async(_path,method,input)=>{
    if(method==='POST'){comments.push({...input,author:'a',createdAt:'2026-12-19T10:01:00Z'});return}
    return [...comments]
  })
  const fetch=vi.fn()
    .mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({data:{image}},{status:201}))
    .mockResolvedValue(new Response(null,{status:404}))
  vi.stubGlobal('fetch',fetch)
  render(setup()(<IssueThread roster={new Map()} path={item+'/comments'} imagesPath={item+'/images'} onDirty={vi.fn()}/>))
  fireEvent.click(await screen.findByRole('button',{name:'Reply'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Reply'}),{target:{value:'Screenshot'}})
  const file=new File(['fixture'],'example.png',{type:'image/png'})
  const field=()=>screen.getByLabelText(/Attach PNG/)
  fireEvent.change(field(),{target:{files:[file]}})
  await screen.findByRole('alert')
  expect((screen.getByRole('textbox',{name:'Reply'}) as HTMLTextAreaElement).value).toBe('Screenshot')
  fireEvent.change(field(),{target:{files:[file]}})
  await screen.findByRole('button',{name:'Write'})
  expect(fetch).toHaveBeenCalledWith('/api/v1/organizations'+item+'/images',expect.objectContaining({
    method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'image/png'},body:file,
  }))
  fireEvent.click(screen.getByRole('button',{name:'Post reply'}))
  await waitFor(()=>expect(api).toHaveBeenCalledWith(item+'/comments','POST',
    expect.objectContaining({body:'Screenshot\n![image]('+image+')\n',parent:comment})))
})
