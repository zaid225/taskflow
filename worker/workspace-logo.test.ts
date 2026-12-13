import { expect,it,vi } from 'vitest'
import { workspaceLogo } from './services/workspace-logo'

const settings={
  SUPABASE_URL:'https://fixture.storage.supabase.co/storage/v1/s3',
  SUPABASE_STORAGE_ACCESS_KEY_ID:'fixture',
  SUPABASE_STORAGE_SECRET_KEY:'test-only',
  SUPABASE_BUCKET_REGION:'test-region',
}

it('signs S3 logo operations for the selected scope and sanitizes provider failures',async({onTestFinished})=>{
  const calls:Request[]=[]
  const mock=vi.spyOn(globalThis,'fetch').mockImplementation(async request=>{
    if(!(request instanceof Request)) throw new Error()
    calls.push(request)
    return request.method==='GET'?new Response('<Error><Code>NoSuchKey</Code></Error>',{status:404}):new Response(null,{status:200})
  })
  onTestFinished(()=>{mock.mockRestore()})
  const logo=workspaceLogo(settings,'org','project')
  await logo.save(new ArrayBuffer(32))
  expect(await logo.read()).toBeNull()
  await logo.remove()
  expect(calls.map(call=>call.method)).toEqual(['PUT','GET','DELETE'])
  for(const request of calls){
    expect(request.url).toBe(settings.SUPABASE_URL+'/taskflow-workspace-logos/organizations/org/projects/project/logo.png')
    expect(request.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 /)
    expect(request.redirect).toBe('error')
  }
  mock.mockResolvedValueOnce(new Response('sensitive details',{status:403}))
  await expect(logo.read()).rejects.toThrow('Logo storage is unavailable.')
})

it('rejects unrelated storage hosts before signing',()=>{
  expect(()=>workspaceLogo({...settings,SUPABASE_URL:settings.SUPABASE_URL+'.example.org'},'org')).toThrow('not configured')
})
