import { fill, h, icon, money, toast } from '../ui.ts'

// Free through January 31, 2027 (America/New_York), no card — Leon, 2026-12-25.
// Copy flips back to $15/month by itself when the date passes.
const FREE_PERIOD = Date.now() < Date.parse('2027-02-01T00:00:00-05:00')

interface DemoLine {
  id: string
  name: string
  icon: string
  qty: number
  price: number
  unit: string
}

const PRESETS: Omit<DemoLine, 'id'>[] = [
  { name: 'Chimney Sweep', icon: '🧹', qty: 1, price: 129, unit: 'each' },
  { name: 'Flex Liner 6"', icon: '📏', qty: 24, price: 26, unit: 'per ft' },
  { name: 'Stainless Cap', icon: '🪙', qty: 1, price: 145, unit: 'each' },
  { name: '1-Year Sweep Plan', icon: '📅', qty: 1, price: 99, unit: 'per year' },
]

function estimateWidget(): HTMLElement {
  let lines: DemoLine[] = [{ ...PRESETS[0]!, id: 'l1' }]
  let discountPct = 0
  let serial = 2

  const list = h('div', { class: 'mini-lines' })
  const totals = h('div', { class: 'mini-totals' })
  const discountSelect = h(
    'select',
    { class: 'mini-select', 'aria-label': 'Discount' },
    ...['No discount', '5% off', '10% off', '15% off'].map((t) => h('option', { value: t }, t)),
  )

  function recalc(): void {
    const sub = lines.reduce((s, l) => s + l.qty * l.price, 0)
    const disc = sub * (discountPct / 100)
    const lineTotal = sub - disc
    totals.replaceChildren(
      h('div', { class: 'mini-row' }, h('span', null, 'Subtotal'), h('b', null, money(sub))),
      discountPct > 0
        ? h('div', { class: 'mini-row mini-discount' }, h('span', null, `Discount ${discountPct}%`), h('b', null, `−${money(disc)}`))
        : h('div', { class: 'mini-row muted' }, h('span', null, 'Discount'), h('b', null, 'none')),
      h('div', { class: 'mini-row mini-total' }, h('span', null, 'Customer total'), h('b', null, money(lineTotal))),
    )
  }

  function render(): void {
    fill(
      list,
      ...lines.map((l) =>
        h(
          'div',
          { class: 'mini-line' },
          h('span', { class: 'mini-thumb' }, l.icon),
          h(
            'div',
            { class: 'mini-line-main' },
            h('b', null, l.name),
            h('span', { class: 'mini-unit' }, `${money(l.price)} ${l.unit}`),
          ),
          h(
            'div',
            { class: 'stepper' },
            h(
              'button',
              {
                type: 'button',
                'aria-label': `Less ${l.name}`,
                onclick: () => {
                  l.qty = Math.max(0, l.qty - 1)
                  if (l.qty === 0) lines = lines.filter((x) => x.id !== l.id)
                  render()
                  recalc()
                },
              },
              '−',
            ),
            h('span', null, String(l.qty)),
            h(
              'button',
              {
                type: 'button',
                'aria-label': `More ${l.name}`,
                onclick: () => {
                  l.qty += 1
                  render()
                  recalc()
                },
              },
              '+',
            ),
          ),
          h('b', { class: 'mini-line-total' }, money(l.qty * l.price)),
          h(
            'button',
            {
              type: 'button',
              class: 'mini-save',
              title: 'Save to item list',
              onclick: () => toast(`${l.name} saved to your item list`),
            },
            '＋',
          ),
        ),
      ),
      lines.length === 0 ? h('p', { class: 'mini-empty' }, 'Add something from the truck stock below.') : null,
    )
    recalc()
  }

  const stock = h(
    'div',
    { class: 'mini-stock' },
    ...PRESETS.map((p) =>
      h(
        'button',
        {
          type: 'button',
          class: 'chip-btn',
          onclick: () => {
            const existing = lines.find((l) => l.name === p.name)
            if (existing) existing.qty += p.name.includes('Liner') ? 5 : 1
            else lines.push({ ...p, id: `l${serial++}` })
            render()
          },
        },
        h('span', null, p.icon),
        p.name,
      ),
    ),
  )

  discountSelect.addEventListener('change', () => {
    const match = discountSelect.value.match(/(\d+)%/)
    discountPct = match ? Number(match[1]) : 0
    recalc()
  })

  render()

  return h(
    'div',
    { class: 'estimate-widget' },
    h(
      'div',
      { class: 'ew-head' },
      h('div', null, h('span', { class: 'ew-kicker' }, 'EST-1041 · Live sample'), h('h3', null, 'Chimney Sweep + Liner')),
      h('span', { class: 'ew-badge' }, 'Play with it'),
    ),
    h(
      'div',
      { class: 'ew-customer' },
      h('span', { class: 'mini-thumb' }, '🏠'),
      h('div', { class: 'ew-cust' }, h('b', null, 'Tanner House'), h('span', null, '32 Birch Ln, Delmar')),
    ),
    list,
    h('div', { class: 'ew-tools' }, stock),
    h('div', { class: 'ew-foot' }, h('span', { class: 'field-label' }, 'Discount whole estimate'), discountSelect),
    totals,
    h(
      'div',
      { class: 'ew-actions' },
      h('a', { class: 'btn btn-primary btn-sm', href: '#/demo/estimates' }, 'Send it from the demo', icon('arrow', 15)),
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/demo' }, 'Open the shop'),
    ),
  )
}

const ROLE_CARDS: Array<{ name: string; tag: string; body: string; can: string[]; cant: string[] }> = [
  {
    name: 'Owner',
    tag: 'Runs the numbers',
    body: 'Sees every dollar sold and collected. Builds custom roles and flips permissions one at a time.',
    can: ['Everything, by default', 'Create custom roles', 'Close the month'],
    cant: [],
  },
  {
    name: 'Office Manager',
    tag: 'Runs the books',
    body: 'Books the work, sends the estimates, chases the money, keeps the item list honest.',
    can: ['Invoices & payments', 'Estimate follow-ups', 'Import a spreadsheet'],
    cant: ['Change company roles'],
  },
  {
    name: 'Service Manager',
    tag: 'Runs the sold work',
    body: 'Owns what got sold, who is on it, and whether the job closed out clean.',
    can: ['Assign techs', 'Price big tickets', 'See close-out forms'],
    cant: ['Company settings'],
  },
  {
    name: 'Shift Supervisor',
    tag: 'Runs today',
    body: 'Moves the day. Reassigns a call, signs off a job, flags the office.',
    can: ['Move today’s board', 'Close jobs', 'See estimates'],
    cant: ['Prices or invoices'],
  },
  {
    name: 'CSR',
    tag: 'Runs the phone',
    body: 'Takes the call, books the slot, builds the estimate while the customer is still listening.',
    can: ['New customers', 'Book & send', 'Answer portal messages'],
    cant: ['Records payments'],
  },
  {
    name: 'Technician',
    tag: 'Runs the truck',
    body: 'A different app, on purpose: today’s route, the address, the shutoff, and the form to fill in the driveway.',
    can: ['Route & directions', 'Job forms & photos', 'Close the ticket'],
    cant: ['Pricing', 'Invoices', 'Other crews'],
  },
]

function rolesSection(): HTMLElement {
  const detail = h('div', { class: 'role-detail' })
  const tabs = h('div', { class: 'role-tabs', role: 'tablist' })

  const show = (index: number): void => {
    const card = ROLE_CARDS[index]!
    tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('is-on', i === index))
    detail.replaceChildren(
      h('div', { class: 'role-detail-head' }, h('h3', null, card.name), h('span', { class: 'chip' }, card.tag)),
      h('p', null, card.body),
      h(
        'div',
        { class: 'role-cols' },
        h(
          'div',
          null,
          h('span', { class: 'field-label' }, 'Can'),
          h('ul', { class: 'tick-list' }, ...card.can.map((c) => h('li', null, icon('check', 14), c))),
        ),
        h(
          'div',
          null,
          h('span', { class: 'field-label' }, 'Cannot'),
          card.cant.length
            ? h('ul', { class: 'tick-list tick-x' }, ...card.cant.map((c) => h('li', null, icon('x', 14), c)))
            : h('p', { class: 'muted small' }, 'Nothing blocked.'),
        ),
      ),
      h('a', { class: 'text-link', href: '#/demo/team' }, 'Try this seat in the demo', icon('arrow', 14)),
    )
  }

  ROLE_CARDS.forEach((card, i) =>
    tabs.appendChild(h('button', { type: 'button', role: 'tab', onclick: () => show(i) }, card.name)),
  )
  show(0)

  return h('div', { class: 'roles-wrap' }, tabs, detail)
}

const COMPARE_ROWS: Array<[string, string]> = [
  ['Clients, jobs and schedule in one view', 'One tab. Customer list, job board and the call log live together — not three menus deep.'],
  ['Estimates built on the truck', 'Pull a saved service, punch a quantity, apply a percentage discount. Item list splits services, products and warranties.'],
  ['Money in one gate', 'Card payments through Stripe, right on the invoice. Record a check or cash without pretending it is a card.'],
  ['Forms you wrote yourself', 'Checkbox, photo, signature, dropdown. Assign the form to a job type. No developer, no ticket.'],
  ['A portal the customer can actually use', 'Approve an estimate, pay a bill, upload a photo of the crack, ask a question. Two-way, not a PDF in an email.'],
  ['Your data, out the door', 'Export every customer, job and invoice to CSV or JSON. Import it back. No hostage clause.'],
  ['Offline-first on the truck', 'The route loads before the signal does. Work saves on the device and syncs when the bars come back.'],
]

function compareSection(): HTMLElement {
  return h(
    'section',
    { class: 'section compare', id: 'compare' },
    h(
      'div',
      { class: 'wrap compare-grid' },
      h(
        'div',
        { class: 'compare-copy' },
        h('span', { class: 'eyebrow' }, 'The short version'),
        h('h2', null, 'The same jobs, clients and invoices as the big platforms.', h('br'), 'Without the add-on stack.'),
        h(
          'p',
          { class: 'lede' },
          'Jobber and Housecall Pro built for shops with a front desk. Ledgerline by OneTruck is built for the guy who is also the front desk. We keep the parts you actually open every day and cut the rest.',
        ),
        h(
          'ul',
          { class: 'compare-list' },
          ...COMPARE_ROWS.map(([title, body]) =>
            h('li', null, h('span', { class: 'compare-tick' }, icon('check', 15)), h('div', null, h('b', null, title), h('p', null, body))),
          ),
        ),
        h('p', { class: 'fine' }, 'Industry-standard terms shown for reference. Check each vendor for current plans.'),
      ),
      h(
        'div',
        { class: 'compare-card' },
        h('span', { class: 'eyebrow' }, FREE_PERIOD ? 'Free until January 31 — no card needed' : '$15/month for life — every seat included'),
        h('div', { class: 'price-line' }, h('b', null, FREE_PERIOD ? 'Free' : '$15'), h('span', null, FREE_PERIOD ? 'until January 31, 2027' : '/month, paid monthly')),
        h('p', null, FREE_PERIOD ? 'Everything open, whole crew included, unlimited customers and documents — free until January 31, 2027, no card needed. After that it is $15/month for life while the account stays active.' : '$15 a month for life while the account stays active, paid monthly starting today. Flat, whole crew: owner, office, crew, all in. Unlimited customers and documents.'),
        h(
          'ul',
          { class: 'price-list' },
          ...[
            'Unlimited customers & jobs',
            'Unlimited seats and custom roles',
            'Estimates, invoices, ACH + card',
            'Customer portal & file uploads',
            'Custom forms with photos + signature',
            'Import / export, no lock-in',
            'Installable app, offline-first',
          ].map((t) => h('li', null, icon('check', 15), t)),
        ),
        h('a', { class: 'btn btn-primary', href: '#/demo' }, 'Open the demo', icon('arrow', 16)),
        h('a', { class: 'btn btn-ghost', href: '#get' }, 'Get the app', icon('download', 16)),
      ),
    ),
  )
}

function downloadSection(): HTMLElement {
  return h(
    'section',
    { class: 'section get', id: 'get' },
    h(
      'div',
      { class: 'wrap' },
      h('span', { class: 'eyebrow' }, 'Get it on the truck'),
      h('h2', null, 'Install it like an app. It keeps working when the signal does not.'),
      h(
        'div',
        { class: 'get-grid' },
        h(
          'div',
          { class: 'get-card' },
          h('div', { class: 'get-icon' }, '📱'),
          h('h3', null, 'Android / iPhone'),
          h('p', null, 'Open the app, tap “Install”, and it lands on the home screen with its own icon. Jobs, forms and photos cache on the device and sync the next time it sees a tower.'),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => (window as InstallWindow).onetruckInstall?.() }, 'Install this app', icon('download', 16)),
          h('p', { class: 'fine' }, 'A signed .apk package is the next milestone — until then the installable app is the phone build, and it is the same code.'),
        ),
        h(
          'div',
          { class: 'get-card' },
          h('div', { class: 'get-icon' }, '💾'),
          h('h3', null, 'Your data, anywhere'),
          h('p', null, 'Everything in the demo exports to CSV or JSON in one click, and imports right back into a fresh install. Cloud sync is optional, never the only copy.'),
          h('a', { class: 'btn btn-ghost', href: '#/demo/settings' }, 'See import / export', icon('arrow', 16)),
        ),
        h(
          'div',
          { class: 'get-card' },
          h('div', { class: 'get-icon' }, '🔒'),
          h('h3', null, 'One gate, real methods'),
          h('p', null, 'Cards through Stripe’s secure checkout — from the customer’s portal link or in person. Cash and check land on the same invoice.'),
          h('a', { class: 'btn btn-ghost', href: '#/demo/invoices' }, 'See the payment gate', icon('arrow', 16)),
        ),
      ),
    ),
  )
}

export function marketingView(): HTMLElement {
  return h(
    'div',
    { class: 'site' },
    h(
      'header',
      { class: 'site-nav' },
      h(
        'a',
        { class: 'brand', href: '#/' },
        h('span', { class: 'brand-tile' }, '1T'),
        h('span', { class: 'brand-text' }, h('b', null, 'LEDGERLINE'), h('small', null, 'LEONLINK presents · by OneTruck')),
      ),
      h(
        'nav',
        { class: 'site-links' },
        h('a', { href: '#product' }, 'Product'),
        h('a', { href: '#roles' }, 'Roles'),
        h('a', { href: '#compare' }, 'Why us'),
        h('a', { href: '#get' }, 'Get the app'),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/login' }, 'Sign in'),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/demo' }, 'Open the demo'),
        h('a', { class: 'btn btn-primary btn-sm', href: '#/signup' }, FREE_PERIOD ? 'Start free — no card' : 'Start — $15/month'),
      ),
    ),
    h(
      'section',
      { class: 'hero' },
      h('div', { class: 'hazard' }),
      h(
        'div',
        { class: 'wrap hero-grid' },
        h(
          'div',
          { class: 'hero-copy' },
          h('span', { class: 'eyebrow' }, h('span', { class: 'dot' }), 'Field management for small crews'),
          h('h1', null, h('span', null, 'Run the truck.'), h('br'), h('em', null, 'Not the paperwork.')),
          h(
            'p',
            { class: 'lede' },
            'Estimates, invoices, scheduling, a client portal and the forms your crew actually fills out — built for the shop where the owner still answers the phone.',
          ),
          h(
            'div',
            { class: 'hero-actions' },
            h('a', { class: 'btn btn-primary btn-lg', href: '#/signup' }, FREE_PERIOD ? 'Start free — no card' : 'Start — $15/month', icon('arrow', 18)),
            h('a', { class: 'btn btn-outline btn-lg', href: '#/demo' }, 'Open the live demo'),
            h('a', { class: 'btn btn-outline btn-lg', href: '#get' }, 'Install on your phone', icon('download', 18)),
          ),
          h(
            'ul',
            { class: 'hero-points' },
            ...[
              ['No sign-up', 'Demo data only'],
              ['Every role included', 'Owner to technician'],
              ['Works offline', 'Syncs on signal'],
            ].map(([a, b]) => h('li', null, h('b', null, a), h('span', null, b))),
          ),
        ),
        h('div', { class: 'hero-side' }, estimateWidget()),
      ),
    ),
    h(
      'section',
      { class: 'marquee', id: 'product' },
      h(
        'div',
        { class: 'marquee-track' },
        ...Array(2).fill([
          'Chimney sweep',
          'Duct cleaning',
          'Gutter work',
          'Pest control',
          'Septic',
          'Lawn care',
          'Mobile detail',
          'HVAC',
          'Handyman',
          'Junk removal',
        ]).flat().map((t) => h('span', null, t, h('i', null, '◆'))),
      ),
    ),
    h(
      'section',
      { class: 'section' },
      h(
        'div',
        { class: 'wrap' },
        h('span', { class: 'eyebrow' }, 'What is in the box'),
        h('h2', { class: 'section-title' }, 'One shop. One screen. No modules to buy.'),
        h(
          'div',
          { class: 'feature-grid' },
          ...[
            ['🧾', 'Estimates that price themselves', 'Pull a saved service, set the quantity, apply a percentage discount to the whole ticket. Every line keeps its photo icon and description. Save anything custom back to the item list.'],
            ['🗂️', 'Clients, jobs and inbound in one tab', 'Customer history, the week’s board and the portal inbox share a screen, so the office never loses the thread between the call and the crew.'],
            ['🧰', 'Item list, split three ways', 'Services, products and warranties kept apart, so a sweep never gets mixed in with a cap or a service plan.'],
            ['✍️', 'Forms you build yourself', 'Dropdown, checkbox, photo, signature, date. Assign a form to a job and the tech fills it in the driveway — no laptop, no printout.'],
            ['💵', 'Estimates to invoices to money', 'Approve, convert, invoice, collect. Card, check or cash all land on the same ledger.'],
            ['📊', 'Numbers the owner cares about', 'Work sold, collected, outstanding, close rate and who is carrying the week. Updates itself as the crew closes jobs.'],
            ['🔐', 'Roles that mean something', 'A technician and a CSR open different apps. The owner writes custom roles and decides which buttons exist.'],
            ['🚚', 'Built offline-first', 'The day’s board caches on the device. Notes and photos save locally and sync when the truck gets a signal.'],
          ].map(([emoji, title, body]) =>
            h('article', { class: 'feature' }, h('div', { class: 'feature-icon' }, emoji), h('h3', null, title), h('p', null, body)),
          ),
        ),
      ),
    ),
    h(
      'section',
      { class: 'section roles', id: 'roles' },
      h(
        'div',
        { class: 'wrap' },
        h('span', { class: 'eyebrow' }, 'Every seat gets its own app'),
        h('h2', { class: 'section-title' }, 'A technician should never see a pricing menu.'),
        h('p', { class: 'lede narrow' }, 'Pick a seat. This is what opens on Monday morning.'),
        rolesSection(),
      ),
    ),
    compareSection(),
    h(
      'section',
      { class: 'section proof' },
      h(
        'div',
        { class: 'wrap proof-grid' },
        h('blockquote', null, '“I do not want to learn software. I want to know what I sold this week and who owes me.”', h('cite', null, '— every one-truck owner, ever')),
        h(
          'div',
          { class: 'proof-stats' },
          h('div', null, h('b', null, '2 min'), h('span', null, 'estimate to sent')),
          h('div', null, h('b', null, '1 tab'), h('span', null, 'clients, jobs, inbox')),
          h('div', null, h('b', null, '6'), h('span', null, 'default roles')),
          h('div', null, h('b', null, '0'), h('span', null, 'spreadsheets required')),
        ),
      ),
    ),
    downloadSection(),
    h(
      'section',
      { class: 'final-cta' },
      h(
        'div',
        { class: 'wrap final-inner' },
        h('h2', null, 'Open the shop. Kick the tires.'),
        h('p', null, 'The demo runs the entire product on sample data — chimney sweeps, a diner hood vent, a three-stack property. Change the role at the top and watch the app change with it.'),
        h(
          'div',
          { class: 'hero-actions' },
          h('a', { class: 'btn btn-primary btn-lg', href: '#/demo' }, 'Launch the demo', icon('arrow', 18)),
          h('a', { class: 'btn btn-outline btn-lg', href: '#/demo/portal' }, 'See the customer portal', icon('portal', 18)),
        ),
      ),
    ),
    h(
      'footer',
      { class: 'site-foot' },
      h(
        'div',
        { class: 'wrap foot-inner' },
        h(
          'div',
          null,
          h('div', { class: 'brand' }, h('span', { class: 'brand-tile' }, '1T'), h('span', { class: 'brand-text' }, h('b', null, 'LEDGERLINE'), h('small', null, 'LEONLINK presents · by OneTruck'))),
          h('p', { class: 'fine' }, 'LEONLINK presents Ledgerline by OneTruck. Demo build — data stays in this browser.'),
        ),
        h(
          'div',
          { class: 'foot-links' },
          h('a', { href: '#/demo' }, 'Demo'),
          h('a', { href: '#roles' }, 'Roles'),
          h('a', { href: '#get' }, 'Install'),
          h('a', { href: '#/demo/settings' }, 'Import / export'),
        ),
      ),
    ),
  )
}

interface InstallWindow extends Window {
  onetruckInstall?: () => void
}
