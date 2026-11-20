import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/noto-sans-thaana/thaana-400.css'
import '@fontsource/noto-sans-thaana/thaana-700.css'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './auth.tsx'
import { UiTextProvider } from './ui/i18n.tsx'
import { applyLook, loadLook, watchDevice } from './ui/look.ts'

// The person's fonts and colours (src/ui/look.ts), before the first paint.
applyLook(loadLook())
watchDevice(loadLook)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiTextProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </UiTextProvider>
  </StrictMode>,
)
