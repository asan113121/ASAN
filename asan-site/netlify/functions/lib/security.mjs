import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { openStore } from "./store.mjs";

export const sha256Hex = (s) => createHash("sha256").update(String(s)).digest("hex");

/** Constant-time string comparison (both sides hashed so lengths never leak). */
export function safeEqual(a, b) {
  const ha = createHash("sha256").update(String(a)).digest();
  const hb = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function clientIp(req, context) {
  return (
    context?.ip ||
    req.headers.get("x-nf-client-connection-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}

/** We never store raw IP addresses, only a salted hash used for rate limiting. */
export function hashIp(ip, secret) {
  return sha256Hex(`${secret || "asan"}|${ip}`).slice(0, 32);
}

/**
 * Fixed-window rate limiter backed by Blobs.
 * Not perfectly atomic under heavy parallel load, which is fine for spam control.
 */
export async function rateLimit(bucket, key, max, windowMs, now = Date.now()) {
  const store = await openStore("ratelimit");
  const k = `${bucket}:${key}`;
  let rec = null;
  try {
    rec = await store.get(k, { type: "json" });
  } catch {
    rec = null;
  }
  if (!rec || now - rec.start >= windowMs) rec = { start: now, count: 0 };
  if (rec.count >= max) {
    return { allowed: false, retryAfterSec: Math.ceil((rec.start + windowMs - now) / 1000) };
  }
  rec.count += 1;
  await store.setJSON(k, rec);
  return { allowed: true, remaining: max - rec.count };
}

/* ---------- Admin sessions: "<expiryMs>.<random>.<hmac>" in an HttpOnly cookie ---------- */
const SESSION_COOKIE = "asan_admin";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const sign = (payload, secret) => createHmac("sha256", secret).update(payload).digest("hex");

export function createSession(secret, now = Date.now()) {
  const payload = `${now + SESSION_TTL_MS}.${randomBytes(12).toString("hex")}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySession(token, secret, now = Date.now()) {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [exp, rnd, mac] = parts;
  const expected = sign(`${exp}.${rnd}`, secret);
  if (mac.length !== expected.length || !safeEqual(mac, expected)) return false;
  return Number(exp) > now;
}

export function parseCookies(header) {
  const out = {};
  (header || "").split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Max-Age=${SESSION_TTL_MS / 1000}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function clearCookie() {
  return `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function sessionFromRequest(req, secret) {
  const token = parseCookies(req.headers.get("cookie"))[SESSION_COOKIE];
  return verifySession(token, secret);
}
