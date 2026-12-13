import { randomBytes } from "node:crypto";
import { validateEnquiry } from "./lib/validate.mjs";
import { saveLead } from "./lib/store.mjs";
import { clientIp, hashIp, rateLimit } from "./lib/security.mjs";
import { sendOwnerEmail, sendTelegram, sendAutoReply } from "./lib/notify.mjs";

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra }
  });

const MAX_BODY = 10_000;
const MIN_FILL_MS = 2500; // humans need a few seconds to fill the form
const MAX_FILL_MS = 7 * 24 * 3600 * 1000;
const RATE_MAX = 5; // enquiries per visitor
const RATE_WINDOW_MS = 60 * 60 * 1000; // per hour

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST" });

  // Same-site requests only (blocks other websites from posting to this endpoint)
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(req.url).host) return json({ error: "Forbidden" }, 403);
    } catch {
      return json({ error: "Forbidden" }, 403);
    }
  }

  let raw = "";
  try {
    raw = await req.text();
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  if (raw.length > MAX_BODY) return json({ error: "Request too large" }, 413);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  // Bot traps: pretend success so bots learn nothing, but store and notify nothing.
  const elapsed = Number(body?.elapsedMs);
  const looksLikeBot =
    !!body?.botcheck ||
    !!body?.website ||
    !Number.isFinite(elapsed) ||
    elapsed < MIN_FILL_MS ||
    elapsed > MAX_FILL_MS;
  if (looksLikeBot) return json({ ok: true });

  const ip = hashIp(clientIp(req, context), process.env.SESSION_SECRET);
  try {
    const rl = await rateLimit("enquiry", ip, RATE_MAX, RATE_WINDOW_MS);
    if (!rl.allowed) {
      return json(
        { error: "Too many enquiries from your connection. Please try again later." },
        429,
        { "Retry-After": String(rl.retryAfterSec) }
      );
    }
  } catch (e) {
    console.error("rate limit store error", e?.message);
    // fail open: losing a real lead is worse than a missed spam check
  }

  const { ok, errors, data } = validateEnquiry(body);
  if (!ok) return json({ error: "Please check the highlighted fields.", fields: errors }, 400);

  const lead = {
    id: `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`,
    createdAt: new Date().toISOString(),
    ...data,
    status: "new",
    notes: "",
    source: "website",
    ipHash: ip,
    notify: {}
  };

  try {
    await saveLead(lead);
  } catch (e) {
    console.error("saveLead failed", e?.message);
    return json({ error: "We couldn't save your enquiry. Please try again or contact us directly." }, 500);
  }

  // Alerts are best-effort: the lead is already safely stored.
  const [owner, telegram, autoreply] = await Promise.allSettled([
    sendOwnerEmail(lead),
    sendTelegram(lead),
    sendAutoReply(lead)
  ]);
  const summarize = (r) =>
    r.status === "fulfilled" ? (r.value.skipped ? "skipped" : r.value.ok ? "sent" : "failed") : "failed";
  lead.notify = { email: summarize(owner), telegram: summarize(telegram), autoreply: summarize(autoreply) };
  for (const [name, r] of [["email", owner], ["telegram", telegram], ["autoreply", autoreply]]) {
    if (r.status === "fulfilled" && !r.value.ok && !r.value.skipped) console.error(`notify ${name} failed:`, r.value.error);
  }
  try {
    await saveLead(lead);
  } catch {
    /* status update is cosmetic */
  }

  return json({ ok: true });
};

export const config = { path: "/api/enquiry" };
