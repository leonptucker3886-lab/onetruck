type Child = Node | string | number | null | undefined | false

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Record<string, unknown> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue
      if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value as EventListener)
      } else if (key === 'class') {
        el.className = String(value)
      } else if (key === 'html') {
        el.innerHTML = String(value)
      } else if (key === 'value') {
        ;(el as HTMLInputElement).value = String(value)
      } else if (key === 'checked') {
        ;(el as HTMLInputElement).checked = Boolean(value)
      } else {
        el.setAttribute(key, String(value))
      }
    }
  }
  add(el, children)
  return el
}

function add(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    parent.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)))
  }
}

export const frag = (...children: Child[]): DocumentFragment => {
  const f = document.createDocumentFragment()
  add(f, children)
  return f
}

/** replaceChildren that tolerates null/false children. */
export function fill(target: Element, ...children: Child[]): void {
  target.replaceChildren(frag(...children))
}

export function pageHead(title: string, sub: string, actions: (HTMLElement | null)[] = []): HTMLElement {
  return h(
    'div',
    { class: 'page-head' },
    h('div', null, h('h1', null, title), h('p', null, sub)),
    h('div', { class: 'page-actions' }, ...actions),
  )
}

export function searchBox(placeholder: string, value: string, onInput: (v: string) => void): HTMLElement {
  return h(
    'div',
    { class: 'search-box' },
    icon('search', 16),
    h('input', {
      class: 'search-input',
      type: 'search',
      placeholder,
      value,
      oninput: (e: Event) => onInput((e.target as HTMLInputElement).value),
    }),
  )
}

/** Hide an element from the layout without removing it from the DOM tree. */
export function mount(target: Element, ...children: Child[]): void {
  target.replaceChildren(frag(...children))
}

const ICONS: Record<string, string> = {
  gauge: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-9v3m0 8v3m-5-7H4m13 0h3M6.3 6.3l2.1 2.1m7.2 7.2 2.1 2.1m0-11.4-2.1 2.1M8.4 15.6l-2.1 2.1',
  users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm11 9v-1a4 4 0 0 0-3-3.9M15.5 3.2a4 4 0 0 1 0 7.6',
  doc: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Zm0 0v5h5M9 13h6M9 17h4',
  dollar: 'M12 2v20M17 6.5C17 4.6 14.8 3.5 12 3.5S7 4.6 7 7s2 3.4 5 4 5 1.4 5 3.6-2.2 3.4-5 3.4-5-1.3-5-3.4',
  box: 'M21 8.5 12 3 3 8.5v7L12 21l9-5.5v-7ZM3 8.5l9 5.5 9-5.5M12 21v-7',
  clipboard: 'M9 4h6v3H9V4Zm-4 2h2m10 0h2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6Zm3 7h6m-6 4h4',
  chart: 'M4 20h16M7 20v-6m5 6V6m5 14v-9',
  shield: 'M12 3 5 6v5c0 4.6 3 8 7 10 4-2 7-5.4 7-10V6l-7-3Zm-2.5 9 2 2 3.5-4',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8-3.5a8 8 0 0 0-.2-1.6l2-1.5-2-3.4-2.3.9a8 8 0 0 0-2.8-1.6L14.3 3H9.7l-.4 2.4a8 8 0 0 0-2.8 1.6l-2.3-.9-2 3.4 2 1.5A8 8 0 0 0 4 12c0 .5.1 1.1.2 1.6l-2 1.5 2 3.4 2.3-.9a8 8 0 0 0 2.8 1.6l.4 2.4h4.6l.4-2.4a8 8 0 0 0 2.8-1.6l2.3.9 2-3.4-2-1.5c.1-.5.2-1.1.2-1.6Z',
  portal: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6M4 20h16',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.4-4.4',
  calendar: 'M7 3v3m10-3v3M4 8h16M5 6h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm3 8h2m3 0h2m-7 4h2m3 0h2',
  phone: 'M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2Z',
  mail: 'M3 6h18v12H3V6Zm0 0 9 7 9-7',
  check: 'M4 12.5 9 18 20 6',
  x: 'M6 6l12 12M18 6 6 18',
  truck: 'M3 7h11v9H3V7Zm11 3h4l3 3v3h-7v-6ZM7 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm10 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4V8Zm8 8a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  download: 'M12 3v12m0 0 4-4m-4 4-4-4M4 19h16',
  arrow: 'M5 12h14m0 0-5-5m5 5-5 5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2',
  edit: 'M4 20h4L20 8l-4-4L4 16v4Z',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  star: 'm12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.8L12 3Z',
}

export function icon(name: keyof typeof ICONS | string, size = 18): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.7')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('ico')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', ICONS[name] ?? ICONS.box!)
  svg.appendChild(path)
  return svg
}

export const money = (n: number): string =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

export const money0 = (n: number): string =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export const initials = (name: string): string =>
  name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const parseDay = (iso: string): Date => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1)
}

export const fmtDay = (iso: string): string => {
  const d = parseDay(iso)
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`
}

export const fmtShort = (iso: string): string => {
  const d = parseDay(iso)
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}

export const todayISO = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const addDaysISO = (iso: string, days: number): string => {
  const d = parseDay(iso)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const fromNow = (value: string): string => {
  const then = new Date(value).getTime()
  const mins = Math.round((Date.now() - then) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export const dayLabel = (iso: string): string => {
  const today = todayISO()
  if (iso.slice(0, 10) === today) return 'Today'
  if (iso.slice(0, 10) === addDaysISO(today, 1)) return 'Tomorrow'
  if (iso.slice(0, 10) === addDaysISO(today, -1)) return 'Yesterday'
  return fmtShort(iso)
}

export const timeLabel = (start: string, hours: number): string => {
  const [hh, mm] = start.split(':').map(Number)
  const end = new Date(2000, 0, 1, hh ?? 8, mm ?? 0)
  const out = new Date(end.getTime() + hours * 3600_000)
  const fmt = (d: Date) => {
    const h12 = d.getHours() % 12 || 12
    return `${h12}${d.getMinutes() ? `:${String(d.getMinutes()).padStart(2, '0')}` : ''}${d.getHours() >= 12 ? 'p' : 'a'}`
  }
  return `${fmt(end)}–${fmt(out)}`
}

/* ---------- overlays ---------- */

let toastRoot: HTMLElement | null = null

export function toast(message: string, kind: 'ok' | 'warn' = 'ok'): void {
  if (!toastRoot) {
    toastRoot = h('div', { class: 'toast-root', 'aria-live': 'polite' })
    document.body.appendChild(toastRoot)
  }
  const el = h('div', { class: `toast toast-${kind}` }, kind === 'ok' ? icon('check', 16) : null, message)
  toastRoot.appendChild(el)
  window.setTimeout(() => el.classList.add('toast-out'), 2400)
  window.setTimeout(() => el.remove(), 2900)
}

export interface ModalHandle {
  close: () => void
}

export function openModal(
  title: string,
  body: HTMLElement,
  footer?: HTMLElement | null,
  opts: { wide?: boolean } = {},
): ModalHandle {
  const close = () => {
    overlay.classList.add('closing')
    window.setTimeout(() => overlay.remove(), 140)
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }
  const overlay = h(
    'div',
    { class: 'overlay', onclick: (e: MouseEvent) => e.target === overlay && close() },
    h(
      'div',
      { class: `modal${opts.wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h(
        'header',
        { class: 'modal-head' },
        h('h2', null, title),
        h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('x', 18)),
      ),
      h('div', { class: 'modal-body' }, body),
      footer ? h('footer', { class: 'modal-foot' }, footer) : null,
    ),
  )
  document.body.appendChild(overlay)
  document.addEventListener('keydown', onKey)
  const first = overlay.querySelector<HTMLElement>('input, select, textarea, button')
  first?.focus()
  return { close }
}

export function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null)
}

export function textInput(value = '', placeholder = '', type = 'text'): HTMLInputElement {
  return h('input', { class: 'input', type, value, placeholder })
}

export function selectInput(options: string[], value?: string): HTMLSelectElement {
  const el = h('select', { class: 'input' })
  for (const opt of options) {
    const o = h('option', { value: opt }, opt)
    el.appendChild(o)
  }
  if (value !== undefined) el.value = value
  return el
}

export function textarea(value = '', placeholder = ''): HTMLTextAreaElement {
  const el = h('textarea', { class: 'input', rows: '3', placeholder })
  el.value = value
  return el
}

export function badge(text: string, tone = 'neutral'): HTMLElement {
  return h('span', { class: `badge badge-${tone}` }, text)
}

export function avatar(name: string, color: string, size = 32): HTMLElement {
  return h(
    'span',
    { class: 'avatar', style: `--av:${color};--size:${size}px`, title: name },
    initials(name),
  )
}
