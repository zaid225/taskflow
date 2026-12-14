import { makeNode, type PlanGraph, type PlanNode } from './model'

type Step = [PlanNode['kind'], string]
const templates: Record<string, Step[]> = {
  'Software Feature Development': [['phase', 'Define scope'], ['task', 'Write acceptance criteria'], ['task', 'Implement the feature'], ['approval', 'Peer review'], ['task', 'Verify regressions'], ['milestone', 'Ready to ship']],
  'Bug Investigation and Fix': [['task', 'Reproduce the bug'], ['task', 'Identify the cause'], ['task', 'Write a regression test'], ['task', 'Implement and verify the fix']],
  'Authentication Feature': [['task', 'Document the identity flow'], ['approval', 'Review the threat model'], ['task', 'Implement session handling'], ['task', 'Verify access controls']],
  'API Development': [['task', 'Define the endpoint contract'], ['task', 'Implement the handler'], ['task', 'Add contract tests'], ['milestone', 'Document the API']],
  'Release and Deployment': [['task', 'Run the release checks'], ['approval', 'Review release readiness'], ['task', 'Deploy to staging'], ['task', 'Run smoke tests'], ['milestone', 'Production approval']],
  'Incident Resolution': [['task', 'Assess impact'], ['task', 'Contain the incident'], ['task', 'Verify recovery'], ['task', 'Document follow-up actions']],
}
export const launchTemplate = 'Launch day: go or roll back'
export const templateNames = [...Object.keys(templates), launchTemplate]

function launchRehearsal(): PlanGraph {
  const start = makeNode('start', { x: 0, y: 90 }, 'Canary release')
  const decision = makeNode('decision', { x: 240, y: 90 }, 'What do the metrics show?')
  decision.description = 'The release is serving 5% of traffic. Choose the signal your team sees.'
  const promote = makeNode('task', { x: 490, y: 0 }, 'Expand the rollout')
  const revert = makeNode('task', { x: 490, y: 200 }, 'Restore the previous version')
  const shipped = makeNode('end', { x: 750, y: 0 }, 'Launch complete')
  const recovered = makeNode('end', { x: 750, y: 200 }, 'Service recovered')
  const connect = (from: PlanNode, to: PlanNode, label = '') => ({
    id: crypto.randomUUID(), source: from.id, target: to.id, label,
  })
  return {
    version: 1, nodes: [start, decision, promote, revert, shipped, recovered],
    edges: [connect(start, decision), connect(decision, promote, 'Healthy'),
      connect(decision, revert, 'Errors rising'), connect(promote, shipped), connect(revert, recovered)],
  }
}

export function workflowTemplate(name: string): PlanGraph {
  if (name === launchTemplate) return launchRehearsal()
  const steps: Step[] = [['start', 'Start'], ...(templates[name] ?? []), ['end', 'End']]
  const nodes = steps.map(([kind, title], index) => makeNode(kind, { x: (index % 4) * 240, y: Math.floor(index / 4) * 140 }, title))
  return {
    version: 1, nodes,
    edges: nodes.slice(1).map((node, index) => ({ id: crypto.randomUUID(), source: nodes[index].id, target: node.id, label: '' })),
  }
}
