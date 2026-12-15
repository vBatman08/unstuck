// Whether this page offers the Mac app row: signed-in owner, on the website (never the extension), with a server.
import { IS_EXTENSION } from '../../ext/env'
import { accountsAvailable } from '../../lib/account'

export function showMacApp(owner: boolean): boolean {
  return owner && !IS_EXTENSION && accountsAvailable()
}
