import { apiRaw } from '../api.ts'
import { store } from '../store.ts'
import { APP_VERSION, checkForUpdate } from '../version.ts'
import type { PaymentMethod } from '../types.ts'
import { badge, field, h, icon, pageHead, textInput, toast } from '../ui.ts'
import { invoiceBalance, total } from '../seed.ts'

const download = (filename: string, content: string, type: string): void => {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const csvEsc = (value: unknown): string => {
  const str = String(value ?? '')
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}

const toCSV = (rows: unknown[][]): string => rows.map((row) => row.map(csvEsc).join(',')).join('\n')


const REQ_LABELS: Record<string, string> = {
  'external_account': 'your bank account',
  'individual.dob.day': 'the owner\'s date of birth',
  'individual.dob.month': 'the owner\'s date of birth',
  'individual.dob.year': 'the owner\'s date of birth',
  'individual.id_number': 'the owner\'s SSN or tax ID',
  'individual.verification.document': 'a photo ID',
  'business_profile.url': 'your business website or description',
  'business_profile.mcc': 'what kind of work you do',
  'tos_acceptance.date': 'accepting Stripe\'s terms',
}
const reqLabel = (code: string): string => REQ_LABELS[code] ?? code.replace(/[._]/g, ' ')

export function settingsView(): HTMLElement {
  const s = store.state
  const company = textInput(s.settings.companyName)
  const tagline = textInput(s.settings.tagline)
  const phone = textInput(s.settings.phone, '', 'tel')
  const email = textInput(s.settings.email, '', 'email')
  const tax = textInput(String(s.settings.taxPct), '', 'number')
  const terms = textInput(s.settings.invoiceTerms, 'Net 14 · 2% monthly after due')
  const netDays = textInput(String(s.settings.netDays), '', 'number')
  const memberCodeInput = textInput('', 'Promo code from joining the group')

  const saveProfile = (): void => {
    store.update((st) => {
      st.settings.companyName = company.value.trim() || 'Ledgerline'
      st.settings.tagline = tagline.value
      st.settings.phone = phone.value
      st.settings.email = email.value
      st.settings.taxPct = Math.max(0, Number(tax.value) || 0)
      st.settings.invoiceTerms = terms.value.trim()
      st.settings.netDays = Math.min(365, Math.max(0, Math.round(Number(netDays.value) || 0)))
    })
    toast('Company profile saved')
  }

  const gates: { id: PaymentMethod; name: string; note: string; icon: string }[] = [
    { id: 'stripe', name: 'Stripe', note: 'Card payments through Stripe Checkout — customers pay from their portal link or in person.', icon: '💳' },
  ]

  const importInput = h('input', { type: 'file', accept: 'application/json', class: 'hidden-input' })
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result))
        if (!parsed || !Array.isArray(parsed.customers)) throw new Error('Not a Ledgerline file')
        store.update((st) => {
          Object.assign(st, parsed)
        })
        toast('Backup restored')
      } catch {
        toast('That file did not read as a Ledgerline backup', 'warn')
      }
    }
    reader.readAsText(file)
  })

  const billing = (store.meta?.billing ?? {}) as Record<string, unknown>
  const billingPlan = String(billing.plan ?? 'free')
  const billingStatus = String(billing.status ?? 'free')
  const billingTrial = (billing.trial ?? null) as { endsAt?: number; active?: boolean } | null
  const freePeriod = billingStatus.startsWith('free_until_') && Date.now() < Math.max(Number(billing.freeUntil || 0), Date.parse('2027-03-01T00:00:00-05:00'))
  const billingUsage = (store.meta?.usage ?? null) as { customers?: number; docsThisMonth?: number } | null
  const freeFive = !freePeriod && billingStatus !== 'active' && (billingUsage?.customers ?? 0) <= 5

  const openBillingUrl = async (action: string, body?: Record<string, unknown>): Promise<void> => {
    try {
      const res = await apiRaw<{ url?: string }>(action, body ? { body } : {})
      if (res.url) window.open(res.url, '_blank')
      else toast('No billing page was returned.', 'warn')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Billing is not available right now.', 'warn')
    }
  }

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Settings', 'Company profile, the payment gate, and your data — which you own and can walk out the door with.', []),
    h(
      'div',
      { class: 'settings-grid' },
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Company profile'), badge('Shows on every document', 'neutral')),
        h(
          'div',
          { class: 'form-grid two' },
          field('Company name', company),
          field('Tagline', tagline),
          field('Phone', phone),
          field('Email', email),
          field('Default tax %', tax),
          field('Default invoice terms', terms, 'Shows on new invoices and estimates; editable on each one'),
          field('Net days (due date)', netDays, 'New invoices are due this many days after the invoice date'),
        ),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: saveProfile }, 'Save profile'),
      ),
      store.isLive
        ? h(
            'section',
            { class: 'panel' },
            h(
              'div',
              { class: 'panel-head' },
              h('h2', null, 'Billing'),
              badge(billingStatus === 'active' ? 'Subscription active' : freePeriod ? 'Free until February 28' : freeFive ? 'Free — up to 5 customers' : 'Payment required', 'neutral'),
            ),
            h('p', { class: 'muted small' }, billingStatus === 'active'
              ? 'Your subscription is active at your locked rate.'
              : freePeriod
                ? 'You are in the free period — no card on file, everything open until February 28, 2027. After that, Ledgerline stays free for up to 5 customers, for life. Past five customers it is $25/month — ask how to save $10 and join the group, members pay $15. Your data stays either way.'
                : freeFive
                  ? 'You are on the free plan — free for up to 5 customers, for life, no card needed. Adding a 6th customer is when the $25/month plan starts ($15 for members).'
                  : 'You have passed 5 customers. Ledgerline is $25/month from here ($15 for members) — subscribe to reopen your workspace. Nothing was deleted.'),
            billingTrial?.active && billingTrial.endsAt
              ? h('p', { class: 'muted small' }, `Trial ends ${new Date(billingTrial.endsAt).toLocaleDateString()}.`)
              : null,
            billingUsage
              ? h('p', { class: 'muted small' }, `${billingUsage.customers ?? 0} customers · ${billingUsage.docsThisMonth ?? 0} documents this month.`)
              : null,
            h(
              'div',
              { class: 'button-stack' },
              billingStatus === 'active'
                ? h(
                    'button',
                    { class: 'btn btn-primary', type: 'button', onclick: () => void openBillingUrl('billing-portal') },
                    'Manage billing',
                  )
                : h(
                    'button',
                    { class: 'btn btn-primary', type: 'button', onclick: () => void openBillingUrl('subscribe', {}) },
                    freePeriod ? 'Subscribe early — $25/month' : 'Subscribe — $25/month',
                  ),
              billingStatus === 'active'
                ? null
                : h('div', { class: 'form-grid' },
                    field('Member promo code', memberCodeInput, 'Ask how to save $10 and join the group — we send the promo when you ask.'),
                    h('button', { class: 'btn', type: 'button', onclick: () => void openBillingUrl('subscribe', { memberCode: memberCodeInput.value.trim() }) }, 'Subscribe as member — $15/month'),
                  ),
            ),
            h('p', { class: 'fine' }, freePeriod
              ? 'No card needed until February 28, 2027 — and none ever if you stay at 5 customers or fewer. Subscribing early starts $25/month right away ($15 for members with promo). Billing runs through Stripe.'
              : '$25/month while your account stays active, paid monthly. Ask how to save $10 and join the group — members pay $15 with the promo we send. Billing runs through Stripe.'),
          )
        : null,

      store.isLive
        ? (() => {
            const conn = store.meta?.stripeConnect
            const goConnect = async (action: string): Promise<void> => {
              try {
                const res = await apiRaw<{ url?: string }>(action, { body: {} })
                if (res.url) window.location.href = res.url
                else toast('Stripe did not return a setup link.', 'warn')
              } catch (e) {
                toast(e instanceof Error ? e.message : 'Card setup is not available right now.', 'warn')
              }
            }
            const due = [...new Set((conn?.requirementsDue ?? []).map(reqLabel))]
            return h(
              'section',
              { class: 'panel' },
              h('div', { class: 'panel-head' }, h('h2', null, 'Get paid by card'), badge(conn?.chargesEnabled ? 'On' : conn?.connected ? 'Almost there' : 'Not set up', conn?.chargesEnabled ? 'ok' : 'neutral')),
              conn?.chargesEnabled
                ? h('p', { class: 'muted small' }, 'Card payments are on. Customers pay from their portal link or in person, and the money goes to your bank in about 2 days. Stripe takes about 2.9% + 30¢; we add nothing on top.')
                : conn?.connected
                  ? h('p', { class: 'muted small' }, due.length ? `Stripe still needs: ${due.join(', ')}.` : 'Stripe is reviewing your details. This usually finishes on its own — check back shortly.')
                  : h('p', { class: 'muted small' }, 'Customers can\'t pay you by card yet. Connect Stripe — about 5 minutes, guided by Stripe. It will ask for your business details and your bank account. No keys, nothing to copy.'),
              h(
                'div',
                { class: 'button-stack' },
                conn?.chargesEnabled
                  ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => void goConnect('connect-dashboard') }, 'Open Stripe dashboard')
                  : conn?.connected
                    ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => void goConnect('connect-refresh') }, 'Finish card setup')
                    : h('button', { class: 'btn btn-primary', type: 'button', onclick: () => void goConnect('connect-start') }, 'Set up card payments'),
              ),
            )
          })()
        : null,
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Payment gate'), h('span', { class: 'muted small' }, 'Turn on what the shop accepts')),
        store.isLive
          ? h(
              'p',
              { class: 'fine' },
              store.meta?.stripeConfigured
                ? 'Stripe connected — card payments go through Stripe.'
                : 'Stripe is not connected on the server yet — card payments are off.',
            )
          : null,
        ...gates.map((gate) =>
          h(
            'label',
            { class: 'gate-row' },
            h('span', { class: 'gate-icon' }, gate.icon),
            h('div', { class: 'gate-main' }, h('b', null, gate.name), h('span', { class: 'muted small' }, gate.note)),
            h('input', {
              type: 'checkbox',
              class: 'switch',
              checked: s.settings.payments[gate.id as 'stripe' | 'paypal' | 'ach'],
              onchange: (e: Event) => {
                const on = (e.target as HTMLInputElement).checked
                store.update((st) => {
                  st.settings.payments[gate.id as 'stripe' | 'paypal' | 'ach'] = on
                })
                toast(`${gate.name} ${on ? 'enabled' : 'hidden'} on invoices`)
              },
            }),
          ),
        ),
        store.isLive
          ? null
          : h('p', { class: 'fine' }, 'Demo mode records payments without charging anyone.'),
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Your data'), badge('No lock-in', 'ok')),
        h(
          'div',
          { class: 'button-stack' },
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => download('ledgerline-backup.json', JSON.stringify(store.state, null, 2), 'application/json'),
            },
            icon('download', 16),
            'Export everything (JSON)',
          ),
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => {
                const rows: unknown[][] = [['name', 'contact', 'phone', 'email', 'address', 'tags', 'notes']]
                for (const c of s.customers) rows.push([c.name, c.contact, c.phone, c.email, c.address, c.tags.join('|'), c.notes])
                download('ledgerline-customers.csv', toCSV(rows), 'text/csv')
              },
            },
            icon('download', 16),
            'Customers (CSV)',
          ),
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => {
                const rows: unknown[][] = [['invoice', 'customer', 'date', 'due', 'status', 'total', 'balance', 'payments']]
                for (const i of s.invoices) rows.push([i.number, s.customers.find((c) => c.id === i.customerId)?.name ?? '', i.date, i.due, i.status, total(i).toFixed(2), invoiceBalance(i).toFixed(2), i.payments.map((p) => `${p.method}:${p.amount}`).join('|')])
                download('ledgerline-invoices.csv', toCSV(rows), 'text/csv')
              },
            },
            icon('download', 16),
            'Invoices (CSV)',
          ),
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => {
                const rows: unknown[][] = [['date', 'customer', 'job', 'tech', 'status', 'hours']]
                for (const j of s.jobs) rows.push([j.date, s.customers.find((c) => c.id === j.customerId)?.name ?? '', j.title, s.users.find((u) => u.id === j.techId)?.name ?? 'Unassigned', j.status, j.hours])
                download('ledgerline-jobs.csv', toCSV(rows), 'text/csv')
              },
            },
            icon('download', 16),
            'Jobs (CSV)',
          ),
          h('label', { class: 'btn btn-ghost' }, icon('download', 16), 'Restore a JSON backup', importInput),
        ),
        h('p', { class: 'fine' }, 'Export is instant and complete — customers, jobs, estimates, invoices, payments, messages and forms. Import the same file into a fresh install and nothing is lost.'),
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'App & offline'), badge('Installable', 'ok')),
        h(
          'div',
          { class: 'app-block' },
          h('p', null, 'Ledgerline installs to a phone home screen and caches the day’s board, customer files and forms. Writes queue on the device and sync when there is signal.'),
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              onclick: () => (window as unknown as { onetruckInstall?: () => void }).onetruckInstall?.(),
            },
            icon('download', 16),
            'Install on this device',
          ),
          h('p', { class: 'fine' }, 'On Android or iOS, this uses the browser’s install prompt. A signed .apk package is the next milestone; this is the same app.'),
          h('p', { class: 'muted small' }, `Version ${APP_VERSION} — this device checks for a newer build automatically and offers to update.`),
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => void checkForUpdate(true),
            },
            icon('download', 16),
            'Check for updates',
          ),
        ),
      ),
      store.isLive
        ? null
        : h(
            'section',
            { class: 'panel danger-zone' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Demo data'), badge('Local only', 'warn')),
            h('p', { class: 'muted small' }, 'This demo stores everything in this browser. Resetting puts the sample chimney shop back the way it started.'),
            h(
              'button',
              {
                class: 'btn btn-ghost',
                type: 'button',
                onclick: () => {
                  store.reset()
                  toast('Demo reset to the sample shop', 'warn')
                },
              },
              icon('trash', 16),
              'Reset demo data',
            ),
          ),
    ),
  )
}
