import { store } from '../store.ts'
import { invoiceBalance, total } from '../seed.ts'
import type { CatalogItem, Estimate, Invoice, JobStatus, Line } from '../types.ts'
import { badge, h, icon, money } from '../ui.ts'

let lineSerial = 0

export const lineFromItem = (item: CatalogItem, qty = 1): Line => ({
  id: `ln_${Date.now().toString(36)}_${lineSerial++}`,
  itemId: item.id,
  kind: item.kind,
  name: item.name,
  description: item.description,
  qty,
  price: item.price,
  icon: item.icon,
  cost: item.cost,
})

export const custName = (id: string): string =>
  store.state.customers.find((c) => c.id === id)?.name ?? 'Unassigned'

export const custOf = (id: string) => store.state.customers.find((c) => c.id === id)

export const userName = (id: string | null): string =>
  id ? store.state.users.find((u) => u.id === id)?.name ?? 'Unassigned' : 'Unassigned'

export const userOf = (id: string | null) => (id ? store.state.users.find((u) => u.id === id) : undefined)

export { pageHead, searchBox } from '../ui.ts'

/** Proofline/Reviewline plan banner: demo label, trial note, or free-plan upgrade prompt. */
export function paidBanner(feature: string): HTMLElement | null {
  const access = store.paidAccess
  if (access.demo) {
    return h(
      'div',
      { class: 'hint-bar' },
      icon('check', 15),
      h('span', null, `${feature} is included free with every paid plan (founders $15/mo billed annually). Try it here in the demo — nothing is sent.`),
    )
  }
  if (!access.allowed) {
    return h(
      'section',
      { class: 'panel upgrade-panel' },
      h('h2', null, `${feature} is included with a paid plan`),
      h(
        'p',
        { class: 'muted small' },
        'Free workspaces can look, but creating and sending needs a subscription. Founders pricing is $15/mo billed annually ($180/yr), locked for life while the account stays active — whole crew included.',
      ),
      h(
        'button',
        { class: 'btn btn-primary', type: 'button', onclick: () => store.setUI({ section: 'settings' }) },
        'See billing in Settings',
      ),
    )
  }
  if (access.trial) {
    return h('div', { class: 'hint-bar' }, icon('clock', 15), h('span', null, `${feature} is on during your trial and stays on with any paid plan.`))
  }
  return null
}

export function statCard(label: string, value: string, foot: string, tone = ''): HTMLElement {
  return h(
    'div',
    { class: `stat ${tone}` },
    h('span', { class: 'stat-label' }, label),
    h('b', { class: 'stat-value' }, value),
    h('span', { class: 'stat-foot' }, foot),
  )
}

export function emptyState(title: string, body: string, action?: HTMLElement): HTMLElement {
  return h('div', { class: 'empty' }, h('h3', null, title), h('p', null, body), action ?? null)
}

const JOB_STATUS: Record<JobStatus, { label: string; tone: string }> = {
  unscheduled: { label: 'Unscheduled', tone: 'warn' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  in_progress: { label: 'On site', tone: 'live' },
  complete: { label: 'Complete', tone: 'ok' },
  invoiced: { label: 'Invoiced', tone: 'muted' },
}

export const jobBadge = (status: JobStatus): HTMLElement => badge(JOB_STATUS[status].label, JOB_STATUS[status].tone)

const EST_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  sent: { label: 'Waiting', tone: 'info' },
  approved: { label: 'Approved', tone: 'ok' },
  declined: { label: 'Declined', tone: 'bad' },
  invoiced: { label: 'Invoiced', tone: 'muted' },
}

export const estBadge = (status: string): HTMLElement => {
  const meta = EST_STATUS[status] ?? { label: status, tone: 'neutral' }
  return badge(meta.label, meta.tone)
}

export const invoiceIsOverdue = (inv: Invoice): boolean =>
  inv.status !== 'paid' && invoiceBalance(inv) > 0 && inv.due < new Date().toISOString().slice(0, 10)

export const invBadge = (inv: Invoice): HTMLElement => {
  if (inv.status === 'paid') return badge('Paid', 'ok')
  if (invoiceIsOverdue(inv)) return badge('Overdue', 'bad')
  if (inv.status === 'partial') return badge('Part paid', 'warn')
  if (inv.status === 'draft') return badge('Draft', 'neutral')
  return badge('Sent', 'info')
}

export const docTotal = (doc: Estimate | Invoice): number => total(doc)

export function totalsBlock(
  doc: { lines: Line[]; discountPct: number; taxPct: number },
  opts: { paid?: number; label?: string } = {},
): HTMLElement {
  const sub = doc.lines.reduce((s, l) => s + l.qty * l.price, 0)
  const disc = sub * (doc.discountPct / 100)
  const tax = (sub - disc) * (doc.taxPct / 100)
  const grand = sub - disc + tax
  const matCost = doc.lines.reduce((s, l) => s + (l.cost ? l.qty * l.cost : 0), 0)
  const matSell = doc.lines.reduce((s, l) => s + (l.cost ? l.qty * l.price : 0), 0)
  const showMargin = matCost > 0 && (!store.isLive || store.meta?.role === 'owner' || store.meta?.role === 'admin')
  return h(
    'div',
    { class: 'totals' },
    h('div', { class: 'totals-row' }, h('span', null, 'Subtotal'), h('b', null, money(sub))),
    doc.discountPct > 0
      ? h('div', { class: 'totals-row discount' }, h('span', null, `Discount ${doc.discountPct}%`), h('b', null, `−${money(disc)}`))
      : null,
    h('div', { class: 'totals-row' }, h('span', null, `Tax ${doc.taxPct}%`), h('b', null, money(tax))),
    opts.paid !== undefined && opts.paid > 0
      ? h('div', { class: 'totals-row' }, h('span', null, 'Paid'), h('b', null, `−${money(opts.paid)}`))
      : null,
    h('div', { class: 'totals-row grand' }, h('span', null, opts.paid ? 'Balance due' : 'Total'), h('b', null, money(opts.paid ? grand - opts.paid : grand))),
    showMargin
      ? h('div', { class: 'totals-row discount' }, h('span', null, 'Materials margin (owner/admin only)'), h('b', null, `${money(matSell - matCost)} on ${money(matCost)} cost`))
      : null,
  )
}

export function miniBarChart(data: { label: string; value: number }[], target?: number): HTMLElement {
  const max = Math.max(...data.map((d) => d.value), target ?? 0, 1)
  return h(
    'div',
    { class: 'bars' },
    ...data.map((d) =>
      h(
        'div',
        { class: 'bar-col', title: `${d.label}: ${money(d.value)}` },
        h('div', { class: 'bar-stack' }, h('div', { class: 'bar-fill', style: `height:${Math.max(2, (d.value / max) * 100)}%` })),
        h('span', { class: 'bar-label' }, d.label),
      ),
    ),
  )
}


export function avatarChip(name: string, color: string, sub?: string): HTMLElement {
  return h(
    'div',
    { class: 'person' },
    h('span', { class: 'avatar', style: `--av:${color};--size:30px` }, name.split(' ').map((p) => p[0]).join('').slice(0, 2)),
    h('div', null, h('b', null, name), sub ? h('span', null, sub) : null),
  )
}
