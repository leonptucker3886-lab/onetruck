import { store } from '../store.ts'
import type { Job, JobStatus } from '../types.ts'
import { uid } from '../seed.ts'
import {
  field,
  fill,
  fmtDay,
  h,
  icon,
  openModal,
  selectInput,
  textarea,
  textInput,
  timeLabel,
  toast,
  todayISO,
} from '../ui.ts'
import { custOf, jobBadge, userName, userOf } from './common.ts'
import { maybeAutoReview } from './reviews.ts'

export const STATUS_FLOW: JobStatus[] = ['scheduled', 'in_progress', 'complete', 'invoiced']

export function openJobSheet(jobId: string): void {
  const job = store.state.jobs.find((j) => j.id === jobId)
  if (!job) return
  const customer = custOf(job.customerId)
  const tech = userOf(job.techId)
  const canMove = store.can('edit.schedule')
  const canClose = store.can('complete.job')

  const checklist = h('div', { class: 'checklist' })
  const statusRow = h('div', { class: 'job-sheet-status' })

  const drawChecklist = (): void => {
    fill(
      checklist,
      ...(job.checklist.length
        ? job.checklist.map((item, index) =>
            h(
              'label',
              { class: `check-row${item.done ? ' is-done' : ''}` },
              h('input', {
                type: 'checkbox',
                checked: item.done,
                disabled: !canClose,
                onchange: (e: Event) => {
                  const checked = (e.target as HTMLInputElement).checked
                  store.update(() => {
                    job.checklist[index]!.done = checked
                  })
                  drawChecklist()
                },
              }),
              h('span', null, item.label),
            ),
          )
        : [h('p', { class: 'muted small' }, 'No close-out steps on this job.')]),
    )
  }

  const drawStatus = (): void => {
    fill(
      statusRow,
      jobBadge(job.status),
      canMove
        ? h(
            'div',
            { class: 'status-buttons' },
            ...STATUS_FLOW.filter((s) => s !== 'invoiced').map((s) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `btn btn-sm ${job.status === s ? 'btn-dark' : 'btn-ghost'}`,
                  onclick: () => {
                    const wasComplete = job.status === 'complete'
                    store.update((st) => {
                      const found = st.jobs.find((j) => j.id === job.id)
                      if (found) found.status = s
                    })
                    job.status = s
                    drawStatus()
                    toast(`Job moved to ${s.replace('_', ' ')}`)
                    if (s === 'complete' && !wasComplete) {
                      maybeAutoReview(job.customerId, 'job-complete', { jobId: job.id })
                    }
                  },
                },
                s === 'in_progress' ? 'On site' : s === 'complete' ? 'Complete' : 'Scheduled',
              ),
            ),
          )
        : null,
    )
  }

  drawChecklist()
  drawStatus()

  const body = h(
    'div',
    { class: 'job-sheet' },
    h(
      'div',
      { class: 'job-sheet-top' },
      h(
        'div',
        null,
        h('h3', null, job.title),
        h('p', { class: 'muted' }, customer ? `${customer.name} · ${customer.address}` : 'No customer'),
      ),
      h('div', { class: 'job-sheet-when' }, h('b', null, fmtDay(job.date)), h('span', null, timeLabel(job.start, job.hours))),
    ),
    h('div', { class: 'job-facts' },
      h('div', null, h('span', { class: 'field-label' }, 'Lead'), h('b', null, userName(job.techId))),
      h('div', null, h('span', { class: 'field-label' }, 'Length'), h('b', null, `${job.hours} hr`)),
      h('div', null, h('span', { class: 'field-label' }, 'Contact'), h('b', null, customer?.contact ?? '—'), h('span', { class: 'muted small' }, customer?.phone ?? '')),
      h('div', null, h('span', { class: 'field-label' }, 'Access notes'), h('b', { class: 'wrap-text' }, customer?.notes ?? '—')),
    ),
    job.notes ? h('p', { class: 'job-note' }, job.notes) : null,
    statusRow,
    h('span', { class: 'field-label' }, 'Close-out steps'),
    checklist,
    h(
      'div',
      { class: 'job-sheet-links' },
      h('a', { class: 'text-link', href: '#', onclick: (e: Event) => { e.preventDefault(); openJobEditor(job) } }, icon('edit', 14), 'Edit job'),
      customer
        ? h(
            'a',
            {
              class: 'text-link',
              href: '#',
              onclick: (e: Event) => {
                e.preventDefault()
                store.setUI({ section: 'customers', customerId: customer.id })
              },
            },
            icon('users', 14),
            'Customer file',
          )
        : null,
    ),
  )

  openModal(job.title, body)
}

export function openJobEditor(existing?: Job, defaults: Partial<Job> = {}): void {
  const source = existing ?? { ...defaults } as Job
  const customers = store.state.customers
  if (!customers.length) {
    toast('Add a customer first', 'warn')
    return
  }
  const techs = store.state.users.filter((u) => store.roleOf(u).permissions.includes('complete.job') || u.tech)
  const name = textInput(source.title ?? '')
  const customer = selectInput(customers.map((c) => c.name), custOf(source.customerId ?? customers[0]!.id)?.name)
  const date = textInput(source.date ?? todayISO(), '', 'date')
  const start = textInput(source.start ?? '08:00', '', 'time')
  const hours = textInput(String(source.hours ?? 2), '', 'number')
  const tech = selectInput(['Unassigned', ...techs.map((t) => t.name)], userName(source.techId ?? null))
  const notes = textarea(source.notes ?? '', 'Gate codes, dogs, who to ask for…')

  let closeModal = (): void => {}

  const save = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        const customerId = customers.find((c) => c.name === customer.value)?.id
        if (!customerId || !name.value.trim()) {
          toast('Customer and job name are required', 'warn')
          return
        }
        const techUser = techs.find((t) => t.name === tech.value)
        store.update((s) => {
          if (existing) {
            const job = s.jobs.find((j) => j.id === existing.id)
            if (!job) return
            Object.assign(job, {
              title: name.value.trim(),
              customerId,
              date: date.value,
              start: start.value,
              hours: Number(hours.value) || 1,
              techId: techUser?.id ?? null,
              notes: notes.value,
            })
          } else {
            s.jobs.push({
              id: uid('job'),
              customerId,
              title: name.value.trim(),
              date: date.value,
              start: start.value,
              hours: Number(hours.value) || 1,
              techId: techUser?.id ?? null,
              status: techUser ? 'scheduled' : 'unscheduled',
              notes: notes.value,
              checklist: [],
            })
          }
        })
        toast(existing ? 'Job updated' : 'Job booked')
        closeModal()
      },
    },
    existing ? 'Save job' : 'Book job',
  )

  const modal = openModal(
    existing ? 'Edit job' : 'New job',
    h(
      'div',
      { class: 'form-grid' },
      field('Job name', name, 'What the crew will read on the board'),
      field('Customer', customer),
      field('Date', date),
      field('Start', start),
      field('Hours', hours),
      field('Lead tech', tech, 'Leave unassigned to park it on the board'),
      field('Internal notes', notes),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
  )
  closeModal = modal.close
}
