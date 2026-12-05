import { store, type Section } from './store.ts'
import type { Permission } from './types.ts'
import { avatar, h, icon, toast } from './ui.ts'
import { dashboardView } from './views/dashboard.ts'
import { customersView } from './views/customers.ts'
import { estimatesView } from './views/estimates.ts'
import { invoicesView } from './views/invoices.ts'
import { catalogView } from './views/catalog.ts'
import { formsView } from './views/forms.ts'
import { reportsView } from './views/reports.ts'
import { proofView } from './views/proof.ts'
import { reviewsView } from './views/reviews.ts'
import { teamView } from './views/team.ts'
import { settingsView } from './views/settings.ts'
import { portalView } from './views/portal.ts'

interface NavItem {
  id: Section
  label: string
  icon: string
  perm: Permission
  short: string
}

const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'Run the shop',
    items: [
      { id: 'dashboard', label: 'Dashboard', short: 'Home', icon: 'gauge', perm: 'view.dashboard' },
      { id: 'customers', label: 'Clients & jobs', short: 'Clients', icon: 'users', perm: 'view.customers' },
      { id: 'estimates', label: 'Estimates', short: 'Quotes', icon: 'doc', perm: 'view.estimates' },
      { id: 'invoices', label: 'Invoices', short: 'Money', icon: 'dollar', perm: 'view.invoices' },
    ],
  },
  {
    title: 'Build the shop',
    items: [
      { id: 'catalog', label: 'Item list', short: 'Items', icon: 'box', perm: 'view.catalog' },
      { id: 'forms', label: 'Forms', short: 'Forms', icon: 'clipboard', perm: 'view.forms' },
      { id: 'proof', label: 'Proofline', short: 'Proof', icon: 'camera', perm: 'view.proof' },
      { id: 'reviews', label: 'Reviewline', short: 'Reviews', icon: 'star', perm: 'view.reviews' },
      { id: 'reports', label: 'Reports', short: 'Reports', icon: 'chart', perm: 'view.reports' },
    ],
  },
  {
    title: 'People',
    items: [
      { id: 'team', label: 'Team & roles', short: 'Team', icon: 'shield', perm: 'view.team' },
      { id: 'settings', label: 'Settings', short: 'Settings', icon: 'gear', perm: 'manage.settings' },
    ],
  },
]

const ALL_ITEMS = NAV.flatMap((g) => g.items)

export function sectionTitle(id: Section): string {
  return ALL_ITEMS.find((i) => i.id === id)?.label ?? 'Dashboard'
}

export function navigate(section: Section): void {
  store.setUI({ section, customerId: null, estimateId: null, invoiceId: null, proofId: null, search: '', boardTech: '' })
  document.body.classList.remove('rail-open')
}

function firstPermitted(): Section {
  return ALL_ITEMS.find((i) => store.can(i.perm))?.id ?? 'dashboard'
}

function renderSection(section: Section): HTMLElement {
  switch (section) {
    case 'customers':
      return customersView()
    case 'estimates':
      return estimatesView()
    case 'invoices':
      return invoicesView()
    case 'catalog':
      return catalogView()
    case 'forms':
      return formsView()
    case 'proof':
      return proofView()
    case 'reviews':
      return reviewsView()
    case 'reports':
      return reportsView()
    case 'team':
      return teamView()
    case 'settings':
      return settingsView()
    default:
      return dashboardView()
  }
}

export function appView(): HTMLElement {
  if (store.ui.section === 'portal' && store.can('view.portal')) return portalView()

  const requested = store.ui.section
  const meta = ALL_ITEMS.find((i) => i.id === requested)
  const active: Section = meta && store.can(meta.perm) ? requested : firstPermitted()

  const rail = h(
    'aside',
    { class: 'rail' },
    h(
      'a',
      { class: 'brand rail-brand', href: '#/' },
      h('span', { class: 'brand-tile' }, '1T'),
      h('span', { class: 'brand-text' }, h('b', null, 'LEDGERLINE'), h('small', null, 'LEONLINK presents · by OneTruck')),
    ),
    h(
      'nav',
      { class: 'rail-nav' },
      ...NAV.map((group) => {
        const items = group.items.filter((i) => store.can(i.perm))
        if (!items.length) return null
        return h(
          'div',
          { class: 'nav-group' },
          h('span', { class: 'nav-title' }, group.title),
          ...items.map((item) =>
            h(
              'button',
              {
                class: `nav-item${active === item.id ? ' is-on' : ''}`,
                type: 'button',
                onclick: () => navigate(item.id),
              },
              icon(item.icon, 18),
              h('span', null, item.label),
            ),
          ),
        )
      }),
    ),
    h(
      'div',
      { class: 'rail-foot' },
      store.can('view.portal')
        ? h(
            'button',
            { class: 'rail-portal', type: 'button', onclick: () => store.setUI({ section: 'portal' }) },
            icon('portal', 17),
            h('div', null, h('b', null, 'Customer portal'), h('span', null, store.state.customers.find((c) => c.id === store.state.portalCustomerId)?.name ?? 'Preview')),
          )
        : null,
      store.isLive
        ? h(
            'div',
            { class: 'rail-demo' },
            h('span', { class: 'dot' }),
            h('span', null, `Live · ${String(store.meta?.business?.name ?? 'OneTruck')}`),
          )
        : h(
            'div',
            { class: 'rail-demo' },
            h('span', { class: 'dot' }),
            h('span', null, 'Demo · saved in this browser'),
          ),
      h('a', { class: 'rail-site', href: '#/' }, 'Back to launch page', icon('arrow', 14)),
    ),
  )

  const roleSelect = h('select', { class: 'role-select', 'aria-label': 'Signed in as' })
  for (const user of store.state.users) {
    roleSelect.appendChild(h('option', { value: user.id }, `${user.name} · ${store.roleOf(user).name}`))
  }
  roleSelect.value = store.state.currentUserId
  roleSelect.addEventListener('change', () => {
    const picked = store.state.users.find((u) => u.id === roleSelect.value)
    if (!picked) return
    store.update((s) => {
      s.currentUserId = picked.id
    })
    store.setUI({ section: 'dashboard', customerId: null, estimateId: null, invoiceId: null })
    toast(`Signed in as ${picked.name} · ${store.roleOf(picked).name}`)
  })

  const header = h(
    'header',
    { class: 'topbar' },
    h(
      'button',
      {
        class: 'icon-btn rail-toggle',
        type: 'button',
        'aria-label': 'Menu',
        onclick: () => document.body.classList.toggle('rail-open'),
      },
      icon('users', 18),
    ),
    h(
      'div',
      { class: 'topbar-title' },
      h('h1', null, sectionTitle(active)),
      h('span', { class: 'topbar-sub' }, store.myRole.blurb || store.myRole.name),
    ),
    h(
      'div',
      { class: 'topbar-right' },
      h('span', { class: `net-dot ${navigator.onLine ? 'on' : 'off'}` }, h('i', null), navigator.onLine ? 'Online' : 'Offline'),
      store.isLive
        ? h(
            'span',
            { class: 'role-pick' },
            h('span', { class: 'field-label' }, 'Signed in as'),
            h('b', null, `${store.me.name} · ${store.myRole.name}`),
          )
        : h('label', { class: 'role-pick' }, h('span', { class: 'field-label' }, 'Signed in as'), roleSelect),
      store.isLive
        ? h(
            'button',
            {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: async () => {
                await store.exitLive()
                location.hash = '#/'
              },
            },
            'Sign out',
          )
        : null,
      h('button', {
        class: 'avatar-btn',
        type: 'button',
        title: 'Your profile',
        onclick: () => {
          if (store.can('view.team')) navigate('team')
          else toast(`${store.me.name} · ${store.myRole.name}`)
        },
      }, avatar(store.me.name, store.me.color, 34)),
    ),
  )

  return h(
    'div',
    { class: 'app' },
    rail,
    h('div', { class: 'app-main' }, header, h('main', { class: 'view', id: 'view' }, renderSection(active))),
    h('div', { class: 'rail-scrim', onclick: () => document.body.classList.remove('rail-open') }),
  )
}
