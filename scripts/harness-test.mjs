// Harness for the merged Ledgerline API (phases 0–1).
// Local only: in-memory Neon, stubbed Stripe + Resend. No network, no real money.
// Run: node scripts/harness-test.mjs   (exit 0 = all pass)

import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DATABASE_URL = 'postgres://stub:stub@neon-stub.local/ledgerline'
process.env.STRIPE_SECRET_KEY = 'sk_test_stub'
process.env.RESEND_API_KEY = 're_stub'
// BILLING_ENABLED intentionally unset (free limits off).

/* ---------------- in-memory Neon ---------------- */
const settings = new Map()
const records = new Map() // `${kind}:${id}` -> { id, kind, data }

function sqlStub(query, params) {
  const q = query.replace(/\s+/g, ' ').trim()
  if (q.startsWith('SELECT v FROM settings WHERE k=$1')) {
    const v = settings.get(params[0])
    return v === undefined ? [] : [{ v }]
  }
  if (q.startsWith('INSERT INTO settings (k,v) VALUES')) {
    settings.set(params[0], params[1])
    return []
  }
  if (q.startsWith('DELETE FROM settings WHERE k=$1')) {
    settings.delete(params[0])
    return []
  }
  if (q.startsWith('SELECT id, data FROM records WHERE kind=$1 AND id=$2')) {
    const row = records.get(params[0] + ':' + params[1])
    return row ? [{ id: row.id, data: row.data }] : []
  }
  if (q.startsWith("SELECT id, data FROM records WHERE kind=$1 AND data->>'tenantId'=$2")) {
    const out = []
    for (const row of records.values()) {
      if (row.kind === params[0] && row.data && row.data.tenantId === params[1]) out.push({ id: row.id, data: row.data })
    }
    return out
  }
  if (q.startsWith('UPDATE records SET data=$3 WHERE kind=$1 AND id=$2 RETURNING id')) {
    const key = params[0] + ':' + params[1]
    const row = records.get(key)
    if (!row) return []
    row.data = typeof params[2] === 'string' ? JSON.parse(params[2]) : params[2]
    return [{ id: params[1] }]
  }
  if (q.startsWith('INSERT INTO records (id,kind,data) VALUES')) {
    const data = typeof params[2] === 'string' ? JSON.parse(params[2]) : params[2]
    records.set(params[1] + ':' + params[0], { id: params[0], kind: params[1], data })
    return []
  }
  if (q.startsWith('DELETE FROM records WHERE kind=$1 AND id=$2')) {
    records.delete(params[0] + ':' + params[1])
    return []
  }
  if (q.startsWith("SELECT data FROM records WHERE kind='file'")) {
    const out = []
    for (const row of records.values()) {
      if (row.kind === 'file' && row.data && row.data.tenantId === params[0]) out.push({ data: row.data })
    }
    return out
  }
  if (q.startsWith("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1")) {
    for (const row of records.values()) {
      if (row.kind === 'customer' && row.data && row.data.portalToken === params[0]) return [{ id: row.id, data: row.data }]
    }
    return []
  }
  throw new Error('unhandled SQL: ' + query)
}

/* ---------------- stubbed fetch: Neon + Stripe + Resend ---------------- */
const stripeCalls = []
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url)
  if (u.startsWith('https://neon-stub.local/sql')) {
    const { query, params } = JSON.parse(opts.body)
    const rows = sqlStub(query, params || [])
    return { ok: true, text: async () => JSON.stringify({ rows }) }
  }
  if (u === 'https://api.stripe.com/v1/checkout/sessions') {
    stripeCalls.push({ url: u, body: String(opts.body || '') })
    return { ok: true, json: async () => ({ url: 'https://checkout.stripe.com/cs_live_stub123' }) }
  }
  if (u === 'https://api.stripe.com/v1/billing_portal/sessions') {
    stripeCalls.push({ url: u, body: String(opts.body || '') })
    return { ok: true, json: async () => ({ url: 'https://billing.stripe.com/session_stub' }) }
  }
  if (u === 'https://api.resend.com/emails') {
    return { ok: true, json: async () => ({ id: 're_stub' }) }
  }
  throw new Error('unexpected fetch: ' + u)
}

const require = createRequire(import.meta.url)
// api/index.js is CommonJS but the repo package.json is "type": "module",
// so require it via a .cjs copy (re-copied fresh on every run).
const apiCopy = path.join(os.tmpdir(), 'onetruck-harness-api.cjs')
fs.copyFileSync(new URL('../api/index.js', import.meta.url), apiCopy)
const handler = require(apiCopy)

/* ---------------- fake req/res ---------------- */
function call(action, { method = 'GET', body = null, cookie = '', query = '' } = {}) {
  return new Promise((resolve, reject) => {
    const qs = new URLSearchParams({ a: action })
    if (query) for (const [k, v] of new URLSearchParams(query)) qs.set(k, v)
    const req = new EventEmitter()
    req.url = '/api?' + qs.toString()
    req.method = method
    req.headers = { host: 'test.local', 'x-forwarded-proto': 'https' }
    if (cookie) req.headers.cookie = cookie
    const headers = {}
    const res = {
      statusCode: 200,
      setHeader: (k, v) => { headers[k.toLowerCase()] = v },
      end: (chunk) => {
        let parsed = null
        try { parsed = chunk ? JSON.parse(String(chunk)) : null } catch { parsed = String(chunk) }
        resolve({ status: res.statusCode, headers, body: parsed })
      },
    }
    Promise.resolve()
      .then(() => handler(req, res))
      .catch(reject)
    if (method === 'POST') {
      const payload = JSON.stringify(body ?? {})
      setImmediate(() => {
        req.emit('data', Buffer.from(payload))
        req.emit('end')
      })
    }
  })
}

const cookieOf = (res) => {
  const setCookie = res.headers['set-cookie'] || ''
  return String(setCookie).split(';')[0]
}

/* ---------------- assertions ---------------- */
let passed = 0
let failed = 0
function check(name, cond, extra) {
  if (cond) {
    passed++
    console.log(`  ok ${passed + failed}. ${name}`)
  } else {
    failed++
    console.log(`FAIL ${passed + failed}. ${name}${extra ? ' — ' + extra : ''}`)
  }
}

async function main() {
  // 1. file loads
  check('1. api/index.js loads as a handler', typeof handler === 'function')

  // 2. signup creates a tenant + owner cookie
  const signup = await call('signup', {
    method: 'POST',
    body: { businessName: 'Harness Shop', email: 'owner@harness.test', password: 'ownerpass1' },
  })
  check('2. signup returns 200 + tenantId + owner cookie', signup.status === 200 && !!signup.body?.tenantId && cookieOf(signup).startsWith('ll='), `status=${signup.status} body=${JSON.stringify(signup.body)}`)
  const tenantId = signup.body?.tenantId
  const ownerCookie = cookieOf(signup)

  // 3. team-add creates a member
  const teamAdd = await call('team-add', {
    method: 'POST',
    cookie: ownerCookie,
    body: { name: 'Crew Member', email: 'crew@harness.test', role: 'crew', password: 'crewpass1' },
  })
  check('3. team-add creates a member', teamAdd.status === 200 && teamAdd.body?.ok === true, `status=${teamAdd.status} body=${JSON.stringify(teamAdd.body)}`)

  // 4. member login returns a cookie whose role segment is the member's role (NOT "owner") + a user object
  const memberLogin = await call('login', {
    method: 'POST',
    body: { email: 'crew@harness.test', password: 'crewpass1' },
  })
  const memberCookie = cookieOf(memberLogin)
  const memberParts = decodeURIComponent(memberCookie.slice(3)).split('.')
  check(
    '4. member login: role segment is "crew" (not owner) + user object',
    memberLogin.status === 200 && memberParts[3] === 'crew' && memberLogin.body?.user?.id && memberLogin.body?.user?.role === 'crew',
    `status=${memberLogin.status} cookie=${memberCookie} body=${JSON.stringify(memberLogin.body)}`,
  )

  // 5. owner login still works
  const ownerLogin = await call('login', {
    method: 'POST',
    body: { email: 'owner@harness.test', password: 'ownerpass1' },
  })
  const ownerParts = decodeURIComponent(cookieOf(ownerLogin).slice(3)).split('.')
  check('5. owner login works, role segment "owner"', ownerLogin.status === 200 && ownerParts[3] === 'owner' && ownerLogin.body?.role === 'owner', `status=${ownerLogin.status} body=${JSON.stringify(ownerLogin.body)}`)

  // 6. wrong password -> 401
  const badLogin = await call('login', {
    method: 'POST',
    body: { email: 'owner@harness.test', password: 'wrongpass' },
  })
  check('6. wrong password -> 401', badLogin.status === 401, `status=${badLogin.status}`)

  // 7. state returns catalog/forms/submissions/roles collections
  const state = await call('state', { cookie: ownerCookie })
  const hasCollections =
    state.status === 200 &&
    Array.isArray(state.body?.catalog) &&
    Array.isArray(state.body?.forms) &&
    Array.isArray(state.body?.submissions) &&
    Array.isArray(state.body?.roles)
  check('7. state returns catalog/forms/submissions/roles collections', hasCollections, `status=${state.status} keys=${state.body ? Object.keys(state.body).join(',') : 'none'}`)

  // Seed a customer for the doc saves.
  const cust = await call('save', {
    method: 'POST',
    cookie: ownerCookie,
    query: 'kind=customer',
    body: { id: 'cust_1', name: 'Harness Customer', phone: '555-0001', email: 'cust@harness.test', address: '1 Test Ln' },
  })
  check('7b. (setup) customer save ok', cust.status === 200 && cust.body?.ok === true, `status=${cust.status}`)

  // 8. save estimate with lines stores items + server-computed total + number
  //    lines: 2 x $100 = $200 subtotal; 10% discount = $20; 8% tax on $180 = $14.40; total = $194.40
  const estSave = await call('save', {
    method: 'POST',
    cookie: ownerCookie,
    query: 'kind=estimate',
    body: {
      id: 'est_1',
      customerId: 'cust_1',
      number: 'EST-1001',
      date: '2026-11-29',
      status: 'draft',
      discountPct: 10,
      taxPct: 8,
      lines: [{ id: 'ln_1', itemId: null, kind: 'service', name: 'Sweep', description: '', qty: 2, price: 100, icon: '' }],
    },
  })
  const state2 = await call('state', { cookie: ownerCookie })
  const est = state2.body?.estimates?.find((e) => e.id === 'est_1')
  check(
    '8. estimate save: items stored + total $194.40 + number EST-1001',
    estSave.status === 200 &&
      Array.isArray(est?.items) &&
      est.items.length === 1 &&
      est.items[0].qty === 2 &&
      est.total === 194.4 &&
      est.tax === 14.4 &&
      est.number === 'EST-1001',
    `save=${estSave.status} est=${JSON.stringify(est)}`,
  )

  // 9. save job with checklist + techId round-trips
  const jobSave = await call('save', {
    method: 'POST',
    cookie: ownerCookie,
    query: 'kind=job',
    body: {
      id: 'job_1',
      customerId: 'cust_1',
      title: 'Chimney sweep',
      date: '2026-11-30',
      time: '09:00',
      status: 'scheduled',
      checklist: [{ label: 'Bring ladder', done: false }, { label: 'Cover floor', done: true }],
      techId: memberLogin.body?.user?.id ?? null,
    },
  })
  const state3 = await call('state', { cookie: ownerCookie })
  const job = state3.body?.jobs?.find((j) => j.id === 'job_1')
  check(
    '9. job save: checklist + techId round-trip',
    jobSave.status === 200 &&
      Array.isArray(job?.checklist) &&
      job.checklist.length === 2 &&
      job.checklist[0].label === 'Bring ladder' &&
      job.checklist[1].done === true &&
      job.techId === memberLogin.body?.user?.id,
    `save=${jobSave.status} job=${JSON.stringify(job)}`,
  )

  // 10. savesettings with a stripe payload does NOT create a t:<id>:stripe row
  const ss = await call('savesettings', {
    method: 'POST',
    cookie: ownerCookie,
    body: {
      business: { name: 'Harness Shop', phone: '555-0001', email: 'owner@harness.test', taxPct: 8 },
      stripe: { publishableKey: 'pk_test_evil', secretKey: 'sk_test_evil' },
    },
  })
  const stripeRow = settings.get(`t:${tenantId}:stripe`)
  check('10. savesettings stripe payload creates no t:<id>:stripe row', ss.status === 200 && stripeRow === undefined, `status=${ss.status} stripeRow=${stripeRow}`)

  // 11. admin action -> 404
  const admin = await call('admin', { cookie: ownerCookie })
  check('11. admin action -> 404', admin.status === 404, `status=${admin.status}`)

  // 12. ensure-demo with no demo tenant does NOT touch the last tenant's auth row
  const authBefore = settings.get(`t:${tenantId}:auth`)
  const demo = await call('ensure-demo', { cookie: ownerCookie })
  const authAfter = settings.get(`t:${tenantId}:auth`)
  check(
    '12. ensure-demo (no demo tenant) leaves the tenant auth row untouched',
    authBefore === authAfter && demo.status === 500,
    `demoStatus=${demo.status} before=${authBefore} after=${authAfter}`,
  )

  // 13. team-list response contains no salt/hash
  const teamList = await call('team-list', { cookie: ownerCookie })
  const users = teamList.body?.users ?? []
  const leaks = users.some((u) => 'salt' in u || 'hash' in u)
  check('13. team-list contains no salt/hash', teamList.status === 200 && users.length === 1 && !leaks, `status=${teamList.status} users=${JSON.stringify(users)}`)

  // 14. pay-invoice: no subscription_data keys, metadata[period] from body.period
  const invSave = await call('save', {
    method: 'POST',
    cookie: ownerCookie,
    query: 'kind=invoice',
    body: {
      id: 'inv_1',
      customerId: 'cust_1',
      number: 'INV-1001',
      date: '2026-11-29',
      due: '2026-12-29',
      status: 'unpaid',
      discountPct: 0,
      taxPct: 0,
      lines: [{ id: 'ln_1', itemId: null, kind: 'service', name: 'Sweep', description: '', qty: 1, price: 250, icon: '' }],
    },
  })
  const pay = await call('pay-invoice', {
    method: 'POST',
    cookie: ownerCookie,
    body: { invoiceId: 'inv_1', period: 'year' },
  })
  const stripeBody = stripeCalls.length ? new URLSearchParams(stripeCalls[stripeCalls.length - 1].body) : null
  const hasSubData = stripeBody ? [...stripeBody.keys()].some((k) => k.startsWith('subscription_data')) : true
  check(
    '14. pay-invoice: Checkout form has no subscription_data + metadata[period]=year',
    invSave.status === 200 &&
      pay.status === 200 &&
      pay.body?.url === 'https://checkout.stripe.com/cs_live_stub123' &&
      stripeBody !== null &&
      !hasSubData &&
      stripeBody.get('metadata[period]') === 'year' &&
      stripeBody.get('mode') === 'payment',
    `invSave=${invSave.status} pay=${pay.status} ${JSON.stringify(pay.body)} stripeBody=${stripeBody ? stripeBody.toString() : 'none'}`,
  )

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error('harness crashed:', e)
  process.exit(2)
})
