import { store } from '../store.ts'
import { api } from '../api.ts'
import { invoiceBalance, paidTotal, total, uid } from '../seed.ts'
import { netDaysFromTerms } from '../types.ts'
import type { Estimate, Invoice, PaymentMethod } from '../types.ts'
import {
  badge,
  field,
  fmtDay,
  h,
  icon,
  money,
  openModal,
  pageHead,
  searchBox,
  selectInput,
  textInput,
  toast,
  todayISO,
} from '../ui.ts'
import { addDaysISO } from '../ui.ts'
import { custName, custOf, invBadge, invoiceIsOverdue, lineFromItem, totalsBlock } from './common.ts'
import { discountMenu, lineTable, notesBlock, openCustomLine, openItemPicker } from './lines.ts'
import { nextNumber } from './estimates.ts'
import { maybeAutoReview, requestReview } from './reviews.ts'

const METHOD_LABEL: Record<PaymentMethod, string> = {
  stripe: 'Card · Stripe',
  paypal: 'PayPal',
  ach: 'ACH bank transfer',
  check: 'Check',
  cash: 'Cash',
}

export function createInvoiceFromEstimate(est: Estimate): Invoice | null {
  const s = store.state
  const invoice: Invoice = {
    id: uid('inv'),
    number: nextNumber('INV', s.invoices),
    customerId: est.customerId,
    jobId: est.jobId,
    date: todayISO(),
    due: addDaysISO(todayISO(), netDaysFromTerms(est.terms ?? '') ?? s.settings.netDays),
    terms: est.terms ?? s.settings.invoiceTerms,
    status: 'sent',
    lines: est.lines.map((l) => ({ ...l, id: uid('ln') })),
    discountPct: est.discountPct,
    taxPct: est.taxPct,
    notes: est.notes,
    payments: [],
    createdBy: s.currentUserId,
    soldBy: est.soldBy ?? est.createdBy ?? s.currentUserId,
  }
  store.update((st) => {
    st.invoices.unshift(invoice)
    const found = st.estimates.find((e) => e.id === est.id)
    if (found) found.status = 'invoiced'
    if (est.jobId) {
      const job = st.jobs.find((j) => j.id === est.jobId)
      if (job) job.status = 'invoiced'
    }
    st.messages.push({
      id: uid('msg'),
      customerId: est.customerId,
      from: 'company',
      author: store.me.name,
      body: `${invoice.number} — ${money(total(invoice))} due ${fmtDay(invoice.due)}. Pay by card from the portal.`,
      at: new Date().toISOString(),
      files: [],
    })
  })
  store.setUI({ section: 'invoices', invoiceId: invoice.id })
  return invoice
}

export function openPaymentGate(invoice: Invoice): void {
  const enabled: PaymentMethod[] = []
  if (store.state.settings.payments.stripe) enabled.push('stripe')
  enabled.push('check', 'cash')

  let method: PaymentMethod = enabled[0] ?? 'cash'
  const balance = invoiceBalance(invoice)
  const amount = textInput(balance.toFixed(2), '', 'number')
  const ref = textInput('', 'Check #, transfer ID, or leave blank', 'text')
  const methodList = h('div', { class: 'pay-methods' })
  const detail = h('p', { class: 'pay-detail' }, 'Opens Stripe’s secure checkout so the customer can pay by card.')
  const methodsMeta: Record<PaymentMethod, { label: string; note: string; icon: string }> = {
    stripe: { label: 'Card · Stripe', note: 'Opens Stripe’s secure checkout so the customer can pay by card.', icon: '💳' },
    paypal: { label: 'PayPal', note: '', icon: '🅿️' },
    ach: { label: 'ACH', note: '', icon: '🏦' },
    check: { label: 'Check', note: 'Record it now, deposit it later.', icon: '🧾' },
    cash: { label: 'Cash', note: 'Count it, log it, hand over a receipt.', icon: '💵' },
  }

  const drawMethods = (): void => {
    methodList.replaceChildren(
      ...enabled.map((m) =>
        h(
          'button',
          {
            type: 'button',
            class: `pay-method${method === m ? ' is-on' : ''}`,
            onclick: () => {
              method = m
              drawMethods()
              detail.textContent = methodsMeta[m].note
              if (m === 'ach') {
                ref.placeholder = 'Routing confirmation / transfer ID'
              } else if (m === 'check') {
                ref.placeholder = 'Check number'
              } else {
                ref.placeholder = 'Auto-generated reference'
              }
            },
          },
          h('span', { class: 'pay-icon' }, methodsMeta[m].icon),
          h('b', null, methodsMeta[m].label),
          method === m ? icon('check', 16) : null,
        ),
      ),
    )
  }
  drawMethods()

  let closeModal = (): void => {}

  const take = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: async () => {
        const value = Math.max(0, Number(amount.value) || 0)
        if (!value) {
          toast('Enter an amount', 'warn')
          return
        }
        if (method === 'stripe' && store.isLive) {
          // Real card payment: the server creates a Stripe Checkout session
          // for this amount and we hand the customer over to Stripe. The
          // invoice is marked paid when Stripe confirms on the way back.
          take.disabled = true
          take.textContent = 'Opening Stripe…'
          try {
            const r = await api<{ url: string }>('pay-invoice', { body: { invoiceId: invoice.id, amount: value } })
            if (!r.url) throw new Error('Stripe did not return a checkout link.')
            window.location.href = r.url
          } catch (err) {
            take.disabled = false
            take.textContent = 'Record payment'
            toast(err instanceof Error ? err.message : 'Could not open Stripe checkout.', 'warn')
          }
          return
        }
        const wasPaid = invoice.status === 'paid'
        let nowPaid = false
        store.update((s) => {
          const found = s.invoices.find((i) => i.id === invoice.id)
          if (!found) return
          found.payments.push({
            id: uid('pm'),
            at: new Date().toISOString(),
            amount: value,
            method,
            ref: ref.value.trim() || `${method}_${Math.random().toString(36).slice(2, 8)}`,
            collectedBy: s.currentUserId,
          })
          found.status = invoiceBalance(found) <= 0.01 ? 'paid' : 'partial'
          nowPaid = found.status === 'paid'
        })
        toast(`${money(value)} recorded via ${METHOD_LABEL[method]}`)
        if (nowPaid && !wasPaid) {
          maybeAutoReview(invoice.customerId, 'invoice-paid', { invoiceId: invoice.id, jobId: invoice.jobId })
        }
        closeModal()
      },
    },
    icon('dollar', 16),
    'Record payment',
  )

  const modal = openModal(
    `Take payment · ${invoice.number}`,
    h(
      'div',
      { class: 'pay-gate' },
      h('div', { class: 'pay-balance' }, h('span', { class: 'field-label' }, 'Balance due'), h('b', null, money(balance))),
      methodList,
      detail,
      h('div', { class: 'form-grid two' }, field('Amount', amount), field('Reference', ref)),
      h('p', { class: 'fine' }, store.isLive
        ? 'Card payments run through Stripe — the customer pays on Stripe’s secure page and the invoice closes itself out. Cash and check are recorded here.'
        : 'Demo mode: no live charge is made and no card data is stored.'),
    ),
    h(
      'div',
      { class: 'modal-actions' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'),
      take,
    ),
  )
  closeModal = modal.close
}

function invoiceEditor(invoice: Invoice): HTMLElement {
  const canEdit = store.can('edit.invoices')
  const canPay = store.can('record.payment')
  const customer = custOf(invoice.customerId)
  const balance = invoiceBalance(invoice)
  const job = store.state.jobs.find((j) => j.id === invoice.jobId)

  const mutate = (fn: (i: Invoice) => void): void => {
    store.update((s) => {
      const found = s.invoices.find((i) => i.id === invoice.id)
      if (found) fn(found)
    })
  }

  const addLine = (line: ReturnType<typeof lineFromItem>, saveToCatalog: boolean): void => {
    mutate((i) => { i.lines.push(line) })
    if (saveToCatalog) {
      store.update((s) => {
        s.catalog.push({
          id: uid('item'),
          kind: line.kind,
          name: line.name,
          description: line.description,
          price: line.price,
          unit: 'each',
          icon: line.icon,
        })
      })
    }
  }

  const termsInput = textInput(invoice.terms ?? store.state.settings.invoiceTerms, 'Net 14 · 2% monthly after due')
  termsInput.disabled = !canEdit
  termsInput.addEventListener('change', () =>
    mutate((i) => {
      i.terms = termsInput.value.trim()
      const net = netDaysFromTerms(i.terms)
      if (net !== null && i.date) i.due = addDaysISO(i.date, net)
    }),
  )
  const dateInput = textInput(invoice.date, '', 'date')
  dateInput.disabled = !canEdit
  dateInput.addEventListener('change', () =>
    mutate((i) => {
      i.date = dateInput.value
      const net = netDaysFromTerms(i.terms ?? '') ?? store.state.settings.netDays
      if (i.date) i.due = addDaysISO(i.date, net)
    }),
  )
  const dueInput = textInput(invoice.due, '', 'date')
  dueInput.disabled = !canEdit
  dueInput.addEventListener('change', () => mutate((i) => { i.due = dueInput.value }))
  const taxInput = textInput(String(invoice.taxPct), '', 'number')
  taxInput.classList.add('inline-num')
  taxInput.disabled = !canEdit
  taxInput.addEventListener('change', () => mutate((i) => { i.taxPct = Math.max(0, Number(taxInput.value) || 0) }))

  return h(
    'div',
    { class: 'doc-editor' },
    h(
      'div',
      { class: 'doc-top' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Back to invoices', onclick: () => store.setUI({ invoiceId: null }) }, icon('arrow', 18)),
      h(
        'div',
        { class: 'doc-title' },
        h('h2', null, invoice.number),
        invBadge(invoice),
        invoiceIsOverdue(invoice) ? badge(`${Math.abs(Math.round((new Date(invoice.due).getTime() - Date.now()) / 86400000))} days late`, 'bad') : null,
      ),
      h(
        'div',
        { class: 'doc-top-right' },
        h('div', { class: 'balance-pill' }, h('span', null, balance > 0 ? 'Balance' : 'Settled'), h('b', null, money(balance))),
        canPay && balance > 0
          ? h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => openPaymentGate(invoice) }, icon('dollar', 15), 'Take payment')
          : null,
        canEdit && customer?.email && balance > 0
          ? h('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: async () => {
                try {
                  const r = await api<{ emailed?: boolean }>('send-invoice', { body: { invoiceId: invoice.id } })
                  if (invoice.status === 'draft') mutate((i) => { i.status = 'sent' })
                  toast(r.emailed ? 'Invoice emailed' : 'Invoice marked sent — email could not be delivered', r.emailed ? undefined : 'warn')
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Could not email the invoice.', 'warn')
                }
              },
            }, icon('mail', 15), 'Email invoice')
          : null,
        canEdit && invoice.status === 'draft'
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { mutate((i) => { i.status = 'sent' }); toast('Invoice marked sent') } }, 'Mark sent')
          : null,
        invoice.status === 'paid' && store.can('view.reviews') && customer?.email
          ? h('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: () => void requestReview(invoice.customerId, 'manual', { invoiceId: invoice.id, jobId: invoice.jobId }),
            }, icon('star', 15), 'Request review')
          : null,
      ),
    ),
    h(
      'div',
      { class: 'doc-meta' },
      h('div', null, h('span', { class: 'field-label' }, 'Customer'), h('b', { class: 'meta-strong' }, custName(invoice.customerId)), customer ? h('span', { class: 'muted small' }, customer.address) : null),
      h('div', null, h('span', { class: 'field-label' }, 'Job'), h('b', { class: 'meta-strong' }, job ? job.title : 'Standalone invoice')),
      h('div', null, h('span', { class: 'field-label' }, 'Invoice date'), dateInput),
      h('div', null, h('span', { class: 'field-label' }, 'Due'), dueInput),
      h('div', { class: 'doc-terms' }, h('span', { class: 'field-label' }, 'Terms'), termsInput),
    ),
    lineTable(
      invoice.lines,
      (fn) => mutate((i) => fn(i.lines)),
      canEdit,
      () => openItemPicker((item, qty) => addLine(lineFromItem(item, qty), false)),
      () => openCustomLine((line, save) => addLine(line, save)),
    ),
    h(
      'div',
      { class: 'doc-bottom' },
      h(
        'div',
        { class: 'doc-bottom-left' },
        notesBlock(invoice.notes, canEdit, (v) => mutate((i) => { i.notes = v })),
        canEdit ? discountMenu(invoice.discountPct, (pct) => mutate((i) => { i.discountPct = pct })) : null,
        canEdit ? h('div', { class: 'tax-row' }, h('span', { class: 'field-label' }, 'Tax %'), taxInput) : null,
      ),
      totalsBlock(invoice, { paid: paidTotal(invoice) }),
    ),
    h(
      'section',
      { class: 'payments-panel' },
      h('div', { class: 'panel-head' }, h('h3', null, 'Payment history'), badge(`${invoice.payments.length} records`, 'neutral')),
      invoice.payments.length
        ? h(
            'div',
            { class: 'payment-list' },
            ...invoice.payments.map((p) =>
              h(
                'div',
                { class: 'payment-row' },
                h('span', { class: 'pay-icon' }, p.method === 'stripe' ? '💳' : p.method === 'paypal' ? '🅿️' : p.method === 'ach' ? '🏦' : p.method === 'check' ? '🧾' : '💵'),
                h('div', null, h('b', null, METHOD_LABEL[p.method]), h('span', { class: 'muted small' }, `${new Date(p.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${p.ref}`)),
                h('b', null, money(p.amount)),
              ),
            ),
          )
        : h('p', { class: 'muted small' }, 'No payments recorded yet.'),
    ),
  )
}

export function newInvoice(): void {
  if (!store.state.customers.length) {
    toast('Add a customer first', 'warn')
    return
  }
  const customers = store.state.customers
  const pick = selectInput(customers.map((c) => c.name))
  let closeModal = (): void => {}
  const go = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        const customer = customers.find((c) => c.name === pick.value)
        if (!customer) return
        const invoice: Invoice = {
          id: uid('inv'),
          number: nextNumber('INV', store.state.invoices),
          customerId: customer.id,
          jobId: null,
          date: todayISO(),
          due: addDaysISO(todayISO(), store.state.settings.netDays),
          terms: store.state.settings.invoiceTerms,
          status: 'draft',
          lines: [],
          discountPct: 0,
          taxPct: store.state.settings.taxPct,
          notes: '',
          payments: [],
          createdBy: store.state.currentUserId,
        }
        store.update((s) => {
          s.invoices.unshift(invoice)
        })
        store.setUI({ invoiceId: invoice.id })
        closeModal()
      },
    },
    'Create invoice',
  )
  const modal = openModal('New invoice', h('div', { class: 'form-grid' }, field('Bill to', pick)), h('div', { class: 'modal-actions' }, go))
  closeModal = modal.close
}

export function invoicesView(): HTMLElement {
  const s = store.state
  const selected = store.ui.invoiceId ? s.invoices.find((i) => i.id === store.ui.invoiceId) : null
  if (selected) return invoiceEditor(selected)

  const query = store.ui.search.toLowerCase()
  const visible = s.invoices.filter((i) => !query || `${i.number} ${custName(i.customerId)}`.toLowerCase().includes(query))
  const owed = s.invoices.reduce((t, i) => t + invoiceBalance(i), 0)
  const overdue = s.invoices.filter(invoiceIsOverdue)
  const paidThisMonth = s.invoices
    .flatMap((i) => i.payments)
    .filter((p) => p.at.slice(0, 7) === todayISO().slice(0, 7))
    .reduce((t, p) => t + p.amount, 0)

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Invoices', `${money(owed)} outstanding · ${money(paidThisMonth)} collected this month · ${overdue.length} past due`, [
      store.can('edit.invoices')
        ? h('button', { class: 'btn btn-primary', type: 'button', onclick: newInvoice }, icon('plus', 16), 'New invoice')
        : null,
    ]),
    h(
      'div',
      { class: 'crm-tabs' },
      searchBox('Search invoice or customer…', store.ui.search, (v) => store.setUI({ search: v })),
      h(
        'div',
        { class: 'pay-gate-strip' },
        ...(['stripe'] as const).map((m) =>
          h(
            'span',
            { class: `gate-chip${s.settings.payments[m] ? ' is-on' : ''}` },
            '💳',
            'Stripe',
            s.settings.payments[m] ? icon('check', 13) : badge('off', 'muted'),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'doc-list' },
      ...visible.map((i) =>
        h(
          'button',
          { class: 'doc-row', type: 'button', onclick: () => store.setUI({ invoiceId: i.id }) },
          h('div', { class: 'doc-row-id' }, h('b', null, i.number), h('span', null, `due ${fmtDay(i.due)}`)),
          h('div', { class: 'doc-row-main' }, h('b', null, custName(i.customerId)), h('span', null, `${i.lines.length} lines · ${money(paidTotal(i))} paid`)),
          h('div', { class: 'doc-row-status' }, invBadge(i)),
          h('b', { class: 'doc-row-total' }, money(invoiceBalance(i))),
          icon('arrow', 16),
        ),
      ),
      visible.length ? null : h('p', { class: 'empty-inline' }, 'No invoices yet. Turn an approved estimate into one.'),
    ),
  )
}
