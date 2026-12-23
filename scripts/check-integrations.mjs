import { createPrivateKey } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { z } from 'zod'

const env=existsSync('.dev.vars')?parseEnv(readFileSync('.dev.vars','utf8')):{}
function check(name,pattern){
  const value=env[name]?.trim()
  const ok=value && pattern.test(value)
  console.log(name,ok?'format OK':value?'check format or incomplete copy':'missing')
  if(!ok)process.exitCode=1
}

console.log('Local .dev.vars only. No network calls. Optional integrations can stay unset.')
const useApp=!!env.GITHUB_APP_ID||!!env.GITHUB_CLIENT_ID||!env.GITHUB_REVIEW_TOKEN
if(useApp){
  check('GITHUB_APP_ID',/^\d+$/)
  check('GITHUB_APP_SLUG',/^[a-z0-9-]+$/)
  check('GITHUB_CLIENT_ID',/^[a-zA-Z0-9_.-]+$/)
  check('GITHUB_CLIENT_SECRET',/^\S{20,}$/)
  check('GITHUB_PRIVATE_KEY',{test(value){
    try {
      const key=createPrivateKey(value.includes('BEGIN')?value.replace(/\\n/g,'\n'):Buffer.from(value,'base64'))
      return key.asymmetricKeyType==='rsa'
    } catch {return false}
  }})
  check('GITHUB_TOKEN_ENCRYPTION_KEY',/^[a-f0-9]{64}$/i)
  check('GITHUB_WEBHOOK_SECRET',/^\S{32,}$/)
  if(env.GITHUB_WEBHOOK_SECRET&&env.GITHUB_WEBHOOK_SECRET===env.GITHUB_TOKEN_ENCRYPTION_KEY){
    console.log('Use distinct webhook and encryption secrets.')
    process.exitCode=1
  }
}
if(env.GITHUB_REVIEW_TOKEN||env.GITHUB_REVIEW_PROJECT||env.GITHUB_REVIEW_REPOSITORY){
check('GITHUB_REVIEW_PROJECT',{test:value=>z.uuid().safeParse(value).success})
check('GITHUB_REVIEW_REPOSITORY',/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/)
check('GITHUB_REVIEW_TOKEN',/^github_pat_[a-zA-Z0-9_]{30,}$/)
}
if(!process.argv.includes('--github')){
check('OPENROUTER_API_KEY',/^sk-or-[a-zA-Z0-9_-]{24,}$/)
check('OPENROUTER_PLANNING_MODEL',/^(?=.{1,100}$)[\w.-]+\/[\w.-]+(?::[\w.-]+)?$/)
console.log('Local planning flag',env.AI_PLANNING_ENABLED==='true'?'enabled':'disabled')
}
console.log('Format checks cannot confirm token completeness, validity, project access or model availability.')

if(['RAZORPAY_MODE','RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_PLAN_ID'].some(key=>env[key])){
  check('RAZORPAY_MODE',/^(test|live)$/)
  check('RAZORPAY_KEY_ID',env.RAZORPAY_MODE==='test'?/^rzp_test_[a-zA-Z0-9]+$/:/^rzp_live_[a-zA-Z0-9]+$/)
  check('RAZORPAY_KEY_SECRET',/^\S+$/)
  check('RAZORPAY_PLAN_ID',/^plan_[a-zA-Z0-9]+$/)
  if(env.WORKSPACE_EVENTS_ENABLED==='true'||env.RAZORPAY_WEBHOOK_SECRET)check('RAZORPAY_WEBHOOK_SECRET',/^\S+$/)
  if(env.RAZORPAY_MODE==='live'&&env.APP_ENV!=='production'){
    console.log('Live billing is disabled outside production. Use test credentials locally.')
    process.exitCode=1
  }
}else console.log('Optional Razorpay configuration missing.')
