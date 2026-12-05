import { store } from '../store.ts'
import { uid } from '../seed.ts'
import type { FieldType, FormField, FormSubmission, FormTemplate } from '../types.ts'
import {
  badge,
  field,
  fmtDay,
  fill,
  fromNow,
  h,
  icon,
  openModal,
  pageHead,
  selectInput,
  textarea,
  textInput,
  toast,
} from '../ui.ts'
import { custName } from './common.ts'
import { FORM_LIBRARY, type LibraryForm } from './form-library.ts'

const FIELD_TYPES: { id: FieldType; label: string }[] = [
  { id: 'text', label: 'Short text' },
  { id: 'textarea', label: 'Paragraph' },
  { id: 'number', label: 'Number' },
  { id: 'select', label: 'Dropdown' },
  { id: 'checkbox', label: 'Checkbox' },
  { id: 'date', label: 'Date' },
  { id: 'photo', label: 'Photo' },
  { id: 'signature', label: 'Signature' },
]

/**
 * A filed submission carries a snapshot of the form as it looked when filled
 * (name + field labels/types) inside `values`, under a reserved key. That way
 * editing or deleting the form later never rewrites history, and the snapshot
 * rides the existing submission record — no extra backend field needed.
 */
const SNAPSHOT_KEY = '__snapshot'

interface Snapshot {
  name: string
  fields: { id: string; label: string; type: FieldType }[]
}

function snapshotOf(template: FormTemplate): string {
  const snap: Snapshot = {
    name: template.name,
    fields: template.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
  }
  return JSON.stringify(snap)
}

/** Display name for a filed form, even if the template was later renamed/deleted. */
export function submissionTitle(sub: FormSubmission): string {
  return readSnapshot(sub)?.name ?? store.state.forms.find((f) => f.id === sub.templateId)?.name ?? 'Form'
}

/** Answer count excluding reserved keys like the snapshot. */
export function submissionAnswerCount(sub: FormSubmission): number {
  return Object.keys(sub.values).filter((k) => !k.startsWith('__')).length
}

function readSnapshot(sub: FormSubmission): Snapshot | null {
  try {
    const raw = sub.values[SNAPSHOT_KEY]
    if (!raw) return null
    const parsed = JSON.parse(raw) as Snapshot
    return parsed && Array.isArray(parsed.fields) ? parsed : null
  } catch {
    return null
  }
}

/* ---------------- form builder ---------------- */

export function openFormBuilder(existing?: FormTemplate): void {
  const name = textInput(existing?.name ?? '', 'Sweep Close-Out')
  const description = textInput(existing?.description ?? '', 'When the crew should use this form')
  let fields: FormField[] = existing ? existing.fields.map((f) => ({ ...f })) : []
  const fieldList = h('div', { class: 'builder-fields' })
  let closeModal = (): void => {}

  const move = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= fields.length) return
    const [item] = fields.splice(index, 1)
    fields.splice(target, 0, item!)
    drawFields()
  }

  const drawFields = (): void => {
    fill(
      fieldList,
      ...fields.map((f, index) => {
        const label = textInput(f.label, 'Field label')
        label.addEventListener('input', () => { f.label = label.value })
        const type = selectInput(FIELD_TYPES.map((t) => t.label), FIELD_TYPES.find((t) => t.id === f.type)?.label ?? 'Short text')
        type.addEventListener('change', () => {
          const picked = FIELD_TYPES.find((t) => t.label === type.value)
          if (picked) f.type = picked.id
          drawFields()
        })
        const options = textInput(f.options, 'Option A, Option B, Option C')
        options.addEventListener('input', () => { f.options = options.value })
        return h(
          'div',
          { class: 'builder-row' },
          h('span', { class: 'builder-index' }, String(index + 1)),
          h(
            'div',
            { class: 'builder-inputs' },
            label,
            h('div', { class: 'builder-inline' }, type, f.type === 'select' ? options : null),
            f.type === 'select'
              ? h('span', { class: 'field-hint' }, 'Dropdown choices, separated by commas.')
              : f.type === 'photo'
                ? h('span', { class: 'field-hint' }, 'Crew attaches a photo and can add a note about it.')
                : null,
            h(
              'label',
              { class: 'check-row tight' },
              h('input', {
                type: 'checkbox',
                checked: f.required,
                onchange: (e: Event) => { f.required = (e.target as HTMLInputElement).checked },
              }),
              h('span', null, 'Required'),
            ),
          ),
          h(
            'div',
            { class: 'builder-tools' },
            h('button', {
              class: 'icon-btn', type: 'button', 'aria-label': 'Move field up', title: 'Move up',
              disabled: index === 0 ? true : undefined,
              onclick: () => move(index, -1),
            }, '↑'),
            h('button', {
              class: 'icon-btn', type: 'button', 'aria-label': 'Move field down', title: 'Move down',
              disabled: index === fields.length - 1 ? true : undefined,
              onclick: () => move(index, 1),
            }, '↓'),
            h('button', {
              class: 'icon-btn', type: 'button', 'aria-label': 'Duplicate field', title: 'Duplicate',
              onclick: () => { fields.splice(index + 1, 0, { ...f, id: uid('ff') }); drawFields() },
            }, icon('doc', 14)),
            h('button', {
              class: 'icon-btn', type: 'button', 'aria-label': 'Remove field', title: 'Remove',
              onclick: () => { fields = fields.filter((x) => x.id !== f.id); drawFields() },
            }, icon('trash', 15)),
          ),
        )
      }),
      fields.length ? null : h('p', { class: 'empty-inline' }, 'Add the first field below.'),
    )
  }
  drawFields()

  const addType = selectInput(FIELD_TYPES.map((t) => t.label))
  const addField = h(
    'div',
    { class: 'builder-add' },
    addType,
    h(
      'button',
      {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        onclick: () => {
          const picked = FIELD_TYPES.find((t) => t.label === addType.value) ?? FIELD_TYPES[0]!
          fields.push({ id: uid('ff'), label: '', type: picked.id, options: '', required: false })
          drawFields()
          fieldList.lastElementChild?.querySelector<HTMLInputElement>('input.input')?.focus()
        },
      },
      icon('plus', 15),
      'Add field',
    ),
  )

  const save = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        if (!name.value.trim()) {
          toast('Name the form', 'warn')
          return
        }
        const cleaned = fields
          .filter((f) => f.label.trim())
          .map((f) => ({ ...f, label: f.label.trim(), options: f.type === 'select' ? f.options.trim() : '' }))
        if (!cleaned.length) {
          toast('Add at least one field', 'warn')
          return
        }
        const badSelect = cleaned.find(
          (f) => f.type === 'select' && !f.options.split(',').map((o) => o.trim()).filter(Boolean).length,
        )
        if (badSelect) {
          toast(`“${badSelect.label}” needs dropdown choices`, 'warn')
          return
        }
        store.update((s) => {
          if (existing) {
            const found = s.forms.find((f) => f.id === existing.id)
            if (found) {
              found.name = name.value.trim()
              found.description = description.value.trim()
              found.fields = cleaned
            }
          } else {
            s.forms.push({ id: uid('form'), name: name.value.trim(), description: description.value.trim(), fields: cleaned })
          }
        })
        toast(existing ? 'Form saved' : 'Form built')
        closeModal()
      },
    },
    'Save form',
  )

  const modal = openModal(
    existing ? 'Edit form' : 'Build a form',
    h(
      'div',
      { class: 'form-builder' },
      h('div', { class: 'form-grid two' }, field('Form name', name), field('When to use it', description)),
      h('span', { class: 'field-label' }, 'Fields — use ↑ ↓ to reorder'),
      fieldList,
      addField,
      h('p', { class: 'fine' }, 'Filed copies keep the form as it looked when they were filled, so editing here never changes past submissions.'),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
    { wide: true },
  )
  closeModal = modal.close
}

/* ---------------- fill a form ---------------- */

export function openFormFill(template: FormTemplate, presetJobId?: string): void {
  const customers = store.state.customers
  if (!customers.length) {
    toast('Add a customer first — forms file to a customer', 'warn')
    return
  }
  const jobs = store.state.jobs
  const presetJob = presetJobId ? jobs.find((j) => j.id === presetJobId) : undefined

  const customerSelect = selectInput(customers.map((c) => c.name))
  const startCustomer = presetJob ? customers.findIndex((c) => c.id === presetJob.customerId) : 0
  customerSelect.selectedIndex = Math.max(0, startCustomer)

  const jobSelect = h('select', { class: 'input' })
  let customerJobs: typeof jobs = []
  const drawJobs = (): void => {
    const customer = customers[customerSelect.selectedIndex] ?? customers[0]!
    customerJobs = jobs
      .filter((j) => j.customerId === customer.id)
      .sort((a, b) => b.date.localeCompare(a.date))
    fill(
      jobSelect,
      h('option', { value: '' }, 'No job — file to the customer only'),
      ...customerJobs.map((j) => h('option', { value: j.id }, `${fmtDay(j.date)} · ${j.title}`)),
    )
    if (presetJob && presetJob.customerId === customer.id) jobSelect.value = presetJob.id
  }
  drawJobs()
  customerSelect.addEventListener('change', drawJobs)

  const inputs = new Map<string, () => string>()
  const satisfied = new Map<string, () => boolean>()
  const fieldEls = template.fields.map((f) => {
    const labelText = f.label + (f.required ? ' *' : '')
    if (f.type === 'textarea') {
      const el = textarea('', 'Write it like you would say it')
      inputs.set(f.id, () => el.value.trim())
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, labelText), el)
    }
    if (f.type === 'select') {
      const el = selectInput(['—', ...f.options.split(',').map((o) => o.trim()).filter(Boolean)])
      inputs.set(f.id, () => (el.value === '—' ? '' : el.value))
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, labelText), el)
    }
    if (f.type === 'checkbox') {
      const el = h('input', { type: 'checkbox' })
      inputs.set(f.id, () => (el.checked ? 'Yes' : 'No'))
      satisfied.set(f.id, () => el.checked)
      return h('label', { class: 'check-row' }, el, h('span', null, labelText))
    }
    if (f.type === 'photo') {
      const el = h('input', { type: 'file', accept: 'image/*', class: 'hidden-input' })
      const label = h('span', { class: 'upload-zone' }, icon('camera', 18), 'Tap to take or attach a photo')
      const note = textInput('', 'Photo note (optional)')
      el.addEventListener('change', () => {
        label.replaceChildren(icon('camera', 18), ` ${el.files?.[0]?.name ?? 'Photo attached'}`)
        label.classList.add('has-file')
      })
      inputs.set(f.id, () => {
        const file = el.files?.[0]?.name ?? ''
        const caption = note.value.trim()
        if (file && caption) return `${file} — ${caption}`
        if (file) return file
        return caption ? `Note: ${caption}` : ''
      })
      satisfied.set(f.id, () => !!el.files?.[0])
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, labelText), h('label', { class: 'upload-wrap' }, el, label), note)
    }
    if (f.type === 'signature') {
      const el = textInput('', 'Type full name to sign')
      inputs.set(f.id, () => el.value.trim())
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, labelText), el)
    }
    const el = textInput('', f.type === 'date' ? '' : 'Type here', f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text')
    if (f.type === 'number') el.setAttribute('inputmode', 'decimal')
    inputs.set(f.id, () => el.value.trim())
    return h('div', { class: 'field' }, h('span', { class: 'field-label' }, labelText), el)
  })

  let closeModal = (): void => {}

  const submit = h(
    'button',
    {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => {
        const values: Record<string, string> = {}
        let missing = ''
        for (const f of template.fields) {
          const value = inputs.get(f.id)?.() ?? ''
          values[f.id] = value
          const ok = satisfied.get(f.id)?.() ?? !!value
          if (f.required && !ok && !missing) missing = f.label
        }
        if (missing) {
          toast(`${missing} is required`, 'warn')
          return
        }
        const customer = customers[customerSelect.selectedIndex] ?? customers[0]!
        const job = customerJobs.find((j) => j.id === jobSelect.value)
        values[SNAPSHOT_KEY] = snapshotOf(template)
        store.update((s) => {
          s.submissions.unshift({
            id: uid('sub'),
            templateId: template.id,
            customerId: customer.id,
            jobId: job?.id ?? null,
            at: new Date().toISOString(),
            values,
          })
          if (job) {
            const target = s.jobs.find((j) => j.id === job.id)
            if (target && target.status === 'scheduled') target.status = 'in_progress'
          }
        })
        toast(job ? 'Form filed to the job' : 'Form filed to the customer')
        closeModal()
      },
    },
    icon('check', 16),
    'Submit form',
  )

  const modal = openModal(
    template.name,
    h(
      'div',
      { class: 'form-fill' },
      template.description ? h('p', { class: 'muted' }, template.description) : null,
      h('div', { class: 'form-grid two' }, field('Customer', customerSelect), field('Job', jobSelect)),
      ...fieldEls,
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), submit),
    { wide: true },
  )
  closeModal = modal.close
}

/* ---------------- view / print a submission ---------------- */

function submissionSheet(sub: FormSubmission): HTMLElement {
  const s = store.state
  const snap = readSnapshot(sub)
  const tpl = s.forms.find((f) => f.id === sub.templateId)
  const title = snap?.name ?? tpl?.name ?? 'Form'
  const fields: { id: string; label: string; type: FieldType }[] =
    snap?.fields ?? tpl?.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })) ?? []
  const known = new Set(fields.map((f) => f.id))
  const extras = Object.keys(sub.values).filter((k) => !known.has(k) && !k.startsWith('__'))
  const job = sub.jobId ? s.jobs.find((j) => j.id === sub.jobId) : undefined
  const customer = s.customers.find((c) => c.id === sub.customerId)
  const when = new Date(sub.at)
  const whenText = isNaN(when.getTime())
    ? sub.at
    : when.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })

  const row = (label: string, value: string, type?: FieldType): HTMLElement =>
    h(
      'div',
      { class: 'sheet-row' },
      h('span', { class: 'sheet-label' }, label),
      h(
        'span',
        { class: `sheet-value${value ? '' : ' is-empty'}${type === 'signature' && value ? ' is-signature' : ''}` },
        value || '—',
      ),
    )

  return h(
    'div',
    { class: 'submission-sheet' },
    h(
      'header',
      { class: 'sheet-head' },
      h('div', null, h('h2', null, title), h('p', { class: 'muted small' }, s.settings.companyName)),
      badge('Filed', 'ok'),
    ),
    h(
      'div',
      { class: 'sheet-meta' },
      h('div', null, h('span', { class: 'sheet-label' }, 'Customer'), h('b', null, customer?.name ?? custName(sub.customerId))),
      customer?.address ? h('div', null, h('span', { class: 'sheet-label' }, 'Address'), h('b', null, customer.address)) : null,
      h('div', null, h('span', { class: 'sheet-label' }, 'Job'), h('b', null, job ? `${job.title} · ${fmtDay(job.date)}` : 'No job attached')),
      h('div', null, h('span', { class: 'sheet-label' }, 'Filed'), h('b', null, whenText)),
    ),
    ...fields.map((f) => row(f.label, sub.values[f.id] ?? '', f.type)),
    ...extras.map((k) => row(k, sub.values[k] ?? '')),
  )
}

export function printSubmission(sub: FormSubmission): void {
  const sheet = h('div', { class: 'print-sheet' }, submissionSheet(sub))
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

export function openSubmissionView(sub: FormSubmission): void {
  const snap = readSnapshot(sub)
  const tpl = store.state.forms.find((f) => f.id === sub.templateId)
  let closeModal = (): void => {}
  const modal = openModal(
    snap?.name ?? tpl?.name ?? 'Filed form',
    submissionSheet(sub),
    h(
      'div',
      { class: 'modal-actions' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Close'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => printSubmission(sub) }, icon('doc', 15), 'Print'),
    ),
    { wide: true },
  )
  closeModal = modal.close
}

/* ---------------- prebuilt library ---------------- */

function useLibraryForm(lib: LibraryForm): void {
  store.update((s) => {
    const taken = new Set(s.forms.map((f) => f.name.toLowerCase()))
    const name = taken.has(lib.name.toLowerCase()) ? `${lib.name} (copy)` : lib.name
    s.forms.push({
      id: uid('form'),
      name,
      description: lib.description,
      fields: lib.fields.map((f) => ({ ...f, id: uid('ff') })),
    })
  })
  toast(`“${lib.name}” added to your forms — Edit it to make it yours`)
}

/* ---------------- forms page ---------------- */

export function formsView(): HTMLElement {
  const s = store.state
  const canEdit = store.can('edit.forms')
  const submissions = s.submissions.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12)

  const deleteForm = (tpl: FormTemplate): void => {
    const filed = s.submissions.filter((x) => x.templateId === tpl.id).length
    const warning = filed
      ? `Delete “${tpl.name}”? ${filed} filed ${filed === 1 ? 'copy stays' : 'copies stay'} readable, but the form itself is gone.`
      : `Delete “${tpl.name}”?`
    if (!window.confirm(warning)) return
    store.update((state) => {
      state.forms = state.forms.filter((f) => f.id !== tpl.id)
    })
    toast('Form deleted')
  }

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Forms', 'You write the form. The crew fills it in the driveway. The office gets it before the truck leaves.', [
      canEdit ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openFormBuilder() }, icon('plus', 16), 'Build a form') : null,
    ]),
    s.forms.length
      ? h(
          'div',
          { class: 'form-grid-cards' },
          ...s.forms.map((tpl) =>
            h(
              'article',
              { class: 'form-card' },
              h(
                'div',
                { class: 'form-card-head' },
                h('span', { class: 'form-icon' }, '📋'),
                h('div', null, h('b', null, tpl.name), h('span', { class: 'muted small' }, `${tpl.fields.length} fields · ${s.submissions.filter((x) => x.templateId === tpl.id).length} filed`)),
              ),
              h('p', { class: 'form-desc' }, tpl.description),
              h(
                'div',
                { class: 'form-field-chips' },
                ...tpl.fields.slice(0, 6).map((f) =>
                  h('span', { class: `chip chip-sm chip-${f.type}` }, f.type === 'photo' ? '📷 ' : f.type === 'signature' ? '✍️ ' : '', f.label || f.type),
                ),
                tpl.fields.length > 6 ? h('span', { class: 'chip chip-sm' }, `+${tpl.fields.length - 6} more`) : null,
              ),
              h(
                'div',
                { class: 'form-card-actions' },
                h('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: () => openFormFill(tpl) }, 'Fill it out', icon('arrow', 14)),
                canEdit ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openFormBuilder(tpl) }, icon('edit', 14), 'Edit') : null,
                canEdit
                  ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Delete ${tpl.name}`, onclick: () => deleteForm(tpl) }, icon('trash', 14))
                  : null,
              ),
            ),
          ),
        )
      : h(
          'section',
          { class: 'panel' },
          h('p', { class: 'muted small' }, 'No forms yet. Build one from scratch, or start from a prebuilt form below — it copies into your forms and you can edit every field.'),
        ),
    h(
      'section',
      { class: 'panel' },
      h(
        'div',
        { class: 'panel-head' },
        h('h2', null, 'Prebuilt forms'),
        badge('Ready to use', 'neutral'),
      ),
      h('p', { class: 'muted small library-note' }, '“Use this form” copies it into your forms above. From there it is yours — rename it, reorder fields, add your own questions.'),
      h(
        'div',
        { class: 'form-grid-cards' },
        ...FORM_LIBRARY.map((lib) => {
          const already = s.forms.some((f) => f.name.toLowerCase() === lib.name.toLowerCase())
          return h(
            'article',
            { class: 'form-card is-library' },
            h(
              'div',
              { class: 'form-card-head' },
              h('span', { class: 'form-icon' }, '🧰'),
              h('div', null, h('b', null, lib.name), h('span', { class: 'muted small' }, `${lib.trade} · ${lib.fields.length} fields`)),
              badge('Prebuilt', 'neutral'),
            ),
            h('p', { class: 'form-desc' }, lib.description),
            h(
              'div',
              { class: 'form-field-chips' },
              ...lib.fields.slice(0, 6).map((f) =>
                h('span', { class: `chip chip-sm chip-${f.type}` }, f.type === 'photo' ? '📷 ' : f.type === 'signature' ? '✍️ ' : '', f.label),
              ),
              lib.fields.length > 6 ? h('span', { class: 'chip chip-sm' }, `+${lib.fields.length - 6} more`) : null,
            ),
            h(
              'div',
              { class: 'form-card-actions' },
              canEdit
                ? h(
                    'button',
                    { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => useLibraryForm(lib) },
                    icon('plus', 14),
                    already ? 'Use this form (add a copy)' : 'Use this form',
                  )
                : h('span', { class: 'muted small' }, 'Ask an owner or office user to add this form.'),
            ),
          )
        }),
      ),
    ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Recently filed'), badge(`${s.submissions.length} total`, 'neutral')),
      submissions.length
        ? h(
            'div',
            { class: 'sub-list' },
            ...submissions.map((sub) => {
              const snap = readSnapshot(sub)
              const tpl = s.forms.find((f) => f.id === sub.templateId)
              const job = sub.jobId ? s.jobs.find((j) => j.id === sub.jobId) : undefined
              return h(
                'div',
                { class: 'sub-row' },
                h('span', { class: 'mini-thumb' }, '✍️'),
                h(
                  'div',
                  { class: 'sub-main' },
                  h('b', null, snap?.name ?? tpl?.name ?? 'Form'),
                  h('span', null, `${job ? job.title : 'No job'} · ${custName(sub.customerId)}`),
                ),
                h('span', { class: 'muted small sub-when' }, fromNow(sub.at)),
                h(
                  'div',
                  { class: 'sub-actions' },
                  h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openSubmissionView(sub) }, 'View'),
                  h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Print submission', onclick: () => printSubmission(sub) }, icon('doc', 14), 'Print'),
                ),
              )
            }),
          )
        : h('p', { class: 'muted small' }, 'Nothing filed yet. Open a form and fill it out.'),
    ),
  )
}
