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
export const templateNames = Object.keys(templates)

export function workflowTemplate(name: string): PlanGraph {
  const steps: Step[] = [['start', 'Start'], ...(templates[name] ?? []), ['end', 'End']]
  const nodes = steps.map(([kind, title], index) => makeNode(kind, { x: (index % 4) * 240, y: Math.floor(index / 4) * 140 }, title))
  return {
    version: 1, nodes,
    edges: nodes.slice(1).map((node, index) => ({ id: crypto.randomUUID(), source: nodes[index].id, target: node.id, label: '' })),
  }
}
