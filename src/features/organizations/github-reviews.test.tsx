// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { GithubReviews } from './github-reviews'

const api=vi.hoisted(()=>vi.fn())
vi.mock('@clerk/react',()=>({useAuth:()=>({userId:'tester'})}))
vi.mock('./use-workspaces',()=>({useOrganizationApi:()=>api}))
afterEach(cleanup)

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
