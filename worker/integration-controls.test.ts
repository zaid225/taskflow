import {createHmac,randomUUID} from 'node:crypto'
import {afterEach,expect,it,vi} from 'vitest'
import {issueGrant,verifyGrant} from './services/mcp-access'
import {syncIssue} from './services/github-app'
import {reconcile} from './services/billing-events'
import {createApp} from './app'

afterEach(()=>vi.unstubAllGlobals())

it('binds grants to one MCP resource, active Clerk session and short lifetime',async()=>{
  const env={MCP_GRANT_SECRET:'a'.repeat(64),CLERK_SECRET_KEY:'fixture'}
  const url='https://example.org/api/v1/organizations/'+randomUUID()+'/projects/'+randomUUID()+'/mcp'
  const token=issueGrant(env,url,'member','sess_test')
  const transport=vi.fn(async()=>Response.json({id:'sess_test',user_id:'member',status:'active'}))
  vi.stubGlobal('fetch',transport)
  expect(await verifyGrant(env,url,token)).toBe('member')
  await expect(verifyGrant(env,url+'2',token)).rejects.toThrow()
  const result=await createApp().request(url+'/grant',{method:'POST',headers:{Authorization:'Bearer '+token}},env)
  expect(result.status).toBe(401)
  transport.mockImplementation(async()=>Response.json({id:'sess_test',user_id:'member',status:'revoked'}))
  await expect(verifyGrant(env,url,token)).rejects.toThrow()
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+901000)
  try{await expect(verifyGrant(env,url,token)).rejects.toThrow()}finally{clock.mockRestore()}
  expect(transport).toHaveBeenCalledTimes(2)
})

it('requires a signed webhook and uses provider state instead of the event state',async()=>{
  const env={WORKSPACE_EVENTS_ENABLED:'true',RAZORPAY_WEBHOOK_SECRET:'fixture',RAZORPAY_MODE:'test',
    RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'test',RAZORPAY_PLAN_ID:'plan_test'}
  const sub={id:'sub_test',plan_id:'plan_test',status:'active'}
  const body=new TextEncoder().encode(JSON.stringify({event:'subscription.activated',payload:{subscription:{entity:sub}}}))
  const signature=createHmac('sha256','fixture').update(body).digest('hex')
  const record=vi.fn()
  const transport=vi.fn(async()=>Response.json({...sub,status:'cancelled',quantity:1,paid_count:0,current_end:null,total_count:5}))
  vi.stubGlobal('fetch',transport)
  await expect(reconcile(env,body,'0'.repeat(64),record)).rejects.toThrow()
  expect(transport).not.toHaveBeenCalled()
  await reconcile(env,body,signature,record)
  expect(record).toHaveBeenCalledWith('test',expect.any(String),expect.objectContaining({status:'cancelled'}))
})

it('handles Razorpay deliveries at the public webhook route before opening a database connection',async()=>{
  const env={WORKSPACE_EVENTS_ENABLED:'true',RAZORPAY_WEBHOOK_SECRET:'fixture',RAZORPAY_MODE:'test',
    RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'test',RAZORPAY_PLAN_ID:'plan_test'}
  const body=JSON.stringify({event:'subscription.charged',payload:{subscription:{entity:{
    id:'sub_test',plan_id:'plan_unrelated',
  }}}})
  const connect=vi.fn(()=>{throw new Error('Unexpected database access')})
  const transport=vi.fn()
  vi.stubGlobal('fetch',transport)
  const app=createApp({connect})
  const path='/api/v1/webhooks/razorpay'
  const post=(signature?:string)=>app.request(path,{
    method:'POST',body,headers:{'Content-Type':'application/json',...(signature?{'X-Razorpay-Signature':signature}:{})},
  },env)
  expect((await post()).status).toBe(401)
  expect((await post(createHmac('sha256','fixture').update(body).digest('hex'))).status).toBe(204)
  expect(connect).not.toHaveBeenCalled()
  expect(transport).not.toHaveBeenCalled()
})

it('compares linked issues, rejects changed revisions and only writes in the confirmed direction',async()=>{
  const repository='demo/example'
  const link={ticket:randomUUID(),revision:3,status:'done'}
  const local=async()=>link
  const pull=vi.fn()
  const transport=vi.fn(async(url:string,init:RequestInit)=>Response.json(url.endsWith(repository)?
    {full_name:repository,permissions:{admin:true}}:{number:1,state:init.method==='PATCH'?'closed':'open'}))
  vi.stubGlobal('fetch',transport)
  const input={repository,number:1,expected:{ticket:link.ticket,revision:3,state:'open' as const}}
  const run=(action:'push'|'pull'|'preview')=>syncIssue('test',repository,{...input,action},local,pull)
  expect(await run('preview')).toMatchObject({target:'closed'})
  expect(pull).not.toHaveBeenCalled()
  await run('pull')
  expect(pull).toHaveBeenCalledWith(link,'todo')
  await run('push')
  link.revision++
  await expect(run('push')).rejects.toThrow()
  transport.mockImplementation(async url=>Response.json(url.endsWith(repository)?
    {full_name:repository,permissions:{admin:true}}:{number:1,state:'open',pull_request:{}}))
  await expect(run('preview')).rejects.toThrow()
  expect(transport.mock.calls.filter(([,init])=>init.method==='PATCH')).toHaveLength(1)
})
