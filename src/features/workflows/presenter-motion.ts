// The input is a downsampled, unmirrored camera frame. Pads occupy the outer
// quarters of the top half. Their names match the horizontally mirrored preview.
export const motionWidth = 64
export const motionHeight = 48
export type MotionDirection = 'previous' | 'next'

type Sample = {
  direction: MotionDirection | null
  candidate: MotionDirection | null
  progress: number
}

const idle: Sample = { direction: null, candidate: null, progress: 0 }
const frameSize = motionWidth * motionHeight
const padWidth = motionWidth / 4
const padHeight = motionHeight / 2
const padSize = padWidth * padHeight
const dwellMs = 450
const releaseMs = 450

/**
 * Processes at most one frame per 70ms and retains one small luminance buffer.
 * Each continuous wave can fire once. A quiet interval rearms both pads.
 */
export function createMotionDetector() {
  const luminance = new Uint8Array(frameSize)
  let sampledAt: number | undefined
  let candidate: MotionDirection | null = null
  let startedAt = 0
  let quietSince: number | undefined
  let armed = false
  let lastFeedback = idle

  function sample(rgba: Uint8ClampedArray, nowMs: number): Sample {
    if (rgba.length !== frameSize * 4 || !Number.isFinite(nowMs)) {
      sampledAt = undefined
      return idle
    }
    const restart = sampledAt === undefined || nowMs < sampledAt || nowMs - sampledAt > 350
    if (!restart && sampledAt !== undefined && nowMs - sampledAt < 70) return lastFeedback
    sampledAt = nowMs
    let previousHits = 0
    let nextHits = 0
    let outsideHits = 0
    for (let i = 0; i < frameSize; i++) {
      const offset = i * 4
      const value = (77 * rgba[offset] + 150 * rgba[offset + 1] + 29 * rgba[offset + 2]) >> 8
      const changed = Math.abs(value - luminance[i]) >= 20
      luminance[i] = value
      if (!changed) continue
      const x = i % motionWidth
      if (i < motionWidth * padHeight && x < padWidth) nextHits++
      else if (i < motionWidth * padHeight && x >= motionWidth - padWidth) previousHits++
      else outsideHits++
    }
    if (restart) {
      // A suspended tab or restarted camera needs a fresh neutral baseline.
      candidate = null
      armed = false
      quietSince = nowMs
      lastFeedback = idle
      return idle
    }

    const previous = previousHits / padSize
    const next = nextHits / padSize
    const sceneChange = outsideHits / (frameSize - 2 * padSize) > 0.12
    const quiet = !sceneChange && Math.max(previous, next) < 0.035
    if (!armed) {
      quietSince = quiet ? quietSince ?? nowMs : undefined
      if (quietSince !== undefined && nowMs - quietSince >= releaseMs) armed = true
      return idle
    }

    // Ignore global changes, bilateral movement, and low-amplitude sensor noise.
    let active: MotionDirection | null = null
    if (!sceneChange && previous >= 0.075 && next < 0.04) active = 'previous'
    if (!sceneChange && next >= 0.075 && previous < 0.04) active = 'next'
    if (active !== candidate) {
      candidate = active
      startedAt = nowMs
    }
    if (!active) {
      lastFeedback = idle
      return idle
    }
    const progress = Math.min(1, (nowMs - startedAt) / dwellMs)
    if (progress < 1) {
      lastFeedback = { direction: null, candidate: active, progress }
      return lastFeedback
    }
    armed = false
    candidate = null
    quietSince = undefined
    // Never replay the navigation event if a duplicate frame arrives too early.
    lastFeedback = idle
    return { direction: active, candidate: active, progress: 1 }
  }

  return { sample }
}
