import { createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { afterEach, expect, it, vi } from 'vitest'
import type { ApiEnv } from './middleware/clerk-session'
import { githubRoutes, projectGithub } from './routes/github'
import { RequestError } from './lib/api-error'
import { createApp } from './app'

const env={
  CLERK_AUTHORIZED_PARTIES:'http://localhost',
  GITHUB_APP_ID:'42',GITHUB_APP_SLUG:'example',GITHUB_CLIENT_ID:'example',
  GITHUB_CLIENT_SECRET:randomUUID(),GITHUB_WEBHOOK_SECRET:randomUUID(),
  GITHUB_TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('hex'),
  GITHUB_PRIVATE_KEY:Buffer.from(generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs1',format:'pem'})).toString('base64'),
}
const org=randomUUID(),project=randomUUID()
const path='/api/v1/organizations/'+org+'/projects/'+project+'/github'
const app=new Hono<ApiEnv>()
app.onError((err,c)=>c.text(err instanceof RequestError?err.code:'error',err instanceof RequestError?err.status:500))
app.route('/api/v1',githubRoutes)
app.use('/api/v1/organizations/*',async(c,next)=>{c.set('userId',c.req.header('user')??'a');await next()})
app.route('/api/v1/organizations/:org/projects/:project/github',projectGithub(async()=>{},async()=>randomUUID()))
afterEach(()=>{vi.unstubAllGlobals()})

it('requires Clerk before starting OAuth',async()=>{
  expect((await createApp().request(path+'/start',{method:'POST'},env)).status).toBe(401)
})
it('checks exact webhook bytes and rejects unsigned deliveries',async()=>{
  const send=(body:string,signature='')=>app.request('/api/v1/webhooks/github',{method:'POST',body,headers:{'X-Hub-Signature-256':signature}},env)
  const sig='sha256='+createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update('{}').digest('hex')
  expect((await send('{}')).status).toBe(403)
  expect((await send('{ }',sig)).status).toBe(403)
  expect((await send('{}',sig)).status).toBe(204)
})
it('rejects forged callbacks without contacting GitHub',async()=>{
  const fetch=vi.fn()
  vi.stubGlobal('fetch',fetch)
  expect((await app.request('/api/v1/integrations/github/callback?state=bad&code=bad',{},env)).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})
it('binds OAuth to the user and project and rechecks repository selection',async()=>{
  const token=randomUUID()
  const responses=[{id:42,slug:'example'},{access_token:token},{login:'octo'},
    {repositories:[]},{repositories:[{id:3,full_name:'octo/project'}]},[{number:7,title:'Test'}]]
  const fetch=vi.fn(async()=>Response.json(responses.shift()))
  vi.stubGlobal('fetch',fetch)
  const start=await app.request(path+'/start',{method:'POST'},env)
  const target=new URL((await start.json() as {data:{url:string}}).data.url)
  expect(target.searchParams.get('code_challenge_method')).toBe('S256')
  const callback=target.searchParams.get('redirect_uri')+'?code=example&state='+target.searchParams.get('state')
  const res=await app.request(callback,{headers:{cookie:start.headers.get('set-cookie')!.split(';')[0]}},env)
  expect(res.headers.get('location')).toContain('github=connected')
  const cookie=res.headers.getSetCookie().find(c=>c.startsWith('tf_github_account='))!.split(';')[0]
  expect(cookie).not.toContain(token)
  for(const [url,user] of [[path,'b'],[path.replace(project,randomUUID()),'a']]){
    expect((await app.request(url+'/choices',{headers:{user,cookie}},env)).status).toBe(403)
  }
  const select=()=>app.request(path+'/select',{method:'POST',headers:{cookie,'Content-Type':'application/json'},
    body:JSON.stringify({installation:2,id:3,page:1})},env)
  expect((await select()).status).toBe(404)
  const selected=await select()
  expect(fetch).toHaveBeenCalledTimes(5)
  expect(selected.status,await selected.text()).toBe(204)
  const reviews=await app.request(path+'/reviews',{headers:{cookie:selected.headers.get('set-cookie')!.split(';')[0]}},env)
  expect(await reviews.json()).toMatchObject({data:{pulls:[{number:7}]}})
})

it('lists issues without pull requests or private issue bodies',async()=>{
  const {listIssues}=await import('./services/github-app')
  const issue={number:7,title:'Fix layout',body:'private',state:'open'}
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json([issue,{...issue,number:8,pull_request:{}}])))
  expect(await listIssues('test','octo/project',1)).toEqual({repository:'octo/project',more:false,issues:[{number:7,title:'Fix layout'}]})
})

it('requires confirmation, a matching repository, admin rights and the reviewed title',async()=>{
  const {verifyImport,confirmIssue}=await import('./services/github-app')
  const input={repository:'octo/project',number:7,title:'Fix layout',shareWithProject:true as const}
  expect(confirmIssue.safeParse({...input,shareWithProject:false}).success).toBe(false)
  const admin={full_name:input.repository,permissions:{admin:true}}
  const issue={number:7,title:input.title,state:'open'}
  const responses=[{...admin,permissions:{admin:false}},admin,{...issue,title:'Changed'},admin,issue]
  const fetch=vi.fn(async()=>Response.json(responses.shift()))
  vi.stubGlobal('fetch',fetch)
  await expect(verifyImport('test','other/project',input)).rejects.toMatchObject({status:409})
  expect(fetch).not.toHaveBeenCalled()
  await expect(verifyImport('test',input.repository,input)).rejects.toMatchObject({status:403})
  await expect(verifyImport('test',input.repository,input)).rejects.toMatchObject({status:409})
  await expect(verifyImport('test',input.repository,input)).resolves.toEqual({repository:input.repository,number:7,title:input.title})
})
