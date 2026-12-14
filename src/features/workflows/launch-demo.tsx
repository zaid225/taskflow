import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { launchTemplate, workflowTemplate } from './templates'
import { BranchRehearsal } from './branch-rehearsal'

export function LaunchDemo() {
  const [graph] = useState(() => workflowTemplate(launchTemplate))
  return <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-8">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
      <div><h1 className="text-3xl font-semibold tracking-tight">Launch day rehearsal</h1>
        <p className="mt-1 text-sm text-muted-foreground">Walk through a simulated release. Rewind at any step to try the other outcome.</p></div>
      <Button asChild variant="outline"><Link to="/workflows">Open Workflow Studio</Link></Button>
    </header>
    <BranchRehearsal graph={graph} />
  </main>
}
