import { AwsClient } from 'aws4fetch'
import type { WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'

export const imageLimit=1024*1024
const unavailable=()=>new RequestError(503,'ATTACHMENT_UNAVAILABLE','Could not access private image storage.')
export function validateImage(body:ArrayBuffer){
  const bytes=new Uint8Array(body)
  const view=new DataView(body)
  const valid=body.byteLength>=57 && body.byteLength<=imageLimit &&
    [137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((b,i)=>bytes[i]===b) &&
    [16,20].every(i=>view.getUint32(i)>0 && view.getUint32(i)<=2048) &&
    view.getUint32(body.byteLength-8)===0x49454e44
  if(!valid) throw new RequestError(415,'INVALID_IMAGE','Use a PNG up to 1 MB and 2048 pixels per side.')
}

export function imageStorage(env:WorkerBindings,org:string,project:string,item:string){
  const {SUPABASE_URL:url,SUPABASE_STORAGE_ACCESS_KEY_ID:accessKeyId,SUPABASE_STORAGE_SECRET_KEY:secretAccessKey,SUPABASE_BUCKET_REGION:region}=env
  if(env.ISSUE_IMAGES_ENABLED!=='true'||!url||!/^https:\/\/[a-z0-9]+\.storage\.supabase\.co\/storage\/v1\/s3$/.test(url)
    ||!accessKeyId||!secretAccessKey||!region) throw unavailable()
  const client=new AwsClient({accessKeyId,secretAccessKey,region,service:'s3',retries:0})
  return async (id:string,body?:ArrayBuffer)=>{
    if(body)validateImage(body)
    try{
      const res=await client.fetch([url,'taskflow-issue-images',org,project,item,id+'.png'].join('/'),{
        method:body?'PUT':'GET',body,headers:body?{'Content-Type':'image/png'}:{},redirect:'error',signal:AbortSignal.timeout(10000),
      })
      if(!res.ok)throw unavailable()
      if(body)return null
      if(!res.headers.has('Content-Length')||Number(res.headers.get('Content-Length'))>imageLimit)throw unavailable()
      const bytes=await res.arrayBuffer()
      validateImage(bytes)
      return bytes
    }catch{throw unavailable()}
  }
}
