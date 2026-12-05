// useEffectiveTheme: the theme to apply now (the person's own, or a Christmas one in season), and it
// updates when the device light/dark setting changes while the theme is "auto".
import { useEffect, useState } from 'react'
import { dateOf } from '../engine/time'
import { useNow, useStore } from '../store'
import { effectiveTheme } from './christmas'

const QUERY = '(prefers-color-scheme: dark)'

function deviceDark(): boolean {
  try {
    return window.matchMedia(QUERY).matches
  } catch {
    return false
  }
}

export function useEffectiveTheme(): string {
  const theme = useStore((s) => s.state.settings.theme)
  const christmasOff = useStore((s) => s.state.settings.christmasOff)
  const today = dateOf(useNow())
  const [dark, setDark] = useState(deviceDark)
  useEffect(() => {
    let mq: MediaQueryList
    try {
      mq = window.matchMedia(QUERY)
    } catch {
      return
    }
    const on = () => setDark(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return effectiveTheme({ theme, christmasOff }, today, dark)
}
