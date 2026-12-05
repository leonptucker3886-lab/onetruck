import { store } from '../store.ts'
import { api } from '../api.ts'
import { invoiceBalance, paidTotal, total, uid } from '../seed.ts'
import type { Customer, Job } from '../types.ts'
import {
  avatar,
  badge,
  dayLabel,
  field,
  fmtDay,
  fromNow,
  h,
  icon,
  money,
  openModal,
  pageHead,
  searchBox,
  textarea,
  textInput,
  timeLabel,
  toast,
  todayISO,
} from '../ui.ts'
import { custName, custOf, estBadge, invBadge, jobBadge, userName, userOf } from './common.ts'
import { openJobEditor, openJobSheet } from './jobs.ts'
import { openSubmissionView, submissionAnswerCount, submissionTitle } from './forms.ts'
import { createEstimateFor } from './estimates.ts'

export function openCustomerForm(existing?: Customer): void {
  const name = textInput(existing?.name ?? '', 'Marlowe Residence')
  const contact = textInput(existing?.contact ?? '', 'Dana Marlowe')
  const phone = textInput(existing?.phone ?? '', '(518) 555-0000', 'tel')
  const email = textInput(existing?.email ?? '', 'name@example.com', 'email')
  const address = textInput(existing?.address ?? '', '14 Cedar Hollow Rd, Slingerlands')
  const tags = textInput(existing?.tags.join(', ') ?? '', 'Chimney, VIP, Net 30')
  const notes = textarea(existing?.notes ?? '', 'Gate code, dog, best time, who to ask for…')

  let closeModal = (): void => {}

  const body = h(
    'div',
    { class: 'form-grid' },
    field('Customer / property name', name, 'What shows on the schedule and the invoice'),
    field('Main contact', contact),
    field('Phone', phone),
    field('Email', email),
    field('Service address', address),
    field('Tags', tags, 'Comma separated — used for filtering and billing terms'),
    field('Access notes', notes),
  )

  const save = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        if (!name.value.trim()) {
          toast('Give the customer a name', 'warn')
          return
        }
        const payload = {
          name: name.value.trim(),
          contact: contact.value.trim(),
          phone: phone.value,
          email: email.value,
          address: address.value,
          tags: tags.value.split(',').map((t) => t.trim()).filter(Boolean),
          notes: notes.value,
        }
        store.update((s) => {
          if (existing) {
            const found = s.customers.find((c) => c.id === existing.id)
            if (found) Object.assign(found, payload)
          } else {
            const created: Customer = {
              id: uid('cust'),
              createdAt: todayISO(),
              ...payload,
            }
            s.customers.unshift(created)
            s.portalCustomerId = created.id
            store.ui.customerId = created.id
          }
        })
        toast(existing ? 'Customer updated' : 'Customer added')
        closeModal()
      },
    },
    existing ? 'Save customer' : 'Add customer',
  )

  const modal = openModal(
    existing ? 'Edit customer' : 'New customer',
    body,
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
  )
  closeModal = modal.close
}

const customerSpend = (id: string): number =>
  store.state.invoices.filter((i) => i.customerId === id).reduce((sum, i) => sum + total(i), 0)

const customerOwed = (id: string): number =>
  store.state.invoices.filter((i) => i.customerId === id).reduce((sum, i) => sum + invoiceBalance(i), 0)

function customerCard(customer: Customer): HTMLElement {
  const jobs = store.state.jobs.filter((j) => j.customerId === customer.id)
  const next = jobs
    .filter((j) => j.date >= todayISO() && j.status !== 'invoiced')
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  const owed = customerOwed(customer.id)
  return h(
    'button',
    {
      type: 'button',
      class: `customer-card${store.ui.customerId === customer.id ? ' is-on' : ''}`,
      onclick: () => store.setUI({ customerId: customer.id }),
    },
    h(
      'div',
      { class: 'cc-top' },
      h('span', { class: 'cc-mark' }, customer.name.slice(0, 1)),
      h('div', { class: 'cc-name' }, h('b', null, customer.name), h('span', null, `${customer.contact} · ${customer.phone}`)),
      owed > 0 ? badge(money(owed), 'bad') : null,
    ),
    h('p', { class: 'cc-addr' }, customer.address),
    h(
      'div',
      { class: 'cc-foot' },
      ...customer.tags.slice(0, 3).map((t) => h('span', { class: 'chip chip-sm' }, t)),
      next ? h('span', { class: 'cc-next' }, icon('calendar', 13), `${dayLabel(next.date)} ${timeLabel(next.start, next.hours)}`) : h('span', { class: 'cc-next muted' }, 'No upcoming job'),
    ),
  )
}

function messageThread(customerId: string): HTMLElement {
  const messages = store.state.messages
    .filter((m) => m.customerId === customerId)
    .sort((a, b) => a.at.localeCompare(b.at))
  const composer = textarea('', 'Reply to the customer…')
  const fileInput = h('input', { type: 'file', multiple: 'multiple', class: 'hidden-input' })
  const fileLabel = h('span', { class: 'muted small' }, 'Attach')
  fileInput.addEventListener('change', () => {
    const names = Array.from(fileInput.files ?? []).map((f) => f.name).join(', ')
    fileLabel.textContent = names || 'Attach'
  })

  const send = h(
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
            from: 'company',
            author: store.me.name,
            body: composer.value.trim(),
            at: new Date().toISOString(),
            files: Array.from(fileInput.files ?? []).map((f) => f.name),
          })
        })
        toast('Reply sent')
      },
    },
    'Send reply',
  )

  return h(
    'div',
    { class: 'thread' },
    ...messages.map((m) =>
      h(
        'div',
        { class: `bubble ${m.from === 'customer' ? 'from-customer' : 'from-company'}` },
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
        send,
      ),
    ),
  )
}

function customerDetail(customer: Customer): HTMLElement {
  const s = store.state
  const jobs = s.jobs.filter((j) => j.customerId === customer.id).sort((a, b) => b.date.localeCompare(a.date))
  const estimates = s.estimates.filter((e) => e.customerId === customer.id)
  const invoices = s.invoices.filter((i) => i.customerId === customer.id)
  const submissions = s.submissions.filter((x) => x.customerId === customer.id)
  const owed = customerOwed(customer.id)

  return h(
    'div',
    { class: 'customer-detail' },
    h(
      'div',
      { class: 'cd-head' },
      h(
        'div',
        null,
        h(
          'div',
          { class: 'cd-title' },
          h('button', { class: 'icon-btn back-btn', type: 'button', 'aria-label': 'Back to list', onclick: () => store.setUI({ customerId: null }) }, icon('arrow', 16)),
          h('h2', null, customer.name),
          ...customer.tags.map((t) => badge(t, 'neutral')),
        ),
        h('p', { class: 'cd-contact' }, `${customer.contact} · `, h('a', { href: `tel:${customer.phone}` }, customer.phone), ' · ', h('a', { href: `mailto:${customer.email}` }, customer.email)),
        h('p', { class: 'muted' }, customer.address),
      ),
      h(
        'div',
        { class: 'cd-actions' },
        store.can('edit.schedule')
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openJobEditor(undefined, { customerId: customer.id, date: todayISO() }) }, icon('plus', 14), 'Job')
          : null,
        store.can('edit.estimates')
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => createEstimateFor(customer.id) }, icon('doc', 14), 'Estimate')
          : null,
        store.can('view.portal')
          ? h(
              'button',
              {
                class: 'btn btn-dark btn-sm',
                type: 'button',
                onclick: () => {
                  store.update((st) => {
                    st.portalCustomerId = customer.id
                  })
                  store.setUI({ section: 'portal' })
                },
              },
              icon('portal', 14),
              'Portal',
            )
          : null,
        store.can('view.portal') && customer.email
          ? h('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: async () => {
                try {
                  const r = await api<{ emailed?: boolean }>('send-portal', { body: { customerId: customer.id } })
                  toast(r.emailed ? 'Portal link emailed' : 'Email could not be delivered — share the portal link another way', r.emailed ? undefined : 'warn')
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Could not email the portal link.', 'warn')
                }
              },
            }, icon('mail', 14), 'Email portal link')
          : null,
        store.can('edit.customers') && customer.email
          ? h('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: async () => {
                try {
                  const r = await api<{ via?: string[] }>('send-review', { body: { customerId: customer.id } })
                  toast('Review request sent via ' + (r.via || ['email']).join(' and '))
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Could not send the review request.', 'warn')
                }
              },
            }, icon('mail', 14), 'Request review')
          : null,
        store.can('edit.customers')
          ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Edit customer', onclick: () => openCustomerForm(customer) }, icon('edit', 16))
          : null,
      ),
    ),
    h(
      'div',
      { class: 'cd-stats' },
      h('div', null, h('span', { class: 'field-label' }, 'Lifetime billed'), h('b', null, money(customerSpend(customer.id)))),
      h('div', null, h('span', { class: 'field-label' }, 'Open balance'), h('b', { class: owed > 0 ? 'tone-bad-text' : '' }, money(owed))),
      h('div', null, h('span', { class: 'field-label' }, 'Jobs on file'), h('b', null, String(jobs.length))),
      h('div', null, h('span', { class: 'field-label' }, 'Last visit'), h('b', null, jobs[0] ? fmtDay(jobs[0].date) : '—')),
    ),
    customer.notes ? h('div', { class: 'cd-note' }, h('span', { class: 'field-label' }, 'Access / notes'), h('p', null, customer.notes)) : null,
    h(
      'div',
      { class: 'cd-columns' },
      h(
        'div',
        { class: 'cd-col' },
        h('div', { class: 'mini-head' }, h('h3', null, 'Jobs'), h('span', { class: 'muted small' }, `${jobs.length}`)),
        jobs.length
          ? h(
              'div',
              { class: 'mini-list' },
              ...jobs.map((j) =>
                h(
                  'button',
                  { class: 'mini-item', type: 'button', onclick: () => openJobSheet(j.id) },
                  h('span', { class: 'mini-thumb' }, '🛠️'),
                  h('div', { class: 'mini-item-main' }, h('b', null, j.title), h('span', null, `${fmtDay(j.date)} · ${timeLabel(j.start, j.hours)} · ${userName(j.techId)}`)),
                  jobBadge(j.status),
                ),
              ),
            )
          : h('p', { class: 'muted small' }, 'No jobs yet.'),
        h('div', { class: 'mini-head' }, h('h3', null, 'Estimates'), h('span', { class: 'muted small' }, `${estimates.length}`)),
        estimates.length
          ? h(
              'div',
              { class: 'mini-list' },
              ...estimates.map((e) =>
                h(
                  'button',
                  { class: 'mini-item', type: 'button', onclick: () => store.setUI({ section: 'estimates', estimateId: e.id }) },
                  h('span', { class: 'mini-thumb' }, '🧾'),
                  h('div', { class: 'mini-item-main' }, h('b', null, e.number), h('span', null, `${e.lines.length} lines · ${money(total(e))}`)),
                  estBadge(e.status),
                ),
              ),
            )
          : h('p', { class: 'muted small' }, 'No estimates yet.'),
        h('div', { class: 'mini-head' }, h('h3', null, 'Invoices'), h('span', { class: 'muted small' }, `${invoices.length}`)),
        invoices.length
          ? h(
              'div',
              { class: 'mini-list' },
              ...invoices.map((i) =>
                h(
                  'button',
                  { class: 'mini-item', type: 'button', onclick: () => store.setUI({ section: 'invoices', invoiceId: i.id }) },
                  h('span', { class: 'mini-thumb' }, '💵'),
                  h('div', { class: 'mini-item-main' }, h('b', null, i.number), h('span', null, `${invoiceBalance(i) > 0 ? `${money(invoiceBalance(i))} due` : 'Paid in full'} · ${money(paidTotal(i))} paid`)),
                  invBadge(i),
                ),
              ),
            )
          : h('p', { class: 'muted small' }, 'No invoices yet.'),
      ),
      h(
        'div',
        { class: 'cd-col' },
        h('div', { class: 'mini-head' }, h('h3', null, 'Portal messages & files'), h('span', { class: 'muted small' }, 'Two-way')),
        messageThread(customer.id),
        h('div', { class: 'mini-head' }, h('h3', null, 'Forms on file'), h('span', { class: 'muted small' }, `${submissions.length}`)),
        submissions.length
          ? h(
              'div',
              { class: 'mini-list' },
              ...submissions.map((sub) =>
                h(
                  'button',
                  { class: 'mini-item', type: 'button', onclick: () => openSubmissionView(sub) },
                  h('span', { class: 'mini-thumb' }, '✍️'),
                  h('div', { class: 'mini-item-main' }, h('b', null, submissionTitle(sub)), h('span', null, `${submissionAnswerCount(sub)} answers · ${fromNow(sub.at)}`)),
                  badge('View', 'ok'),
                ),
              ),
            )
          : h('p', { class: 'muted small' }, 'No forms submitted yet.'),
      ),
    ),
  )
}

function boardView(): HTMLElement {
  const techFilter = store.ui.boardTech
  const techs = store.state.users.filter((u) => u.tech || store.state.jobs.some((j) => j.techId === u.id))
  const today = todayISO()
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() + i)
    return d.toISOString().slice(0, 10)
  })
  const unscheduled = store.state.jobs.filter((j) => j.status === 'unscheduled')
  const col = (iso: string, jobs: Job[]): HTMLElement =>
    h(
      'div',
      { class: `board-col${iso === today ? ' is-today' : ''}` },
      h('div', { class: 'board-col-head' }, h('b', null, dayLabel(iso)), h('span', null, fmtDay(iso).split(', ')[1] ?? '')),
      ...jobs
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((j) =>
          h(
            'button',
            { class: 'board-card', type: 'button', onclick: () => openJobSheet(j.id) },
            h('div', { class: 'bc-time' }, timeLabel(j.start, j.hours)),
            h('b', null, j.title),
            h('span', null, custName(j.customerId)),
            h(
              'div',
              { class: 'bc-foot' },
              jobBadge(j.status),
              userOf(j.techId) ? h('span', { class: 'bc-tech' }, avatar(userOf(j.techId)!.name, userOf(j.techId)!.color, 22)) : null,
            ),
          ),
        ),
    )

  return h(
    'div',
    { class: 'board' },
    h(
      'div',
      { class: 'board-toolbar' },
      h('div',       { class: 'chip-row' }, h('span', { class: 'field-label' }, 'Crew'), badge(techFilter || 'All hands', 'neutral')),
      store.can('edit.schedule')
        ? h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => openJobEditor(undefined, { date: today }) }, icon('plus', 14), 'Book a job')
        : null,
    ),
    h(
      'div',
      { class: 'board-scroll' },
      ...days.map((iso, idx) => col(iso, store.state.jobs.filter((j) => j.date === iso))),
      h(
        'div',
        { class: 'board-col board-unscheduled' },
        h('div', { class: 'board-col-head' }, h('b', null, 'Unscheduled'), h('span', null, `${unscheduled.length} waiting`)),
        ...unscheduled.map((j) =>
          h(
            'button',
            { class: 'board-card is-unscheduled', type: 'button', onclick: () => openJobSheet(j.id) },
            h('b', null, j.title),
            h('span', null, custName(j.customerId)),
            h('span', { class: 'muted small' }, 'No date — tap to book'),
          ),
        ),
      ),
    ),
    techs.length
      ? h(
          'div',
          { class: 'board-legend' },
          ...techs.map((t) =>
            h(
              'button',
              { class: 'legend-item', type: 'button', onclick: () => store.setUI({ boardTech: store.ui.boardTech === t.name ? '' : t.name }) },
              avatar(t.name, t.color, 22),
              h('span', null, t.name),
            ),
          ),
        )
      : null,
  )
}

function inboxView(): HTMLElement {
  const s = store.state
  const withMessages = s.customers.filter((c) => s.messages.some((m) => m.customerId === c.id))
  const selected = store.ui.customerId && withMessages.some((c) => c.id === store.ui.customerId)
    ? store.ui.customerId
    : withMessages[0]?.id ?? null

  if (!selected) {
    return h('div', { class: 'panel' }, h('p', { class: 'empty-inline' }, 'No portal messages yet.'))
  }
  const customer = custOf(selected)!

  return h(
    'div',
    { class: 'inbox' },
    h(
      'div',
      { class: 'inbox-list' },
      ...withMessages.map((c) => {
        const last = s.messages.filter((m) => m.customerId === c.id).sort((a, b) => b.at.localeCompare(a.at))[0]!
        return h(
          'button',
          { class: `inbox-row${c.id === selected ? ' is-on' : ''}`, type: 'button', onclick: () => store.setUI({ customerId: c.id }) },
          h('span', { class: 'cc-mark' }, c.name.slice(0, 1)),
          h('div', null, h('b', null, c.name), h('span', null, last.body.slice(0, 52) + (last.body.length > 52 ? '…' : ''))),
          h('span', { class: 'muted small' }, fromNow(last.at)),
        )
      }),
    ),
    h(
      'div',
      { class: 'inbox-thread' },
      h('div', { class: 'panel-head' }, h('h2', null, customer.name), h('span', { class: 'muted small' }, customer.contact)),
      messageThread(customer.id),
    ),
  )
}

export function customersView(): HTMLElement {
  const s = store.state
  const query = store.ui.search.toLowerCase()
  const customers = s.customers.filter(
    (c) =>
      !query ||
      [c.name, c.contact, c.address, c.phone, ...c.tags].join(' ').toLowerCase().includes(query),
  )
  const detail = store.ui.customerId ? custOf(store.ui.customerId) : null
  const unread = s.messages.filter((m) => m.from === 'customer').length

  const tab = (id: 'customers' | 'board' | 'inbox', label: string, count?: number): HTMLElement =>
    h(
      'button',
      {
        class: `seg${store.ui.crmTab === id ? ' is-on' : ''}`,
        type: 'button',
        onclick: () => store.setUI({ crmTab: id }),
      },
      label,
      count !== undefined ? h('span', { class: 'seg-count' }, String(count)) : null,
    )

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Clients & jobs', 'Every customer, every job, every message — one tab, like a paper route book.', [
      store.can('edit.customers')
        ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => openCustomerForm() }, icon('plus', 16), 'New customer')
        : null,
      store.can('edit.schedule')
        ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openJobEditor(undefined, { date: todayISO() }) }, icon('calendar', 16), 'Book job')
        : null,
    ]),
    h(
      'div',
      { class: 'crm-tabs' },
      h('div', { class: 'segmented' }, tab('customers', 'Customers', s.customers.length), tab('board', 'Job board', s.jobs.length), tab('inbox', 'Portal inbox', unread)),
      store.ui.crmTab === 'customers' ? searchBox('Search name, address, phone, tag…', store.ui.search, (v) => store.setUI({ search: v })) : null,
    ),
    store.ui.crmTab === 'customers'
      ? h(
          'div',
          { class: `crm-split${detail ? ' has-detail' : ''}` },
          h('div', { class: 'customer-list' }, ...customers.map((c) => customerCard(c)), customers.length ? null : h('p', { class: 'empty-inline' }, 'No customers match that search.')),
          detail ? customerDetail(detail) : h('div', { class: 'customer-placeholder' }, h('h3', null, 'Pick a customer'), h('p', null, 'History, jobs, estimates, invoices, portal messages and signed forms all live on the customer file.')),
        )
      : store.ui.crmTab === 'board'
        ? boardView()
        : inboxView(),
  )
}
