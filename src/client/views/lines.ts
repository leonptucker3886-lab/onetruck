import { store } from '../store.ts'
import { uid } from '../seed.ts'
import type { CatalogItem, ItemKind, Line } from '../types.ts'
import {
  field,
  fill,
  h,
  icon,
  money,
  openModal,
  searchBox,
  selectInput,
  textarea,
  textInput,
  toast,
} from '../ui.ts'

/** Editable line-item table shared by estimates and invoices. */
export function lineTable(
  lines: Line[],
  onChange: (mutate: (lines: Line[]) => void) => void,
  canEdit: boolean,
  onAdd: () => void,
  onCustom: () => void,
): HTMLElement {
  const rows = lines.map((line) => {
    const qty = h('input', {
      class: 'cell-input num',
      type: 'number',
      min: '0',
      step: '1',
      value: String(line.qty),
      'aria-label': `Quantity for ${line.name}`,
      disabled: !canEdit,
      onchange: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value)
        if (Number.isFinite(v) && v >= 0) onChange(() => { line.qty = v })
      },
    })
    const price = h('input', {
      class: 'cell-input num',
      type: 'number',
      min: '0',
      step: '0.01',
      value: String(line.price),
      'aria-label': `Price for ${line.name}`,
      disabled: !canEdit,
      onchange: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value)
        if (Number.isFinite(v) && v >= 0) onChange(() => { line.price = v })
      },
    })
    return h(
      'div',
      { class: 'line-row' },
      h(
        'div',
        { class: 'line-desc' },
        h('span', { class: 'line-thumb', title: line.kind }, line.icon),
        h(
          'div',
          null,
          h('b', null, line.name),
          h('span', { class: 'line-sub' }, line.description || 'No description'),
          h('span', { class: `line-kind kind-${line.kind}` }, line.kind),
        ),
      ),
      h('div', { class: 'line-cell qty' }, h('span', { class: 'cell-label' }, 'Qty'), qty),
      h('div', { class: 'line-cell price' }, h('span', { class: 'cell-label' }, 'Price'), h('span', { class: 'money-input' }, '$', price)),
      h('b', { class: 'line-total' }, money(line.qty * line.price)),
      canEdit
        ? h(
            'button',
            {
              class: 'icon-btn line-del',
              type: 'button',
              'aria-label': `Remove ${line.name}`,
              onclick: () => onChange((list) => { list.splice(list.indexOf(line), 1) }),
            },
            icon('trash', 15),
          )
        : null,
    )
  })

  return h(
    'div',
    { class: 'line-table' },
    h(
      'div',
      { class: 'line-head' },
      h('span', null, 'Item'),
      h('span', { class: 'line-cell qty' }, 'Qty'),
      h('span', { class: 'line-cell price' }, 'Unit price'),
      h('span', { class: 'line-total' }, 'Total'),
      canEdit ? h('span', null, '') : null,
    ),
    ...rows,
    lines.length === 0 ? h('p', { class: 'empty-inline' }, 'No lines yet. Pull something from the item list.') : null,
    canEdit
      ? h(
          'div',
          { class: 'line-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: onAdd }, icon('plus', 15), 'Add from item list'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: onCustom }, icon('edit', 15), 'Write a custom line'),
          h('span', { class: 'muted small' }, 'Custom lines can be saved straight to the item list.'),
        )
      : null,
  )
}

const KIND_LABEL: Record<ItemKind, string> = { service: 'Services', product: 'Products', warranty: 'Warranties', material: 'Materials' }

export function openItemPicker(onPick: (item: CatalogItem, qty: number) => void): void {
  let kind: ItemKind = 'service'
  let query = ''
  let qty = 1

  const list = h('div', { class: 'picker-list' })
  const tabs = h('div', { class: 'segmented' })

  const draw = (): void => {
    tabs.replaceChildren(
      ...(['service', 'product', 'warranty', 'material'] as ItemKind[]).map((k) =>
        h('button', { class: `seg${kind === k ? ' is-on' : ''}`, type: 'button', onclick: () => { kind = k; draw() } }, KIND_LABEL[k]),
      ),
    )
    const items = store.state.catalog.filter(
      (i) => i.kind === kind && (!query || `${i.name} ${i.description}`.toLowerCase().includes(query.toLowerCase())),
    )
    fill(
      list,
      ...items.map((item) =>
        h(
          'button',
          {
            class: 'picker-row',
            type: 'button',
            onclick: () => {
              onPick(item, qty)
              toast(`${item.name} × ${qty} added`, 'ok')
            },
          },
          h('span', { class: 'line-thumb' }, item.icon),
          h('div', { class: 'picker-main' }, h('b', null, item.name), h('span', null, item.description), h('span', { class: 'muted small' }, `${money(item.price)} ${item.unit}`)),
          icon('plus', 16),
        ),
      ),
      items.length ? null : h('p', { class: 'empty-inline' }, 'Nothing in this category matches.'),
    )
  }

  draw()

  const qtyInput = textInput('1', '', 'number')
  qtyInput.style.maxWidth = '90px'
  qtyInput.addEventListener('input', () => {
    qty = Math.max(1, Number(qtyInput.value) || 1)
  })

  openModal(
    'Item list',
    h(
      'div',
      { class: 'picker' },
      searchBox('Search services, products, materials…', '', (v) => { query = v; draw() }),
      h('div', { class: 'picker-tools' }, tabs, h('label', { class: 'qty-inline' }, h('span', { class: 'field-label' }, 'Qty each add'), qtyInput)),
      list,
    ),
    null,
    { wide: true },
  )
}

export function openCustomLine(onSave: (line: Line, saveToCatalog: boolean) => void): void {
  const name = textInput('', 'Chimney cap — custom fabricated')
  const description = textInput('', 'What the customer is paying for')
  const price = textInput('0', '', 'number')
  const qty = textInput('1', '', 'number')
  const iconInput = textInput('📦', 'Emoji or short label')
  const kind = selectInput(['service', 'product', 'warranty', 'material'], 'service')
  const save = h('input', { type: 'checkbox', checked: true })

  let closeModal = (): void => {}

  const submit = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        if (!name.value.trim()) {
          toast('Name the line first', 'warn')
          return
        }
        const line: Line = {
          id: uid('ln'),
          itemId: null,
          kind: kind.value as ItemKind,
          name: name.value.trim(),
          description: description.value.trim(),
          qty: Math.max(1, Number(qty.value) || 1),
          price: Math.max(0, Number(price.value) || 0),
          icon: iconInput.value.trim() || '📦',
        }
        onSave(line, save.checked)
        closeModal()
      },
    },
    'Add line',
  )

  const modal = openModal(
    'Custom line',
    h(
      'div',
      { class: 'form-grid' },
      field('Name', name),
      field('Description', description, 'Shows under the name on the estimate'),
      field('Quantity', qty),
      field('Unit price', price),
      field('Category', kind),
      field('Picture icon', iconInput, 'An emoji is enough — keeps the estimate readable'),
      h('label', { class: 'check-row' }, save, h('span', null, 'Also save this to the item list')),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), submit),
  )
  closeModal = modal.close
}

export function discountMenu(current: number, onChange: (pct: number) => void): HTMLElement {
  const options = [0, 5, 10, 15, 20, 25]
  const select = h('select', { class: 'input inline-select', 'aria-label': 'Discount percentage' })
  for (const p of options) select.appendChild(h('option', { value: String(p) }, p === 0 ? 'No discount' : `${p}% off`))
  if (!options.includes(current)) {
    const opt = h('option', { value: String(current) }, `${current}% off`)
    select.appendChild(opt)
  }
  select.value = String(current)
  select.addEventListener('change', () => onChange(Number(select.value)))
  return h('div', { class: 'discount-menu' }, h('span', { class: 'field-label' }, 'Discount'), select)
}

export function notesBlock(value: string, canEdit: boolean, onChange: (v: string) => void): HTMLElement {
  if (!canEdit) return value ? h('p', { class: 'doc-notes' }, value) : h('span', {})
  const area = textarea(value, 'Scope notes, warranty terms, what is not included…')
  area.addEventListener('change', () => onChange(area.value))
  return h('div', { class: 'field doc-notes-field' }, h('span', { class: 'field-label' }, 'Notes for the customer'), area)
}
