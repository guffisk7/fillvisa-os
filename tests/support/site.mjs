import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const read = file => fs.readFileSync(path.join(root, file), "utf8");
export const exists = file => fs.existsSync(path.join(root, file));

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const relative = path.posix.join(dir, entry.name);
    return entry.isDirectory() ? walk(relative) : [relative];
  });
}

export const pages = [
  ...fs.readdirSync(root).filter(name => name.endsWith(".html")),
  ...walk("form").filter(name => name.endsWith(".html")),
  ...walk("demo").filter(name => name.endsWith(".html"))
];

/** Pages that can read someone's answers. */
export const privatePages = pages.filter(page => (/^form\/[^/]+\/.+\.html$/.test(page) && !page.endsWith("/index.html")) || page === "demo/index.html" || page === "my-data.html");

export const PDF_FORMS = {
  "ar-11": { page: "form.html", pdf: "fillvisa_ar11_acro.pdf" },
  "g-1145": { page: "form.html", pdf: "fillvisa_g1145_acro.pdf" },
  "i-90": { page: "download.html", pdf: "fillvisa_i90_acro.pdf" },
  "i-130": { page: "download.html", pdf: "fillvisa_i-130_acro.pdf" },
  "i-485": { page: "download.html", pdf: "fillvisa_i-485-acro.pdf" },
  "i-765": { page: "download.html", pdf: "fillvisa_i1765_acro.pdf" },
  "i-864": { page: "download.html", pdf: "fillvisa_i864_acro.pdf" },
  "n-400": { page: "download.html", pdf: "fillvisa_n-400-acro.pdf" }
};

/** The pages of a form that ask questions. */
export const questionPages = form => pages
  .filter(page => page.startsWith(`form/${form}/`) && /function getFormData\b/.test(read(page)) && !page.endsWith("/template.html"))
  .map(page => path.posix.basename(page));
