import { store } from '../store.ts'
import { uid } from '../seed.ts'
import type { CatalogItem, ItemKind } from '../types.ts'
import {
  badge,
  field,
  h,
  icon,
  money,
  openModal,
  pageHead,
  searchBox,
  selectInput,
  textInput,
  toast,
  textarea,
} from '../ui.ts'

const TABS: { id: ItemKind; label: string; blurb: string }[] = [
  { id: 'service', label: 'Services', blurb: 'Labor and visits. This is what the sweep, the inspection and the sweep-up cost.' },
  { id: 'product', label: 'Products', blurb: 'Parts and goods that leave the truck: caps, liners, alarms.' },
  { id: 'warranty', label: 'Warranties & plans', blurb: 'Recurring plans and coverage. Sold once, renewed forever.' },
]

export function openItemForm(existing?: CatalogItem, kind?: ItemKind): void {
  const name = textInput(existing?.name ?? '', 'Chimney Sweep')
  const description = textarea(existing?.description ?? '', 'What the customer gets')
  const price = textInput(String(existing?.price ?? ''), '129', 'number')
  const unit = textInput(existing?.unit ?? 'each', 'each / per ft / per vent')
  const iconInput = textInput(existing?.icon ?? '🧰', 'Emoji')
  const kindSelect = selectInput(['service', 'product', 'warranty'], existing?.kind ?? kind ?? 'service')

  let closeModal = (): void => {}

  const save = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        if (!name.value.trim()) {
          toast('Name it first', 'warn')
          return
        }
        const payload = {
          name: name.value.trim(),
          description: description.value.trim(),
          price: Math.max(0, Number(price.value) || 0),
          unit: unit.value.trim() || 'each',
          icon: iconInput.value.trim() || '🧰',
          kind: kindSelect.value as ItemKind,
        }
        store.update((s) => {
          if (existing) {
            const found = s.catalog.find((i) => i.id === existing.id)
            if (found) Object.assign(found, payload)
          } else {
            s.catalog.unshift({ id: uid('item'), ...payload })
          }
        })
        toast(existing ? 'Item updated' : 'Item added to the list')
        closeModal()
      },
    },
    existing ? 'Save item' : 'Add to list',
  )

  const modal = openModal(
    existing ? 'Edit item' : 'New item',
    h(
      'div',
      { class: 'form-grid' },
      field('Name', name),
      field('Description', description),
      field('Price', price),
      field('Unit', unit, 'How it is sold: each, per ft, per vent, per year'),
      field('Category', kindSelect),
      field('Picture icon', iconInput, 'Keeps the estimate scannable on a phone'),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
  )
  closeModal = modal.close
}

export function catalogView(): HTMLElement {
  const s = store.state
  const canEdit = store.can('edit.catalog')
  const tab = TABS.find((t) => t.id === store.ui.catalogTab) ?? TABS[0]!
  const query = store.ui.search.toLowerCase()
  const items = s.catalog.filter(
    (i) => i.kind === tab.id && (!query || `${i.name} ${i.description}`.toLowerCase().includes(query)),
  )

  const counts = (kind: ItemKind): number => s.catalog.filter((i) => i.kind === kind).length

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Item list', 'Services, products and warranties, kept apart so the estimate stays honest.', [
      canEdit ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openItemForm(undefined, tab.id) }, icon('plus', 16), 'New item') : null,
    ]),
    h(
      'div',
      { class: 'crm-tabs' },
      h(
        'div',
        { class: 'segmented' },
        ...TABS.map((t) =>
          h(
            'button',
            { class: `seg${store.ui.catalogTab === t.id ? ' is-on' : ''}`, type: 'button', onclick: () => store.setUI({ catalogTab: t.id, search: '' }) },
            t.label,
            h('span', { class: 'seg-count' }, String(counts(t.id))),
          ),
        ),
      ),
      searchBox('Search the list…', store.ui.search, (v) => store.setUI({ search: v })),
    ),
    h('p', { class: 'section-note' }, tab.blurb),
    h(
      'div',
      { class: 'item-grid' },
      ...items.map((item) =>
        h(
          'article',
          { class: 'item-card' },
          h('div', { class: 'item-thumb' }, item.icon),
          h('div', { class: 'item-body' }, h('b', null, item.name), h('p', null, item.description)),
          h(
            'div',
            { class: 'item-foot' },
            h('b', { class: 'item-price' }, money(item.price), h('span', null, ` / ${item.unit}`)),
            h(
              'div',
              { class: 'item-actions' },
              canEdit
                ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Edit ${item.name}`, onclick: () => openItemForm(item) }, icon('edit', 15))
                : null,
              canEdit
                ? h(
                    'button',
                    {
                      class: 'icon-btn',
                      type: 'button',
                      'aria-label': `Delete ${item.name}`,
                      onclick: () => {
                        store.update((st) => {
                          st.catalog = st.catalog.filter((i) => i.id !== item.id)
                        })
                        toast('Removed from the list', 'warn')
                      },
                    },
                    icon('trash', 15),
                  )
                : null,
            ),
          ),
        ),
      ),
      items.length ? null : h('p', { class: 'empty-inline' }, 'Nothing here yet.'),
    ),
    h(
      'div',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'How the list gets used'), badge('Saved anywhere', 'info')),
      h(
        'div',
        { class: 'three-col' },
        h('div', null, h('b', null, 'On an estimate'), h('p', { class: 'muted small' }, 'Pull a saved item, set the quantity, and the line writes itself — icon, description and price included.')),
        h('div', null, h('b', null, 'Saved from a ticket'), h('p', { class: 'muted small' }, 'Wrote a custom line at the kitchen table? Tick “save to item list” and it is there forever.')),
        h('div', null, h('b', null, 'Discounts'), h('p', { class: 'muted small' }, 'Percentage discounts are applied at the bottom of the estimate or invoice, never by fudging the price.')),
      ),
    ),
  )
}
