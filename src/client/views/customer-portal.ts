import { api } from '../api.ts'
import { badge, fmtDay, h, icon, money, toast } from '../ui.ts'

/**
 * The real customer portal, served at /p/<portalToken> — the link in every
 * estimate/invoice email. Loads one customer's account from the backend
 * (token auth, no shop login) and pays invoices through Stripe Checkout.
 * The in-app "Customer portal" section is only the shop's preview of this.
 */

interface PortalLine {
  name?: string
  description?: string
  qty?: number
  price?: number
  icon?: string
}

interface PortalDoc {
  id: string
  number?: string
  title?: string
  status?: string
  date?: string
  due?: string
  notes?: string
  total?: number
  items?: PortalLine[]
  payments?: { amount?: number; method?: string; at?: string }[]
}

interface PortalData {
  customer: { id: string; name?: string; email?: string; phone?: string }
  business: { name?: string; phone?: string; email?: string }
  estimates: PortalDoc[]
  invoices: PortalDoc[]
  jobs: { id: string; title?: string; date?: string; status?: string }[]
}

const docBalance = (doc: PortalDoc): number => {
  const paid = (doc.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0)
  return Math.max(0, Math.round((Number(doc.total || 0) - paid) * 100) / 100)
}

const docPaid = (doc: PortalDoc): number =>
  (doc.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0)

function statusBadge(status: string | undefined): HTMLElement {
  const s = String(status || '')
  if (s === 'paid') return badge('Paid', 'ok')
  if (s === 'partial') return badge('Part paid', 'info')
  if (s === 'accepted' || s === 'approved') return badge('Approved', 'ok')
  if (s === 'declined') return badge('Declined', 'bad')
  if (s === 'sent') return badge('Sent', 'info')
  return badge(s || 'Open', 'neutral')
}

function linesBlock(doc: PortalDoc): HTMLElement | null {
  const items = doc.items ?? []
  if (!items.length) return null
  return h(
    'div',
    { class: 'pc-lines' },
    ...items.map((l) =>
      h(
        'div',
        { class: 'pc-line' },
        h('span', { class: 'mini-thumb' }, l.icon || '🧾'),
        h('div', null, h('b', null, l.name || 'Work'), l.description ? h('span', { class: 'muted small' }, l.description) : null),
        h('span', { class: 'muted small' }, `× ${Number(l.qty) || 1}`),
        h('b', null, money((Number(l.qty) || 1) * (Number(l.price) || 0))),
      ),
    ),
  )
}

export async function renderCustomerPortal(root: HTMLElement, token: string): Promise<void> {
  document.body.classList.remove('in-app')
  root.replaceChildren(
    h('div', { class: 'portal' }, h('div', { class: 'portal-body' }, h('p', { class: 'muted' }, 'Loading your account…'))),
  )

  const qs = new URLSearchParams(location.search)
  let banner: HTMLElement | null = null
  if (qs.get('session_id')) {
    try {
      await api('stripe-confirm', { body: { session_id: qs.get('session_id') } })
      banner = h('section', { class: 'panel' }, h('b', null, 'Payment received — thank you.'), h('p', { class: 'muted small' }, 'Your balance below is up to date.'))
    } catch {
      banner = h('section', { class: 'panel' }, h('b', null, 'We could not confirm that payment yet.'), h('p', { class: 'muted small' }, 'If your card was charged, give it a minute and refresh — or call the shop.'))
    }
    history.replaceState(null, '', location.pathname)
  } else if (qs.get('canceled')) {
    banner = h('section', { class: 'panel' }, h('b', null, 'Payment canceled.'), h('p', { class: 'muted small' }, 'No charge was made. Your balance is unchanged.'))
    history.replaceState(null, '', location.pathname)
  }

  let data: PortalData
  try {
    data = await api<PortalData>('portal', { t: token })
  } catch (err) {
    const contact = (err as { contact?: { name?: string; phone?: string } })?.contact
    root.replaceChildren(
      h(
        'div',
        { class: 'portal' },
        h(
          'div',
          { class: 'portal-body' },
          h('section', { class: 'panel' },
            h('h2', null, 'This link is no longer valid'),
            h('p', { class: 'muted' }, contact?.phone
              ? `Ask ${contact.name || 'the shop'} to resend your portal link, or call ${contact.phone}.`
              : 'Ask the shop to resend your portal link.'),
          ),
        ),
      ),
    )
    return
  }

  const business = data.business ?? {}
  const businessName = business.name || 'Your contractor'
  const firstName = String(data.customer.name || '').split(' ')[0] || 'there'
  const invoices = (data.invoices ?? []).filter((i) => i.status !== 'draft')
  const estimates = (data.estimates ?? []).filter((e) => e.status !== 'draft')
  const balance = invoices.reduce((t, i) => t + docBalance(i), 0)
  const today = new Date().toISOString().slice(0, 10)
  const next = (data.jobs ?? [])
    .filter((j) => String(j.date || '') >= today && j.status !== 'invoiced' && j.status !== 'complete')
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0]

  const payButton = (inv: PortalDoc): HTMLElement => {
    const btn = h('button', { class: 'btn btn-primary', type: 'button' }, 'Pay now', icon('arrow', 15)) as HTMLButtonElement
    btn.addEventListener('click', async () => {
      btn.disabled = true
      btn.textContent = 'Opening secure checkout…'
      try {
        const r = await api<{ url: string }>('pay-invoice', { body: { token, invoiceId: inv.id } })
        if (!r.url) throw new Error('No checkout link returned.')
        window.location.href = r.url
      } catch (err) {
        btn.disabled = false
        btn.textContent = 'Pay now'
        toast(err instanceof Error ? err.message : 'Could not open checkout.', 'warn')
      }
    })
    return btn
  }

  const respondButton = (est: PortalDoc, action: 'accept' | 'decline', label: string, primary: boolean): HTMLElement => {
    const btn = h('button', { class: `btn ${primary ? 'btn-primary' : 'btn-ghost'} btn-sm`, type: 'button' }, label) as HTMLButtonElement
    btn.addEventListener('click', async () => {
      btn.disabled = true
      try {
        await api('respond', { body: { token, estimateId: est.id, action } })
        toast(action === 'accept' ? 'Approved — the shop will schedule it' : 'Declined — the shop will call you', action === 'accept' ? 'ok' : 'warn')
        void renderCustomerPortal(root, token)
      } catch (err) {
        btn.disabled = false
        toast(err instanceof Error ? err.message : 'Could not send that.', 'warn')
      }
    })
    return btn
  }

  root.replaceChildren(
    h(
      'div',
      { class: 'portal' },
      h(
        'header',
        { class: 'portal-nav' },
        h(
          'div',
          { class: 'brand' },
          h('span', { class: 'brand-tile' }, 'L'),
          h('span', { class: 'brand-text' }, h('b', null, businessName), h('small', null, 'Customer portal')),
        ),
        business.phone ? h('a', { class: 'btn btn-ghost btn-sm', href: `tel:${business.phone}` }, business.phone) : null,
      ),
      h(
        'div',
        { class: 'portal-body' },
        banner,
        h(
          'section',
          { class: 'portal-hero' },
          h(
            'div',
            null,
            h('span', { class: 'eyebrow' }, 'Your account'),
            h('h1', null, `Hi ${firstName}.`),
            h('p', null, `Your estimates, invoices and visits with ${businessName}.`),
          ),
          h(
            'div',
            { class: 'portal-hero-cards' },
            next
              ? h('div', { class: 'ph-card' }, h('span', { class: 'field-label' }, 'Next visit'), h('b', null, fmtDay(String(next.date))), h('span', null, next.title || 'Scheduled work'))
              : h('div', { class: 'ph-card' }, h('span', { class: 'field-label' }, 'Next visit'), h('b', null, 'Nothing booked'), h('span', null, business.phone ? `Call ${business.phone} to schedule` : 'Call the shop to schedule')),
            h(
              'div',
              { class: `ph-card${balance > 0 ? ' has-balance' : ''}` },
              h('span', { class: 'field-label' }, 'Balance'),
              h('b', null, money(balance)),
              balance > 0 ? h('span', null, 'Pay by card below') : h('span', null, 'You are all settled'),
            ),
          ),
        ),
        invoices.length
          ? h(
              'section',
              { class: 'portal-panel' },
              h('div', { class: 'panel-head' }, h('h2', null, 'Invoices')),
              h(
                'div',
                { class: 'portal-cards' },
                ...invoices.map((inv) =>
                  h(
                    'article',
                    { class: 'portal-card' },
                    h('div', { class: 'pc-head' }, h('div', null, h('b', null, inv.number || 'Invoice'), h('span', { class: 'muted small' }, inv.due ? `Due ${fmtDay(inv.due)}` : '')), statusBadge(inv.status)),
                    linesBlock(inv),
                    inv.notes ? h('p', { class: 'pc-notes' }, inv.notes) : null,
                    h(
                      'div',
                      { class: 'pc-foot' },
                      h('div', null, h('span', { class: 'field-label' }, 'Balance'), h('b', { class: 'pc-total' }, money(docBalance(inv))), docPaid(inv) > 0 ? h('span', { class: 'muted small' }, `${money(docPaid(inv))} already paid`) : null),
                      docBalance(inv) > 0 ? payButton(inv) : badge('Paid in full', 'ok'),
                    ),
                  ),
                ),
              ),
            )
          : null,
        estimates.length
          ? h(
              'section',
              { class: 'portal-panel' },
              h('div', { class: 'panel-head' }, h('h2', null, 'Estimates')),
              h(
                'div',
                { class: 'portal-cards' },
                ...estimates.map((est) =>
                  h(
                    'article',
                    { class: 'portal-card' },
                    h('div', { class: 'pc-head' }, h('div', null, h('b', null, est.number || 'Estimate'), h('span', { class: 'muted small' }, est.date ? fmtDay(est.date) : '')), statusBadge(est.status)),
                    linesBlock(est),
                    est.notes ? h('p', { class: 'pc-notes' }, est.notes) : null,
                    h(
                      'div',
                      { class: 'pc-foot' },
                      h('b', { class: 'pc-total' }, money(Number(est.total || 0))),
                      est.status === 'sent'
                        ? h('div', { class: 'pc-actions' }, respondButton(est, 'decline', 'Not now', false), respondButton(est, 'accept', 'Approve & schedule', true))
                        : null,
                    ),
                  ),
                ),
              ),
            )
          : null,
        !invoices.length && !estimates.length
          ? h('section', { class: 'panel' }, h('p', { class: 'empty-inline' }, 'Nothing on your account right now.'))
          : null,
        h(
          'footer',
          { class: 'portal-foot' },
          h('span', null, [businessName, business.phone, business.email].filter(Boolean).join(' · ')),
          h('span', { class: 'muted small' }, 'Card payments run through Stripe’s secure checkout. Powered by Ledgerline.'),
        ),
      ),
    ),
  )
}
