import { toast } from './ui.ts'

/**
 * Typed API client for the Ledgerline backend + the offline outbox.
 * Ported from Ledgerline's index.html (_apiRaw / llQueue / llFlush / api).
 * Adaptations: toast('err') -> toast('warn') (OT toast has no 'err' kind);
 * the #ll-offline banner gets inline styles here (Ledgerline's stylesheet
 * supplied them; OneTruck has no such CSS).
 */

export interface ApiOpts {
  method?: string
  kind?: string
  id?: string
  t?: string
  body?: unknown
}

export async function apiRaw<T = unknown>(action: string, opts: ApiOpts = {}): Promise<T> {
  const qs = new URLSearchParams({ a: action })
  if (opts.kind) qs.set('kind', opts.kind)
  if (opts.id) qs.set('id', opts.id)
  if (opts.t) qs.set('t', opts.t)
  const res = await fetch('/api?' + qs.toString(), {
    method: opts.body ? 'POST' : opts.method ?? 'GET',
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  const data = await res.json().catch(() => ({} as Record<string, unknown>))
  if (!res.ok) {
    const e = new Error((data as { error?: string }).error || 'Something went wrong') as Error & {
      contact?: unknown
    }
    if ((data as { contact?: unknown }).contact) e.contact = (data as { contact?: unknown }).contact
    throw e
  }
  return data as T
}

/* ---------------- offline: cache reads, queue writes, auto-upload ---------------- */
const QUEUEABLE: Record<string, number> = { save: 1, del: 1, 'complete-job': 1, schedule: 1, savesettings: 1 }
const SKEY = 'll-state-cache'
const QKEY = 'll-outbox'

const llOnline = (): boolean => navigator.onLine !== false
const llIsNetErr = (e: unknown): boolean =>
  !llOnline() || (e instanceof TypeError) || (e !== null && typeof e === 'object' && (e as { name?: string }).name === 'TypeError')

export function llCachedState<T = unknown>(): T | null {
  try {
    const r = JSON.parse(localStorage.getItem(SKEY) || 'null') as { state?: T } | null
    return r && r.state ? r.state : null
  } catch {
    return null
  }
}

export interface OutboxItem {
  a: string
  o: ApiOpts
  ref: string
  at: number
}

export function llOutbox(): OutboxItem[] {
  try {
    return (JSON.parse(localStorage.getItem(QKEY) || '[]') as OutboxItem[]) || []
  } catch {
    return []
  }
}

export function llSetOutbox(q: OutboxItem[]): void {
  try {
    localStorage.setItem(QKEY, JSON.stringify(q))
  } catch {
    /* storage may be full or blocked */
  }
  llPaintSync()
}

function llRef(): string {
  return 'of' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

export function llPaintSync(): void {
  const n = llOutbox().length
  const off = !llOnline()
  let el = document.getElementById('ll-offline')
  if (!off && !n) {
    if (el) el.remove()
    return
  }
  if (!el) {
    el = document.createElement('div')
    el.id = 'll-offline'
    el.style.cssText =
      'position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;background:#3b2d12;color:#ffe7c2;border:1px solid #a3822a;border-radius:12px;padding:12px 14px;font:13.5px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.4)'
    document.body.appendChild(el)
  }
  el.textContent = off
    ? 'Offline. Showing saved data' + (n ? ' · ' + n + ' change' + (n > 1 ? 's' : '') + ' to upload' : '')
    : n + ' change' + (n > 1 ? 's' : '') + ' waiting to upload'
}

function llQueue(action: string, o: ApiOpts): { ok: boolean; queued: boolean; ref: string; id?: string } {
  const q = llOutbox()
  const ref = llRef()
  q.push({ a: action, o, ref, at: Date.now() })
  llSetOutbox(q)
  try {
    toast('Saved on this phone. It will upload when you are back online.', 'ok')
  } catch {
    /* toast unavailable */
  }
  const body = o.body as { id?: string } | undefined
  return { ok: true, queued: true, ref, id: body?.id }
}

let llFlushing = false

export async function llFlush(): Promise<void> {
  if (llFlushing) return
  llFlushing = true
  let sent = 0
  try {
    while (llOutbox().length) {
      const item = llOutbox()[0]!
      try {
        await apiRaw(item.a, item.o)
      } catch (e) {
        if (llIsNetErr(e)) break
        try {
          toast('One offline change was rejected and skipped.', 'warn')
        } catch {
          /* toast unavailable */
        }
      }
      const rest = llOutbox()
      rest.shift()
      llSetOutbox(rest)
      sent++
    }
    if (sent) {
      try {
        toast(sent + ' offline change' + (sent > 1 ? 's' : '') + ' uploaded.', 'ok')
      } catch {
        /* toast unavailable */
      }
      try {
        const fresh = await apiRaw<unknown>('state')
        localStorage.setItem(SKEY, JSON.stringify({ at: Date.now(), state: fresh }))
      } catch {
        /* state refresh failed; the queue is still empty */
      }
      const ae = document.activeElement
      const typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)
      if (!typing) setTimeout(() => location.reload(), 700)
      else {
        try {
          toast('Uploaded. Refresh to see them.', 'ok')
        } catch {
          /* toast unavailable */
        }
      }
    }
  } finally {
    llFlushing = false
    llPaintSync()
  }
}

export async function api<T = unknown>(action: string, opts: ApiOpts = {}): Promise<T> {
  const o = opts || {}
  if (action === 'state') {
    try {
      const d = await apiRaw<T>(action, o)
      try {
        localStorage.setItem(SKEY, JSON.stringify({ at: Date.now(), state: d }))
      } catch {
        /* cache write failed */
      }
      if (!llOutbox().length) llPaintSync()
      return d
    } catch (e) {
      const c = llCachedState<T>()
      if (c && !llOnline()) {
        llPaintSync()
        return c
      }
      throw e
    }
  }
  if (QUEUEABLE[action]) {
    if (!llOnline()) return llQueue(action, o) as T
    try {
      return await apiRaw<T>(action, o)
    } catch (e) {
      if (llIsNetErr(e)) return llQueue(action, o) as T
      throw e
    }
  }
  if (!llOnline()) throw new Error("You're offline. That action needs a connection.")
  return apiRaw<T>(action, o)
}

export function llInit(): void {
  llPaintSync()
  if (llOutbox().length && llOnline()) void llFlush()
  window.addEventListener('online', () => {
    llPaintSync()
    void llFlush()
  })
  window.addEventListener('offline', llPaintSync)
}

/* ---------------- auth wrappers ---------------- */

export interface LoginResponse {
  ok: boolean
  tenantId: string
  freePeriod?: boolean
  freeUntil?: number | null
  role?: string
  demo?: boolean
  user?: { id: string; name: string; email: string; role: string }
}

export function apiLogin(email: string, password: string): Promise<LoginResponse> {
  return apiRaw<LoginResponse>('login', { body: { email, password } })
}

export function apiSignup(businessName: string, email: string, password: string): Promise<LoginResponse> {
  let src = ''
  try {
    const qs = new URLSearchParams(location.search)
    src = qs.get('src') || qs.get('utm_source') || localStorage.getItem('ll_src') || ''
    if (src) localStorage.setItem('ll_src', src)
  } catch { /* private mode */ }
  return apiRaw<LoginResponse>('signup', { body: { businessName, email, password, src } })
}

export function apiRequestReset(email: string): Promise<{ ok: boolean }> {
  return apiRaw<{ ok: boolean }>('request-reset', { body: { email } })
}

export function apiResetPassword(token: string, password: string): Promise<{ ok: boolean }> {
  return apiRaw<{ ok: boolean }>('reset-password', { body: { token, password } })
}

export function apiLogout(): Promise<{ ok: boolean }> {
  return apiRaw<{ ok: boolean }>('logout')
}

export function apiSubscribe(): Promise<{ url?: string }> {
  return apiRaw<{ url?: string }>('subscribe', { body: {} })
}

export function apiState<T = unknown>(): Promise<T> {
  return api<T>('state')
}
