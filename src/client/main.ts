import '@fontsource-variable/space-grotesk/index.css'
import '@fontsource-variable/inter/index.css'
import './style.css'
import { store, type Section } from './store.ts'
import { api, llInit } from './api.ts'
import { appView } from './app.ts'
import { marketingView } from './views/marketing.ts'
import { authView, type AuthMode } from './views/auth.ts'
import { renderCustomerPortal } from './views/customer-portal.ts'
import { startUpdateChecks } from './version.ts'
import { toast } from './ui.ts'

// Funnel source capture: ?src= / utm_source from the founders page,
// persisted so signup can attribute the workspace to its channel.
try {
  const qs = new URLSearchParams(location.search)
  const src = qs.get('src') || qs.get('utm_source')
  if (src) localStorage.setItem('ll_src', src.slice(0, 60))
} catch { /* private mode */ }

const SECTIONS: Section[] = [
  'dashboard',
  'customers',
  'estimates',
  'invoices',
  'catalog',
  'forms',
  'proof',
  'reviews',
  'reports',
  'team',
  'settings',
  'portal',
]

interface Route {
  mode: 'site' | 'demo' | 'app' | 'auth'
  section: Section
  authMode?: AuthMode
}

function parseRoute(): Route {
  // The server's emailed reset link lands on /login?reset=1&t=... — route it
  // to the reset form even without a hash.
  const qs = new URLSearchParams(location.search)
  if (qs.get('reset') === '1' && qs.get('t')) return { mode: 'auth', section: 'dashboard', authMode: 'reset' }

  const hash = window.location.hash.replace(/^#\/?/, '')
  const [first, raw] = hash.split('/')
  if (first === 'login') return { mode: 'auth', section: 'dashboard', authMode: 'login' }
  if (first === 'signup') return { mode: 'auth', section: 'dashboard', authMode: 'signup' }
  if (first === 'forgot') return { mode: 'auth', section: 'dashboard', authMode: 'forgot' }
  if (first === 'reset') return { mode: 'auth', section: 'dashboard', authMode: 'reset' }
  if (first === 'app' || first === 'demo') {
    const section = (SECTIONS as string[]).includes(raw ?? '') ? (raw as Section) : 'dashboard'
    return { mode: first, section }
  }
  return { mode: 'site', section: 'dashboard' }
}

const root = document.getElementById('app')
if (!root) throw new Error('Missing #app root')

let lastMode: 'site' | 'demo' | 'app' | 'auth' | null = null
let lastSection: Section | null = null
let liveProbed = false

/* Explicit demo clicks (marketing buttons) set a session flag so a signed-in
   user can still preview the demo on purpose. Installed-app launches from
   old shortcuts land on #/demo with no flag — those go to the real app. */
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest?.('a[href^="#/demo"]')
  if (a) { try { sessionStorage.setItem('ll_explicit_demo', '1') } catch { /* private mode */ } }
})

async function render(force = false): Promise<void> {
  const route = parseRoute()
  if (!force && lastMode === 'site' && route.mode === 'site') return

  if (route.mode === 'auth') {
    root!.replaceChildren(authView(route.authMode ?? 'login'))
    document.body.classList.remove('in-app')
    document.body.classList.remove('rail-open')
    lastMode = 'auth'
    lastSection = null
    return
  }

  if (route.mode === 'app' && store.mode !== 'live') {
    try {
      await store.enterLive()
    } catch {
      location.hash = '#/login'
      return
    }
  }

  /* Signed-in users never land in demo/marketing by accident: old installed
     shortcuts launch #/demo (pre-fix start_url baked in at install time).
     Probe the live session once; success routes to the real dashboard. */
  if ((route.mode === 'demo' || route.mode === 'site') && store.mode !== 'live' && !liveProbed) {
    liveProbed = true
    let explicitDemo = false
    try { explicitDemo = sessionStorage.getItem('ll_explicit_demo') === '1' } catch { /* private mode */ }
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    let knownUser = false
    try { knownUser = !!localStorage.getItem('ll-user-id') } catch { /* private mode */ }
    if (!explicitDemo && (standalone || knownUser || route.mode === 'demo')) {
      try {
        await store.enterLive()
        location.hash = '#/app/dashboard'
        return
      } catch { /* signed out: demo/marketing as intended */ }
    }
  }

  if (route.mode === 'demo' || route.mode === 'app') {
    if (route.section !== store.ui.section) {
      store.ui.section = route.section
      store.ui.search = ''
      store.ui.boardTech = ''
      store.ui.customerId = null
      store.ui.estimateId = null
      store.ui.invoiceId = null
    }
    if (!force && lastMode === route.mode && lastSection === route.section) return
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

window.addEventListener('hashchange', () => void render())
store.subscribe(() => void render(true))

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
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
      // Ask for a fresh service worker whenever the app returns to the
      // foreground, so a new deploy is never trapped behind a stale SW.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined)
      })
    }).catch(() => {
      /* offline caching is a bonus, not a requirement */
    })
  })
}

llInit()
startUpdateChecks()

// Customer portal links land on /p/<token> (rewritten to this shell).
const portalMatch = location.pathname.match(/^\/p\/([A-Za-z0-9_-]+)\/?$/)
if (portalMatch) {
  void renderCustomerPortal(root, portalMatch[1])
} else {
  // Returning from Stripe Checkout after taking a card payment in the shop:
  // confirm the session with the server (marks the invoice paid), then land
  // back on Invoices with fresh state.
  const qs = new URLSearchParams(location.search)
  if (qs.get('session_id')) {
    const sessionId = qs.get('session_id') as string
    history.replaceState(null, '', location.pathname)
    void (async () => {
      try {
        await api('stripe-confirm', { body: { session_id: sessionId } })
        toast('Card payment confirmed')
      } catch {
        toast('Could not confirm that payment yet — check the invoice in a minute.', 'warn')
      }
      location.hash = '#/app/invoices'
      void render(true)
    })()
  } else if (qs.get('connect')) {
    // Returning from Stripe Connect onboarding: refresh status, land in Settings.
    history.replaceState(null, '', location.pathname)
    void (async () => {
      try {
        const st = await api<{ chargesEnabled?: boolean; connected?: boolean }>('connect-status', { body: {} })
        toast(st.chargesEnabled ? 'Card payments are on — money goes to your bank.' : st.connected ? 'Almost there — Stripe still needs a thing or two. See Settings.' : 'Card setup not finished yet.')
      } catch {
        toast('Could not check card setup status yet.', 'warn')
      }
      location.hash = '#/app/settings'
      void render(true)
    })()
  } else if (qs.get('canceled')) {
    history.replaceState(null, '', location.pathname)
    toast('Checkout canceled — no charge was made.', 'warn')
    location.hash = '#/app/invoices'
    void render(true)
  } else {
    void render(true)
  }
}
