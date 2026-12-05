import { api } from '../api.ts'
import { uid } from '../seed.ts'
import { store } from '../store.ts'
import type { ReviewRequest, ReviewTrigger } from '../types.ts'
import { badge, field, h, icon, pageHead, selectInput, textarea, textInput, toast } from '../ui.ts'
import { custName, paidBanner } from './common.ts'

const TRIGGER_LABEL: Record<ReviewTrigger, string> = {
  manual: 'Manual',
  'invoice-paid': 'Invoice paid',
  'job-complete': 'Job complete',
}

interface SendReviewResult {
  ok?: boolean
  via?: string[]
  skipped?: boolean
  request?: ReviewRequest
}

function logRequest(entry: ReviewRequest): void {
  store.update((s) => {
    s.reviewRequests = [entry, ...(s.reviewRequests ?? []).filter((r) => r.id !== entry.id)]
  })
}

/**
 * Send (or simulate, in demo) one review request and log it.
 * Manual sends toast their result; auto sends stay quiet unless one went out.
 * Dedupe for auto triggers lives on the server (same invoice/job, or the
 * same customer auto-asked within 3 days) and is mirrored here for demo.
 */
export async function requestReview(
  customerId: string,
  trigger: ReviewTrigger = 'manual',
  opts: { invoiceId?: string | null; jobId?: string | null } = {},
): Promise<boolean> {
  const access = store.paidAccess
  if (!access.allowed) {
    if (trigger === 'manual') toast('Reviewline is included with a paid plan — founders $15/mo billed annually.', 'warn')
    return false
  }
  const customer = store.state.customers.find((c) => c.id === customerId)
  if (!customer) return false
  if (trigger !== 'manual') {
    const recent = (store.state.reviewRequests ?? []).some(
      (r) =>
        r.status !== 'failed' &&
        ((opts.invoiceId && r.invoiceId === opts.invoiceId) ||
          (opts.jobId && r.jobId === opts.jobId) ||
          (r.customerId === customerId && r.trigger !== 'manual' && Date.now() - new Date(r.at).getTime() < 3 * 86400000)),
    )
    if (recent) return false
  }
  if (!store.isLive) {
    logRequest({
      id: uid('rv'),
      customerId,
      invoiceId: opts.invoiceId ?? null,
      jobId: opts.jobId ?? null,
      at: new Date().toISOString(),
      status: 'demo',
      via: 'demo (nothing sent)',
      trigger,
    })
    toast(
      trigger === 'manual'
        ? `Demo: review request to ${customer.name} logged — nothing was sent.`
        : `Reviewline (demo): would ask ${customer.name} for a review.`,
    )
    return true
  }
  try {
    const r = await api<SendReviewResult>('send-review', {
      body: { customerId, invoiceId: opts.invoiceId ?? null, jobId: opts.jobId ?? null, trigger },
    })
    if (r.skipped) return false
    if (r.request) logRequest(r.request)
    toast(`Review request sent to ${customer.name} via ${(r.via ?? ['email']).join(' and ')}`)
    return true
  } catch (err) {
    logRequest({
      id: uid('rv'),
      customerId,
      invoiceId: opts.invoiceId ?? null,
      jobId: opts.jobId ?? null,
      at: new Date().toISOString(),
      status: 'failed',
      via: 'email',
      trigger,
    })
    if (trigger === 'manual') {
      toast(err instanceof Error ? err.message : 'Could not send the review request.', 'warn')
    }
    return false
  }
}

/** Fire the autopilot when a job completes / invoice is paid, if enabled. */
export function maybeAutoReview(
  customerId: string,
  trigger: 'invoice-paid' | 'job-complete',
  opts: { invoiceId?: string | null; jobId?: string | null } = {},
): void {
  if (!store.state.reviewSettings?.auto) return
  void requestReview(customerId, trigger, opts)
}

export function reviewsView(): HTMLElement {
  const s = store.state
  const settings = s.reviewSettings ?? { link: '', auto: false, template: '' }
  const access = store.paidAccess
  const canEditSettings = store.isLive ? store.meta?.role === 'owner' : store.can('manage.settings')
  const sent = (s.reviewRequests ?? []).filter((r) => r.status === 'sent' || r.status === 'demo').length

  const link = textInput(settings.link, 'https://g.page/r/your-shop/review', 'url')
  const template = textarea(settings.template, 'Thanks for choosing {business}, {customer}! … {link}')
  template.rows = 4
  const auto = h('input', { type: 'checkbox', class: 'switch', checked: settings.auto })
  for (const el of [link, template, auto]) el.disabled = !canEditSettings || !access.allowed

  const saveSettings = (): void => {
    store.update((st) => {
      st.reviewSettings = { link: link.value.trim(), auto: auto.checked, template: template.value.trim() }
    })
    toast('Reviewline settings saved')
  }

  const customers = s.customers
  const pick = customers.length ? selectInput(customers.map((c) => c.name)) : null
  const manualSend = (): void => {
    const customer = customers.find((c) => c.name === pick?.value)
    if (!customer) {
      toast('Add a customer first', 'warn')
      return
    }
    void requestReview(customer.id, 'manual')
  }

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Reviewline', 'Google review requests on autopilot — ask every happy customer, every time, without thinking about it.', [
      badge(access.demo ? 'Included with paid' : access.allowed ? 'On your plan' : 'Paid feature', access.allowed ? 'ok' : 'warn'),
    ]),
    paidBanner('Reviewline'),
    h(
      'div',
      { class: 'stats' },
      h('div', { class: 'stat accent' }, h('span', { class: 'stat-label' }, 'Requests sent'), h('b', { class: 'stat-value' }, String(sent)), h('span', { class: 'stat-foot' }, 'all time, this workspace')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Autopilot'), h('b', { class: 'stat-value' }, settings.auto ? 'On' : 'Off'), h('span', { class: 'stat-foot' }, 'invoice paid + job complete')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Google link'), h('b', { class: 'stat-value' }, settings.link ? 'Set' : 'Missing'), h('span', { class: 'stat-foot' }, settings.link ? 'customers land on your review page' : 'add it below so requests have somewhere to go')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Last request'), h('b', { class: 'stat-value' }, (s.reviewRequests ?? [])[0] ? new Date((s.reviewRequests ?? [])[0]!.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'), h('span', { class: 'stat-foot' }, (s.reviewRequests ?? [])[0] ? custName((s.reviewRequests ?? [])[0]!.customerId) : 'none yet')),
    ),
    h(
      'div',
      { class: 'settings-grid' },
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Review settings'), badge(canEditSettings ? 'Owner' : 'Owner only', 'neutral')),
        h(
          'div',
          { class: 'form-grid' },
          field('Google review link', link, 'From your Google Business Profile: “Ask for reviews” gives you a short link like g.page/r/…/review'),
          field('Message template', template, 'Placeholders: {customer} {business} {link}'),
          h(
            'label',
            { class: 'gate-row' },
            h('span', { class: 'gate-icon' }, '⭐'),
            h(
              'div',
              { class: 'gate-main' },
              h('b', null, 'Autopilot'),
              h('span', { class: 'muted small' }, 'Email a review request when an invoice is marked paid or a job is completed. Same customer is never auto-asked twice within 3 days.'),
            ),
            auto,
          ),
        ),
        canEditSettings
          ? h('button', { class: 'btn btn-primary', type: 'button', disabled: !access.allowed, onclick: saveSettings }, 'Save settings')
          : h('p', { class: 'fine' }, 'Only the workspace owner can change review settings.'),
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Ask now'), badge('Manual', 'neutral')),
        h('p', { class: 'muted small' }, 'Send one request right now — also on every customer file and paid invoice.'),
        pick
          ? h(
              'div',
              { class: 'form-grid' },
              field('Customer', pick),
              h(
                'button',
                { class: 'btn btn-primary', type: 'button', disabled: !access.allowed, onclick: manualSend },
                icon('star', 16),
                'Request review',
              ),
            )
          : h('p', { class: 'empty-inline' }, 'Add a customer first.'),
      ),
    ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Request log'), badge(`${(s.reviewRequests ?? []).length} entries`, 'neutral')),
      (s.reviewRequests ?? []).length
        ? h(
            'div',
            { class: 'review-log' },
            ...(s.reviewRequests ?? []).map((r) =>
              h(
                'div',
                { class: 'review-row' },
                h('span', { class: 'gate-icon' }, '⭐'),
                h(
                  'div',
                  { class: 'review-row-main' },
                  h('b', null, custName(r.customerId)),
                  h(
                    'span',
                    { class: 'muted small' },
                    `${new Date(r.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${TRIGGER_LABEL[r.trigger]} · via ${r.via}`,
                  ),
                ),
                badge(r.status === 'sent' ? 'Sent' : r.status === 'demo' ? 'Demo' : 'Failed', r.status === 'failed' ? 'bad' : 'ok'),
              ),
            ),
          )
        : h('p', { class: 'empty-inline' }, 'No requests yet. Turn on autopilot or ask a customer above.'),
    ),
  )
}
