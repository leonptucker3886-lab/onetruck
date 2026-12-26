import { api, apiLogout, apiRaw, apiState } from './api.ts'
import {
  fromApiState,
  mapRole,
  toApiSave,
  unmapRole,
  type ApiState,
  type LiveMeta,
  type TeamUser,
} from './live.ts'
import { createInitialState, withLinePermissions } from './seed.ts'
import { DEFAULT_REVIEW_TEMPLATE } from './types.ts'
import type { Permission, Role, State, User } from './types.ts'
import { toast } from './ui.ts'

export type AppMode = 'demo' | 'live'

const KEY = 'onetruck.demo.v3'
const LIVE_USER_KEY = 'll-user-id'

export type Section =
  | 'dashboard'
  | 'customers'
  | 'estimates'
  | 'invoices'
  | 'catalog'
  | 'forms'
  | 'proof'
  | 'reviews'
  | 'reports'
  | 'team'
  | 'settings'
  | 'portal'

export interface UIState {
  section: Section
  customerId: string | null
  estimateId: string | null
  invoiceId: string | null
  jobId: string | null
  proofId: string | null
  search: string
  boardTech: string
  crmTab: 'customers' | 'board' | 'inbox'
  catalogTab: 'service' | 'product' | 'warranty' | 'material'
  portalTab: string
}

const freshUI = (): UIState => ({
  section: 'dashboard',
  customerId: null,
  estimateId: null,
  invoiceId: null,
  jobId: null,
  proofId: null,
  search: '',
  boardTech: '',
  crmTab: 'customers',
  catalogTab: 'service',
  portalTab: 'overview',
})

const SYNC_COLLECTIONS = ['customers', 'jobs', 'estimates', 'invoices', 'catalog', 'forms', 'submissions', 'roles', 'proofReports', 'reviewRequests'] as const

/**
 * The API's save/del actions take a SINGULAR kind (customer, job, estimate,
 * invoice, form, submission, role, catalog) while the state collections are
 * plural. Sending a collection key straight through gets "Unknown kind."
 * from the API and the record is never saved — so map here.
 */
const API_KIND: Record<(typeof SYNC_COLLECTIONS)[number], string> = {
  customers: 'customer',
  jobs: 'job',
  estimates: 'estimate',
  invoices: 'invoice',
  catalog: 'catalog',
  forms: 'form',
  submissions: 'submission',
  roles: 'role',
  proofReports: 'proofReport',
  reviewRequests: 'reviewRequest',
}

class Store {
  state: State
  mode: AppMode = 'demo'
  meta: LiveMeta | null = null
  liveUserId: string | null = null
  ui: UIState = freshUI()
  private listeners = new Set<() => void>()
  private saveTimer: number | undefined
  private pendingTeamPasswords = new Map<string, string>()

  constructor() {
    this.state = this.load()
  }

  private load(): State {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as State
        if (parsed && parsed.version === 1 && Array.isArray(parsed.customers)) {
          // States saved before the live arrays existed lack them; fill defensively.
          parsed.requests = Array.isArray(parsed.requests) ? parsed.requests : []
          parsed.reports = Array.isArray(parsed.reports) ? parsed.reports : []
          parsed.templates = Array.isArray(parsed.templates) ? parsed.templates : []
          parsed.proofReports = Array.isArray(parsed.proofReports) ? parsed.proofReports : []
          parsed.reviewRequests = Array.isArray(parsed.reviewRequests) ? parsed.reviewRequests : []
          parsed.reviewSettings = parsed.reviewSettings ?? { link: '', auto: false, template: DEFAULT_REVIEW_TEMPLATE }
          parsed.roles = withLinePermissions(Array.isArray(parsed.roles) ? parsed.roles : [])
          return parsed
        }
      }
    } catch {
      /* corrupted storage falls back to a fresh demo */
    }
    return createInitialState()
  }

  get isLive(): boolean {
    return this.mode === 'live'
  }

  /**
   * Proofline/Reviewline are included with paid plans. Demo always works
   * (it is the sales demo). Live: paid/founders or an active trial works;
   * while BILLING_ENABLED is off on the server everything is on, matching
   * freeLimitError in api/index.js. Free plan after trial = locked.
   */
  get paidAccess(): { allowed: boolean; demo: boolean; trial: boolean } {
    if (this.mode === 'demo') return { allowed: true, demo: true, trial: false }
    const billing = (this.meta?.billing ?? {}) as Record<string, unknown>
    const plan = String(billing.plan ?? 'free')
    const status = String(billing.status ?? 'unpaid')
    if (['good', 'better', 'best'].includes(plan) && status === 'active') {
      return { allowed: true, demo: false, trial: false }
    }
    // Leon, 2026-12-25: everything free through Feb 28, 2027, no card;
    // after that, free for life up to 5 customers. Server state names the
    // access kind; the checks below mirror it if an older state is cached.
    const access = String(billing.access ?? '')
    if (['paid', 'free-period', 'free-5-customers'].includes(access)) {
      return { allowed: true, demo: false, trial: false }
    }
    if (status.startsWith('free_until_') && Date.now() < Math.max(Number(billing.freeUntil || 0), Date.parse('2027-03-01T00:00:00-05:00'))) {
      return { allowed: true, demo: false, trial: false }
    }
    const customers = Number(((this.meta?.usage ?? {}) as Record<string, unknown>).customers ?? 0)
    if (access !== 'locked' && customers <= 5) {
      return { allowed: true, demo: false, trial: false }
    }
    return { allowed: false, demo: false, trial: false }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /**
   * Mutate the state and re-render. The state is cloned first so the live
   * sync can diff the pre-edit snapshot; in demo mode the clone is persisted
   * to localStorage instead.
   */
  update(mutator: (s: State) => void): void {
    const before = this.state
    const next = structuredClone(this.state)
    mutator(next)
    this.state = next
    if (this.mode === 'demo') this.persist()
    else void this.syncDiff(before, next)
    this.emit()
  }

  setUI(patch: Partial<UIState>): void {
    if (patch.section && patch.section !== this.ui.section) {
      try {
        const base = this.mode === 'live' ? '#/app' : '#/demo'
        history.replaceState(null, '', `${base}/${patch.section}`)
      } catch {
        /* history is unavailable in some embedded webviews */
      }
    }
    Object.assign(this.ui, patch)
    this.emit()
  }

  emit(): void {
    for (const fn of this.listeners) fn()
  }

  private persist(): void {
    window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.state))
      } catch {
        /* storage may be full or blocked in private mode */
      }
    }, 120)
  }

  /** Live mode: load the tenant's state + team, map it into OT shape. */
  async enterLive(loginUser: { id: string } | null = null): Promise<void> {
    const apiStateData = await apiState<ApiState>()
    const team = await apiRaw<{ users: TeamUser[] }>('team-list')
    this.state = fromApiState(apiStateData, team.users, apiStateData.roles ?? [])
    this.meta = {
      business: (apiStateData.business ?? {}) as Record<string, unknown>,
      billing: (apiStateData.billing ?? {}) as Record<string, unknown>,
      role: String(apiStateData.role ?? 'owner'),
      usage: apiStateData.usage,
      limits: apiStateData.limits,
      mail: !!apiStateData.mail,
      stripeConfigured: !!apiStateData.stripe?.configured,
      stripeConnect: {
        connected: !!apiStateData.stripeConnect?.connected,
        chargesEnabled: !!apiStateData.stripeConnect?.chargesEnabled,
        payoutsEnabled: !!apiStateData.stripeConnect?.payoutsEnabled,
        detailsSubmitted: !!apiStateData.stripeConnect?.detailsSubmitted,
        requirementsDue: apiStateData.stripeConnect?.requirementsDue ?? [],
      },
    }
    if (loginUser?.id) {
      try {
        localStorage.setItem(LIVE_USER_KEY, loginUser.id)
      } catch {
        /* storage unavailable */
      }
      this.liveUserId = loginUser.id
    } else {
      let stored: string | null = null
      try {
        stored = localStorage.getItem(LIVE_USER_KEY)
      } catch {
        /* storage unavailable */
      }
      const matched = team.users.find((u) => mapRole(String(u.role ?? '')) === mapRole(this.meta!.role))
      this.liveUserId = stored ?? matched?.id ?? null
    }
    this.state.currentUserId = this.liveUserId ?? 'owner'
    this.mode = 'live'
    this.emit()
  }

  /** Sign out of live mode and return to the demo. */
  async exitLive(): Promise<void> {
    try {
      await apiLogout()
    } catch {
      /* already signed out */
    }
    try {
      localStorage.removeItem(LIVE_USER_KEY)
    } catch {
      /* storage unavailable */
    }
    this.liveUserId = null
    this.meta = null
    this.pendingTeamPasswords.clear()
    this.mode = 'demo'
    this.state = this.load()
    this.emit()
  }

  /**
   * Add a team member in live mode. The password is held only until the sync
   * sends it to team-add; it is never written into state or localStorage.
   */
  addTeamMember(user: User, password: string): void {
    this.pendingTeamPasswords.set(user.id, password)
    this.update((s) => {
      s.users.push(user)
    })
  }

  reset(): void {
    if (this.mode === 'live') {
      toast('Reset is only available in the demo.', 'warn')
      return
    }
    this.state = createInitialState()
    this.ui = freshUI()
    localStorage.removeItem(KEY)
    this.emit()
  }

  /**
   * Diff `before` vs `after` and push the changes to the Ledgerline API.
   * Network failures are queued by api() itself, so state stands; any other
   * failure restores the pre-edit state and toasts.
   */
  private async syncDiff(before: State, after: State): Promise<void> {
    try {
      for (const key of SYNC_COLLECTIONS) {
        const beforeMap = new Map(before[key].map((r) => [r.id, r]))
        const afterMap = new Map(after[key].map((r) => [r.id, r]))
        for (const [id, rec] of afterMap) {
          const prev = beforeMap.get(id)
          if (!prev || JSON.stringify(prev) !== JSON.stringify(rec)) {
            const apiKind = API_KIND[key]
            await api('save', { kind: apiKind, body: toApiSave(apiKind, rec) })
          }
        }
        for (const id of beforeMap.keys()) {
          if (!afterMap.has(id)) await api('del', { kind: API_KIND[key], id })
        }
      }
      const beforeUsers = new Map(before.users.map((u) => [u.id, u]))
      const afterUsers = new Map(after.users.map((u) => [u.id, u]))
      for (const [id, u] of afterUsers) {
        if (!beforeUsers.has(id)) {
          const pw = this.pendingTeamPasswords.get(id)
          if (!pw) throw new Error('Cannot create ' + u.name + ' on the server: no password was given.')
          await apiRaw('team-add', { body: { name: u.name, email: u.email, role: unmapRole(u.roleId), password: pw } })
          this.pendingTeamPasswords.delete(id)
        }
      }
      for (const id of beforeUsers.keys()) {
        if (!afterUsers.has(id)) await apiRaw('team-remove', { body: { userId: id } })
      }
      const b = before.settings
      const a = after.settings
      if (b.companyName !== a.companyName || b.phone !== a.phone || b.email !== a.email || b.taxPct !== a.taxPct || b.invoiceTerms !== a.invoiceTerms || b.netDays !== a.netDays) {
        await api('savesettings', { body: toApiSave('settings', a) })
      }
      if (JSON.stringify(before.reviewSettings) !== JSON.stringify(after.reviewSettings)) {
        await api('savesettings', { body: { reviews: after.reviewSettings } })
      }
    } catch (e) {
      this.state = before
      this.emit()
      toast(e instanceof Error ? e.message : 'Could not save that change.', 'warn')
    }
  }

  get me(): User {
    return this.state.users.find((u) => u.id === this.state.currentUserId) ?? this.state.users[0]!
  }

  get myRole(): Role {
    return this.roleOf(this.me)
  }

  roleOf(user: User): Role {
    return (
      this.state.roles.find((r) => r.id === user.roleId) ?? {
        id: user.roleId,
        name: user.roleId,
        permissions: [],
        builtin: false,
        blurb: '',
      }
    )
  }

  can(permission: Permission): boolean {
    return this.myRole.permissions.includes(permission)
  }
}

export const store = new Store()
