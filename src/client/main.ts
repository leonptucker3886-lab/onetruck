import '@fontsource-variable/space-grotesk/index.css'
import '@fontsource-variable/inter/index.css'
import './style.css'
import { store, type Section } from './store.ts'
import { appView } from './app.ts'
import { marketingView } from './views/marketing.ts'
import { toast } from './ui.ts'

const SECTIONS: Section[] = [
  'dashboard',
  'customers',
  'estimates',
  'invoices',
  'catalog',
  'forms',
  'reports',
  'team',
  'settings',
  'portal',
]

interface Route {
  mode: 'site' | 'demo'
  section: Section
}

function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '')
  if (!hash.startsWith('demo')) return { mode: 'site', section: 'dashboard' }
  const [, raw] = hash.split('/')
  const section = (SECTIONS as string[]).includes(raw ?? '') ? (raw as Section) : 'dashboard'
  return { mode: 'demo', section }
}

const root = document.getElementById('app')
if (!root) throw new Error('Missing #app root')

let lastMode: 'site' | 'demo' | null = null
let lastSection: Section | null = null

function render(force = false): void {
  const route = parseRoute()
  if (!force && lastMode === 'site' && route.mode === 'site') return

  if (route.mode === 'demo') {
    if (route.section !== store.ui.section) {
      store.ui.section = route.section
      store.ui.search = ''
      store.ui.boardTech = ''
      store.ui.customerId = null
      store.ui.estimateId = null
      store.ui.invoiceId = null
    }
    if (!force && lastMode === 'demo' && lastSection === route.section) return
    root!.replaceChildren(appView())
    document.body.classList.add('in-app')
    if (lastSection !== route.section) {
      document.getElementById('view')?.scrollTo({ top: 0 })
      window.scrollTo({ top: 0 })
    }
  } else {
    root!.replaceChildren(marketingView())
    document.body.classList.remove('in-app')
    document.body.classList.remove('rail-open')
  }
  lastMode = route.mode
  lastSection = route.section
}

window.addEventListener('hashchange', () => render())
store.subscribe(() => render(true))

/* Install prompt: the launch page button and Settings both call this. */
interface InstallEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}

let deferredPrompt: InstallEvent | null = null

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  deferredPrompt = event as InstallEvent
})

;(window as unknown as { onetruckInstall?: () => void }).onetruckInstall = () => {
  if (deferredPrompt) {
    void deferredPrompt.prompt()
    deferredPrompt = null
    toast('Install prompt opened')
    return
  }
  toast('Use your browser menu → “Install app” or “Add to Home Screen”', 'warn')
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline caching is a bonus, not a requirement */
    })
  })
}

render(true)
