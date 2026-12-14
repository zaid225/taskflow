import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

const org = crypto.randomUUID()
const project = crypto.randomUUID()
const id = crypto.randomUUID()
function invoke(writes: boolean, method: string, params = {}) {
  const mock = `globalThis.fetch = async (url, init) => {
    if (url !== 'https://example.test/api/v1/organizations/${org}/projects/${project}/items' ||
        init.headers.Authorization !== 'Bearer fixture' || init.method !== 'POST' ||
        JSON.parse(init.body).kind !== 'sprint') throw Error()
    return new Response(null, { status: 204 })
  }`
  const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock), 'scripts/taskflow-mcp.mjs'], {
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n',
    encoding: 'utf8', timeout: 5000,
    env: { TASKFLOW_ORIGIN: 'https://example.test', TASKFLOW_ORG_ID: org, TASKFLOW_PROJECT_ID: project,
      TASKFLOW_SESSION_TOKEN: 'fixture', TASKFLOW_MCP_ALLOW_WRITES: String(writes) },
  })
  expect(result.status).toBe(0)
  expect(result.stdout).not.toContain('fixture')
  return JSON.parse(result.stdout).result
}

it('only registers read tools by default', () => {
  expect(invoke(false,'tools/list').tools.map((t: {name:string})=>t.name)).toEqual(['list_project_work','get_project_plan'])
})

it('creates a sprint using the configured project and session over MCP stdio', () => {
  const response = invoke(true,'tools/call',{name:'create_sprint', arguments:{id, title:'Release'}})
  expect(JSON.parse(response.content[0].text)).toEqual({saved:true,id})
})
