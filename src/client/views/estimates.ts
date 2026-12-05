import { store } from '../store.ts'
import { api } from '../api.ts'
import { total, uid } from '../seed.ts'
import type { Estimate, ItemKind, Line } from '../types.ts'
import {
  badge,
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
import { custName, custOf, docTotal, estBadge, lineFromItem, totalsBlock, userName } from './common.ts'
import { discountMenu, lineTable, notesBlock, openCustomLine, openItemPicker } from './lines.ts'
import { createInvoiceFromEstimate } from './invoices.ts'

export function nextNumber(prefix: string, docs: { number: string }[]): string {
  const highest = docs.reduce((max, d) => {
    const n = Number(d.number.split('-')[1])
    return Number.isFinite(n) ? Math.max(max, n) : max
  }, 1000)
  return `${prefix}-${highest + 1}`
}

export function createEstimateFor(customerId?: string, jobId?: string): void {
  const s = store.state
  const est: Estimate = {
    id: uid('est'),
    number: nextNumber('EST', s.estimates),
    customerId: customerId ?? s.customers[0]?.id ?? '',
    jobId: jobId ?? null,
    date: todayISO(),
    status: 'draft',
    lines: [],
    discountPct: 0,
    taxPct: s.settings.taxPct,
    notes: '',
    terms: s.settings.invoiceTerms,
    createdBy: s.currentUserId,
  }
  store.update((st) => {
    st.estimates.unshift(est)
  })
  store.setUI({ section: 'estimates', estimateId: est.id })
  toast(`${est.number} started`)
}

function estimateEditor(est: Estimate): HTMLElement {
  const canEdit = store.can('edit.estimates')
  const customer = custOf(est.customerId)
  const customerJobs = store.state.jobs.filter((j) => j.customerId === est.customerId)

  const mutate = (fn: (e: Estimate) => void): void => {
    store.update((s) => {
      const found = s.estimates.find((e) => e.id === est.id)
      if (found) fn(found)
    })
  }

  const addLine = (line: Line, saveToCatalog: boolean): void => {
    mutate((e) => {
      e.lines.push(line)
    })
    if (saveToCatalog) {
      store.update((s) => {
        s.catalog.push({
          id: uid('item'),
          kind: line.kind as ItemKind,
          name: line.name,
          description: line.description,
          price: line.price,
          unit: 'each',
          icon: line.icon,
        })
      })
      toast('Saved to the item list too')
    }
  }

  const statusActions = h(
    'div',
    { class: 'doc-actions' },
    canEdit && est.status === 'draft'
      ? h('button', {
          class: 'btn btn-primary btn-sm',
          type: 'button',
          onclick: () => {
            mutate((e) => { e.status = 'sent' })
            store.update((s) => {
              s.messages.push({
                id: uid('msg'),
                customerId: est.customerId,
                from: 'company',
                author: store.me.name,
                body: `${est.number} is ready for your review — ${money(total(est))} total. You can approve it right from the portal.`,
                at: new Date().toISOString(),
                files: [],
              })
            })
            toast('Sent to the customer portal')
          },
        }, icon('arrow', 15), 'Send to portal')
      : null,
    canEdit && (est.status === 'draft' || est.status === 'sent') && customer?.email
      ? h('button', {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          onclick: async () => {
            try {
              const r = await api<{ emailed?: boolean }>('send-estimate', { body: { estimateId: est.id } })
              mutate((e) => { e.status = 'sent' })
              toast(r.emailed ? 'Estimate emailed' : 'Estimate marked sent — email could not be delivered', r.emailed ? undefined : 'warn')
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Could not email the estimate.', 'warn')
            }
          },
        }, icon('mail', 15), 'Email to customer')
      : null,
    canEdit && est.status === 'sent'
      ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { mutate((e) => { e.status = 'approved'; e.soldBy = e.soldBy ?? store.state.currentUserId }); toast('Marked approved — nice') } }, icon('check', 15), 'Mark approved')
      : null,
    canEdit && est.status === 'sent'
      ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { mutate((e) => { e.status = 'declined' }); toast('Marked declined', 'warn') } }, 'Mark declined')
      : null,
    canEdit && (est.status === 'approved' || est.status === 'sent')
      ? h('button', {
          class: 'btn btn-dark btn-sm',
          type: 'button',
          onclick: () => {
            const invoice = createInvoiceFromEstimate(est)
            if (invoice) toast(`${invoice.number} created from ${est.number}`)
          },
        }, icon('dollar', 15), 'Turn into invoice')
      : null,
    est.status === 'invoiced'
      ? h('a', { class: 'btn btn-ghost btn-sm', href: '#', onclick: (e: Event) => { e.preventDefault(); store.setUI({ section: 'invoices' }) } }, icon('dollar', 15), 'View invoice')
      : null,
  )

  const customerSelect = selectInput(store.state.customers.map((c) => c.name), customer?.name)
  customerSelect.disabled = !canEdit
  customerSelect.addEventListener('change', () => {
    const next = store.state.customers.find((c) => c.name === customerSelect.value)
    if (next) mutate((e) => { e.customerId = next.id; e.jobId = null })
  })

  const jobSelect = selectInput(
    ['No job attached', ...customerJobs.map((j) => `${fmtDay(j.date)} — ${j.title}`)],
    customerJobs.find((j) => j.id === est.jobId) ? `${fmtDay(customerJobs.find((j) => j.id === est.jobId)!.date)} — ${customerJobs.find((j) => j.id === est.jobId)!.title}` : 'No job attached',
  )
  jobSelect.disabled = !canEdit
  jobSelect.addEventListener('change', () => {
    const picked = customerJobs.find((j) => `${fmtDay(j.date)} — ${j.title}` === jobSelect.value)
    mutate((e) => { e.jobId = picked?.id ?? null })
  })

  const dateInput = textInput(est.date, '', 'date')
  dateInput.disabled = !canEdit
  dateInput.addEventListener('change', () => mutate((e) => { e.date = dateInput.value }))

  const termsInput = textInput(est.terms ?? store.state.settings.invoiceTerms, 'Net 14 · 2% monthly after due')
  termsInput.disabled = !canEdit
  termsInput.addEventListener('change', () => mutate((e) => { e.terms = termsInput.value.trim() }))

  const taxInput = textInput(String(est.taxPct), '', 'number')
  taxInput.disabled = !canEdit
  taxInput.classList.add('inline-num')
  taxInput.addEventListener('change', () => mutate((e) => { e.taxPct = Math.max(0, Number(taxInput.value) || 0) }))

  return h(
    'div',
    { class: 'doc-editor' },
    h(
      'div',
      { class: 'doc-top' },
      h(
        'button',
        { class: 'icon-btn', type: 'button', 'aria-label': 'Back to estimates', onclick: () => store.setUI({ estimateId: null }) },
        icon('arrow', 18),
      ),
      h('div', { class: 'doc-title' }, h('h2', null, est.number), estBadge(est.status), h('span', { class: 'muted small' }, canEdit ? 'Editable' : 'Read only')),
      h('div', { class: 'doc-top-right' }, h('span', { class: 'doc-grand' }, money(docTotal(est))), statusActions),
    ),
    h(
      'div',
      { class: 'doc-meta' },
      h('div', null, h('span', { class: 'field-label' }, 'Customer'), customerSelect),
      h('div', null, h('span', { class: 'field-label' }, 'Attach to job'), jobSelect),
      h('div', null, h('span', { class: 'field-label' }, 'Date'), dateInput),
      h('div', null, h('span', { class: 'field-label' }, 'Prepared by'), h('b', { class: 'meta-strong' }, userName(store.state.currentUserId))),
      h('div', { class: 'doc-terms' }, h('span', { class: 'field-label' }, 'Terms'), termsInput),
      customer ? h('div', { class: 'doc-address' }, h('span', { class: 'field-label' }, 'Service address'), h('b', null, customer.address), h('span', { class: 'muted small' }, customer.contact)) : null,
    ),
    lineTable(
      est.lines,
      (fn) => mutate((e) => fn(e.lines)),
      canEdit,
      () => openItemPicker((item, qty) => addLine(lineFromItem(item, qty), false)),
      () => openCustomLine((line, saveToCatalog) => addLine(line, saveToCatalog)),
    ),
    h(
      'div',
      { class: 'doc-bottom' },
      h(
        'div',
        { class: 'doc-bottom-left' },
        notesBlock(est.notes, canEdit, (v) => mutate((e) => { e.notes = v })),
        canEdit ? discountMenu(est.discountPct, (pct) => mutate((e) => { e.discountPct = pct })) : null,
        canEdit ? h('div', { class: 'tax-row' }, h('span', { class: 'field-label' }, 'Tax %'), taxInput) : null,
      ),
      totalsBlock(est),
    ),
  )
}

const FILTERS = ['all', 'draft', 'sent', 'approved', 'invoiced'] as const

export function estimatesView(): HTMLElement {
  const s = store.state
  const selected = store.ui.estimateId ? s.estimates.find((e) => e.id === store.ui.estimateId) : null
  if (selected) return estimateEditor(selected)

  const query = store.ui.search.toLowerCase()
  const visible = s.estimates
    .filter((e) => !query || `${e.number} ${custName(e.customerId)}`.toLowerCase().includes(query))
    .filter((e) => store.ui.search.startsWith('#') ? e.status === store.ui.search.slice(1) : true)

  const pipeline = s.estimates.filter((e) => e.status === 'sent').reduce((t, e) => t + total(e), 0)
  const approved = s.estimates.filter((e) => e.status === 'approved').reduce((t, e) => t + total(e), 0)

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Estimates', `${money(approved)} approved and waiting to be invoiced · ${money(pipeline)} sitting with customers`, [
      store.can('edit.estimates')
        ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => createEstimateFor() }, icon('plus', 16), 'New estimate')
        : null,
    ]),
    h(
      'div',
      { class: 'crm-tabs' },
      searchBox('Search estimate number or customer…', store.ui.search.startsWith('#') ? '' : store.ui.search, (v) => store.setUI({ search: v })),
      h(
        'div',
        { class: 'segmented' },
        ...FILTERS.map((f) =>
          h(
            'button',
            {
              class: `seg${(store.ui.search === `#${f}`) || (f === 'all' && !store.ui.search.startsWith('#')) ? ' is-on' : ''}`,
              type: 'button',
              onclick: () => store.setUI({ search: f === 'all' ? '' : `#${f}` }),
            },
            f === 'all' ? 'All' : f === 'sent' ? 'Waiting' : f[0]!.toUpperCase() + f.slice(1),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'doc-list' },
      ...visible.map((e) =>
        h(
          'button',
          { class: 'doc-row', type: 'button', onclick: () => store.setUI({ estimateId: e.id }) },
          h('div', { class: 'doc-row-id' }, h('b', null, e.number), h('span', null, fmtDay(e.date))),
          h('div', { class: 'doc-row-main' }, h('b', null, custName(e.customerId)), h('span', null, `${e.lines.length} lines · ${e.lines.map((l) => l.name).slice(0, 2).join(', ')}`)),
          h('div', { class: 'doc-row-status' }, estBadge(e.status)),
          h('b', { class: 'doc-row-total' }, money(docTotal(e))),
          icon('arrow', 16),
        ),
      ),
      visible.length ? null : h('p', { class: 'empty-inline' }, 'No estimates here yet.'),
    ),
    h(
      'div',
      { class: 'hint-bar' },
      h('span', { class: 'dot' }),
      'Tip: the discount menu lives at the bottom of every estimate and takes a percentage off the whole ticket.',
    ),
  )
}

export function openEstimatePreview(est: Estimate): void {
  openModal(
    est.number,
    h(
      'div',
      { class: 'preview-doc' },
      h('h3', null, store.state.settings.companyName, badge('Estimate', 'info')),
      h('p', null, custName(est.customerId)),
      ...est.lines.map((l) => h('div', { class: 'preview-line' }, h('span', null, `${l.qty} × ${l.name}`), h('b', null, money(l.qty * l.price)))),
      totalsBlock(est),
    ),
    null,
  )
}
