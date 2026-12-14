import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Camera, Hand } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createMotionDetector, motionHeight, motionWidth, type MotionDirection } from './presenter-motion'

type CameraState = 'off' | 'pending' | 'preview' | 'gestures'

export type PresentationControls = {
  title: string
  index: number
  count: number
  step: (delta: number) => void
}

function WavePad({ direction, progress, disabled }: { direction: MotionDirection; progress: number; disabled: boolean }) {
  const previous = direction === 'previous'
  const Icon = previous ? ArrowLeft : ArrowRight
  return <div aria-hidden="true" className={'pointer-events-none absolute top-0 grid h-1/2 w-1/4 place-items-center border-b border-white/70 bg-black/45 text-white '
    + (previous ? 'left-0 rounded-br-xl border-r' : 'right-0 rounded-bl-xl border-l')}>
    <div className={'flex w-full flex-col items-center gap-1 px-2 ' + (disabled ? 'opacity-60' : '')}>
      <Icon className="size-6" />
      <span className="text-xs font-semibold">{previous ? 'Back' : 'Next'}</span>
      <span className="h-1 w-full max-w-10 overflow-hidden rounded bg-white/30">
        <span className="block h-full origin-left bg-white" style={{ transform: 'scaleX(' + (disabled ? 0 : progress) + ')' }} />
      </span>
    </div>
  </div>
}

export function PresenterCamera({ title, index, count, step }: PresentationControls) {
  const video = useRef<HTMLVideoElement>(null)
  const media = useRef<MediaStream | null>(null)
  const request = useRef(0)
  const [camera, setCamera] = useState<CameraState>('off')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState({ candidate: null as MotionDirection | null, progress: 0 })
  const live = camera === 'preview' || camera === 'gestures'
  const enabled = camera === 'gestures'

  function stopCamera() {
    request.current++
    media.current?.getTracks().forEach(track => track.stop())
    media.current = null
    if (video.current) video.current.srcObject = null
    setCamera('off')
    setError('')
  }

  useEffect(() => () => {
    request.current++
    media.current?.getTracks().forEach(track => track.stop())
    media.current = null
  }, [])

  async function startCamera(mode: 'preview' | 'gestures') {
    const id = ++request.current
    setError('')
    setCamera('pending')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      if (request.current !== id || !video.current) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      media.current = stream
      for (const track of stream.getTracks()) {
        track.addEventListener('ended', () => {
          if (request.current !== id) return
          stopCamera()
          setError('The camera disconnected. Reconnect it or use the stage buttons.')
        }, { once: true })
      }
      video.current.srcObject = stream
      setCamera(mode)
    } catch {
      if (request.current !== id) return
      stopCamera()
      setError('Camera unavailable. Check browser permissions or continue with the stage buttons.')
    }
  }

  function toggleGestures() {
    setFeedback({ candidate: null, progress: 0 })
    setError('')
    if (!live) { void startCamera('gestures'); return }
    setCamera(enabled ? 'preview' : 'gestures')
  }

  const navigate = useEffectEvent((direction: MotionDirection) => {
    if (direction === 'previous' && index > 0) step(-1)
    if (direction === 'next' && index < count - 1) step(1)
  })

  useEffect(() => {
    if (!enabled) return
    const canvas = document.createElement('canvas')
    canvas.width = motionWidth
    canvas.height = motionHeight
    const context = canvas.getContext('2d', { willReadFrequently: true })
    let detector = createMotionDetector()
    let lastTime = -1
    function reset() {
      detector = createMotionDetector()
      lastTime = -1
      setFeedback({ candidate: null, progress: 0 })
    }
    function sample() {
      const player = video.current
      if (document.hidden || !player || player.readyState < 2 || player.currentTime === lastTime) return
      lastTime = player.currentTime
      try {
        if (!context) throw Error('Canvas unavailable')
        context.drawImage(player, 0, 0, motionWidth, motionHeight)
        const pixels = context.getImageData(0, 0, motionWidth, motionHeight).data
        const { direction, candidate, progress } = detector.sample(pixels, performance.now())
        setFeedback(old => old.candidate === candidate && old.progress === progress ? old : { candidate, progress })
        if (direction) navigate(direction)
      } catch {
        setCamera('preview')
        setError('Motion controls are unavailable in this browser. Use the stage buttons or arrow keys.')
      }
    }
    const timer = window.setInterval(sample, 100)
    document.addEventListener('visibilitychange', reset)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [enabled])

  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant={enabled ? 'secondary' : 'outline'} aria-pressed={enabled}
        disabled={camera === 'pending' || count < 2} onClick={toggleGestures}><Hand aria-hidden="true" />Hands-free presenting</Button>
      <Button type="button" variant="outline" onClick={() => live || camera === 'pending' ? stopCamera() : void startCamera('preview')}>
        <Camera aria-hidden="true" />{live ? 'Turn camera off' : camera === 'pending' ? 'Cancel camera request' : 'Preview camera'}
      </Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {camera === 'pending' && <p role="status" className="text-sm text-muted-foreground">Waiting for camera permission…</p>}
    {enabled && <p className="text-sm text-muted-foreground">Wave inside one corner until its bar fills. Lower your hand between stages.</p>}
    <div hidden={!live} className="relative w-full max-w-md overflow-hidden rounded-xl bg-black">
      <video ref={video} muted autoPlay playsInline aria-label="Local camera preview" className="block h-auto w-full -scale-x-100" />
      {enabled && <>
        <WavePad direction="previous" disabled={index === 0} progress={feedback.candidate === 'previous' ? feedback.progress : 0} />
        <WavePad direction="next" disabled={index === count - 1} progress={feedback.candidate === 'next' ? feedback.progress : 0} />
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-black/65 px-3 py-2 text-sm text-white" aria-hidden="true">
          <span className="shrink-0 tabular-nums">{index + 1} / {count}</span><span className="truncate">{title}</span>
        </div>
      </>}
    </div>
  </div>
}
