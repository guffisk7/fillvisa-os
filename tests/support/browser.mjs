import { createRequire } from "node:module";
import { serve } from "../../tools/serve.mjs";

const require = createRequire(import.meta.url);
export const { chromium } = require("playwright");
export const PDFLib = require("pdf-lib");

export async function openSite() {
  const site = await serve();
  const browser = await chromium.launch();
  return {
    url: site.url,
    browser,
    async newPage(options = {}) {
      const context = await browser.newContext({ serviceWorkers: "block", ...options });
      const page = await context.newPage();
      page.outside = [];
      page.failures = [];
      page.on("request", request => { const url = request.url(); if (/^https?:/.test(url) && !url.startsWith(site.url)) page.outside.push(url); });
      page.on("pageerror", error => page.failures.push(error.message));
      page.on("dialog", dialog => { page.failures.push(`dialog: ${dialog.message()}`); dialog.dismiss(); });
      return page;
    },
    async close() { await browser.close(); await site.close(); }
  };
}

/**
 * Answers every question on the page with unique, valid values. Runs inside
 * the browser. `variant` rotates radio buttons, menus and checkboxes so that
 * different branches of the form open up.
 */
export function answerEverything(variant) {
  const words = ["Quartz", "Bexley", "Mirov", "Tandem", "Oakum", "Velda", "Yarrow", "Junip", "Corvin", "Delph"];
  const controls = [...document.querySelectorAll("input, select, textarea")].filter(el => el.id !== "pageSelect" && !el.closest("header, footer, nav"));
  const changed = el => { el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  let n = 0;

  const groups = {};
  controls.filter(el => el.type === "radio").forEach(el => { (groups[el.name] ??= []).push(el); });
  Object.values(groups).forEach(group => { const pick = group[variant % group.length]; pick.checked = true; changed(pick); });

  controls.filter(el => el.type === "checkbox").forEach((el, index) => {
    const unit = el.id.match(/_(apt|ste|flr)$/);
    const want = unit ? ["apt", "ste", "flr"][variant % 3] === unit[1] : (index + variant) % 3 === 0;
    if (el.checked !== want) { el.checked = want; changed(el); }
  });
  controls.filter(el => el.tagName === "SELECT").forEach(el => {
    const options = [...el.options].filter(option => option.value);
    if (!options.length) return;
    n += 1;
    el.value = options[(variant * 7 + n) % options.length].value;
    changed(el);
  });

  const rules = typeof fields !== "undefined" ? fields : [];
  controls.forEach(el => {
    if (["radio", "checkbox", "hidden", "file", "button", "submit"].includes(el.type) || el.tagName === "SELECT" || el.readOnly || el.disabled) return;
    n += 1;
    const max = el.maxLength > 0 ? el.maxLength : 99;
    const serial = String(100000000000 + n * 7919 + variant);
    const rule = rules.find(item => item.id === el.id);
    const valid = value => { try { return !rule?.validate || Boolean(rule.validate(value)); } catch { return true; } };
    let value;
    if (el.type === "date") value = `${1950 + (n % 60)}-${String(1 + (n * 5) % 12).padStart(2, "0")}-${String(1 + (n * 7) % 28).padStart(2, "0")}`;
    else if (el.type === "email") value = `u${n}v${variant}@ex.org`;
    else if (el.type === "number") value = String((+el.min || 0) + n % Math.max(1, Math.min(9, (+el.max || 99) - (+el.min || 0))));
    else if (/zip|postal/i.test(el.id)) value = serial.slice(-5);
    else if (/a_?number|anumber|ssn|social/i.test(el.id)) value = serial.slice(-9);
    else if (/phone|mobile|uscis|income|asset|i94|number/i.test(el.id) || el.inputMode === "numeric") value = serial.slice(-Math.min(max, 10));
    else value = (words[n % 10] + n.toString(36)).slice(0, max);
    if (!valid(value)) {
      const choices = [9, 10, 12, 13, 5, 3, 2, 1].map(size => serial.slice(-size)).concat(`A${serial.slice(-9)}`, serial.slice(-9).replace(/(...)(..)(....)/, "$1-$2-$3"), `ABC${serial.slice(-10)}`, words[n % 10], String(1990 + n % 30), "NY");
      value = choices.find(choice => choice.length <= max && valid(choice)) || value;
    }
    el.value = value;
    changed(el);
  });
}

/** What someone looking at the page would say they answered. */
export function visibleAnswers() {
  const saved = getFormData();
  return Object.fromEntries(Object.entries(saved).filter(([id, value]) => {
    if (value === "" || value === false || value == null || Array.isArray(value)) return false;
    const el = document.getElementById(id);
    return el && !el.disabled && !el.readOnly && (el.offsetParent || (/^(radio|checkbox)$/.test(el.type) && el.parentElement?.offsetParent));
  }));
}

/** Creates the PDF exactly as the page does and reads back what is on it. */
export async function createPdf(page) {
  const result = await page.evaluate(async () => {
    let failure = null;
    const values = {};
    window.catchError = error => { failure = error.message; };
    window.catchStart = () => {};
    const flatten = PDFLib.PDFForm.prototype.flatten;
    const save = PDFLib.PDFDocument.prototype.save;
    const readFields = form => form.getFields().forEach(field => {
      values[field.getName()] = field instanceof PDFLib.PDFTextField ? field.getText() || "" : field instanceof PDFLib.PDFCheckBox ? field.isChecked() : field.getSelected?.() || null;
    });
    let bytes = null;
    PDFLib.PDFForm.prototype.flatten = function (...args) { readFields(this); return flatten.apply(this, args); };
    PDFLib.PDFDocument.prototype.save = async function (...args) { bytes = await save.apply(this, args); return bytes; };
    await fillForm();
    PDFLib.PDFForm.prototype.flatten = flatten;
    PDFLib.PDFDocument.prototype.save = save;
    let text = "";
    if (bytes) for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { failure, values, base64: btoa(text), report: FillvisaPdf.lastReport };
  });
  const bytes = Buffer.from(result.base64, "base64");
  if (bytes.length) {
    const doc = await PDFLib.PDFDocument.load(bytes);
    result.pageCount = doc.getPageCount();
    if (!Object.keys(result.values).length) doc.getForm().getFields().forEach(field => {
      result.values[field.getName()] = field instanceof PDFLib.PDFTextField ? field.getText() || "" : field instanceof PDFLib.PDFCheckBox ? field.isChecked() : field.getSelected?.() || null;
    });
  }
  result.bytes = bytes;
  return result;
}
