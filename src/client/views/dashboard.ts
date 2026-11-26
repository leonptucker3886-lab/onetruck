import { store } from '../store.ts'
import { invoiceBalance, paidTotal, total } from '../seed.ts'
import type { Invoice, Job } from '../types.ts'
import {
  addDaysISO,
  avatar,
  dayLabel,
  fmtDay,
  h,
  icon,
  money,
  money0,
  timeLabel,
  todayISO,
} from '../ui.ts'
import {
  custOf,
  jobBadge,
  miniBarChart,
  pageHead,
  statCard,
  invoiceIsOverdue,
  userName,
  userOf,
} from './common.ts'
import { openJobEditor, openJobSheet } from './jobs.ts'
import { createEstimateFor } from './estimates.ts'

const monthKey = (iso: string): string => iso.slice(0, 7)

function soldValue(): number {
  const s = store.state
  const est = s.estimates.filter((e) => e.status === 'approved' || e.status === 'invoiced')
  return est.reduce((sum, e) => sum + total(e), 0)
}

function jobRow(job: Job, compact = false): HTMLElement {
  const customer = custOf(job.customerId)
  const tech = userOf(job.techId)
  const done = job.checklist.filter((c) => c.done).length
  return h(
    'button',
    { type: 'button', class: `job-row${compact ? ' compact' : ''}`, onclick: () => openJobSheet(job.id) },
    h('div', { class: 'job-time' }, h('b', null, dayLabel(job.date)), h('span', null, timeLabel(job.start, job.hours))),
    h(
      'div',
      { class: 'job-main' },
      h('b', null, job.title),
      h('span', null, customer ? `${customer.name} · ${customer.address.split(',')[0]}` : 'No customer'),
    ),
    h(
      'div',
      { class: 'job-meta' },
      jobBadge(job.status),
      tech ? avatar(tech.name, tech.color, 26) : h('span', { class: 'badge badge-warn' }, 'Unassigned'),
      job.checklist.length ? h('span', { class: 'job-progress' }, `${done}/${job.checklist.length}`) : null,
    ),
  )
}

function attentionList(): HTMLElement {
  const s = store.state
  const items: HTMLElement[] = []
  const today = todayISO()
  const overdue = s.invoices.filter(invoiceIsOverdue)
  const waiting = s.estimates.filter((e) => e.status === 'sent')
  const unbooked = s.jobs.filter((j) => j.status === 'unscheduled')
  const portalUnread = s.messages.filter((m) => m.from === 'customer')

  if (overdue.length) {
    items.push(
      h(
        'button',
        { class: 'attention-item tone-bad', onclick: () => store.setUI({ section: 'invoices' }) },
        h('b', null, `${overdue.length} invoice${overdue.length > 1 ? 's' : ''} past due`),
        h('span', null, `${money(overdue.reduce((t, i) => t + invoiceBalance(i), 0))} outstanding`),
        icon('arrow', 16),
      ),
    )
  }
  if (waiting.length) {
    items.push(
      h(
        'button',
        { class: 'attention-item tone-info', onclick: () => store.setUI({ section: 'estimates' }) },
        h('b', null, `${waiting.length} estimate${waiting.length > 1 ? 's' : ''} waiting on a yes`),
        h('span', null, `${money(waiting.reduce((t, e) => t + total(e), 0))} in play`),
        icon('arrow', 16),
      ),
    )
  }
  if (unbooked.length) {
    items.push(
      h(
        'button',
        { class: 'attention-item tone-warn', onclick: () => store.setUI({ section: 'customers', crmTab: 'board' }) },
        h('b', null, `${unbooked.length} job${unbooked.length > 1 ? 's' : ''} without a slot`),
        h('span', null, 'Needs a date before the phone rings again'),
        icon('arrow', 16),
      ),
    )
  }
  if (portalUnread.length) {
    items.push(
      h(
        'button',
        { class: 'attention-item tone-neutral', onclick: () => store.setUI({ section: 'customers', crmTab: 'inbox' }) },
        h('b', null, `${portalUnread.length} portal message${portalUnread.length > 1 ? 's' : ''}`),
        h('span', null, 'Customer waiting on a reply'),
        icon('arrow', 16),
      ),
    )
  }
  if (!items.length) {
    items.push(h('div', { class: 'attention-item tone-ok' }, h('b', null, 'Nothing on fire'), h('span', null, `Checked ${fmtDay(today)}`)))
  }
  return h('div', { class: 'attention' }, ...items)
}

function crewLoad(): HTMLElement {
  const s = store.state
  const weekEnd = addDaysISO(todayISO(), 7)
  const techs = s.users.filter((u) => s.jobs.some((j) => j.techId === u.id))
  return h(
    'div',
    { class: 'crew' },
    ...techs.map((tech) => {
      const jobs = s.jobs.filter((j) => j.techId === tech.id && j.date >= todayISO() && j.date <= weekEnd)
      const hours = jobs.reduce((sum, j) => sum + j.hours, 0)
      const pct = Math.min(100, (hours / 40) * 100)
      return h(
        'div',
        { class: 'crew-row' },
        avatar(tech.name, tech.color, 34),
        h(
          'div',
          { class: 'crew-main' },
          h('b', null, tech.name),
          h('span', { class: 'muted small' }, `${jobs.length} jobs next 7 days`),
        ),
        h(
          'div',
          { class: 'crew-bar', title: `${hours} scheduled hours` },
          h('i', { style: `width:${pct}%` }),
        ),
        h('b', { class: 'crew-hours' }, `${hours}h`),
      )
    }),
  )
}

function officeDashboard(): HTMLElement {
  const s = store.state
  const today = todayISO()
  const month = monthKey(today)
  const todaysJobs = s.jobs.filter((j) => j.date === today)
  const collected = s.invoices
    .flatMap((i) => i.payments)
    .filter((p) => monthKey(p.at) === month)
    .reduce((sum, p) => sum + p.amount, 0)
  const ar = s.invoices.reduce((sum, i) => sum + invoiceBalance(i), 0)
  const pipeline = s.estimates.filter((e) => e.status === 'sent').reduce((sum, e) => sum + total(e), 0)
  const approved = s.estimates.filter((e) => e.status === 'approved' || e.status === 'invoiced').length
  const decided = s.estimates.filter((e) => ['approved', 'declined', 'invoiced'].includes(e.status)).length
  const closeRate = decided ? Math.round((approved / decided) * 100) : 0

  const months: { label: string; value: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date()
    d.setMonth(d.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const label = d.toLocaleString('en-US', { month: 'short' })
    const value =
      s.estimates
        .filter((e) => (e.status === 'approved' || e.status === 'invoiced') && monthKey(e.date) === key)
        .reduce((sum, e) => sum + total(e), 0) +
      s.invoices.filter((inv) => monthKey(inv.date) === key).reduce((sum, inv) => sum + total(inv), 0) * 0.35
    months.push({ label, value: Math.round(value) })
  }
  months[months.length - 1]!.value = Math.max(months[months.length - 1]!.value, Math.round(soldValue() * 0.42))

  return h(
    'div',
    { class: 'view-stack' },
    pageHead(
      `Morning, ${store.me.name.split(' ')[0]}.`,
      `${fmtDay(today)} · ${todaysJobs.length} on the board · ${money(ar)} owed to you`,
      [
        store.can('edit.schedule')
          ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => openJobEditor(undefined, { date: today }) }, icon('plus', 16), 'New job')
          : null,
        store.can('edit.estimates')
          ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => createEstimateFor() }, icon('plus', 16), 'New estimate')
          : null,
      ],
    ),
    h(
      'div',
      { class: 'stats' },
      statCard('Sold this month', money0(soldValue()), 'Approved + invoiced work', 'accent'),
      statCard('Collected', money0(collected), `${new Date().toLocaleString('en-US', { month: 'long' })} payments in`, ''),
      statCard('Outstanding A/R', money0(ar), `${s.invoices.filter((i) => invoiceBalance(i) > 0).length} open invoices`, ar > 0 ? 'warn' : ''),
      statCard('Close rate', `${closeRate}%`, `${money0(pipeline)} still in play`, ''),
    ),
    h(
      'div',
      { class: 'dash-grid' },
      h(
        'div',
        { class: 'stack' },
        h(
          'section',
          { class: 'panel' },
          h(
            'div',
            { class: 'panel-head' },
            h('h2', null, 'Today’s board'),
            h('button', { class: 'text-link', type: 'button', onclick: () => store.setUI({ section: 'customers', crmTab: 'board' }) }, 'Full week', icon('arrow', 14)),
          ),
          todaysJobs.length
            ? h('div', { class: 'job-list' }, ...todaysJobs.map((j) => jobRow(j)))
            : h('p', { class: 'empty-inline' }, 'Nothing on the board today. Good day to knock out estimates.'),
        ),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Work sold by month'), h('span', { class: 'muted small' }, 'Last six months')),
          miniBarChart(months),
        ),
      ),
      h(
        'div',
        { class: 'stack' },
        h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Needs a hand')), attentionList()),
        h(
          'section',
          { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', null, 'Crew load'), h('span', { class: 'muted small' }, 'Next 7 days')),
          crewLoad(),
        ),
      ),
    ),
  )
}

function fieldDashboard(): HTMLElement {
  const s = store.state
  const me = store.me
  const today = todayISO()
  const weekEnd = addDaysISO(today, 6)
  const myJobs = s.jobs
    .filter((j) => j.techId === me.id && j.date >= today && j.date <= weekEnd)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  const next = myJobs[0]
  const openForms = s.forms.filter((f) => f.name === 'Sweep Close-Out')
  const hours = myJobs.reduce((sum, j) => sum + j.hours, 0)

  return h(
    'div',
    { class: 'view-stack field-view' },
    h(
      'div',
      { class: 'field-hero' },
      h(
        'div',
        null,
        h('span', { class: 'eyebrow' }, h('span', { class: 'dot' }), 'Crew view · truck 1'),
        h('h1', null, `Morning, ${me.name.split(' ')[0]}.`),
        h('p', null, `${myJobs.length} jobs booked · ${hours} hours on the week`),
      ),
      h('div', { class: 'field-badge' }, avatar(me.name, me.color, 44), h('div', null, h('b', null, store.myRole.name), h('span', null, 'Signed in'))),
    ),
    next
      ? h(
          'section',
          { class: 'next-job' },
          h('span', { class: 'eyebrow' }, 'Next up'),
          h('h2', null, next.title),
          h('p', null, `${custOf(next.customerId)?.name ?? ''} · ${custOf(next.customerId)?.address ?? ''}`),
          h(
            'div',
            { class: 'next-meta' },
            h('b', null, `${dayLabel(next.date)} · ${timeLabel(next.start, next.hours)}`),
            jobBadge(next.status),
          ),
          custOf(next.customerId)?.notes ? h('p', { class: 'field-note' }, custOf(next.customerId)?.notes) : null,
          h(
            'div',
            { class: 'next-actions' },
            h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => openJobSheet(next.id) }, 'Open job sheet'),
            custOf(next.customerId)
              ? h(
                  'a',
                  { class: 'btn btn-outline btn-lg', href: `https://maps.google.com/?q=${encodeURIComponent(custOf(next.customerId)?.address ?? '')}`, target: '_blank', rel: 'noreferrer' },
                  'Directions',
                )
              : null,
          ),
        )
      : h('section', { class: 'panel' }, h('p', { class: 'empty-inline' }, 'No jobs assigned this week. Call the office.')),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'My week'), h('span', { class: 'muted small' }, 'Tap a job to open it')),
      h('div', { class: 'job-list' }, ...myJobs.map((j) => jobRow(j, true))),
    ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Forms on this truck')),
      h(
        'div',
        { class: 'form-chip-row' },
        ...openForms.map((f) =>
          h('a', { class: 'form-chip', href: '#', onclick: (e: Event) => { e.preventDefault(); store.setUI({ section: 'forms' }) } }, icon('clipboard', 16), h('div', null, h('b', null, f.name), h('span', null, `${f.fields.length} fields`))),
        ),
        h('div', { class: 'offline-card' }, icon('check', 16), h('div', null, h('b', null, 'Saved on device'), h('span', null, 'This week’s jobs work without signal.'))),
      ),
    ),
  )
}

export function dashboardView(): HTMLElement {
  return store.can('view.invoices') && store.can('view.estimates') ? officeDashboard() : fieldDashboard()
}

export function openInvoiceQuick(inv: Invoice): void {
  store.setUI({ section: 'invoices', invoiceId: inv.id })
}

export function openJobQuick(job: Job): void {
  openJobSheet(job.id)
}
