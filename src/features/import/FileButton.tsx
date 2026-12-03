// A button that opens the file picker and hands back the file's text.
//   <FileButton label="Upload .ics file" accept=".ics,text/calendar" onText={(text, file) => ...} onError={setErr} />
import { useRef } from 'react'
import type { ReactNode } from 'react'
import { Button } from '../../ui'

export interface FileButtonProps {
  label: string
  accept: string
  icon?: ReactNode
  variant?: 'primary' | 'secondary' | 'ghost'
  disabled?: boolean
  onText: (text: string, file: File) => void
  onError?: (message: string) => void
}

export function FileButton({ label, accept, icon, variant = 'secondary', disabled, onText, onError }: FileButtonProps) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button variant={variant} icon={icon} disabled={disabled} onClick={() => ref.current?.click()}>
        {label}
      </Button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="u-sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          file.text().then(
            (text) => onText(text, file),
            () => onError?.("That file couldn't be read. Pick the file again."),
          )
        }}
      />
    </>
  )
}
