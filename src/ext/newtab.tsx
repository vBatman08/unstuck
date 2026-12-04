// Entry of the extension's new tab page. Mirrors src/main.tsx without the PWA install capture
// (there is no install prompt inside an extension).
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../ui/tokens.css'
import '../ui/base.css'
import App from '../App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
