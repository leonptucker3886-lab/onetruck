import { createInitialState } from './seed.ts'
import type { Permission, Role, State, User } from './types.ts'

const KEY = 'onetruck.demo.v3'

export type Section =
  | 'dashboard'
  | 'customers'
  | 'estimates'
  | 'invoices'
  | 'catalog'
  | 'forms'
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
  search: string
  boardTech: string
  crmTab: 'customers' | 'board' | 'inbox'
  catalogTab: 'service' | 'product' | 'warranty'
  portalTab: string
}

const freshUI = (): UIState => ({
  section: 'dashboard',
  customerId: null,
  estimateId: null,
  invoiceId: null,
  jobId: null,
  search: '',
  boardTech: '',
  crmTab: 'customers',
  catalogTab: 'service',
  portalTab: 'overview',
})

class Store {
  state: State
  ui: UIState = freshUI()
  private listeners = new Set<() => void>()
  private saveTimer: number | undefined

  constructor() {
    this.state = this.load()
  }

  private load(): State {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as State
        if (parsed && parsed.version === 1 && Array.isArray(parsed.customers)) return parsed
      }
    } catch {
      /* corrupted storage falls back to a fresh demo */
    }
    return createInitialState()
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Mutate the state, persist it, and re-render. */
  update(mutator: (s: State) => void): void {
    mutator(this.state)
    this.persist()
    this.emit()
  }

  setUI(patch: Partial<UIState>): void {
    if (patch.section && patch.section !== this.ui.section) {
      try {
        history.replaceState(null, '', `#/demo/${patch.section}`)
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

  reset(): void {
    this.state = createInitialState()
    this.ui = freshUI()
    localStorage.removeItem(KEY)
    this.emit()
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
