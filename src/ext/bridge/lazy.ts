// Calls from shared screens into the extension-only bridge code. The imports are behind the extension build flag, so the
// website build never includes ask.ts or forget.ts. The test is written out as the build-time constant
// itself, because the bundler only drops an import() it can see is dead (it does not through IS_EXTENSION).
import type { BridgeWhat } from './protocol'

const EXT = import.meta.env.VITE_TARGET === 'extension'

/** Open the website and ask it to hand over the plan or the session. False when that was not possible. */
export function askSiteLazy(what: BridgeWhat): Promise<boolean> {
  return EXT ? import('./ask').then((m) => m.askSite(what)).catch(() => false) : Promise.resolve(false)
}

/** Forget the Canvas connection and bridge leftovers. Never throws. */
export function forgetExtensionDataLazy(): Promise<void> {
  return EXT ? import('./forget').then((m) => m.forgetExtensionData()).catch(() => undefined) : Promise.resolve()
}
