import { store } from '../store.ts'
import { uid } from '../seed.ts'
import type { FieldType, FormField, FormTemplate } from '../types.ts'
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

export function openFormBuilder(existing?: FormTemplate): void {
  const name = textInput(existing?.name ?? '', 'Sweep Close-Out')
  const description = textInput(existing?.description ?? '', 'When the crew should use this form')
  let fields: FormField[] = existing ? existing.fields.map((f) => ({ ...f })) : []
  const fieldList = h('div', { class: 'builder-fields' })
  let closeModal = (): void => {}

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
        const options = textInput(f.options, 'Option A, Option B')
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
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              'aria-label': 'Remove field',
              onclick: () => { fields = fields.filter((x) => x.id !== f.id); drawFields() },
            },
            icon('trash', 15),
          ),
        )
      }),
      fields.length ? null : h('p', { class: 'empty-inline' }, 'Add the first field below.'),
    )
  }
  drawFields()

  const addField = h(
    'button',
    {
      class: 'btn btn-ghost btn-sm',
      type: 'button',
      onclick: () => {
        fields.push({ id: uid('ff'), label: '', type: 'text', options: '', required: false })
        drawFields()
      },
    },
    icon('plus', 15),
    'Add field',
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
        const cleaned = fields.filter((f) => f.label.trim())
        if (!cleaned.length) {
          toast('Add at least one field', 'warn')
          return
        }
        store.update((s) => {
          if (existing) {
            const found = s.forms.find((f) => f.id === existing.id)
            if (found) {
              found.name = name.value.trim()
              found.description = description.value
              found.fields = cleaned
            }
          } else {
            s.forms.push({ id: uid('form'), name: name.value.trim(), description: description.value, fields: cleaned })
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
      h('span', { class: 'field-label' }, 'Fields'),
      fieldList,
      addField,
      h('p', { class: 'fine' }, 'Photos and signatures save to the job file on the device, then sync with the job when the truck is back online.'),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), save),
    { wide: true },
  )
  closeModal = modal.close
}

export function openFormFill(template: FormTemplate, presetJobId?: string): void {
  const jobs = store.state.jobs
  if (!jobs.length) {
    toast('No jobs to attach this to yet', 'warn')
    return
  }
  const jobOptions = jobs.map((j) => `${fmtDay(j.date)} · ${custName(j.customerId)} · ${j.title}`)
  const jobSelect = selectInput(jobOptions)
  const chosen = jobs.find((j) => `${fmtDay(j.date)} · ${custName(j.customerId)} · ${j.title}` === jobSelect.value) ?? jobs[0]!
  const preset = presetJobId ? jobs.find((j) => j.id === presetJobId) : undefined
  if (preset) jobSelect.value = `${fmtDay(preset.date)} · ${custName(preset.customerId)} · ${preset.title}`

  const inputs = new Map<string, () => string>()
  const fieldEls = template.fields.map((f) => {
    if (f.type === 'textarea') {
      const el = textarea('', 'Write it like you would say it')
      inputs.set(f.id, () => el.value)
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, f.label + (f.required ? ' *' : '')), el)
    }
    if (f.type === 'select') {
      const el = selectInput(['—', ...f.options.split(',').map((o) => o.trim()).filter(Boolean)])
      inputs.set(f.id, () => (el.value === '—' ? '' : el.value))
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, f.label + (f.required ? ' *' : '')), el)
    }
    if (f.type === 'checkbox') {
      const el = h('input', { type: 'checkbox' })
      inputs.set(f.id, () => (el.checked ? 'Yes' : 'No'))
      return h('label', { class: 'check-row' }, el, h('span', null, f.label + (f.required ? ' *' : '')))
    }
    if (f.type === 'photo') {
      const el = h('input', { type: 'file', accept: 'image/*', class: 'hidden-input' })
      const label = h('span', { class: 'upload-zone' }, icon('camera', 18), 'Tap to take or attach a photo')
      el.addEventListener('change', () => {
        label.replaceChildren(icon('camera', 18), ` ${el.files?.[0]?.name ?? 'Photo attached'}`)
        label.classList.add('has-file')
      })
      inputs.set(f.id, () => el.files?.[0]?.name ?? (label.classList.contains('has-file') ? 'photo_attached.jpg' : ''))
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, f.label + (f.required ? ' *' : '')), h('label', { class: 'upload-wrap' }, el, label))
    }
    if (f.type === 'signature') {
      const el = textInput('', 'Type full name to sign')
      inputs.set(f.id, () => el.value)
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, f.label + (f.required ? ' *' : '')), el, h('span', { class: 'field-hint' }, 'Signing with a finger works the same at launch — for now, type it.'))
    }
    const el = textInput('', f.type === 'date' ? '' : 'Type here', f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text')
    inputs.set(f.id, () => el.value)
    return h('div', { class: 'field' }, h('span', { class: 'field-label' }, f.label + (f.required ? ' *' : '')), el)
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
          if (f.required && !value) missing = f.label
        }
        if (missing) {
          toast(`${missing} is required`, 'warn')
          return
        }
        const job = jobs.find((j) => `${fmtDay(j.date)} · ${custName(j.customerId)} · ${j.title}` === jobSelect.value) ?? chosen
        store.update((s) => {
          s.submissions.unshift({
            id: uid('sub'),
            templateId: template.id,
            customerId: job.customerId,
            jobId: job.id,
            at: new Date().toISOString(),
            values,
          })
          const target = s.jobs.find((j) => j.id === job.id)
          if (target && target.status === 'scheduled') target.status = 'in_progress'
        })
        toast('Form filed to the job')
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
      h('p', { class: 'muted' }, template.description),
      h('div', { class: 'form-grid' }, field('Job', jobSelect)),
      ...fieldEls,
      h(
        'div',
        { class: 'offline-note' },
        icon('check', 15),
        h('span', null, 'Saves on this device first. Syncs when you have signal.'),
      ),
    ),
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => closeModal() }, 'Cancel'), submit),
    { wide: true },
  )
  closeModal = modal.close
}

export function formsView(): HTMLElement {
  const s = store.state
  const canEdit = store.can('edit.forms')
  const submissions = s.submissions.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)

  return h(
    'div',
    { class: 'view-stack' },
    pageHead('Forms', 'You write the form. The crew fills it in the driveway. The office gets it before the truck leaves.', [
      canEdit ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openFormBuilder() }, icon('plus', 16), 'Build a form') : null,
    ]),
    h(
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
          ),
          h(
            'div',
            { class: 'form-card-actions' },
            h('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: () => openFormFill(tpl) }, 'Fill it out', icon('arrow', 14)),
            canEdit ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openFormBuilder(tpl) }, icon('edit', 14), 'Edit') : null,
          ),
        ),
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
              const tpl = s.forms.find((f) => f.id === sub.templateId)
              const job = s.jobs.find((j) => j.id === sub.jobId)
              return h(
                'div',
                { class: 'sub-row' },
                h('span', { class: 'mini-thumb' }, '✍️'),
                h('div', { class: 'sub-main' }, h('b', null, tpl?.name ?? 'Form'), h('span', null, `${job ? job.title : 'No job'} · ${custName(sub.customerId)}`)),
                h('span', { class: 'muted small' }, fromNow(sub.at)),
                badge('Filed', 'ok'),
              )
            }),
          )
        : h('p', { class: 'muted small' }, 'Nothing filed yet. Open a form and fill it out.'),
    ),
  )
}
