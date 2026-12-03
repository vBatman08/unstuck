// Tiny hash router. Routes: #/today #/plan #/tasks #/history #/setup #/settings #/import #/privacy.
//   const route = useRoute()        // 'today' | 'plan' | ... ; unknown or empty hash => 'today'
//   navigate('/plan')               // also accepts 'plan' or '#/plan'; { replace: true } skips history
//   navigate('/tasks?open=abc')     // optional query; read with useRouteQuery()
// Hash routing means back/forward work with no server config and the PWA can be served statically.
import { useMemo, useSyncExternalStore } from 'react'

export const ROUTES = ['today', 'plan', 'tasks', 'history', 'setup', 'settings', 'import', 'privacy'] as const
export type Route = (typeof ROUTES)[number]

export function parseHash(hash: string): { route: Route; query: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '')
  const [path, qs = ''] = raw.split('?')
  const name = path.split('/')[0]
  const route = (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'today'
  return { route, query: new URLSearchParams(qs) }
}

export type View = 'schedule' | 'tasks' | 'history' | 'setup' | 'privacy'

/** Which view of the one page a route shows. today and plan are the Schedule; settings and import open Setup. */
export function viewForRoute(route: Route): View {
  switch (route) {
    case 'tasks':
      return 'tasks'
    case 'history':
      return 'history'
    case 'setup':
    case 'settings':
    case 'import':
      return 'setup'
    case 'privacy':
      return 'privacy'
    default:
      return 'schedule'
  }
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}
const snapshot = () => window.location.hash

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot, () => '')
  return parseHash(hash).route
}

export function useRouteQuery(): URLSearchParams {
  const hash = useSyncExternalStore(subscribe, snapshot, () => '')
  return useMemo(() => parseHash(hash).query, [hash])
}

export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  const clean = path.replace(/^#?\/?/, '')
  const target = `#/${clean}`
  if (window.location.hash === target) return
  if (opts.replace) {
    const url = new URL(window.location.href)
    url.hash = target
    window.history.replaceState(null, '', url)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = target
  }
}
