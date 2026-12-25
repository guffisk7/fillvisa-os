import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openSite, createPdf } from "./support/browser.mjs";
import { root, pages, PDF_FORMS } from "./support/site.mjs";

let site;
before(async () => { site = await openSite(); });
after(async () => { await site.close(); });

test("every page opens without errors or missing files", async () => {
  const page = await site.newPage();
  await page.route(url => !url.href.startsWith(site.url), route => route.abort());
  const failures = [];
  page.on("response", response => { if (response.status() >= 400) failures.push(`${page.url()}: missing ${response.url()}`); });
  for (const file of pages) {
    page.failures.length = 0;
    await page.goto(`${site.url}/${file}`);
    await page.waitForTimeout(60);
    failures.push(...page.failures.map(message => `${file}: ${message}`));
  }
  assert.deepEqual(failures, []);
});

test("typing and leaving straight away still saves", async () => {
  const page = await site.newPage();
  await page.goto(`${site.url}/form/i-90/info-about-you.html`);
  await page.fill("#family_name", "Okafor");
  await page.goto(`${site.url}/form/i-90/application-type.html`);
  await page.goto(`${site.url}/form/i-90/info-about-you.html`);
  assert.equal(await page.inputValue("#family_name"), "Okafor");
});

test("problems are listed together and lead to the question", async () => {
  const page = await site.newPage();
  await page.goto(`${site.url}/form/i-90/info-about-you.html`);
  await page.getByRole("button", { name: "Check this section" }).click();
  const summary = page.locator("#fv-summary");
  assert.match(await summary.innerText(), /answers need attention/);
  assert.equal(await page.evaluate(() => document.activeElement.id), "fv-summary");
  await summary.getByRole("link", { name: /Family Name/ }).click();
  assert.equal(await page.evaluate(() => document.activeElement.id), "family_name");
  assert.equal(await page.getAttribute("#family_name", "aria-invalid"), "true");
  assert.deepEqual(page.failures, [], "no blocking dialogs");
});

test("details from one form fill only the empty boxes of another", async () => {
  const page = await site.newPage();
  await page.goto(`${site.url}/form/n-400/info-about-you.html`);
  await page.evaluate(() => localStorage.setItem("i765-2", JSON.stringify({ family_name: "Okafor", given_name: "Ada", a_number: "123456789", dob: "1990-02-03", country_of_birth: "Nigeria", sex_female: true })));
  await page.reload();
  await page.fill("#first_name", "Adaeze");
  await page.getByRole("button", { name: "Ada Okafor (I-765)" }).click();
  assert.equal(await page.inputValue("#last_name"), "Okafor");
  assert.equal(await page.inputValue("#first_name"), "Adaeze", "typed answers are kept");
  assert.equal(await page.inputValue("#dob"), "1990-02-03");
  assert.equal(await page.isChecked("#sex_female"), true);
  await page.goto(`${site.url}/form/n-400/bio-info.html`);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("n400-2")).last_name), "Okafor");
});

test("checking a one-page form and previewing at once keeps the preview", async () => {
  const page = await site.newPage();
  await page.goto(`${site.url}/form/g-1145/form.html`);
  await page.fill("#applicant_last_name", "Okafor");
  await page.fill("#applicant_first_name", "Ada");
  await page.fill("#email_address", "ada@ex.org");
  await page.fill("#mobile_number", "2125550199");
  await page.getByRole("button", { name: "Check this section" }).click();
  await page.click("#generatePdfBtn");
  await page.waitForTimeout(1500);
  assert.equal(await page.isVisible("#pdfPreviewSection"), true);
  assert.match(await page.getAttribute("#pdfPreviewFrame", "src"), /^blob:/);
  assert.deepEqual(page.failures, []);
});

test("back up, erase and restore", async () => {
  const page = await site.newPage({ acceptDownloads: true });
  await page.goto(`${site.url}/my-data.html`);
  await page.evaluate(() => { localStorage.setItem("i90-1", JSON.stringify({ family_name: "Okafor" })); localStorage.setItem("i90Valid-1", "true"); });
  await page.reload();
  await page.fill("#fv-backup-password", "long password");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup" }).click()]);
  const file = await download.path();
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /Okafor/);

  await page.getByRole("button", { name: "Erase all saved answers" }).click();
  assert.ok(await page.evaluate(() => localStorage.getItem("i90-1")), "one press is not enough");
  await page.getByRole("button", { name: "Press again to erase" }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("i90-1")), null);

  await page.setInputFiles("#fv-restore-file", { name: "backup.json", mimeType: "application/json", buffer: fs.readFileSync(file) });
  await page.fill("#fv-restore-password", "long password");
  await page.getByRole("button", { name: "Restore backup" }).click();
  await page.getByText("Restored: I-90.").waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("i90-1")).family_name), "Okafor");
  assert.deepEqual(page.failures, []);
});

test("people see when an edition is no longer accepted", async () => {
  const page = await site.newPage();
  await page.goto(`${site.url}/form/i-485/index.html`);
  assert.match(await page.locator("#fv-edition-banner").innerText(), /Do not file the PDF from this page/);
  await page.goto(`${site.url}/form/i-130/index.html`);
  assert.equal(await page.locator("#fv-edition-banner").count(), 0);
  await page.goto(`${site.url}/form/index.html`);
  await page.getByText("Outdated edition, not for filing").first().waitFor();
});

test("the unzipped folder works without a server", async () => {
  const page = await site.newPage();
  await page.goto(pathToFileURL(path.join(root, "form/index.html")).href);
  await page.getByRole("heading", { name: "I-90", exact: true }).waitFor();
  for (const [form, { page: file }] of Object.entries(PDF_FORMS)) {
    await page.goto(pathToFileURL(path.join(root, "form", form, file)).href);
    const pdf = await createPdf(page);
    assert.equal(pdf.failure, null, form);
    assert.ok(pdf.bytes.length > 100000, form);
  }
  await page.goto(pathToFileURL(path.join(root, "index.html")).href);
  await page.evaluate(() => { const link = document.createElement("a"); link.href = "form/"; document.body.append(link); link.click(); });
  await page.waitForURL(/form\/index\.html$/);
});

test("a form opened once keeps working offline", async () => {
  const page = await site.newPage({ serviceWorkers: "allow" });
  await page.goto(`${site.url}/form/i-765/reason.html`);
  await page.evaluate(async () => {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const [name] = await caches.keys();
      const cache = name && await caches.open(name);
      if (navigator.serviceWorker.controller && cache && await cache.match("/form/i-765/fillvisa_i1765_acro.pdf") && await cache.match("/form/i-765/preparer-info.html")) return;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error("The form was never stored for offline use");
  });
  await page.context().setOffline(true);
  await page.goto(`${site.url}/form/i-765/info-about-you.html`);
  await page.fill("#family_name", "Okafor");
  await page.goto(`${site.url}/form/i-765/download.html`);
  const pdf = await createPdf(page);
  assert.equal(pdf.failure, null);
  assert.equal(pdf.values.family_name, "Okafor");
});
