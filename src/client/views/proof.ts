import { api } from '../api.ts'
import { uid } from '../seed.ts'
import { store } from '../store.ts'
import type { ProofPair, ProofReport } from '../types.ts'
import {
  badge,
  field,
  h,
  icon,
  openModal,
  pageHead,
  selectInput,
  textarea,
  textInput,
  toast,
} from '../ui.ts'
import { custName, custOf, emptyState, paidBanner } from './common.ts'

export const MAX_PAIRS = 12
/** Total data-URL characters allowed per report (~2.4MB of JPEG). Keeps the
 *  record well under the API body cap and state payloads sane. */
export const MAX_REPORT_CHARS = 3_200_000
const MAX_PHOTO_CHARS = 700_000

const reportChars = (r: ProofReport): number =>
  r.pairs.reduce((n, p) => n + p.before.length + p.after.length, 0)

const stampLabel = (iso: string): string =>
  iso
    ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : ''

const mutateReport = (id: string, fn: (r: ProofReport) => void): void => {
  store.update((s) => {
    const found = s.proofReports.find((r) => r.id === id)
    if (!found) return
    fn(found)
    found.updatedAt = new Date().toISOString()
  })
}

/** Downscale a picked photo to max 1200px JPEG so records stay small. */
export async function downscalePhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('That file did not read as a photo.'))
      el.src = url
    })
    let maxDim = 1200
    let quality = 0.82
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Photo processing is not available in this browser.')
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.length <= MAX_PHOTO_CHARS) return data
      if (quality > 0.55) quality -= 0.12
      else maxDim = Math.round(maxDim * 0.75)
    }
    throw new Error('That photo is still too large after shrinking — try a smaller one.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function photoSlot(
  report: ProofReport,
  pair: ProofPair,
  side: 'before' | 'after',
  editable: boolean,
): HTMLElement {
  const photo = pair[side]
  const at = side === 'before' ? pair.beforeAt : pair.afterAt
  const input = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'hidden-input' })
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    void (async () => {
      try {
        const data = await downscalePhoto(file)
        const others = reportChars(report) - photo.length
        if (others + data.length > MAX_REPORT_CHARS) {
          toast('This report is full — remove a pair or a photo first (about 2.4MB of photos per report).', 'warn')
          return
        }
        mutateReport(report.id, (r) => {
          const p = r.pairs.find((x) => x.id === pair.id)
          if (!p) return
          p[side] = data
          if (side === 'before') p.beforeAt = new Date().toISOString()
          else p.afterAt = new Date().toISOString()
        })
        toast(`${side === 'before' ? 'Before' : 'After'} photo stamped in`)
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not add that photo.', 'warn')
      }
    })()
  })
  return h(
    'div',
    { class: `proof-slot${photo ? ' has-photo' : ''}` },
    photo
      ? h('img', { class: 'proof-img', src: photo, alt: `${pair.label || 'Job'} — ${side}` })
      : h('div', { class: 'proof-empty' }, icon('camera', 26), h('span', null, `No ${side} photo yet`)),
    h(
      'span',
      { class: `proof-stamp proof-stamp-${side}` },
      side.toUpperCase(),
      at ? h('small', null, stampLabel(at)) : null,
    ),
    editable
      ? h(
          'div',
          { class: 'proof-slot-actions' },
          h('label', { class: 'btn btn-ghost btn-sm' }, icon('camera', 14), photo ? 'Replace' : `Snap ${side}`, input),
          photo
            ? h(
                'button',
                {
                  class: 'icon-btn',
                  type: 'button',
                  'aria-label': `Remove ${side} photo`,
                  onclick: () =>
                    mutateReport(report.id, (r) => {
                      const p = r.pairs.find((x) => x.id === pair.id)
                      if (!p) return
                      p[side] = ''
                      if (side === 'before') p.beforeAt = ''
                      else p.afterAt = ''
                    }),
                },
                icon('trash', 15),
              )
            : null,
        )
      : null,
  )
}

function pairCard(report: ProofReport, pair: ProofPair, editable: boolean): HTMLElement {
  const label = textInput(pair.label, 'What is this? e.g. Chimney stack & cap')
  label.disabled = !editable
  label.addEventListener('change', () =>
    mutateReport(report.id, (r) => {
      const p = r.pairs.find((x) => x.id === pair.id)
      if (p) p.label = label.value.trim()
    }),
  )
  const note = textarea(pair.note, 'What changed? What should the customer notice?')
  note.disabled = !editable
  note.addEventListener('change', () =>
    mutateReport(report.id, (r) => {
      const p = r.pairs.find((x) => x.id === pair.id)
      if (p) p.note = note.value.trim()
    }),
  )
  return h(
    'section',
    { class: 'panel proof-pair' },
    h(
      'div',
      { class: 'panel-head' },
      label,
      editable && report.pairs.length > 1
        ? h(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              'aria-label': 'Remove pair',
              onclick: () => mutateReport(report.id, (r) => { r.pairs = r.pairs.filter((x) => x.id !== pair.id) }),
            },
            icon('trash', 16),
          )
        : null,
    ),
    h('div', { class: 'proof-pair-grid' }, photoSlot(report, pair, 'before', editable), photoSlot(report, pair, 'after', editable)),
    field('Note for the customer', note),
  )
}

function printSheet(report: ProofReport): HTMLElement {
  const customer = custOf(report.customerId)
  const job = store.state.jobs.find((j) => j.id === report.jobId)
  return h(
    'div',
    { class: 'proof-print' },
    h('p', { class: 'sheet-label' }, `${store.state.settings.companyName} · Proofline photo report`),
    h('h2', null, report.title),
    h(
      'p',
      null,
      `${custName(report.customerId)}${customer?.address ? ` · ${customer.address}` : ''}${job ? ` · ${job.title}` : ''} · ${stampLabel(report.createdAt)}`,
    ),
    report.notes ? h('p', null, report.notes) : null,
    ...report.pairs.map((pair) =>
      h(
        'div',
        { class: 'proof-print-pair' },
        h('h3', null, pair.label || 'Before & after'),
        h(
          'div',
          { class: 'proof-pair-grid' },
          ...(['before', 'after'] as const).map((side) =>
            h(
              'figure',
              { class: 'proof-print-fig' },
              pair[side] ? h('img', { class: 'proof-img', src: pair[side], alt: side }) : h('div', { class: 'proof-empty' }, `No ${side} photo`),
              h('figcaption', null, `${side.toUpperCase()}${pair[side === 'before' ? 'beforeAt' : 'afterAt'] ? ` · ${stampLabel(pair[side === 'before' ? 'beforeAt' : 'afterAt'])}` : ''}`),
            ),
          ),
        ),
        pair.note ? h('p', null, pair.note) : null,
      ),
    ),
    h('p', { class: 'fine' }, 'LEONLINK presents Ledgerline by OneTruck · Proofline'),
  )
}

export function printProofReport(report: ProofReport): void {
  const sheet = h('div', { class: 'print-sheet' }, printSheet(report))
  document.body.appendChild(sheet)
  document.body.classList.add('printing-submission')
  const cleanup = (): void => {
    document.body.classList.remove('printing-submission')
    sheet.remove()
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  window.setTimeout(cleanup, 300_000)
  window.print()
}

async function emailProofReport(report: ProofReport): Promise<void> {
  const customer = custOf(report.customerId)
  if (!customer?.email) {
    toast('This customer has no email on file — print it or copy the summary instead.', 'warn')
    return
  }
  if (!store.isLive) {
    mutateReport(report.id, (r) => { r.sentAt = new Date().toISOString() })
    toast(`Demo: photo report to ${customer.name} logged — nothing was sent.`)
    return
  }
  try {
    const r = await api<{ emailed?: boolean; attached?: number }>('send-proof', { body: { proofReportId: report.id } })
    if (r.emailed) {
      mutateReport(report.id, (rep) => { rep.sentAt = new Date().toISOString() })
      toast(`Photo report emailed to ${customer.name}${r.attached ? ` with ${r.attached} photo${r.attached > 1 ? 's' : ''} attached` : ''}`)
    } else {
      toast('Email could not be delivered — print it or copy the summary instead.', 'warn')
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not email the report.', 'warn')
  }
}

function copySummary(report: ProofReport): void {
  const lines = [
    `${store.state.settings.companyName} — ${report.title}`,
    `${custName(report.customerId)} · ${stampLabel(report.createdAt)}`,
    report.notes,
    ...report.pairs.map((p) => `${p.label || 'Before & after'}: ${p.note}`.trim()),
  ].filter(Boolean)
  void navigator.clipboard
    ?.writeText(lines.join('\n'))
    .then(() => toast('Report summary copied'))
    .catch(() => toast('Copy is not available in this browser.', 'warn'))
}

function reportDetail(report: ProofReport): HTMLElement {
  const access = store.paidAccess
  const editable = access.allowed
  const customer = custOf(report.customerId)
  const job = store.state.jobs.find((j) => j.id === report.jobId)
  const usedPct = Math.min(100, Math.round((reportChars(report) / MAX_REPORT_CHARS) * 100))

  const title = textInput(report.title, 'Report title')
  title.disabled = !editable
  title.addEventListener('change', () => mutateReport(report.id, (r) => { r.title = title.value.trim() || r.title }))
  const notes = textarea(report.notes, 'Summary for the customer — what we did, what to watch, when to call us back.')
  notes.disabled = !editable
  notes.addEventListener('change', () => mutateReport(report.id, (r) => { r.notes = notes.value.trim() }))

  return h(
    'div',
    { class: 'view-stack' },
    h(
      'div',
      { class: 'doc-top' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Back to Proofline', onclick: () => store.setUI({ proofId: null }) }, icon('arrow', 18)),
      h(
        'div',
        { class: 'doc-title' },
        h('h2', null, report.title),
        report.sentAt ? badge(`Sent ${stampLabel(report.sentAt)}`, 'ok') : badge('Not sent yet', 'neutral'),
      ),
      h(
        'div',
        { class: 'doc-top-right' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => printProofReport(report) }, icon('doc', 15), 'Print / PDF'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copySummary(report) }, icon('clipboard', 15), 'Copy summary'),
        editable
          ? h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => void emailProofReport(report) }, icon('mail', 15), 'Email to customer')
          : null,
      ),
    ),
    paidBanner('Proofline'),
    h(
      'section',
      { class: 'panel' },
      h(
        'div',
        { class: 'doc-meta' },
        h('div', null, h('span', { class: 'field-label' }, 'Customer'), h('b', { class: 'meta-strong' }, custName(report.customerId)), customer?.address ? h('span', { class: 'muted small' }, customer.address) : null),
        h('div', null, h('span', { class: 'field-label' }, 'Job'), h('b', { class: 'meta-strong' }, job ? job.title : 'No job linked')),
        h('div', null, h('span', { class: 'field-label' }, 'Started'), h('b', { class: 'meta-strong' }, stampLabel(report.createdAt))),
        h('div', null, h('span', { class: 'field-label' }, 'Photo space'), h('b', { class: 'meta-strong' }, `${usedPct}% of report limit`)),
      ),
      h('div', { class: 'form-grid' }, field('Title', title), field('Summary notes', notes)),
    ),
    ...report.pairs.map((pair) => pairCard(report, pair, editable)),
    editable
      ? h(
          'div',
          { class: 'proof-actions' },
          report.pairs.length < MAX_PAIRS
            ? h(
                'button',
                {
                  class: 'btn btn-ghost',
                  type: 'button',
                  onclick: () =>
                    mutateReport(report.id, (r) => {
                      r.pairs.push({ id: uid('pp'), label: '', before: '', after: '', beforeAt: '', afterAt: '', note: '' })
                    }),
                },
                icon('plus', 16),
                'Add before/after pair',
              )
            : h('p', { class: 'muted small' }, `That is the ${MAX_PAIRS}-pair limit for one report.`),
          h(
            'button',
            {
              class: 'btn btn-ghost',
              type: 'button',
              onclick: () => {
                store.update((s) => { s.proofReports = (s.proofReports ?? []).filter((r) => r.id !== report.id) })
                store.setUI({ proofId: null })
                toast('Photo report deleted', 'warn')
              },
            },
            icon('trash', 16),
            'Delete report',
          ),
        )
      : null,
  )
}

function openNewReport(): void {
  const customers = store.state.customers
  if (!customers.length) {
    toast('Add a customer first', 'warn')
    return
  }
  const pick = selectInput(customers.map((c) => c.name))
  const jobPick = h('select', { class: 'input' })
  const drawJobs = (): void => {
    const customer = customers.find((c) => c.name === pick.value)
    const jobs = store.state.jobs.filter((j) => j.customerId === customer?.id)
    jobPick.replaceChildren(
      h('option', { value: '' }, 'No job linked'),
      ...jobs.map((j) => h('option', { value: j.id }, j.title)),
    )
  }
  pick.addEventListener('change', drawJobs)
  drawJobs()
  const title = textInput('', 'e.g. Annual sweep — before & after')
  let closeModal = (): void => {}
  const create = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        const customer = customers.find((c) => c.name === pick.value)
        if (!customer) return
        const now = new Date().toISOString()
        const report: ProofReport = {
          id: uid('pr'),
          customerId: customer.id,
          jobId: jobPick.value || null,
          title: title.value.trim() || `Photo report — ${customer.name}`,
          notes: '',
          pairs: [{ id: uid('pp'), label: '', before: '', after: '', beforeAt: '', afterAt: '', note: '' }],
          createdAt: now,
          updatedAt: now,
          sentAt: '',
        }
        store.update((s) => { s.proofReports = [report, ...(s.proofReports ?? [])] })
        store.setUI({ proofId: report.id })
        closeModal()
      },
    },
    icon('camera', 16),
    'Start report',
  )
  const modal = openModal(
    'New Proofline report',
    h(
      'div',
      { class: 'form-grid' },
      field('Customer', pick),
      field('Job (optional)', jobPick),
      field('Title', title),
      h('p', { class: 'fine' }, 'Snap the before, do the work, snap the after. Every photo gets a date-and-time stamp, then email or print the report for the customer.'),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), create),
  )
  closeModal = modal.close
}

export function proofView(): HTMLElement {
  const s = store.state
  const selected = store.ui.proofId ? (s.proofReports ?? []).find((r) => r.id === store.ui.proofId) : null
  if (selected) return reportDetail(selected)
  const access = store.paidAccess
  const reports = [...(s.proofReports ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Proofline', 'Before-and-after photo reports: snap it, stamp it, send the customer proof of the work.', [
      badge(access.demo ? 'Included with paid' : access.allowed ? 'On your plan' : 'Paid feature', access.allowed ? 'ok' : 'warn'),
      access.allowed
        ? h('button', { class: 'btn btn-primary', type: 'button', onclick: openNewReport }, icon('plus', 16), 'New photo report')
        : null,
    ]),
    paidBanner('Proofline'),
    reports.length
      ? h(
          'div',
          { class: 'doc-list' },
          ...reports.map((r) => {
            const photos = r.pairs.reduce((n, p) => n + (p.before ? 1 : 0) + (p.after ? 1 : 0), 0)
            const thumb = r.pairs.find((p) => p.after)?.after || r.pairs.find((p) => p.before)?.before
            return h(
              'button',
              { class: 'doc-row proof-row', type: 'button', onclick: () => store.setUI({ proofId: r.id }) },
              thumb ? h('img', { class: 'proof-thumb', src: thumb, alt: '' }) : h('span', { class: 'proof-thumb proof-thumb-empty' }, icon('camera', 18)),
              h(
                'div',
                { class: 'doc-row-main' },
                h('b', null, r.title),
                h('span', null, `${custName(r.customerId)} · ${r.pairs.length} pair${r.pairs.length > 1 ? 's' : ''} · ${photos} photos · ${stampLabel(r.createdAt)}`),
              ),
              h('div', { class: 'doc-row-status' }, r.sentAt ? badge('Sent', 'ok') : badge('Draft', 'neutral')),
              icon('arrow', 16),
            )
          }),
        )
      : emptyState(
          'No photo reports yet',
          'Start one on the next job: a before shot, an after shot, a line about what changed. Customers keep it, and it sells the next visit.',
          access.allowed ? h('button', { class: 'btn btn-primary', type: 'button', onclick: openNewReport }, icon('camera', 16), 'New photo report') : undefined,
        ),
  )
}
