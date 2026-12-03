// CheckCircle: the compact (about 18px) check-off box for a chunk or a day's homework; green when
// checked, 44px hit area on touch.
//   <CheckCircle checked={chunk.done} onChange={(next) => ...} label={`Mark ${chunk.title} done`} />
//   size="lg" is a slightly larger box (22px).
// When it becomes checked it plays a short pop animation and, only if settings.sounds is on, a soft
// two-note chime (generated with WebAudio, no files). The animation is skipped when the OS asks for
// reduced motion. Pass silent to suppress the sound (e.g. when un-doing programmatically).
import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { useStore } from '../store'
import { cx } from './cx'

export interface CheckCircleProps {
  checked: boolean
  onChange: (next: boolean) => void
  /** Accessible name, e.g. "Mark Outline essay done". Required. */
  label: string
  size?: 'md' | 'lg'
  disabled?: boolean
  silent?: boolean
}

function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

let audio: AudioContext | undefined
function playChime(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    audio ??= new Ctx()
    const ctx = audio
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime
    ;[523.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = t0 + i * 0.09
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.4)
    })
  } catch {
    /* sound is a nicety; never throw */
  }
}

export function CheckCircle({ checked, onChange, label, size = 'md', disabled, silent }: CheckCircleProps) {
  const sounds = useStore((s) => s.state.settings.sounds)
  const [pop, setPop] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const click = () => {
    const next = !checked
    if (next) {
      if (!reducedMotion()) {
        setPop(true)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setPop(false), 600)
      }
      if (sounds && !silent && !reducedMotion()) playChime()
    }
    onChange(next)
  }

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={cx('u-check', size === 'lg' && 'u-check--lg', pop && 'u-check--pop')}
      onClick={click}
    >
      <span className="u-check-disc" aria-hidden="true">
        <Check />
      </span>
    </button>
  )
}
