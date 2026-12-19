import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {spawn} from 'node:child_process'
import pg from 'pg'

async function ready(){
  const vars=parseEnv(readFileSync('.dev.vars','utf8'))
  if(vars.APP_ENV!=='development'||vars.ORGANIZATIONS_ENABLED==='false')return false
  const url=new URL(vars.DATABASE_URL)
  if(url.username!=='taskflow_runtime'||url.searchParams.get('sslmode')!=='verify-full')return false
  const client=new pg.Client({connectionString:url.href,connectionTimeoutMillis:6000})
  try{
    await client.connect()
    await client.query('BEGIN READ ONLY')
    const result=await client.query(`select current_user as actor,
      has_column_privilege('public.organization_work_items','lane_id','update') and
      has_column_privilege('public.organization_work_items','triage_accepted','update') as allowed`)
    await client.query(`select lane_id,duplicate_of,triage_accepted,snoozed_until
      from public.organization_work_items limit 0`)
    for(const table of ['workspace_teams','team_spaces','team_numbers','team_managers','issue_projects',
      'project_views','project_records','issue_events','workspace_document_history']){
      await client.query('select 1 from public.'+table+' limit 0')
    }
    await client.query('ROLLBACK')
    return result.rows[0]?.actor==='taskflow_runtime'&&result.rows[0]?.allowed
  }finally{await client.end()}
}

if(await ready().catch(()=>false)){
  if(process.argv.includes('--check')){
    console.log('Runtime team schema checks passed.')
    process.exit(0)
  }
  const child=spawn('npm',['run','dev'],{stdio:'inherit',env:{...process.env,TASKFLOW_TEAM_PREVIEW:'ready'}})
  child.on('exit',code=>{process.exitCode=code??1})
}else{
  console.error('Team preview unavailable. Check development settings, verified TLS, runtime permissions and migrations through 0022.')
  process.exitCode=1
}
