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
  expect(fetch).toHaveBeenCalledWith('https://api.github.com/repos/example/sample/pulls/3/reviews?per_page=100',expect.objectContaining({redirect:'error'}))
})

it('rejects HTML, invalid PNG headers and large attachments',()=>{
  for(const data of [new TextEncoder().encode('<html>').buffer,new ArrayBuffer(70),new ArrayBuffer(1048577)]){
    expect(()=>validateImage(data)).toThrow()
  }
})
