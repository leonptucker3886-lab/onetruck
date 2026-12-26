import { apiLogin, apiRequestReset, apiResetPassword, apiSignup, apiSubscribe } from '../api.ts'
import { store } from '../store.ts'
import { field, h, textInput, toast } from '../ui.ts'

export type AuthMode = 'login' | 'signup' | 'forgot' | 'reset'

function shell(title: string, sub: string, body: HTMLElement, footer: HTMLElement): HTMLElement {
  return h(
    'div',
    { style: 'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg,#f4f1e9)' },
    h(
      'div',
      { class: 'card', style: 'width:100%;max-width:420px;padding:28px' },
      h('h1', { style: 'font-size:22px;margin:0 0 6px' }, title),
      h('p', { style: 'margin:0 0 18px;color:var(--muted,#6d7276);font-size:13.5px' }, sub),
      body,
      h('div', { style: 'margin-top:18px;display:flex;gap:10px;flex-wrap:wrap' }, footer),
    ),
  )
}

function linkBtn(text: string, href: string): HTMLAnchorElement {
  return h('a', { class: 'btn btn-ghost', href }, text)
}

function errBox(msg: string): HTMLElement {
  return h(
    'div',
    { style: 'background:#fdecec;border:1px solid #e8b4b4;color:#8a2c2c;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:12px' },
    msg,
  )
}

function showErr(host: HTMLElement, msg: string): void {
  const old = host.querySelector('[data-err]')
  old?.remove()
  const box = errBox(msg)
  box.setAttribute('data-err', '1')
  host.prepend(box)
}

async function goLiveAfterAuth(user: { id: string } | null | undefined): Promise<void> {
  try {
    await store.enterLive(user ?? null)
    location.hash = '#/app/dashboard'
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Could not load your business.', 'warn')
    location.hash = '#/login'
  }
}

export function authView(mode: AuthMode): HTMLElement {
  if (mode === 'signup') return signupView()
  if (mode === 'forgot') return forgotView()
  if (mode === 'reset') return resetView()
  return loginView()
}

function loginView(): HTMLElement {
  const email = textInput('', 'you@yourshop.com', 'email')
  const pw = textInput('', 'Your password', 'password')
  const form = h(
    'div',
    null,
    field('Email', email),
    h('div', { style: 'height:12px' }),
    field('Password', pw),
    h('div', { style: 'height:16px' }),
    h(
      'button',
      {
        class: 'btn btn-primary',
        style: 'width:100%;justify-content:center',
        onclick: async () => {
          const e = email.value.trim().toLowerCase()
          const p = pw.value
          if (!e || !p) {
            showErr(form, 'Enter your email and password.')
            return
          }
          try {
            const res = await apiLogin(e, p)
            await goLiveAfterAuth(res.user)
          } catch (err) {
            showErr(form, err instanceof Error ? err.message : 'Sign in failed.')
          }
        },
      },
      'Sign in',
    ),
  )
  return shell(
    'Sign in',
    'Your jobs, customers and invoices, live from your shop.',
    form,
    h('div', null, linkBtn('Create an account', '#/signup'), ' ', linkBtn('Forgot password?', '#/forgot'), ' ', linkBtn('Back to the site', '#/')),
  )
}

// Everything free through February 28, 2027, then free up to 5 customers for life — Leon, 2026-12-25.
// The server decides for real (signup response freePeriod); this only picks copy.
const FREE_UNTIL_MS = Date.parse('2027-03-01T00:00:00-05:00')
const freePeriodCopy = (): boolean => Date.now() < FREE_UNTIL_MS

function signupView(): HTMLElement {
  const biz = textInput('', 'Your shop name')
  const email = textInput('', 'you@yourshop.com', 'email')
  const pw = textInput('', 'At least 8 characters', 'password')
  const form = h(
    'div',
    null,
    field('Business name', biz),
    h('div', { style: 'height:12px' }),
    field('Email', email),
    h('div', { style: 'height:12px' }),
    field('Password', pw, 'At least 8 characters.'),
    h('div', { style: 'height:16px' }),
    h(
      'button',
      {
        class: 'btn btn-primary',
        style: 'width:100%;justify-content:center',
        onclick: async () => {
          const b = biz.value.trim()
          const e = email.value.trim().toLowerCase()
          const p = pw.value
          if (!b || !e || !p) {
            showErr(form, 'Fill in your business name, email and password.')
            return
          }
          if (p.length < 8) {
            showErr(form, 'Password must be at least 8 characters.')
            return
          }
          try {
            const signed = await apiSignup(b, e, p)
            if (signed.freePeriod) {
              // Free — no card, workspace opens now.
              await goLiveAfterAuth(null)
              return
            }
            // Fallback only: server opens every signup free (full-free period, then free up to 5 customers).
            const sub = await apiSubscribe()
            if (sub.url) {
              location.href = sub.url
              return
            }
            await goLiveAfterAuth(null)
          } catch (err) {
            showErr(form, err instanceof Error ? err.message : 'Sign up failed.')
          }
        },
      },
      freePeriodCopy() ? 'Create account — free until February 28' : 'Create account — free up to 5 customers',
    ),
  )
  return shell(
    freePeriodCopy() ? 'Start Ledgerline — free until February 28' : 'Start Ledgerline — free up to 5 customers',
    freePeriodCopy()
      ? 'Free until February 28, 2027 — no card needed. Whole crew, unlimited customers, built for small crews. After that it stays free for up to 5 customers, for life; past five, $25/month — ask how to save $10 and join the group, members pay $15.'
      : 'Free for up to 5 customers, for life — no card needed. Whole crew included. Past five customers, $25/month ($15 for members).',
    form,
    h('div', null, linkBtn('Already have an account? Sign in', '#/login'), ' ', linkBtn('Back to the site', '#/')),
  )
}

function forgotView(): HTMLElement {
  const email = textInput('', 'you@yourshop.com', 'email')
  const form = h(
    'div',
    null,
    field('Email', email),
    h('div', { style: 'height:16px' }),
    h(
      'button',
      {
        class: 'btn btn-primary',
        style: 'width:100%;justify-content:center',
        onclick: async () => {
          const e = email.value.trim().toLowerCase()
          if (!e) {
            showErr(form, 'Enter the email you signed up with.')
            return
          }
          try {
            await apiRequestReset(e)
            toast('If that email has an account, a reset link is on its way.', 'ok')
            location.hash = '#/login'
          } catch (err) {
            showErr(form, err instanceof Error ? err.message : 'Could not send the reset email.')
          }
        },
      },
      'Send reset link',
    ),
  )
  return shell(
    'Forgot your password?',
    "We'll email you a link to set a new one.",
    form,
    h('div', null, linkBtn('Back to sign in', '#/login')),
  )
}

function resetView(): HTMLElement {
  const token = new URLSearchParams(location.search).get('t') ?? ''
  const pw = textInput('', 'At least 8 characters', 'password')
  const pw2 = textInput('', 'Repeat the new password', 'password')
  const form = h(
    'div',
    null,
    token ? null : errBox('This reset link is missing its token. Ask for a new reset email.'),
    field('New password', pw, 'At least 8 characters.'),
    h('div', { style: 'height:12px' }),
    field('Confirm new password', pw2),
    h('div', { style: 'height:16px' }),
    h(
      'button',
      {
        class: 'btn btn-primary',
        style: 'width:100%;justify-content:center',
        disabled: !token,
        onclick: async () => {
          const p = pw.value
          if (p.length < 8) {
            showErr(form, 'Password must be at least 8 characters.')
            return
          }
          if (p !== pw2.value) {
            showErr(form, 'The two passwords do not match.')
            return
          }
          try {
            await apiResetPassword(token, p)
            toast('Password set. Sign in with it now.', 'ok')
            location.hash = '#/login'
          } catch (err) {
            showErr(form, err instanceof Error ? err.message : 'Could not reset the password.')
          }
        },
      },
      'Set new password',
    ),
  )
  return shell(
    'Set a new password',
    'Pick a new password for your account.',
    form,
    h('div', null, linkBtn('Back to sign in', '#/login')),
  )
}
