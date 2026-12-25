// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import OrganizationsPage from './organizations-page'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ userId: 'recipient', getToken: async () => 'fixture' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('finds projects for reviews without loading issues or contacting GitHub', async () => {
  const org = crypto.randomUUID()
  const appProject = crypto.randomUUID()
  const studio = { id: org, name: 'Studio', ownerId: 'owner', people: [], invitations: [] }
  const requests: string[] = []
  vi.stubGlobal('fetch', async (path: string) => {
    requests.push(path)
    if (path.endsWith('/logo')) return new Response(null, { status: 204 })
    const data = path.endsWith('/projects') ? [
      { id: appProject, name: 'Mobile App', status: 'todo' },
      { id: org, name: 'General', status: 'todo' },
    ] : path.endsWith(org) ? studio : [studio]
    return Response.json({ data })
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=Reviews']}>
    <QueryClientProvider client={new QueryClient()}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage />} /></Routes>
    </QueryClientProvider>
  </MemoryRouter>)
  const projects = within(await screen.findByRole('list', { name: 'Projects for GitHub reviews' }))
  expect(projects.getByRole('link', { name: /Mobile App/ }).getAttribute('href'))
    .toBe('/organizations/'+org+'?project='+appProject+'&panel=GitHub')
  const search = screen.getByRole('searchbox', { name: 'Find a project for reviews' })
  fireEvent.change(search, { target: { value: 'Mobile' } })
  expect(projects.queryByRole('link', { name: /General/ })).toBeNull()
  fireEvent.change(search, { target: { value: 'no match' } })
  expect(screen.getByText('No projects match your search.')).toBeTruthy()
  expect(requests.some(path => /\/overview|\/rules|\/github/.test(path))).toBe(false)
})

it('requires preview and explicit acceptance and keeps owner controls out of the member workspace', async () => {
  const steps: boolean[] = []
  const org = { id: crypto.randomUUID(), name: 'Mobile Launch' }
  const code = 'ab'.repeat(32)
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture')
    if (path.endsWith('/redeem')) {
      const input = JSON.parse(String(init.body))
      expect(input.code).toBe(code)
      steps.push(input.confirm)
      return Response.json({ data: org })
    }
    return Response.json({ data: path.endsWith(org.id) ? { ...org, ownerId: 'owner', people: [], invitations: [] } : [] })
  })
  render(<MemoryRouter initialEntries={['/organizations']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage />} /></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Private invitation code'), { target: { value: code } })
  fireEvent.click(screen.getByText('Review invitation'))
  const accept = await screen.findByText('Accept invitation')
  expect(steps).toEqual([false])
  await waitFor(() => expect(accept.closest('fieldset')?.disabled).toBe(false))
  fireEvent.click(accept)
  await screen.findByRole('heading', { name: 'Mobile Launch' })
  expect(steps).toEqual([false, true])
  expect(screen.queryByText('Create private invitation')).toBeNull()
})

it('opens the default project and switches the displayed work without mixing project records', async () => {
  const org=crypto.randomUUID()
  const other=crypto.randomUUID()
  vi.stubGlobal('fetch',async(path:string)=>{
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'},{id:other,name:'Release',status:'in_progress'}]:
      path.includes('/projects/')?{items:[{id:crypto.randomUUID(),kind:'epic',title:path.endsWith(other)?'Launch epic':'Planning epic',status:'done'}],members:[]}:
      path.endsWith(org)?{id:org,name:'Workspace',ownerId:'owner',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByRole('button',{name:'Planning epic'})
  fireEvent.change(screen.getByLabelText('Active project'),{target:{value:other}})
  await screen.findByRole('button',{name:'Launch epic'})
  expect(screen.queryByText('Planning epic')).toBeNull()
})

it('keeps people management separate from the project board and restores the project after switching tabs', async () => {
  const org = crypto.randomUUID()
  const project = crypto.randomUUID()
  const workspace = { id: org, name: 'Studio', ownerId: 'recipient' }
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/projects')) return Response.json({ data: [
      { id: org, name: 'General', status: 'todo' },{ id: project, name: 'Release', status: 'todo' },
    ] })
    if (path.endsWith(project)) return Response.json({ data: { items: [], members: [] } })
    if (path.endsWith(org)) return Response.json({ data: { ...workspace, people: [], invitations: [] } })
    return Response.json({ data: [workspace] })
  })
  render(<MemoryRouter initialEntries={['/organizations/' + org + '?project=' + project]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage />} /></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Board' }))
  expect(screen.getByRole('button', { name: 'Board' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByText('Invite by verified email')).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: /People/ }))
  await screen.findByLabelText('Invite by verified email')
  expect(screen.queryByRole('button', { name: 'Board' })).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Back to workspace' }))
  expect((await screen.findByLabelText('Active project') as HTMLSelectElement).value).toBe(project)
})

it('follows same-project deep links and browser history when changing views',async()=>{
  const org=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const initialUrl='/organizations/'+org+'?project='+org
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'}]:
      path.endsWith('/projects/'+org)?{items:[],members:[]}:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  function WorkspaceHistory() {
    const navigate=useNavigate()
    return <>
      <Link to={initialUrl+'&board=1'}>Board deep link</Link>
      <button type="button" onClick={()=>void navigate(-1)}>History back</button>
      <button type="button" onClick={()=>void navigate(1)}>History forward</button>
      <OrganizationsPage/>
    </>
  }
  render(<MemoryRouter initialEntries={[initialUrl]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<WorkspaceHistory/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  const list=await screen.findByRole('button',{name:'List'})
  const board=screen.getByRole('button',{name:'Board'})
  expect(list.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('link',{name:'Board deep link'}))
  expect(board.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('heading',{name:/To Do/})).toBeTruthy()
  expect(screen.getAllByText('No work in this status')).toHaveLength(3)
  fireEvent.change(screen.getByLabelText('Swimlanes'),{target:{value:'Priority'}})
  expect(screen.getAllByText('No work in this status')).toHaveLength(3)
  fireEvent.click(list)
  expect(list.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button',{name:'History back'}))
  expect(board.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button',{name:'History forward'}))
  expect(list.getAttribute('aria-pressed')).toBe('true')
})

it('assigns a backlog ticket and imports only public issues without forwarding Clerk credentials', async () => {
  const org = crypto.randomUUID()
  const ticket = crypto.randomUUID()
  const sprint = crypto.randomUUID()
  const writes: unknown[] = []
  vi.stubGlobal('fetch',async(path:string, init:RequestInit)=>{
    if (path.startsWith('https://api.github.com/repos/example/web/pulls?')) {
      return Response.json([{number:22,title:'Release branch'}])
    }
    if (path.endsWith('/logo')) return new Response(null,{status:204})
    if (path.endsWith('/settings') && !init.body) return Response.json({data:{name:'General',description:''}})
    if (path.startsWith('https://api.github.com/repos/example/web/issues?')) {
      expect(new Headers(init.headers).has('Authorization')).toBe(false)
      expect(init.credentials).toBe('omit')
      return Response.json([{number:1,title:'New issue'},{number:2,title:'Ignored PR',pull_request:{}}])
    }
    if (init.body) {
      writes.push(JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    const data = path.endsWith('/projects') ? [{id:org,name:'General',status:'todo'}] :
      path.endsWith('/planning') ? {repository:'example/web',tickets:[]} :
      path.includes('/projects/') ? {items:[
        {id:ticket,kind:'ticket',title:'Prepare release',status:'todo'},
        {id:sprint,kind:'sprint',title:'Launch',status:'todo'},
      ],members:[]} : path.endsWith(org) ? {id:org,name:'Workspace',ownerId:'recipient',people:[],invitations:[]} : []
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button',{name:'Backlog'}))
  fireEvent.change(await screen.findByLabelText('sprint for Prepare release'),{target:{value:sprint}})
  await waitFor(()=>expect(writes).toEqual([{ticket,field:'sprint',target:sprint}]))
  await waitFor(()=>expect(screen.getByLabelText('More project tools').closest('fieldset')?.disabled).toBe(false))
  fireEvent.keyDown(screen.getByLabelText('More project tools'),{key:'Enter'})
  fireEvent.click(await screen.findByRole('menuitem',{name:'GitHub'}))
  fireEvent.click(await screen.findByText('Import ticket'))
  expect(screen.queryByText(/Ignored PR/)).toBeNull()
  await waitFor(()=>expect(writes[1]).toEqual({repository:'example/web',number:1,title:'New issue'}))
  await waitFor(()=>expect(screen.getByText('Pull requests').closest('fieldset')?.disabled).toBe(false))
  fireEvent.click(screen.getByText('Pull requests'))
  await screen.findByText(/Release branch/)
  expect(screen.queryByText('Import ticket')).toBeNull()
  fireEvent.change(screen.getByLabelText('Search loaded results'),{target:{value:'missing'}})
  await screen.findByText(/No matches/)
  fireEvent.keyDown(screen.getByLabelText('More project tools'),{key:'Enter'})
  fireEvent.click(await screen.findByRole('menuitem',{name:'Settings'}))
  fireEvent.change(await screen.findByLabelText('Description'),{target:{value:'Prepare launch'}})
  fireEvent.click(screen.getByText('Save changes'))
  await waitFor(()=>expect(writes[2]).toEqual({name:'General',description:'Prepare launch'}))
  fireEvent.click(screen.getByText('Organization settings'))
  await screen.findByLabelText('Organization name')
  fireEvent.change(screen.getByLabelText(/PNG, JPEG/),{target:{files:[new File(['x'],'bad.svg',{type:'image/svg+xml'})]}})
  await screen.findByText(/Choose a PNG/)

})

it('opens a shared issue link, saves a revision and restores a device-local board view',async()=>{
  const org = crypto.randomUUID()
  const id = crypto.randomUUID()
  const item = {id,title:'Launch API',description:'Review tests',status:'todo',kind:'ticket',labels:['Release'],
    priority:'high',points:3,assignee:null,startDate:null,dueDate:null,revision:1}
  const updates: unknown[] = []
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if (init.method==='PATCH') {
      updates.push(JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    const data = path.endsWith('/projects') ? [{id:org,name:'General',status:'todo'}] :
      path.endsWith('/comments') ? [] : path.includes('/projects/') ? {items:[item],members:[]} :
      path.endsWith(org) ? {id:org,name:'Design',ownerId:'recipient',people:[],invitations:[]} : []
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org+'&issue='+id]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByRole('dialog')
  fireEvent.change(screen.getByLabelText('Description'),{target:{value:''}})
  fireEvent.change(screen.getByLabelText('Start from a template'),{target:{value:'Bug report'}})
  expect(screen.getByDisplayValue(/Steps to reproduce/)).toBeTruthy()
  const bug=screen.getByRole('button',{name:'Bug'})
  fireEvent.click(bug)
  expect(bug.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(bug)
  expect(bug.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(bug)
  expect(updates).toEqual([])
  fireEvent.change(screen.getByLabelText('Description'),{target:{value:'Ready for QA'}})
  fireEvent.click(screen.getByText('Save changes'))
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull())
  expect(updates).toEqual([expect.objectContaining({description:'Ready for QA',revision:1,labels:['Release','Bug']})])
  fireEvent.click(screen.getByText('Board'))
  fireEvent.change(screen.getByLabelText('Search project work'),{target:{value:'release'}})
  fireEvent.click(screen.getByText('Filters'))
  fireEvent.change(screen.getByLabelText(/Swimlanes/),{target:{value:'Assignee'}})
  expect(screen.getByRole('heading',{name:/Unassigned/})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('View name'),{target:{value:'Launch board'}})
  fireEvent.click(screen.getByText(/Save view/))
  fireEvent.change(screen.getByLabelText(/Swimlanes/),{target:{value:''}})
  fireEvent.click(screen.getByText('List'))
  fireEvent.click(screen.getByText('Clear filters'))
  fireEvent.click(screen.getByText('Launch board'))
  expect(screen.getByDisplayValue('Assignee')).toBeTruthy()
  expect(screen.getByText('Board').getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByDisplayValue('release')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('All priorities'),{target:{value:'low'}})
  fireEvent.click(screen.getByRole('button',{name:'Filters'}))
  expect(screen.getByText('No matches. Try clearing the filters.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Clear priority filter: low'}))
  expect(screen.getByText('Launch API')).toBeTruthy()
  expect(screen.getByDisplayValue('release')).toBeTruthy()
})

it('moves a board ticket before the save returns and releases the board before refresh finishes',async()=>{
  const org=crypto.randomUUID(),id=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const project={id:org,name:'General',status:'todo'}
  const item={id,kind:'ticket',title:'Speed up preview',status:'todo',priority:'medium',revision:1,labels:[]}
  const updates:unknown[]=[]
  const responses:((value:Response)=>void)[]=[]
  let refreshing=false
  let finishRefresh:((value:Response)=>void)|undefined
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    if(path.endsWith('/items/'+id) && init.method==='PATCH'){
      updates.push(JSON.parse(String(init.body)))
      return new Promise<Response>(resolve=>responses.push(resolve))
    }
    if(path.endsWith('/projects/'+org)&&refreshing)
      return new Promise<Response>(resolve=>{finishRefresh=resolve})
    const data=path.endsWith('/projects')?[project]:
      path.endsWith('/projects/'+org)?{items:[item],members:[]}:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org+'&board=1']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  function lane(name:RegExp){
    return within(screen.getByRole('heading',{name}).closest('section')!)
  }
  const field='Status for '+item.title
  const status=await screen.findByLabelText(field)
  fireEvent.click(screen.getByRole('checkbox',{name:'Select '+item.title}))
  fireEvent.change(screen.getByLabelText('New property value'),{target:{value:'done'}})
  expect(screen.getByRole<HTMLButtonElement>('button',{name:'Apply to 1'}).disabled).toBe(false)
  fireEvent.change(status,{target:{value:'in_progress'}})
  await waitFor(()=>expect(lane(/In Progress/).getByText(item.title)).toBeTruthy())
  expect(screen.getByRole<HTMLButtonElement>('button',{name:'Apply to 1'}).disabled).toBe(true)
  fireEvent.keyDown(lane(/In Progress/).getByRole('button',{name:item.title}),{key:'x'})
  expect(screen.getByText('1 selected')).toBeTruthy()
  expect(updates).toEqual([{status:'in_progress',revision:1}])
  refreshing=true
  await act(async()=>responses[0](new Response(null,{status:204})))
  await waitFor(()=>expect(finishRefresh).toBeDefined())
  await waitFor(()=>expect(screen.getByLabelText<HTMLSelectElement>(field).disabled).toBe(false))
  fireEvent.click(screen.getByRole('button',{name:'Clear selection'}))
  fireEvent.change(screen.getByLabelText(field),{target:{value:'done'}})
  await waitFor(()=>expect(lane(/Done/).getByText(item.title)).toBeTruthy())
  expect(updates).toEqual([{status:'in_progress',revision:1},{status:'done',revision:2}])
  await act(async()=>responses[1](Response.json({error:{message:'The ticket changed. Please retry.'}},{status:409})))
  expect((await screen.findByRole('alert')).textContent).toBe('The ticket changed. Please retry.')
  expect(lane(/In Progress/).getByText(item.title)).toBeTruthy()
  finishRefresh?.(Response.json({data:{items:[{...item,status:'in_progress',revision:2}],members:[]}}))
})

it('keeps the board and draft during temporary refresh failures and hides issues after access is lost',async()=>{
  const org=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const item={id:crypto.randomUUID(),kind:'ticket',title:'Private ticket',status:'todo',priority:'medium',revision:1,labels:[]}
  const cache=new QueryClient()
  const scope=['project-work','recipient',org]
  let listStatus=200
  let projectStatus=200
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/projects')) return Response.json({data:[{id:org,name:'General',status:'todo'}]},{status:listStatus})
    if(path.endsWith('/projects/'+org)) return Response.json({data:{items:[item],members:[]}},{status:projectStatus})
    return Response.json({data:path.endsWith(org)?workspace:[workspace]})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org+'&board=1']}><QueryClientProvider client={cache}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button',{name:'New issue'}))
  fireEvent.change(screen.getByPlaceholderText('New ticket title'),{target:{value:'Unsaved draft'}})
  projectStatus=503
  listStatus=503
  await act(async()=>{await cache.invalidateQueries({queryKey:scope})})
  expect(await screen.findByText('Could not refresh issues. Showing the last loaded version.')).toBeTruthy()
  expect(screen.getByRole('button',{name:'Retry project list'})).toBeTruthy()
  expect(screen.getByText('Private ticket')).toBeTruthy()
  expect(screen.getByDisplayValue('Unsaved draft')).toBeTruthy()
  projectStatus=403
  fireEvent.click(screen.getByRole('button',{name:'Retry issues'}))
  await screen.findByRole('button',{name:'Project unavailable · Retry'})
  expect(screen.queryByText('Private ticket')).toBeNull()
  projectStatus=503
  await act(async()=>{await cache.refetchQueries({queryKey:[...scope,org],exact:true})})
  expect(screen.getByRole('button',{name:'Project unavailable · Retry'})).toBeTruthy()
  expect(screen.queryByText('Private ticket')).toBeNull()
})

it('keeps creation compact, preserves a hidden draft and submits it once',async()=>{
  const org = crypto.randomUUID()
  const writes: unknown[] = []
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if (path.endsWith('/logo')) return new Response(null,{status:204})
    if (path.endsWith('/items')) {
      writes.push(JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    const data = path.endsWith('/projects') ? [{id:org,name:'General',status:'todo'}] :
      path.includes('/projects/') ? {items:[],members:[]} :
      path.endsWith(org) ? {id:org,name:'Design',ownerId:'recipient',people:[],invitations:[]} : []
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  const trigger = await screen.findByRole('button',{name:'New issue'})
  expect(screen.queryByLabelText('Title')).toBeNull()
  fireEvent.click(trigger)
  const input = screen.getByLabelText('Title')
  fireEvent.change(input,{target:{value:'Review onboarding'}})
  fireEvent.keyDown(input,{key:'Escape'})
  expect(document.activeElement).toBe(trigger)
  expect(writes).toHaveLength(0)
  fireEvent.click(trigger)
  expect(screen.getByDisplayValue('Review onboarding')).toBeTruthy()
  fireEvent.click(screen.getByText('Add ticket'))
  await waitFor(()=>expect(screen.queryByLabelText('Title')).toBeNull())
  expect(writes).toEqual([expect.objectContaining({kind:'ticket',title:'Review onboarding'})])
})

it('finds initiatives across projects and opens the project initiatives editor',async()=>{
  const org=crypto.randomUUID()
  const project=crypto.randomUUID()
  const shared={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const initiative={id:crypto.randomUUID(),kind:'Initiative',title:'Launch campaign',
    state:'Planned',date:'2027-01-12',revision:1,notes:'Project plan',tickets:[]}
  const queries:string[]=[]
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.includes('/initiatives')){
      queries.push(path)
      return Response.json({data:{next:null,items:[{...initiative,projectId:project,project:'Marketing',linked:3,completed:2}]}})
    }
    if(path.endsWith('/projects'))return Response.json({data:[{id:project,name:'Marketing',status:'todo'}]})
    if(path.endsWith('/records'))return Response.json({data:[initiative]})
    if(path.endsWith('/projects/'+project))return Response.json({data:{items:[],members:[],views:[]}})
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    return Response.json({data:path.endsWith(org)?shared:[shared]})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=Roadmap&roadmap=initiatives']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByText('2 of 3 issues done')
  fireEvent.change(screen.getByLabelText('Initiative status'),{target:{value:'Planned'}})
  await waitFor(()=>expect(queries.at(-1)).toContain('state=Planned'))
  fireEvent.click(await screen.findByRole('link',{name:/Launch campaign/}))
  expect(await screen.findByRole('heading',{name:'Launch campaign'})).toBeTruthy()
  expect(screen.getByText('Project plan')).toBeTruthy()
})

it('switches between personal assignments, triage, roadmap and synced inbox',async()=>{
  const org=crypto.randomUUID()
  let synced=false
  const item={id:crypto.randomUUID(),projectId:org,project:'Release',title:'Owned task',assignee:'owner',kind:'ticket',status:'todo',priority:'medium',dueDate:null}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/notifications')) return Response.json({data:[]})
    if(path.endsWith('/inbox/read')) {synced=true;return new Response(null,{status:204})}
    const data=path.endsWith('/overview')?[item,{...item,id:crypto.randomUUID(),title:'Needs owner',assignee:null},
      {...item,id:crypto.randomUUID(),title:'First sprint',kind:'sprint'}]:
      path.endsWith('/inbox')?[{...item,itemId:item.id,read:synced,body:'Ready for review',createdAt:'2026-12-01T00:00:00Z'}]:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}: [{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByText('Owned task')
  expect(screen.queryByText('Needs owner')).toBeNull()
  fireEvent.click(screen.getByText('Triage'))
  expect(screen.getByText('Needs owner')).toBeTruthy()
  fireEvent.click(screen.getByText('Roadmap'))
  expect(screen.getByText('First sprint')).toBeTruthy()
  fireEvent.click(screen.getByText('Inbox'))
  if(import.meta.env.VITE_ISSUE_ALERTS_ENABLED==='true') fireEvent.click(await screen.findByText('Discussions'))
  await screen.findByText('Ready for review')
  fireEvent.click(screen.getByText('Mark all read'))
  expect(screen.getByText(/0 unread/)).toBeTruthy()
  await waitFor(()=>expect(synced).toBe(true))
  fireEvent.click(screen.getByText('Ready for review'))
  expect(screen.getByText('Open discussion').getAttribute('href')).toContain('issue='+item.id)
  fireEvent.click(screen.getByText('Snooze until tomorrow'))
  expect(screen.queryByText('Ready for review')).toBeNull()
  fireEvent.click(screen.getByText('Snoozed (1)'))
  fireEvent.click(screen.getByText('Ready for review'))
  fireEvent.click(screen.getByText('Return to inbox'))
  fireEvent.click(screen.getByText('Snoozed (0)'))
  expect(screen.getByText('Ready for review')).toBeTruthy()
  fireEvent.click(screen.getByText('Unread only'))
  expect(screen.getByText('No new discussions yet.')).toBeTruthy()
})

it('explains disabled checkout and offers a way back to the workspace',async()=>{
  const org=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    const data=path.endsWith('/billing')?{mode:'disabled',status:'disabled'}:path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=billing']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  expect(await screen.findByRole('heading',{name:'Checkout setup pending'})).toBeTruthy()
  expect(screen.getByText('₹12')).toBeTruthy()
  expect(screen.getByRole('link',{name:'Back to projects'}).getAttribute('href')).toBe('/organizations/'+org)
  expect(screen.queryByRole('button',{name:'Review subscription'})).toBeNull()
})

it('only starts annual checkout after consent and waits for server verification',async()=>{
  const org=crypto.randomUUID()
  const writes:string[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/billing/invoices')) return Response.json({data:[]})
    if(path.endsWith('/billing/subscribe')){
      writes.push(String(init.body))
      return Response.json({data:{mode:'test',status:'created',checkout:'https://rzp.io/i/test'}})
    }
    const data=path.endsWith('/billing')?{mode:'test',status:'free'}:
      path.endsWith('/settings')?{name:'Studio',description:''}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}: [{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=settings']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByRole('link',{name:'Manage plan and billing'}))
  const review=await screen.findByText('Review subscription')
  const billing=within(screen.getByRole('heading',{name:'Plan & billing'}).closest('section')!)
  expect(billing.getByText('₹0')).toBeTruthy()
  expect(billing.getByText('₹12')).toBeTruthy()
  expect(billing.queryByText(/\$\d/)).toBeNull()
  fireEvent.click(review)
  expect(screen.getByRole('heading',{name:'Review annual subscription'})).toBeTruthy()
  expect(screen.getByText(/Authorize ₹12 annually/)).toBeTruthy()
  expect(writes).toEqual([])
  fireEvent.click(screen.getByText('Create checkout'))
  expect((await screen.findByText('Continue on Razorpay')).getAttribute('href')).toBe('https://rzp.io/i/test')
  expect(screen.getByRole('heading',{name:'Complete payment'})).toBeTruthy()
  expect(screen.getByText('Awaiting checkout')).toBeTruthy()
  expect(screen.getByText('Current access')).toBeTruthy()
  expect(writes).toEqual(['{"confirm":true}'])
  expect(screen.queryByText('Project health')).toBeNull()
  const checkout=screen.getByText('Continue on Razorpay')
  checkout.addEventListener('click',event=>event.preventDefault())
  fireEvent.click(checkout)
  expect(screen.getByText(/Checking for payment/)).toBeTruthy()
  expect(writes).toHaveLength(1)
})

it('continues payment polling after a temporary error and unlocks access after verification',async()=>{
  const org=crypto.randomUUID()
  const cache=new QueryClient()
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
  let billingReads=0
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/billing/invoices')) return Response.json({data:[]})
    if(path.endsWith('/billing')){
      billingReads++
      if(billingReads===1) return Response.json({data:{mode:'test',status:'created',checkout:'https://rzp.io/i/test'}})
      if(billingReads===2) return new Response(null,{status:502})
      return Response.json({data:{mode:'test',status:'active',report:[]}})
    }
    const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
    return Response.json({data:path.endsWith(org)?workspace:[workspace]})
  })
  try {
    render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=billing']}><QueryClientProvider client={cache}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
    </QueryClientProvider></MemoryRouter>)
    const checkout=await screen.findByText('Continue on Razorpay')
    checkout.addEventListener('click',event=>event.preventDefault())
    vi.useFakeTimers()
    fireEvent.click(checkout)
    await act(async()=>{await vi.advanceTimersByTimeAsync(10_050)})
    expect(screen.getByRole('alert').textContent).toMatch(/check again automatically/)
    expect(screen.queryByText('Project health')).toBeNull()
    await act(async()=>{await vi.advanceTimersByTimeAsync(10_000)})
    expect(screen.getByRole('heading',{name:'Project health'})).toBeTruthy()
    expect(billingReads).toBe(3)
  } finally {
    vi.useRealTimers()
    visibility.mockRestore()
  }
})

it('groups workspace issues and restores personal display options after reopening',async()=>{
  const org=crypto.randomUUID()
  const second=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const issue={id:crypto.randomUUID(),projectId:org,project:'Platform',title:'Upgrade API',assignee:'owner',
    kind:'ticket',status:'todo',priority:'high',dueDate:null,labels:['Breaking']}
  const other={...issue,id:crypto.randomUUID(),projectId:second,project:'Mobile',title:'Fix keyboard',priority:'low',labels:[]}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/overview')?[issue,other]:path.endsWith(org)?workspace:path.endsWith('/rules')?{labels:[]}: [workspace]
    return Response.json({data})
  })
  function mount(){
    return render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=All+issues']}><QueryClientProvider client={new QueryClient()}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
    </QueryClientProvider></MemoryRouter>)
  }
  const first=mount()
  await screen.findByText('Upgrade API')
  fireEvent.click(screen.getByText('Display'))
  fireEvent.change(screen.getByLabelText('Group by'),{target:{value:'Project'}})
  fireEvent.change(screen.getByLabelText('Row density'),{target:{value:'comfortable'}})
  fireEvent.click(screen.getByLabelText('Show issue labels'))
  expect(screen.getByText('Platform').closest('summary')).toBeTruthy()
  expect(screen.queryByText('Breaking')).toBeNull()
  first.unmount()
  mount()
  await screen.findByText('Fix keyboard')
  fireEvent.click(screen.getByText('Display'))
  expect(screen.getByLabelText<HTMLSelectElement>('Group by').value).toBe('Project')
  expect(screen.getByLabelText<HTMLSelectElement>('Row density').value).toBe('comfortable')
  fireEvent.click(screen.getByText('Reset display'))
  expect(screen.getByText('Breaking')).toBeTruthy()
})

it('shows project completion and drills into completed issues by label',async()=>{
  const org=crypto.randomUUID()
  const second=crypto.randomUUID()
  const item={id:crypto.randomUUID(),projectId:org,project:'Alpha',title:'Export data',assignee:null,
    kind:'ticket',status:'done',priority:'medium',dueDate:null,labels:['Reports']}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    const data=path.endsWith('/overview')?[item,
      {...item,id:crypto.randomUUID(),projectId:second,project:'Beta',labels:[],title:'Due soon',status:'todo',priority:'high',dueDate:'2027-01-01'}]:
      path.endsWith('/projects')?[{id:org,name:'Alpha',status:'todo'},{id:second,name:'Beta',status:'todo'}]:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}: [{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=All+projects']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByText('100%')
  expect(screen.getByText('2027-01-01')).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox',{name:'Sort projects'}),{target:{value:'High priority'}})
  expect(screen.getAllByText(/^(Alpha|Beta)$/).map(el=>el.textContent)).toEqual(['Beta','Alpha'])
  fireEvent.click(screen.getByText('Labels'))
  fireEvent.click(screen.getByText('Reports'))
  expect(screen.getByText('Export data')).toBeTruthy()
})

it('allows owners to retry invoice history independently of the subscription',async()=>{
  const org=crypto.randomUUID()
  let attempts=0
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/billing/invoices')){
      if(!attempts++) return new Response(null,{status:502})
      return Response.json({data:[{id:'inv_test',status:'paid',issued:1700000000,paid:1700000001,
        amount:1200,amountPaid:1200,receipt:'https://rzp.io/i/test'}]})
    }
    const data=path.endsWith('/billing')?{mode:'test',status:'active',report:[]}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}: [{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=billing']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByText(/Invoices are unavailable/)
  expect(screen.getByText('Project health')).toBeTruthy()
  fireEvent.click(screen.getByText('Refresh invoices'))
  expect((await screen.findByText('View invoice')).getAttribute('href')).toBe('https://rzp.io/i/test')
  expect(screen.getByText('₹12.00 paid')).toBeTruthy()
})

it('creates shared notes and keeps unsaved text when another editor wins',async()=>{
  const org=crypto.randomUUID()
  let saved:{id:string;title:string;body:string;revision:number}|undefined
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/documents') && init.method==='PUT') {
      if(saved) return Response.json({error:{message:'Review newer changes'}},{status:409})
      saved={...JSON.parse(String(init.body)),revision:1}
      return Response.json({data:saved})
    }
    const data=path.endsWith('/documents')?(saved?[{...saved,updatedAt:new Date().toISOString()}]:[]):
      path.includes('/documents/')?saved:path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=documents']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByText('New document'))
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Review notes'}})
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Original'}})
  fireEvent.click(screen.getByText('Save document'))
  fireEvent.click(await screen.findByText('Edit document'))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Retain my changes'}})
  fireEvent.click(screen.getByText('Save document'))
  await screen.findByText('Review newer changes')
  expect(screen.getByDisplayValue('Retain my changes')).toBeTruthy()
})

it('keeps open document edits on a transport failure and closes the editor on access denial',async()=>{
  const org=crypto.randomUUID()
  const directory={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  let connection:'available'|'offline'|'denied'='available'
  const client=new QueryClient()
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    if(path.endsWith(org)) {
      if(connection==='offline')throw new TypeError('Failed to fetch')
      if(connection==='denied')return Response.json({error:{code:'NOT_FOUND',message:'Workspace unavailable.'}},{status:404})
      return Response.json({data:directory})
    }
    return Response.json({data:path.endsWith('/documents')?[]:[directory]})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=documents']}><QueryClientProvider client={client}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByText('New document'))
  fireEvent.change(screen.getByLabelText('Content'),{target:{value:'Keep this draft'}})
  connection='offline'
  await client.invalidateQueries({queryKey:['organizations','recipient',org]})
  await screen.findByText(/You can keep editing/)
  expect(screen.getByDisplayValue('Keep this draft')).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button',{name:'Save document'}).disabled).toBe(true)
  connection='denied'
  await client.invalidateQueries({queryKey:['organizations','recipient',org]})
  await waitFor(()=>expect(screen.queryByLabelText('Content')).toBeNull())
})

it('saves a named lane, grouped label and an opt-in rule as one owner change',async()=>{
  const org=crypto.randomUUID()
  const rules={revision:0,names:{todo:'Ready',in_progress:'Doing',done:'Done'},labels:[],rule:null}
  const writes:unknown[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(init.method==='PUT') writes.push(JSON.parse(String(init.body)))
    const data=path.endsWith('/rules')?rules:path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=rules#labels']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  const labelsHeading=await screen.findByRole('heading',{name:'Label groups'})
  expect(document.activeElement).toBe(labelsHeading)
  fireEvent.click(await screen.findByRole('button',{name:'Engineering'}))
  fireEvent.change(screen.getByLabelText('To Do color'),{target:{value:'amber'}})
  fireEvent.change(screen.getByDisplayValue('Ready'),{target:{value:'Planned'}})
  fireEvent.click(screen.getByText('Add label'))
  fireEvent.change(screen.getByLabelText('group 1'),{target:{value:'Type'}})
  fireEvent.change(screen.getByLabelText('name 1'),{target:{value:'Bug'}})
  fireEvent.change(screen.getByLabelText('Label color 1'),{target:{value:'rose'}})
  fireEvent.change(screen.getByLabelText('Label description 1'),{target:{value:'Unexpected behavior'}})
  fireEvent.click(screen.getByLabelText(/Set priority on new tickets/))
  fireEvent.change(screen.getByLabelText(/When the title contains/),{target:{value:'outage'}})
  fireEvent.click(screen.getByText('Add priority rule'))
  fireEvent.change(screen.getAllByLabelText(/When the title contains/)[1],{target:{value:'minor'}})
  fireEvent.change(screen.getByLabelText('Test a title'),{target:{value:'Minor outage'}})
  expect(screen.getByText('Priority · high')).toBeTruthy()
  fireEvent.click(screen.getByText('Move up'))
  expect(screen.getByText('Priority · medium')).toBeTruthy()
  fireEvent.click(screen.getAllByText('Remove rule')[0])
  expect(writes).toEqual([])
  fireEvent.click(screen.getByText('Save rules'))
  await waitFor(()=>expect(writes).toMatchObject([{names:{todo:'Planned',done:'Shipped'},colors:{todo:'amber'},labels:[{group:'Type',name:'Bug',color:'rose',description:'Unexpected behavior'}],rule:{contains:'outage',priority:'high'}}]))
})

it('separates subscriptions, comment activity, active issues and backlog across projects',async()=>{
  const org=crypto.randomUUID()
  const base={following:false,projectId:org,project:'Studio',assignee:null,kind:'ticket',priority:'medium',dueDate:null,labels:[]}
  const rows=[
    {...base,id:crypto.randomUUID(),status:'in_review',title:'Review release',following:true},
    {...base,id:crypto.randomUUID(),status:'backlog',title:'Plan upgrade',lastComment:'2026-12-01T00:00:00Z'},
    {...base,id:crypto.randomUUID(),status:'done',title:'Finished work',lastComment:'2026-12-02T00:00:00Z'},
  ]
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    if(path.endsWith('/subscription')){
      rows[0].following=false
      return new Response(null,{status:204})
    }
    const data=path.endsWith('/overview')?rows:path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByText('Subscribed'))
  fireEvent.click(await screen.findByRole('button',{name:'Unsubscribe from Review release'}))
  await screen.findByText('No subscriptions to show.')
  fireEvent.click(screen.getByText('Activity'))
  expect(screen.getAllByText(/^(Finished work|Plan upgrade)$/).map(el=>el.textContent)).toEqual(['Finished work','Plan upgrade'])
  fireEvent.click(screen.getByText('All issues'))
  fireEvent.click(screen.getByRole('button',{name:'Active'}))
  expect(screen.getByText('Review release')).toBeTruthy()
  expect(screen.queryByText('Plan upgrade')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Backlog'}))
  expect(screen.getByText('Plan upgrade')).toBeTruthy()
  expect(screen.queryByText('Review release')).toBeNull()
})

it('opens a full issue from the keyboard menu and restores the filtered workspace list',async()=>{
  const org=crypto.randomUUID()
  const project=crypto.randomUUID()
  const studio={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const rows=['Launch API','Launch UI','Other work'].map(title=>({
    id:crypto.randomUUID(),title,project:'Release',projectId:project,kind:'ticket',status:'todo',
    priority:'medium',description:'',assignee:null,labels:[],startDate:null,dueDate:null,revision:1,
  }))
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/overview')?rows:path.endsWith('/comments')?[]:
      path.endsWith('/projects')?[{id:project,name:'Release',status:'todo'}]:
      path.endsWith('/projects/'+project)?{items:rows,members:[]}:path.endsWith(org)?studio:
      path.endsWith('/rules')?{names:{},labels:[]}:[studio]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=All+issues']}>
    <QueryClientProvider client={new QueryClient()}><Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes></QueryClientProvider>
  </MemoryRouter>)
  const search=await screen.findByRole('searchbox',{name:'Find work across projects'})
  fireEvent.change(search,{target:{value:'Launch'}})
  const first=await screen.findByRole('link',{name:/Launch API/})
  const second=screen.getByRole('link',{name:/Launch UI/})
  expect(screen.queryByRole('link',{name:/Other work/})).toBeNull()
  first.focus()
  fireEvent.keyDown(first,{key:'j'})
  expect(document.activeElement).toBe(second)
  fireEvent.keyDown(second,{key:'F10',shiftKey:true})
  fireEvent.click(await screen.findByRole('menuitem',{name:'Open full page'}))
  const issue=within(await screen.findByRole('dialog',{name:'Launch UI'}))
  expect(issue.getByRole('button',{name:'Compact editor'})).toBeTruthy()
  fireEvent.click(issue.getByRole('button',{name:'Compact editor'}))
  fireEvent.click(issue.getByRole('button',{name:'Cancel'}))
  const restored=await screen.findByRole('link',{name:/Launch UI/})
  expect(screen.getByRole<HTMLInputElement>('searchbox',{name:'Find work across projects'}).value).toBe('Launch')
  expect(screen.queryByRole('link',{name:/Other work/})).toBeNull()
  await waitFor(()=>expect(document.activeElement).toBe(restored))
})

it('edits workspace issue priority and team status with the latest revision',async()=>{
  const org=crypto.randomUUID()
  const team=crypto.randomUUID()
  const lane=crypto.randomUUID()
  const row={id:crypto.randomUUID(),title:'Launch QA',project:'Engineering',projectId:team,kind:'ticket',
    status:'todo',priority:'medium',assignee:null,labels:[],startDate:null,dueDate:null,revision:1,team:true,advanced:true}
  const workflow={revision:1,names:{todo:'Queue',in_progress:'Doing',done:'Done'},labels:[],rule:null,
    lanes:[{id:lane,name:'Testing',base:'in_review',color:'sky'}]}
  const writes:unknown[]=[]
  const paths:string[]=[]
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    paths.push(path)
    if(init.method==='PATCH'){
      expect(path).toBe('/api/v1/organizations/'+org+'/projects/'+team+'/items')
      const body=JSON.parse(String(init.body))
      writes.push(body)
      if(body.change.priority==='low')return Response.json({error:{message:'Issue changed. Refresh and retry.'}},{status:409})
      Object.assign(row,body.change,{revision:row.revision+1},body.change.lane?{laneName:'Testing'}:{})
      return new Response(null,{status:204})
    }
    return Response.json({data:path.endsWith('/overview')?[row]:path.endsWith('/rules')?workflow:path.endsWith(org)?workspace:[workspace]})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=All+issues']}>
    <QueryClientProvider client={new QueryClient()}><Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes></QueryClientProvider>
  </MemoryRouter>)
  const priority=await screen.findByRole<HTMLSelectElement>('combobox',{name:'Priority for Launch QA'})
  expect(paths.some(path=>path.includes('/spaces/'))).toBe(false)
  fireEvent.change(priority,{target:{value:'high'}})
  await waitFor(()=>expect(priority.value).toBe('high'))
  fireEvent.change(priority,{target:{value:'low'}})
  await screen.findByText('Issue changed. Refresh and retry.')
  await waitFor(()=>expect(priority.disabled).toBe(false))
  expect(priority.value).toBe('high')
  const status=screen.getByRole('button',{name:'Status for Launch QA'})
  fireEvent.keyDown(status,{key:'ArrowDown'})
  fireEvent.click(await screen.findByRole('menuitemradio',{name:'Testing'}))
  await waitFor(()=>expect(screen.getByRole('button',{name:'Status for Launch QA'}).textContent).toContain('Testing'))
  expect(paths).toContain('/api/v1/organizations/'+org+'/spaces/'+team+'/rules')
  expect(writes).toEqual([
    {items:[{id:row.id,revision:1}],change:{priority:'high'}},
    {items:[{id:row.id,revision:2}],change:{priority:'low'}},
    {items:[{id:row.id,revision:2}],change:{status:'in_review',lane}},
  ])
})

it('selects project tickets by keyboard, clears on filter change and submits only confirmed revisions',async()=>{
  const org=crypto.randomUUID()
  const items=['Alpha','Beta','Cycle'].map((title,i)=>({
    title,id:crypto.randomUUID(),revision:i+1,kind:i===2?'sprint':'ticket',
    status:'todo',description:'',labels:[],priority:'medium',assignee:null,dueDate:null,
  }))
  const updates:unknown[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(init.method==='PATCH'){
      expect(path).toBe('/api/v1/organizations/'+org+'/projects/'+org+'/items')
      updates.push(JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'}]:
      path.includes('/projects/')?{items,members:[],advanced:true}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  const first=await screen.findByText('Alpha')
  fireEvent.keyDown(first,{key:'j'})
  expect(document.activeElement).toBe(screen.getByText('Beta'))
  fireEvent.keyDown(first,{key:'x'})
  expect(screen.getByText('1 selected')).toBeTruthy()
  expect(screen.queryByLabelText('Select Cycle')).toBeNull()
  fireEvent.click(screen.getByText('Select all (2)'))
  expect(screen.getByText('2 selected')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Search project work'),{target:{value:'Beta'}})
  expect(screen.queryByText('2 selected')).toBeNull()
  fireEvent.click(screen.getByLabelText('Select Beta'))
  fireEvent.change(screen.getByLabelText('New property value'),{target:{value:'in_review'}})
  expect(updates).toHaveLength(0)
  fireEvent.click(screen.getByText('Apply to 1'))
  await waitFor(()=>expect(updates).toEqual([{items:[{id:items[1].id,revision:2}],change:{status:'in_review'}}]))
  await waitFor(()=>expect(screen.queryByText('1 selected')).toBeNull())
})

it.each([1,2])('routes a push click using only the signed-in account’s %i workspace(s)',async count=>{
  const workspaces=Array.from({length:count},(_,i)=>({id:crypto.randomUUID(),ownerId:'recipient',name:'Studio '+i}))
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/organizations')) return Response.json({data:workspaces})
    if(path.endsWith(workspaces[0].id)) return Response.json({data:{...workspaces[0],people:[],invitations:[]}})
    return Response.json({data:[]})
  })
  render(<MemoryRouter initialEntries={['/organizations?inbox=1']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  if(count===1) await screen.findByText('Welcome to your inbox')
  else expect(await screen.findAllByRole('link',{name:/Open inbox/})).toHaveLength(2)
})

it('searches accessible work and opens a document directly from its title',async()=>{
  const org=crypto.randomUUID(),doc=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/overview'))throw new Error('Search should not load the full workspace overview')
    const data=path.endsWith('/search')?{
      documents:[{id:doc,title:'Release guide',excerpt:''}],descriptions:[],comments:[],
      projects:[{id:org,title:'Release planning'}],
      work:[{id:crypto.randomUUID(),projectId:org,kind:'ticket',title:'Release notes',issueKey:null}],
    }:path.endsWith('/documents')?[{id:doc,title:'Release guide'}]:
      path.endsWith(doc)?{id:doc,title:'Release guide',body:'Read the checklist',revision:1}:
      path.endsWith('/projects')?[{id:org,name:'Release planning'}]:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=Search']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText('Find work across projects'),{target:{value:'release'}})
  await screen.findByText('Release notes')
  await screen.findByText('Release planning')
  fireEvent.click(await screen.findByText('Release guide'))
  await screen.findByText('Read the checklist')
})

it('previews a workspace template and includes it in the initial creation request',async()=>{
  const org=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const posted:unknown[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/items') && init.method==='POST'){
      posted.push(JSON.parse(String(init.body)))
      return new Response(null,{status:204})
    }
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'}]:
      path.includes('/projects/')?{items:[],members:[],rules:{templates:[{name:'Custom',body:'Expected impact'}]}}:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?new=issue']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(await screen.findByPlaceholderText('New ticket title'),{target:{value:'Upgrade plan'}})
  fireEvent.click(screen.getByText('Description and templates'))
  fireEvent.change(screen.getByLabelText(/Start from a template/),{target:{value:'custom-0'}})
  expect(screen.getByDisplayValue('Expected impact')).toBeTruthy()
  expect(posted).toEqual([])
  fireEvent.click(screen.getByText('Add ticket'))
  await waitFor(()=>expect(posted).toMatchObject([{title:'Upgrade plan',description:'Expected impact'}]))
})

it('searches team keys, opens the full editor and applies a slash command without saving', async()=>{
  const org=crypto.randomUUID()
  const id=crypto.randomUUID()
  const item={id,issueKey:'ENG-1',title:'Review API',description:'',status:'todo',kind:'ticket',labels:[],
    priority:'high',points:null,assignee:null,startDate:null,dueDate:null,revision:1}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[{id:org,name:'Engineering',status:'todo'}]:
      path.endsWith('/comments')?[]:path.includes('/projects/')?{items:[item],team:true,advanced:true,members:[]}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org+'&teamView=Issues']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText('Search project work'),{target:{value:'eng-1'}})
  fireEvent.keyDown(screen.getByText('Review API'),{key:'Enter',ctrlKey:true})
  expect(await screen.findByText('Compact editor')).toBeTruthy()
  const editor=within(screen.getByRole('dialog',{name:'Review API'}))
  expect(editor.getByRole('heading',{name:'Properties'})).toBeTruthy()
  expect(editor.getByRole<HTMLButtonElement>('button',{name:'Save changes'}).disabled).toBe(true)
  const copy=vi.fn(async()=>{})
  const browser=Object.create(navigator)
  Object.defineProperty(browser,'clipboard',{value:{writeText:copy}})
  vi.stubGlobal('navigator',browser)
  fireEvent.click(editor.getByRole('button',{name:'Copy link'}))
  await waitFor(()=>expect(copy).toHaveBeenCalledWith(
    location.origin+'/organizations/'+org+'?project='+org+'&issue='+id+'&full=1',
  ))
  const field=screen.getByLabelText('Description')
  fireEvent.change(field,{target:{value:'/bold'}})
  fireEvent.keyDown(field,{key:'Enter'})
  expect(screen.getByDisplayValue('**Text**')).toBeTruthy()
  fireEvent.click(screen.getByText('Compact editor'))
  expect(screen.getByDisplayValue('**Text**')).toBeTruthy()
})

it('edits priority inline and limits favorites to issues in the current project',async()=>{
  const org=crypto.randomUUID()
  const id=crypto.randomUUID()
  const item={id,title:'Review specs',description:'',status:'todo',kind:'ticket',labels:[],
    priority:'high',points:null,assignee:null,startDate:null,dueDate:null,revision:4}
  const writes:unknown[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(init.method==='PATCH'){writes.push(JSON.parse(String(init.body)));return new Response(null,{status:204})}
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'}]:
      path.includes('/projects/')?{items:[item,{...item,id:crypto.randomUUID(),title:'Another ticket'}],members:[]}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.contextMenu(await screen.findByText('Review specs'))
  fireEvent.click(await screen.findByText('Add to favorites'))
  fireEvent.click(screen.getByText('Favorites'))
  expect(screen.queryByText('Another ticket')).toBeNull()
  fireEvent.change(screen.getByLabelText('Priority for Review specs'),{target:{value:'low'}})
  await waitFor(()=>expect(writes).toEqual([{items:[{id,revision:4}],change:{priority:'low'}}]))
})

it('accepts unassigned issues and restores them to the workspace queue',async()=>{
  const org=crypto.randomUUID()
  const id=crypto.randomUUID()
  const item={id,projectId:org,project:'Release',title:'Review design',assignee:null,kind:'ticket',status:'todo',
    priority:'medium',dueDate:null,triageAccepted:false,revision:1}
  const writes:string[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    if(path.endsWith('/notifications'))return Response.json({data:[]})
    if(path.endsWith('/items')){
      const input=JSON.parse(String(init.body))
      expect(input.items).toEqual([{id,revision:item.revision}])
      writes.push(input.change.triage)
      item.triageAccepted=input.change.triage==='accept'
      item.revision++
      return new Response(null,{status:204})
    }
    const data=path.endsWith('/overview')?[item]:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByText('Triage'))
  fireEvent.click(await screen.findByText('Accept'))
  await waitFor(()=>expect(screen.queryByText('Review design')).toBeNull())
  fireEvent.click(screen.getByText('Accepted'))
  fireEvent.click(await screen.findByText('Return to triage'))
  await waitFor(()=>expect(screen.queryByText('Review design')).toBeNull())
  fireEvent.click(screen.getByText('Incoming'))
  expect(await screen.findByText('Review design')).toBeTruthy()
  expect(writes).toEqual(['accept','restore'])
})

it('switches from team issues to triage and counts only open unassigned issues',async()=>{
  const org=crypto.randomUUID()
  const issue={issueKey:'ENG-1',description:'',status:'todo',kind:'ticket',labels:[],priority:'high',points:null,
    assignee:null,startDate:null,dueDate:null,revision:1,triageAccepted:false}
  const items=[
    {...issue,title:'Check crash'},
    {...issue,title:'Reviewed',triageAccepted:true},
    {...issue,title:'Assigned',assignee:'owner'},
    {...issue,title:'Finished',status:'done'},
  ].map(item=>({...item,id:crypto.randomUUID()}))
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[{id:org,name:'Engineering',status:'todo'}]:
      path.includes('/projects/')?{items,team:true,members:[]}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org+'&teamView=Issues']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText('Team view'),{target:{value:'Triage'}})
  expect(await screen.findByRole('button',{name:'Incoming 1'})).toBeTruthy()
  expect(screen.getByText('Check crash')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Accepted 1'}))
  expect(screen.getByText('Reviewed')).toBeTruthy()
  expect(screen.queryByText('Check crash')).toBeNull()
})

it('previews the destination team and submits the expected route to the source',async()=>{
  const org=crypto.randomUUID(),destination=crypto.randomUUID()
  const writes:unknown[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    if(path.endsWith('/items')&&init.method==='POST'){
      writes.push([path,JSON.parse(String(init.body))])
      return new Response(null,{status:204})
    }
    const data=path.endsWith('/projects')?[{id:org,name:'Engineering',status:'todo',team:true},{id:destination,name:'Support',status:'todo',team:true}]:
      path.includes('/projects/')?{items:[],team:true,members:[],rules:{routes:[{field:'title',value:'refund',destination}]}}:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+org+'&new=issue']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(await screen.findByPlaceholderText('New ticket title'),{target:{value:'Refund missing'}})
  expect(screen.getByText(/entire issue/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Route to Support'}))
  await waitFor(()=>expect(writes).toEqual([['/api/v1/organizations/'+org+'/projects/'+org+'/items',expect.objectContaining({expectedTeam:destination})]]))
})

it('separates workspace navigation from administration and recovers from an unavailable project',async()=>{
  const org=crypto.randomUUID(),team=crypto.randomUUID(),missing=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[
      {id:org,name:'General',status:'todo'},{id:team,name:'Engineering',status:'todo',team:true}
    ]:path.endsWith('/projects/'+team)?{team:true,items:[],members:[]}:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?project='+missing+'&issue='+missing]}>
    <QueryClientProvider client={new QueryClient()}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
    </QueryClientProvider>
  </MemoryRouter>)
  await screen.findByText('This team or project is unavailable.')
  expect(screen.getByRole('link',{name:'Projects'}).getAttribute('aria-current')).toBe('page')
  expect(screen.getByText('Workspace settings').closest('details')?.open).toBe(false)
  expect(screen.getByRole('option',{name:'Engineering'}).closest('optgroup')?.getAttribute('label')).toBe('Teams')
  expect(screen.getByRole('option',{name:'General'}).closest('optgroup')?.getAttribute('label')).toBe('Projects')
  fireEvent.change(screen.getByLabelText('Team or project'),{target:{value:team}})
  await screen.findByRole('button',{name:'New issue'})
  expect(screen.queryByText('This team or project is unavailable.')).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:'Search'}))
  await screen.findByLabelText('Find work across projects')
  expect(screen.getByRole('navigation',{name:'Workspace work'}).querySelector('[aria-current="page"]')?.textContent).toBe('Search')
})

it('guides owners from an empty project to the composer and focuses the invitation form',async()=>{
  const org=crypto.randomUUID()
  const workspace={id:org,name:'First workspace',ownerId:'recipient',people:[],invitations:[]}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'}]:
      path.endsWith('/projects/'+org)?{items:[],members:[]}:
      path.endsWith('/teams')||path.endsWith('/spaces')?[]:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org]}>
    <QueryClientProvider client={new QueryClient()}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
    </QueryClientProvider>
  </MemoryRouter>)
  fireEvent.click(await screen.findByRole('button',{name:'Create your first issue'}))
  expect(document.activeElement).toBe(screen.getByPlaceholderText('New ticket title'))
  fireEvent.click(screen.getByRole('button',{name:'Hide form'}))
  fireEvent.click(screen.getByRole('link',{name:'Invite a teammate'}))
  const invite=await screen.findByLabelText('Invite by verified email')
  await waitFor(()=>expect(document.activeElement).toBe(invite))
  fireEvent.click(screen.getByRole('link',{name:'Back to workspace'}))
  fireEvent.click(await screen.findByRole('button',{name:'Dismiss guide'}))
  expect(screen.queryByRole('heading',{name:'Get started'})).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:'Search'}))
  fireEvent.click(screen.getByRole('link',{name:'Projects'}))
  await screen.findByRole('button',{name:'New issue'})
  expect(screen.queryByRole('heading',{name:'Get started'})).toBeNull()
})

it('opens the current saved view from the workspace directory and can exit it',async()=>{
  const org=crypto.randomUUID(),view=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const calls:string[]=[]
  const writes:unknown[]=[]
  vi.stubGlobal('confirm',()=>true)
  vi.stubGlobal('fetch',async(path:string,init?:RequestInit)=>{
    if(init?.method==='PATCH')writes.push(JSON.parse(String(init.body)))
    calls.push(path)
    if(path.endsWith('/logo'))return new Response(null,{status:204})
    const data=path.endsWith('/views/'+view)?{id:view,name:writes.length?'Updated view':'Current urgent view',revision:writes.length?2:1,layout:{
      version:1,board:true,grouped:false,filters:{search:'',kind:'ticket',label:'',priority:'high',
        status:'',assignee:'',sprint:'',epic:'',sort:'Title'},
    }}:path.endsWith('/views')?{items:[{id:view,name:'Urgent',projectId:org,project:'General'}],next:null}:
      path.endsWith('/projects')?[{id:org,name:'General',status:'todo'}]:
      path.endsWith('/projects/'+org)?{items:[],members:[]}:
      path.endsWith(org)?workspace:[workspace]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=Views']}>
    <QueryClientProvider client={new QueryClient()}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
    </QueryClientProvider>
  </MemoryRouter>)
  fireEvent.click(await screen.findByRole('link',{name:/Urgent.*General/}))
  await screen.findByRole('heading',{name:'Current urgent view'})
  expect((await screen.findByRole('button',{name:'Board'})).getAttribute('aria-pressed')).toBe('true')
  fireEvent.change(screen.getByLabelText('Shared view name'),{target:{value:'Updated view'}})
  fireEvent.click(screen.getByRole('button',{name:'Update shared view'}))
  await screen.findByRole('heading',{name:'Updated view'})
  expect(writes).toEqual([expect.objectContaining({name:'Updated view',revision:1,layout:expect.objectContaining({board:true})})])
  expect(calls.some(path=>path.endsWith('/overview'))).toBe(false)
  fireEvent.click(screen.getByRole('button',{name:'Exit shared view'}))
  await screen.findByRole('button',{name:'New issue'})
  expect(screen.queryByRole('heading',{name:'Current urgent view'})).toBeNull()
})

it('advances the shared-view cursor and resets it when the search changes',async()=>{
  const org=crypto.randomUUID()
  const workspace={id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}
  const cursor={id:crypto.randomUUID(),name:'Alpha',project:'General',projectId:org}
  const requests:URLSearchParams[]=[]
  vi.stubGlobal('fetch',async(path:string)=>{
    const url=new URL(path,'http://localhost')
    if(url.pathname.endsWith('/logo'))return new Response(null,{status:204})
    if(url.pathname.endsWith('/views')){
      requests.push(url.searchParams)
      const defaultPage=!url.searchParams.has('after')&&!url.searchParams.has('search')
      return Response.json({data:{items:[defaultPage?cursor:{...cursor,name:'Beta'}],next:defaultPage?cursor:null}})
    }
    return Response.json({data:path.endsWith(org)?workspace:[workspace]})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=Views']}>
    <QueryClientProvider client={new QueryClient()}>
      <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
    </QueryClientProvider>
  </MemoryRouter>)
  fireEvent.click(await screen.findByRole('button',{name:'Next'}))
  await screen.findByText('Page 2')
  await screen.findByRole('link',{name:/Beta/})
  expect(requests.at(-1)?.get('after')).toBe(JSON.stringify(cursor))
  fireEvent.change(screen.getByRole('searchbox',{name:'Find work across projects'}),{target:{value:'Beta'}})
  await waitFor(()=>expect(requests.at(-1)?.get('search')).toBe('Beta'))
  expect(requests.at(-1)?.has('after')).toBe(false)
})
