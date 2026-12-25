import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router'
import { AppErrorBoundary } from './app-error-boundary'
const AppWithAuth = lazy(() => import('./authenticated-app'))

const LaunchDemo = lazy(async () => ({ default: (await import('@/features/workflows/launch-demo')).LaunchDemo }))

export function App() {
  return (
    <AppErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route path="/demo/launch" element={<Suspense fallback={<p role="status" className="p-6">Loading launch rehearsal…</p>}><LaunchDemo /></Suspense>} />
          <Route path="*" element={<Suspense fallback={<p role="status" className="p-6">Loading TaskFlow…</p>}><AppWithAuth /></Suspense>} />
        </Routes>
      </BrowserRouter>
    </AppErrorBoundary>
  )
}
