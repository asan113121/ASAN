(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var STATUSES = ["new", "contacted", "won", "lost"];
  var LABEL = { all: "All", new: "New", contacted: "Contacted", won: "Won", lost: "Lost" };
  var state = { status: "", q: "" };
  var searchTimer;

  function api(path, opts) {
    opts = opts || {};
    var headers = { "Content-Type": "application/json" };
    if (opts.method && opts.method !== "GET") headers["X-ASAN-Admin"] = "1";
    return fetch("/api/admin/" + path, {
      method: opts.method || "GET",
      headers: headers,
      credentials: "same-origin",
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && path !== "login") { showLogin(); }
        if (!r.ok) { var e = new Error(j.error || "Request failed"); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  function el(tag, props, children) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") n.textContent = props[k];
      else if (k === "class") n.className = props[k];
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function waDigits(phone) {
    var d = String(phone || "").replace(/\D/g, "");
    if (d.length === 10) return "91" + d;
    return d.length >= 11 && d.length <= 15 ? d : "";
  }

  function showLogin() { $("appView").hidden = true; $("loginView").hidden = false; $("pw").focus(); }
  function showApp() { $("loginView").hidden = true; $("appView").hidden = false; load(); }

  /* ---------- sign in / out ---------- */
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var msg = $("loginMsg"); msg.textContent = "";
    api("login", { method: "POST", body: { password: $("pw").value } })
      .then(function () { $("pw").value = ""; showApp(); })
      .catch(function (err) { msg.textContent = err.message; });
  });
  $("logoutBtn").addEventListener("click", function () {
    api("logout", { method: "POST" }).then(showLogin).catch(showLogin);
  });

  /* ---------- list ---------- */
  function renderChips(counts) {
    var wrap = $("statusChips"); wrap.textContent = "";
    ["all"].concat(STATUSES).forEach(function (s) {
      var key = s === "all" ? "" : s;
      var b = el("button", { type: "button", class: "chip" + (state.status === key ? " on" : ""), text: LABEL[s] + " (" + (counts[s] || 0) + ")" });
      b.addEventListener("click", function () { state.status = key; load(); });
      wrap.appendChild(b);
    });
  }

  function leadCard(l) {
    var when = new Date(l.createdAt).toLocaleString();
    var wa = waDigits(l.phone);
    var meta = el("div", { class: "meta" }, [
      el("a", { href: "mailto:" + l.email, text: l.email }),
      l.phone ? el("span", { text: l.phone }) : null,
      wa ? el("a", { href: "https://wa.me/" + wa, target: "_blank", rel: "noopener noreferrer", text: "WhatsApp" }) : null,
      el("span", { class: "tag", text: l.service }),
      l.budget ? el("span", { text: "Budget: " + l.budget }) : null
    ]);

    var sel = el("select", { "aria-label": "Status for " + l.name });
    STATUSES.forEach(function (s) {
      var o = el("option", { value: s, text: LABEL[s] }); if (l.status === s) o.selected = true; sel.appendChild(o);
    });
    var notes = el("textarea", { rows: "3", maxlength: "2000", placeholder: "Private notes (only you can see these)", "aria-label": "Notes for " + l.name });
    notes.value = l.notes || "";
    var status = el("span", { class: "msg info", role: "status" });
    var save = el("button", { type: "button", class: "btn primary", text: "Save" });
    var del = el("button", { type: "button", class: "btn danger", text: "Delete" });

    save.addEventListener("click", function () {
      save.disabled = true; status.className = "msg info"; status.textContent = "Saving…";
      api("leads/" + encodeURIComponent(l.id), { method: "PATCH", body: { status: sel.value, notes: notes.value } })
        .then(function () { status.className = "msg ok"; status.textContent = "Saved"; load(true); })
        .catch(function (e) { status.className = "msg"; status.textContent = e.message; })
        .then(function () { save.disabled = false; });
    });
    del.addEventListener("click", function () {
      if (!window.confirm("Delete the enquiry from " + l.name + "? This cannot be undone.")) return;
      api("leads/" + encodeURIComponent(l.id), { method: "DELETE" })
        .then(function () { load(); })
        .catch(function (e) { status.className = "msg"; status.textContent = e.message; });
    });

    var li = el("li", { class: "lead" }, [
      el("div", { class: "lead-top" }, [
        el("h2", { text: l.name }),
        el("span", { class: "when", text: when })
      ]),
      meta,
      el("div", { class: "msgtext", text: l.message }),
      el("div", { class: "row" }, [sel, notes]),
      el("div", { class: "actions" }, [save, del, status])
    ]);
    return li;
  }

  function load(keepMsg) {
    var qs = [];
    if (state.status) qs.push("status=" + encodeURIComponent(state.status));
    if (state.q) qs.push("q=" + encodeURIComponent(state.q));
    var msg = $("listMsg"); if (!keepMsg) { msg.className = "msg info"; msg.textContent = "Loading…"; }
    return api("leads" + (qs.length ? "?" + qs.join("&") : ""))
      .then(function (res) {
        renderChips(res.counts);
        var list = $("leadList"); list.textContent = "";
        res.leads.forEach(function (l) { list.appendChild(leadCard(l)); });
        if (!keepMsg) { msg.className = "msg info"; msg.textContent = res.leads.length ? "" : (res.counts.all ? "No leads match this filter." : "No enquiries yet. They will appear here."); }
      })
      .catch(function (e) { msg.className = "msg"; msg.textContent = e.message; });
  }

  $("search").addEventListener("input", function (e) {
    clearTimeout(searchTimer);
    var v = e.target.value;
    searchTimer = setTimeout(function () { state.q = v; load(); }, 250);
  });

  /* ---------- start: are we already signed in? ---------- */
  api("session").then(showApp).catch(function (e) {
    if (e.status === 503) {
      showLogin(); $("loginMsg").textContent = e.message;
    } else { showLogin(); }
  });
})();
