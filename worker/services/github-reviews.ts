import { z } from 'zod'
import { repositoryName } from '../../shared/schemas/project-work'
import type { WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'

const pull=z.object({number:z.int().positive(),title:z.string().max(512)})
const review=z.object({
  id:z.int().positive(),state:z.string().max(40),submitted_at:z.string().nullable(),
  user:z.object({login:z.string().max(100)}).nullable(),
})
export async function readReviews(env:WorkerBindings,project:string,number?:number,page=1) {
  const token=env.GITHUB_REVIEW_TOKEN?.trim()
  const repo=repositoryName.safeParse(env.GITHUB_REVIEW_REPOSITORY)
  if(!token||env.GITHUB_REVIEW_PROJECT!==project||!repo.success) {
    throw new RequestError(404,'REVIEWS_DISABLED','No review integration configured for this project.')
  }
  try{
    const url='https://api.github.com/repos/'+repo.data+'/pulls'+(number?'/'+number+'/reviews?per_page=100':'?state=open&per_page=50')+(page>1?'&page='+page:'')
    const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{
      Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'TaskFlow-Reviews',
    }})
    if(!res.ok){
      await res.body?.cancel()
      if(res.status>=300&&res.status<400)throw new RequestError(409,'GITHUB_REDIRECT','GitHub redirected the review request. If the repository moved, select it again.')
      if(res.status===401)throw new RequestError(502,'REVIEW_TOKEN_INVALID','GitHub rejected the token. Ask the workspace owner to check expiry and replace the complete token.')
      if(res.status===429 || res.headers.get('x-ratelimit-remaining')==='0')throw new RequestError(429,'REVIEW_LIMIT','GitHub rate limit reached. Retry later.')
      if(res.status===403||res.status===404)throw new RequestError(502,'REVIEW_ACCESS','Check repository name, Pull requests read access, organization approval and pull request number.')
      throw new Error()
    }
    const data=await res.json()
    return {repository:repo.data,more:res.headers.get('link')?.includes('rel="next"')??false,
      pulls:number?[]:z.array(pull).max(50).parse(data),
      reviews:number?z.array(review).max(100).parse(data):[]}
  }catch(error){
    if(error instanceof RequestError)throw error
    throw new RequestError(502,'REVIEWS_UNAVAILABLE','GitHub reviews unavailable. Check repository access and retry.')}
}
