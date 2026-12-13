/* ASAN — site behaviour. Reads settings from window.ASAN_CONFIG (js/config.js). */
(function () {
  "use strict";

  var cfg = window.ASAN_CONFIG || {};
  var $ = function (s, ctx) { return (ctx || document).querySelector(s); };
  var $$ = function (s, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(s)); };

  document.documentElement.classList.add("js");
  $("#year").textContent = new Date().getFullYear();

  /* ---------- Mobile navigation ---------- */
  var nav = $("#nav"), toggle = $("#navToggle");
  function setNav(open) {
    nav.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  toggle.addEventListener("click", function () { setNav(!nav.classList.contains("open")); });
  $$("a", nav).forEach(function (a) { a.addEventListener("click", function () { setNav(false); }); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") setNav(false); });

  /* ---------- Active nav link on scroll ---------- */
  var navLinks = $$("a[href^='#']", nav).filter(function (a) { return !a.classList.contains("nav-cta"); });
  var sections = navLinks.map(function (a) { return $(a.getAttribute("href")); }).filter(Boolean);
  if ("IntersectionObserver" in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          navLinks.forEach(function (a) { a.classList.toggle("active", a.getAttribute("href") === "#" + en.target.id); });
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach(function (s) { spy.observe(s); });
  }

  /* ---------- Reveal on scroll ---------- */
  var reveals = $$(".reveal");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    reveals.forEach(function (el, i) { el.style.transitionDelay = (i % 3) * 80 + "ms"; io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("in"); });
  }

  /* ---------- Portfolio filters ---------- */
  var chips = $$(".chip"), works = $$(".work");
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      var f = chip.getAttribute("data-filter");
      chips.forEach(function (c) {
        var on = c === chip;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-pressed", String(on));
      });
      works.forEach(function (w) {
        var show = f === "all" || w.getAttribute("data-cat") === f;
        w.classList.toggle("is-hidden", !show);
        if (show) { w.classList.remove("pop"); void w.offsetWidth; w.classList.add("pop"); }
      });
    });
  });

  /* ---------- "Learn More" pre-selects the service ---------- */
  var serviceSelect = $("#service");
  $$(".learn[data-service]").forEach(function (a) {
    a.addEventListener("click", function () {
      var wanted = a.getAttribute("data-service");
      Array.prototype.forEach.call(serviceSelect.options, function (o) {
        if (o.textContent.trim() === wanted) serviceSelect.value = o.value || o.textContent;
      });
    });
  });

  /* ---------- Budget options from config ---------- */
  var budget = $("#budget");
  (cfg.budgetOptions || []).forEach(function (b) {
    var o = document.createElement("option");
    o.textContent = b;
    budget.appendChild(o);
  });

  /* ---------- Contact details from config ---------- */
  var waDigits = String(cfg.whatsappNumber || "").replace(/\D/g, "");
  var waLink = $("#waLink"), waTag = $("#waTag"), waText = $("#waText");

  function buildWaUrl(withForm) {
    var text = "Hello ASAN, I'd like to discuss a project.";
    if (withForm) {
      var n = $("#name").value.trim(), s = serviceSelect.value, m = $("#message").value.trim();
      var parts = ["Hello ASAN" + (n ? ", I'm " + n : "") + "."];
      if (s) parts.push("I'm interested in: " + s + ".");
      if (m) parts.push(m);
      text = parts.join(" ");
    }
    return "https://wa.me/" + waDigits + "?text=" + encodeURIComponent(text);
  }

  if (waDigits.length >= 8) {
    waLink.dataset.state = "set";
    waLink.href = buildWaUrl(false);
    waLink.target = "_blank";
    waLink.rel = "noopener noreferrer";
    waLink.addEventListener("click", function () { waLink.href = buildWaUrl(true); });
    $("#footWa").href = buildWaUrl(false);
    $("#footWa").target = "_blank";
    $("#footWa").rel = "noopener noreferrer";

    var fab = document.createElement("a");
    fab.className = "wa-float";
    fab.href = buildWaUrl(false);
    fab.target = "_blank";
    fab.rel = "noopener noreferrer";
    fab.setAttribute("aria-label", "Chat with ASAN on WhatsApp");
    fab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.2-.7-2.7-1.1-4.4-3.8-4.5-4-.1-.2-1.1-1.4-1.1-2.7 0-1.3.7-1.9.9-2.2.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.3 0 .5l-.3.4-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.8-.1 1.4Z"/></svg>';
    document.body.appendChild(fab);
  } else {
    // Not configured: show a clearly labelled, non-functional placeholder
    waLink.setAttribute("aria-disabled", "true");
    waLink.addEventListener("click", function (e) { e.preventDefault(); });
    waText.textContent = "WhatsApp (not set up yet)";
    waTag.hidden = false;
    $("#footWa").remove();
  }

  var emailLink = $("#emailLink"), emailTag = $("#emailTag");
  if (cfg.email) {
    emailLink.href = "mailto:" + cfg.email;
    emailLink.textContent = cfg.email;
    emailTag.remove();
    $("#footMail").href = "mailto:" + cfg.email;
  } else {
    emailLink.addEventListener("click", function (e) { e.preventDefault(); });
    $("#footMail").remove();
  }

  var igLink = $("#igLink"), igTag = $("#igTag");
  if (cfg.instagramUrl) {
    igLink.href = cfg.instagramUrl;
    igLink.target = "_blank";
    igLink.rel = "noopener noreferrer";
    igLink.textContent = cfg.instagramUrl.replace(/^https?:\/\/(www\.)?/, "");
    igTag.remove();
    $("#footIg").href = cfg.instagramUrl;
    $("#footIg").target = "_blank";
    $("#footIg").rel = "noopener noreferrer";
  } else {
    igLink.addEventListener("click", function (e) { e.preventDefault(); });
    $("#footIg").remove();
  }

  /* ---------- Contact form ---------- */
  var form = $("#contactForm"), statusEl = $("#formStatus"), submitBtn = $("#submitBtn");
  var loadedAt = Date.now();

  function setError(field, msg) {
    var wrap = field.closest(".field");
    wrap.classList.toggle("invalid", !!msg);
    var err = $(".err", wrap);
    if (err) err.textContent = msg || "";
    field.setAttribute("aria-invalid", msg ? "true" : "false");
  }

  function validate() {
    var ok = true, first = null;
    function check(id, test, msg) {
      var f = $("#" + id), v = f.value.trim();
      var bad = !test(v);
      setError(f, bad ? msg : "");
      if (bad) { ok = false; first = first || f; }
    }
    check("name", function (v) { return v.length >= 2; }, "Please enter your name.");
    check("email", function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }, "Please enter a valid email address.");
    check("phone", function (v) { return !v || /^[+\d][\d\s()-]{6,}$/.test(v); }, "Please enter a valid phone number.");
    check("service", function (v) { return v !== ""; }, "Please choose a service.");
    check("message", function (v) { return v.length >= 10; }, "Please describe your project (at least 10 characters).");
    if (first) first.focus();
    return ok;
  }

  $$("input, select, textarea", form).forEach(function (f) {
    f.addEventListener("input", function () { if (f.closest(".field").classList.contains("invalid")) setError(f, ""); });
  });

  function show(msg, ok) {
    statusEl.textContent = msg;
    statusEl.className = "form-status " + (ok ? "ok" : "bad");
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    statusEl.textContent = ""; statusEl.className = "form-status";
    if (!validate()) return;

    var data = new FormData(form);
    var payload = {
      name: data.get("name"),
      email: data.get("email"),
      phone: data.get("phone") || "",
      service: data.get("service"),
      budget: data.get("budget") || "",
      message: data.get("message"),
      botcheck: !!data.get("botcheck"),
      elapsedMs: Date.now() - loadedAt // time spent on the page; used as a simple bot check
    };

    submitBtn.disabled = true;
    var original = submitBtn.textContent;
    submitBtn.textContent = "Sending…";

    fetch(cfg.enquiryEndpoint || "/api/enquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok && j.ok === true, status: r.status, j: j }; });
      })
      .then(function (res) {
        if (res.ok) {
          form.reset();
          loadedAt = Date.now();
          show("Thank you! Your enquiry has been sent. We'll get back to you soon.", true);
          return;
        }
        if (res.j && res.j.fields) {
          Object.keys(res.j.fields).forEach(function (id) {
            var f = $("#" + id);
            if (f) setError(f, res.j.fields[id]);
          });
        }
        if (res.status === 404 || res.status === 405) {
          show("The enquiry service isn't available right now. Please contact us on WhatsApp or by email.", false);
        } else {
          show((res.j && res.j.error) || "Something went wrong. Please try again or contact us directly.", false);
        }
      })
      .catch(function () { show("Network error. Please check your connection and try again.", false); })
      .then(function () { submitBtn.disabled = false; submitBtn.textContent = original; });
  });
})();
