import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { TaskSelect } from '@/features/tasks/components/task-fields'

const templates = {
  'Bug report': 'What went wrong?\n\nSteps to reproduce\n1. \n\nExpected result\n\nActual result\n\nEnvironment\n',
  'Feature request': 'Who needs this?\n\nProblem\n\nProposed change\n\nAcceptance criteria\n- ',
  'Sprint goal': 'Goal\n\nCommitted work\n\nRisks and dependencies\n\nDefinition of done\n',
  'Release checklist': 'Release scope\n\n- Review changes\n- Verify tests\n- Confirm rollback plan\n- Run smoke checks',
}

export function IssueTemplate({rules,apply}:{rules?:WorkflowSettings;apply:(value:string)=>void}){
  return <label>Start from a template
    <TaskSelect value="" onChange={e=>{
      const key=e.target.value
      const description=key.startsWith('custom-')
        ? rules?.templates?.[Number(key.slice(7))]?.body
        : templates[key as keyof typeof templates]
      if(description) apply(description)
    }}>
      <option value="">Blank description</option>
      {!!rules?.templates?.length && <optgroup label="Workspace">
        {rules.templates.map((t,i)=><option key={t.name} value={'custom-'+i}>{t.name}</option>)}
      </optgroup>}
      {Object.keys(templates).map(name=><option key={name}>{name}</option>)}
    </TaskSelect>
  </label>
}
