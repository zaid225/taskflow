// @vitest-environment jsdom
import { expect,it,vi } from 'vitest'
import { QueryClient,QueryClientProvider } from '@tanstack/react-query'
import { act,fireEvent,render,screen,waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { monthSpan } from './roadmap-dates'
import { Roadmap } from './roadmap'
import { laneOptions,laneChange } from './issue-lanes'
import { defaultSettings,workflowSettings } from '../../../shared/schemas/workspace-tools'

it('clips ranges to a leap month and does not infer missing dates',()=>{
  expect(monthSpan({startDate:'2024-01-31',dueDate:'2024-03-01'},'2024-02')).toEqual({left:'0%',width:'100%'})
  expect(monthSpan({startDate:null,dueDate:'2024-02-29'},'2024-02')?.width).toBe(1/29*100+'%')
  expect(monthSpan({startDate:null,dueDate:null},'2024-02')).toBeNull()
})

it('navigates to dated work and links to the protected project editor',()=>{
  const page=render(<MemoryRouter><Roadmap org="org" userId="viewer" items={[{id:'item',labels:[],projectId:'p',project:'Web',kind:'epic',title:'Spring launch',priority:'high',assignee:null,status:'todo',startDate:null,dueDate:'2024-02-29'}]}/></MemoryRouter>)
  fireEvent.click(page.getByText('Jump to work'))
  expect(page.getByRole('link').getAttribute('href')).toBe('/organizations/org?project=p&issue=item&full=1')
  fireEvent.click(page.getByLabelText('Next three months'))
  expect(page.queryByRole('link')).toBeNull()
  page.unmount()
})

const api=vi.hoisted(()=>vi.fn())
vi.mock('./use-workspaces',async original=>({
  ...await original<typeof import('./use-workspaces')>(),
  useOrganizationApi:()=>api,
}))

it('edits dates in the roadmap and requires review when another editor wins',async()=>{
  const item={
    id:crypto.randomUUID(),projectId:'project',project:'Web',kind:'epic' as const,title:'Release',
    priority:'high' as const,status:'todo' as const,assignee:null,startDate:null,dueDate:null,labels:[],revision:1,
  }
  const cache=new QueryClient()
  const renderItem=(row:typeof item)=> <MemoryRouter><QueryClientProvider client={cache}>
    <Roadmap items={[row]} org="org" userId="viewer"/>
  </QueryClientProvider></MemoryRouter>
  api.mockReset().mockResolvedValue(undefined)
  const page=render(renderItem(item))
  fireEvent.click(screen.getByRole('button',{name:'Edit dates for Release'}))
  expect(await screen.findByRole('dialog',{name:'Edit roadmap dates'})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Start date'),{target:{value:'2027-01-08'}})
  fireEvent.change(screen.getByLabelText('Due date'),{target:{value:'2027-01-06'}})
  expect(screen.getByRole<HTMLButtonElement>('button',{name:'Save dates'}).disabled).toBe(true)
  expect(api).not.toHaveBeenCalled()
  act(()=>page.rerender(renderItem({...item,revision:2})))
  expect(screen.getByText('The server dates changed while this form was open.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Load current dates'}))
  fireEvent.change(screen.getByLabelText('Due date'),{target:{value:'2027-01-12'}})
  fireEvent.click(screen.getByRole('button',{name:'Save dates'}))
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull())
  expect(api).toHaveBeenCalledExactlyOnceWith('/org/projects/project/items/'+item.id+'/dates','PATCH',{
    startDate:null,dueDate:'2027-01-12',revision:2,
  })
  page.unmount()
})

it('maps extra lanes to their base and rejects duplicate display names',()=>{
  const id=crypto.randomUUID()
  const config=workflowSettings.parse({...defaultSettings,lanes:[{id,name:'Testing',base:'in_review',color:'sky'}]})
  expect(laneChange(laneOptions(true,config).find(o=>o.id===id)!)).toEqual({status:'in_review',lane:id})
  expect(workflowSettings.safeParse({...config,lanes:[{...config.lanes![0],name:'done'}]}).success).toBe(false)
})
