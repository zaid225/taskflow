import { z } from 'zod'
import { repositoryName } from '../../shared/schemas/project-work'
import type { WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'

const pull=z.object({number:z.int().positive(),title:z.string().max(512)})
const review=z.object({
  id:z.int().positive(),state:z.string().max(40),submitted_at:z.string().nullable(),
  user:z.object({login:z.string().max(100)}).nullable(),
})
export async function readReviews(env:WorkerBindings,project:string,number?:number) {
  const token=env.GITHUB_REVIEW_TOKEN
  const repo=repositoryName.safeParse(env.GITHUB_REVIEW_REPOSITORY)
  if(!token||env.GITHUB_REVIEW_PROJECT!==project||!repo.success) {
    throw new RequestError(404,'REVIEWS_DISABLED','No review integration configured for this project.')
  }
  try{
    const url='https://api.github.com/repos/'+repo.data+'/pulls'+(number?'/'+number+'/reviews?per_page=100':'?state=open&per_page=50')
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{
      Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'TaskFlow-Reviews',
    }})
    if(!res.ok)throw new Error()
    const data=await res.json()
    return {repository:repo.data,more:res.headers.get('link')?.includes('rel="next"')??false,
      pulls:number?[]:z.array(pull).max(50).parse(data),
      reviews:number?z.array(review).max(100).parse(data):[]}
  }catch{throw new RequestError(502,'REVIEWS_UNAVAILABLE','GitHub reviews unavailable. Check repository access and retry.')}
}
