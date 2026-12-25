import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const editions = require("../assets/js/form-editions.js");
const vault = require("../assets/js/data-vault.js");
const reuse = require("../assets/js/answer-reuse.js");

/** Behaves like localStorage: keys are own properties, methods are not. */
function storage(initial = {}) {
  const store = Object.create({
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; }
  });
  return Object.assign(store, initial);
}

const on = date => new Date(`${date}T12:00:00-05:00`);

test("an edition is rejected from the exact day USCIS names", () => {
  assert.equal(editions.status("n-400", on("2027-01-18")).state, "expiring");
  assert.equal(editions.status("n-400", on("2027-01-18")).daysLeft, 1);
  assert.equal(editions.status("n-400", on("2027-01-19")).state, "rejected");
  assert.equal(editions.status("i-485", on("2026-09-17")).state, "expiring");
  assert.equal(editions.status("i-485", on("2026-09-18")).state, "rejected");
  assert.equal(editions.status("i-864", on("2026-10-01")).state, "rejected");
});

test("the day changes at midnight Eastern, not in the visitor's time zone", () => {
  assert.equal(editions.status("n-400", new Date("2027-01-19T04:59:00Z")).state, "expiring");
  assert.equal(editions.status("n-400", new Date("2027-01-19T05:01:00Z")).state, "rejected");
});

test("old edition data asks people to check for themselves", () => {
  assert.equal(editions.status("i-90", on("2026-12-26")).state, "accepted");
  assert.equal(editions.status("i-90", on("2027-06-01")).state, "unverified");
  assert.match(editions.message(editions.status("i-90", on("2027-06-01"))), /uscis\.gov\/i-90/);
});

test("storage keys map to the right form and nothing else", () => {
  assert.equal(vault.classify("i485-9a").form.id, "i-485");
  assert.equal(vault.classify("i485Valid-9a").kind, "status");
  assert.equal(vault.classify("formData-13").form.id, "usa-ds160");
  assert.equal(vault.classify("g1145").form.id, "g-1145");
  for (const key of ["theme", "fillvisa_last_backup", "i4850", "formDataX", "i90-", "constructor"]) assert.equal(vault.classify(key), null, key);
});

const saved = () => storage({
  "i765-2": JSON.stringify({ family_name: "Nguyễn", given_name: "Thị", a_number: "123456789", dob: "1990-02-03", mailing_street: "1 Main St", mailing_ste: true, sex_female: true }),
  "i765Valid-2": "true",
  "g1145": JSON.stringify({ applicant_last_name: "", email_address: "" }),
  theme: "dark"
});

test("a backup restores exactly what was saved", async () => {
  const text = await vault.createBackup(saved());
  const target = storage({ "i765-3": JSON.stringify({ applicant_email: "old@ex.org" }), "i90-1": JSON.stringify({ family_name: "Kept" }), theme: "light" });
  const backup = await vault.readBackup(text);
  assert.deepEqual(vault.applyBackup(target, backup.data).sort(), ["g-1145", "i-765"]);
  assert.equal(JSON.parse(target["i765-2"]).family_name, "Nguyễn");
  assert.equal(target["i765Valid-2"], "true");
  assert.equal(target["i765-3"], undefined, "a restored form is replaced, not mixed with old answers");
  assert.equal(JSON.parse(target["i90-1"]).family_name, "Kept");
  assert.equal(target.theme, "light");
});

test("a protected backup hides the answers and needs its password", async () => {
  const text = await vault.createBackup(saved(), "correct horse");
  assert.doesNotMatch(text, /Nguy|123456789|i765/);
  await assert.rejects(vault.readBackup(text), /password/i);
  await assert.rejects(vault.readBackup(text, "wrong"), /does not open/);
  assert.equal(JSON.parse((await vault.readBackup(text, "correct horse")).data["i765-2"]).dob, "1990-02-03");
});

test("a restored file cannot plant anything but answers", async () => {
  const wrap = data => JSON.stringify({ kind: "fillvisa-backup", version: 1, encrypted: false, data });
  const result = await vault.readBackup(wrap({ "i90-1": '{"family_name":"A"}', theme: "x", "i90-2": "not json", "i90-3": "[1]", "i90Valid-1": "maybe", __proto__x: "1" }));
  assert.deepEqual(Object.keys(result.data), ["i90-1"]);
  await assert.rejects(vault.readBackup(wrap({ theme: "x" })), /no saved answers/);
  await assert.rejects(vault.readBackup("{}"), /not a Fillvisa backup/);
  await assert.rejects(vault.readBackup("%PDF"), /not a Fillvisa backup/);
});

test("a restore that runs out of space leaves everything as it was", async () => {
  const target = storage({ "i90-1": '{"family_name":"Original"}' });
  const write = target.setItem;
  let full = true;
  Object.defineProperty(target, "setItem", { enumerable: false, value(key, value) { if (full && value.includes("New")) { full = false; throw new Error("QuotaExceededError"); } write.call(this, key, value); } });
  assert.throws(() => vault.applyBackup(target, { "i90-1": '{"family_name":"New"}' }), /nothing was changed/);
  assert.equal(target["i90-1"], '{"family_name":"Original"}');
});

test("erasing one form leaves the others", () => {
  const store = saved();
  vault.erase(store, "i-765");
  assert.deepEqual(Object.keys(store).sort(), ["g1145", "theme"]);
});

test("people are gathered across the parts of a form, and blanks are ignored", () => {
  const people = reuse.collectPeople(saved());
  assert.equal(people.length, 1);
  assert.deepEqual(people[0].details, { last: "Nguyễn", first: "Thị", aNumber: "123456789", dob: "1990-02-03", street: "1 Main St", unit: "ste", sex: "sexFemale" });
});
