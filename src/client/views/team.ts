import { store } from '../store.ts'
import { uid } from '../seed.ts'
import { ALL_PERMISSIONS, type Permission, type Role, type User } from '../types.ts'
import {
  avatar,
  badge,
  field,
  h,
  icon,
  openModal,
  pageHead,
  selectInput,
  textInput,
  toast,
} from '../ui.ts'
import { userName } from './common.ts'

const PERMISSION_GROUPS: { title: string; ids: Permission[] }[] = [
  { title: 'Money', ids: ['view.invoices', 'edit.invoices', 'record.payment', 'view.estimates', 'edit.estimates'] },
  { title: 'People & work', ids: ['view.customers', 'edit.customers', 'view.schedule', 'edit.schedule', 'complete.job', 'view.team', 'edit.team'] },
  { title: 'Catalog & forms', ids: ['view.catalog', 'edit.catalog', 'view.forms', 'edit.forms'] },
  { title: 'Company', ids: ['view.dashboard', 'view.reports', 'view.proof', 'view.reviews', 'view.portal', 'manage.settings'] },
]

export function openRoleForm(existing?: Role): void {
  const name = textInput(existing?.name ?? '', 'Field Lead')
  const blurb = textInput(existing?.blurb ?? '', 'What this seat is responsible for')
  let permissions = new Set<Permission>(existing?.permissions ?? [])
  const grid = h('div', { class: 'perm-grid' })
  let closeModal = (): void => {}

  const draw = (): void => {
    grid.replaceChildren(
      ...PERMISSION_GROUPS.map((group) =>
        h(
          'div',
          { class: 'perm-group' },
          h('span', { class: 'field-label' }, group.title),
          ...group.ids.map((id) => {
            const label = ALL_PERMISSIONS.find((p) => p.id === id)?.label ?? id
            return h(
              'label',
              { class: 'check-row tight' },
              h('input', {
                type: 'checkbox',
                checked: permissions.has(id),
                onchange: (e: Event) => {
                  if ((e.target as HTMLInputElement).checked) permissions.add(id)
                  else permissions.delete(id)
                },
              }),
              h('span', null, label),
            )
          }),
        ),
      ),
    )
  }
  draw()

  const save = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        if (!name.value.trim()) {
          toast('Name the role', 'warn')
          return
        }
        if (!permissions.size) {
          toast('Give the role at least one permission', 'warn')
          return
        }
        store.update((s) => {
          if (existing) {
            const found = s.roles.find((r) => r.id === existing.id)
            if (found) {
              found.name = name.value.trim()
              found.blurb = blurb.value
              found.permissions = [...permissions]
            }
          } else {
            s.roles.push({
              id: uid('role'),
              name: name.value.trim(),
              blurb: blurb.value,
              permissions: [...permissions],
              builtin: false,
            })
          }
        })
        toast(existing ? 'Role updated' : 'Custom role created')
        closeModal()
      },
    },
    existing ? 'Save role' : 'Create role',
  )

  const modal = openModal(
    existing ? `Edit ${existing.name}` : 'New custom role',
    h('div', { class: 'role-editor' }, h('div', { class: 'form-grid two' }, field('Role name', name), field('Responsibility', blurb)), grid),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
    { wide: true },
  )
  closeModal = modal.close
}

export function deleteRole(role: Role): void {
  if (role.id === 'owner') {
    toast("The Owner role can't be deleted.", 'warn')
    return
  }
  const assigned = store.state.users.filter((u) => u.roleId === role.id)
  if (assigned.length) {
    toast(`That role is still assigned to ${assigned.map((u) => u.name).join(', ')}. Move them to another role first.`, 'warn')
    return
  }
  let closeModal = (): void => {}
  const confirmBtn = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        store.update((s) => {
          s.roles = s.roles.filter((r) => r.id !== role.id)
        })
        toast(`Role "${role.name}" deleted`)
        closeModal()
      },
    },
    'Delete role',
  )
  const modal = openModal(
    `Delete ${role.name}?`,
    h('p', { class: 'muted' }, 'The role disappears from Team & roles and the seat picker. Nobody is assigned to it, so nobody loses access. This cannot be undone.'),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), confirmBtn),
  )
  closeModal = modal.close
}

export function openUserForm(): void {
  const name = textInput('', 'First last')
  const phone = textInput('', '(518) 555-0000', 'tel')
  const email = textInput('', 'name@example.com', 'email')
  const pw = textInput('', 'At least 6 characters', 'password')
  const role = selectInput(store.state.roles.map((r) => r.name), 'Technician')
  const isTech = h('input', { type: 'checkbox' })
  let closeModal = (): void => {}

  const save = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        if (!name.value.trim()) {
          toast('Name the person', 'warn')
          return
        }
        if (store.isLive) {
          if (!email.value.trim() || !email.value.includes('@')) {
            toast('A team member needs an email to sign in with.', 'warn')
            return
          }
          if (pw.value.length < 6) {
            toast('Set a password of at least 6 characters.', 'warn')
            return
          }
        }
        const pickedRole = store.state.roles.find((r) => r.name === role.value)
        const user: User = {
          id: uid('user'),
          name: name.value.trim(),
          phone: phone.value,
          email: email.value,
          roleId: pickedRole?.id ?? 'tech',
          color: ['#ff6a13', '#3d8fb0', '#8a6bbf', '#c9a227', '#4f9d69', '#d2553f'][Math.floor(Math.random() * 6)]!,
          tech: isTech.checked,
        }
        if (store.isLive) {
          store.addTeamMember(user, pw.value)
          toast(`${user.name} can sign in with the password you set`)
        } else {
          store.update((s) => {
            s.users.push(user)
          })
          toast(`${user.name} can sign in now`)
        }
        closeModal()
      },
    },
    'Add seat',
  )

  const modal = openModal(
    'Add a seat',
    h(
      'div',
      { class: 'form-grid' },
      field('Name', name),
      field('Phone', phone),
      field('Email', email),
      store.isLive ? field('Password', pw, 'They sign in with this password.') : null,
      field('Role', role),
      h('label', { class: 'check-row' }, isTech, h('span', null, 'Goes out on jobs (shows in the crew picker)')),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
  )
  closeModal = modal.close
}

export function teamView(): HTMLElement {
  const s = store.state
  const canManage = store.can('edit.team')
  const canRoles = store.can('manage.settings')

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Team & roles', 'One login per seat. The app opens differently for a technician than it does for the office.', [
      canManage ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: openUserForm }, icon('plus', 16), 'Add seat') : null,
      canRoles ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openRoleForm() }, icon('shield', 16), 'New role') : null,
    ]),
    store.isLive
      ? null
      : h(
          'section',
          { class: 'panel seat-switcher' },
          h(
            'div',
            null,
            h('span', { class: 'field-label' }, 'Demo seat switcher'),
            h('h2', null, `Signed in as ${store.me.name}`),
            h('p', { class: 'muted small' }, `${store.myRole.name} · ${store.myRole.permissions.length} permissions. Change the seat and the whole app re-opens for that role.`),
          ),
          h(
            'div',
            { class: 'seat-list' },
            ...s.users.map((u) =>
              h(
                'button',
                {
                  class: `seat${u.id === s.currentUserId ? ' is-on' : ''}`,
                  type: 'button',
                  onclick: () => {
                    store.update((st) => {
                      st.currentUserId = u.id
                    })
                    store.setUI({ section: 'dashboard', customerId: null, estimateId: null, invoiceId: null })
                    toast(`Now viewing as ${u.name}`)
                  },
                },
                avatar(u.name, u.color, 28),
                h('span', null, h('b', null, u.name), h('small', null, store.roleOf(u).name)),
              ),
            ),
          ),
        ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Seats'), badge(`${s.users.length} people`, 'neutral')),
      h(
        'div',
        { class: 'table seat-table' },
        h(
          'div',
          { class: 'table-head' },
          h('span', null, 'Person'),
          h('span', null, 'Role'),
          h('span', null, 'Contact'),
          h('span', null, 'Sees money'),
          h('span', null, 'On the truck'),
        ),
        ...s.users.map((u) => {
          const role = store.roleOf(u)
          const roleSelect = selectInput(s.roles.map((r) => r.name), role.name)
          roleSelect.disabled = !canRoles
          roleSelect.addEventListener('change', () => {
            const picked = s.roles.find((r) => r.name === roleSelect.value)
            if (!picked) return
            store.update((st) => {
              const found = st.users.find((x) => x.id === u.id)
              if (found) found.roleId = picked.id
            })
            toast(`${u.name} is now ${picked.name}`)
          })
          return h(
            'div',
            { class: 'table-row seat-row' },
            h('div', { class: 'cell-person' }, avatar(u.name, u.color, 30), h('div', null, h('b', null, u.name), h('span', { class: 'muted small seat-email' }, u.email))),
            h('div', { class: 'seat-role' }, roleSelect),
            h('div', { class: 'cell-stack' }, h('span', null, u.phone), h('span', { class: 'muted small' }, userName(u.id) === u.name ? 'Active' : '')),
            h('div', null, role.permissions.includes('view.invoices') ? badge('Yes', 'ok') : badge('No', 'muted')),
            h('div', null, u.tech ? badge('Crew', 'info') : badge('Office', 'neutral')),
          )
        }),
      ),
    ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Roles'), h('span', { class: 'muted small' }, canRoles ? 'Tap a role to change what it can do' : 'Only the owner edits roles')),
      h(
        'div',
        { class: 'role-grid' },
        ...s.roles.map((role) =>
          h(
            'article',
            { class: `role-card${role.id === store.myRole.id ? ' is-mine' : ''}` },
            h(
              'div',
              { class: 'role-card-head' },
              h('b', null, role.name),
              role.builtin ? badge('Built-in', 'neutral') : badge('Custom', 'ok'),
            ),
            h('p', { class: 'muted small' }, role.blurb),
            h(
              'div',
              { class: 'perm-chips' },
              ...role.permissions.slice(0, 5).map((p) => h('span', { class: 'chip chip-sm' }, ALL_PERMISSIONS.find((x) => x.id === p)?.label ?? p)),
              role.permissions.length > 5 ? h('span', { class: 'chip chip-sm' }, `+${role.permissions.length - 5}`) : null,
            ),
            h(
              'div',
              { class: 'role-card-foot' },
              h('span', { class: 'muted small' }, `${s.users.filter((u) => u.roleId === role.id).length} people`),
              canRoles ? h('button', { class: 'text-link', type: 'button', onclick: () => openRoleForm(role) }, 'Edit', icon('edit', 13)) : null,
              canRoles && role.id !== 'owner'
                ? h('button', { class: 'text-link', type: 'button', onclick: () => deleteRole(role) }, 'Delete', icon('trash', 13))
                : null,
            ),
          ),
        ),
      ),
    ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Permission matrix'), h('span', { class: 'muted small' }, 'Every switch, every seat')),
      h(
        'div',
        { class: 'matrix-scroll' },
        h(
          'div',
          { class: 'matrix', style: `grid-template-columns: 220px repeat(${s.roles.length}, minmax(96px, 1fr))` },
          h('div', { class: 'm-head' }, 'Permission'),
          ...s.roles.map((r) => h('div', { class: 'm-head' }, r.name)),
          ...ALL_PERMISSIONS.flatMap((p) => [
            h('div', { class: 'm-cell m-label' }, p.label),
            ...s.roles.map((r) =>
              h(
                'div',
                { class: 'm-cell' },
                r.permissions.includes(p.id) ? h('span', { class: 'm-yes' }, icon('check', 14)) : h('span', { class: 'm-no' }, '—'),
              ),
            ),
          ]),
        ),
      ),
    ),
  )
}
