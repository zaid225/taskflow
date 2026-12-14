// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PresenterCoach } from './presenter-coach'

const controls = { title: 'Start', index: 0, count: 3, step: vi.fn() }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('requests video only after consent and stops tracks when the coach closes', async () => {
  const stop = vi.fn()
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop, addEventListener: vi.fn() }] }))
  const view = render(<PresenterCoach controls={controls} />)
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
  render(<PresenterCoach controls={controls} />)
  fireEvent.click(screen.getByRole('button', { name: 'Start rehearsal' }))
  act(() => { time += 15_000; vi.advanceTimersByTime(250) })
  expect(screen.getByText('15–40s').parentElement?.getAttribute('aria-current')).toBe('step')
  act(() => { time += 75_000; vi.advanceTimersByTime(250) })
  expect(screen.getByRole('status').textContent).toBe('Rehearsal complete.')
})

it('disposes of a stream granted after a cancelled hands-free request', async () => {
  let grant!: (stream: MediaStream) => void
  const getUserMedia = vi.fn(() => new Promise<MediaStream>(resolve => { grant = resolve }))
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia } }))
  render(<PresenterCoach controls={controls} />)
  fireEvent.click(screen.getByRole('button', { name: 'Hands-free presenting' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel camera request' }))
  const stop = vi.fn()
  await act(async () => grant({ getTracks: () => [{ stop }] } as unknown as MediaStream))
  expect(stop).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Hands-free presenting' }).getAttribute('aria-pressed')).toBe('false')
})

it('keeps the rehearsal accessible when camera permission is declined', async () => {
  const getUserMedia = vi.fn(async () => { throw new DOMException('Denied', 'NotAllowedError') })
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia } }))
  render(<PresenterCoach controls={controls} />)
  fireEvent.click(screen.getByRole('button', { name: 'Hands-free presenting' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Camera unavailable')
  expect(screen.getByRole('button', { name: 'Preview camera' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Start rehearsal' }))
  expect(screen.getByRole('button', { name: 'Reset rehearsal' })).toBeTruthy()
})
