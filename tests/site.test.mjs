import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { root, read, exists, pages, privatePages, PDF_FORMS } from "./support/site.mjs";

const require = createRequire(import.meta.url);
const { PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup } = require("pdf-lib");
const reuse = require("../assets/js/answer-reuse.js");
const editions = require("../assets/js/form-editions.js");
const uncommented = html => html.replace(/<!--[\s\S]*?-->/g, "");

test("every local link, script, style and image exists", () => {
  const broken = [];
  for (const page of pages) {
    const html = uncommented(read(page)).replace(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g, "");
    for (const [, url] of html.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      if (!url || /^(?:[a-z]+:|#|\/\/)/i.test(url)) continue;
      let target = path.posix.normalize(path.posix.join(path.posix.dirname(page), decodeURIComponent(url.split(/[?#]/)[0]) || path.posix.basename(page)));
      if (exists(target) && fs.statSync(path.join(root, target)).isDirectory()) target = path.posix.join(target, "index.html");
      if (!exists(target)) broken.push(`${page} -> ${url}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("no page loads code or styles from another site", () => {
  const remote = [];
  for (const page of pages) for (const [tag] of uncommented(read(page)).matchAll(/<(?:script|link)\b[^>]*(?:src|href)="(?:https?:)?\/\/[^"]*"[^>]*>/g)) {
    if (!/rel="canonical"/.test(tag)) remote.push(`${page}: ${tag}`);
  }
  assert.deepEqual(remote, []);
  assert.doesNotMatch(read("assets/css/theme.min.css"), /@import url\("https?:/);
});

test("pages that hold answers cannot send them anywhere", () => {
  assert.ok(privatePages.length > 80);
  for (const page of privatePages) {
    const policy = read(page).match(/Content-Security-Policy" content="([^"]+)"/)?.[1] || "";
    assert.match(policy, /connect-src 'self';/, page);
    assert.match(policy, /img-src 'self' data: blob:;/, page);
    assert.doesNotMatch(policy, /https?:|\*/, page);
  }
});

test("answers are never written to the developer console", () => {
  for (const page of privatePages) assert.doesNotMatch(read(page), /console\.log\([^;]*(?:formData_?\d*\s*\)|Data_1\b|getFormData)/, page);
});

test("no garbled characters", () => {
  for (const page of pages) assert.doesNotMatch(read(page), /â€|âœ|Ã[^\s\w]|ðŸ|â†/, page);
});

test("every PDF field a page fills exists in that PDF", async () => {
  // Boxes the official I-485 does not have. The engine reports these to the person.
  const known = { "i-485": ["physical_flr", "longterm_exempt_no_2", "preparer_language", "outside_employer_occupation"], "n-400": ["preparer_language"] };
  const aliases = { hair_color_Sandy: "hair_color_Sand" };
  for (const [form, { page, pdf }] of Object.entries(PDF_FORMS)) {
    const doc = await PDFDocument.load(fs.readFileSync(path.join(root, "form", form, pdf)));
    const types = new Map(doc.getForm().getFields().map(field => [field.getName(), field]));
    const code = read(`form/${form}/${page}`).replace(/^\s*\/\/.*$/gm, "");
    const missing = new Set();
    for (const [, kind, name] of code.matchAll(/(?:form\.get|set)(TextField|CheckBox|CheckBoxField|RadioGroup)\(\s*"([^"]+)"/g)) {
      if (name.startsWith("meta_")) continue;
      const field = types.get(name) || types.get(aliases[name]);
      if (!field) { missing.add(name); continue; }
      const type = kind.startsWith("Text") ? PDFTextField : kind.startsWith("Check") ? PDFCheckBox : PDFRadioGroup;
      assert.ok(field instanceof type, `${form}: ${name} is not a ${kind}`);
    }
    assert.deepEqual([...missing].sort(), (known[form] || []).sort(), form);
  }
});

test("reuse only points at boxes that exist", () => {
  for (const entry of reuse.PEOPLE) {
    const html = read(`form/${entry.form}/${entry.page}`);
    assert.ok(html.includes(`"${entry.key}"`), `${entry.form}/${entry.page} saves to ${entry.key}`);
    for (const [detail, id] of Object.entries(entry.map)) {
      if (!id) continue;
      for (const name of detail === "unit" ? ["apt", "ste", "flr"].map(unit => id + unit) : [id]) assert.match(html, new RegExp(`\\bid="${name}"`), `${entry.form}/${entry.page} #${name}`);
    }
  }
});

test("every PDF form has edition data, and every page of it shows the notice", () => {
  assert.deepEqual(Object.keys(editions.EDITIONS).sort(), Object.keys(PDF_FORMS).sort());
  for (const page of pages.filter(name => /^form\/[^/]+\//.test(name))) assert.ok(read(page).includes("form-editions.js"), page);
});
