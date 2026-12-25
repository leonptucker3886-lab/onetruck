import { api } from './api.ts'
import { h, toast } from './ui.ts'

declare const __APP_VERSION__: string

/** Version of the build this device is running (short git commit). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'

let bannerShown = false

function showUpdateBanner(latest: string): void {
  if (bannerShown) return
  bannerShown = true
  const banner = h(
    'div',
    { class: 'update-banner', role: 'status' },
    h('span', null, `A newer version of Ledgerline is available (${latest}). You are on ${APP_VERSION}.`),
    h(
      'button',
      {
        class: 'btn btn-primary btn-sm',
        type: 'button',
        onclick: () => window.location.reload(),
      },
      'Update now',
    ),
    h(
      'button',
      {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        onclick: () => {
          banner.remove()
          bannerShown = false
        },
      },
      'Later',
    ),
  )
  document.body.appendChild(banner)
}

/**
 * Ask the server which build is live. If it differs from the one running
 * here, offer a reload — the installed app otherwise keeps serving the
 * copy it cached. Returns true when an update is available.
 */
export async function checkForUpdate(manual = false): Promise<boolean> {
  try {
    const r = await api<{ version?: string }>('version')
    const latest = String(r.version || '')
    if (latest && latest !== 'dev' && APP_VERSION !== 'dev' && latest !== APP_VERSION) {
      showUpdateBanner(latest)
      return true
    }
    if (manual) toast(`You are on the latest version (${APP_VERSION})`)
    return false
  } catch {
    if (manual) toast('Could not check for updates right now.', 'warn')
    return false
  }
}

/** Check on boot, when the app comes back to the foreground, and every 5 minutes. */
export function startUpdateChecks(): void {
  void checkForUpdate()
  window.setInterval(() => void checkForUpdate(), 5 * 60 * 1000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate()
  })
}
