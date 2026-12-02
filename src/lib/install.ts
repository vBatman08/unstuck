// Add-to-Home-Screen support.
//   const { canInstall, promptInstall, isStandalone, isIos } = useInstallPrompt()
//   - Chrome/Edge/Android: canInstall is true once the browser offers it; promptInstall() shows the dialog.
//   - iOS Safari has no install API: when isIos && !isStandalone, show "Share, then Add to Home Screen" steps.
//   - isStandalone: already running as an installed app, so hide the card.
// The beforeinstallprompt event can fire before React mounts, so it is captured at module load
// (main.tsx imports this file for that reason).
import { useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | undefined
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = undefined
    emit()
  })
}

export function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches
}

export function detectIos(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  // iPadOS 13+ reports as a Mac but has touch.
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useInstallPrompt(): {
  canInstall: boolean
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
  isStandalone: boolean
  isIos: boolean
} {
  const event = useSyncExternalStore(subscribe, () => deferred, () => undefined)
  const promptInstall = async () => {
    if (!deferred) return 'unavailable' as const
    const ev = deferred
    await ev.prompt()
    const { outcome } = await ev.userChoice
    deferred = undefined
    emit()
    return outcome
  }
  return { canInstall: event !== undefined, promptInstall, isStandalone: detectStandalone(), isIos: detectIos() }
}
