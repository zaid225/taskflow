// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import OrganizationsPage from './organizations-page'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ userId: 'recipient', getToken: async () => 'fixture' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
    if (path.endsWith('/projects')) return Response.json({ data: [{ id: project, name: 'Release', status: 'todo' }] })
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
  fireEvent.click(screen.getByRole('link', { name: 'Projects' }))
  expect((await screen.findByLabelText('Active project') as HTMLSelectElement).value).toBe(project)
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
  fireEvent.change(screen.getByLabelText('View name'),{target:{value:'Launch board'}})
  fireEvent.click(screen.getByText(/Save view/))
  fireEvent.click(screen.getByText('List'))
  fireEvent.click(screen.getByText('Clear filters'))
  fireEvent.click(screen.getByText('Launch board'))
  expect(screen.getByText('Board').getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByDisplayValue('release')).toBeTruthy()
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

it('switches between personal assignments, triage, roadmap and synced inbox',async()=>{
  const org=crypto.randomUUID()
  let synced=false
  const item={id:crypto.randomUUID(),projectId:org,project:'Release',title:'Owned task',assignee:'owner',kind:'ticket',status:'todo',priority:'medium',dueDate:null}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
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
  fireEvent.click(await screen.findByText('Review subscription'))
  expect(screen.getByText(/Authorize ₹12 annually/)).toBeTruthy()
  expect(writes).toEqual([])
  fireEvent.click(screen.getByText('Create checkout'))
  expect((await screen.findByText('Continue on Razorpay')).getAttribute('href')).toBe('https://rzp.io/i/test')
  expect(writes).toEqual(['{"confirm":true}'])
  expect(screen.queryByText('Project health')).toBeNull()
})

it('shows project completion and drills into completed issues by label',async()=>{
  const org=crypto.randomUUID()
  const item={id:crypto.randomUUID(),projectId:org,project:'Alpha',title:'Export data',assignee:null,
    kind:'ticket',status:'done',priority:'medium',dueDate:null,labels:['Reports']}
  vi.stubGlobal('fetch',async(path:string)=>{
    if(path.endsWith('/logo')) return new Response(null,{status:204})
    const data=path.endsWith('/overview')?[item]:path.endsWith('/projects')?[{id:org,name:'Alpha',status:'todo'}]:
      path.endsWith(org)?{id:org,name:'Studio',ownerId:'recipient',people:[],invitations:[]}: [{id:org,name:'Studio',ownerId:'recipient'}]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=work&tab=All+projects']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByText('100%')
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
  render(<MemoryRouter initialEntries={['/organizations/'+org+'?view=rules']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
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
  expect(writes).toEqual([])
  fireEvent.click(screen.getByText('Save rules'))
  await waitFor(()=>expect(writes).toMatchObject([{names:{todo:'Planned',done:'Shipped'},colors:{todo:'amber'},labels:[{group:'Type',name:'Bug',color:'rose',description:'Unexpected behavior'}],rule:{contains:'outage',priority:'high'}}]))
})
