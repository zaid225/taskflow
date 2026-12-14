import { AwsClient } from 'aws4fetch'
import type { WorkerBindings } from '../db/client'
import { logoBytes } from '../../shared/schemas/organizations'
import { RequestError } from '../lib/api-error'

// Only accept the fixed-size raster format emitted by the browser canvas.
export function validateLogo(bytes: ArrayBuffer, mime: string | undefined) {
  const data = new Uint8Array(bytes)
  const header = [137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]
  const view = new DataView(bytes)
  if (mime !== 'image/png' || data.length > logoBytes || data.length < 57 ||
      !header.every((v,i) => data[i] === v) || view.getUint32(16) !== 256 || view.getUint32(20) !== 256 ||
      view.getUint32(data.length - 8) !== 0x49454e44) {
    throw new RequestError(415, 'INVALID_LOGO', 'Select a valid image and try again.')
  }
}

const bucket = 'taskflow-workspace-logos'
const unavailable = () => new RequestError(503,'STORAGE_UNAVAILABLE','Logo storage is unavailable.')

export function workspaceLogo(env:WorkerBindings, org:string, project?:string) {
  const url = env.SUPABASE_URL?.replace(/\/$/,'')
  const secret = env.SUPABASE_STORAGE_SECRET_KEY ?? ''
  const key = 'organizations/' + org + (project ? '/projects/' + project : '') + '/logo.png'
  if(url && /^https:\/\/[a-z0-9]+\.storage\.supabase\.co\/storage\/v1\/s3$/.test(url) &&
    env.SUPABASE_STORAGE_ACCESS_KEY_ID && env.SUPABASE_BUCKET_REGION && secret && !secret.startsWith('sb_secret_')) {
    const client=new AwsClient({
      service:'s3',region:env.SUPABASE_BUCKET_REGION,retries:0,
      accessKeyId:env.SUPABASE_STORAGE_ACCESS_KEY_ID,secretAccessKey:secret,
    })
    return s3Logo(client,url+'/'+bucket+'/'+key)
  }
  if (!url || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !secret?.startsWith('sb_secret_')) {
    throw new RequestError(503,'STORAGE_DISABLED','Logo storage is not configured.')
  }
  const endpoint = url+'/storage/v1/object/'+bucket

  async function send(method:'GET'|'POST'|'DELETE',bytes?:ArrayBuffer) {
    try {
      if(method==='POST') {
        const config=await fetch(url+'/storage/v1/bucket/'+bucket,{
          headers:{apikey:secret},redirect:'error',signal:AbortSignal.timeout(5000),
        })
        if(!config.ok || (await config.json<{public:boolean}>()).public!==false) throw unavailable()
      }
      const response=await fetch(method==='DELETE'?endpoint:endpoint+'/'+key,{
        method,redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{apikey:secret,...(method==='POST'
          ? {'Content-Type':'image/png','x-upsert':'true','Cache-Control':'max-age=0'}
          : method==='DELETE'?{'Content-Type':'application/json'}:{})},
        body:method==='DELETE'?JSON.stringify({prefixes:[key]}):bytes,
      })
      if(!response.ok) {
        if(method==='GET' && [400,404].includes(response.status)) {
          const error=await response.json<{code?:string;message?:string}>()
          if(error.code==='NoSuchKey' || error.message==='Object not found') return null
        }
        throw unavailable()
      }
      if(method!=='GET') return null
      return await readImage(response)
    } catch { throw unavailable() }
  }
  return {
    read:()=>send('GET'),
    save:(bytes:ArrayBuffer)=>send('POST',bytes),
    remove:()=>send('DELETE'),
  }
}

async function readImage(response:Response) {
  if(Number(response.headers.get('Content-Length'))>logoBytes) throw unavailable()
  const image=await response.arrayBuffer()
  validateLogo(image,response.headers.get('Content-Type')??undefined)
  return image
}

function s3Logo(client:AwsClient, endpoint:string) {
  async function send(method:'GET'|'PUT'|'DELETE',body?:ArrayBuffer) {
    try {
      const result=await client.fetch(endpoint,{
        method,body,redirect:'error',signal:AbortSignal.timeout(8000),
        headers:body?{'Content-Type':'image/png','Cache-Control':'private, no-store'}:undefined,
      })
      if(method==='GET' && result.status===404 && (await result.text()).includes('<Code>NoSuchKey</Code>')) return null
      if(!result.ok) throw unavailable()
      return method==='GET'?await readImage(result):null
    } catch { throw unavailable() }
  }
  return {
    read:()=>send('GET'),
    save:(bytes:ArrayBuffer)=>send('PUT',bytes),
    remove:()=>send('DELETE'),
  }
}
