// Google Identity Services, loaded only when the person presses "Sign in" on Setup > Support this.
// Nothing here runs at start-up, and free users never load Google's script.
const SRC = 'https://accounts.google.com/gsi/client'

interface GoogleId {
  initialize(config: { client_id: string; callback: (r: { credential?: string }) => void }): void
  renderButton(el: HTMLElement, options: Record<string, unknown>): void
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } }
  }
}

let loading: Promise<GoogleId> | null = null

function load(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SRC
    s.async = true
    s.onload = () => {
      const id = window.google?.accounts?.id
      if (id) resolve(id)
      else reject(new Error('Google sign-in did not start.'))
    }
    s.onerror = () => reject(new Error("Couldn't load Google's sign-in. Check your connection or any blocker, then try again."))
    document.head.appendChild(s)
  }).catch((e: unknown) => {
    loading = null
    removeScripts()
    throw e
  })
  return loading
}
function removeScripts() {
  document.querySelectorAll(`script[src="${SRC}"]`).forEach((n) => n.remove())
}

/** Load Google's script and draw the official button inside `el`. `onCredential` gets the ID token. */
export async function renderGoogleButton(el: HTMLElement, clientId: string, onCredential: (credential: string) => void): Promise<void> {
  const id = await load()
  id.initialize({
    client_id: clientId,
    callback: (r) => {
      if (r.credential) onCredential(r.credential)
    },
  })
  el.replaceChildren()
  id.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular' })
}
