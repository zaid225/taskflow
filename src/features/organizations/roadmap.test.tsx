// @vitest-environment jsdom
import { expect,it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { fireEvent,render } from '@testing-library/react'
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
  const page=render(<MemoryRouter><Roadmap org="org" items={[{id:'item',labels:[],projectId:'p',project:'Web',kind:'epic',title:'Spring launch',priority:'high',assignee:null,status:'todo',startDate:null,dueDate:'2024-02-29'}]}/></MemoryRouter>)
  fireEvent.click(page.getByText('Jump to work'))
  expect(page.getByRole('link').getAttribute('href')).toBe('/organizations/org?project=p&issue=item&full=1')
  fireEvent.click(page.getByLabelText('Next three months'))
  expect(page.queryByRole('link')).toBeNull()
  page.unmount()
})

it('maps extra lanes to their base and rejects duplicate display names',()=>{
  const id=crypto.randomUUID()
  const config=workflowSettings.parse({...defaultSettings,lanes:[{id,name:'Testing',base:'in_review',color:'sky'}]})
  expect(laneChange(laneOptions(true,config).find(o=>o.id===id)!)).toEqual({status:'in_review',lane:id})
  expect(workflowSettings.safeParse({...config,lanes:[{...config.lanes![0],name:'done'}]}).success).toBe(false)
})
