import { describe, expect, it } from 'vitest'
import { createMotionDetector, motionHeight, motionWidth, type MotionDirection } from './presenter-motion'

type Area = 'left' | 'right' | 'both' | 'all' | 'middle'
function frame(area: Area = 'all', level = 0) {
  const bytes = new Uint8ClampedArray(motionWidth * motionHeight * 4)
  for (let y = 0; y < motionHeight; y++) {
    for (let x = 0; x < motionWidth; x++) {
      const left = x < motionWidth / 4 && y < motionHeight / 2
      const right = x >= motionWidth * 3 / 4 && y < motionHeight / 2
      const hit = area === 'all' || area === 'left' && left || area === 'right' && right ||
        area === 'both' && (left || right) || area === 'middle' && !left && !right
      if (hit) bytes.fill(level, (y * motionWidth + x) * 4, (y * motionWidth + x) * 4 + 3)
    }
  }
  return bytes
}

function feed(detector: ReturnType<typeof createMotionDetector>, area: Area, start: number, count: number, level: number) {
  const events: MotionDirection[] = []
  for (let i = 0; i < count; i++) {
    const event = detector.sample(frame(area, i % 2 === 0 ? level : 0), start + i * 100)
    if (event.direction) events.push(event.direction)
  }
  return events
}

describe('camera motion navigation', () => {
  it.each([['left', 'next'], ['right', 'previous']] as const)('maps sustained movement on raw %s to mirrored %s', (area, direction) => {
    const detector = createMotionDetector()
    feed(detector, 'all', 0, 6, 0)
    expect(detector.sample(frame(area, 160), 600)).toEqual({ direction: null, candidate: direction, progress: 0 })
    expect(detector.sample(frame(), 700).progress).toBeGreaterThan(0)
    expect(feed(detector, area, 800, 20, 160)).toEqual([direction])
    feed(detector, 'all', 2800, 7, 0)
    expect(feed(detector, area, 3500, 8, 160)).toEqual([direction])
  })

  it.each(['all', 'both', 'middle'] as const)('ignores sustained changes across %s', area => {
    const detector = createMotionDetector()
    feed(detector, 'all', 0, 6, 0)
    expect(feed(detector, area, 600, 25, 180)).toEqual([])
  })

  it('requires a quiet baseline and rejects flicker and momentary gestures', () => {
    const detector = createMotionDetector()
    expect(feed(detector, 'left', 0, 15, 200)).toEqual([])
    feed(detector, 'all', 1500, 8, 0)
    expect(feed(detector, 'right', 2300, 12, 10)).toEqual([])
    expect(feed(detector, 'left', 3500, 3, 200)).toEqual([])
    expect(feed(detector, 'all', 3800, 5, 0)).toEqual([])
  })

  it('does not count time in a suspended tab or invalid frame towards a gesture', () => {
    const detector = createMotionDetector()
    feed(detector, 'all', 0, 6, 0)
    feed(detector, 'left', 600, 3, 200)
    expect(feed(detector, 'left', 10_000, 6, 200)).toEqual([])
    feed(detector, 'all', 10_600, 7, 0)
    feed(detector, 'right', 11_300, 3, 200)
    expect(detector.sample(new Uint8ClampedArray(0), 11_600).candidate).toBeNull()
    expect(feed(detector, 'right', 11_700, 6, 200)).toEqual([])
  })
})
