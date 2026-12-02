// PageHeader: the h1 of a screen, with optional subtitle, back button and actions.
//   <PageHeader title="Today" subtitle="Thu Dec 3" actions={<IconButton .../>} />
//   <PageHeader title="Import" backTo="/settings" />    // back button navigates with the hash router
import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { navigate } from '../lib/router'
import { IconButton } from './IconButton'

export interface PageHeaderProps {
  title: string
  subtitle?: string
  backTo?: string
  actions?: ReactNode
}

export function PageHeader({ title, subtitle, backTo, actions }: PageHeaderProps) {
  return (
    <header className="u-page-head">
      {backTo ? <IconButton aria-label="Back" icon={<ArrowLeft aria-hidden="true" />} onClick={() => navigate(backTo)} /> : null}
      <div className="u-page-head-main">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="u-page-head-actions">{actions}</div> : null}
    </header>
  )
}
