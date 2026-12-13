import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setStoreFactory } from "../netlify/functions/lib/store.mjs";
import { whatsappDigits, validateEnquiry } from "../netlify/functions/lib/validate.mjs";
import { createSession, verifySession } from "../netlify/functions/lib/security.mjs";
import submit from "../netlify/functions/submit-enquiry.mjs";
import admin from "../netlify/functions/admin.mjs";

const SITE = "https://site.test";
const SECRET = "s".repeat(40);

/* ---------- in-memory stand-in for Netlify Blobs ---------- */
function memoryStores() {
  const stores = new Map();
  return (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      async get(key) { return m.has(key) ? structuredClone(m.get(key)) : null; },
      async setJSON(key, v) { m.set(key, structuredClone(v)); },
      async delete(key) { m.delete(key); },
      async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; }
    };
  };
}

let fetchCalls;
const realFetch = globalThis.fetch;
function mockFetch(status = 200) {
  fetchCalls = [];
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers });
    return new Response("{}", { status });
  };
}

beforeEach(() => {
  globalThis.__stores = memoryStores();
  setStoreFactory(async (n) => globalThis.__stores(n));
  for (const k of ["RESEND_API_KEY", "OWNER_EMAIL", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "FROM_EMAIL", "AUTOREPLY_ENABLED", "ADMIN_PASSWORD"]) delete process.env[k];
  process.env.SESSION_SECRET = SECRET;
  mockFetch();
});

const good = (over = {}) => ({
  name: "Asha Verma", email: "Asha@Example.com", phone: "98765 43210",
  service: "Web Design & Development", budget: "₹10,000 – ₹25,000",
  message: "I need a website for my salon in Bhopal.", botcheck: false, elapsedMs: 9000, ...over
});
const post = (body, { ip = "1.1.1.1", origin = SITE, raw } = {}) =>
  submit(new Request(`${SITE}/api/enquiry`, { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: raw ?? JSON.stringify(body) }), { ip });
const allLeads = async () => {
  const s = globalThis.__stores("leads");
  const { blobs } = await s.list({ prefix: "lead:" });
  return Promise.all(blobs.map((b) => s.get(b.key)));
};

/* ================= enquiry endpoint ================= */
test("valid enquiry is stored, normalised and alerts are sent", async () => {
  process.env.RESEND_API_KEY = "re_x"; process.env.OWNER_EMAIL = "me@x.com";
  process.env.TELEGRAM_BOT_TOKEN = "123:abc"; process.env.TELEGRAM_CHAT_ID = "42";
  const res = await post(good());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  const [lead] = await allLeads();
  assert.equal(lead.email, "asha@example.com");
  assert.equal(lead.status, "new");
  assert.deepEqual(lead.notify, { email: "sent", telegram: "sent", autoreply: "skipped" });
  assert.equal(lead.ipHash.includes("1.1.1.1"), false, "raw IP must not be stored");
  const resend = fetchCalls.find((c) => c.url.includes("resend.com"));
  assert.deepEqual(resend.body.to, ["me@x.com"]);
  assert.equal(resend.body.reply_to, "asha@example.com");
  const tg = fetchCalls.find((c) => c.url.includes("telegram.org/bot123:abc"));
  assert.match(tg.body.text, /wa\.me\/919876543210/); // 10-digit number gets +91
});

test("nothing configured: lead still saved, alerts skipped", async () => {
  const res = await post(good());
  assert.equal(res.status, 200);
  assert.equal(fetchCalls.length, 0);
  assert.deepEqual((await allLeads())[0].notify, { email: "skipped", telegram: "skipped", autoreply: "skipped" });
});

test("visitor auto-reply only when explicitly enabled with a verified sender", async () => {
  process.env.RESEND_API_KEY = "re_x"; process.env.FROM_EMAIL = "ASAN <hi@asan.in>"; process.env.AUTOREPLY_ENABLED = "true";
  await post(good());
  const reply = fetchCalls.find((c) => c.body.to?.[0] === "asha@example.com");
  assert.ok(reply);
  assert.equal(reply.body.from, "ASAN <hi@asan.in>");
});

test("honeypot and too-fast submissions look successful but store nothing", async () => {
  for (const body of [good({ botcheck: true }), good({ website: "http://spam" }), good({ elapsedMs: 400 }), good({ elapsedMs: undefined })]) {
    const res = await post(body);
    assert.equal(res.status, 200);
  }
  assert.equal((await allLeads()).length, 0);
  assert.equal(fetchCalls.length, 0);
});

test("server-side validation rejects bad input", async () => {
  const res = await post(good({ name: "A", email: "nope", phone: "abc", service: "Hacking", message: "short" }));
  assert.equal(res.status, 400);
  const j = await res.json();
  assert.deepEqual(Object.keys(j.fields).sort(), ["email", "message", "name", "phone", "service"]);
  assert.equal((await allLeads()).length, 0);
});

test("rate limit: 6th enquiry from one visitor is refused, another visitor is fine", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post(good())).status, 200);
  const sixth = await post(good());
  assert.equal(sixth.status, 429);
  assert.ok(Number(sixth.headers.get("retry-after")) > 0);
  assert.equal((await post(good(), { ip: "2.2.2.2" })).status, 200);
  assert.equal((await allLeads()).length, 6);
});

test("method, JSON, size and origin checks", async () => {
  const get = await submit(new Request(`${SITE}/api/enquiry`), { ip: "1.1.1.1" });
  assert.equal(get.status, 405);
  assert.equal((await post(null, { raw: "{not json" })).status, 400);
  assert.equal((await post(null, { raw: JSON.stringify({ message: "x".repeat(11000) }) })).status, 413);
  assert.equal((await post(good(), { origin: "https://evil.test" })).status, 403);
});

test("a failing email/Telegram provider never loses the lead or errors the visitor", async () => {
  process.env.RESEND_API_KEY = "re_x"; process.env.OWNER_EMAIL = "me@x.com";
  process.env.TELEGRAM_BOT_TOKEN = "t"; process.env.TELEGRAM_CHAT_ID = "1";
  mockFetch(500);
  const res = await post(good());
  assert.equal(res.status, 200);
  assert.deepEqual((await allLeads())[0].notify, { email: "failed", telegram: "failed", autoreply: "skipped" });
});

test("visitor text is HTML-escaped in the alert email", async () => {
  process.env.RESEND_API_KEY = "re_x"; process.env.OWNER_EMAIL = "me@x.com";
  await post(good({ name: "<script>alert(1)</script>", message: "Hello <img src=x onerror=alert(1)> there" }));
  const html = fetchCalls.find((c) => c.url.includes("resend.com")).body.html;
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img"), false);
  assert.ok(html.includes("&lt;script&gt;"));
});

test("storage outage returns a clear error", async () => {
  setStoreFactory(async () => { throw new Error("blobs down"); });
  const res = await post(good());
  assert.equal(res.status, 500); // rate limiter fails open, but saving the lead fails
  assert.match((await res.json()).error, /couldn't save/i);
});

/* ================= admin ================= */
const API = `${SITE}/api/admin`;
const call = (path, { method = "GET", body, cookie, header = true, ip = "9.9.9.9" } = {}) =>
  admin(new Request(`${API}/${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...(header && method !== "GET" ? { "x-asan-admin": "1" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  }), { ip });

async function login() {
  process.env.ADMIN_PASSWORD = "correct horse battery";
  const res = await call("login", { method: "POST", body: { password: "correct horse battery" } });
  assert.equal(res.status, 200);
  const set = res.headers.get("set-cookie");
  assert.match(set, /HttpOnly/); assert.match(set, /Secure/); assert.match(set, /SameSite=Strict/);
  return set.split(";")[0];
}

test("admin refuses to run without a password and a long secret", async () => {
  assert.equal((await call("session")).status, 503);
  process.env.ADMIN_PASSWORD = "pw"; process.env.SESSION_SECRET = "short";
  assert.equal((await call("session")).status, 503);
});

test("login: wrong password rejected, no cookie; endpoints need a session", async () => {
  process.env.ADMIN_PASSWORD = "correct horse battery";
  const bad = await call("login", { method: "POST", body: { password: "nope" } });
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get("set-cookie"), null);
  assert.equal((await call("leads")).status, 401);
  assert.equal((await call("export")).status, 401);
  assert.equal((await call("leads", { cookie: "asan_admin=forged.token.value" })).status, 401);
});

test("login attempts are rate-limited after 5 failures", async () => {
  process.env.ADMIN_PASSWORD = "correct horse battery";
  for (let i = 0; i < 5; i++) assert.equal((await call("login", { method: "POST", body: { password: "x" } })).status, 401);
  assert.equal((await call("login", { method: "POST", body: { password: "x" } })).status, 429);
  // even the right password is blocked while locked out
  assert.equal((await call("login", { method: "POST", body: { password: "correct horse battery" } })).status, 429);
});

test("sessions: tampering and expiry are rejected", () => {
  const t = createSession(SECRET, 1000);
  assert.equal(verifySession(t, SECRET, 2000), true);
  assert.equal(verifySession(t, "other-secret-other-secret-other-secret", 2000), false);
  assert.equal(verifySession(t.replace(/.$/, (c) => (c === "0" ? "1" : "0")), SECRET, 2000), false);
  assert.equal(verifySession(t, SECRET, 1000 + 13 * 3600 * 1000), false);
});

test("dashboard: list, filter, search, update status and notes, delete", async () => {
  await post(good({ name: "Asha Verma" }));
  await post(good({ name: "Ravi Kumar", email: "ravi@example.com", service: "Video Editing & Reels Production", message: "Need reels for my gym." }), { ip: "3.3.3.3" });
  const cookie = await login();

  let r = await (await call("leads", { cookie })).json();
  assert.equal(r.leads.length, 2);
  assert.equal(r.counts.all, 2); assert.equal(r.counts.new, 2);

  r = await (await call("leads?q=gym", { cookie })).json();
  assert.deepEqual(r.leads.map((l) => l.name), ["Ravi Kumar"]);

  const id = r.leads[0].id;
  const patch = await call(`leads/${id}`, { method: "PATCH", cookie, body: { status: "contacted", notes: "Called, wants quote" } });
  assert.equal(patch.status, 200);
  r = await (await call("leads?status=contacted", { cookie })).json();
  assert.equal(r.leads[0].notes, "Called, wants quote");
  assert.equal((await (await call("leads", { cookie })).json()).counts.contacted, 1);

  assert.equal((await call(`leads/${id}`, { method: "PATCH", cookie, body: { status: "hacked" } })).status, 400);
  assert.equal((await call("leads/BAD_ID!", { method: "PATCH", cookie, body: {} })).status, 400);
  assert.equal((await call("leads/doesnotexist1", { method: "DELETE", cookie })).status, 404);

  assert.equal((await call(`leads/${id}`, { method: "DELETE", cookie })).status, 200);
  assert.equal((await (await call("leads", { cookie })).json()).counts.all, 1);
});

test("changes without the custom header are refused (CSRF defence)", async () => {
  await post(good());
  const cookie = await login();
  const id = (await (await call("leads", { cookie })).json()).leads[0].id;
  assert.equal((await call(`leads/${id}`, { method: "DELETE", cookie, header: false })).status, 403);
  assert.equal((await (await call("leads", { cookie })).json()).counts.all, 1);
});

test("CSV export escapes quotes and neutralises spreadsheet formulas", async () => {
  await post(good({ name: "=HYPERLINK(\"http://evil\")", message: "Line one, with \"quotes\"\nand a newline" }));
  const cookie = await login();
  const res = await call("export", { cookie });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/csv/);
  assert.match(res.headers.get("content-disposition"), /attachment; filename="asan-leads-/);
  const csv = await res.text();
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"")"`));
  assert.ok(csv.includes(`"Line one, with ""quotes""\nand a newline"`));
});

test("logout clears the cookie", async () => {
  const cookie = await login();
  const res = await call("logout", { method: "POST", cookie });
  assert.match(res.headers.get("set-cookie"), /Max-Age=0/);
});

/* ================= helpers ================= */
test("whatsappDigits handles 10-digit, international and junk numbers", () => {
  assert.equal(whatsappDigits("98765 43210"), "919876543210");
  assert.equal(whatsappDigits("+91 98765-43210"), "919876543210");
  assert.equal(whatsappDigits("+1 (415) 555-0100"), "14155550100");
  assert.equal(whatsappDigits("12345"), "");
  assert.equal(whatsappDigits(""), "");
});

test("validateEnquiry strips control characters and trims", () => {
  const { data } = validateEnquiry({ ...good(), name: "  Asha\u0000\n Verma ", phone: "" });
  assert.equal(data.name, "Asha Verma");
});

process.on("exit", () => { globalThis.fetch = realFetch; });

test("service options in index.html match the server's allowed list", async () => {
  const { readFileSync } = await import("node:fs");
  const { SERVICES } = await import("../netlify/functions/lib/validate.mjs");
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const select = html.match(/<select id="service"[\s\S]*?<\/select>/)[0];
  const options = [...select.matchAll(/<option>([^<]+)<\/option>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  assert.deepEqual(options, SERVICES);
});
