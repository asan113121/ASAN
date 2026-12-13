import { STATUSES, cleanNotes } from "./lib/validate.mjs";
import { listLeads, getLead, saveLead, deleteLead } from "./lib/store.mjs";
import {
  clientIp, hashIp, rateLimit, safeEqual,
  createSession, sessionFromRequest, sessionCookie, clearCookie
} from "./lib/security.mjs";

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra }
  });

const ID_RE = /^[a-z0-9-]{6,40}$/;
const LOGIN_MAX = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// Guards against spreadsheet formula injection when the CSV is opened in Excel/Sheets
const csvCell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

function toCsv(leads) {
  const head = ["Date", "Name", "Email", "Phone", "Service", "Budget", "Status", "Message", "Notes"];
  const rows = leads.map((l) =>
    [l.createdAt, l.name, l.email, l.phone, l.service, l.budget, l.status, l.message, l.notes].map(csvCell).join(",")
  );
  return "﻿" + [head.map(csvCell).join(","), ...rows].join("\r\n");
}

export default async (req, context) => {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!password || !secret || secret.length < 32) {
    return json({ error: "Admin is not configured. Set ADMIN_PASSWORD and a 32+ character SESSION_SECRET." }, 503);
  }

  const url = new URL(req.url);
  const sub = url.pathname.replace(/^\/api\/admin\/?/, "").replace(/\/+$/, "");
  const [route, id] = sub.split("/");
  const method = req.method;

  /* ---------- login (no session needed) ---------- */
  if (route === "login" && method === "POST") {
    const ip = hashIp(clientIp(req, context), secret);
    try {
      const rl = await rateLimit("login", ip, LOGIN_MAX, LOGIN_WINDOW_MS);
      if (!rl.allowed) {
        return json({ error: "Too many attempts. Try again later." }, 429, { "Retry-After": String(rl.retryAfterSec) });
      }
    } catch (e) {
      console.error("login rate limit store error", e?.message);
      return json({ error: "Temporarily unavailable" }, 503);
    }
    let body = {};
    try {
      body = await req.json();
    } catch {
      /* fallthrough to invalid */
    }
    if (typeof body.password !== "string" || !safeEqual(body.password, password)) {
      return json({ error: "Incorrect password." }, 401);
    }
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(createSession(secret)) });
  }

  /* ---------- everything below needs a valid session ---------- */
  if (!sessionFromRequest(req, secret)) return json({ error: "Not signed in" }, 401);

  // CSRF defence: cookie is SameSite=Strict, and changes also need a custom header
  // that other websites cannot attach without our permission.
  if (method !== "GET" && req.headers.get("x-asan-admin") !== "1") return json({ error: "Forbidden" }, 403);

  if (route === "logout" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  if (route === "session" && method === "GET") return json({ ok: true });

  try {
    if (route === "leads" && !id && method === "GET") {
      const status = url.searchParams.get("status") || "";
      const q = (url.searchParams.get("q") || "").toLowerCase().trim();
      const all = await listLeads();
      const counts = { all: all.length };
      STATUSES.forEach((s) => (counts[s] = all.filter((l) => l.status === s).length));
      const leads = all.filter((l) => {
        if (status && STATUSES.includes(status) && l.status !== status) return false;
        if (!q) return true;
        return [l.name, l.email, l.phone, l.service, l.message, l.notes].join(" ").toLowerCase().includes(q);
      });
      return json({ leads, counts });
    }

    if (route === "leads" && id) {
      if (!ID_RE.test(id)) return json({ error: "Invalid id" }, 400);
      const lead = await getLead(id);
      if (!lead) return json({ error: "Not found" }, 404);

      if (method === "PATCH") {
        let body = {};
        try {
          body = await req.json();
        } catch {
          return json({ error: "Invalid request" }, 400);
        }
        if (body.status !== undefined) {
          if (!STATUSES.includes(body.status)) return json({ error: "Invalid status" }, 400);
          lead.status = body.status;
        }
        if (body.notes !== undefined) lead.notes = cleanNotes(body.notes);
        lead.updatedAt = new Date().toISOString();
        await saveLead(lead);
        return json({ ok: true, lead });
      }

      if (method === "DELETE") {
        await deleteLead(id);
        return json({ ok: true });
      }
    }

    if (route === "export" && method === "GET") {
      const leads = await listLeads();
      return new Response(toCsv(leads), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="asan-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
          "Cache-Control": "no-store"
        }
      });
    }
  } catch (e) {
    console.error("admin error", e?.message);
    return json({ error: "Something went wrong" }, 500);
  }

  return json({ error: "Not found" }, 404);
};

export const config = { path: "/api/admin/*" };
