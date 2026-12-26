// Ledgerline API — rebuilt from frontend contract + DB forensics (2026-10-01)
// Node 24 runtime, zero deps.
// DB: Neon Postgres via HTTP SQL API. Files: inline base64 in records (frontend supports {data,mime,filename}).
// Auth: settings t:<tenantId>:auth {salt,hash}; hash = crypto.scryptSync(pw, salt, 32).hex()
// Cookie: ll=<ts>.<tenantId>.o.owner.<sig>; sig = HMAC-SHA256(t:<tenantId>:secret, "ts.tenantId.o.owner")

const crypto = require("crypto");

/* ---------------- demo-tenant guard (production defense-in-depth) ----------------
   The demo tenant (marked t:<id>:demo) is publicly logged into. These guards make sure
   nothing on it can reach real Stripe / Resend. The dedicated sandboxed demo
   lives at ledgerline-demo-chi.vercel.app (DEMO_MODE build). */
const DEMO_TENANT = "e1360f77-d688-4e73-bcde-5fbf680117d8";
const isDemoTenant = tid => tid === DEMO_TENANT;

/* ---------------- Neon HTTP SQL ---------------- */
function neonHost() {
  const u = new URL(process.env.DATABASE_URL);
  return u.hostname;
}
async function sql(query, params) {
  const res = await fetch(`https://${neonHost()}/sql`, {
    method: "POST",
    headers: { "Neon-Connection-String": process.env.DATABASE_URL, "Content-Type": "application/json" },
    body: JSON.stringify(params && params.length ? { query, params } : { query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error("db: " + text.slice(0, 300));
  const data = JSON.parse(text);
  return data.rows || [];
}
async function getSetting(k) {
  const rows = await sql("SELECT v FROM settings WHERE k=$1 LIMIT 1", [k]);
  return rows.length ? rows[0].v : null;
}
async function setSetting(k, v) {
  await sql("INSERT INTO settings (k,v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v", [k, v]);
}
async function delSetting(k) { await sql("DELETE FROM settings WHERE k=$1", [k]); }

/* ---------------- records ---------------- */
const uid = () => crypto.randomUUID();
async function getRecord(kind, id) {
  const rows = await sql("SELECT id, data FROM records WHERE kind=$1 AND id=$2 LIMIT 1", [kind, id]);
  return rows.length ? withId(rows[0]) : null;
}
async function listRecords(kind, tenantId) {
  return sql("SELECT id, data FROM records WHERE kind=$1 AND data->>'tenantId'=$2", [kind, tenantId]);
}

// Some forms let a new customer be typed in on the fly ("add a job while on the
// phone"). Estimates handled that; jobs and invoices answered "Pick a customer."
// and silently dropped the booking. Create the customer, then link it.
async function inlineCustomer(tenantId, c, now) {
  if (!c) return null;
  const name = String(c.name || "").trim();
  const phone = String(c.phone || "").trim();
  const email = String(c.email || "").trim();
  if (!name && !phone && !email) return null;
  const id = uid();
  await putRecord("customer", id, {
    tenantId,
    name: name || phone || email,
    phone,
    email,
    address: "",
    createdAt: now,
    portalToken: crypto.randomBytes(12).toString("hex"),
  });
  return id;
}

async function putRecord(kind, id, data) {
  const j = JSON.stringify(data);
  const upd = await sql("UPDATE records SET data=$3 WHERE kind=$1 AND id=$2 RETURNING id", [kind, id, j]);
  if (upd.length === 0) await sql("INSERT INTO records (id,kind,data) VALUES ($1,$2,$3)", [id, kind, j]);
}
async function delRecord(kind, id) {
  await sql("DELETE FROM records WHERE kind=$1 AND id=$2", [kind, id]);
}
const withId = row => Object.assign({}, row.data, { id: row.id });

/* ---------------- auth ---------------- */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString("hex");
}
function sign(tenantId, ts, role, secret) {
  return crypto.createHmac("sha256", secret).update(`${ts}.${tenantId}.o.${role}`).digest("hex");
}
async function tenantSecret(tenantId) {
  return (await getSetting(`t:${tenantId}:secret`)) || crypto.randomBytes(24).toString("hex");
}
async function readAuth(req) {
  const cookies = (req.headers.cookie || "").split(/;\s*/);
  const ll = cookies.find(c => c.startsWith("ll="));
  if (!ll) return null;
  const parts = decodeURIComponent(ll.slice(3)).split(".");
  if (parts.length !== 5) return null;
  const [ts, tenantId, umark, role, sig] = parts;
  const secret = await getSetting(`t:${tenantId}:secret`);
  if (!secret) return null;
  if (sign(tenantId, ts, role, secret) !== sig) return null;
  if (Date.now() - Number(ts) > 30 * 24 * 3600 * 1000) return null;
  return { tenantId, role };
}
/* Atomic append to the tenants list. The old read-modify-write orphaned
   concurrent signups (stress test 2026-12-05: 8 of 10 parallel signups
   lost their list entry and could never log in again). */
async function addTenant(tid) {
  const rows = await sql(
    "UPDATE settings SET v=(v::jsonb || to_jsonb($1::text))::text WHERE k='tenants' AND NOT (v::jsonb @> to_jsonb($1::text)) RETURNING k",
    [tid],
  );
  if (!rows.length) {
    const cur = await getSetting("tenants");
    if (!cur) await sql("INSERT INTO settings (k,v) VALUES ('tenants',$1) ON CONFLICT (k) DO UPDATE SET v=(settings.v::jsonb || to_jsonb($1::text))::text", [JSON.stringify([tid])]);
  }
}
async function tenantByEmail(email) {
  const idx = await getSetting(`email:${email}`);
  if (idx) return idx;
  for (const tid of await tenants()) {
    const biz = await tenantBusiness(tid);
    if ((biz.email || "").trim().toLowerCase() === email) {
      await setSetting(`email:${email}`, tid); // backfill index
      return tid;
    }
  }
  return null;
}
async function tenants() {
  const v = await getSetting("tenants");
  const list = v ? JSON.parse(v) : [];
  return Array.isArray(list) ? list : [];
}
async function tenantBusiness(tenantId) {
  const v = await getSetting(`t:${tenantId}:business`);
  return v ? JSON.parse(v) : {};
}

/* ---------------- helpers ---------------- */
function json(res, code, obj, headers) {
  const h = Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, headers || {});
  res.statusCode = code;
  for (const [k, v] of Object.entries(h)) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}
const err = (res, code, msg, extra) => json(res, code, Object.assign({ error: msg }, extra || {}));
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => { size += c.length; if (size > 12_000_000) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch (e) { reject(new Error("bad json")); } });
    req.on("error", reject);
  });
}
function csvEscape(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csv(rows, cols) {
  return "\ufeff" + cols.map(csvEscape).join(",") + "\n" + rows.map(r => cols.map(c => csvEscape(r[c])).join(",")).join("\n");
}
const ENTITLEMENTS = plan => ({
  cardPayments: plan === "good" || plan === "better" || plan === "best",
  emailReminders: plan === "good" || plan === "better" || plan === "best",
  reviewRequests: plan === "good" || plan === "better" || plan === "best",
  proofline: plan === "good" || plan === "better" || plan === "best",
  reviewline: plan === "good" || plan === "better" || plan === "best",
  portal: plan === "better" || plan === "best",
  api: plan !== "good" && plan !== "free",
  reports: plan === "better" || plan === "best",
});
async function tenantEntitlements(tenantId) {
  const v = await getSetting(`t:${tenantId}:billing`);
  const billing = v ? JSON.parse(v) : (isDemoTenant(tenantId) ? { plan: "best" } : { plan: "free" });
  if (isDemoTenant(tenantId)) return ENTITLEMENTS("best");
  return ENTITLEMENTS((await workspaceAccess(tenantId, billing)) ? "best" : "free");
}

/* ---------------- billing (Leon, 2026-12-25) ----------------
   Full free period: everything open, no card, through February 28, 2027
   inclusive (America/New_York); the gate flips March 1, 2027 00:00 ET.
   FREE FOR LIFE up to 5 customers: a workspace with 5 or fewer customers
   stays open free forever, no card — before, during and after the free
   period. Adding a 6th customer after the free period prompts the
   $25/month subscription ($15 for Brotherhood members with promo); nothing is deleted and existing data stays
   readable/exportable. Paid/comped workspaces (status active, e.g.
   Chimney King) and the demo tenant are unaffected. Stripe Connect
   (crews getting paid by their customers) is separate and untouched.
   Legacy note: FREE_LIMITS once read 10 customers / 5 docs a month, but
   freeLimitError never enforced those counts — it was a blanket paywall.
   The enforced limit is now FREE_CUSTOMER_LIMIT below. */
const BILLING_ENABLED = true;
const FREE_UNTIL_MS = Date.parse("2027-03-01T00:00:00-05:00"); // Mar 1, 2027 00:00 America/New_York
const freePeriodActive = () => Date.now() < FREE_UNTIL_MS;
const TRIAL_DAYS = 0;
const FREE_CUSTOMER_LIMIT = 5;
const FREE_LIMITS = { customers: FREE_CUSTOMER_LIMIT };
async function tenantBilling(tenantId) {
  const v = await getSetting(`t:${tenantId}:billing`);
  return v ? JSON.parse(v) : (isDemoTenant(tenantId) ? { status: "active", plan: "best" } : { status: "free", plan: "free" });
}
async function tenantTrial(tenantId) {
  const v = await getSetting(`t:${tenantId}:trial`);
  return v ? JSON.parse(v) : null;
}
const trialActive = tr => !!(tr && tr.endsAt && Date.now() < Number(tr.endsAt));
const isPaidPlan = b => !!(b && ["good", "better", "best"].includes(b.plan) && b.status === "active");
const isFreePeriodPlan = b => !!(b && String(b.status || "").startsWith("free_until_") && Date.now() < Math.max(Number(b.freeUntil || 0), FREE_UNTIL_MS));
const hasWorkspaceAccess = b => isPaidPlan(b) || isFreePeriodPlan(b);
async function customerCount(tenantId) { return (await listRecords("customer", tenantId)).length; }
/* Open if paid/comped, inside the full-free period, or at/under the
   free-for-life customer limit. knownCount avoids a recount in state. */
async function workspaceAccess(tenantId, billing, knownCount) {
  const b = billing || await tenantBilling(tenantId);
  if (hasWorkspaceAccess(b)) return true;
  const n = knownCount != null ? knownCount : await customerCount(tenantId);
  return n <= FREE_CUSTOMER_LIMIT;
}
const thisMonthStart = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };

/* Returns a message when the workspace has outgrown the free plan, else null. */
async function freeLimitError(tenantId, kind, isNew) {
  if (isDemoTenant(tenantId)) return null;
  if (hasWorkspaceAccess(await tenantBilling(tenantId))) return null;
  if (kind === "customer" && isNew && (await customerCount(tenantId)) >= FREE_CUSTOMER_LIMIT) {
    return "Ledgerline is free for up to 5 customers, for life. A 6th customer needs the $25/month plan ($15 for members — ask how to save $10 and join the group) — subscribe in Settings and keep going. Nothing you made is deleted.";
  }
  return null;
}

/* Proofline/Reviewline are included with paid plans. Mirrors freeLimitError:
   billing off (or the demo tenant) means everything is on; paid/founders and
   an active trial pass; free-after-trial is locked. Returns a message or null. */
async function paidFeatureError(tenantId, label) {
  if (isDemoTenant(tenantId)) return null;
  if (await workspaceAccess(tenantId)) return null;
  return `${label} needs the $25/month plan ($15 for members) once you pass 5 customers. Subscribe in Settings — nothing you made is deleted.`;
}

/* Send one Reviewline request email and log it as a reviewRequest record.
   Auto triggers dedupe: same invoice/job already asked, or the same customer
   auto-asked within 3 days, returns { skipped: true } and sends nothing. */
async function sendReviewRequest(tenantId, cust, opts) {
  const o = opts || {};
  const trigger = ["manual", "invoice-paid", "job-complete"].includes(o.trigger) ? o.trigger : "manual";
  const locked = await paidFeatureError(tenantId, "Reviewline");
  if (locked) return { error: locked, code: 402 };
  if (trigger !== "manual") {
    const rows = await listRecords("reviewRequest", tenantId);
    const asked = rows.map(withId).some(r =>
      (r.status === "sent" || r.status === "demo") &&
      ((o.invoiceId && r.invoiceId === o.invoiceId) ||
        (o.jobId && r.jobId === o.jobId) ||
        (r.customerId === cust.id && r.trigger !== "manual" && Date.now() - new Date(r.at || 0).getTime() < 3 * 86400000)));
    if (asked) return { skipped: true };
  }
  const reviewsV = await getSetting(`t:${tenantId}:reviews`);
  const reviews = reviewsV ? JSON.parse(reviewsV) : {};
  const business = await tenantBusiness(tenantId);
  const link = String(reviews.link || "").trim();
  const template = String(reviews.template || "").trim() ||
    "Thanks for choosing {business}, {customer}! Would you leave us a quick Google review? It helps a small crew more than you know: {link}";
  const message = template
    .replaceAll("{customer}", cust.name || "there")
    .replaceAll("{business}", business.name || "us")
    .replaceAll("{link}", link)
    .trim();
  if (!cust.email || !process.env.RESEND_API_KEY) {
    return { error: "No way to reach this customer — add an email address and connect email in Settings.", code: 500, contact: business };
  }
  const mail = brandedEmail({ businessName: business.name, heading: `How did we do, ${cust.name}?`,
    paragraphs: [message],
    ctaLabel: link ? "Leave a review" : "", ctaUrl: link });
  const ok = await sendEmail(cust.email, `How did we do, ${cust.name}?`, mail.html, { text: mail.text, replyTo: business.email });
  if (!ok) return { error: "The review email could not be delivered.", code: 502 };
  const entry = {
    customerId: cust.id,
    invoiceId: o.invoiceId ? String(o.invoiceId) : null,
    jobId: o.jobId ? String(o.jobId) : null,
    at: new Date().toISOString(),
    status: "sent",
    via: "email",
    trigger,
  };
  const entryId = uid();
  await putRecord("reviewRequest", entryId, Object.assign({ tenantId }, entry));
  return { ok: true, via: ["email"], request: Object.assign({ id: entryId }, entry) };
}

/* Daily job (Vercel cron): nudge before a trial ends, then once when it does. */
async function sendTrialEmails() {
  return 0; // no trials — pay monthly up front
  let sent = 0;
  const now = Date.now();
  for (const tid of await tenants()) {
    if (isDemoTenant(tid)) continue;
    const tr = await tenantTrial(tid);
    if (!tr || !tr.endsAt) continue;
    const biz = await tenantBusiness(tid);
    const to = String(biz.email || "").trim();
    if (!to) continue;
    const left = Number(tr.endsAt) - now;
    if (!tr.reminded3 && left > 0 && left <= 3 * 86400000) {
      const mail = brandedEmail({ businessName: biz.name, heading: "Your Ledgerline trial ends in a few days",
        paragraphs: [`Your trial ends in ${Math.max(1, Math.ceil(left / 86400000))} day(s). Everything stays where it is — after the trial this workspace keeps its data and moves to the free plan (free for up to ${FREE_LIMITS.customers} customers, for life).`],
        ctaLabel: "Open Ledgerline", ctaUrl: "https://app.leonlink.net/settings" });
      if (await sendEmail(to, "Your Ledgerline trial ends in a few days", mail.html, { text: mail.text })) {
        tr.reminded3 = now; await setSetting(`t:${tid}:trial`, JSON.stringify(tr)); sent++;
      }
    } else if (!tr.remindedEnd && left <= 0) {
      const mail = brandedEmail({ businessName: biz.name, heading: "Your Ledgerline trial has ended",
        paragraphs: [`Your trial has ended and this workspace is on the free plan: free for up to ${FREE_LIMITS.customers} customers, for life. Nothing you made has been deleted.`],
        ctaLabel: "Open Ledgerline", ctaUrl: "https://app.leonlink.net/settings" });
      if (await sendEmail(to, "Your Ledgerline trial has ended", mail.html, { text: mail.text })) {
        tr.remindedEnd = now; await setSetting(`t:${tid}:trial`, JSON.stringify(tr)); sent++;
      }
    }
  }
  return sent;
}

/* ---------------- inspection reports ---------------- */
const Q_TYPES = ["yesno", "text", "number", "photo", "select"];
const OUTCOMES = ["pass", "attention", "fail"];
const clip = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
function cleanQuestions(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 150).map((q, i) => {
    const type = Q_TYPES.includes(q && q.type) ? q.type : "text";
    const out = { id: clip(q && q.id, 40) || "q" + (i + 1), label: clip(q && q.label, 300), type, required: !!(q && q.required) };
    if (type === "select") out.options = (Array.isArray(q.options) ? q.options : []).map(o => clip(o, 120)).filter(Boolean).slice(0, 30);
    if (type === "yesno") { out.rate = !!q.rate; out.good = q.good === "no" ? "no" : "yes"; }
    if (q && q.hint) out.hint = clip(q.hint, 300);
    return out;
  }).filter(q => q.label);
}
function cleanAnswers(questions, raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const q of questions) {
    const a = src[q.id];
    if (!a || typeof a !== "object") continue;
    const v = {};
    if (q.type === "yesno" && (a.value === "yes" || a.value === "no")) v.value = a.value;
    if (q.type === "text" && a.value != null) v.value = clip(a.value, 4000);
    if (q.type === "number" && a.value !== "" && a.value != null && isFinite(Number(a.value))) v.value = Number(a.value);
    if (q.type === "select" && a.value != null && (q.options || []).includes(String(a.value))) v.value = String(a.value);
    if (q.type === "photo" && Array.isArray(a.photos)) v.photos = a.photos.slice(0, 12).map(p => ({ fileId: clip(p && p.fileId, 60), filename: clip(p && p.filename, 200) })).filter(p => p.fileId || p.filename);
    if (q.type === "yesno" && OUTCOMES.includes(a.outcome)) v.outcome = a.outcome;
    if (a.note) v.note = clip(a.note, 1000);
    if (Object.keys(v).length) out[q.id] = v;
  }
  return out;
}
function reportSummary(answers) {
  const s = { pass: 0, attention: 0, fail: 0 };
  for (const a of Object.values(answers || {})) if (a && OUTCOMES.includes(a.outcome)) s[a.outcome]++;
  return s;
}
/* ---------------- email (Resend) ----------------
   From-name is always "Ledgerline". The address comes from
   RESEND_FROM; a missing address or Resend's onboarding@resend.dev sandbox
   sender (which can only mail the Resend account owner, never customers)
   falls back to info@leonlink.net, the DKIM/SPF-verified domain. Customer
   mail sets Reply-To to the crew's own email so replies reach the crew. */
function escHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function mailFrom() {
  const raw = String(process.env.RESEND_FROM || "").trim();
  const m = raw.match(/<([^<>\s]+@[^<>\s]+)>/);
  let addr = m ? m[1] : (/^[^\s@]+@[^\s@]+$/.test(raw) ? raw : "");
  if (!addr || /@resend\.dev$/i.test(addr)) addr = "info@leonlink.net";
  return `Ledgerline <${addr}>`;
}
/* One branded template for every email: business name up top, plain
   paragraphs, one button, LEONLINK presents footer. Returns the HTML and a
   matching plain-text alternative. Paragraphs are plain text (escaped). */
function brandedEmail({ businessName, heading, paragraphs, ctaLabel, ctaUrl }) {
  const biz = String(businessName || "").trim();
  const paras = (paragraphs || []).filter(Boolean);
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f4f1ea;font-family:Arial,Helvetica,sans-serif;color:#1c1a17">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e3ddd0;border-radius:12px;padding:28px 28px 20px">` +
    (biz ? `<div style="font-size:20px;font-weight:bold;margin:0 0 4px">${escHtml(biz)}</div>` : "") +
    `<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#8a7f6a;margin:0 0 18px">Ledgerline</div>` +
    `<h1 style="font-size:18px;margin:0 0 12px">${escHtml(heading)}</h1>` +
    paras.map(t => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px">${escHtml(t)}</p>`).join("") +
    (ctaUrl ? `<p style="margin:20px 0 8px"><a href="${escHtml(ctaUrl)}" style="display:inline-block;background:#1c1a17;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 22px;border-radius:8px">${escHtml(ctaLabel || "Open")}</a></p>` +
      `<p style="font-size:13px;line-height:1.5;color:#6b6455;margin:0 0 12px">Or paste this link into your browser:<br><a href="${escHtml(ctaUrl)}" style="color:#6b6455">${escHtml(ctaUrl)}</a></p>` : "") +
    `<div style="border-top:1px solid #e3ddd0;margin-top:20px;padding-top:14px;font-size:12px;color:#8a7f6a">LEONLINK presents Ledgerline &middot; <a href="https://ledgerline.leonlink.net" style="color:#8a7f6a">ledgerline.leonlink.net</a> &middot; <a href="https://workfolk.leonlink.net" style="color:#8a7f6a">workfolk.leonlink.net</a></div>` +
    `</div></body></html>`;
  const text = [biz, "Ledgerline", "", heading, "", ...paras,
    ...(ctaUrl ? ["", `${ctaLabel || "Open"}: ${ctaUrl}`] : []),
    "", "—", "LEONLINK presents Ledgerline · https://ledgerline.leonlink.net · https://workfolk.leonlink.net"].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  return { html, text };
}
async function sendEmail(to, subject, html, opts) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  const o = opts || {};
  try {
    const payload = { from: mailFrom(), to: [to], subject, html };
    if (o.text) payload.text = o.text;
    if (o.replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(o.replyTo).trim())) payload.reply_to = String(o.replyTo).trim();
    if (Array.isArray(o.attachments) && o.attachments.length) payload.attachments = o.attachments;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!r.ok) console.error("sendEmail rejected", r.status, (await r.text().catch(() => "")).slice(0, 300));
    return r.ok;
  } catch (e) { console.error("sendEmail failed", e && e.message); return false; }
}
function baseUrl(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "app.leonlink.net";
  return `${proto}://${host}`;
}


/* ---------------- Stripe Connect (Express, direct charges, no app fee) ----------------
   Each crew onboards its own Express account; invoice Checkout sessions are
   created ON that account so money lands with the crew, not the platform.
   Tenants not yet onboarded keep the platform-key fallback. */
async function stripeFetch(path, { method = "GET", form = null, account = null } = {}) {
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("stripe not configured");
  const headers = { Authorization: "Bearer " + sk };
  if (account) headers["Stripe-Account"] = account;
  let body;
  if (form) { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = form.toString(); }
  const r = await fetch("https://api.stripe.com" + path, { method, headers, body });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data: d };
}
async function tenantConnect(tenantId) {
  const v = await getSetting(`t:${tenantId}:connect`);
  return v ? JSON.parse(v) : null;
}
function connectSnapshot(acct) {
  const req = (acct && acct.requirements) || {};
  return {
    accountId: acct.id,
    chargesEnabled: !!acct.charges_enabled,
    payoutsEnabled: !!acct.payouts_enabled,
    detailsSubmitted: !!acct.details_submitted,
    requirementsDue: [...(req.currently_due || []), ...(req.past_due || [])].slice(0, 20),
    disabledReason: req.disabled_reason || "",
    updatedAt: Date.now(),
  };
}
async function refreshConnect(tenantId) {
  const cur = await tenantConnect(tenantId);
  if (!cur || !cur.accountId) return null;
  const { ok, data } = await stripeFetch("/v1/accounts/" + encodeURIComponent(cur.accountId));
  if (!ok) return cur;
  const snap = Object.assign({}, cur, connectSnapshot(data));
  await setSetting(`t:${tenantId}:connect`, JSON.stringify(snap));
  return snap;
}
const connectPublic = c => c ? {
  connected: !!c.accountId, chargesEnabled: !!c.chargesEnabled,
  payoutsEnabled: !!c.payoutsEnabled, detailsSubmitted: !!c.detailsSubmitted,
  requirementsDue: c.requirementsDue || [],
} : { connected: false, chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, requirementsDue: [] };

/* Record a paid invoice from a Checkout session (shared by stripe-confirm
   and the webhook). Dedupes by payment reference. */
async function recordInvoicePayment(invoiceId, amountTotalCents, ref) {
  const inv = await getRecord("invoice", invoiceId);
  if (!inv) return false;
  const payments = Array.isArray(inv.payments) ? inv.payments : [];
  if (ref && !payments.some(pm => pm && String(pm.ref || "") === ref)) {
    payments.push({ amount: Math.round(Number(amountTotalCents || 0)) / 100, method: "stripe", at: new Date().toISOString(), ref });
    inv.payments = payments;
  }
  const wasPaid = inv.status === "paid";
  const paidSum = payments.reduce((sum, pm) => sum + (Number(pm && pm.amount) || 0), 0);
  inv.status = paidSum >= Number(inv.total || 0) - 0.005 ? "paid" : "partial";
  inv.paidAt = Date.now(); inv.paidMethod = "card";
  await putRecord("invoice", invoiceId, inv);
  /* Reviewline autopilot: a card payment that settles the invoice asks for a
     review, if the owner turned autopilot on. Never blocks payment recording. */
  if (inv.status === "paid" && !wasPaid && inv.tenantId && !isDemoTenant(inv.tenantId)) {
    try {
      const reviewsV = await getSetting(`t:${inv.tenantId}:reviews`);
      const reviews = reviewsV ? JSON.parse(reviewsV) : {};
      if (reviews.auto) {
        const cust = await getRecord("customer", inv.customerId);
        if (cust && cust.tenantId === inv.tenantId) {
          await sendReviewRequest(inv.tenantId, cust, { trigger: "invoice-paid", invoiceId: inv.id, jobId: inv.jobId || null });
        }
      }
    } catch (e) { console.error("review autopilot failed", e && e.message); }
  }
  return true;
}

/* ---------------- main handler ---------------- */
module.exports = async (req, res) => {
  const url = new URL(req.url, "http://x");
  const a = url.searchParams.get("a") || "";
  const kind = url.searchParams.get("kind") || "";
  const id = url.searchParams.get("id") || "";
  const t = url.searchParams.get("t") || "";
  let body = {};
  let rawBody = "";
  if (req.method === "POST") {
    if (a === "webhook") {
      // Stripe signature verification needs the exact raw bytes.
      rawBody = await new Promise(resolve => { const cs = []; req.on("data", c => cs.push(c)); req.on("end", () => resolve(Buffer.concat(cs).toString("utf8"))); req.on("error", () => resolve("")); });
      try { body = JSON.parse(rawBody || "{}"); } catch (e) { body = {}; }
    } else {
      try { body = await readBody(req); } catch (e) { return err(res, 400, e.message === "too large" ? "File too large (3MB max)." : "Bad request."); }
    }
  }

  try {
    /* Vercel cron hits /api with a bearer CRON_SECRET and a vercel-cron user agent. */
    if (a === "cron" || /^vercel-cron/i.test(String(req.headers["user-agent"] || ""))) {
      const secret = process.env.CRON_SECRET || "";
      if (!secret || String(req.headers["authorization"] || "") !== "Bearer " + secret) return err(res, 403, "Forbidden");
      return json(res, 200, { ok: true, sent: await sendTrialEmails() });
    }

    switch (a) {

      /* ---------- public ---------- */

      case "track": {
        // Funnel beacon from onetruck.leonlink.net/founders. Counts only:
        // source + event, no IPs, no cookies, no third-party trackers.
        const src = clip(url.searchParams.get("src") || body.src || "direct", 60).replace(/[^a-zA-Z0-9._-]/g, "") || "direct";
        const event = ["view", "cta", "signup"].includes(String(url.searchParams.get("event") || body.event || "")) ? String(url.searchParams.get("event") || body.event) : "view";
        const day = new Date().toISOString().slice(0, 10);
        const key = `funnel:${day}`;
        const curV = await getSetting(key);
        const cur = curV ? JSON.parse(curV) : {};
        cur[src] = cur[src] || {};
        cur[src][event] = (cur[src][event] || 0) + 1;
        await setSetting(key, JSON.stringify(cur));
        res.statusCode = 204;
        res.setHeader("Access-Control-Allow-Origin", "*");
        return res.end();
      }

      case "start90": {
        // Founder Dev "Start my 90" application from onetruck.leonlink.net/start-my-90/.
        // Manual approval only: stores the application and emails Leon. No account
        // is created and no code is validated here — Leon approves and sets up
        // details personally. This program is helped by AI (Field Marshall),
        // which is disclosed on the page; approval is Leon's alone.
        const corsOrigin = ["https://workfolk.leonlink.net", "https://onetruck.leonlink.net"].includes(req.headers.origin)
          ? req.headers.origin
          : "https://workfolk.leonlink.net";
        const cors = {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Vary": "Origin",
        };
        if (req.method === "OPTIONS") { res.statusCode = 204; for (const [k, v] of Object.entries(cors)) res.setHeader(k, v); return res.end(); }
        if (req.method !== "POST") return json(res, 405, { error: "POST only." }, cors);
        // Honeypot: real people never fill this. Pretend success, store nothing.
        if (clip(body.website, 200)) return json(res, 200, { ok: true }, cors);
        const app = {
          ownerName: clip(body.ownerName, 120),
          businessName: clip(body.businessName, 160),
          trade: clip(body.trade, 80),
          location: clip(body.location, 120),
          teamSize: clip(body.teamSize, 40),
          email: clip(body.email, 160).toLowerCase(),
          phone: clip(body.phone, 40),
          currentSoftware: clip(body.currentSoftware, 160),
          pain: clip(body.pain, 2000),
          heard: clip(body.heard, 200),
          code: clip(body.code, 80),
          documentConsent: body.documentConsent === true,
          dataConsent: body.dataConsent === true,
          quoteConsent: body.quoteConsent === true,
        };
        const missing = [];
        if (!app.ownerName) missing.push("your name");
        if (!app.businessName) missing.push("business name");
        if (!app.trade) missing.push("trade");
        if (!app.location) missing.push("city and state");
        if (!app.teamSize) missing.push("team size");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(app.email)) missing.push("a valid email");
        if (!app.pain) missing.push("your biggest paperwork or operations pain");
        if (!app.documentConsent) missing.push("willingness to document the experience");
        if (!app.dataConsent) missing.push("permission to use feedback/performance data to tune the app");
        if (missing.length) return json(res, 400, { error: "Please add: " + missing.join(", ") + "." }, cors);
        // Basic rate limit: 5 applications per IP per hour (IP stored only as a hash).
        const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
        const rlKey = "start90:rl:" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 24) + ":" + new Date().toISOString().slice(0, 13);
        const rlCount = Number(await getSetting(rlKey) || 0);
        if (rlCount >= 5) return json(res, 429, { error: "Too many applications from this connection. Please try again later, or email Leon directly." }, cors);
        await setSetting(rlKey, String(rlCount + 1));
        const id = uid();
        const record = Object.assign({}, app, { status: "pending", source: "start-my-90", createdAt: Date.now() });
        await putRecord("start90", id, record);
        const lines = [
          `Owner: ${app.ownerName}`,
          `Business: ${app.businessName}`,
          `Trade: ${app.trade}`,
          `Location: ${app.location}`,
          `Team size: ${app.teamSize}`,
          `Email: ${app.email}`,
          app.phone ? `Phone: ${app.phone}` : "",
          app.currentSoftware ? `Current software/paper: ${app.currentSoftware}` : "",
          `Biggest pain: ${app.pain}`,
          app.heard ? `How they heard: ${app.heard}` : "",
          app.code ? `Code from another business: ${app.code} (not validated — check personally)` : "",
          `Document experience: ${app.documentConsent ? "yes" : "no"} · Data to tune app: ${app.dataConsent ? "yes" : "no"} · Quote permission: ${app.quoteConsent ? "yes" : "no"}`,
          `Application ID: ${id}`,
          "Manual approval only — no account was created. Reply to this email to reach the applicant.",
        ].filter(Boolean);
        const mail = brandedEmail({
          businessName: app.businessName,
          heading: "Start my 90 application",
          paragraphs: lines,
          ctaLabel: "Open the roadmap",
          ctaUrl: "https://workfolk.leonlink.net/roadmap/",
        });
        const emailedLeon = await sendEmail("leonptucker3886@gmail.com", `Start my 90 application — ${app.businessName}`, mail.html, { text: mail.text, replyTo: app.email });
        const emailedAi = await sendEmail("fmarsh@muse.ai", `Start my 90 application — ${app.businessName}`, mail.html, { text: mail.text, replyTo: app.email });
        await putRecord("start90", id, Object.assign({}, record, { emailedLeon, emailedAi }));
        return json(res, 200, { ok: true, id }, cors);
      }

      case "funnel-stats": {
        // Owner-visible counts, last 30 days. Gated by CRON_SECRET header
        // or any signed-in owner? Keep simple: CRON_SECRET bearer.
        const secret = process.env.CRON_SECRET || "";
        const auth = await readAuth(req);
        if ((!secret || String(req.headers["authorization"] || "") !== "Bearer " + secret) && !(auth && auth.role === "owner")) {
          return err(res, 403, "Forbidden");
        }
        const out = {};
        for (let i = 0; i < 30; i++) {
          const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
          const v = await getSetting(`funnel:${day}`);
          if (v) out[day] = JSON.parse(v);
        }
        return json(res, 200, { days: out });
      }

      case "version": {
        return json(res, 200, { version: String(process.env.VERCEL_GIT_COMMIT_SHA || "dev").slice(0, 7) });
      }

      case "needs-setup": {
        const list = await tenants();
        return json(res, 200, { needsSetup: list.length === 0 });
      }

      case "login": {
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        if (!email || !password) return err(res, 400, "Enter your email and password.");
        const match = await tenantByEmail(email);
        if (!match) {
          // Team-member login: match a member email in t:<tid>:users and
          // verify that member's scrypt hash. The cookie is signed with the
          // member's stored role (never "owner").
          for (const tid of await tenants()) {
            const usersV = await getSetting(`t:${tid}:users`);
            const users = usersV ? JSON.parse(usersV) : [];
            const member = users.find(u => (u.email || "").trim().toLowerCase() === email);
            if (!member || !member.salt || !member.hash) continue;
            if (hashPassword(password, member.salt) !== member.hash) continue;
            const mrole = String(member.role || "crew");
            const mts = String(Date.now());
            const msec = await tenantSecret(tid);
            const msig = sign(tid, mts, mrole, msec);
            const mcookie = `ll=${encodeURIComponent(`${mts}.${tid}.o.${mrole}.${msig}`)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`;
            return json(res, 200, { ok: true, tenantId: tid, role: mrole, user: { id: member.id, name: member.name || "", email: member.email, role: mrole } }, { "Set-Cookie": mcookie });
          }
          return err(res, 401, "Wrong email or password");
        }
        const authV = await getSetting(`t:${match}:auth`);
        if (!authV) return err(res, 401, "Wrong email or password");
        const { salt, hash } = JSON.parse(authV);
        if (hashPassword(password, salt) !== hash) return err(res, 401, "Wrong email or password");
        const ts = String(Date.now());
        const secret = await tenantSecret(match);
        const sig = sign(match, ts, "owner", secret);
        const cookie = `ll=${encodeURIComponent(`${ts}.${match}.o.owner.${sig}`)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`;
        return json(res, 200, { ok: true, tenantId: match, role: "owner", demo: email === "demo@ledgerline.app" }, { "Set-Cookie": cookie });
      }

      case "logout": {
        return json(res, 200, { ok: true }, { "Set-Cookie": "ll=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0" });
      }

      case "ensure-demo": {
        // Reset the designated demo workspace's password to 'demo' (matches old behavior)
        const list = await tenants();
        let target = null;
        for (const tid of list) {
          const biz = await tenantBusiness(tid);
          if ((biz.email || "").trim().toLowerCase() === "demo@ledgerline.app") { target = tid; break; }
        }
        if (!target) return err(res, 500, "No workspace to seed.");
        const salt = crypto.randomBytes(16).toString("hex");
        await setSetting(`t:${target}:auth`, JSON.stringify({ salt, hash: hashPassword("demo", salt) }));
        const biz = await tenantBusiness(target);
        if (!biz.email) { biz.email = "demo@ledgerline.app"; await setSetting(`t:${target}:business`, JSON.stringify(biz)); }
        return json(res, 200, { ok: true, tenantId: target, email: biz.email || "demo@ledgerline.app", password: "demo" });
      }

      case "signup": {
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        const businessName = String(body.businessName || "").trim() || "My business";
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(res, 400, "Enter a valid email.");
        if (password.length < 6) return err(res, 400, "Password must be at least 6 characters.");
        if (await tenantByEmail(email)) return err(res, 400, "That email already has an account.");
        const tid = uid();
        const salt = crypto.randomBytes(16).toString("hex");
        await setSetting(`t:${tid}:auth`, JSON.stringify({ salt, hash: hashPassword(password, salt) }));
        await setSetting(`t:${tid}:secret`, crypto.randomBytes(24).toString("hex"));
        const signupSrc = clip(body.src || body.utm_source || "", 60).replace(/[^a-zA-Z0-9._-]/g, "");
        await setSetting(`t:${tid}:business`, JSON.stringify({ name: businessName, email, phone: "", address: "", signupSrc: signupSrc || "direct", signupAt: Date.now() }));
        const freeSignup = freePeriodActive();
        await setSetting(`t:${tid}:billing`, JSON.stringify(freeSignup
          ? { status: "free_until_2027-02-28", plan: "best", freeUntil: FREE_UNTIL_MS, freePeriod: true }
          : { status: "free_5_customers", plan: "free", freeCustomerLimit: FREE_CUSTOMER_LIMIT }));
        await setSetting(`t:${tid}:users`, "[]");
        await setSetting(`t:${tid}:docstyle`, JSON.stringify({ template: "classic", accent: "" }));
        await setSetting(`t:${tid}:reminders`, JSON.stringify({ email24h: true, email2h: false }));
        await setSetting(`t:${tid}:reviews`, JSON.stringify({ link: "" }));
        await addTenant(tid);
        await setSetting(`email:${email}`, tid);
        const ts = String(Date.now());
        const secret = await tenantSecret(tid);
        const sig = sign(tid, ts, "owner", secret);
        const cookie = `ll=${encodeURIComponent(`${ts}.${tid}.o.owner.${sig}`)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`;
        return json(res, 200, { ok: true, tenantId: tid, freePeriod: true, fullFreePeriod: freeSignup, freeUntil: FREE_UNTIL_MS, freeCustomerLimit: FREE_CUSTOMER_LIMIT }, { "Set-Cookie": cookie });
      }

      case "request-reset": {
        const email = String(body.email || "").trim().toLowerCase();
        for (const tid of await tenants()) {
          const biz = await tenantBusiness(tid);
          if ((biz.email || "").trim().toLowerCase() !== email) continue;
          if (isDemoTenant(tid)) return err(res, 400, "This is the demo. The password is just 'demo'.");
          const secret = await tenantSecret(tid);
          const exp = Date.now() + 2 * 3600 * 1000;
          const token = crypto.createHmac("sha256", secret).update(`reset.${tid}.${exp}`).digest("hex");
          const link = `${baseUrl(req)}/login?reset=1&t=${exp}.${token}`;
          const mail = brandedEmail({ businessName: biz.name, heading: "Reset your Ledgerline password",
            paragraphs: ["Use the button below to set a new password. The link expires in 2 hours.", "If you did not ask for this, you can ignore this email — your password stays as it is."],
            ctaLabel: "Reset password", ctaUrl: link });
          const sent = await sendEmail(email, "Reset your Ledgerline password", mail.html, { text: mail.text });
          if (sent) return json(res, 200, { ok: true });
          return err(res, 500, "Email is not connected yet. Contact support.", { contact: { name: "Ledgerline", email: "info@leonlink.net" } });
        }
        return json(res, 200, { ok: true });
      }

      case "reset-password": {
        const raw = String(body.token || "");
        const password = String(body.password || "");
        if (password.length < 6) return err(res, 400, "Password must be at least 6 characters.");
        const [expStr, token] = raw.split(".");
        const exp = Number(expStr);
        if (!exp || exp < Date.now()) return err(res, 400, "That reset link expired. Request a new one.");
        for (const tid of await tenants()) {
          const secret = await tenantSecret(tid);
          const expect = crypto.createHmac("sha256", secret).update(`reset.${tid}.${exp}`).digest("hex");
          if (expect !== token) continue;
          const authV = await getSetting(`t:${tid}:auth`);
          const auth = authV ? JSON.parse(authV) : { salt: crypto.randomBytes(16).toString("hex") };
          auth.hash = hashPassword(password, auth.salt);
          await setSetting(`t:${tid}:auth`, JSON.stringify(auth));
          const ts = String(Date.now());
          const sig = sign(tid, ts, "owner", secret);
          return json(res, 200, { ok: true }, { "Set-Cookie": `ll=${encodeURIComponent(`${ts}.${tid}.o.owner.${sig}`)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` });
        }
        return err(res, 400, "That reset link is invalid.");
      }

      /* ---------- customer portal (token) ---------- */
      case "portal": {
        if (!t) return err(res, 401, "Link missing. Ask us to resend your portal link.");
        const rows = await sql("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1 LIMIT 1", [t]);
        if (!rows.length) return err(res, 404, "This portal link is no longer valid.", { contact: {} });
        const customer = withId(rows[0]);
        const tenantId = customer.tenantId;
        const [estimates, invoices, jobs, files, messages, business] = await Promise.all([
          listRecords("estimate", tenantId), listRecords("invoice", tenantId), listRecords("job", tenantId),
          listRecords("file", tenantId), listRecords("message", tenantId), tenantBusiness(tenantId),
        ]);
        const cid = customer.id;
        return json(res, 200, {
          customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone },
          business,
          estimates: estimates.map(withId).filter(x => x.customerId === cid),
          invoices: invoices.map(withId).filter(x => x.customerId === cid),
          jobs: jobs.map(withId).filter(x => x.customerId === cid).sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))),
          files: files.filter(r => r.data.customerId === cid).map(r => { const d = r.data; return { id: r.id, filename: d.filename, mime: d.mime, category: d.category, size: d.size, createdAt: d.createdAt }; }).filter(f => f.category === "photo" || f.category === "document"),
          messages: messages.map(withId).filter(x => x.customerId === cid).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        });
      }


      case "webhook": {
        const secret = process.env.STRIPE_WEBHOOK_SECRET || "";
        if (!secret) return err(res, 500, "Webhook not configured.");
        const sigHeader = String(req.headers["stripe-signature"] || "");
        const parts = Object.fromEntries(sigHeader.split(",").map(kv => kv.split("=").map(x => x.trim())));
        const expect = crypto.createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
        const given = String(parts.v1 || "");
        if (!parts.t || given.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expect))) {
          return err(res, 400, "Bad signature.");
        }
        if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return err(res, 400, "Stale event.");
        const event = body;
        // Idempotency: remember processed event ids (capped list).
        const seenV = await getSetting("stripe:events");
        const seen = seenV ? JSON.parse(seenV) : [];
        if (event.id && seen.includes(event.id)) return json(res, 200, { ok: true, duplicate: true });
        const obj = (event.data && event.data.object) || {};
        try {
          if (event.type === "account.updated" && obj.id) {
            for (const tid of await tenants()) {
              const c = await tenantConnect(tid);
              if (c && c.accountId === obj.id) {
                await setSetting(`t:${tid}:connect`, JSON.stringify(Object.assign({}, c, connectSnapshot(obj))));
                break;
              }
            }
          } else if (event.type === "checkout.session.completed" && obj.payment_status === "paid" && obj.metadata && obj.metadata.invoiceId) {
            await recordInvoicePayment(String(obj.metadata.invoiceId), obj.amount_total, String(obj.payment_intent || obj.id || ""));
          } else if (event.type === "checkout.session.completed" && obj.mode === "subscription" && obj.metadata && obj.metadata.tenantId) {
            const tid = String(obj.metadata.tenantId);
            const cur = await getSetting(`t:${tid}:billing`);
            const prev = cur ? JSON.parse(cur) : {};
            await setSetting(`t:${tid}:billing`, JSON.stringify({
              ...prev, status: "active", plan: "best", period: "month",
              stripeCustomerId: obj.customer || prev.stripeCustomerId || "",
              subscriptionId: obj.subscription || prev.subscriptionId || "",
              startedAt: prev.startedAt || Date.now(), rateCents: Number(obj.metadata && obj.metadata.rateCents) || prev.rateCents || 1500, member: !!(obj.metadata && obj.metadata.member === "1") || !!prev.member,
            }));
          } else if (["customer.subscription.updated", "customer.subscription.deleted"].includes(event.type) && obj.id) {
            for (const tid of await tenants()) {
              const cur = await getSetting(`t:${tid}:billing`);
              const prev = cur ? JSON.parse(cur) : {};
              if (prev.subscriptionId !== obj.id && !(prev.stripeCustomerId && prev.stripeCustomerId === obj.customer && obj.metadata && obj.metadata.tenantId === tid)) continue;
              const status = event.type === "customer.subscription.deleted" ? "canceled"
                : obj.status === "active" ? "active"
                : obj.status === "past_due" ? "past_due"
                : obj.status === "unpaid" ? "unpaid"
                : obj.status === "canceled" ? "canceled" : String(obj.status || prev.status || "unpaid");
              await setSetting(`t:${tid}:billing`, JSON.stringify({ ...prev, status, subscriptionId: obj.id, stripeCustomerId: obj.customer || prev.stripeCustomerId || "" }));
              break;
            }
          } else if (event.type === "invoice.payment_failed" && obj.subscription) {
            for (const tid of await tenants()) {
              const cur = await getSetting(`t:${tid}:billing`);
              const prev = cur ? JSON.parse(cur) : {};
              if (prev.subscriptionId !== obj.subscription) continue;
              await setSetting(`t:${tid}:billing`, JSON.stringify({ ...prev, status: "past_due" }));
              break;
            }
          } else if (["charge.dispute.created", "payout.failed"].includes(event.type)) {
            const acctId = event.account || "";
            for (const tid of await tenants()) {
              const c = await tenantConnect(tid);
              if (c && c.accountId === acctId) {
                await putRecord("notice", uid(), { tenantId: tid, kind: event.type, at: Date.now(), detail: clip(JSON.stringify(obj).slice(0, 500), 500) });
                break;
              }
            }
          }
        } catch (e) { console.error("webhook handle", event.type, e); }
        if (event.id) { seen.push(event.id); await setSetting("stripe:events", JSON.stringify(seen.slice(-500))); }
        return json(res, 200, { ok: true });
      }

      case "pay-invoice": {
        // owner (cookie) or portal (token)
        let invoiceId = body.invoiceId, tenantId = null, after = "", cancel = "";
        if (body.token) {
          const rows = await sql("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1 LIMIT 1", [String(body.token)]);
          if (!rows.length) return err(res, 401, "Invalid link.");
          tenantId = withId(rows[0]).tenantId;
          after = `p/${encodeURIComponent(String(body.token))}?session_id={CHECKOUT_SESSION_ID}`;
          cancel = `p/${encodeURIComponent(String(body.token))}?canceled=1`;
        } else {
          const auth = await readAuth(req);
          if (!auth) return err(res, 401, "Please log in");
          tenantId = auth.tenantId;
          after = `?paid=1&session_id={CHECKOUT_SESSION_ID}`;
          cancel = `?canceled=1`;
        }
        const inv = await getRecord("invoice", invoiceId);
        if (!inv || inv.tenantId !== tenantId) return err(res, 404, "Invoice not found.");
        if (inv.status === "paid") return err(res, 400, "Already paid.");
        // Charge the balance due, not the invoice total — partial payments
        // already recorded must not be charged twice. The shop can ask for
        // a smaller amount (deposit); never more than the balance.
        const alreadyPaid = (Array.isArray(inv.payments) ? inv.payments : []).reduce((s, pm) => s + (Number(pm && pm.amount) || 0), 0);
        const balance = Math.round((Number(inv.total || 0) - alreadyPaid) * 100) / 100;
        if (balance <= 0) return err(res, 400, "Already paid.");
        const asked = Number(body.amount);
        const charge = asked > 0 ? Math.min(Math.round(asked * 100) / 100, balance) : balance;
        if (isDemoTenant(tenantId)) {
          const dinv = await getRecord("invoice", invoiceId);
          if (dinv && dinv.tenantId === tenantId && dinv.status !== "paid") {
            dinv.status = "paid"; dinv.paidAt = Date.now(); dinv.paidMethod = "card";
            await putRecord("invoice", dinv.id, dinv);
          }
          const origin2 = baseUrl(req);
          const after2 = body.token ? `p/${encodeURIComponent(String(body.token))}` : "?paid=1";
          return json(res, 200, { url: `${origin2}/${after2}`, demo: true });
        }
        const sk = process.env.STRIPE_SECRET_KEY;
        if (!sk) return err(res, 500, "Card payments are not connected yet. Ask us for other ways to pay.", { contact: await tenantBusiness(tenantId) });
        const origin = baseUrl(req);
        /* `prepaid` used to be defined here (old 6-month prepay terms) and was
           lost in a refactor — referencing it threw ReferenceError, so every
           real invoice card payment 500'd. Invoice checkouts are one-off
           payments; derive the period from the request the same way
           `subscribe` does. No caller sends a period today, so this is
           "month" in practice. */
        const period = ["year", "6mo"].includes(String(body.period || "")) ? "year" : "month";
        const form = new URLSearchParams({
          mode: "payment",
          "line_items[0][price_data][currency]": "usd",
          "line_items[0][price_data][unit_amount]": String(Math.round(charge * 100)),
          "line_items[0][price_data][product_data][name]": (inv.number ? inv.number + " — " : "") + (inv.title || "Invoice"),
          "line_items[0][quantity]": "1",
          success_url: `${origin}/${after}`,
          cancel_url: `${origin}/${cancel}`,
          "metadata[invoiceId]": invoiceId,
          "metadata[tenantId]": tenantId,
          "metadata[plan]": String(body.plan || ""),
          "metadata[period]": period,
          /* NOTE: do NOT add subscription_data here. This session is
             mode=payment (one-off); Stripe rejects subscription_data on
             payment-mode sessions. The tenantId is already in top-level
             metadata, which stripe-confirm reads. (Found 2026-11-25 during
             live verification: with subscription_data present, Stripe
             returned 400 and every payment still 500'd.) */
        });
        // Direct charge on the crew's connected account when onboarded;
        // platform-key fallback until then (money settles with platform).
        const conn = await tenantConnect(tenantId);
        const useAccount = conn && conn.accountId && conn.chargesEnabled ? conn.accountId : null;
        if (useAccount) form.set("metadata[connectAccount]", useAccount);
        const { ok, data: d } = await stripeFetch("/v1/checkout/sessions", { method: "POST", form, account: useAccount });
        if (!ok) return err(res, 500, "Payment provider error. Try again shortly.");
        return json(res, 200, { url: d.url, connected: !!useAccount });
      }

      case "stripe-confirm": {
        const sk = process.env.STRIPE_SECRET_KEY;
        if (!sk) return err(res, 500, "Payments not configured.");
        const sessionId = encodeURIComponent(String(body.session_id || ""));
        // Session may live on a crew's connected account or the platform.
        // Try platform first (subscriptions), then each connected account
        // is too broad — instead the caller may pass tenantId; fall back to
        // scanning tenants' connect accounts only if platform lookup 404s.
        let { ok, data: d } = await stripeFetch("/v1/checkout/sessions/" + sessionId);
        if (!ok) {
          for (const tid of await tenants()) {
            const c = await tenantConnect(tid);
            if (!c || !c.accountId) continue;
            const alt = await stripeFetch("/v1/checkout/sessions/" + sessionId, { account: c.accountId });
            if (alt.ok) { ok = true; d = alt.data; break; }
          }
        }
        if (!ok) return err(res, 400, "Could not verify that payment.");
        if (d.payment_status !== "paid") return err(res, 400, "Payment not completed.");
        const invoiceId = d.metadata && d.metadata.invoiceId;
        if (invoiceId) await recordInvoicePayment(String(invoiceId), d.amount_total, String(d.payment_intent || d.id || ""));
        const md = d.metadata || {};
        // Only a subscription-mode session may change billing — an invoice
        // session must never be able to set a plan via metadata.
        if (d.mode === "subscription" && md.tenantId && md.plan) {
          const tid = String(md.tenantId);
          const cur = await getSetting(`t:${tid}:billing`);
          const prev = cur ? JSON.parse(cur) : {};
          await setSetting(`t:${tid}:billing`, JSON.stringify({
            ...prev, status: "active", plan: String(md.plan), period: String(md.period || "month"),
            stripeCustomerId: d.customer || prev.stripeCustomerId || "",
            subscriptionId: d.subscription || prev.subscriptionId || "",
            startedAt: prev.startedAt || Date.now(),
            founders: prev.founders || md.founders === "1",
            foundersRateCents: prev.foundersRateCents || (md.founders === "1" ? Number(md.foundersRateCents || 1500) : undefined),
          }));
        }
        return json(res, 200, { ok: true });
      }

      case "respond": {
        if (!body.token) return err(res, 401, "Invalid link.");
        const rows = await sql("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1 LIMIT 1", [String(body.token)]);
        if (!rows.length) return err(res, 401, "Invalid link.");
        const customer = withId(rows[0]);
        const est = await getRecord("estimate", String(body.estimateId || ""));
        if (!est || est.customerId !== customer.id) return err(res, 404, "Estimate not found.");
        const action = String(body.action || "");
        if (action === "accept") {
          est.status = "accepted";
          await putRecord("estimate", est.id, est);
          await putRecord("request", uid(), {
            tenantId: est.tenantId, customerId: est.customerId, estimateId: est.id,
            note: "Customer accepted estimate — pick a date", status: "pending", createdAt: Date.now(),
          });
        } else if (action === "decline") {
          est.status = "declined";
          await putRecord("estimate", est.id, est);
        }
        return json(res, 200, { ok: true });
      }

      case "message": {
        if (body.token) {
          const rows = await sql("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1 LIMIT 1", [String(body.token)]);
          if (!rows.length) return err(res, 401, "Invalid link.");
          const customer = withId(rows[0]);
          const text = String(body.text || "").trim();
          if (!text) return err(res, 400, "Message is empty.");
          await putRecord("message", uid(), { tenantId: customer.tenantId, customerId: customer.id, from: "customer", text, createdAt: Date.now() });
          return json(res, 200, { ok: true });
        }
        const auth = await readAuth(req);
        if (!auth) return err(res, 401, "Please log in");
        const customerId = String(body.customerId || "");
        const cust = await getRecord("customer", customerId);
        if (!cust || cust.tenantId !== auth.tenantId) return err(res, 404, "Customer not found.");
        const text = String(body.text || "").trim();
        if (!text) return err(res, 400, "Message is empty.");
        await putRecord("message", uid(), { tenantId: auth.tenantId, customerId, from: "office", text, createdAt: Date.now() });
        return json(res, 200, { ok: true });
      }

      case "upload": {
        let tenantId, customerId, filename, mime, data, category;
        if (body.token) {
          const rows = await sql("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1 LIMIT 1", [String(body.token)]);
          if (!rows.length) return err(res, 401, "Invalid link.");
          const customer = withId(rows[0]);
          tenantId = customer.tenantId; customerId = customer.id;
          filename = body.filename; mime = body.mime; data = body.data; category = body.category || "photo";
        } else {
          const auth = await readAuth(req);
          if (!auth) return err(res, 401, "Please log in");
          tenantId = auth.tenantId; customerId = String(body.customerId || "");
          const cust = await getRecord("customer", customerId);
          if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
          filename = body.filename; mime = body.mime; data = body.data; category = body.category || "document";
        }
        if (!data || typeof data !== "string") return err(res, 400, "No file data.");
        const size = Math.floor(data.length * 0.75);
        if (size > 10_000_000) return err(res, 400, "That file is larger than 3MB.");
        const fileId = uid();
        await putRecord("file", fileId, { tenantId, customerId, filename: String(filename || "file"), mime: String(mime || "application/octet-stream"), category, size, data, createdAt: Date.now() });
        return json(res, 200, { ok: true, id: fileId });
      }

      case "file": {
        let allowed = false, tenantId = null;
        if (t) {
          const rows = await sql("SELECT id, data FROM records WHERE kind='customer' AND data->>'portalToken'=$1 LIMIT 1", [t]);
          if (rows.length) { tenantId = withId(rows[0]).tenantId; allowed = true; }
        }
        if (!allowed) {
          const auth = await readAuth(req);
          if (!auth) return err(res, 401, "Please log in");
          tenantId = auth.tenantId; allowed = true;
        }
        const rec = await getRecord("file", id);
        if (!rec || rec.tenantId !== tenantId) return err(res, 404, "File not found.");
        return json(res, 200, { data: rec.data, mime: rec.mime, filename: rec.filename });
      }

      /* ---------- owner (cookie required) ---------- */
      default: {
        const auth = await readAuth(req);
        if (!auth && !["state"].includes(a)) return err(res, 401, "Please log in");
        const tenantId = auth ? auth.tenantId : null;
        const role = auth ? String(auth.role || "owner") : "";
        const isOwner = role === "owner";
        const isAdmin = isOwner || role === "admin";
        const OWNER_ONLY = ["savesettings", "team-add", "team-remove", "subscribe", "billing-portal", "change-password", "export", "connect-start", "connect-refresh", "connect-dashboard", "connect-disconnect"];
        if (OWNER_ONLY.includes(a) && !isOwner) return err(res, 403, "Only the owner can do that.");
        /* Paid-workspace gate: until the subscription is active,
           only state (so the paywall can render), subscribe, billing portal,
           password change and data export are allowed. Demo + comped
           (status active) workspaces pass. */
        if (!isDemoTenant(tenantId) && !["state", "subscribe", "billing-portal", "change-password", "export"].includes(a)) {
          if (!(await workspaceAccess(tenantId))) {
            return err(res, 402, "You've passed 5 customers — Ledgerline is free up to 5, for life. Subscribe for $25/month ($15 for members with promo) to reopen your workspace. Nothing was deleted; your data stays readable and exportable.");
          }
        }
        if (a === "del" && !isAdmin) return err(res, 403, "Your role can't delete records.");
        if (a === "save" && ["role", "form", "template"].includes(kind) && !isAdmin) return err(res, 403, "Your role can't edit forms or roles.");

        switch (a) {
          case "state": {
            if (!auth) return err(res, 401, "Please log in");
            const [businessV, billingV, docstyleV, remindersV, reviewsV] = await Promise.all([
              getSetting(`t:${tenantId}:business`), getSetting(`t:${tenantId}:billing`), getSetting(`t:${tenantId}:docstyle`), getSetting(`t:${tenantId}:reminders`), getSetting(`t:${tenantId}:reviews`),
            ]);
            const business = businessV ? JSON.parse(businessV) : {};
            const billing = billingV ? JSON.parse(billingV) : (isDemoTenant(tenantId) ? { status: "active", plan: "best" } : { status: "free", plan: "free" });
            billing.entitlements = ENTITLEMENTS("free"); // set for real below, once customers are counted
            billing.billingEnabled = BILLING_ENABLED;
            billing.freePeriodActive = freePeriodActive();
            billing.freeUntil = Math.max(Number(billing.freeUntil || 0), FREE_UNTIL_MS);
            billing.freeCustomerLimit = FREE_CUSTOMER_LIMIT;
            const trial = await tenantTrial(tenantId);
            if (trial) billing.trial = { endsAt: trial.endsAt, active: trialActive(trial) };
            const [customers, jobs, estimates, invoices, requests, reports, templates, catalog, forms, submissions, roles, proofReports, reviewRequests] = await Promise.all([
              listRecords("customer", tenantId), listRecords("job", tenantId), listRecords("estimate", tenantId), listRecords("invoice", tenantId), listRecords("request", tenantId),
              listRecords("report", tenantId), listRecords("template", tenantId),
              listRecords("catalog", tenantId), listRecords("form", tenantId), listRecords("submission", tenantId), listRecords("role", tenantId),
              listRecords("proofReport", tenantId), listRecords("reviewRequest", tenantId),
            ]);
            billing.access = isDemoTenant(tenantId) || isPaidPlan(billing) ? "paid"
              : isFreePeriodPlan(billing) ? "free-period"
              : customers.length <= FREE_CUSTOMER_LIMIT ? "free-5-customers" : "locked";
            billing.entitlements = ENTITLEMENTS(billing.access === "locked" ? "free" : "best");
            const fileRows = await sql("SELECT COALESCE(SUM((data->>'size')::bigint),0) AS used FROM records WHERE kind='file' AND data->>'tenantId'=$1", [tenantId]);
            const used = Number((fileRows[0] || {}).used || 0);
            return json(res, 200, {
              business, role: auth.role || "owner", billing,
              docstyle: docstyleV ? JSON.parse(docstyleV) : { template: "classic", accent: "" },
              reminders: remindersV ? JSON.parse(remindersV) : {},
              reviews: reviewsV ? JSON.parse(reviewsV) : {},
              usage: { customers: customers.length, docsThisMonth: [...estimates, ...invoices].filter(r => Number((r.data || {}).createdAt || 0) >= thisMonthStart()).length },
              limits: { customers: FREE_CUSTOMER_LIMIT },
              customers: customers.map(withId).sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))),
              jobs: jobs.map(withId).sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))),
              estimates: estimates.map(withId),
              invoices: invoices.map(withId),
              requests: requests.map(withId),
              reports: reports.map(withId).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
              templates: templates.map(withId).sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))),
              catalog: catalog.map(withId),
              proofReports: proofReports.map(withId).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))),
              reviewRequests: reviewRequests.map(withId).sort((a, b) => String(b.at || "").localeCompare(String(a.at || ""))),
              forms: forms.map(withId),
              submissions: submissions.map(withId),
              roles: roles.map(withId),
              storage: { used, limit: 1_000_000_000 },
              mail: !!process.env.RESEND_API_KEY,
              stripe: { configured: !!process.env.STRIPE_SECRET_KEY },
              stripeConnect: connectPublic(await tenantConnect(tenantId)),
            });
          }

          case "save": {
            const b = body || {};
            const now = Date.now();
            if (kind === "customer") {
              const tooMany = await freeLimitError(tenantId, "customer", !b.id);
              if (tooMany) return err(res, 402, tooMany);
              const cust = b.id ? (await getRecord("customer", b.id) || { tenantId }) : { tenantId, createdAt: now, portalToken: crypto.randomBytes(12).toString("hex") };
              if (cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
              Object.assign(cust, { name: String(b.name || "").trim(), phone: String(b.phone || "").trim(), email: String(b.email || "").trim(), address: String(b.address || "").trim() });
              if (!cust.name) return err(res, 400, "Customer needs a name.");
              await putRecord("customer", b.id || uid(), cust);
              return json(res, 200, { ok: true });
            }
            if (kind === "note") {
              const cust = await getRecord("customer", String(b.customerId || ""));
              if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
              const text = String(b.text || "").trim();
              if (!text) return err(res, 400, "Note is empty.");
              await putRecord("note", uid(), { tenantId, customerId: cust.id, text, createdAt: now });
              return json(res, 200, { ok: true });
            }
            if (kind === "estimate") {
              const tooMany = await freeLimitError(tenantId, "estimate", !b.id);
              if (tooMany) return err(res, 402, tooMany);
              let customerId = b.customerId ? String(b.customerId) : null;
              if (!customerId && b.customer && b.customer.name) {
                const custLimit = await freeLimitError(tenantId, "customer", true);
                if (custLimit) return err(res, 402, custLimit);
                customerId = uid();
                await putRecord("customer", customerId, {
                  tenantId, name: String(b.customer.name).trim(), phone: String(b.customer.phone || "").trim(),
                  email: String(b.customer.email || "").trim(), address: "", createdAt: now,
                  portalToken: crypto.randomBytes(12).toString("hex"),
                });
              }
              if (!customerId) return err(res, 400, "Pick a customer.");
              const est = b.id ? (await getRecord("estimate", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (est.tenantId !== tenantId) return err(res, 404, "Estimate not found.");
              // OneTruck sends `lines` (with itemId/kind/icon/discountPct);
              // stored verbatim as `items` so they round-trip.
              if (Array.isArray(b.lines)) est.items = b.lines;
              else if (Array.isArray(b.items)) est.items = b.items;
              Object.assign(est, {
                customerId,
                title: b.title ? String(b.title) : est.title,
                number: b.number !== undefined ? clip(b.number, 40) : est.number,
                discountPct: b.discountPct !== undefined ? Math.min(100, Math.max(0, Number(b.discountPct) || 0)) : est.discountPct,
                taxPct: b.taxPct !== undefined ? Math.min(100, Math.max(0, Number(b.taxPct) || 0)) : est.taxPct,
                jobId: b.jobId !== undefined ? String(b.jobId) : est.jobId,
                notes: b.notes !== undefined ? clip(b.notes, 4000) : est.notes,
                terms: b.terms !== undefined ? clip(b.terms, 500) : est.terms,
                date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) ? String(b.date) : est.date,
              });
              if (Array.isArray(b.lines)) {
                // Recompute the total server-side (OT formula): subtotal =
                // sum qty*price; discount = subtotal*discountPct/100;
                // tax = (subtotal-discount)*taxPct/100; total =
                // subtotal-discount+tax. The computed tax amount is stored
                // in `tax` for old-UI compatibility.
                const sub = (est.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
                const disc = sub * (Number(est.discountPct) || 0) / 100;
                const taxAmt = (sub - disc) * (Number(est.taxPct) || 0) / 100;
                est.tax = Math.round(taxAmt * 100) / 100;
                est.total = Math.round((sub - disc + taxAmt) * 100) / 100;
              } else {
                if (b.tax != null) est.tax = Number(b.tax);
                if (b.total != null) est.total = Number(b.total);
                if (!est.total) est.total = (est.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0) + (Number(est.tax) || 0);
              }
              if (!est.title) est.title = "Estimate " + (est.number || "");
              if (b.status) est.status = String(b.status);
              if (!est.status) est.status = "draft";
              await putRecord("estimate", b.id || uid(), est);
              return json(res, 200, { ok: true });
            }
            if (kind === "job") {
              const j = b.id ? (await getRecord("job", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (j.tenantId !== tenantId) return err(res, 404, "Job not found.");
              for (const f of ["customerId", "date", "time", "type", "title", "notes", "status", "recur", "estimateId", "price", "checklist", "techId"]) {
                if (b[f] !== undefined) j[f] = b[f];
              }
              if (b.checklist !== undefined) {
                j.checklist = Array.isArray(b.checklist) ? b.checklist.slice(0, 50).map(c => ({ label: clip(c && c.label, 200), done: !!(c && c.done) })) : [];
              }
              if (b.techId !== undefined) j.techId = b.techId ? String(b.techId) : null;
              if (!j.customerId && b.customer && (b.customer.name || b.customer.phone || b.customer.email)) {
                const custLimit = await freeLimitError(tenantId, "customer", true);
                if (custLimit) return err(res, 402, custLimit);
              }
              if (!j.customerId) j.customerId = await inlineCustomer(tenantId, b.customer, now);
              if (!j.customerId) return err(res, 400, "Pick a customer.");
              if (!j.status) j.status = "scheduled";
              await putRecord("job", b.id || uid(), j);
              return json(res, 200, { ok: true });
            }
            if (kind === "invoice") {
              const tooMany = await freeLimitError(tenantId, "invoice", !b.id);
              if (tooMany) return err(res, 402, tooMany);
              const inv = b.id ? (await getRecord("invoice", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (inv.tenantId !== tenantId) return err(res, 404, "Invoice not found.");
              for (const f of ["customerId", "title", "status", "due", "notes", "estimateId", "jobId", "paidAt", "paidMethod"]) {
                if (b[f] !== undefined) inv[f] = b[f];
              }
              if (Array.isArray(b.lines)) inv.items = b.lines;
              else if (Array.isArray(b.items)) inv.items = b.items;
              if (b.number !== undefined) inv.number = clip(b.number, 40);
              if (b.terms !== undefined) inv.terms = clip(b.terms, 500);
              if (b.discountPct !== undefined) inv.discountPct = Math.min(100, Math.max(0, Number(b.discountPct) || 0));
              if (b.taxPct !== undefined) inv.taxPct = Math.min(100, Math.max(0, Number(b.taxPct) || 0));
              if (/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ""))) inv.date = String(b.date);
              if (Array.isArray(b.lines)) {
                const sub = (inv.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
                const disc = sub * (Number(inv.discountPct) || 0) / 100;
                const taxAmt = (sub - disc) * (Number(inv.taxPct) || 0) / 100;
                inv.tax = Math.round(taxAmt * 100) / 100;
                inv.total = Math.round((sub - disc + taxAmt) * 100) / 100;
              } else if (b.total !== undefined) inv.total = Number(b.total);
              if (Array.isArray(b.payments)) {
                const methods = ["stripe", "paypal", "ach", "check", "cash"];
                inv.payments = b.payments.slice(0, 50).map(pm => ({
                  amount: Math.max(0, Number(pm && pm.amount) || 0),
                  method: methods.includes(pm && pm.method) ? pm.method : "cash",
                  at: String((pm && pm.at) || ""),
                  ref: clip(pm && pm.ref, 80),
                }));
                const paidTotal = inv.payments.reduce((s, pm) => s + pm.amount, 0);
                if (paidTotal >= Number(inv.total || 0) && Number(inv.total || 0) > 0) inv.status = "paid";
                else if (paidTotal > 0) inv.status = "partial";
                const last = inv.payments[inv.payments.length - 1];
                if (last) { inv.paidAt = last.at || inv.paidAt; inv.paidMethod = last.method; }
              }
              if (!inv.customerId && b.customer && (b.customer.name || b.customer.phone || b.customer.email)) {
                const custLimit = await freeLimitError(tenantId, "customer", true);
                if (custLimit) return err(res, 402, custLimit);
              }
              if (!inv.customerId) inv.customerId = await inlineCustomer(tenantId, b.customer, now);
              if (!inv.customerId) return err(res, 400, "Pick a customer.");
              if (!inv.status) inv.status = "unpaid";
              await putRecord("invoice", b.id || uid(), inv);
              return json(res, 200, { ok: true });
            }
            if (kind === "template") {
              if (!(await tenantEntitlements(tenantId)).reports) return err(res, 403, "Inspection reports are on the Growth plan.");
              const tpl = b.id ? (await getRecord("template", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (tpl.tenantId !== tenantId) return err(res, 404, "Template not found.");
              tpl.name = clip(b.name, 120);
              if (!tpl.name) return err(res, 400, "Give the template a name.");
              tpl.questions = cleanQuestions(b.questions);
              if (!tpl.questions.length) return err(res, 400, "Add at least one question.");
              if (tpl.questions.some(q => q.type === "select" && !q.options.length)) return err(res, 400, "Pick lists need at least one option.");
              tpl.updatedAt = now;
              const tplId = b.id || uid();
              await putRecord("template", tplId, tpl);
              return json(res, 200, { ok: true, id: tplId });
            }
            if (kind === "report") {
              if (!(await tenantEntitlements(tenantId)).reports) return err(res, 403, "Inspection reports are on the Growth plan.");
              const rep = b.id ? (await getRecord("report", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (rep.tenantId !== tenantId) return err(res, 404, "Report not found.");
              let customerId = b.customerId ? String(b.customerId) : (rep.customerId || null);
              if (customerId) {
                const cust = await getRecord("customer", customerId);
                if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
              } else {
                if (b.customer && (b.customer.name || b.customer.phone || b.customer.email)) {
                  const custLimit = await freeLimitError(tenantId, "customer", true);
                  if (custLimit) return err(res, 402, custLimit);
                }
                customerId = await inlineCustomer(tenantId, b.customer, now);
              }
              if (!customerId) return err(res, 400, "Pick a customer.");
              let jobId = b.jobId !== undefined ? (b.jobId ? String(b.jobId) : "") : (rep.jobId || "");
              if (jobId) {
                const job = await getRecord("job", jobId);
                if (!job || job.tenantId !== tenantId) return err(res, 404, "Job not found.");
              }
              const questions = cleanQuestions(b.questions !== undefined ? b.questions : rep.questions);
              if (!questions.length) return err(res, 400, "This report has no questions.");
              const answers = cleanAnswers(questions, b.answers !== undefined ? b.answers : rep.answers);
              Object.assign(rep, {
                customerId, jobId,
                templateId: clip(b.templateId !== undefined ? b.templateId : rep.templateId, 80),
                title: clip(b.title !== undefined ? b.title : rep.title, 160) || "Inspection report",
                date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) ? String(b.date) : (rep.date || new Date(now).toISOString().slice(0, 10)),
                notes: clip(b.notes !== undefined ? b.notes : rep.notes, 4000),
                questions, answers, summary: reportSummary(answers), updatedAt: now,
              });
              const repId = b.id || uid();
              await putRecord("report", repId, rep);
              return json(res, 200, { ok: true, id: repId, customerId });
            }
            if (kind === "catalog") {
              const item = b.id ? (await getRecord("catalog", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (item.tenantId !== tenantId) return err(res, 404, "Catalog item not found.");
              item.kind = ["service", "product", "warranty"].includes(b.kind) ? b.kind : (item.kind || "service");
              item.name = clip(b.name, 160);
              if (!item.name) return err(res, 400, "Catalog item needs a name.");
              item.description = clip(b.description, 500);
              item.price = Math.max(0, Number(b.price) || 0);
              item.unit = clip(b.unit, 40);
              item.icon = clip(b.icon, 40);
              await putRecord("catalog", b.id || uid(), item);
              return json(res, 200, { ok: true });
            }
            if (kind === "form") {
              const f = b.id ? (await getRecord("form", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (f.tenantId !== tenantId) return err(res, 404, "Form not found.");
              f.name = clip(b.name, 160);
              if (!f.name) return err(res, 400, "Form needs a name.");
              f.description = clip(b.description, 500);
              const ftypes = ["text", "textarea", "number", "select", "checkbox", "date", "photo", "signature"];
              f.fields = Array.isArray(b.fields) ? b.fields.slice(0, 100).map((fl, i) => ({
                id: clip(fl && fl.id, 40) || ("f" + (i + 1)),
                label: clip(fl && fl.label, 300),
                type: ftypes.includes(fl && fl.type) ? fl.type : "text",
                options: typeof fl && fl.options === "string" ? clip(fl.options, 500) : "",
                required: !!(fl && fl.required),
              })).filter(fl => fl.label) : [];
              f.builtin = !!b.builtin;
              await putRecord("form", b.id || uid(), f);
              return json(res, 200, { ok: true });
            }
            if (kind === "submission") {
              const tpl = await getRecord("form", String(b.templateId || ""));
              if (!tpl || tpl.tenantId !== tenantId) return err(res, 404, "Form not found.");
              const cust = await getRecord("customer", String(b.customerId || ""));
              if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
              const sub = b.id ? (await getRecord("submission", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (sub.tenantId !== tenantId) return err(res, 404, "Submission not found.");
              sub.templateId = String(b.templateId);
              sub.customerId = String(b.customerId);
              sub.jobId = b.jobId ? String(b.jobId) : "";
              sub.at = b.at ? String(b.at) : new Date(now).toISOString();
              const vals = (b.values && typeof b.values === "object") ? b.values : {};
              sub.values = {};
              for (const [k, v] of Object.entries(vals)) sub.values[clip(k, 80)] = clip(v, k === "__snapshot" ? 20000 : 4000);
              await putRecord("submission", b.id || uid(), sub);
              return json(res, 200, { ok: true });
            }
            if (kind === "role") {
              const r = b.id ? (await getRecord("role", b.id) || { tenantId, createdAt: now }) : { tenantId, createdAt: now };
              if (r.tenantId !== tenantId) return err(res, 404, "Role not found.");
              r.name = clip(b.name, 80);
              if (!r.name) return err(res, 400, "Role needs a name.");
              r.blurb = clip(b.blurb, 300);
              r.permissions = Array.isArray(b.permissions) ? b.permissions.slice(0, 30).map(pm => clip(pm, 40)).filter(Boolean) : [];
              r.builtin = !!b.builtin;
              await putRecord("role", b.id || uid(), r);
              return json(res, 200, { ok: true });
            }
            if (kind === "proofReport") {
              const locked = await paidFeatureError(tenantId, "Proofline");
              if (locked) return err(res, 402, locked);
              const cust = await getRecord("customer", String(b.customerId || ""));
              if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
              let jobId = b.jobId ? String(b.jobId) : null;
              if (jobId) {
                const job = await getRecord("job", jobId);
                if (!job || job.tenantId !== tenantId) return err(res, 404, "Job not found.");
              }
              const rep = b.id ? (await getRecord("proofReport", b.id) || { tenantId, createdAt: new Date(now).toISOString() }) : { tenantId, createdAt: new Date(now).toISOString() };
              if (rep.tenantId !== tenantId) return err(res, 404, "Photo report not found.");
              const photoOk = v => v === "" || (typeof v === "string" && v.length <= 700000 &&
                /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ||
                (typeof v === "string" && v.length <= 700000 && /^data:image\/svg\+xml;utf8,/.test(v)));
              const pairsIn = Array.isArray(b.pairs) ? b.pairs.slice(0, 12) : [];
              let totalChars = 0;
              const pairs = [];
              for (let i = 0; i < pairsIn.length; i++) {
                const pr = pairsIn[i] || {};
                const before = typeof pr.before === "string" ? pr.before : "";
                const after = typeof pr.after === "string" ? pr.after : "";
                if (!photoOk(before) || !photoOk(after)) return err(res, 400, "A photo in this report is not a supported image or is too large.");
                totalChars += before.length + after.length;
                pairs.push({
                  id: clip(pr.id, 40) || ("pp" + (i + 1)),
                  label: clip(pr.label, 160),
                  before, after,
                  beforeAt: clip(pr.beforeAt, 40),
                  afterAt: clip(pr.afterAt, 40),
                  note: clip(pr.note, 2000),
                });
              }
              if (totalChars > 3200000) return err(res, 400, "This report has too much photo data (about 2.4MB max). Remove a pair or a photo.");
              Object.assign(rep, {
                customerId: cust.id,
                jobId,
                title: clip(b.title, 200) || "Photo report",
                notes: clip(b.notes, 4000),
                pairs,
                createdAt: clip(b.createdAt, 40) || rep.createdAt,
                updatedAt: new Date(now).toISOString(),
                sentAt: clip(b.sentAt, 40),
              });
              await putRecord("proofReport", b.id || uid(), rep);
              return json(res, 200, { ok: true });
            }
            if (kind === "reviewRequest") {
              const locked = await paidFeatureError(tenantId, "Reviewline");
              if (locked) return err(res, 402, locked);
              const cust = await getRecord("customer", String(b.customerId || ""));
              if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
              const entry = b.id ? (await getRecord("reviewRequest", b.id) || { tenantId }) : { tenantId };
              if (entry.tenantId !== tenantId) return err(res, 404, "Review request not found.");
              Object.assign(entry, {
                customerId: cust.id,
                invoiceId: b.invoiceId ? clip(b.invoiceId, 80) : null,
                jobId: b.jobId ? clip(b.jobId, 80) : null,
                at: clip(b.at, 40) || new Date(now).toISOString(),
                status: ["sent", "failed", "demo"].includes(b.status) ? b.status : "sent",
                via: clip(b.via, 60) || "email",
                trigger: ["manual", "invoice-paid", "job-complete"].includes(b.trigger) ? b.trigger : "manual",
              });
              await putRecord("reviewRequest", b.id || uid(), entry);
              return json(res, 200, { ok: true });
            }
            return err(res, 400, "Unknown kind.");
          }

          case "del": {
            if (!id) return err(res, 400, "Missing id.");
            if (kind === "role") {
              // Role deletion: admin-only (enforced above), Owner role is
              // protected, and a role still assigned to a team member can't
              // be deleted until they're moved to another role.
              if (id === "owner") return err(res, 400, "The Owner role can't be deleted.");
              const usersV = await getSetting(`t:${tenantId}:users`);
              const team = usersV ? JSON.parse(usersV) : [];
              const roleString = { office: "admin", shift: "dispatcher", tech: "crew" }[id] || id;
              const assigned = team.filter(u => String(u.role || "") === roleString || String(u.role || "") === id);
              if (assigned.length) return err(res, 400, `That role is still assigned to ${assigned.map(u => u.name || u.email).join(", ")}. Move them to another role first.`);
              const rec = await getRecord("role", id);
              if (rec && rec.tenantId === tenantId) {
                await delRecord("role", id);
              } else {
                // Built-in roles may never have been saved; the client seeds
                // them when none exist. Materialize the remaining built-ins
                // so the deleted one stays deleted.
                const existing = await listRecords("role", tenantId);
                if (!existing.length) {
                  const ALL = ["view.dashboard","view.customers","edit.customers","view.schedule","edit.schedule","complete.job","view.estimates","edit.estimates","view.invoices","edit.invoices","record.payment","view.catalog","edit.catalog","view.forms","edit.forms","view.team","edit.team","view.reports","view.proof","view.reviews","view.portal","manage.settings"];
                  const BUILTIN = [
                    { id: "owner", name: "Owner", permissions: ALL, blurb: "Full access. Sets custom roles and permissions." },
                    { id: "office", name: "Office Manager", permissions: ALL.filter(p => p !== "manage.settings"), blurb: "Runs the office: books, bills, chases money, imports data." },
                    { id: "service", name: "Service Manager", permissions: ["view.dashboard","view.customers","edit.customers","view.schedule","edit.schedule","view.estimates","edit.estimates","view.invoices","view.catalog","edit.catalog","view.forms","edit.forms","view.team","view.reports","view.proof","view.reviews","complete.job","view.portal"], blurb: "Owns sold work, crews, and quality control." },
                    { id: "shift", name: "Shift Supervisor", permissions: ["view.dashboard","view.customers","view.schedule","edit.schedule","view.estimates","view.invoices","view.catalog","view.forms","view.team","view.proof","complete.job"], blurb: "Moves today's work, signs off jobs, keeps the crew moving." },
                    { id: "csr", name: "Customer Service Rep", permissions: ["view.dashboard","view.customers","edit.customers","view.schedule","edit.schedule","view.estimates","edit.estimates","view.invoices","view.catalog","view.forms","view.proof","view.reviews","view.portal"], blurb: "Answers the phone, books calls, sends estimates and reminders." },
                    { id: "tech", name: "Technician", permissions: ["view.dashboard","view.customers","view.schedule","view.forms","complete.job","view.catalog","view.proof"], blurb: "Sees today's route, customer details, and the forms to fill in the field." },
                  ];
                  for (const r of BUILTIN) {
                    if (r.id !== id) await putRecord("role", r.id, { tenantId, createdAt: Date.now(), ...r, builtin: true });
                  }
                }
              }
              return json(res, 200, { ok: true });
            }
            if (kind === "file" || kind === "note" || kind === "report" || kind === "template") {
              const rec = await getRecord(kind, id);
              if (!rec || rec.tenantId !== tenantId) return err(res, 404, "Not found.");
              await delRecord(kind, id);
              return json(res, 200, { ok: true });
            }
            const rec = await getRecord(kind, id);
            if (!rec || rec.tenantId !== tenantId) return err(res, 404, "Not found.");
            await delRecord(kind, id);
            return json(res, 200, { ok: true });
          }

          case "thread": {
            const cust = await getRecord("customer", id);
            if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
            const [msgs, notes, files] = await Promise.all([
              listRecords("message", tenantId), listRecords("note", tenantId), listRecords("file", tenantId),
            ]);
            const cid = cust.id;
            return json(res, 200, {
              customer: { id: cust.id, name: cust.name, portalToken: cust.portalToken },
              messages: msgs.map(withId).filter(x => x.customerId === cid).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
              notes: notes.map(r => ({ id: r.id, customerId: r.data.customerId, text: r.data.text, createdAt: r.data.createdAt })).filter(x => x.customerId === cid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
              files: files.map(r => { const d = r.data; return { id: r.id, customerId: d.customerId, filename: d.filename, mime: d.mime, category: d.category, size: d.size, createdAt: d.createdAt }; }).filter(x => x.customerId === cid),
            });
          }

          case "send-estimate": {
            const est = await getRecord("estimate", String(body.estimateId || ""));
            if (!est || est.tenantId !== tenantId) return err(res, 404, "Estimate not found.");
            const cust = await getRecord("customer", est.customerId);
            est.status = est.status === "accepted" ? est.status : "sent";
            await putRecord("estimate", est.id, est);
            const business = await tenantBusiness(tenantId);
            let emailed = false;
            if (cust && cust.email && !isDemoTenant(tenantId)) {
              const link = `${baseUrl(req)}/p/${cust.portalToken}`;
              const mail = brandedEmail({ businessName: business.name, heading: `${business.name || "Your contractor"} sent you an estimate`,
                paragraphs: [`${est.title || "Estimate"} — $${Number(est.total || 0).toFixed(2)}.`, "Open your customer portal to view the estimate and respond."],
                ctaLabel: "View estimate", ctaUrl: link });
              emailed = await sendEmail(cust.email, `${business.name || "Your contractor"} sent you an estimate`, mail.html, { text: mail.text, replyTo: business.email });
            }
            return json(res, 200, { ok: true, emailed: !!emailed });
          }

          case "send-invoice": {
            const inv = await getRecord("invoice", String(body.invoiceId || ""));
            if (!inv || inv.tenantId !== tenantId) return err(res, 404, "Invoice not found.");
            const cust = await getRecord("customer", inv.customerId);
            if (!cust || !cust.email) return err(res, 400, "This customer has no email address on file.");
            if (inv.status === "draft") {
              inv.status = "sent";
              await putRecord("invoice", inv.id, inv);
            }
            const business = await tenantBusiness(tenantId);
            const alreadyPaid = (Array.isArray(inv.payments) ? inv.payments : []).reduce((s, pm) => s + (Number(pm && pm.amount) || 0), 0);
            const balance = Math.max(0, Math.round((Number(inv.total || 0) - alreadyPaid) * 100) / 100);
            const link = `${baseUrl(req)}/p/${cust.portalToken}`;
            const mail = brandedEmail({ businessName: business.name, heading: `${business.name || "Your contractor"} sent you invoice ${inv.number || ""}`.trim(),
              paragraphs: [inv.title ? String(inv.title) : "", `Balance due: $${balance.toFixed(2)}${inv.due ? ` · Due ${inv.due}` : ""}`,
                balance > 0 ? "Open your customer portal to view the invoice and pay by card." : "Open your customer portal to view the invoice."],
              ctaLabel: balance > 0 ? "View and pay invoice" : "View invoice", ctaUrl: link });
            const emailed = isDemoTenant(tenantId) ? false : await sendEmail(
              cust.email,
              `${business.name || "Your contractor"} sent you invoice ${inv.number || ""}`.trim(),
              mail.html, { text: mail.text, replyTo: business.email },
            );
            return json(res, 200, { ok: true, emailed: !!emailed });
          }

          case "send-portal": {
            const cust = await getRecord("customer", String(body.customerId || ""));
            if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
            const business = await tenantBusiness(tenantId);
            const link = `${baseUrl(req)}/p/${cust.portalToken}`;
            let emailed = false;
            if (cust.email && !isDemoTenant(tenantId)) {
              const mail = brandedEmail({ businessName: business.name, heading: `Your ${business.name || "service"} portal`,
                paragraphs: ["Your estimates, invoices, and job updates live in your customer portal. Keep this link — it is your key in, no password needed."],
                ctaLabel: "Open your portal", ctaUrl: link });
              emailed = await sendEmail(cust.email, `Your ${business.name || "service"} portal`, mail.html, { text: mail.text, replyTo: business.email });
            }
            return json(res, 200, { ok: true, link, emailed: !!emailed });
          }

          case "send-review": {
            const cust = await getRecord("customer", String(body.customerId || ""));
            if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
            if (isDemoTenant(tenantId)) return json(res, 200, { ok: true, via: ["demo mode (nothing was actually sent)"] });
            const result = await sendReviewRequest(tenantId, cust, {
              trigger: body.trigger, invoiceId: body.invoiceId || null, jobId: body.jobId || null,
            });
            if (result.error) return err(res, result.code || 500, result.error, result.contact ? { contact: result.contact } : undefined);
            return json(res, 200, result);
          }

          case "send-proof": {
            const locked = await paidFeatureError(tenantId, "Proofline");
            if (locked) return err(res, 402, locked);
            const rep = await getRecord("proofReport", String(body.proofReportId || ""));
            if (!rep || rep.tenantId !== tenantId) return err(res, 404, "Photo report not found.");
            const cust = await getRecord("customer", rep.customerId);
            if (!cust || cust.tenantId !== tenantId) return err(res, 404, "Customer not found.");
            if (!cust.email) return err(res, 400, "This customer has no email address on file.");
            if (isDemoTenant(tenantId)) return json(res, 200, { ok: true, emailed: false, demo: true });
            const business = await tenantBusiness(tenantId);
            const pairs = Array.isArray(rep.pairs) ? rep.pairs : [];
            const attachments = [];
            let attachChars = 0;
            pairs.forEach((pair, i) => {
              for (const side of ["before", "after"]) {
                const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(pair[side] || ""));
                if (!m || attachChars + m[2].length > 4000000) continue;
                attachChars += m[2].length;
                attachments.push({
                  filename: `${side}-${i + 1}.${m[1] === "jpeg" ? "jpg" : m[1]}`,
                  content: m[2],
                });
              }
            });
            const pairLines = pairs.map((pair, i) =>
              `${pair.label || "Before & after " + (i + 1)}${pair.note ? " — " + pair.note : ""}`);
            const link = `${baseUrl(req)}/p/${cust.portalToken}`;
            const mail = brandedEmail({ businessName: business.name,
              heading: rep.title || "Your before-and-after photo report",
              paragraphs: [
                `Hi ${cust.name} — here is the photo proof from ${business.name || "your crew"}. ` +
                  (attachments.length ? "The before-and-after photos are attached to this email." : ""),
                rep.notes || "",
                ...pairLines,
              ],
              ctaLabel: "Open your customer portal", ctaUrl: link });
            const emailed = await sendEmail(cust.email,
              `${business.name || "Your contractor"} sent your photo report`,
              mail.html, { text: mail.text, replyTo: business.email, attachments });
            if (emailed) {
              rep.sentAt = new Date().toISOString();
              await putRecord("proofReport", rep.id, rep);
            }
            return json(res, 200, { ok: true, emailed: !!emailed, attached: attachments.length });
          }

          case "schedule": {
            const reqRec = await getRecord("request", String(body.requestId || ""));
            if (!reqRec || reqRec.tenantId !== tenantId) return err(res, 404, "Request not found.");
            const jobId = uid();
            await putRecord("job", jobId, {
              tenantId, customerId: reqRec.customerId, estimateId: reqRec.estimateId,
              date: String(body.date || ""), time: String(body.time || ""), notes: String(body.notes || ""),
              status: "scheduled", createdAt: Date.now(),
            });
            reqRec.status = "scheduled";
            await putRecord("request", reqRec.id, reqRec);
            return json(res, 200, { ok: true, jobId });
          }

          case "decline-request": {
            const reqRec = await getRecord("request", String(body.requestId || ""));
            if (!reqRec || reqRec.tenantId !== tenantId) return err(res, 404, "Request not found.");
            reqRec.status = "declined";
            await putRecord("request", reqRec.id, reqRec);
            return json(res, 200, { ok: true });
          }

          case "complete-job": {
            const j = await getRecord("job", String(body.jobId || ""));
            if (!j || j.tenantId !== tenantId) return err(res, 404, "Job not found.");
            j.status = "done"; j.doneAt = Date.now();
            await putRecord("job", j.id, j);
            let invoiceId = null;
            if (body.createInvoice) {
              invoiceId = uid();
              await putRecord("invoice", invoiceId, {
                tenantId, customerId: j.customerId, jobId: j.id, estimateId: j.estimateId,
                title: j.title || j.type || "Job", total: Number(j.price || 0),
                status: "unpaid", createdAt: Date.now(),
              });
            }
            return json(res, 200, { ok: true, invoiceId });
          }

          case "savesettings": {
            const b = body || {};
            if (b.business) {
              const cur = await tenantBusiness(tenantId);
              await setSetting(`t:${tenantId}:business`, JSON.stringify(Object.assign(cur, {
                name: String(b.business.name || "").trim(), phone: String(b.business.phone || "").trim(),
                email: String(b.business.email || "").trim(), address: String(b.business.address || "").trim(),
                taxPct: b.business.taxPct !== undefined && isFinite(Number(b.business.taxPct)) ? Number(b.business.taxPct) : cur.taxPct,
                invoiceTerms: b.business.invoiceTerms !== undefined ? String(b.business.invoiceTerms || "").trim().slice(0, 500) : cur.invoiceTerms,
                netDays: b.business.netDays !== undefined && isFinite(Number(b.business.netDays)) ? Math.min(365, Math.max(0, Math.round(Number(b.business.netDays)))) : cur.netDays,
              })));
            }
            if (b.style) await setSetting(`t:${tenantId}:docstyle`, JSON.stringify({ template: b.style.template || "classic", accent: b.style.accent || "" }));
            if (b.reviews) {
              const cur = await getSetting(`t:${tenantId}:reviews`);
              const next = Object.assign(cur ? JSON.parse(cur) : {}, {});
              if (b.reviews.link !== undefined) next.link = String(b.reviews.link || "").trim().slice(0, 500);
              if (b.reviews.auto !== undefined) next.auto = !!b.reviews.auto;
              if (b.reviews.template !== undefined) next.template = String(b.reviews.template || "").trim().slice(0, 1000);
              await setSetting(`t:${tenantId}:reviews`, JSON.stringify(next));
            }
            if (b.reminders) await setSetting(`t:${tenantId}:reminders`, JSON.stringify({
              email24h: !!b.reminders.email24h, email2h: !!b.reminders.email2h,
            }));
            return json(res, 200, { ok: true });
          }

          case "change-password": {
            if (isDemoTenant(tenantId)) return err(res, 400, "Passwords can't be changed in the demo.");
            const authV = await getSetting(`t:${tenantId}:auth`);
            const auth = authV ? JSON.parse(authV) : {};
            if (!auth.hash || hashPassword(String(body.currentPassword || ""), auth.salt) !== auth.hash) return err(res, 401, "Current password is wrong.");
            if (String(body.newPassword || "").length < 6) return err(res, 400, "New password must be at least 6 characters.");
            auth.hash = hashPassword(String(body.newPassword), auth.salt);
            await setSetting(`t:${tenantId}:auth`, JSON.stringify(auth));
            return json(res, 200, { ok: true });
          }

          case "team-list": {
            const v = await getSetting(`t:${tenantId}:users`);
            const users = v ? JSON.parse(v) : [];
            // Never return password material to the client.
            return json(res, 200, { users: users.map(u => ({ id: u.id, name: u.name || "", email: u.email || "", role: u.role || "crew", createdAt: u.createdAt || 0 })) });
          }

          case "team-add": {
            const usersV = await getSetting(`t:${tenantId}:users`);
            const users = usersV ? JSON.parse(usersV) : [];
            const email = String(body.email || "").trim().toLowerCase();
            const password = String(body.password || "");
            if (!email || password.length < 6) return err(res, 400, "Team member needs an email and a 6+ character password.");
            if (users.some(u => (u.email || "").toLowerCase() === email)) return err(res, 400, "That email is already on the team.");
            const salt = crypto.randomBytes(16).toString("hex");
            users.push({ id: uid(), name: String(body.name || "").trim(), email, role: ["admin", "dispatcher", "crew"].includes(String(body.role || "")) ? String(body.role) : "crew", salt, hash: hashPassword(password, salt), createdAt: Date.now() });
            await setSetting(`t:${tenantId}:users`, JSON.stringify(users));
            return json(res, 200, { ok: true });
          }

          case "team-remove": {
            const usersV = await getSetting(`t:${tenantId}:users`);
            let users = usersV ? JSON.parse(usersV) : [];
            users = users.filter(u => u.id !== String(body.userId || ""));
            await setSetting(`t:${tenantId}:users`, JSON.stringify(users));
            return json(res, 200, { ok: true });
          }


          case "connect-status": {
            if (isDemoTenant(tenantId)) return json(res, 200, { connected: false, demo: true });
            const snap = await refreshConnect(tenantId).catch(() => tenantConnect(tenantId));
            return json(res, 200, connectPublic(snap));
          }

          case "connect-start": {
            if (isDemoTenant(tenantId)) return err(res, 400, "Card setup is simulated in the demo.");
            if (!process.env.STRIPE_SECRET_KEY) return err(res, 500, "Payments are not connected on the server yet.");
            let conn = await tenantConnect(tenantId);
            if (!conn || !conn.accountId) {
              const biz = await tenantBusiness(tenantId);
              const form = new URLSearchParams({
                type: "express", country: "US",
                email: String(biz.email || ""),
                "capabilities[card_payments][requested]": "true",
                "capabilities[transfers][requested]": "true",
                "business_profile[name]": String(biz.name || ""),
                "metadata[tenantId]": tenantId,
              });
              if (["individual", "company"].includes(String(body.businessType || ""))) form.set("business_type", String(body.businessType));
              const { ok, data } = await stripeFetch("/v1/accounts", { method: "POST", form });
              if (!ok) return err(res, 500, "Stripe could not start setup. Connect may not be enabled on the platform account yet.");
              conn = { accountId: data.id, chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, requirementsDue: [], createdAt: Date.now() };
              await setSetting(`t:${tenantId}:connect`, JSON.stringify(conn));
            }
            const origin = baseUrl(req);
            const linkForm = new URLSearchParams({
              account: conn.accountId, type: "account_onboarding",
              refresh_url: `${origin}/settings?connect=refresh`,
              return_url: `${origin}/settings?connect=ok`,
            });
            const { ok, data } = await stripeFetch("/v1/account_links", { method: "POST", form: linkForm });
            if (!ok || !data.url) return err(res, 500, "Stripe could not create the setup link.");
            return json(res, 200, { url: data.url });
          }

          case "connect-refresh": {
            if (isDemoTenant(tenantId)) return err(res, 400, "Card setup is simulated in the demo.");
            const conn = await tenantConnect(tenantId);
            if (!conn || !conn.accountId) return err(res, 400, "No card setup started yet.");
            const origin = baseUrl(req);
            const linkForm = new URLSearchParams({
              account: conn.accountId,
              type: conn.detailsSubmitted ? "account_update" : "account_onboarding",
              refresh_url: `${origin}/settings?connect=refresh`,
              return_url: `${origin}/settings?connect=ok`,
            });
            const { ok, data } = await stripeFetch("/v1/account_links", { method: "POST", form: linkForm });
            if (!ok || !data.url) return err(res, 500, "Stripe could not create the setup link.");
            return json(res, 200, { url: data.url });
          }

          case "connect-dashboard": {
            const conn = await tenantConnect(tenantId);
            if (!conn || !conn.accountId) return err(res, 400, "No card setup started yet.");
            const { ok, data } = await stripeFetch(`/v1/accounts/${encodeURIComponent(conn.accountId)}/login_links`, { method: "POST", form: new URLSearchParams() });
            if (!ok || !data.url) return err(res, 500, "Stripe dashboard link unavailable until setup is finished.");
            return json(res, 200, { url: data.url });
          }

          case "connect-disconnect": {
            // Unlink only; the Stripe account itself keeps existing.
            await delSetting(`t:${tenantId}:connect`);
            return json(res, 200, { ok: true });
          }

          case "subscribe": {
            if (isDemoTenant(tenantId)) return err(res, 400, "Billing is disabled in the demo — every plan is already unlocked.");
            const sk = process.env.STRIPE_SECRET_KEY;
            if (!sk) return err(res, 500, "Billing is not connected yet.");
            /* Leon, 2026-12-25: $25/month standard, $15 for Brotherhood
               members. "Ask how to save $10 and join the group" — the
               promo is issued on ask/join, never posted publicly. Two
               rails: (1) Stripe promotion codes enabled on Checkout
               (coupon $10 off monthly, created in Stripe dashboard);
               (2) optional app-side member code via env
               LEDGERLINE_MEMBER_CODE, entered in Settings, checked
               server-side here. Priced inline so amounts can't drift. */
            const period = "month";
            const memberCode = String(body.memberCode || "").trim();
            const envCode = String(process.env.LEDGERLINE_MEMBER_CODE || "");
            const isMember = !!(memberCode && envCode && memberCode === envCode);
            if (memberCode && !isMember) return err(res, 400, "That member code didn't match. Ask how to save $10 and join the group: info@leonlink.net");
            const cents = isMember ? 1500 : 2500;
            const origin = baseUrl(req);
            const biz = await tenantBusiness(tenantId);
            const line = {
              "line_items[0][price_data][currency]": "usd",
              "line_items[0][price_data][unit_amount]": String(cents),
              "line_items[0][price_data][recurring][interval]": period,
              "line_items[0][price_data][product_data][name]": "Ledgerline",
              "line_items[0][price_data][product_data][description]": isMember ? "$15/month member rate while your account stays active. Whole crew, unlimited customers and documents." : "$25/month while your account stays active. Whole crew, unlimited customers and documents. Members pay $15 — ask how to save $10 and join the group.",
            };
            const form = new URLSearchParams({
              mode: "subscription",
              allow_promotion_codes: "true",
              "line_items[0][quantity]": "1",
              ...line,
              success_url: `${origin}/?session_id={CHECKOUT_SESSION_ID}&sub=ok`,
              cancel_url: `${origin}/#/app/dashboard`,
              "metadata[tenantId]": tenantId,
              "metadata[plan]": "best",
              "metadata[period]": period,
              "metadata[member]": isMember ? "1" : "0",
              "metadata[rateCents]": String(cents),
              "subscription_data[metadata][tenantId]": tenantId,
              ...(biz.email ? { customer_email: String(biz.email) } : {}),
              client_reference_id: tenantId,
            });
            const r = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { Authorization: "Bearer " + sk, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() });
            const d = await r.json();
            if (!r.ok) return err(res, 500, "Billing provider error.");
            return json(res, 200, { url: d.url });
          }

          case "billing-portal": {
            if (isDemoTenant(tenantId)) return err(res, 400, "Billing is disabled in the demo — every plan is already unlocked.");
            const sk = process.env.STRIPE_SECRET_KEY;
            if (!sk) return err(res, 500, "Billing is not connected yet.");
            const curB = await getSetting(`t:${tenantId}:billing`);
            const b = curB ? JSON.parse(curB) : {};
            if (!b.stripeCustomerId) return err(res, 400, "No billing profile yet — subscribe to a plan first.");
            const originB = baseUrl(req);
            const rb = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
              method: "POST",
              headers: { Authorization: "Bearer " + sk, "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ customer: String(b.stripeCustomerId), return_url: `${originB}/settings` }),
            });
            const db = await rb.json();
            if (!rb.ok || !db.url) return err(res, 500, "Billing provider error.");
            return json(res, 200, { url: db.url });
          }

          case "export": {
            const [customers, jobs, estimates, invoices] = await Promise.all([
              listRecords("customer", tenantId), listRecords("job", tenantId), listRecords("estimate", tenantId), listRecords("invoice", tenantId),
            ]);
            let out = "", name = kind;
            if (kind === "customers") { name = "customers"; out = csv(customers.map(withId), ["name", "email", "phone", "address", "createdAt"]); }
            else if (kind === "jobs") out = csv(jobs.map(withId), ["date", "time", "status", "type", "title", "price", "notes", "customerId"]);
            else if (kind === "estimates") out = csv(estimates.map(withId), ["title", "total", "status", "createdAt", "customerId"]);
            else if (kind === "invoices") out = csv(invoices.map(withId), ["title", "total", "status", "createdAt", "customerId", "paidAt", "paidMethod"]);
            else return err(res, 400, "Unknown kind.");
            res.statusCode = 200;
            res.setHeader("Content-Type", "text/csv; charset=utf-8");
            res.setHeader("Content-Disposition", `attachment; filename="ledgerline-${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
            return res.end(out);
          }

          default:
            return err(res, 404, "Unknown action.");
        }
      }
    }
  } catch (e) {
    console.error("api error", a, e);
    return err(res, 500, "Something went wrong on our end. Try again.", { contact: { name: "Ledgerline", email: "info@leonlink.net" } });
  }
};
