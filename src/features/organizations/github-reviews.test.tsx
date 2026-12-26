// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { GithubReviews } from './github-reviews'
import { GithubConnection } from './github-connection'

const api=vi.hoisted(()=>vi.fn())
vi.mock('@clerk/react',()=>({useAuth:()=>({userId:'tester'})}))
vi.mock('./use-workspaces',()=>({useOrganizationApi:()=>api}))
afterEach(cleanup)

it('refreshes empty installation and repository results in place',async()=>{
  const empty={options:[],more:false}
  api.mockReset().mockResolvedValueOnce({login:'tester'})
    .mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({...empty,options:[{id:17,name:'Example installation'}]})
    .mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({...empty,options:[{id:42,name:'example/project'}]})
  render(<QueryClientProvider client={new QueryClient()}>
    <GithubConnection path="/project/github" slug="task-flow-ticketing" result={null} owner={false} sources={[]}/>
  </QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button',{name:'Refresh installations'}))
  fireEvent.click(await screen.findByRole('button',{name:'Example installation'}))
  fireEvent.click(await screen.findByRole('button',{name:'Refresh repositories'}))
  await screen.findByRole('button',{name:'example/project'})
  expect(api.mock.calls.map(([path])=>path)).toEqual([
    '/project/github/account',
    '/project/github/choices?page=1',
    '/project/github/choices?page=1',
    '/project/github/choices?page=1&installation=17',
    '/project/github/choices?page=1&installation=17',
  ])
})

it('starts review pagination at one and returns to the previous pull list page',async()=>{
  const page={repository:'example/project',more:true,reviews:[],pulls:[]}
  api.mockResolvedValueOnce({...page,pulls:[{number:1,title:'First'}]})
    .mockResolvedValueOnce({...page,more:false,pulls:[{number:2,title:'Second'}]})
    .mockResolvedValueOnce({...page,reviews:[{id:10,state:'APPROVED',user:null,submitted_at:null}]})
    .mockResolvedValue({...page,more:false,pulls:[{number:2,title:'Second'}]})
  render(<QueryClientProvider client={new QueryClient()}><GithubReviews path="/org/projects/project"/></QueryClientProvider>)
  fireEvent.click(await screen.findByText('Next'))
  fireEvent.click(await screen.findByText('#2 · Second'))
  await screen.findByText(/APPROVED/)
  expect(api).toHaveBeenLastCalledWith('/org/projects/project/reviews?page=1&pull=2')
  fireEvent.click(screen.getByText('Open pull requests'))
  await screen.findByText('#2 · Second')
  expect(api).toHaveBeenLastCalledWith('/org/projects/project/reviews?page=2')
})

it('filters loaded pull requests without posting to GitHub or refetching',async()=>{
  api.mockReset().mockResolvedValue({
    repository:'example/project',more:false,reviews:[],
    pulls:[{number:7,title:'Improve search'},{number:27,title:'Polish billing'}],
  })
  render(<QueryClientProvider client={new QueryClient()}><GithubReviews path="/org/projects/project"/></QueryClientProvider>)
  const filter=await screen.findByRole('searchbox',{name:'Filter pull requests on this page'})
  fireEvent.change(filter,{target:{value:'#27'}})
  expect(screen.getByRole('button',{name:/Polish billing/})).toBeTruthy()
  expect(screen.queryByText(/Improve search/)).toBeNull()
  fireEvent.change(filter,{target:{value:'missing'}})
  expect(screen.getByText('No matching pull requests on this page.')).toBeTruthy()
  expect(api).toHaveBeenCalledTimes(1)
})

it('shares an issue with the project only after explicit confirmation',async()=>{
  const {GithubIssues}=await import('./github-issues')
  const issue={number:42,title:'Fix layout'}
  const repo='example/project'
  api.mockReset().mockResolvedValueOnce({repository:repo,issues:[issue],more:false}).mockResolvedValueOnce('ticket')
  render(<QueryClientProvider client={new QueryClient()}><GithubIssues path="/project/github" repo={repo} owner sources={[]}/></QueryClientProvider>)
  fireEvent.click(await screen.findByText('Import issue'))
  fireEvent.click(screen.getByText('Cancel'))
  expect(api).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Import issue'))
  fireEvent.click(screen.getByText('Confirm import'))
  await screen.findByText(/is linked in the project backlog/)
  expect(api).toHaveBeenLastCalledWith('/project/github/issues/import','POST',{...issue,repository:repo,shareWithProject:true})
})

it('loads sync activity on demand even if the personal GitHub connection is unavailable',async()=>{
  const {GithubConnection}=await import('./github-connection')
  const id=crypto.randomUUID()
  let state='queued'
  api.mockReset().mockImplementation(async(path:string)=>{
    if(path.endsWith('/account'))throw Error('GitHub connection unavailable')
    if(path.endsWith('/automatic/activity'))return [{id,issue:42,action:'closed',state,receivedAt:'2026-12-24T12:00:00.000Z'}]
    return {available:true,binding:{id,repository:'example/project'}}
  })
  render(<QueryClientProvider client={new QueryClient()}>
    <GithubConnection path="/project/github" slug="example" result={null} owner sources={[]}/>
  </QueryClientProvider>)
  const open=await screen.findByRole('button',{name:'Sync activity'})
  expect(screen.getByRole('button',{name:'Retry GitHub connection'})).toBeTruthy()
  expect(api).not.toHaveBeenCalledWith('/project/github/automatic/activity')
  fireEvent.click(open)
  await screen.findByText('Waiting for next sync')
  state='applied'
  fireEvent.click(screen.getByRole('button',{name:'Refresh activity'}))
  expect(await screen.findByText('Ticket updated')).toBeTruthy()
})
