import { normalizeModelPlan, type PlanningBrief } from '../../../../shared/workflows/ai-planning'

export const exampleBriefs = [
  'Build authentication with email and password, Google login, password reset, secure API validation, and automated tests.',
  'Add a CSV task export with ownership checks, international text support, and spreadsheet-safe escaping.',
  'Plan a staged API release with a rollback decision, smoke tests, and an approval gate.',
]

export function examplePlan(brief: PlanningBrief) {
  const tasks = [
    ['Define authentication requirements', 'Document supported sign-in and recovery flows.', 'Requirements cover email, Google sign-in, recovery and access boundaries.'],
    ['Design login and signup UI', 'Prepare accessible states for credentials and verification.', 'Forms have labeled fields, keyboard navigation and error feedback.'],
    ['Implement identity integration', 'Connect the custom flows to the identity provider.', 'Verified sessions can reach protected workspace routes.'],
    ['Protect backend APIs', 'Validate the session and derive the request owner.', 'Unauthenticated and cross-account requests are rejected.'],
    ['Implement password recovery', 'Handle email codes and password reset.', 'Expiry and invalid codes produce actionable errors.'],
    ['Add automated tests', 'Test forms, routing and API authorization.', 'Regression tests cover success, failure and ownership isolation.'],
    ['Perform security verification', 'Verify session and recovery behavior with test accounts.', 'Authorization checks pass using separate test accounts.'],
    ['Prepare release', 'Document deployment and rollback steps.', 'Release checklist includes authentication smoke tests.'],
  ].slice(0, brief.maxTasks)
  const steps = [
    { kind: 'start', title: 'Start planning', description: '', acceptance: '' },
    ...tasks.map(([title, description, acceptance]) => ({ kind: 'task', title, description, acceptance })),
    { kind: 'end', title: 'Review complete', description: '', acceptance: '' },
  ].map((step, index) => ({
    ...step, ref: 'n' + (index + 1), priority: 'medium', dueDate: '', estimate: '', notes: '',
  }))
  return normalizeModelPlan({
    title: 'Authentication workflow example',
    summary: 'A deterministic example that demonstrates the planning review.',
    goals: ['Plan an accessible, verified authentication workflow.'],
    assumptions: ['The project already has an identity provider.'],
    questions: ['Which verification methods are enabled in staging?'],
    risks: ['Validate authorization with separate test accounts.'],
    explanations: ['The example sequences requirements, implementation and verification.'],
    nodes: steps,
    edges: steps.slice(1).map((step, index) => ({ source: steps[index].ref, target: step.ref, label: '' })),
  }, { consent: true, action: 'generate', canvas: null, selected: [], brief }, 'Built-in example', 'example')
}
