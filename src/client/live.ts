import { seedRoles, tax as taxAmount, total as docTotal, withLinePermissions } from './seed.ts'
import { DEFAULT_REVIEW_TEMPLATE } from './types.ts'
import type {
  CatalogItem,
  Customer,
  DocStatus,
  Estimate,
  FormSubmission,
  FormTemplate,
  Invoice,
  Job,
  JobStatus,
  Line,
  LLReport,
  LLRequest,
  LLTemplate,
  ProofReport,
  ReviewRequest,
  ReviewSettings,
  Payment,
  PaymentMethod,
  Role,
  Settings,
  State,
  User,
} from './types.ts'

/** Raw shapes from GET /api?a=state (loosely typed — the server is the authority). */
export interface ApiState {
  business?: Record<string, unknown>
  billing?: Record<string, unknown>
  role?: string
  usage?: unknown
  limits?: unknown
  mail?: boolean
  stripe?: { configured?: boolean }
  stripeConnect?: { connected?: boolean; chargesEnabled?: boolean; payoutsEnabled?: boolean; detailsSubmitted?: boolean; requirementsDue?: string[] }
  customers?: Record<string, unknown>[]
  jobs?: Record<string, unknown>[]
  estimates?: Record<string, unknown>[]
  invoices?: Record<string, unknown>[]
  catalog?: Record<string, unknown>[]
  forms?: Record<string, unknown>[]
  submissions?: Record<string, unknown>[]
  roles?: Record<string, unknown>[]
  requests?: Record<string, unknown>[]
  reports?: Record<string, unknown>[]
  templates?: Record<string, unknown>[]
  proofReports?: Record<string, unknown>[]
  reviewRequests?: Record<string, unknown>[]
  reviews?: Record<string, unknown>
}

export interface TeamUser {
  id: string
  name?: string
  email?: string
  role?: string
  createdAt?: number
}

export interface LiveMeta {
  business: Record<string, unknown>
  billing: Record<string, unknown>
  role: string
  usage: unknown
  limits: unknown
  mail: boolean
  stripeConfigured: boolean
  stripeConnect: { connected: boolean; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; requirementsDue: string[] }
}

const str = (v: unknown, d = ''): string => (v === undefined || v === null ? d : String(v))
const num = (v: unknown, d = 0): number => {
  const n = Number(v)
  return isFinite(n) ? n : d
}

const COLORS = ['#ff6a13', '#3d8fb0', '#8a6bbf', '#c9a227', '#4f9d69', '#d2553f', '#5b7f61']

const colorFor = (id: string): string => {
  let n = 0
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return COLORS[n % COLORS.length]!
}

/** Ledgerline role string -> OneTruck role id. Unknown roles get least privilege. */
export function mapRole(llRole: string): string {
  switch ((llRole || '').toLowerCase()) {
    case 'owner':
      return 'owner'
    case 'admin':
      return 'office'
    case 'dispatcher':
      return 'shift'
    case 'crew':
      return 'tech'
    default:
      return 'tech'
  }
}

/** OneTruck role id -> Ledgerline role string (for team-add). */
export function unmapRole(otRoleId: string): string {
  switch (otRoleId) {
    case 'owner':
      return 'owner'
    case 'office':
      return 'admin'
    case 'shift':
      return 'dispatcher'
    case 'tech':
      return 'crew'
    default:
      return otRoleId
  }
}

const asLine = (it: Record<string, unknown>, i: number): Line => ({
  id: str(it.id, 'ln_' + i),
  itemId: it.itemId ? str(it.itemId) : null,
  kind: it.kind === 'product' || it.kind === 'warranty' ? it.kind : 'service',
  name: str(it.name),
  description: str(it.description),
  qty: num(it.qty, 0),
  price: num(it.price, 0),
  icon: str(it.icon),
})

const asPayment = (p: Record<string, unknown>, i: number): Payment => {
  const methods = ['stripe', 'paypal', 'ach', 'check', 'cash'] as const
  const method = methods.includes(p.method as PaymentMethod) ? (p.method as PaymentMethod) : 'cash'
  return {
    id: str(p.id, 'pm_' + i),
    at: str(p.at),
    amount: Math.max(0, num(p.amount, 0)),
    method,
    ref: str(p.ref),
  }
}

export function fromApiState(api: ApiState, teamUsers: TeamUser[], apiRoles: Record<string, unknown>[]): State {
  const business = (api.business ?? {}) as Record<string, unknown>

  const customers: Customer[] = (api.customers ?? []).map((c) => ({
    id: str(c.id),
    name: str(c.name),
    contact: str(c.name),
    phone: str(c.phone),
    email: str(c.email),
    address: str(c.address),
    tags: [],
    notes: '',
    createdAt: str(c.createdAt),
    portalToken: c.portalToken ? str(c.portalToken) : undefined,
  }))

  const jobs: Job[] = (api.jobs ?? []).map((j) => ({
    id: str(j.id),
    customerId: str(j.customerId),
    title: str(j.title || j.type, 'Job'),
    date: str(j.date),
    start: str(j.time),
    hours: 1,
    techId: j.techId ? str(j.techId) : null,
    status: (j.status === 'done' ? 'complete' : str(j.status, 'scheduled')) as JobStatus,
    notes: str(j.notes),
    checklist: Array.isArray(j.checklist)
      ? (j.checklist as Record<string, unknown>[]).map((c) => ({ label: str(c.label), done: !!c.done }))
      : [],
  }))

  const estimates: Estimate[] = (api.estimates ?? []).map((e) => ({
    id: str(e.id),
    number: str(e.number, 'EST-' + str(e.id).slice(-4)),
    customerId: str(e.customerId),
    jobId: e.jobId ? str(e.jobId) : null,
    date: str(e.date),
    status: str(e.status, 'draft') as DocStatus,
    lines: Array.isArray(e.items) ? (e.items as Record<string, unknown>[]).map(asLine) : [],
    discountPct: num(e.discountPct, 0),
    taxPct: num(e.taxPct, 0),
    notes: str(e.notes),
    terms: str(e.terms) || undefined,
  }))

  const invoices: Invoice[] = (api.invoices ?? []).map((inv) => {
    const lines = Array.isArray(inv.items) ? (inv.items as Record<string, unknown>[]).map(asLine) : []
    const discountPct = num(inv.discountPct, 0)
    const taxPct = num(inv.taxPct, 0)
    let payments: Payment[] = Array.isArray(inv.payments)
      ? (inv.payments as Record<string, unknown>[]).map(asPayment)
      : []
    if (!payments.length && inv.paidAt) {
      payments = [
        {
          id: 'pm_' + str(inv.id),
          at: str(inv.paidAt),
          amount: docTotal({ lines, discountPct, taxPct }),
          method: (['stripe', 'paypal', 'ach', 'check', 'cash'] as const).includes(inv.paidMethod as PaymentMethod)
            ? (inv.paidMethod as PaymentMethod)
            : 'cash',
          ref: '',
        },
      ]
    }
    return {
      id: str(inv.id),
      number: str(inv.number, 'INV-' + str(inv.id).slice(-4)),
      customerId: str(inv.customerId),
      jobId: inv.jobId ? str(inv.jobId) : null,
      date: str(inv.date),
      due: str(inv.due),
      status: str(inv.status, 'draft') as Invoice['status'],
      lines,
      discountPct,
      taxPct,
      notes: str(inv.notes),
      // Invoices created before terms were editable keep the old hardcoded terms.
      terms: str(inv.terms) || 'Net 14 · 2% monthly after due',
      payments,
    }
  })

  const catalog: CatalogItem[] = (api.catalog ?? []).map((c) => ({
    id: str(c.id),
    kind: c.kind === 'product' || c.kind === 'warranty' ? c.kind : 'service',
    name: str(c.name),
    description: str(c.description),
    price: Math.max(0, num(c.price, 0)),
    unit: str(c.unit),
    icon: str(c.icon),
  }))

  const forms: FormTemplate[] = (api.forms ?? []).map((f) => ({
    id: str(f.id),
    name: str(f.name),
    description: str(f.description),
    fields: Array.isArray(f.fields)
      ? (f.fields as Record<string, unknown>[]).map((fl, i) => ({
          id: str(fl.id, 'f' + (i + 1)),
          label: str(fl.label),
          type: (['text', 'textarea', 'number', 'select', 'checkbox', 'date', 'photo', 'signature'] as const).includes(
            fl.type as FormTemplate['fields'][number]['type'],
          )
            ? (fl.type as FormTemplate['fields'][number]['type'])
            : 'text',
          options: typeof fl.options === 'string' ? fl.options : '',
          required: !!fl.required,
        }))
      : [],
  }))

  const submissions: FormSubmission[] = (api.submissions ?? []).map((s) => ({
    id: str(s.id),
    templateId: str(s.templateId),
    customerId: str(s.customerId),
    jobId: s.jobId ? str(s.jobId) : null,
    at: str(s.at),
    values: (s.values && typeof s.values === 'object' ? s.values : {}) as Record<string, string>,
  }))

  const team: User[] = (teamUsers ?? []).map((u) => {
    const roleId = mapRole(str(u.role, 'crew'))
    return {
      id: str(u.id),
      name: str(u.name),
      email: str(u.email),
      roleId,
      phone: '',
      color: colorFor(str(u.id)),
      tech: roleId === 'tech',
    }
  })
  const owner: User = {
    id: 'owner',
    name: str(business.name, 'Owner'),
    email: str(business.email),
    roleId: 'owner',
    phone: str(business.phone),
    color: '#ff6a13',
    tech: false,
  }

  const roles: Role[] = withLinePermissions(
    apiRoles && apiRoles.length
      ? apiRoles.map((r) => ({
          id: str(r.id),
          name: str(r.name),
          blurb: str(r.blurb),
          permissions: (Array.isArray(r.permissions) ? r.permissions : []) as Role['permissions'],
          builtin: !!r.builtin,
        }))
      : seedRoles(),
  )

  const requests: LLRequest[] = (api.requests ?? []).map((r) => ({
    id: str(r.id),
    customerId: str(r.customerId),
    estimateId: r.estimateId ? str(r.estimateId) : undefined,
    status: str(r.status),
    createdAt: r.createdAt ? Number(r.createdAt) : undefined,
  }))

  const reports: LLReport[] = (api.reports ?? []).map((r) => ({
    id: str(r.id),
    customerId: str(r.customerId),
    jobId: r.jobId ? str(r.jobId) : undefined,
    templateId: r.templateId ? str(r.templateId) : undefined,
    title: str(r.title),
    date: r.date ? str(r.date) : undefined,
    summary: (r.summary as LLReport['summary']) ?? undefined,
  }))

  const templates: LLTemplate[] = (api.templates ?? []).map((t) => ({
    id: str(t.id),
    name: str(t.name),
    questions: Array.isArray(t.questions) ? t.questions : [],
  }))

  const proofReports: ProofReport[] = (api.proofReports ?? []).map((r) => ({
    id: str(r.id),
    customerId: str(r.customerId),
    jobId: r.jobId ? str(r.jobId) : null,
    title: str(r.title, 'Photo report'),
    notes: str(r.notes),
    pairs: Array.isArray(r.pairs)
      ? (r.pairs as Record<string, unknown>[]).map((p, i) => ({
          id: str(p.id, 'pp' + (i + 1)),
          label: str(p.label),
          before: str(p.before),
          after: str(p.after),
          beforeAt: str(p.beforeAt),
          afterAt: str(p.afterAt),
          note: str(p.note),
        }))
      : [],
    createdAt: str(r.createdAt),
    updatedAt: str(r.updatedAt),
    sentAt: str(r.sentAt),
  }))

  const reviewRequests: ReviewRequest[] = (api.reviewRequests ?? [])
    .map((r) => ({
      id: str(r.id),
      customerId: str(r.customerId),
      invoiceId: r.invoiceId ? str(r.invoiceId) : null,
      jobId: r.jobId ? str(r.jobId) : null,
      at: str(r.at),
      status: (r.status === 'failed' || r.status === 'demo' ? r.status : 'sent') as ReviewRequest['status'],
      via: str(r.via, 'email'),
      trigger: (r.trigger === 'invoice-paid' || r.trigger === 'job-complete' ? r.trigger : 'manual') as ReviewRequest['trigger'],
    }))
    .sort((a, b) => b.at.localeCompare(a.at))

  const reviewsRaw = (api.reviews ?? {}) as Record<string, unknown>
  const reviewSettings: ReviewSettings = {
    link: str(reviewsRaw.link),
    auto: !!reviewsRaw.auto,
    template: str(reviewsRaw.template, DEFAULT_REVIEW_TEMPLATE) || DEFAULT_REVIEW_TEMPLATE,
  }

  return {
    version: 1,
    customers,
    jobs,
    catalog,
    estimates,
    invoices,
    messages: [],
    forms,
    submissions,
    users: [owner, ...team],
    roles,
    settings: {
      companyName: str(business.name, 'Ledgerline'),
      tagline: '',
      phone: str(business.phone),
      email: str(business.email),
      taxPct: num(business.taxPct, 8),
      invoiceTerms: str(business.invoiceTerms) || 'Net 14 · 2% monthly after due',
      netDays: Math.min(365, Math.max(0, num(business.netDays, 14))),
      payments: { stripe: true, paypal: false, ach: false },
    },
    currentUserId: 'owner',
    portalCustomerId: null,
    requests,
    reports,
    templates,
    proofReports,
    reviewRequests,
    reviewSettings,
  }
}

/** Inverse mapping for the diff sync: OT record -> save/savesettings body. */
export function toApiSave(kind: string, record: unknown): Record<string, unknown> {
  const r = record as Record<string, unknown>
  switch (kind) {
    case 'estimate': {
      const e = r as unknown as Estimate
      return {
        id: e.id,
        customerId: e.customerId,
        jobId: e.jobId,
        date: e.date,
        status: e.status,
        number: e.number,
        discountPct: e.discountPct,
        taxPct: e.taxPct,
        notes: e.notes,
        terms: e.terms ?? '',
        lines: e.lines,
        title: 'Estimate ' + e.number,
        tax: taxAmount(e),
      }
    }
    case 'invoice': {
      const i = r as unknown as Invoice
      return {
        id: i.id,
        customerId: i.customerId,
        jobId: i.jobId,
        date: i.date,
        due: i.due,
        status: i.status,
        number: i.number,
        discountPct: i.discountPct,
        taxPct: i.taxPct,
        notes: i.notes,
        terms: i.terms ?? '',
        lines: i.lines,
        tax: taxAmount(i),
        payments: i.payments.map((p) => ({ amount: p.amount, method: p.method, at: p.at, ref: p.ref })),
      }
    }
    case 'job': {
      const j = r as unknown as Job
      return {
        id: j.id,
        customerId: j.customerId,
        title: j.title,
        date: j.date,
        time: j.start,
        status: j.status === 'complete' ? 'done' : j.status,
        notes: j.notes,
        checklist: j.checklist,
        techId: j.techId,
      }
    }
    case 'customer': {
      const c = r as unknown as Customer
      return { id: c.id, name: c.name, phone: c.phone, email: c.email, address: c.address }
    }
    case 'settings': {
      const s = r as unknown as Settings
      return { business: { name: s.companyName, phone: s.phone, email: s.email, taxPct: s.taxPct, invoiceTerms: s.invoiceTerms, netDays: s.netDays } }
    }
    default:
      return { ...(r as Record<string, unknown>) }
  }
}
