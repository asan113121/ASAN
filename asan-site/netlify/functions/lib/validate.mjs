// Server-side validation. The browser checks are for convenience only; these are the real rules.
export const SERVICES = [
  "Web Design & Development",
  "AI & Machine Learning Solutions",
  "Data Entry & Data Analytics",
  "Graphic Design & Social Media Creatives",
  "Video Editing & Reels Production",
  "Not sure yet"
];

export const STATUSES = ["new", "contacted", "won", "lost"];

// strip control characters (keeps newlines/tabs in long text)
const clean = (v, max, { multiline = false } = {}) => {
  let s = typeof v === "string" ? v : "";
  s = s.replace(multiline ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, " ");
  if (!multiline) s = s.replace(/\s+/g, " ");
  return s.trim().slice(0, max);
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+\d][\d\s()-]{5,19}$/;

export function validateEnquiry(body) {
  const b = body && typeof body === "object" ? body : {};
  const data = {
    name: clean(b.name, 100),
    email: clean(b.email, 254).toLowerCase(),
    phone: clean(b.phone, 20),
    service: clean(b.service, 80),
    budget: clean(b.budget, 60),
    message: clean(b.message, 3000, { multiline: true })
  };
  const errors = {};
  if (data.name.length < 2) errors.name = "Please enter your name.";
  if (!EMAIL_RE.test(data.email)) errors.email = "Please enter a valid email address.";
  if (data.phone && !PHONE_RE.test(data.phone)) errors.phone = "Please enter a valid phone number.";
  if (!SERVICES.includes(data.service)) errors.service = "Please choose a service.";
  if (data.message.length < 10) errors.message = "Please describe your project (at least 10 characters).";
  return { ok: Object.keys(errors).length === 0, errors, data };
}

/** Digits-only number for wa.me links. 10-digit numbers get the default country code. */
export function whatsappDigits(phone, defaultCountryCode = "91") {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return defaultCountryCode + digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return "";
}

export function cleanNotes(v) {
  return clean(v, 2000, { multiline: true });
}
