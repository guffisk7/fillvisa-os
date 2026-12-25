/**
 * data-vault.js - lists, backs up, restores and erases the answers this site
 * keeps in the browser. Nothing here talks to a network.
 */
(function (root) {
  "use strict";

  const FORMS = [
    { id: "usa-ds160", label: "DS-160", prefix: "formData", valid: "formValid" },
    { id: "ar-11", label: "AR-11", prefix: "ar11", valid: "ar11Valid" },
    { id: "g-1145", label: "G-1145", prefix: "g1145", valid: "g1145Valid" },
    { id: "i-90", label: "I-90", prefix: "i90", valid: "i90Valid" },
    { id: "i-130", label: "I-130", prefix: "i130", valid: "i130Valid" },
    { id: "i-485", label: "I-485", prefix: "i485", valid: "i485Valid" },
    { id: "i-765", label: "I-765", prefix: "i765", valid: "i765Valid" },
    { id: "i-864", label: "I-864", prefix: "i864", valid: "i864Valid" },
    { id: "n-400", label: "N-400", prefix: "n400", valid: "n400Valid" }
  ];

  const BACKUP_KIND = "fillvisa-backup";
  const LAST_BACKUP_KEY = "fillvisa_last_backup";
  const PBKDF2_ROUNDS = 600000;
  const PART = /^-\d{1,2}[a-z]?$/;

  /** Which form a storage key belongs to, or null if it is not an answer. */
  function classify(key) {
    for (const form of FORMS) {
      if (key === form.prefix || (key.startsWith(form.prefix) && PART.test(key.slice(form.prefix.length)))) return { form, kind: "answers" };
      if (key === form.valid || (key.startsWith(form.valid) && PART.test(key.slice(form.valid.length)))) return { form, kind: "status" };
      if (key === `${form.prefix}Submitted`) return { form, kind: "status" };
    }
    return null;
  }

  function hasAnswers(raw) {
    try {
      return Object.values(JSON.parse(raw) || {}).some(value => Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim() !== "" : value === true);
    } catch (err) {
      return false;
    }
  }

  function answerKeys(storage, formId) {
    return Object.keys(storage).filter(key => {
      const found = classify(key);
      return found && (!formId || found.form.id === formId);
    });
  }

  function summary(storage) {
    return FORMS.map(form => {
      const keys = answerKeys(storage, form.id);
      return {
        ...form,
        parts: keys.filter(key => classify(key).kind === "answers" && hasAnswers(storage.getItem(key))).length,
        complete: keys.filter(key => classify(key).kind === "status" && storage.getItem(key) === "true").length
      };
    }).filter(form => form.parts > 0);
  }

  function erase(storage, formId) {
    const keys = answerKeys(storage, formId);
    keys.forEach(key => storage.removeItem(key));
    return keys.length;
  }

  // ── Encryption (AES-256-GCM, key from PBKDF2-SHA-256) ─────────────────────

  const toBase64 = bytes => { let text = ""; bytes.forEach(byte => { text += String.fromCharCode(byte); }); return btoa(text); };
  const fromBase64 = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));

  async function deriveKey(password, salt, rounds) {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function createBackup(storage, password) {
    const data = {};
    answerKeys(storage).forEach(key => { data[key] = storage.getItem(key); });
    const backup = { kind: BACKUP_KIND, version: 1, createdAt: new Date().toISOString() };
    if (!password) return JSON.stringify({ ...backup, encrypted: false, data }, null, 2);

    if (!root.crypto || !root.crypto.subtle) throw new Error("This browser can only make password-protected backups on https:// or localhost.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, PBKDF2_ROUNDS);
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data)));
    return JSON.stringify({ ...backup, encrypted: true, rounds: PBKDF2_ROUNDS, salt: toBase64(salt), iv: toBase64(iv), payload: toBase64(new Uint8Array(cipher)) }, null, 2);
  }

  function parseBackup(text) {
    let backup;
    try { backup = JSON.parse(text); } catch (err) { throw new Error("This is not a Fillvisa backup file."); }
    if (!backup || backup.kind !== BACKUP_KIND) throw new Error("This is not a Fillvisa backup file.");
    if (backup.version !== 1) throw new Error("This backup was made by a newer version of Fillvisa OS. Update first, then restore it.");
    return backup;
  }

  async function readBackup(text, password) {
    const backup = parseBackup(text);
    let data = backup.data;

    if (backup.encrypted) {
      if (!password) throw new Error("This backup is protected. Enter its password.");
      const rounds = Number(backup.rounds);
      if (!(rounds >= 1000 && rounds <= 5000000)) throw new Error("This backup file is damaged.");
      try {
        const key = await deriveKey(password, fromBase64(backup.salt), rounds);
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(backup.iv) }, key, fromBase64(backup.payload));
        data = JSON.parse(new TextDecoder().decode(plain));
      } catch (err) {
        throw new Error("That password does not open this backup, or the file is damaged.");
      }
    }

    // Only known answer keys holding valid data are accepted from a file.
    const clean = {};
    Object.entries(data || {}).forEach(([key, value]) => {
      const found = classify(key);
      if (!found || typeof value !== "string") return;
      if (found.kind === "status") { if (value === "true" || value === "false") clean[key] = value; return; }
      try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) clean[key] = value;
      } catch (err) { /* skip a damaged part */ }
    });
    if (!Object.keys(clean).length) throw new Error("There are no saved answers in this file.");
    return { createdAt: backup.createdAt, data: clean };
  }

  /** Forms in the backup replace the same forms here. Others are untouched. */
  function applyBackup(storage, data) {
    const formIds = new Set(Object.keys(data).map(key => classify(key).form.id));
    const previous = {};
    formIds.forEach(id => answerKeys(storage, id).forEach(key => { previous[key] = storage.getItem(key); }));
    try {
      formIds.forEach(id => erase(storage, id));
      Object.entries(data).forEach(([key, value]) => storage.setItem(key, value));
    } catch (err) {
      formIds.forEach(id => erase(storage, id));
      Object.entries(previous).forEach(([key, value]) => storage.setItem(key, value));
      throw new Error("This browser ran out of space, so nothing was changed.");
    }
    return Array.from(formIds);
  }

  const api = { FORMS, LAST_BACKUP_KEY, classify, summary, answerKeys, erase, createBackup, parseBackup, readBackup, applyBackup };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FillvisaVault = api;
})(typeof window !== "undefined" ? window : globalThis);
