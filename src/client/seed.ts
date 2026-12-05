import {
  DEFAULT_REVIEW_TEMPLATE,
  type CatalogItem,
  type Customer,
  type Estimate,
  type FormTemplate,
  type Invoice,
  type Job,
  type Line,
  type Message,
  type ProofReport,
  type ReviewRequest,
  type Role,
  type State,
  type User,
} from './types.ts'

export const uid = (prefix = 'id'): string =>
  `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`

const day = (offset: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d.toISOString().slice(0, 10)
}

const stamp = (offsetDays: number, hour = 9): string => {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  d.setHours(hour, 12, 0, 0)
  return d.toISOString()
}

const ALL = [
  'view.dashboard',
  'view.customers',
  'edit.customers',
  'view.schedule',
  'edit.schedule',
  'view.estimates',
  'edit.estimates',
  'view.invoices',
  'edit.invoices',
  'record.payment',
  'view.catalog',
  'edit.catalog',
  'view.forms',
  'edit.forms',
  'view.team',
  'edit.team',
  'view.reports',
  'view.proof',
  'view.reviews',
  'manage.settings',
  'view.portal',
  'complete.job',
] as Role['permissions']

const TECH = [
  'view.dashboard',
  'view.customers',
  'view.schedule',
  'view.forms',
  'complete.job',
  'view.catalog',
  'view.proof',
] as Role['permissions']

/**
 * Roles saved before Proofline/Reviewline existed lack the new permissions.
 * Union them into the builtin roles (techs snap proof photos in the field;
 * office/service/csr run review requests). Custom roles are left alone.
 */
export function withLinePermissions(roles: Role[]): Role[] {
  const grant: Record<string, Role['permissions']> = {
    owner: ['view.proof', 'view.reviews'],
    office: ['view.proof', 'view.reviews'],
    service: ['view.proof', 'view.reviews'],
    shift: ['view.proof'],
    csr: ['view.proof', 'view.reviews'],
    tech: ['view.proof'],
  }
  return roles.map((r) => {
    const add = grant[r.id]
    if (!add) return r
    const permissions = [...r.permissions]
    for (const p of add) if (!permissions.includes(p)) permissions.push(p)
    return { ...r, permissions }
  })
}

export const seedRoles = (): Role[] => [
  { id: 'owner', name: 'Owner', permissions: ALL, builtin: true, blurb: 'Full access. Sets custom roles and permissions.' },
  {
    id: 'office',
    name: 'Office Manager',
    permissions: ALL.filter((p) => p !== 'manage.settings'),
    builtin: true,
    blurb: 'Runs the office: books, bills, chases money, imports data.',
  },
  {
    id: 'service',
    name: 'Service Manager',
    permissions: [
      'view.dashboard', 'view.customers', 'edit.customers', 'view.schedule', 'edit.schedule',
      'view.estimates', 'edit.estimates', 'view.invoices', 'view.catalog', 'edit.catalog',
      'view.forms', 'edit.forms', 'view.team', 'view.reports', 'view.proof', 'view.reviews', 'complete.job', 'view.portal',
    ],
    builtin: true,
    blurb: 'Owns sold work, crews, and quality control.',
  },
  {
    id: 'shift',
    name: 'Shift Supervisor',
    permissions: [
      'view.dashboard', 'view.customers', 'view.schedule', 'edit.schedule', 'view.estimates',
      'view.invoices', 'view.catalog', 'view.forms', 'view.team', 'view.proof', 'complete.job',
    ],
    builtin: true,
    blurb: 'Moves today’s work, signs off jobs, keeps the crew moving.',
  },
  {
    id: 'csr',
    name: 'Customer Service Rep',
    permissions: [
      'view.dashboard', 'view.customers', 'edit.customers', 'view.schedule', 'edit.schedule',
      'view.estimates', 'edit.estimates', 'view.invoices', 'view.catalog', 'view.forms', 'view.proof', 'view.reviews', 'view.portal',
    ],
    builtin: true,
    blurb: 'Answers the phone, books calls, sends estimates and reminders.',
  },
  {
    id: 'tech',
    name: 'Technician',
    permissions: TECH,
    builtin: true,
    blurb: 'Sees today’s route, customer details, and the forms to fill in the field.',
  },
]

const seedUsers = (): User[] => [
  { id: 'u_marcus', name: 'Marcus Leone', roleId: 'owner', phone: '(518) 555-0110', email: 'marcus@leonlink.co', color: '#ff6a13', tech: false },
  { id: 'u_priya', name: 'Priya Shah', roleId: 'office', phone: '(518) 555-0134', email: 'priya@leonlink.co', color: '#3d8fb0', tech: false },
  { id: 'u_dale', name: 'Dale Brubaker', roleId: 'service', phone: '(518) 555-0177', email: 'dale@leonlink.co', color: '#8a6bbf', tech: false },
  { id: 'u_nina', name: 'Nina Ortiz', roleId: 'shift', phone: '(518) 555-0182', email: 'nina@leonlink.co', color: '#c9a227', tech: false },
  { id: 'u_tyler', name: 'Tyler Beam', roleId: 'csr', phone: '(518) 555-0190', email: 'tyler@leonlink.co', color: '#4f9d69', tech: false },
  { id: 'u_ruben', name: 'Ruben Salas', roleId: 'tech', phone: '(518) 555-0161', email: 'ruben@leonlink.co', color: '#d2553f', tech: true },
  { id: 'u_cody', name: 'Cody Marsh', roleId: 'tech', phone: '(518) 555-0168', email: 'cody@leonlink.co', color: '#5b7f61', tech: true },
]

const seedCatalog = (): CatalogItem[] => [
  { id: 'it_sweep', kind: 'service', name: 'Chimney Sweep', description: 'Standard flue brush, firebox vacuum, creosote check, photo report.', price: 129, unit: 'each', icon: '🧹' },
  { id: 'it_dryer', kind: 'service', name: 'Dryer Vent Cleaning', description: 'Full lint removal, exterior vent clear, airflow test.', price: 99, unit: 'each', icon: '🌀' },
  { id: 'it_inspect', kind: 'service', name: 'Level 2 Inspection', description: 'Camera scan of flue, joints, crown and cap. Written report.', price: 249, unit: 'each', icon: '🔎' },
  { id: 'it_repoint', kind: 'service', name: 'Masonry Repoint', description: 'Grind and repoint failing mortar joints in firebox or stack.', price: 38, unit: 'linear ft', icon: '🧱' },
  { id: 'it_cap', kind: 'service', name: 'Cap & Crown Install', description: 'Fabricate and set stainless cap with crown seal.', price: 425, unit: 'each', icon: '🛠️' },
  { id: 'it_duct', kind: 'service', name: 'Duct Cleaning', description: 'Per supply run: agitation, negative pressure, sanitize.', price: 35, unit: 'per vent', icon: '💨' },
  { id: 'it_gas', kind: 'service', name: 'Gas Fireplace Service', description: 'Burner clean, pilot check, CO test, glass clean.', price: 159, unit: 'each', icon: '🔥' },
  { id: 'it_gutter', kind: 'service', name: 'Gutter Cleaning', description: 'Blow out gutters and downspouts, ground check.', price: 185, unit: 'each', icon: '🍂' },
  { id: 'it_caplin', kind: 'product', name: 'Chimney Cap — Stainless', description: '5/8 mesh, lifetime stainless, fits up to 13x13.', price: 145, unit: 'each', icon: '🪙' },
  { id: 'it_liner', kind: 'product', name: 'Flex Liner 6"', description: 'Insulated stainless liner, per foot, with fittings.', price: 26, unit: 'per ft', icon: '📏' },
  { id: 'it_creosote', kind: 'product', name: 'Creosote Remover', description: '2 lb tub, stage 2–3 treatment.', price: 34, unit: 'each', icon: '🧪' },
  { id: 'it_alarm', kind: 'product', name: 'Smoke / CO Alarm', description: 'Combo unit, 10-year sealed battery.', price: 49, unit: 'each', icon: '🚨' },
  { id: 'it_brush', kind: 'product', name: 'Hearth Brush Kit', description: 'Brush, shovel, poker, stand. Customer keeps it.', price: 58, unit: 'each', icon: '🪵' },
  { id: 'it_sweepplan', kind: 'warranty', name: '1-Year Sweep Plan', description: 'One sweep + one inspection, priority booking.', price: 99, unit: 'per year', icon: '📅' },
  { id: 'it_warranty3', kind: 'warranty', name: '3-Year Chimney Warranty', description: 'Covers liner and cap workmanship, annual check included.', price: 249, unit: 'each', icon: '🛡️' },
  { id: 'it_maintenance', kind: 'warranty', name: 'Annual Maintenance Plan', description: 'Two visits per year, 15% off all repairs.', price: 189, unit: 'per year', icon: '🔁' },
]

const CUSTOMERS: Array<[string, string, string, string, string, string, string[], string]> = [
  ['c1', 'Marlowe Residence', 'Dana Marlowe', '(518) 555-2210', 'dana.marlowe@example.com', '14 Cedar Hollow Rd, Slingerlands', ['Chimney', 'VIP'], 'Dog in the yard — call before pulling in. Gate code 4412.'],
  ['c2', 'Brightside Diner', 'Gus Whitaker', '(518) 555-2298', 'gus@brightsidediner.example', '812 Broadway, Albany', ['Commercial', 'Hood vent'], 'Service before 10am only. Ask for Gus or the day lead.'],
  ['c3', '8th St. Property Group', 'Renee Vasquez', '(518) 555-2333', 'renee@8thstpg.example', '220 8th St, Troy', ['Property mgmt', 'Net 30'], 'Bills 3 buildings with us. PO number required on invoices.'],
  ['c4', 'Kowalski Duplex', 'Peter Kowalski', '(518) 555-2401', 'pkowalski@example.com', '77 Rowland Ave, Cohoes', ['Duplex'], 'Tenant in lower unit is the contact for access.'],
  ['c5', 'Hearthstone Inn', 'Mira Lindqvist', '(518) 555-2450', 'mira@hearthstoneinn.example', '9 River Rd, Saratoga', ['Commercial', 'Two stacks'], 'Two stacks, east and west. West stack needs ladder work.'],
  ['c6', 'Denton Rental #4', 'Calvin Denton', '(518) 555-2512', 'calvin.denton@example.com', '145 Summit St, Rensselaer', ['Rental'], 'Vacant between tenants — lockbox 0091.'],
  ['c7', 'Sunfield Church', 'Pastor Ray Okafor', '(518) 555-2588', 'office@sunfield.example', '301 Miller Rd, Latham', ['Commercial', 'Nonprofit'], 'Sunday service 9–11. Never schedule then.'],
  ['c8', 'Tanner House', 'Alex Tanner', '(518) 555-2640', 'alex.tanner@example.com', '32 Birch Ln, Delmar', ['Residential'], 'New homeowner. Interested in the annual plan.'],
]

const seedCustomers = (): Customer[] =>
  CUSTOMERS.map(([id, name, contact, phone, email, address, tags, notes]) => ({
    id,
    name,
    contact,
    phone,
    email,
    address,
    tags,
    notes,
    createdAt: day(-120 + Math.floor(Math.random() * 60)),
  }))

const line = (item: CatalogItem, qty = 1): Line => ({
  id: uid('ln'),
  itemId: item.id,
  kind: item.kind,
  name: item.name,
  description: item.description,
  qty,
  price: item.price,
  icon: item.icon,
})

const seedJobs = (): Job[] => [
  {
    id: 'j1', customerId: 'c1', title: 'Annual sweep + inspection', date: day(0), start: '08:00', hours: 2,
    techId: 'u_ruben', status: 'in_progress', notes: 'Bring 8" brush, customer has two flues.',
    checklist: [
      { label: 'Drop cloths down', done: true },
      { label: 'Brush both flues', done: true },
      { label: 'Firebox vacuum', done: false },
      { label: 'Photo report sent', done: false },
    ],
  },
  {
    id: 'j2', customerId: 'c3', title: 'Three-stack sweep — 8th St', date: day(0), start: '11:30', hours: 5,
    techId: 'u_cody', status: 'scheduled', notes: 'PO 4419. Bill to Renee, net 30.',
    checklist: [{ label: 'Check lockbox', done: false }, { label: 'Sweep all three', done: false }],
  },
  {
    id: 'j3', customerId: 'c2', title: 'Hood vent + duct clean', date: day(1), start: '07:00', hours: 4,
    techId: 'u_ruben', status: 'scheduled', notes: 'Before service. Bring negative air machine.',
    checklist: [{ label: 'Cover fryers', done: false }],
  },
  {
    id: 'j4', customerId: 'c5', title: 'West stack cap install', date: day(1), start: '13:00', hours: 3,
    techId: 'u_cody', status: 'scheduled', notes: 'Ladder work. Second man required.',
    checklist: [{ label: 'Confirm 28ft ladder', done: false }],
  },
  {
    id: 'j5', customerId: 'c4', title: 'Dryer vent — lower unit', date: day(2), start: '09:30', hours: 1.5,
    techId: 'u_ruben', status: 'scheduled', notes: 'Tenant home after 9.',
    checklist: [],
  },
  {
    id: 'j6', customerId: 'c8', title: 'Estimate walkthrough', date: day(-1), start: '15:00', hours: 1,
    techId: 'u_dale', status: 'complete', notes: 'Quoted liner and cap. Wants financing options.',
    checklist: [{ label: 'Photos taken', done: true }],
  },
  {
    id: 'j7', customerId: 'c7', title: 'Sanctuary flue inspection', date: day(3), start: '10:00', hours: 3,
    techId: null, status: 'unscheduled', notes: 'Not on the board yet — needs a second tech.',
    checklist: [],
  },
  {
    id: 'j8', customerId: 'c6', title: 'Turnover sweep', date: day(-4), start: '12:00', hours: 2,
    techId: 'u_cody', status: 'invoiced', notes: 'Passed. Lockbox returned to owner.',
    checklist: [{ label: 'Unit left clean', done: true }],
  },
]

const seedEstimates = (catalog: CatalogItem[]): Estimate[] => {
  const by = (id: string): CatalogItem => catalog.find((i) => i.id === id) as CatalogItem
  return [
    {
      id: 'e1', number: 'EST-1041', customerId: 'c8', jobId: 'j6', date: day(-1), status: 'sent',
      lines: [line(by('it_sweep')), line(by('it_liner'), 24), line(by('it_caplin')), line(by('it_warranty3'))],
      discountPct: 0, taxPct: 8, notes: 'Liner measured at 24 ft. Cap in stainless. Good for 30 days.',
    },
    {
      id: 'e2', number: 'EST-1040', customerId: 'c5', jobId: 'j4', date: day(1), status: 'approved',
      lines: [line(by('it_cap')), line(by('it_repoint'), 18)], discountPct: 5, taxPct: 8,
      notes: 'Approved by Mira on the phone. Discount honored as repeat commercial.',
    },
    {
      id: 'e3', number: 'EST-1039', customerId: 'c1', jobId: 'j1', date: day(-6), status: 'invoiced',
      lines: [line(by('it_sweep')), line(by('it_inspect')), line(by('it_sweepplan'))],
      discountPct: 0, taxPct: 8, notes: 'Plan added at the door.',
    },
    {
      id: 'e4', number: 'EST-1042', customerId: 'c3', jobId: null, date: day(0), status: 'draft',
      lines: [line(by('it_inspect')), line(by('it_repoint'), 40), line(by('it_cap'))],
      discountPct: 10, taxPct: 8, notes: 'Bundle pricing for all three buildings.',
    },
  ]
}

const seedInvoices = (catalog: CatalogItem[]): Invoice[] => {
  const by = (id: string): CatalogItem => catalog.find((i) => i.id === id) as CatalogItem
  return [
    {
      id: 'i1', number: 'INV-2207', customerId: 'c6', jobId: 'j8', date: day(-4), due: day(10), status: 'sent',
      lines: [line(by('it_sweep')), line(by('it_creosote'))], discountPct: 0, taxPct: 8, notes: 'Thanks Calvin.',
      payments: [],
    },
    {
      id: 'i2', number: 'INV-2206', customerId: 'c1', jobId: 'j1', date: day(-6), due: day(9), status: 'paid',
      lines: [line(by('it_sweep')), line(by('it_inspect')), line(by('it_sweepplan'))], discountPct: 0, taxPct: 8,
      notes: '',
      payments: [{ id: uid('pm'), at: stamp(-5, 14), amount: 0, method: 'stripe', ref: 'pi_3NxDemo' }],
    },
    {
      id: 'i3', number: 'INV-2205', customerId: 'c2', jobId: null, date: day(-12), due: day(2), status: 'partial',
      lines: [line(by('it_duct'), 12), line(by('it_gas'))], discountPct: 5, taxPct: 8, notes: 'Balance due Friday.',
      payments: [{ id: uid('pm'), at: stamp(-8, 11), amount: 260, method: 'ach', ref: 'ACH-8841' }],
    },
    {
      id: 'i4', number: 'INV-2204', customerId: 'c3', jobId: null, date: day(-26), due: day(-11), status: 'sent',
      lines: [line(by('it_inspect')), line(by('it_repoint'), 22)], discountPct: 0, taxPct: 8, notes: 'PO 4388.',
      payments: [],
    },
  ]
}

const seedMessages = (): Message[] => [
  {
    id: 'm1', customerId: 'c8', from: 'customer', author: 'Alex Tanner', at: stamp(-1, 16),
    body: 'Can you send the estimate to my wife too? She handles the money side. Also is the liner price per foot or total?',
    files: ['photo_current_setup.jpg'],
  },
  {
    id: 'm2', customerId: 'c8', from: 'company', author: 'Tyler Beam', at: stamp(-1, 17),
    body: 'Sent it over, Alex — $26 per foot, 24 ft measured, so $624 of the total is liner. Happy to add your wife to the portal.',
    files: [],
  },
  {
    id: 'm3', customerId: 'c2', from: 'customer', author: 'Gus Whitaker', at: stamp(0, 7),
    body: 'Crew here yet? We open at 11 and the hood has to be clear by then.',
    files: [],
  },
  {
    id: 'm4', customerId: 'c5', from: 'customer', author: 'Mira Lindqvist', at: stamp(-2, 13),
    body: 'Attached is the inspection photo from our other vendor. West stack crown is cracked — please look when you come.',
    files: ['stack_crown_crack.jpg', 'roofline.pdf'],
  },
]

const seedForms = (): FormTemplate[] => [
  {
    id: 'f1', name: 'Sweep Close-Out', description: 'Completed by the tech on every chimney sweep before leaving.',
    fields: [
      { id: 'ff1', label: 'Flues swept', type: 'number', options: '', required: true },
      { id: 'ff2', label: 'Creosote level found', type: 'select', options: 'Stage 1,Stage 2,Stage 3', required: true },
      { id: 'ff3', label: 'Blockage found', type: 'checkbox', options: '', required: false },
      { id: 'ff4', label: 'Photo of firebox', type: 'photo', options: '', required: true },
      { id: 'ff5', label: 'Notes for the office', type: 'textarea', options: '', required: false },
      { id: 'ff6', label: 'Customer signature', type: 'signature', options: '', required: true },
    ],
  },
  {
    id: 'f2', name: 'Safety Walkthrough', description: 'Required at first visit and every plan renewal.',
    fields: [
      { id: 'ff7', label: 'CO alarm present and tested', type: 'checkbox', options: '', required: true },
      { id: 'ff8', label: 'Cap condition', type: 'select', options: 'Good,Fair,Replace', required: true },
      { id: 'ff9', label: 'Photo of cap', type: 'photo', options: '', required: false },
      { id: 'ff10', label: 'Date tested', type: 'date', options: '', required: true },
    ],
  },
  {
    id: 'f3', name: 'Intake — New Call', description: 'CSR fills this while the phone is still ringing.',
    fields: [
      { id: 'ff11', label: 'What are they burning?', type: 'select', options: 'Wood,Gas,Pellet,Oil,Not sure', required: true },
      { id: 'ff12', label: 'Last sweep', type: 'text', options: '', required: false },
      { id: 'ff13', label: 'Anything visible from the ground?', type: 'textarea', options: '', required: false },
      { id: 'ff14', label: 'Best time to call', type: 'text', options: '', required: false },
    ],
  },
]

/* Demo before/after art: inline SVG scenes (no external images in the demo). */
const demoPhoto = (label: string, sky: string, stack: string, ground: string): string => {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='800' height='600'>` +
    `<rect width='800' height='600' fill='${sky}'/>` +
    `<rect y='440' width='800' height='160' fill='${ground}'/>` +
    `<polygon points='120,440 400,240 680,440' fill='#5a4632'/>` +
    `<rect x='170' y='420' width='460' height='120' fill='#e8ddc8'/>` +
    `<rect x='520' y='120' width='90' height='220' fill='${stack}'/>` +
    `<rect x='505' y='100' width='120' height='28' fill='#3c3c3c'/>` +
    `<rect x='240' y='450' width='70' height='90' fill='#7a5a3a'/>` +
    `<rect x='360' y='450' width='90' height='70' fill='#bcd3dd'/>` +
    `<text x='400' y='70' font-family='Arial' font-size='44' font-weight='bold' fill='#ffffff' text-anchor='middle'>${label}</text></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

const seedProofReports = (): ProofReport[] => [
  {
    id: 'pr1',
    customerId: 'c1',
    jobId: 'j1',
    title: 'Annual sweep + inspection — Marlowe Residence',
    notes: 'Both flues brushed and vacuumed. Right flue cap was loose — reseated and sealed. Safe to burn.',
    pairs: [
      {
        id: 'pp1',
        label: 'Chimney stack & cap',
        before: demoPhoto('BEFORE', '#8a9299', '#4a4a4a', '#6b7a5e'),
        after: demoPhoto('AFTER', '#7fb2d9', '#9a5a44', '#7d9b6a'),
        beforeAt: stamp(-1, 8),
        afterAt: stamp(-1, 10),
        note: 'Creosote glaze on the crown, cap sitting crooked. Crown sealed, cap reseated.',
      },
      {
        id: 'pp2',
        label: 'Firebox',
        before: demoPhoto('BEFORE', '#6e6259', '#33302c', '#54483c'),
        after: demoPhoto('AFTER', '#a08b74', '#6b4a36', '#7a6a55'),
        beforeAt: stamp(-1, 8),
        afterAt: stamp(-1, 10),
        note: 'Stage 1 creosote, swept clean. Damper opens full travel.',
      },
    ],
    createdAt: stamp(-1, 10),
    updatedAt: stamp(-1, 10),
    sentAt: stamp(-1, 11),
  },
]

const seedReviewRequests = (): ReviewRequest[] => [
  { id: 'rv1', customerId: 'c1', invoiceId: 'i2', jobId: 'j1', at: stamp(-5, 15), status: 'sent', via: 'email', trigger: 'invoice-paid' },
  { id: 'rv2', customerId: 'c8', invoiceId: null, jobId: 'j6', at: stamp(-1, 16), status: 'sent', via: 'email', trigger: 'manual' },
  { id: 'rv3', customerId: 'c6', invoiceId: null, jobId: 'j8', at: stamp(-4, 13), status: 'sent', via: 'email', trigger: 'job-complete' },
]

export function createInitialState(): State {
  const catalog = seedCatalog()
  const estimates = seedEstimates(catalog)
  const invoices = seedInvoices(catalog)
  const paid = invoices.find((i) => i.id === 'i2')
  if (paid && paid.payments[0]) paid.payments[0].amount = subtotal(paid) + tax(paid) - discount(paid)
  invoices
    .filter((i) => i.id === 'i3')
    .forEach((i) => {
      i.status = 'partial'
    })
  return {
    version: 1,
    customers: seedCustomers(),
    jobs: seedJobs(),
    catalog,
    estimates,
    invoices,
    messages: seedMessages(),
    forms: seedForms(),
    submissions: [
      {
        id: 'sub1', templateId: 'f1', customerId: 'c1', jobId: 'j1', at: stamp(-1, 10),
        values: { ff1: '2', ff2: 'Stage 1', ff4: 'firebox_before.jpg', ff5: 'Right flue cap is loose. Quote it.' },
      },
    ],
    users: seedUsers(),
    roles: seedRoles(),
    settings: {
      companyName: 'OneTruck',
      tagline: 'Field management for one- and two-truck shops',
      phone: '(518) 555-0110',
      email: 'office@onetruck.example',
      taxPct: 8,
      invoiceTerms: 'Net 14 · 2% monthly after due',
      netDays: 14,
      payments: { stripe: true, paypal: true, ach: true },
    },
    currentUserId: 'u_marcus',
    portalCustomerId: 'c8',
    requests: [],
    reports: [],
    templates: [],
    proofReports: seedProofReports(),
    reviewRequests: seedReviewRequests(),
    reviewSettings: {
      link: 'https://g.page/r/onetruck-demo/review',
      auto: true,
      template: DEFAULT_REVIEW_TEMPLATE,
    },
  }
}

export const subtotal = (doc: { lines: Line[] }): number =>
  doc.lines.reduce((sum, l) => sum + l.qty * l.price, 0)

export const discount = (doc: { lines: Line[]; discountPct: number }): number =>
  subtotal(doc) * (doc.discountPct / 100)

export const tax = (doc: { lines: Line[]; discountPct: number; taxPct: number }): number =>
  (subtotal(doc) - discount(doc)) * (doc.taxPct / 100)

export const total = (doc: { lines: Line[]; discountPct: number; taxPct: number }): number =>
  subtotal(doc) - discount(doc) + tax(doc)

export const paidTotal = (invoice: Invoice): number =>
  invoice.payments.reduce((sum, p) => sum + p.amount, 0)

export const invoiceBalance = (invoice: Invoice): number =>
  Math.max(0, Math.round((total(invoice) - paidTotal(invoice)) * 100) / 100)
