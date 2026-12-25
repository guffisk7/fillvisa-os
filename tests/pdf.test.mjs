/**
 * The most important tests here. They answer every question on every page the
 * way a person would, create the official PDF, and check that what was typed
 * is what got printed: nothing missing, nothing in the wrong box.
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { openSite, answerEverything, visibleAnswers, createPdf, PDFLib } from "./support/browser.mjs";
import { PDF_FORMS, questionPages } from "./support/site.mjs";

let site;
before(async () => { site = await openSite(); });
after(async () => { await site.close(); });

const plain = value => String(value).replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const asPrinted = value => { const date = String(value).match(/^(\d{4})-(\d\d)-(\d\d)$/); return date ? `${date[2]}/${date[3]}/${date[1]}` : String(value); };

/** Two I-130 pages use the same ids; Part 5 prints to boxes with a prefix. */
const boxFor = (form, page, id) => form === "i-130" && page === "other-info.html" && /^other_(last|first|middle)name$/.test(id) ? `pt5_${id}` : id;
const COLOR_BOX = { "Bald (No hair)": ["Bald"], Sandy: ["Sandy", "Sand"] };
/** Ticked automatically when interpreter or preparer details are given. */
const IMPLIED = new Set(["interpreter_help", "preparer_request"]);

function compare(form, answers, pdf) {
  const problems = [];
  const printed = Object.entries(pdf.values).filter(([, value]) => typeof value === "string").map(([, value]) => plain(value));
  printed.push(...pdf.report.attached.map(entry => plain(entry.text)));
  const reported = new Set(pdf.report.issues.map(issue => issue.field));

  for (const [page, { saved, visible }] of Object.entries(answers)) {
    for (const [id, value] of Object.entries(visible)) {
      const box = boxFor(form, page, id);
      const where = `${page} #${id} = ${JSON.stringify(value)}`;
      if (reported.has(id) || reported.has(box)) continue;
      if (value === true) {
        if (box in pdf.values && !pdf.values[box]) problems.push(`not ticked: ${where}`);
      } else if (id === "eye_color" || id === "hair_color") {
        if (!(COLOR_BOX[value] || [value]).some(name => pdf.values[`${id}_${name}`] === true)) problems.push(`not ticked: ${where}`);
      } else if (typeof pdf.values[box] === "boolean") {
        if (pdf.values[box] !== (value === "yes")) problems.push(`wrong tick: ${where}`);
      } else if (box in pdf.values) {
        if (plain(pdf.values[box]) !== plain(asPrinted(value))) problems.push(`prints ${JSON.stringify(pdf.values[box])}: ${where}`);
      } else if (!printed.some(text => text.includes(plain(asPrinted(value))))) problems.push(`never printed: ${where}`);
    }
    for (const [id, value] of Object.entries(saved)) if (value === false && pdf.values[id] === true && !IMPLIED.has(id)) problems.push(`ticked by mistake: ${page} #${id}`);
  }
  return problems;
}

for (const [form, { page: pdfPage }] of Object.entries(PDF_FORMS)) {
  for (const variant of [0, 1, 2, 3]) {
    test(`${form}: every answer survives a reload and reaches the right box (variant ${variant})`, async () => {
      const page = await site.newPage();
      const answers = {};
      for (const file of questionPages(form)) {
        await page.goto(`${site.url}/form/${form}/${file}`);
        await page.evaluate(answerEverything, variant);
        const visible = await page.evaluate(visibleAnswers);
        const saved = await page.evaluate(() => { saveFormToLocalStorage(); return getFormData(); });
        await page.reload();
        const restored = await page.evaluate(() => getFormData());
        const lost = Object.keys(visible).filter(id => JSON.stringify(restored[id]) !== JSON.stringify(visible[id]));
        assert.deepEqual(lost, [], `${file}: answers lost on reload`);
        answers[file] = { saved, visible };
      }
      await page.goto(`${site.url}/form/${form}/${pdfPage}`);
      const pdf = await createPdf(page);
      assert.equal(pdf.failure, null);
      assert.deepEqual(compare(form, answers, pdf), []);
      assert.ok(!Object.keys(pdf.values).some(name => name.startsWith("meta_")) || form === "i-130", "no hidden copy of the answers");
      assert.deepEqual(page.failures, []);
      assert.deepEqual(page.outside, []);
      await page.context().close();
    });
  }
}

async function pdfWith(form, saved) {
  const page = await site.newPage();
  await page.goto(`${site.url}/form/${form}/${PDF_FORMS[form].page}`);
  await page.evaluate(data => Object.entries(data).forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value))), saved);
  await page.reload();
  const pdf = await createPdf(page);
  await page.context().close();
  return pdf;
}

test("names in any alphabet create a PDF and keep their real letters", async () => {
  const pdf = await pdfWith("i-765", { "i765-2": { family_name: "Wałęsa-Şahinoğlu", given_name: "Nguyễn Thị", middle_name: "محمد", mailing_city: "北京", country_of_birth: "Côte d’Ivoire" } });
  assert.equal(pdf.failure, null);
  assert.equal(pdf.values.family_name, "Wałęsa-Şahinoğlu");
  assert.equal(pdf.values.given_name, "Nguyễn Thị");
  assert.equal(pdf.values.middle_name, "محمد");
  assert.equal(pdf.values.mailing_city, "北京");
  assert.equal(pdf.values.country_of_birth, "Côte d’Ivoire");
});

test("I-90: a different home country is not replaced by the mailing country", async () => {
  const pdf = await pdfWith("i-90", { "i90-1": { mailing_country: "Canada", physical_mailing_same_no: true, physical_country: "Mexico" } });
  assert.equal(pdf.values.physical_country, "Mexico");
});

test("I-90: reasons 2.h.1 and 3.e reach the form", async () => {
  const commuter = await pdfWith("i-90", { "i90-2": { status_lpr: true, reason_2h1: true, reason_2h1_a_city: "Buffalo, NY" } });
  assert.equal(commuter.values.reason_2h1, true);
  assert.equal(commuter.values.reason_2h1_a_city, "Buffalo, NY");
  const older = await pdfWith("i-90", { "i90-2": { status_lpr: true, reason_2h1_a: true, reason_2h1_a_city: "Buffalo, NY" } });
  assert.equal(older.values.reason_2h1, true);
  const conditional = await pdfWith("i-90", { "i90-2": { status_conditional: true, reason_3e: true } });
  assert.equal(conditional.values.reason_3e, true);
});

test("N-400: a 12-digit USCIS account number and sandy hair do not break the form", async () => {
  const pdf = await pdfWith("n-400", { "n400-2": { uscis_number: "123456789012", last_name: "Doe" }, "n400-3": { hair_color: "Sandy" } });
  assert.equal(pdf.failure, null);
  assert.equal(pdf.values.uscis_number, "123456789012");
  assert.equal(pdf.values.hair_color_Sand, true);
});

test("N-400: an unselected Yes/No box stays empty and a selected one is crossed", async () => {
  const pdf = await pdfWith("n-400", { "n400-2": { sex_female: true } });
  const doc = await PDFLib.PDFDocument.load(pdf.bytes);
  const drawn = name => {
    const widget = doc.getForm().getRadioGroup(name).acroField.getWidgets()[0];
    return Buffer.from(PDFLib.decodePDFRawStream(widget.getAppearances().normal.lookup(widget.getAppearanceState())).decode()).toString().trim();
  };
  assert.equal(drawn("sex_male"), "");
  assert.match(drawn("sex_female"), /\bS$|\bS\s/);
});

test("punctuation in numbers is removed, and numbers that cannot fit are reported", async () => {
  const pdf = await pdfWith("i-90", { "i90-1": { a_number: "A-123 456 789", social_security: "123-45-6789", uscis_online: "12345678901234" } });
  assert.equal(pdf.values.a_number, "123456789");
  assert.equal(pdf.values.social_security, "123456789");
  assert.equal(pdf.values.uscis_online, "");
  assert.deepEqual(pdf.report.issues.map(issue => [issue.type, issue.field]), [["too-long", "uscis_online"]]);
});

test("a long explanation continues on a sheet without losing a word", async () => {
  const story = Array.from({ length: 700 }, (_, index) => `word${index}`).join(" ");
  const pdf = await pdfWith("i-90", { "i90-1": { family_name: "Doe", given_name: "Ana" }, "i90-3": { removal_yes: true, removal_explain_text: story } });
  const shown = pdf.values.additional_info_description_1.replace("(continued on attached sheet)", "");
  assert.equal(`${shown} ${pdf.report.attached.map(entry => entry.text).join(" ")}`.split(/\s+/).filter(Boolean).join(" "), story);
  assert.equal(pdf.pageCount, 7 + pdf.report.sheetCount);
  assert.ok(pdf.report.sheetCount >= 1);
});

test("the I-864 no longer prints raw data across page one", async () => {
  const pdf = await pdfWith("i-864", { "i864-2": { sponsor_last_name: "Doe", sponsor_ssn: "123456789" } });
  assert.equal(pdf.failure, null);
  assert.ok(!("meta_formdata" in pdf.values));
});

test("rejected editions are stamped, current ones are not", async () => {
  assert.equal((await pdfWith("i-485", {})).report.edition.state, "rejected");
  assert.equal((await pdfWith("i-130", {})).report.edition.state, "accepted");
});
