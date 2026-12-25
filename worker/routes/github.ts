import {authorizeRepository,syncIssue,syncInput,type GithubRepository,type LinkState} from '../services/github-app'
import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { z } from 'zod'
import { listIssues, verifyImport, confirmIssue, githubConfig, start, finish, open, seal, session, choices } from '../services/github-app'
import { readReviews } from '../services/github-reviews'
import type { ApiEnv } from '../middleware/clerk-session'
import { RequestError } from '../lib/api-error'
import { parse, readJson } from '../lib/request'
import { orgIdSchema } from '../../shared/schemas/organizations'
import type { GithubSyncActivity } from '../../shared/schemas/github-sync'
import { githubSyncEnabled } from '../services/github-sync'

type Ctx=Context<ApiEnv>
const flow='tf_github_flow'
const account='tf_github_account'
const callback='/api/v1/integrations/github/callback'
const projects='/api/v1/organizations'
function options(c:Ctx,path:string,maxAge:number) {
  const url=new URL(c.req.url)
  if(!c.env.CLERK_AUTHORIZED_PARTIES?.split(',').some(value=>value.trim()===url.origin)||
    (url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname)))
    throw new RequestError(403,'GITHUB_ORIGIN','Check the TaskFlow origin.')
  return {httpOnly:true,secure:url.protocol==='https:',sameSite:'Lax' as const,path,maxAge}
}
export const githubRoutes=new Hono<ApiEnv>()
githubRoutes.get('/integrations/github/setup',c=>c.redirect('/organizations'))
githubRoutes.get('/integrations/github/callback',async c=>{
  c.header('Referrer-Policy','no-referrer')
  const settings=options(c,callback,0)
  const cookie=getCookie(c,flow)
  deleteCookie(c,flow,settings)
  const result=await finish(githubConfig(c.env),cookie,new URL(c.req.url).origin,c.req.query('state'),c.req.query('code'))
  if(result.cookie)setCookie(c,account,result.cookie,options(c,projects,3600))
  return c.redirect(result.path)
})

const page=z.coerce.number().int().min(1).max(10000).default(1)
const positive=z.coerce.number().int().positive()
export function projectGithub(authorize:(c:Ctx,owner?:boolean)=>Promise<unknown>,
  saveIssue:(c:Ctx,issue:Awaited<ReturnType<typeof verifyImport>>)=>Promise<string>,
  sync?:{
    lookup:(c:Ctx,source:string)=>Promise<LinkState>
    pull:(c:Ctx,link:LinkState,status:'todo'|'done')=>Promise<void>
    binding?:(c:Ctx)=>Promise<{id:string;repository:string}|null>
    activity?:(c:Ctx)=>Promise<GithubSyncActivity[]>
    bind?:(c:Ctx,repository:GithubRepository)=>Promise<void>
    unbind?:(c:Ctx)=>Promise<unknown>
  }) {
  const app=new Hono<ApiEnv>()
  app.use('*',async(c,next)=>{await authorize(c);await next()})
  function current(c:Ctx) {
    const config=githubConfig(c.env)
    const value=open(config,getCookie(c,account),session)
    if(value?.user===c.get('userId')&&value.org===c.req.param('org')&&value.project===c.req.param('project'))return value
  }
  function required(c:Ctx) {
    const value=current(c)
    if(!value)throw new RequestError(403,'GITHUB_SESSION','Connect GitHub again for this project.')
    return value
  }
  app.post('/start',async c=>{
    const settings=options(c,callback,600)
    const result=await start(githubConfig(c.env),c.get('userId'),parse(orgIdSchema,c.req.param('org')),
      parse(orgIdSchema,c.req.param('project')),new URL(c.req.url).origin)
    setCookie(c,flow,result.cookie,settings)
    return c.json({data:{url:result.url}})
  })
  app.get('/account',c=>{
    const {login,repo}=current(c)??{}
    return c.json({data:{login,repo}})
  })
  app.get('/automatic',async c=>{
    if(!githubSyncEnabled(c.env)||!sync?.binding)return c.json({data:{available:false}})
    await authorize(c,true)
    return c.json({data:{available:true,binding:await sync.binding(c)}})
  })
  app.get('/automatic/activity',async c=>{
    if(!githubSyncEnabled(c.env)||!sync?.activity)throw new RequestError(404,'NOT_FOUND','Automatic sync is unavailable.')
    await authorize(c,true)
    return c.json({data:await sync.activity(c)})
  })
  app.put('/automatic',async c=>{
    if(!githubSyncEnabled(c.env)||!sync?.bind)throw new RequestError(404,'NOT_FOUND','Automatic sync is unavailable.')
    await authorize(c,true)
    parse(z.strictObject({confirm:z.literal(true)}),await readJson(c))
    const value=required(c)
    if(!value.repo||!value.installationId||!value.repositoryId)
      throw new RequestError(409,'REPO_REQUIRED','Select your repository again to enable automatic sync.')
    const binding={repository:value.repo,installationId:value.installationId,repositoryId:value.repositoryId}
    await authorizeRepository(githubConfig(c.env),value.token,binding)
    await sync.bind(c,binding)
    return c.body(null,204)
  })
  app.delete('/automatic',async c=>{
    if(!githubSyncEnabled(c.env)||!sync?.unbind)throw new RequestError(404,'NOT_FOUND','Automatic sync is unavailable.')
    await authorize(c,true)
    await sync.unbind(c)
    return c.body(null,204)
  })
  app.delete('/account',c=>{
    required(c)
    deleteCookie(c,account,options(c,projects,0))
    return c.body(null,204)
  })
  app.get('/choices',async c=>{
    const data=await choices(required(c).token,parse(positive.optional(),c.req.query('installation')),parse(page,c.req.query('page')??'1'))
    await authorize(c)
    return c.json({data})
  })
  app.post('/select',async c=>{
    const value=required(c)
    const input=parse(z.strictObject({installation:z.int().positive(),id:z.int().positive(),page:z.int().positive().max(10000)}),await readJson(c))
    const list=await choices(value.token,input.installation,input.page)
    const repo=list.options.find(r=>r.id===input.id)?.name
    if(!repo)throw new RequestError(404,'GITHUB_REPO','Repository unavailable.')
    await authorize(c)
    setCookie(c,account,seal(githubConfig(c.env),{...value,repo,installationId:input.installation,repositoryId:input.id}),options(c,projects,3600))
    return c.body(null,204)
  })
  app.get('/issues',async c=>{
    const value=required(c)
    if(!value.repo)throw new RequestError(409,'REPO_REQUIRED','Choose a repository first.')
    const data=await listIssues(value.token,value.repo,parse(page,c.req.query('page')))
    await authorize(c)
    return c.json({data})
  })
  app.post('/issues/sync',async c=>{
    const value=required(c)
    await authorize(c,true)
    if(!sync)throw new RequestError(404,'NOT_FOUND','Sync unavailable.')
    const input=parse(syncInput,await readJson(c))
    const data=await syncIssue(value.token,value.repo,input,
      ()=>sync.lookup(c,input.repository+'/issues/'+input.number),
      (link,status)=>sync.pull(c,link,status))
    return c.json({data:data??null})
  })
  app.post('/issues/import',async c=>{
    const value=required(c)
    await authorize(c,true)
    const issue=await verifyImport(value.token,value.repo,parse(confirmIssue,await readJson(c)))
    return c.json({data:await saveIssue(c,issue)})
  })
  app.get('/reviews',async c=>{
    const value=required(c)
    const project=value.project
    const data=await readReviews({GITHUB_REVIEW_PROJECT:project,GITHUB_REVIEW_TOKEN:value.token,
      GITHUB_REVIEW_REPOSITORY:value.repo},project,parse(positive.optional(),c.req.query('pull')),parse(page,c.req.query('page')??'1'))
    await authorize(c)
    return c.json({data})
  })
  return app
}
