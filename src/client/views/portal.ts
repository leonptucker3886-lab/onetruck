import { store } from '../store.ts'
import { invoiceBalance, paidTotal, total, uid } from '../seed.ts'
import type { Invoice } from '../types.ts'
import {
  badge,
  dayLabel,
  fmtDay,
  fromNow,
  h,
  icon,
  money,
  openModal,
  selectInput,
  textarea,
  timeLabel,
  toast,
} from '../ui.ts'
import { estBadge, invBadge } from './common.ts'
import { openFormFill } from './forms.ts'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'estimates', label: 'Estimates' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'messages', label: 'Messages & files' },
  { id: 'forms', label: 'Forms' },
]

function payModal(invoice: Invoice): void {
  const balance = invoiceBalance(invoice)
  const enabled: { id: 'stripe' | 'paypal' | 'ach'; label: string; icon: string }[] = []
  if (store.state.settings.payments.stripe) enabled.push({ id: 'stripe', label: 'Card', icon: '💳' })
  if (store.state.settings.payments.paypal) enabled.push({ id: 'paypal', label: 'PayPal', icon: '🅿️' })
  if (store.state.settings.payments.ach) enabled.push({ id: 'ach', label: 'Bank transfer (ACH)', icon: '🏦' })
  let method = enabled[0]?.id ?? 'stripe'
  const list = h('div', { class: 'pay-methods' })
  const draw = (): void => {
    list.replaceChildren(
      ...enabled.map((m) =>
        h(
          'button',
          {
            type: 'button',
            class: `pay-method${method === m.id ? ' is-on' : ''}`,
            onclick: () => { method = m.id; draw() },
          },
          h('span', { class: 'pay-icon' }, m.icon),
          h('b', null, m.label),
          method === m.id ? icon('check', 16) : null,
        ),
      ),
    )
  }
  draw()
  let closeModal = (): void => {}
  const pay = h(
    'button',
    {
      class: 'btn btn-primary btn-lg',
      type: 'button',
      onclick: () => {
        store.update((s) => {
          const found = s.invoices.find((i) => i.id === invoice.id)
          if (!found) return
          found.payments.push({ id: uid('pm'), at: new Date().toISOString(), amount: balance, method, ref: `portal_${Math.random().toString(36).slice(2, 8)}` })
          found.status = 'paid'
        })
        closeModal()
        toast(`${money(balance)} paid — receipt is in your email`)
      },
    },
    `Pay ${money(balance)}`,
  )
  const modal = openModal(
    'Pay your bill',
    h(
      'div',
      { class: 'pay-gate' },
      h('div', { class: 'pay-balance' }, h('span', { class: 'field-label' }, `Invoice ${invoice.number}`), h('b', null, money(balance))),
      list,
      h('p', { class: 'fine' }, 'Demo mode — nothing is charged. Live payments run through the shop’s Stripe, PayPal and ACH accounts.'),
    ),
    h('div', { class: 'modal-actions' }, pay),
  )
  closeModal = modal.close
}

function thread(customerId: string, contact: string): HTMLElement {
  const messages = store.state.messages.filter((m) => m.customerId === customerId).sort((a, b) => a.at.localeCompare(b.at))
  const composer = textarea('', 'Ask a question, send a photo, flag a problem…')
  const fileInput = h('input', { type: 'file', multiple: 'multiple', class: 'hidden-input' })
  const fileLabel = h('span', { class: 'muted small' }, 'Attach a photo or file')
  fileInput.addEventListener('change', () => {
    const names = Array.from(fileInput.files ?? []).map((f) => f.name)
    fileLabel.textContent = names.join(', ') || 'Attach a photo or file'
  })
  return h(
    'div',
    { class: 'thread portal-thread' },
    ...messages.map((m) =>
      h(
        'div',
        { class: `bubble ${m.from === 'customer' ? 'from-company' : 'from-customer'}` },
        h('div', { class: 'bubble-head' }, h('b', null, m.author), h('span', null, fromNow(m.at))),
        h('p', null, m.body),
        m.files.length ? h('div', { class: 'bubble-files' }, ...m.files.map((f) => h('span', { class: 'file-chip' }, icon('doc', 13), f))) : null,
      ),
    ),
    h(
      'div',
      { class: 'composer' },
      composer,
      h(
        'div',
        { class: 'composer-foot' },
        h('label', { class: 'text-link' }, fileInput, icon('plus', 14), fileLabel),
        h(
          'button',
          {
            class: 'btn btn-primary btn-sm',
            type: 'button',
            onclick: () => {
              if (!composer.value.trim()) return
              store.update((s) => {
                s.messages.push({
                  id: uid('msg'),
                  customerId,
                  from: 'customer',
                  author: contact,
                  body: composer.value.trim(),
                  at: new Date().toISOString(),
                  files: Array.from(fileInput.files ?? []).map((f) => f.name),
                })
              })
              toast('Sent to the office')
            },
          },
          'Send',
        ),
      ),
    ),
  )
}

export function portalView(): HTMLElement {
  const s = store.state
  const customer = s.customers.find((c) => c.id === s.portalCustomerId) ?? s.customers[0]
  if (!customer) {
    return h('div', { class: 'portal-empty' }, h('h2', null, 'No customer to show'), h('a', { class: 'btn btn-primary', href: '#/demo' }, 'Back to the shop'))
  }
  const tab = store.ui.portalTab
  const jobs = s.jobs.filter((j) => j.customerId === customer.id)
  const estimates = s.estimates.filter((e) => e.customerId === customer.id && e.status !== 'draft')
  const invoices = s.invoices.filter((i) => i.customerId === customer.id && i.status !== 'draft')
  const balance = invoices.reduce((t, i) => t + invoiceBalance(i), 0)
  const next = jobs
    .filter((j) => j.date >= new Date().toISOString().slice(0, 10) && j.status !== 'invoiced')
    .sort((a, b) => a.date.localeCompare(b.date))[0]

  const switcher = selectInput(s.customers.map((c) => c.name), customer.name)
  switcher.addEventListener('change', () => {
    const picked = s.customers.find((c) => c.name === switcher.value)
    if (!picked) return
    store.update((st) => {
      st.portalCustomerId = picked.id
    })
    store.setUI({ portalTab: 'overview' })
  })

  return h(
    'div',
    { class: 'portal' },
    h(
      'header',
      { class: 'portal-nav' },
      h(
        'div',
        { class: 'brand' },
        h('span', { class: 'brand-tile' }, '1T'),
        h('span', { class: 'brand-text' }, h('b', null, s.settings.companyName), h('small', null, 'Customer portal')),
      ),
      h(
        'div',
        { class: 'portal-nav-right' },
        h('label', { class: 'portal-switch' }, h('span', { class: 'field-label' }, 'Demo: viewing as'), switcher),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/demo' }, icon('arrow', 15), 'Back to the shop'),
      ),
    ),
    h(
      'div',
      { class: 'portal-body' },
      h(
        'section',
        { class: 'portal-hero' },
        h(
          'div',
          null,
          h('span', { class: 'eyebrow' }, 'Your account'),
          h('h1', null, `Hi ${customer.contact.split(' ')[0]}.`),
          h('p', null, `${customer.address} · ${customer.phone}`),
        ),
        h(
          'div',
          { class: 'portal-hero-cards' },
          next
            ? h(
                'div',
                { class: 'ph-card' },
                h('span', { class: 'field-label' }, 'Next visit'),
                h('b', null, `${dayLabel(next.date)} · ${timeLabel(next.start, next.hours)}`),
                h('span', null, next.title),
              )
            : h('div', { class: 'ph-card' }, h('span', { class: 'field-label' }, 'Next visit'), h('b', null, 'Nothing booked'), h('span', null, 'Call us to schedule')),
          h(
            'div',
            { class: `ph-card${balance > 0 ? ' has-balance' : ''}` },
            h('span', { class: 'field-label' }, 'Balance'),
            h('b', null, money(balance)),
            balance > 0 ? h('button', { class: 'text-link', type: 'button', onclick: () => store.setUI({ portalTab: 'invoices' }) }, 'Pay now', icon('arrow', 13)) : h('span', null, 'You are all settled'),
          ),
        ),
      ),
      h(
        'nav',
        { class: 'portal-tabs' },
        ...TABS.map((t) =>
          h(
            'button',
            { type: 'button', class: `portal-tab${tab === t.id ? ' is-on' : ''}`, onclick: () => store.setUI({ portalTab: t.id }) },
            t.label,
            t.id === 'messages' ? h('span', { class: 'seg-count' }, String(s.messages.filter((m) => m.customerId === customer.id && m.from === 'company').length)) : null,
            t.id === 'estimates' ? h('span', { class: 'seg-count' }, String(estimates.filter((e) => e.status === 'sent').length)) : null,
          ),
        ),
      ),
      tab === 'overview'
        ? h(
            'div',
            { class: 'portal-panel two' },
            h(
              'section',
              { class: 'panel' },
              h('div', { class: 'panel-head' }, h('h2', null, 'Your service history'), badge(`${jobs.length} visits`, 'neutral')),
              jobs.length
                ? h(
                    'div',
                    { class: 'mini-list' },
                    ...jobs.map((j) =>
                      h(
                        'div',
                        { class: 'mini-item static' },
                        h('span', { class: 'mini-thumb' }, '🧹'),
                        h('div', { class: 'mini-item-main' }, h('b', null, j.title), h('span', null, `${fmtDay(j.date)} · ${timeLabel(j.start, j.hours)}`)),
                        badge(j.status === 'invoiced' || j.status === 'complete' ? 'Done' : 'Booked', j.status === 'invoiced' || j.status === 'complete' ? 'ok' : 'info'),
                      ),
                    ),
                  )
                : h('p', { class: 'muted small' }, 'No visits yet.'),
            ),
            h(
              'section',
              { class: 'panel' },
              h('div', { class: 'panel-head' }, h('h2', null, 'Anything we should know?'), badge('Two-way', 'info')),
              h('p', { class: 'muted small' }, 'Ask a question, send a photo of the fireplace, or flag a problem. It lands in the office queue and the crew sees it on the job.'),
              h(
                'div',
                { class: 'quick-grid' },
                h('button', { class: 'quick-btn', type: 'button', onclick: () => store.setUI({ portalTab: 'messages' }) }, '💬', 'Send a message'),
                h('button', { class: 'quick-btn', type: 'button', onclick: () => store.setUI({ portalTab: 'messages' }) }, '📷', 'Upload a photo'),
                h('button', { class: 'quick-btn', type: 'button', onclick: () => store.setUI({ portalTab: 'estimates' }) }, '🧾', 'Review an estimate'),
                h('button', { class: 'quick-btn', type: 'button', onclick: () => store.setUI({ portalTab: 'invoices' }) }, '💵', 'Pay a bill'),
              ),
              h('p', { class: 'fine' }, 'The office can reply here, send photos back, and attach the invoice or the inspection report.'),
            ),
          )
        : tab === 'estimates'
          ? h(
              'section',
              { class: 'portal-panel' },
              estimates.length
                ? h(
                    'div',
                    { class: 'portal-cards' },
                    ...estimates.map((est) =>
                      h(
                        'article',
                        { class: 'portal-card' },
                        h('div', { class: 'pc-head' }, h('div', null, h('b', null, est.number), h('span', { class: 'muted small' }, fmtDay(est.date))), estBadge(est.status)),
                        h(
                          'div',
                          { class: 'pc-lines' },
                          ...est.lines.map((l) =>
                            h('div', { class: 'pc-line' }, h('span', { class: 'mini-thumb' }, l.icon), h('div', null, h('b', null, l.name), h('span', { class: 'muted small' }, l.description)), h('span', { class: 'muted small' }, `× ${l.qty}`), h('b', null, money(l.qty * l.price))),
                          ),
                        ),
                        est.notes ? h('p', { class: 'pc-notes' }, est.notes) : null,
                        h(
                          'div',
                          { class: 'pc-foot' },
                          h('b', { class: 'pc-total' }, money(total(est))),
                          est.status === 'sent'
                            ? h(
                                'div',
                                { class: 'pc-actions' },
                                h(
                                  'button',
                                  {
                                    class: 'btn btn-ghost btn-sm',
                                    type: 'button',
                                    onclick: () => {
                                      store.update((st) => {
                                        const found = st.estimates.find((x) => x.id === est.id)
                                        if (found) found.status = 'declined'
                                      })
                                      toast('Declined — the office will call you', 'warn')
                                    },
                                  },
                                  'Not now',
                                ),
                                h(
                                  'button',
                                  {
                                    class: 'btn btn-primary btn-sm',
                                    type: 'button',
                                    onclick: () => {
                                      store.update((st) => {
                                        const found = st.estimates.find((x) => x.id === est.id)
                                        if (found) found.status = 'approved'
                                        st.messages.push({
                                          id: uid('msg'),
                                          customerId: customer.id,
                                          from: 'customer',
                                          author: customer.contact,
                                          body: `I approve ${est.number} at ${money(total(est))}. Go ahead and schedule it.`,
                                          at: new Date().toISOString(),
                                          files: [],
                                        })
                                      })
                                      toast('Approved — you are on the schedule')
                                    },
                                  },
                                  'Approve & schedule',
                                ),
                              )
                            : est.status === 'approved'
                              ? h('span', { class: 'badge badge-ok' }, 'Approved — we will call to schedule')
                              : h('span', { class: 'muted small' }, 'Invoiced'),
                        ),
                      ),
                    ),
                  )
                : h('section', { class: 'panel' }, h('p', { class: 'empty-inline' }, 'No estimates on your account right now.')),
            )
          : tab === 'invoices'
            ? h(
                'section',
                { class: 'portal-panel' },
                invoices.length
                  ? h(
                      'div',
                      { class: 'portal-cards' },
                      ...invoices.map((inv) =>
                        h(
                          'article',
                          { class: 'portal-card' },
                          h('div', { class: 'pc-head' }, h('div', null, h('b', null, inv.number), h('span', { class: 'muted small' }, `Due ${fmtDay(inv.due)}`)), invBadge(inv)),
                          h(
                            'div',
                            { class: 'pc-lines' },
                            ...inv.lines.map((l) =>
                              h('div', { class: 'pc-line' }, h('span', { class: 'mini-thumb' }, l.icon), h('div', null, h('b', null, l.name), h('span', { class: 'muted small' }, l.description)), h('b', null, money(l.qty * l.price))),
                            ),
                          ),
                          h(
                            'div',
                            { class: 'pc-foot' },
                            h('div', null, h('span', { class: 'field-label' }, 'Balance'), h('b', { class: 'pc-total' }, money(invoiceBalance(inv))), h('span', { class: 'muted small' }, `${money(paidTotal(inv))} already paid`)),
                            invoiceBalance(inv) > 0 ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => payModal(inv) }, 'Pay now', icon('arrow', 15)) : badge('Paid in full', 'ok'),
                          ),
                        ),
                      ),
                    )
                  : h('section', { class: 'panel' }, h('p', { class: 'empty-inline' }, 'No invoices on your account right now.')),
              )
            : tab === 'messages'
              ? h(
                  'section',
                  { class: 'portal-panel' },
                  h('div', { class: 'panel-head' }, h('h2', null, 'Messages with the office'), h('span', { class: 'muted small' }, `${s.settings.phone} · ${s.settings.email}`)),
                  thread(customer.id, customer.contact),
                )
              : h(
                  'section',
                  { class: 'portal-panel' },
                  h('p', { class: 'muted small' }, 'Forms the office needs from you — safety checks, sign-offs, and the sweep close-out.'),
                  h(
                    'div',
                    { class: 'portal-cards' },
                    ...s.forms.map((tpl) =>
                      h(
                        'article',
                        { class: 'portal-card compact' },
                        h('div', { class: 'pc-head' }, h('div', null, h('b', null, tpl.name), h('span', { class: 'muted small' }, `${tpl.fields.length} fields`)), h('span', { class: 'form-icon' }, '📋')),
                        h('p', { class: 'muted small' }, tpl.description),
                        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openFormFill(tpl, jobs[0]?.id) }, 'Open form', icon('arrow', 14)),
                      ),
                    ),
                  ),
                ),
      h(
        'footer',
        { class: 'portal-foot' },
        h('span', null, `${s.settings.companyName} · ${s.settings.phone} · ${s.settings.email}`),
        h('span', { class: 'muted small' }, 'Powered by OneTruck · Leonlink presents'),
      ),
    ),
  )
}
