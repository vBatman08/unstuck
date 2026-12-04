// About text and the link to the privacy page. Sits inside a Setup disclosure (no card chrome).
import { APP_NAME } from '../../config'
import { accountsAvailable } from '../../lib/account'
import { Stack, Text } from '../../ui'

export const APP_VERSION = '0.1'

export function AboutCard() {
  return (
    <Stack gap={3}>
      <Text>
        {APP_NAME} has no AI in it. Every plan comes from fixed rules, so the same classes, tasks and study times always give the same plan.
      </Text>
      <Text>
        {accountsAvailable()
          ? "You don't need an account to use it. Your plan stays on this device. Accounts are only for supporters."
          : "You don't need an account to use it, and your plan stays on this device."}
      </Text>
      <Text>
        <a className="set-back" href="#/privacy">Privacy: what is stored and what is not</a>
      </Text>
      <Text variant="small" muted>
        Version {APP_VERSION}
      </Text>
    </Stack>
  )
}
