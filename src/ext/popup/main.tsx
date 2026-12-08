// Entry for extension/popup.html: renders the toolbar popup into #root.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../ui/tokens.css'
import '../../ui/base.css'
import { ReminderScheduler } from '../../features/reminders/ReminderScheduler'
import { Popup } from './Popup'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReminderScheduler />
    <Popup />
  </StrictMode>,
)
