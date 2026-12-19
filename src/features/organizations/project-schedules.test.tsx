// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectSchedules } from './project-schedules'
import type { Schedule } from '../../../shared/schemas/schedules'

vi.mock('@clerk/react',()=>({useAuth:()=>({getToken:async()=>'fixture'})}))
afterEach(()=>{cleanup();vi.unstubAllGlobals()})

it('creates an automatic cycle and requires confirmation to stop future runs',async()=>{
  let rows:Schedule[]=[]
  vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
    if(init.method==='GET')return Response.json({data:rows})
    if(init.method==='POST')rows=[{...JSON.parse(String(init.body)),previous:null,history:[]}]
    if(init.method==='DELETE'&&path.endsWith('/'+rows[0].id))rows=[]
    return new Response(null,{status:204})
  })
  const confirm=vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm',confirm)
  render(<QueryClientProvider client={new QueryClient()}>
    <ProjectSchedules path="/workspace/projects/project" scope={['test']}/>
  </QueryClientProvider>)
  fireEvent.change(await screen.findByLabelText('Schedule'),{target:{value:'sprint'}})
  expect(screen.queryByRole('option',{name:'Day'})).toBeNull()
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Delivery'}})
  fireEvent.click(screen.getByText('Create schedule'))
  const stop=await screen.findByText('Stop schedule')
  await waitFor(()=>expect(stop.hasAttribute('disabled')).toBe(false))
  expect(rows).toMatchObject([{kind:'sprint',title:'Delivery',interval:7}])
  fireEvent.click(stop)
  expect(rows).toHaveLength(1)
  fireEvent.click(stop)
  await waitFor(()=>expect(screen.queryByText('Stop schedule')).toBeNull())
  expect(rows).toHaveLength(0)
})
