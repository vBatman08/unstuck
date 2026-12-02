// Toast + useToast. Mount <ToastHost /> once (App.tsx does). Anywhere else:
//   const toast = useToast()
//   toast.show('Pushed to tomorrow', { action: { label: 'Undo', onClick: undoPush } })
//   toast.dismiss(id)    // show() returns the id
// Toasts last 6s (10s when they have an Undo) and are announced politely to screen readers.
import { useSyncExternalStore } from 'react'
import { X } from 'lucide-react'
import { Button } from './Button'
import { IconButton } from './IconButton'

export interface ToastOptions {
  action?: { label: string; onClick: () => void }
  /** ms; 0 keeps it until dismissed. */
  duration?: number
}

interface ToastItem {
  id: number
  message: string
  action?: ToastOptions['action']
}

let items: ToastItem[] = []
let nextId = 1
const listeners = new Set<() => void>()
const timers = new Map<number, number>()

function emit() {
  listeners.forEach((l) => l())
}

function dismiss(id: number) {
  window.clearTimeout(timers.get(id))
  timers.delete(id)
  items = items.filter((t) => t.id !== id)
  emit()
}

function show(message: string, opts: ToastOptions = {}): number {
  const id = nextId++
  items = [...items.slice(-2), { id, message, action: opts.action }]
  const ms = opts.duration ?? (opts.action ? 10000 : 6000)
  if (ms > 0) timers.set(id, window.setTimeout(() => dismiss(id), ms))
  emit()
  return id
}

const api = { show, dismiss }

export function useToast() {
  return api
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function ToastHost() {
  const list = useSyncExternalStore(subscribe, () => items)
  return (
    <div className="u-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div className="u-toast" key={t.id}>
          <span className="u-toast-msg">{t.message}</span>
          {t.action ? (
            <Button
              variant="ghost"
              onClick={() => {
                t.action?.onClick()
                dismiss(t.id)
              }}
            >
              {t.action.label}
            </Button>
          ) : null}
          <IconButton aria-label="Dismiss" icon={<X aria-hidden="true" />} onClick={() => dismiss(t.id)} />
        </div>
      ))}
    </div>
  )
}
