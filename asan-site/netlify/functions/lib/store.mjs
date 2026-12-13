// Storage access. Production uses Netlify Blobs; tests inject an in-memory store.
let factory = async (name) => {
  const { getStore } = await import("@netlify/blobs");
  // "strong" consistency so a lead you just saved shows up in the dashboard immediately.
  return getStore({ name, consistency: "strong" });
};

/** Test hook only. Production code never calls this. */
export function setStoreFactory(fn) {
  factory = fn;
}

export async function openStore(name) {
  return factory(name);
}

export const LEAD_PREFIX = "lead:";

export async function saveLead(lead) {
  const store = await openStore("leads");
  await store.setJSON(LEAD_PREFIX + lead.id, lead);
}

export async function getLead(id) {
  const store = await openStore("leads");
  return store.get(LEAD_PREFIX + id, { type: "json" });
}

export async function deleteLead(id) {
  const store = await openStore("leads");
  await store.delete(LEAD_PREFIX + id);
}

export async function listLeads(limit = 2000) {
  const store = await openStore("leads");
  const { blobs } = await store.list({ prefix: LEAD_PREFIX });
  const keys = blobs.slice(0, limit).map((b) => b.key);
  const leads = await Promise.all(keys.map((k) => store.get(k, { type: "json" }).catch(() => null)));
  return leads
    .filter(Boolean)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
