/**
 * ASAN — site configuration
 * ------------------------------------------------------------
 * Everything that needs real business information lives here.
 * Leave a value empty ("") and the site shows a clearly marked
 * placeholder instead of a fake one.
 */
window.ASAN_CONFIG = {
  // Public site URL (used for canonical / social tags if you add them later)
  siteUrl: "https://www.example.com", // TODO: replace with your real domain

  // WhatsApp number in international format, digits only, no "+" or spaces.
  // Example for India: "919XXXXXXXXX". Leave "" until you have it.
  whatsappNumber: "917805053382",

  // Public contact email. Leave "" until you have it.
  email: "asan113121@gmail.com",

  // Full Instagram profile URL, e.g. "https://instagram.com/yourhandle". Leave "" until you have it.
  instagramUrl: "https://instagram.com/asan113121",

  // Contact form backend: the Netlify Function in netlify/functions/submit-enquiry.mjs.
  // Leave this as-is. Secrets (email, Telegram, admin password) are set in Netlify, not here.
  enquiryEndpoint: "/api/enquiry",

  // Budget options shown in the form (ranges only — not price quotes).
  budgetOptions: [
    "Under ₹10,000",
    "₹10,000 – ₹25,000",
    "₹25,000 – ₹50,000",
    "₹50,000+",
    "Not sure yet"
  ]
};
