// Mounted by App in the extension build: runs useBridge and shows the "replace the plan?" question.
import { Download } from 'lucide-react'
import { downloadBackup } from '../../lib/backup'
import { nowLocal } from '../../engine/time'
import { useStore } from '../../store'
import { Button, ConfirmDialog, Text, useToast } from '../../ui'
import { replaceQuestion } from './protocol'
import { useBridge } from './useBridge'

export default function ExtBridge() {
  const { pending, replace, keep } = useBridge()
  const toast = useToast()
  const downloadCurrent = () => {
    downloadBackup(useStore.getState().state, nowLocal())
    toast.show('Backup downloaded')
  }
  return (
    <ConfirmDialog
      open={pending !== null}
      title="Copy the plan from the website?"
      confirmLabel="Replace"
      cancelLabel="Keep this one"
      danger
      onConfirm={replace}
      onCancel={keep}
    >
      <Text>{pending ? replaceQuestion(pending.theirTasks, pending.myTasks) : ''}</Text>
      <Text variant="small" muted>You can undo it for a few seconds afterwards, or download the plan you have here first.</Text>
      <div className="set-gap">
        <Button variant="secondary" icon={<Download aria-hidden="true" />} onClick={downloadCurrent}>
          Download a backup first
        </Button>
      </div>
    </ConfirmDialog>
  )
}
