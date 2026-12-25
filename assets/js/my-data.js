/** my-data.js - the page where people back up, restore and erase answers. */
(function () {
  "use strict";

  const vault = window.FillvisaVault;
  const EMBED_KEY = "fillvisa_embed_answers";
  const byId = id => document.getElementById(id);

  function say(kind, text) {
    const box = document.createElement("div");
    box.className = `alert alert-${kind}`;
    box.textContent = text;
    byId("fv-message").replaceChildren(box);
    box.scrollIntoView({ block: "center" });
  }

  function save(text, fileName) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function render() {
    const saved = vault.summary(localStorage);
    const holder = byId("fv-saved");
    byId("fv-erase-all").disabled = saved.length === 0;
    byId("fv-backup-form").querySelector("button").disabled = saved.length === 0;

    const last = localStorage.getItem(vault.LAST_BACKUP_KEY);
    byId("fv-last-backup").textContent = last ? `Last backup: ${new Date(last).toLocaleString()}` : "No backup made in this browser yet";

    if (!saved.length) {
      const empty = document.createElement("p");
      empty.textContent = "No answers are saved in this browser. Restore a backup below, or start a form.";
      holder.replaceChildren(empty);
      return;
    }

    const table = document.createElement("table");
    table.className = "table fv-data-table";
    table.innerHTML = '<thead><tr><th scope="col">Form</th><th scope="col">Sections started</th><th scope="col">Sections complete</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead><tbody></tbody>';
    saved.forEach(form => {
      const row = table.tBodies[0].insertRow();
      const name = document.createElement("th");
      name.scope = "row";
      const link = document.createElement("a");
      link.href = `form/${form.id}/index.html`;
      link.textContent = form.label;
      name.append(link);
      row.append(name);
      row.insertCell().textContent = form.parts;
      row.insertCell().textContent = form.complete;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-sm btn-outline-danger";
      button.textContent = "Erase";
      button.setAttribute("aria-label", `Erase ${form.label} answers`);
      confirmErase(button, () => { vault.erase(localStorage, form.id); say("success", `Your ${form.label} answers were erased from this browser.`); });
      row.insertCell().append(button);
    });
    holder.replaceChildren(table);
  }

  /** Two presses to erase, so one slip cannot lose hours of work. */
  function confirmErase(button, run) {
    const label = button.textContent;
    let armed = null;
    button.addEventListener("click", () => {
      if (!armed) {
        button.textContent = "Press again to erase";
        armed = setTimeout(() => { armed = null; button.textContent = label; }, 5000);
        return;
      }
      clearTimeout(armed);
      armed = null;
      button.textContent = label;
      run();
      render();
    });
  }

  byId("fv-backup-form").addEventListener("submit", async event => {
    event.preventDefault();
    const password = byId("fv-backup-password").value;
    try {
      const text = await vault.createBackup(localStorage, password);
      save(text, `fillvisa-backup-${new Date().toISOString().slice(0, 10)}.json`);
      localStorage.setItem(vault.LAST_BACKUP_KEY, new Date().toISOString());
      byId("fv-backup-password").value = "";
      render();
      say("success", password ? "Backup downloaded. You need its password to open it." : "Backup downloaded without a password. Anyone who has the file can read it.");
    } catch (err) {
      say("danger", err.message);
    }
  });

  byId("fv-restore-file").addEventListener("change", async event => {
    const file = event.target.files[0];
    const row = byId("fv-restore-password-row");
    row.hidden = true;
    if (!file) return;
    try { row.hidden = !vault.parseBackup(await file.text()).encrypted; } catch (err) { say("danger", err.message); }
  });

  byId("fv-restore-form").addEventListener("submit", async event => {
    event.preventDefault();
    const file = byId("fv-restore-file").files[0];
    if (!file) return;
    try {
      const backup = await vault.readBackup(await file.text(), byId("fv-restore-password").value);
      const restored = vault.applyBackup(localStorage, backup.data);
      const labels = restored.map(id => vault.FORMS.find(form => form.id === id).label).join(", ");
      event.target.reset();
      byId("fv-restore-password-row").hidden = true;
      render();
      say("success", `Restored: ${labels}.`);
    } catch (err) {
      say("danger", err.message);
    }
  });

  confirmErase(byId("fv-erase-all"), () => {
    vault.erase(localStorage);
    localStorage.removeItem(vault.LAST_BACKUP_KEY);
    say("success", "All saved answers were erased from this browser.");
  });

  byId("fv-embed").checked = localStorage.getItem(EMBED_KEY) === "true";
  byId("fv-embed").addEventListener("change", event => {
    if (event.target.checked) localStorage.setItem(EMBED_KEY, "true");
    else localStorage.removeItem(EMBED_KEY);
  });

  render();
})();
