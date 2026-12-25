/**
 * form-companion.js - behaviour shared by every page where people type answers.
 *
 *   - saves the last keystrokes when the page is closed or left
 *   - says so, loudly, if this browser cannot save
 *   - lists problems next to the questions they belong to
 *   - offers to reuse details already typed into another form
 *   - warns when the same form is being edited in two tabs
 *
 * It must load before the page's own inline script.
 */
(function () {
  "use strict";

  const pageFile = decodeURIComponent(window.location.pathname.split("/").pop() || "index.html");
  const scriptUrl = document.currentScript ? document.currentScript.src : "";
  const siteUrl = path => scriptUrl ? new URL(`../../${path}`, scriptUrl).href : `../../${path}`;

  let dirty = false;
  let storageBroken = false;

  const escapeHtml = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function whenReady(run) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
  }

  /** The column the questions sit in. Pages nest two <main> elements. */
  function contentColumn() {
    return document.querySelector("main main") || document.querySelector("main") || document.body;
  }

  // ── Saving ────────────────────────────────────────────────────────────────

  function showStorageProblem() {
    if (storageBroken) return;
    storageBroken = true;
    whenReady(() => {
      const alert = document.createElement("div");
      alert.className = "alert alert-danger";
      alert.setAttribute("role", "alert");
      alert.innerHTML = "<strong>Your answers are not being saved.</strong> This browser is blocking storage or has run out of space. Leave private browsing, or free some space, before you type anything else.";
      contentColumn().prepend(alert);
    });
  }

  try {
    const probe = "fillvisa_storage_test";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);

    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      try {
        write.call(this, key, value);
      } catch (err) {
        if (this === window.localStorage) showStorageProblem();
        throw err;
      }
    };
  } catch (err) {
    showStorageProblem();
  }

  function flush() {
    if (!dirty || typeof window.saveFormToLocalStorage !== "function") return;
    try { window.saveFormToLocalStorage(); dirty = false; } catch (err) { /* reported by the storage wrapper */ }
  }

  const markDirty = event => { if (event.target && event.target.id !== "pageSelect") dirty = true; };
  document.addEventListener("input", markDirty, true);
  document.addEventListener("change", markDirty, true);
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

  // The other tab's save would overwrite this one's, or the reverse.
  window.addEventListener("storage", event => {
    if (!event.key || !window.FillvisaVault || document.getElementById("fv-other-tab")) return;
    const found = window.FillvisaVault.classify(event.key);
    if (!found || found.kind !== "answers" || !new RegExp(`/form/${found.form.id}/`).test(window.location.pathname)) return;
    if (typeof window.saveFormToLocalStorage !== "function" || !window.saveFormToLocalStorage.toString().includes(`"${event.key}"`)) return;

    const notice = document.createElement("div");
    notice.id = "fv-other-tab";
    notice.className = "alert alert-warning sticky-top";
    notice.setAttribute("role", "alert");
    notice.innerHTML = "This section was just changed in another tab. Reload to see those changes before you type here. ";
    const reload = document.createElement("button");
    reload.type = "button";
    reload.className = "btn btn-sm btn-warning ms-2";
    reload.textContent = "Reload";
    reload.addEventListener("click", () => { dirty = false; window.location.reload(); });
    notice.append(reload);
    contentColumn().prepend(notice);
  });

  // ── Messages ──────────────────────────────────────────────────────────────

  function submitArea() {
    const button = document.querySelector('[onclick^="submitForm"], [onclick^="validateForm"]');
    return button ? button.closest(".form-section") || button.parentElement : null;
  }

  function clearSummary() {
    document.querySelectorAll("#fv-summary").forEach(node => node.remove());
  }

  function fieldForMessage(message) {
    // `fields` is the page's validation map (a top-level const).
    const map = typeof fields !== "undefined" && Array.isArray(fields) ? fields : [];
    const entry = map.find(item => item.message === message && typeof window.validateFieldById === "function" && window.validateFieldById(item.id)) || map.find(item => item.message === message);
    if (!entry) return null;
    const element = document.getElementById(entry.id) || document.querySelector(`[name="${CSS.escape(entry.id)}"]`);
    if (!element) return null;
    if (element.matches("input, select, textarea, canvas")) return element;
    return element.querySelector("input, select, textarea") || element;
  }

  function goTo(element) {
    element.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    if (!element.matches("input, select, textarea, button, a")) element.tabIndex = -1;
    element.focus({ preventScroll: true });
  }

  function showProblems(messages) {
    clearSummary();
    const unique = Array.from(new Set(messages.map(text => text.trim()).filter(Boolean)));
    const box = document.createElement("div");
    box.id = "fv-summary";
    box.className = "alert alert-danger w-100";
    box.tabIndex = -1;
    box.setAttribute("role", "alert");

    const heading = document.createElement("h3");
    heading.className = "h5";
    heading.textContent = unique.length === 1 ? "1 answer needs attention" : `${unique.length} answers need attention`;
    const list = document.createElement("ul");
    list.className = "mb-0";

    unique.forEach(message => {
      const item = document.createElement("li");
      const target = fieldForMessage(message);
      if (target) {
        const link = document.createElement("a");
        link.href = `#${target.id || ""}`;
        link.className = "alert-link";
        link.textContent = message;
        link.addEventListener("click", event => { event.preventDefault(); goTo(target); });
        item.append(link);
      } else {
        item.textContent = message;
      }
      list.append(item);
    });

    box.append(heading, list);
    const area = submitArea();
    if (area) area.insertAdjacentElement("beforebegin", box);
    else contentColumn().prepend(box);
    goTo(box);

    document.querySelectorAll(".is-invalid").forEach(element => element.setAttribute("aria-invalid", "true"));
    document.querySelectorAll('[aria-invalid="true"]:not(.is-invalid)').forEach(element => element.removeAttribute("aria-invalid"));
  }

  function nextSection() {
    const options = Array.from(document.querySelectorAll("#pageSelect option")).filter(option => option.value && option.value !== "#");
    const index = options.findIndex(option => option.value.split("/").pop() === pageFile);
    return index >= 0 ? options[index + 1] || null : null;
  }

  function showDone() {
    clearSummary();
    document.querySelectorAll("[aria-invalid]").forEach(element => element.removeAttribute("aria-invalid"));
    const area = submitArea();
    const box = document.createElement("div");
    box.id = "fv-summary";
    box.className = "alert alert-success w-100 d-flex flex-wrap gap-3 align-items-center justify-content-between";
    box.setAttribute("role", "status");
    const text = document.createElement("span");
    text.textContent = "This section is complete and saved in this browser.";
    box.append(text);

    const next = nextSection();
    if (next) {
      const link = document.createElement("a");
      link.href = next.value;
      link.className = "btn btn-success btn-sm";
      link.textContent = `Continue to ${next.textContent.replace("✅", "").replace(/\s+/g, " ").trim()}`;
      box.append(link);
    }
    if (area) area.insertAdjacentElement("beforebegin", box);
    else contentColumn().prepend(box);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function toast(message) {
    let region = document.getElementById("fv-notices");
    if (!region) {
      region = document.createElement("div");
      region.id = "fv-notices";
      region.setAttribute("role", "status");
      document.body.append(region);
    }
    const note = document.createElement("div");
    note.className = "fv-notice";
    note.textContent = message;
    region.append(note);
    setTimeout(() => note.remove(), 7000);
  }

  /** Stands in for alert(): never blocks the page, always says where to look. */
  function notify(message) {
    const text = String(message);
    const problems = text.match(/^\s*Please (?:fix|fill)[^\n]*:\s*\n+([\s\S]+)$/);
    if (problems) { showProblems(problems[1].split("\n")); return; }
    if (/validated successfully|marked complete/i.test(text)) { showDone(); return; }
    toast(text.replace(/^[^\p{L}\p{N}]+/u, ""));
  }

  // ── Reusing answers ───────────────────────────────────────────────────────

  function offerReuse() {
    const reuse = window.FillvisaReuse;
    const formId = (window.location.pathname.match(/\/form\/([^/]+)\//) || [])[1];
    if (!reuse || !formId) return;
    const targets = reuse.targetsFor(formId, pageFile);
    if (!targets.length) return;
    const target = targets[0];
    const people = reuse.collectPeople(window.localStorage)
      .filter(person => person.id !== reuse.personId(target))
      .map(person => ({ person, steps: reuse.plan(target, person, document) }))
      .filter(choice => choice.steps.length > 0);
    if (!people.length) return;

    const box = document.createElement("section");
    box.id = "fv-reuse";
    box.className = "alert alert-primary";
    box.setAttribute("aria-label", "Reuse answers from another form");
    box.innerHTML = '<p class="fw-bold mb-1">Already typed these details in another form?</p><p class="mb-2">Pick the person this section is about. Only empty boxes are filled, and you can change anything after.</p><div class="d-flex flex-wrap gap-2"></div>';

    people.forEach(({ person }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-sm btn-primary";
      const name = [person.details.first, person.details.last].filter(Boolean).join(" ");
      button.textContent = `${name} (${person.who === "you" ? person.label : `${person.label} ${person.who}`})`;
      button.addEventListener("click", () => {
        const steps = reuse.plan(target, person, document);
        reuse.apply(steps);
        box.className = "alert alert-success";
        box.setAttribute("role", "status");
        box.innerHTML = `<strong>${steps.length} ${steps.length === 1 ? "answer" : "answers"} copied from the ${escapeHtml(person.label)}.</strong> The filled boxes are outlined. Check each one, because forms sometimes ask for different things.`;
      });
      box.querySelector("div").append(button);
    });

    const heading = contentColumn().querySelector("h2");
    if (heading) heading.insertAdjacentElement("afterend", box);
    else contentColumn().prepend(box);
  }

  function mountSaveNote() {
    if (typeof window.saveFormToLocalStorage !== "function" && !document.getElementById("generatePdfContainer")) return;
    const note = document.createElement("p");
    note.className = "fv-save-note text-body-secondary small";
    note.innerHTML = `Saved only in this browser. <a href="${siteUrl("my-data.html")}">Back up or move your answers</a>`;
    const heading = contentColumn().querySelector("h2");
    if (heading) heading.insertAdjacentElement("afterend", note);
  }

  /** Feedback text is tied to its box so screen readers read them together. */
  function linkFeedback() {
    let count = 0;
    document.querySelectorAll("main .invalid-feedback").forEach(feedback => {
      const group = feedback.parentElement;
      const control = group && group.querySelector("input:not([type=radio]):not([type=checkbox]), select, textarea");
      if (!control || control.getAttribute("aria-describedby")) return;
      if (!feedback.id) { count += 1; feedback.id = `fv-feedback-${count}`; }
      control.setAttribute("aria-describedby", feedback.id);
    });
  }

  window.addEventListener("load", () => {
    linkFeedback();
    mountSaveNote();
    offerReuse();
    dirty = false;
  });

  window.FillvisaUI = { notify, toast, flush, showProblems, showDone };
})();
