import { store } from '../store.ts'
import { invoiceBalance, total } from '../seed.ts'
import type { CatalogItem } from '../types.ts'
import { avatar, badge, fmtDay, h, icon, money, money0, todayISO } from '../ui.ts'
import { custName, invoiceIsOverdue, miniBarChart, pageHead, statCard } from './common.ts'

let techFrom = ''
let techTo = ''

function techReportPanel(): HTMLElement | null {
  const s = store.state
  const role = store.meta?.role ?? (store.isLive ? '' : 'owner')
  if (store.isLive && role !== 'owner' && role !== 'admin') return null
  const inRange = (d: string) => (!techFrom || d >= techFrom) && (!techTo || d <= techTo)
  const jobTech = (jobId: string | null) => s.jobs.find((j) => j.id === jobId)?.techId ?? null
  const rows = s.users.map((u) => {
    const jobs = s.jobs.filter((j) => j.techId === u.id && inRange(j.date))
    const done = jobs.filter((j) => j.status === 'complete' || j.status === 'invoiced').length
    const soldEst = s.estimates.filter((e) => (e.status === 'approved' || e.status === 'invoiced') && inRange(e.date) && (e.soldBy ?? e.createdBy ?? jobTech(e.jobId)) === u.id)
    const invs = s.invoices.filter((i) => inRange(i.date) && (i.soldBy ?? i.createdBy ?? jobTech(i.jobId)) === u.id)
    const collected = s.invoices.flatMap((i) => i.payments.filter((p) => inRange(p.at.slice(0, 10)) && (p.collectedBy ?? i.soldBy ?? i.createdBy ?? jobTech(i.jobId)) === u.id)).reduce((t, p) => t + p.amount, 0)
    return { u, assigned: jobs.length, done, soldCount: soldEst.length, sold: soldEst.reduce((t, e) => t + total(e), 0), billed: invs.reduce((t, i) => t + total(i), 0), collected }
  }).filter((r) => r.assigned || r.soldCount || r.billed || r.collected)
  const dateInput = (label: string, val: string, set: (v: string) => void) => {
    const input = h('input', { type: 'date', value: val, class: 'input', onchange: () => { set(input.value); store.emit() } }) as HTMLInputElement
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input)
  }
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Per-technician production'), badge('Owner / admin', 'neutral')),
    h('p', { class: 'muted small' }, 'Who sold what, who ran what, who collected what. Sales credit the estimate seller, then its creator, then the job tech.'),
    h('div', { class: 'form-grid' }, dateInput('From', techFrom, (v) => { techFrom = v }), dateInput('To', techTo, (v) => { techTo = v })),
    rows.length ? h('div', { class: 'table tech-table' },
      h('div', { class: 'table-row simple tech-row tech-head' }, h('b', null, 'Technician'), h('span', { class: 'muted small tech-stats' }, 'Jobs done/assigned · Sold · Billed · Collected')),
      ...rows.map((r) => h('div', { class: 'table-row simple tech-row' },
        h('div', { class: 'cell-person' }, avatar(r.u.name, r.u.color, 30), h('b', null, r.u.name)),
        h('span', { class: 'muted small tech-stats' }, `${r.done}/${r.assigned} jobs · ${r.soldCount} sold ${money0(r.sold)} · billed ${money0(r.billed)} · collected ${money0(r.collected)}`),
      )),
    ) : h('p', { class: 'muted small' }, 'No production in this range yet.'),
  )
}

export function reportsView(): HTMLElement {
  const s = store.state
  const today = todayISO()
  const approved = s.estimates.filter((e) => e.status === 'approved' || e.status === 'invoiced')
  const sold = approved.reduce((t, e) => t + total(e), 0)
  const collected = s.invoices.flatMap((i) => i.payments).reduce((t, p) => t + p.amount, 0)
  const ar = s.invoices.reduce((t, i) => t + invoiceBalance(i), 0)
  const decided = s.estimates.filter((e) => ['approved', 'declined', 'invoiced'].includes(e.status))
  const closeRate = decided.length ? Math.round((decided.filter((e) => e.status !== 'declined').length / decided.length) * 100) : 0
  const jobsDone = s.jobs.filter((j) => j.status === 'complete' || j.status === 'invoiced').length
  const avgTicket = approved.length ? sold / approved.length : 0

  const months: { label: string; value: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date()
    d.setMonth(d.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const value =
      s.invoices.flatMap((inv) => inv.payments).filter((p) => p.at.slice(0, 7) === key).reduce((t, p) => t + p.amount, 0) +
      approved.filter((e) => e.date.slice(0, 7) === key).reduce((t, e) => t + total(e), 0) * 0.25
    months.push({ label: d.toLocaleString('en-US', { month: 'short' }), value: Math.round(value) })
  }

  const kindTotals = new Map<string, number>()
  for (const doc of [...approved, ...s.invoices]) {
    for (const line of doc.lines) {
      kindTotals.set(line.kind, (kindTotals.get(line.kind) ?? 0) + line.qty * line.price)
    }
  }
  const kindSum = [...kindTotals.values()].reduce((a, b) => a + b, 0) || 1

  const itemLookup = new Map<string, CatalogItem>(s.catalog.map((c) => [c.id, c]))
  const itemTotals = new Map<string, { name: string; icon: string; qty: number; value: number }>()
  for (const doc of [...approved, ...s.invoices]) {
    for (const line of doc.lines) {
      const key = line.itemId ?? line.name
      const prev = itemTotals.get(key) ?? { name: itemLookup.get(line.itemId ?? '')?.name ?? line.name, icon: line.icon, qty: 0, value: 0 }
      itemTotals.set(key, { ...prev, qty: prev.qty + line.qty, value: prev.value + line.qty * line.price })
    }
  }
  const topItems = [...itemTotals.values()].sort((a, b) => b.value - a.value).slice(0, 6)

  const techs = s.users.filter((u) => u.tech || s.jobs.some((j) => j.techId === u.id))
  const aging = { current: 0, late30: 0, late60: 0, older: 0 }
  for (const inv of s.invoices) {
    const bal = invoiceBalance(inv)
    if (bal <= 0) continue
    const daysLate = Math.floor((new Date(today).getTime() - new Date(inv.due).getTime()) / 86400000)
    if (daysLate <= 0) aging.current += bal
    else if (daysLate <= 30) aging.late30 += bal
    else if (daysLate <= 60) aging.late60 += bal
    else aging.older += bal
  }

  const topCustomers = s.customers
    .map((c) => ({ name: c.name, value: s.invoices.filter((i) => i.customerId === c.id).reduce((t, i) => t + total(i), 0) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5)

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Reports', `Books as of ${fmtDay(today)}. Every number below comes from the same jobs, estimates and invoices the crew touches.`, [
      h('button', {
        class: 'btn btn-ghost',
        type: 'button',
        onclick: () => {
          const rows = [['metric', 'value'], ['sold', String(sold)], ['collected', String(collected)], ['outstanding', String(ar)], ['close_rate', `${closeRate}%`], ['jobs_complete', String(jobsDone)], ['avg_ticket', String(Math.round(avgTicket))]]
          const csv = rows.map((r) => r.join(',')).join('\n')
          const blob = new Blob([csv], { type: 'text/csv' })
          const url = URL.createObjectURL(blob)
          const a = h('a', { href: url, download: 'ledgerline-report.csv' })
          a.click()
          URL.revokeObjectURL(url)
        },
      }, icon('download', 15), 'Export report'),
    ]),
    h(
      'div',
      { class: 'stats four' },
      statCard('Work sold', money0(sold), `${approved.length} approved tickets`, 'accent'),
      statCard('Collected', money0(collected), `${money0(ar)} still out`, ''),
      statCard('Close rate', `${closeRate}%`, `${decided.length} estimates decided`, ''),
      statCard('Average ticket', money0(avgTicket), `${jobsDone} jobs closed`, ''),
    ),
    techReportPanel(),
    h(
      'div',
      { class: 'dash-grid' },
      h(
        'div',
        { class: 'stack' },
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Money in, last six months'), h('span', { class: 'muted small' }, 'Payments + sold work')),
          miniBarChart(months),
        ),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Where the money came from'), badge('By category', 'neutral')),
          h(
            'div',
            { class: 'mix' },
            ...['service', 'product', 'warranty'].map((kind) => {
              const value = kindTotals.get(kind) ?? 0
              const pct = Math.round((value / kindSum) * 100)
              return h(
                'div',
                { class: 'mix-row' },
                h('span', { class: `mix-dot kind-${kind}` }),
                h('div', { class: 'mix-main' }, h('b', null, kind === 'service' ? 'Services' : kind === 'product' ? 'Products' : 'Warranties'), h('span', { class: 'muted small' }, `${pct}% of billed`)),
                h('div', { class: 'mix-bar' }, h('i', { style: `width:${pct}%;`, class: `kind-${kind}` })),
                h('b', null, money0(value)),
              )
            }),
          ),
        ),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Best sellers'), h('span', { class: 'muted small' }, 'Across estimates and invoices')),
          h(
            'div',
            { class: 'table' },
            ...topItems.map((item) =>
              h(
                'div',
                { class: 'table-row simple' },
                h('div', { class: 'cell-person' }, h('span', { class: 'mini-thumb' }, item.icon), h('b', null, item.name)),
                h('span', { class: 'muted small' }, `${item.qty} sold`),
                h('b', null, money0(item.value)),
              ),
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'stack' },
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Accounts receivable'), badge(`${money(ar)} out`, ar > 0 ? 'warn' : 'ok')),
          h(
            'div',
            { class: 'aging' },
            ...[
              ['Current', aging.current, 'ok'],
              ['1–30 days', aging.late30, 'warn'],
              ['31–60 days', aging.late60, 'warn'],
              ['60+ days', aging.older, 'bad'],
            ].map(([label, value, tone]) =>
              h('div', { class: `aging-row tone-${tone}` }, h('span', null, String(label)), h('b', null, money(Number(value)))),
            ),
          ),
          h(
            'div',
            { class: 'aging-foot' },
            s.invoices.filter(invoiceIsOverdue).length
              ? h('span', { class: 'muted small' }, `${s.invoices.filter(invoiceIsOverdue).length} invoices past due — chase these first`)
              : h('span', { class: 'muted small' }, 'Nothing past due. Nice.'),
          ),
        ),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Crew production'), h('span', { class: 'muted small' }, 'All time')),
          h(
            'div',
            { class: 'crew' },
            ...techs.map((tech) => {
              const jobs = s.jobs.filter((j) => j.techId === tech.id)
              const done = jobs.filter((j) => j.status === 'complete' || j.status === 'invoiced').length
              const hours = jobs.reduce((t, j) => t + j.hours, 0)
              const pct = jobs.length ? Math.round((done / jobs.length) * 100) : 0
              return h(
                'div',
                { class: 'crew-row' },
                avatar(tech.name, tech.color, 30),
                h('div', { class: 'crew-main' }, h('b', null, tech.name), h('span', { class: 'muted small' }, `${done}/${jobs.length} closed · ${hours}h`)),
                h('div', { class: 'crew-bar' }, h('i', { style: `width:${pct}%` })),
                h('b', { class: 'crew-hours' }, `${pct}%`),
              )
            }),
          ),
        ),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Top accounts'), h('span', { class: 'muted small' }, 'Lifetime billed')),
          h(
            'div',
            { class: 'table' },
            ...topCustomers.map((c) =>
              h('div', { class: 'table-row simple' }, h('b', null, c.name), h('span', { class: 'muted small' }, custName(s.customers.find((x) => x.name === c.name)?.id ?? '')), h('b', null, money0(c.value))),
            ),
          ),
        ),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Collected vs. still out')),
          h(
            'div',
            { class: 'split-stat' },
            h('div', null, h('span', { class: 'field-label' }, 'Collected'), h('b', null, money(Math.round(collected)))),
            h('div', null, h('span', { class: 'field-label' }, 'Unpaid'), h('b', null, money(Math.round(ar)))),
          ),
          h('p', { class: 'muted small' }, 'Payments recorded across all methods, including checks and cash.'),
        ),
      ),
    ),
  )
}
