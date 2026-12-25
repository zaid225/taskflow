// @vitest-environment jsdom
import { lazy, Suspense } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AppErrorBoundary } from './app-error-boundary'

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
})

it('renders a recovery screen when a lazy page cannot load',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{})
  const BrokenRoute=lazy(async()=>{throw new Error('Internal module URL')})
  render(<AppErrorBoundary>
    <Suspense fallback={<p role="status">Loading page</p>}><BrokenRoute/></Suspense>
  </AppErrorBoundary>)

  const alert=await screen.findByRole('alert')
  expect(within(alert).getByRole('heading',{name:'TaskFlow couldn’t open this page'})).toBeTruthy()
  expect(screen.queryByText('Internal module URL')).toBeNull()
  expect(screen.getByRole('button',{name:'Reload page'})).toBeTruthy()
  expect(screen.getByRole('link',{name:'Go to dashboard'}).getAttribute('href')).toBe('/dashboard')
})
