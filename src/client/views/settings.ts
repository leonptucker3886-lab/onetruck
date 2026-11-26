import { store } from '../store.ts'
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

export function settingsView(): HTMLElement {
  const s = store.state
  const company = textInput(s.settings.companyName)
  const tagline = textInput(s.settings.tagline)
  const phone = textInput(s.settings.phone, '', 'tel')
  const email = textInput(s.settings.email, '', 'email')
  const tax = textInput(String(s.settings.taxPct), '', 'number')

  const saveProfile = (): void => {
    store.update((st) => {
      st.settings.companyName = company.value.trim() || 'OneTruck'
      st.settings.tagline = tagline.value
      st.settings.phone = phone.value
      st.settings.email = email.value
      st.settings.taxPct = Math.max(0, Number(tax.value) || 0)
    })
    toast('Company profile saved')
  }

  const gates: { id: PaymentMethod; name: string; note: string; icon: string }[] = [
    { id: 'stripe', name: 'Stripe', note: 'Cards, tap-to-pay, Apple Pay. Connects with your own Stripe account.', icon: '💳' },
    { id: 'paypal', name: 'PayPal', note: 'For the customer who will not put a card in a form.', icon: '🅿️' },
    { id: 'ach', name: 'ACH bank transfer', note: 'Best rate for commercial accounts on net 30. Add Plaid or Stripe Financial Connections at launch.', icon: '🏦' },
  ]

  const importInput = h('input', { type: 'file', accept: 'application/json', class: 'hidden-input' })
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result))
        if (!parsed || !Array.isArray(parsed.customers)) throw new Error('Not a OneTruck file')
        store.update((st) => {
          Object.assign(st, parsed)
        })
        toast('Backup restored')
      } catch {
        toast('That file did not read as a OneTruck backup', 'warn')
      }
    }
    reader.readAsText(file)
  })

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
        ),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: saveProfile }, 'Save profile'),
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Payment gate'), h('span', { class: 'muted small' }, 'Turn on what the shop accepts')),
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
        h('p', { class: 'fine' }, 'Demo mode records payments without charging anyone. Live keys go in the hosting secrets, never in this file.'),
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
              onclick: () => download('onetruck-backup.json', JSON.stringify(store.state, null, 2), 'application/json'),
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
                download('onetruck-customers.csv', toCSV(rows), 'text/csv')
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
                download('onetruck-invoices.csv', toCSV(rows), 'text/csv')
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
                download('onetruck-jobs.csv', toCSV(rows), 'text/csv')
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
          h('p', null, 'OneTruck installs to a phone home screen and caches the day’s board, customer files and forms. Writes queue on the device and sync when there is signal.'),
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
        ),
      ),
      h(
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
