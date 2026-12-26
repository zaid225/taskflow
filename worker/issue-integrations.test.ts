import {afterEach,expect,it,vi} from 'vitest'
import {readReviews} from './services/github-reviews'
import {validateImage} from './services/issue-assets'

afterEach(()=>vi.unstubAllGlobals())

it('restricts GitHub requests to the configured project and returns only review metadata',async()=>{
  const env={GITHUB_REVIEW_PROJECT:'project',GITHUB_REVIEW_TOKEN:'fixture',GITHUB_REVIEW_REPOSITORY:'example/sample'}
  const fetch=vi.fn(async()=>Response.json([{id:1,user:{login:'reviewer'},submitted_at:null,state:'APPROVED',body:'private'}]))
  vi.stubGlobal('fetch',fetch)
  await expect(readReviews(env,'other',3)).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
  const result=await readReviews(env,'project',3)
  expect(result.reviews).toEqual([{id:1,user:{login:'reviewer'},state:'APPROVED',submitted_at:null}])
  expect(fetch).toHaveBeenCalledWith('https://api.github.com/repos/example/sample/pulls/3/reviews?per_page=100',expect.objectContaining({redirect:'manual'}))
  fetch.mockResolvedValueOnce(Response.redirect('https://example.invalid/',302))
  await expect(readReviews(env,'project',3)).rejects.toMatchObject({code:'GITHUB_REDIRECT'})
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('rejects HTML, invalid PNG headers and large attachments',()=>{
  for(const data of [new TextEncoder().encode('<html>').buffer,new ArrayBuffer(70),new ArrayBuffer(1048577)]){
    expect(()=>validateImage(data)).toThrow()
  }
})

it('uses only the configured GitHub host when paging and sanitizes rejected credentials',async()=>{
  const env={GITHUB_REVIEW_PROJECT:'project',GITHUB_REVIEW_TOKEN:'fixture',GITHUB_REVIEW_REPOSITORY:'example/sample'}
  const transport=vi.fn().mockResolvedValueOnce(Response.json([],{headers:{Link:'<https://example.invalid/>; rel="next"'}}))
  vi.stubGlobal('fetch',transport)
  expect((await readReviews(env,'project',undefined,2)).more).toBe(true)
  expect(transport.mock.calls[0][0]).toBe('https://api.github.com/repos/example/sample/pulls?state=open&per_page=50&page=2')
  for(const [status,code] of [[401,'REVIEW_TOKEN_INVALID'],[403,'REVIEW_ACCESS'],[404,'REVIEW_ACCESS'],[429,'REVIEW_LIMIT']] as const){
    transport.mockResolvedValueOnce(new Response('private-provider-error',{status}))
    await expect(readReviews(env,'project',2,3)).rejects.toMatchObject({code,message:expect.not.stringContaining('private-provider-error')})
  }
})
