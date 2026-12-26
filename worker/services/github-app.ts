import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, randomBytes, sign, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { z } from 'zod'
import { repositoryName } from '../../shared/schemas/project-work'
import type { WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'

const configuration = z.object({
  GITHUB_APP_ID: z.string().regex(/^\d+$/),
  GITHUB_APP_SLUG: z.string().regex(/^[a-z0-9-]+$/),
  GITHUB_CLIENT_ID: z.string().min(1),
  GITHUB_CLIENT_SECRET: z.string().min(1),
  GITHUB_PRIVATE_KEY: z.string().min(1),
  GITHUB_TOKEN_ENCRYPTION_KEY: z.string().regex(/^[a-f\d]{64}$/i),
})
export function githubConfig(env: WorkerBindings) {
  const result = configuration.safeParse(env)
  if (!result.success || result.data.GITHUB_TOKEN_ENCRYPTION_KEY === env.GITHUB_WEBHOOK_SECRET)
    throw new RequestError(503,'GITHUB_CONFIG','GitHub App is not configured.')
  return result.data
}
type Config = ReturnType<typeof githubConfig>
const scope = z.object({user:z.string(),org:z.uuid(),project:z.uuid(),expires:z.number().gt(0)})
const flow = scope.extend({state:z.string(),verifier:z.string(),origin:z.url()})
export const session = scope.extend({
  token:z.string().min(1),login:z.string(),repo:repositoryName.optional(),
  installationId:z.int().positive().optional(),repositoryId:z.int().positive().optional(),
})
const encode = (value:unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function seal(config:Config,value:unknown) {
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',Buffer.from(config.GITHUB_TOKEN_ENCRYPTION_KEY,'hex'),iv)
  cipher.setAAD(Buffer.from(config.GITHUB_CLIENT_ID))
  const plaintext=Buffer.from(JSON.stringify(value),'utf8')
  return Buffer.concat([iv,cipher.update(plaintext),cipher.final(),cipher.getAuthTag()]).toString('base64url')
}
export function open<T extends z.infer<typeof scope>>(config:Config,cookie:string|undefined,schema:z.ZodType<T>) {
  if(!cookie)return
  try {
    const bytes=Buffer.from(cookie,'base64url')
    const decipher=createDecipheriv('aes-256-gcm',Buffer.from(config.GITHUB_TOKEN_ENCRYPTION_KEY,'hex'),bytes.subarray(0,12))
    decipher.setAAD(Buffer.from(config.GITHUB_CLIENT_ID))
    decipher.setAuthTag(bytes.subarray(-16))
    const value=schema.parse(JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString()))
    if(value.expires>Date.now())return value
  } catch { return }
}

type GithubOperation = 'user' | 'app' | 'installation' | 'write'

function githubRequestError(response:Response,operation:GithubOperation) {
  const {status,headers}=response
  if(status>=300&&status<400)
    return operation==='app'
      ? new RequestError(502,'GITHUB_REDIRECT','GitHub redirected the App check. Try connecting again.')
      : new RequestError(409,'GITHUB_REDIRECT','GitHub redirected this request. If the repository moved, select it again.')
  if(status===429||(status===403&&(headers.get('x-ratelimit-remaining')==='0'||headers.has('retry-after'))))
    return new RequestError(429,'GITHUB_RATE_LIMIT','GitHub is limiting requests. Wait a moment and try again.')
  if(operation==='app'&&(status===401||status===403||status===404))
    return new RequestError(503,'GITHUB_APP_AUTH','GitHub rejected the App credentials. Ask your administrator to check the Worker’s GitHub App configuration.')
  if(status===401){
    if(operation==='installation')return new RequestError(503,'GITHUB_INSTALLATION','GitHub rejected the installation credentials. Check that the App still has access to the selected repository.')
    return new RequestError(403,'GITHUB_SESSION','Your GitHub authorization expired or was revoked. Connect GitHub again.')
  }
  if(operation==='write'&&(status===403||status===404))
    return new RequestError(403,'GITHUB_WRITE_ACCESS','GitHub blocked this status change. Check repository access and approve Issues: Read and write for the GitHub App. You can still pull changes from GitHub.')
  if(status===403||status===404)
    return new RequestError(403,'GITHUB_REPOSITORY_ACCESS','GitHub did not grant access. Confirm the App installation includes this repository and that your GitHub account can access it.')
  if(operation==='installation'&&status===422)
    return new RequestError(403,'GITHUB_INSTALLATION','The installation could not grant the requested repository access. Check the selected repository and approve the App’s Issues permission.')
  if(status===410)
    return new RequestError(409,'GITHUB_ISSUES_UNAVAILABLE','GitHub Issues are unavailable for this repository. Check whether Issues are enabled in the repository settings.')
  return new RequestError(502,'GITHUB_UNAVAILABLE','GitHub could not complete the request. Try again.')
}

async function request(url:string,options:RequestInit,timeoutMs=8000,operation:GithubOperation='user') {
  try {
    // Workers supports manual redirects. Keep authenticated requests on the original endpoint.
    const result=await fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(timeoutMs)})
    if(!result.ok){
      await result.body?.cancel()
      throw githubRequestError(result,operation)
    }
    return {data:await result.json(),more:!!result.headers.get('link')?.includes('rel="next"')}
  } catch (error) {
    if(error instanceof RequestError)throw error
    throw new RequestError(502,'GITHUB_UNAVAILABLE','Could not get a response from GitHub. Try again.')
  }
}
const get=(token:string,path:string,timeoutMs?:number,operation?:GithubOperation)=>request('https://api.github.com'+path,{headers:{
  Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'TaskFlow',
}},timeoutMs,operation)
const callback='/api/v1/integrations/github/callback'
function appToken(config:Config) {
  const now=Math.floor(Date.now()/1000)
  const input=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:config.GITHUB_CLIENT_ID,iat:now-60,exp:now+300})
  let jwt:string
  try {
    const pem=config.GITHUB_PRIVATE_KEY
    const key=createPrivateKey(pem.includes('BEGIN')?pem.replace(/\\n/g,'\n'):Buffer.from(pem,'base64'))
    if(key.asymmetricKeyType!=='rsa')throw new Error()
    jwt=input+'.'+sign('RSA-SHA256',Buffer.from(input),key).toString('base64url')
  } catch {throw new RequestError(503,'GITHUB_KEY','Check the GitHub App RSA private key.')}
  return jwt
}

export async function installationIsInactive(config:Config,installationId:number) {
  const retry=()=>new RequestError(503,'HOOK_RETRY','Could not verify the GitHub installation.')
  const token=appToken(config)
  try {
    const response=await fetch('https://api.github.com/app/installations/'+installationId,{
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'TaskFlow'},
      redirect:'manual',signal:AbortSignal.timeout(3500),
    })
    if(response.status===404){
      const app=z.object({id:z.int().positive(),slug:z.string()}).parse((await get(token,'/app',3500)).data)
      if(String(app.id)!==config.GITHUB_APP_ID||app.slug!==config.GITHUB_APP_SLUG)throw retry()
      return true
    }
    if(!response.ok)throw retry()
    const installation=z.object({
      id:z.literal(installationId),app_id:z.int().positive(),suspended_at:z.iso.datetime().nullable(),
    }).parse(await response.json())
    if(String(installation.app_id)!==config.GITHUB_APP_ID)throw retry()
    return installation.suspended_at!==null
  } catch {
    throw retry()
  }
}

export async function removedRepositoryBindings(config:Config,installationId:number,
  bindings:{id:string;repository:string}[]) {
  const token=appToken(config)
  try {
    const app=z.object({id:z.int().positive(),slug:z.string()}).parse((await get(token,'/app',3000)).data)
    if(String(app.id)!==config.GITHUB_APP_ID||app.slug!==config.GITHUB_APP_SLUG)throw new Error()
    const removed=await Promise.all(bindings.map(async({id,repository})=>{
      const response=await fetch('https://api.github.com/repos/'+repository+'/installation',{
        headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'TaskFlow'},
        redirect:'manual',signal:AbortSignal.timeout(3000),
      })
      if(response.status===404)return id
      if(!response.ok)throw new Error()
      const installation=z.object({id:z.int().positive(),app_id:z.literal(app.id)}).parse(await response.json())
      return installation.id===installationId?null:id
    }))
    return removed.filter(id=>id!==null)
  } catch {
    throw new RequestError(503,'HOOK_RETRY','Could not verify the removed GitHub repositories.')
  }
}

export async function start(config:Config,user:string,org:string,project:string,origin:string) {
  const app=z.object({id:z.number(),slug:z.string()}).parse((await get(appToken(config),'/app',undefined,'app')).data)
  if(String(app.id)!==config.GITHUB_APP_ID||app.slug!==config.GITHUB_APP_SLUG)
    throw new RequestError(503,'GITHUB_APP','Check the GitHub App ID and slug.')
  const state=randomBytes(32).toString('base64url')
  const verifier=randomBytes(32).toString('base64url')
  const params=new URLSearchParams({client_id:config.GITHUB_CLIENT_ID,redirect_uri:origin+callback,state,
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'})
  return {cookie:seal(config,{user,org,project,origin,state,verifier,expires:Date.now()+600000}),
    url:'https://github.com/login/oauth/authorize?'+params}
}

export async function finish(config:Config,cookie:string|undefined,origin:string,state?:string,code?:string) {
  const saved=open(config,cookie,flow)
  if(!saved||saved.origin!==origin||saved.state!==state)
    throw new RequestError(400,'GITHUB_STATE','Authorization expired. Restart from your TaskFlow project.')
  const {user,org,project}=saved
  const path='/organizations/'+org+'?project='+project+'&github='
  if(!code||code.length>512)return {path:path+'cancelled'}
  try {
    const result=await request('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json'},
      body:new URLSearchParams({client_id:config.GITHUB_CLIENT_ID,client_secret:config.GITHUB_CLIENT_SECRET,
        code,code_verifier:saved.verifier,redirect_uri:origin+callback})})
    const {access_token:token,expires_in}=z.object({access_token:z.string().min(1).max(2048),expires_in:z.number().positive().optional()}).parse(result.data)
    const {login}=z.object({login:z.string()}).parse((await get(token,'/user')).data)
    const expires=Date.now()+Math.min(3600,expires_in??3600)*1000
    return {path:path+'connected',cookie:seal(config,{user,org,project,login,token,expires})}
  } catch {return {path:path+'failed'}}
}

export async function choices(token:string,installation:number|undefined,page:number) {
  const path=installation?'/user/installations/'+installation+'/repositories':'/user/installations'
  const {data,more}=await get(token,path+'?per_page=50&page='+page)
  const id=z.int().positive()
  const options=installation
    ?z.object({repositories:z.array(z.object({id,full_name:repositoryName}))}).parse(data).repositories.map(r=>({id:r.id,name:r.full_name}))
    :z.object({installations:z.array(z.object({id,account:z.object({login:z.string()})}))}).parse(data).installations.map(i=>({id:i.id,name:i.account.login}))
  return {options,more}
}

export function verifyDelivery(secret:string|undefined,signature:string|undefined,body:Uint8Array) {
  if(!secret||secret.length<32||!signature||!/^sha256=[a-f0-9]{64}$/.test(signature))return false
  return timingSafeEqual(createHmac('sha256',secret).update(body).digest(),Buffer.from(signature.slice(7),'hex'))
}

const githubIssue=z.object({
  number:z.int().positive(),title:z.string().trim().min(1).max(512),
  pull_request:z.unknown().optional(),state:z.string(),
})

export type GithubRepository = { installationId:number; repositoryId:number; repository:string }

async function repositoryAccess(config:Config,binding:GithubRepository) {
  const plan=await request('https://api.github.com/app/installations/'+binding.installationId+'/access_tokens',{
    method:'POST',
    headers:{Authorization:'Bearer '+appToken(config),Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'TaskFlow'},
    body:JSON.stringify({repository_ids:[binding.repositoryId],permissions:{issues:'read'}}),
  },undefined,'installation')
  const {token}=z.object({token:z.string().min(1)}).parse(plan.data)
  const path='/repos/'+binding.repository
  const repository=z.object({id:z.literal(binding.repositoryId),full_name:repositoryName})
  const current=repository.safeParse((await get(token,path,undefined,'installation')).data)
  if(!current.success||current.data.full_name.toLowerCase()!==binding.repository.toLowerCase())
    throw new RequestError(409,'REPO_CHANGED','Reconnect the selected repository.')
  return {token,path}
}

export async function authorizeRepository(config:Config,userToken:string,binding:GithubRepository) {
  const admin=z.object({id:z.literal(binding.repositoryId),permissions:z.object({admin:z.literal(true)})})
  if(!admin.safeParse((await get(userToken,'/repos/'+binding.repository)).data).success)
    throw new RequestError(403,'REPO_ADMIN','Repository administrator permission is required.')
  await repositoryAccess(config,binding)
}

export async function fetchBoundIssue(config:Config,binding:GithubRepository,number:number){
  const {token,path}=await repositoryAccess(config,binding)
  const issue=z.object({number:z.literal(number),state:z.enum(['open','closed']),pull_request:z.never().optional()})
  return issue.parse((await get(token,path+'/issues/'+number,undefined,'installation')).data).state
}
export async function listIssues(token:string,repository:string,page:number) {
  const {data,more}=await get(token,'/repos/'+repository+'/issues?state=open&per_page=50&page='+page)
  const rows=z.array(githubIssue).max(50).safeParse(data)
  if(!rows.success)throw new RequestError(502,'ISSUE_FORMAT','GitHub returned an unexpected issue list.')
  const issues=rows.data.filter(row=>!row.pull_request&&row.state==='open').map(({number,title})=>({number,title}))
  return {repository,issues,more}
}

export const confirmIssue=z.strictObject({
  repository:repositoryName,number:z.int().positive(),title:githubIssue.shape.title,shareWithProject:z.literal(true),
})
export async function verifyImport(token:string,selected:string|undefined,input:z.infer<typeof confirmIssue>) {
  if(!selected||selected!==input.repository)throw new RequestError(409,'REPO_CHANGED','Reconnect the selected repository.')
  const path='/repos/'+selected
  const repo=z.object({full_name:repositoryName,permissions:z.object({admin:z.literal(true)})}).safeParse((await get(token,path)).data)
  if(!repo.success||repo.data.full_name!==selected)
    throw new RequestError(403,'REPO_ADMIN','Only a repository administrator can share issues with this project.')
  const issue=githubIssue.safeParse((await get(token,path+'/issues/'+input.number)).data)
  if(!issue.success||issue.data.pull_request||issue.data.state!=='open'||issue.data.number!==input.number||issue.data.title!==input.title)
    throw new RequestError(409,'ISSUE_CHANGED','Issue changed or closed. Refresh GitHub issues before importing.')
  return {repository:selected,number:issue.data.number,title:issue.data.title}
}

export const syncInput=z.strictObject({
  repository:repositoryName,number:z.int().positive(),
  action:z.enum(['preview','pull','push']),
  expected:z.strictObject({ticket:z.uuid(),revision:z.int(),state:z.enum(['open','closed'])}).optional(),
})
export type LinkState={ticket:string;revision:number;status:string}

export async function syncIssue(token:string,selected:string|undefined,input:z.infer<typeof syncInput>,
  local:()=>Promise<LinkState>,pull:(link:LinkState,status:'todo'|'done')=>Promise<void>){
  if(!selected||selected!==input.repository)throw new RequestError(409,'REPO_CHANGED','Reconnect your repository.')
  const path='/repos/'+selected
  const repo=z.object({full_name:z.literal(selected),permissions:z.object({admin:z.literal(true)})})
  if(!repo.safeParse((await get(token,path)).data).success)
    throw new RequestError(403,'REPO_ADMIN','Repository administrator permission is required.')
  const url=path+'/issues/'+input.number
  const changed=()=>new RequestError(409,'ISSUE_CHANGED','Review the latest issue states before syncing.')
  function state(raw:unknown){
    const issue=z.object({number:z.literal(input.number),pull_request:z.never().optional(),state:z.enum(['open','closed'])}).safeParse(raw)
    if(!issue.success)throw changed()
    return issue.data.state
  }
  const remote=state((await get(token,url)).data)
  const link=await local()
  const target=link.status==='done'||link.status==='cancelled'?'closed':'open'
  if(input.action==='preview')return {...link,state:remote,target}
  const before=input.expected
  if(!before||before.ticket!==link.ticket||before.revision!==link.revision||before.state!==remote)throw changed()
  if(remote===target)return
  if(input.action==='pull')await pull(link,remote==='closed'?'done':'todo')
  else {
    const result=await request('https://api.github.com'+url,{
      method:'PATCH',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'Content-Type':'application/json','User-Agent':'TaskFlow'},body:JSON.stringify({state:target}),
    },undefined,'write')
    if(state(result.data)!==target)throw changed()
  }
}
