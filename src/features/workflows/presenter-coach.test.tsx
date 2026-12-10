// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PresenterCoach } from './presenter-coach'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('requests video only after consent and stops tracks when the coach closes', async () => {
  const stop = vi.fn()
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }))
  const view = render(<PresenterCoach />)
  const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  try {
    expect(getUserMedia).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Preview camera' }))
    expect(await screen.findByRole('button', { name: 'Turn camera off' })).toBeTruthy()
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: false })
    view.unmount()
    expect(stop).toHaveBeenCalledOnce()
  } finally {
    if (original) Object.defineProperty(navigator, 'mediaDevices', original)
    else Reflect.deleteProperty(navigator, 'mediaDevices')
  }
})

it('advances the cue track and stops at 90 seconds', () => {
  vi.useFakeTimers()
  let time = 10
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  render(<PresenterCoach />)
  fireEvent.click(screen.getByRole('button', { name: 'Start rehearsal' }))
  act(() => { time += 15_000; vi.advanceTimersByTime(250) })
  expect(screen.getByText('15–40s').parentElement?.getAttribute('aria-current')).toBe('step')
  act(() => { time += 75_000; vi.advanceTimersByTime(250) })
  expect(screen.getByRole('status').textContent).toBe('Rehearsal complete.')
})
