import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export class AppErrorBoundary extends Component<{children:ReactNode}, {failed:boolean}> {
  state = {failed:false}

  static getDerivedStateFromError() {
    return {failed:true}
  }

  render() {
    if (!this.state.failed) return this.props.children

    return <main className="mx-auto grid min-h-svh max-w-lg content-center gap-4 px-6 py-10">
      <div role="alert" className="space-y-2">
        <h1 className="text-2xl font-semibold">TaskFlow couldn’t open this page</h1>
        <p className="text-sm text-muted-foreground">Reload to try this address again, or return to the dashboard.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={()=>window.location.reload()}>Reload page</Button>
        <Button asChild variant="outline"><a href="/dashboard">Go to dashboard</a></Button>
      </div>
    </main>
  }
}
