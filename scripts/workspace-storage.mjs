import { AwsClient } from 'aws4fetch'
import { createClient } from '@supabase/supabase-js'

const bucket='taskflow-workspace-logos'
const url=process.env.SUPABASE_URL?.replace(/\/$/,'')
const key=process.env.SUPABASE_STORAGE_SECRET_KEY
const settings={public:false,fileSizeLimit:307200,allowedMimeTypes:['image/png']}

async function checkBucket() {
  const {SUPABASE_BUCKET_REGION:region,SUPABASE_STORAGE_ACCESS_KEY_ID:accessKeyId}=process.env
  if(url && /^https:\/\/[a-z0-9]+\.storage\.supabase\.co\/storage\/v1\/s3$/.test(url) && region && accessKeyId && key && !key.startsWith('sb_secret_')){
    const client=new AwsClient({service:'s3',region,accessKeyId,secretAccessKey:key,retries:0})
    const response=await client.fetch(url+'/'+bucket,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!response.ok) throw new Error()
    console.log('S3 bucket accessible. Verify privacy and upload limits separately in Supabase Storage.')
    return true
  }
  if(!url || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !key?.startsWith('sb_secret_')) {
    console.error('Set SUPABASE_URL and SUPABASE_STORAGE_SECRET_KEY in the Worker environment.')
    return false
  }
  const {storage}=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(input,init)=>fetch(input,{...init,redirect:'error',signal:AbortSignal.timeout(10000)})}})
  const result=await storage.listBuckets({search:bucket})
  if(result.error) throw new Error()
  if(!result.data.some(row=>row.id===bucket)) {
    if(process.argv[2]!=='--create') {
      console.error('Private logo bucket missing. No changes made.')
      return false
    }
    if((await storage.createBucket(bucket,settings)).error) throw new Error()
  }
  const {data,error}=await storage.getBucket(bucket)
  if(error || data.public!==false || Number(data.file_size_limit)!==settings.fileSizeLimit ||
      data.allowed_mime_types?.length!==1 || data.allowed_mime_types[0]!=='image/png') {
    console.error('Check bucket privacy, 300 KiB limit and PNG-only policy. Existing settings were left unchanged.')
    return false
  }
  console.log('Private workspace logo bucket verified.')
  return true
}
try { if(!await checkBucket()) process.exitCode=1 }
catch { console.error('Unable to verify Supabase Storage. Check project access and connectivity.');process.exitCode=1 }
