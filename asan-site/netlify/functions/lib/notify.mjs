import { whatsappDigits } from "./validate.mjs";

const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const oneLine = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").slice(0, 150);

async function post(url, headers, body, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `HTTP ${res.status} ${text.slice(0, 200)}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.name === "AbortError" ? "timeout" : String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

export function waLink(lead) {
  const d = whatsappDigits(lead.phone, process.env.DEFAULT_COUNTRY_CODE || "91");
  if (!d) return "";
  const text = `Hi ${lead.name}, thanks for contacting ASAN about ${lead.service}.`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

/** Alert email to the owner (you). */
export async function sendOwnerEmail(lead) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.OWNER_EMAIL;
  if (!key || !to) return { ok: false, skipped: true };
  const from = process.env.FROM_EMAIL || "ASAN Leads <onboarding@resend.dev>";
  const wa = waLink(lead);
  const rows = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Phone / WhatsApp", lead.phone || "Not provided"],
    ["Service", lead.service],
    ["Budget", lead.budget || "Not specified"]
  ];
  const html =
    `<h2 style="margin:0 0 12px">New ASAN enquiry</h2>` +
    `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">` +
    rows.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join("") +
    `</table><p style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap"><b>Message</b><br>${esc(lead.message)}</p>` +
    (wa ? `<p><a href="${esc(wa)}">Reply on WhatsApp</a></p>` : "") +
    `<p style="color:#888;font-size:12px">Manage leads in your /admin dashboard.</p>`;
  const text =
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nMessage:\n${lead.message}` + (wa ? `\n\nWhatsApp: ${wa}` : "");
  return post(
    "https://api.resend.com/emails",
    { Authorization: `Bearer ${key}` },
    {
      from,
      to: [to],
      reply_to: lead.email,
      subject: `New enquiry: ${oneLine(lead.service)} - ${oneLine(lead.name)}`,
      html,
      text
    }
  );
}

/** Instant Telegram message to the owner. */
export async function sendTelegram(lead) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return { ok: false, skipped: true };
  const wa = waLink(lead);
  const msg =
    `<b>New ASAN enquiry</b>\n` +
    `<b>${esc(lead.name)}</b> - ${esc(lead.service)}\n` +
    `Email: ${esc(lead.email)}\n` +
    `Phone: ${esc(lead.phone || "not provided")}\n` +
    `Budget: ${esc(lead.budget || "not specified")}\n\n` +
    `${esc(lead.message.slice(0, 700))}` +
    (wa ? `\n\n<a href="${esc(wa)}">Reply on WhatsApp</a>` : "");
  return post(`https://api.telegram.org/bot${token}/sendMessage`, {}, {
    chat_id: chat,
    text: msg,
    parse_mode: "HTML",
    disable_web_page_preview: true
  });
}

/**
 * Confirmation email to the visitor. Stays OFF until you verify a domain in Resend and set
 * FROM_EMAIL and AUTOREPLY_ENABLED=true, because Resend's free sandbox sender cannot email visitors.
 */
export async function sendAutoReply(lead) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.FROM_EMAIL;
  if (process.env.AUTOREPLY_ENABLED !== "true" || !key || !from) return { ok: false, skipped: true };
  const text =
    `Hi ${lead.name},\n\nThanks for contacting ASAN. We received your enquiry about ${lead.service} ` +
    `and will get back to you soon.\n\nWe Design. We Develop. We Analyze.\n- ASAN`;
  return post(
    "https://api.resend.com/emails",
    { Authorization: `Bearer ${key}` },
    {
      from,
      to: [lead.email],
      subject: "We received your enquiry - ASAN",
      text,
      html: `<p>Hi ${esc(lead.name)},</p><p>Thanks for contacting ASAN. We received your enquiry about <b>${esc(
        lead.service
      )}</b> and will get back to you soon.</p><p>We Design. We Develop. We Analyze.<br>- ASAN</p>`
    }
  );
}
