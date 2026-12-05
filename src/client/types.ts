export type Permission =
  | 'view.dashboard'
  | 'view.customers'
  | 'edit.customers'
  | 'view.schedule'
  | 'edit.schedule'
  | 'view.estimates'
  | 'edit.estimates'
  | 'view.invoices'
  | 'edit.invoices'
  | 'record.payment'
  | 'view.catalog'
  | 'edit.catalog'
  | 'view.forms'
  | 'edit.forms'
  | 'view.team'
  | 'edit.team'
  | 'view.reports'
  | 'view.proof'
  | 'view.reviews'
  | 'manage.settings'
  | 'view.portal'
  | 'complete.job'

export const ALL_PERMISSIONS: { id: Permission; label: string }[] = [
  { id: 'view.dashboard', label: 'See dashboard' },
  { id: 'view.customers', label: 'See customers' },
  { id: 'edit.customers', label: 'Add / edit customers' },
  { id: 'view.schedule', label: 'See schedule' },
  { id: 'edit.schedule', label: 'Book / move jobs' },
  { id: 'view.estimates', label: 'See estimates' },
  { id: 'edit.estimates', label: 'Build / send estimates' },
  { id: 'view.invoices', label: 'See invoices' },
  { id: 'edit.invoices', label: 'Edit invoices' },
  { id: 'record.payment', label: 'Record payments' },
  { id: 'view.catalog', label: 'See item list' },
  { id: 'edit.catalog', label: 'Edit item list' },
  { id: 'view.forms', label: 'See forms' },
  { id: 'edit.forms', label: 'Build forms' },
  { id: 'view.team', label: 'See team' },
  { id: 'edit.team', label: 'Manage team' },
  { id: 'view.reports', label: 'See reports' },
  { id: 'view.proof', label: 'Proofline photo reports' },
  { id: 'view.reviews', label: 'Reviewline review requests' },
  { id: 'manage.settings', label: 'Company settings' },
  { id: 'view.portal', label: 'Open customer portal' },
  { id: 'complete.job', label: 'Close out jobs' },
]

export interface Role {
  id: string
  name: string
  permissions: Permission[]
  builtin: boolean
  blurb: string
}

export interface User {
  id: string
  name: string
  roleId: string
  phone: string
  email: string
  color: string
  tech: boolean
}

export interface Customer {
  id: string
  name: string
  contact: string
  phone: string
  email: string
  address: string
  tags: string[]
  notes: string
  createdAt: string
  portalToken?: string
}

export type JobStatus = 'unscheduled' | 'scheduled' | 'in_progress' | 'complete' | 'invoiced'

export interface Job {
  id: string
  customerId: string
  title: string
  date: string
  start: string
  hours: number
  techId: string | null
  status: JobStatus
  notes: string
  checklist: { label: string; done: boolean }[]
}

export type ItemKind = 'service' | 'product' | 'warranty' | 'material'

export interface CatalogItem {
  id: string
  kind: ItemKind
  name: string
  description: string
  price: number
  unit: string
  icon: string
  cost?: number
  markupPct?: number
}

export interface Line {
  id: string
  itemId: string | null
  kind: ItemKind
  name: string
  description: string
  qty: number
  price: number
  icon: string
  cost?: number
}

export type DocStatus = 'draft' | 'sent' | 'approved' | 'declined' | 'invoiced'

export interface Estimate {
  id: string
  number: string
  customerId: string
  jobId: string | null
  date: string
  status: DocStatus
  lines: Line[]
  discountPct: number
  taxPct: number
  notes: string
  terms?: string
  createdBy?: string
  soldBy?: string
}

export type InvoiceStatus = 'draft' | 'sent' | 'partial' | 'paid'

export interface Payment {
  id: string
  at: string
  amount: number
  method: PaymentMethod
  ref: string
  collectedBy?: string
}

export type PaymentMethod = 'stripe' | 'paypal' | 'ach' | 'check' | 'cash'

export interface Invoice {
  id: string
  number: string
  customerId: string
  jobId: string | null
  date: string
  due: string
  status: InvoiceStatus
  lines: Line[]
  discountPct: number
  taxPct: number
  notes: string
  terms?: string
  payments: Payment[]
  createdBy?: string
  soldBy?: string
}

export interface Message {
  id: string
  customerId: string
  from: 'customer' | 'company'
  author: string
  body: string
  at: string
  files: string[]
}

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'checkbox'
  | 'date'
  | 'photo'
  | 'signature'

export interface FormField {
  id: string
  label: string
  type: FieldType
  options: string
  required: boolean
}

export interface FormTemplate {
  id: string
  name: string
  description: string
  fields: FormField[]
}

export interface FormSubmission {
  id: string
  templateId: string
  customerId: string
  jobId: string | null
  at: string
  values: Record<string, string>
}

/** Proofline: one before/after photo pair. Photos are downscaled JPEG data URLs. */
export interface ProofPair {
  id: string
  label: string
  before: string
  after: string
  beforeAt: string
  afterAt: string
  note: string
}

export interface ProofReport {
  id: string
  customerId: string
  jobId: string | null
  title: string
  notes: string
  pairs: ProofPair[]
  createdAt: string
  updatedAt: string
  sentAt: string
}

export type ReviewTrigger = 'manual' | 'invoice-paid' | 'job-complete'

export interface ReviewRequest {
  id: string
  customerId: string
  invoiceId: string | null
  jobId: string | null
  at: string
  status: 'sent' | 'failed' | 'demo'
  via: string
  trigger: ReviewTrigger
}

export interface ReviewSettings {
  link: string
  auto: boolean
  template: string
}

export const DEFAULT_REVIEW_TEMPLATE =
  'Thanks for choosing {business}, {customer}! Would you leave us a quick Google review? It helps a small crew more than you know: {link}'

export const DEFAULT_TERMS = 'Net 14 · 2% monthly after due'
export const DEFAULT_NET_DAYS = 14

/** Net days named in a terms string ("Net 30 …"), else null. */
export const netDaysFromTerms = (terms: string): number | null => {
  const m = /net\s*(\d{1,3})/i.exec(terms)
  return m ? Math.min(365, Number(m[1])) : null
}

export interface Settings {
  companyName: string
  tagline: string
  phone: string
  email: string
  taxPct: number
  invoiceTerms: string
  netDays: number
  payments: Record<'stripe' | 'paypal' | 'ach', boolean>
}

export interface State {
  version: number
  customers: Customer[]
  jobs: Job[]
  catalog: CatalogItem[]
  estimates: Estimate[]
  invoices: Invoice[]
  messages: Message[]
  forms: FormTemplate[]
  submissions: FormSubmission[]
  users: User[]
  roles: Role[]
  settings: Settings
  currentUserId: string
  portalCustomerId: string | null
  requests: LLRequest[]
  reports: LLReport[]
  templates: LLTemplate[]
  proofReports: ProofReport[]
  reviewRequests: ReviewRequest[]
  reviewSettings: ReviewSettings
}

/** Live-only data from the Ledgerline backend, stored as received. */
export interface LLRequest {
  id: string
  customerId: string
  estimateId?: string
  status: string
  createdAt?: number
}

export interface LLReport {
  id: string
  customerId: string
  jobId?: string
  templateId?: string
  title: string
  date?: string
  summary?: { pass: number; attention: number; fail: number }
}

export interface LLTemplate {
  id: string
  name: string
  questions: unknown[]
}
