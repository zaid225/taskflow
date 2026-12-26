import { createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { Hono } from 'hono'
import { afterEach, expect, it, vi } from 'vitest'
import type { ApiEnv } from './middleware/clerk-session'
import type { TaskDatabase } from './db/client'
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
  const webhook=createApp()
  const send=(body:string,signature='')=>webhook.request('/api/v1/webhooks/github',{method:'POST',body,headers:{'X-Hub-Signature-256':signature}},env)
  const sig='sha256='+createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update('{}').digest('hex')
  expect((await send('{}')).status).toBe(403)
  expect((await send('{ }',sig)).status).toBe(403)
  expect((await send('{}',sig)).status).toBe(204)
})
it('commits only one minimal receipt per signed GitHub issue delivery and protects the receipt table',async()=>{
  const pg=new PGlite()
  try {
    await pg.exec('create role taskflow_runtime; create role anon; create role authenticated; create role service_role;')
    await pg.exec(await readFile(new URL('../drizzle/0029_github_issue_deliveries.sql',import.meta.url),'utf8'))
    await pg.exec('set role taskflow_runtime')
    const connect=vi.fn(()=>({db:drizzle(pg) as unknown as TaskDatabase,close:async()=>{}}))
    const webhook=createApp({connect})
    const body=JSON.stringify({action:'closed',installation:{id:12},repository:{id:34,full_name:'hidden/private'},issue:{number:56,body:'Private text'}})
    const signature='sha256='+createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update(body).digest('hex')
    const delivery=randomUUID()
    function send(id:string,options:{enabled?:boolean;sign?:string;event?:string}={}){
      return webhook.request('/api/v1/webhooks/github',{method:'POST',body,headers:{
        'X-Hub-Signature-256':options.sign??signature,'X-GitHub-Delivery':id,'X-GitHub-Event':options.event??'issues',
      }},{...env,GITHUB_WEBHOOK_INTAKE_ENABLED:String(options.enabled??true)})
    }
    expect((await send(delivery,{sign:''})).status).toBe(403)
    expect((await send(delivery,{enabled:false})).status).toBe(204)
    expect((await send(delivery,{event:'ping'})).status).toBe(204)
    expect((await send('invalid')).status).toBe(400)
    expect(connect).not.toHaveBeenCalled()
    for(const id of [delivery,delivery,randomUUID()])expect((await send(id)).status).toBe(204)
    await expect(pg.query('select * from public.github_issue_deliveries')).rejects.toThrow(/permission denied/)
    await pg.exec('reset role; set role authenticated')
    await expect(pg.query("select public.enqueue_github_issue_delivery(gen_random_uuid(),'fake',1::bigint,2::bigint,3,'closed')")).rejects.toThrow(/permission denied/)
    await pg.exec('reset role')
    const {rows}=await pg.query('select delivery_id, installation_id::int, repository_id::int, issue_number, action from public.github_issue_deliveries')
    expect(rows).toEqual([{delivery_id:delivery,installation_id:12,repository_id:34,issue_number:56,action:'closed'}])
    await pg.exec('drop function public.enqueue_github_issue_delivery(uuid,text,bigint,bigint,integer,text); set role taskflow_runtime;')
    expect((await send(delivery)).status).toBe(503)
  } finally {
    await pg.close()
  }
},15000)
it('rejects forged callbacks without contacting GitHub',async()=>{
  const fetch=vi.fn()
  vi.stubGlobal('fetch',fetch)
  expect((await app.request('/api/v1/integrations/github/callback?state=bad&code=bad',{},env)).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})
it('starts authorization with a Workers-compatible fetch and rejects redirects before forwarding credentials',async()=>{
  const provider=vi.fn(async(_url:string,options:RequestInit)=>{
    if(options.redirect!=='manual')throw new TypeError('Unsupported redirect mode')
    return Response.json({id:42,slug:'example'})
  })
  vi.stubGlobal('fetch',provider)
  const start=await app.request(path+'/start',{method:'POST'},env)
  expect(start.status).toBe(200)
  expect(provider).toHaveBeenCalledOnce()
  expect(provider.mock.calls[0][0]).toBe('https://api.github.com/app')
  expect((await start.json() as {data:{url:string}}).data.url).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/)
  provider.mockResolvedValueOnce(new Response(null,{status:302,headers:{Location:'https://example.org'}}))
  const redirected=await app.request(path+'/start',{method:'POST'},env)
  expect(redirected.status).toBe(502)
  expect(await redirected.text()).toBe('GITHUB_REDIRECT')
  expect(provider).toHaveBeenCalledTimes(2)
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

it('distinguishes GitHub authorization, repository access and temporary errors',async()=>{
  const {listIssues}=await import('./services/github-app')
  const provider=vi.fn()
  vi.stubGlobal('fetch',provider)
  for(const [status,code,expected,headers] of [
    [401,'GITHUB_SESSION',403,{}],
    [404,'GITHUB_REPOSITORY_ACCESS',403,{}],
    [403,'GITHUB_RATE_LIMIT',429,{'retry-after':'30'}],
    [410,'GITHUB_ISSUES_UNAVAILABLE',409,{}],
    [503,'GITHUB_UNAVAILABLE',502,{}],
  ] as const){
    provider.mockResolvedValueOnce(new Response('private provider details',{status,headers}))
    await expect(listIssues('test','octo/project',1)).rejects.toMatchObject({status:expected,code})
  }
  provider.mockResolvedValueOnce(new Response(null,{status:401}))
  const response=await app.request(path+'/start',{method:'POST'},env)
  expect(response.status).toBe(503)
  expect(await response.text()).toBe('GITHUB_APP_AUTH')
})

it('explains missing write permission when GitHub blocks a manual status push',async()=>{
  const {syncIssue}=await import('./services/github-app')
  const repository='octo/project'
  const ticket=randomUUID()
  const provider=vi.fn()
    .mockResolvedValueOnce(Response.json({full_name:repository,permissions:{admin:true}}))
    .mockResolvedValueOnce(Response.json({number:7,state:'open'}))
    .mockResolvedValueOnce(new Response('private provider details',{status:403}))
  vi.stubGlobal('fetch',provider)
  await expect(syncIssue('test',repository,{
    repository,number:7,action:'push',expected:{ticket,revision:1,state:'open'},
  },async()=>({ticket,revision:1,status:'done'}),vi.fn())).rejects.toMatchObject({
    status:403,code:'GITHUB_WRITE_ACCESS',message:expect.stringContaining('Issues: Read and write'),
  })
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
