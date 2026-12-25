/**
 * pdf-engine.js - the one place where answers become an official PDF.
 *
 * Every form page fills its PDF through this file. It exists because a form
 * that is silently wrong is worse than no form at all, so the rules are:
 *
 *   - One bad answer never stops the whole PDF from being created.
 *   - No answer is ever dropped, cut off or altered without telling the person.
 *   - Explanations that do not fit go on a signed continuation sheet, which is
 *     what the USCIS instructions ask for.
 *   - Names in any writing system print correctly.
 *
 * Usage inside a page:
 *
 *   const bytes = await FillvisaPdf.loadTemplate("fillvisa_i90_acro.pdf");
 *   const pdfDoc = await PDFLib.PDFDocument.load(bytes);
 *   const form = await FillvisaPdf.wrapForm(pdfDoc, "i-90");
 *   form.getTextField("family_name").setText("Nguyen");
 *   form.addInfo("3", "3", "4", "Explanation...");
 *   const pdfBytes = await FillvisaPdf.finish(pdfDoc, form);
 */
(function () {
  "use strict";

  const MIN_LINE_SIZE = 5;
  const MIN_PARAGRAPH_SIZE = 8;
  const EMBED_ANSWERS_KEY = "fillvisa_embed_answers";

  /**
   * Per-form corrections.
   *   part       where the form wants extra explanations
   *   name / aNumber   fields copied to the top of continuation sheets
   *   aliases    page field name -> name actually used inside the PDF
   *   cells      real number of digit boxes, where the PDF's own limit is wrong
   *   places     part and item number of long-answer boxes, for continuation sheets
 *   noLimit    fields the PDF limits by mistake (country names cut at 9 letters)
   */
  const FORMS = {
    "ar-11": { label: "AR-11", part: "Additional Information", name: ["family_name", "given_name", "middle_name"], aNumber: "a_number" },
    "g-1145": { label: "G-1145", part: "Additional Information", name: ["applicant_last_name", "applicant_first_name", "applicant_middle_name"] },
    "i-90": { label: "I-90", part: "Part 8. Additional Information", name: ["family_name", "given_name", "middle_name"], aNumber: "a_number", places: { acc_1a_text: ["4", "1.a"], acc_1b_text: ["4", "1.b"], acc_1c_text: ["4", "1.c"] } },
    "i-130": {
      label: "I-130",
      part: "Part 9. Additional Information",
      name: ["lastname", "firstname", "middlename"],
      aNumber: "a_number",
      cells: { a_number: 9, beneficiary_a_number: 9, beneficiary_ssn: 9 }
    },
    "i-485": {
      label: "I-485",
      part: "Part 14. Additional Information",
      name: ["family_name", "given_name", "middle_name"],
      aNumber: "a-number-1",
      aliases: { hair_color_Sandy: "hair_color_Sand" },
      noLimit: [
        "currentspouse_marriage_city", "currentspouse_marriage_state", "currentspouse_marriage_country",
        "priorspouse_country_birth", "priorspouse_nationality"
      ]
    },
    "i-765": { label: "I-765", part: "Part 6. Additional Information", name: ["family_name", "given_name", "middle_name"], aNumber: "a_number" },
    "i-864": {
      label: "I-864",
      part: "Part 11. Additional Information",
      name: ["sponsor_last_name", "sponsor_first_name", "sponsor_middle_name"],
      aNumber: "sponsor_a_number"
    },
    "n-400": {
      label: "N-400",
      part: "Part 14. Additional Information",
      name: ["last_name", "first_name", "middle_name"],
      aNumber: "a-number-1",
      aliases: { hair_color_Sandy: "hair_color_Sand" },
      cells: Object.assign(
        { uscis_number: 12, current_spouse_a_number: 9 },
        Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`a-number-${i + 1}`, 9]))
      )
    }
  };

  // ── Loading ───────────────────────────────────────────────────────────────

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Could not open ${src}`));
      document.head.appendChild(script);
    });
  }

  /**
   * Browsers block fetch() on pages opened straight from disk, which is how
   * the README tells people to use the ZIP. A script tag still works there, so
   * each PDF also ships as a small .js wrapper (see tools/build-offline.mjs).
   */
  async function loadTemplate(fileName) {
    if (window.location.protocol === "file:") {
      await loadScript(`${fileName}.js`);
      const packed = window.FILLVISA_TEMPLATES && window.FILLVISA_TEMPLATES[fileName];
      if (!packed) throw new Error(`The offline copy of ${fileName} is missing.`);
      return base64ToBytes(packed);
    }

    const response = await fetch(fileName);
    if (!response.ok) throw new Error(`Could not load ${fileName} (${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  }

  // ── Small helpers ─────────────────────────────────────────────────────────

  function humanize(fieldName) {
    const text = String(fieldName).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    return (text.charAt(0).toUpperCase() + text.slice(1))
      .replace(/\b(uscis|ssn|usa|i94|i797|dob)\b/gi, word => ({ dob: "date of birth", i94: "I-94", i797: "I-797" }[word.toLowerCase()] || word.toUpperCase()));
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function makeEncoder(font) {
    const cache = new Map();
    return text => {
      for (const char of text) {
        if (char === "\n") continue;
        if (!cache.has(char)) {
          let ok = true;
          try { font.encodeText(char); } catch (err) { ok = false; }
          cache.set(char, ok);
        }
        if (!cache.get(char)) return false;
      }
      return true;
    };
  }

  /** Greedy word wrap. Words wider than the box are broken by character. */
  function wrapLines(text, maxWidth, measure) {
    const lines = [];
    for (const paragraph of String(text).split("\n")) {
      let line = "";
      for (const word of paragraph.split(/(\s+)/)) {
        if (!word) continue;
        if (measure(line + word) <= maxWidth) { line += word; continue; }
        if (line.trim()) lines.push(line.trimEnd());
        line = "";
        if (!word.trim()) continue;
        for (const char of word) {
          if (line && measure(line + char) > maxWidth) { lines.push(line); line = ""; }
          line += char;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  // ── Wrapping a form ───────────────────────────────────────────────────────

  async function wrapForm(pdfDoc, formId) {
    const { PDFName, PDFTextField, StandardFonts } = PDFLib;
    const config = FORMS[formId] || { label: String(formId).toUpperCase(), part: "Additional Information", name: [] };
    const form = pdfDoc.getForm();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const state = {
      formId, config, font,
      canEncode: makeEncoder(font),
      issues: [],
      info: [],
      touched: new Set(),
      flatten: false,
      fields: new Map()
    };

    form.getFields().forEach(field => state.fields.set(field.getName(), field));

    // Signature and flatten code needs to know which page a box is on. Some
    // PDFs leave that out, and pdf-lib callers then fall back to page 1.
    pdfDoc.getPages().forEach(page => {
      const annots = page.node.Annots();
      if (!annots) return;
      annots.asArray().forEach(ref => {
        const dict = pdfDoc.context.lookup(ref);
        if (dict && dict.get && dict.get(PDFName.of("Subtype")) === PDFName.of("Widget") && !dict.get(PDFName.of("P"))) {
          dict.set(PDFName.of("P"), page.ref);
        }
      });
    });

    Object.entries(config.cells || {}).forEach(([name, cells]) => {
      const field = state.fields.get(name);
      if (field) field.setMaxLength(cells);
    });
    (config.noLimit || []).forEach(name => {
      const field = state.fields.get(name);
      if (field) field.setMaxLength(undefined);
    });

    function addIssue(type, fieldName, value) {
      if (state.issues.some(issue => issue.type === type && issue.field === fieldName)) return;
      state.issues.push({ type, field: fieldName, label: humanize(fieldName), value: value == null ? "" : String(value) });
    }

    function resolve(name) {
      return state.fields.get(name) || state.fields.get((config.aliases || {})[name]);
    }

    /** Stands in for a field the PDF does not have: remembers, never throws. */
    function missingField(name) {
      return {
        getName: () => name,
        getText: () => undefined,
        isChecked: () => false,
        setText(value) { if (value != null && String(value).trim()) addIssue("no-field", name, value); },
        check() { addIssue("no-field", name, "Selected"); },
        select() { addIssue("no-field", name, "Selected"); },
        uncheck() {}, clear() {}, enableReadOnly() {}, enableMultiline() {}
      };
    }

    function prepareTextField(field) {
      if (field.fvReady) return field;
      field.fvReady = true;
      const name = field.getName();
      const setText = field.setText.bind(field);

      field.setText = value => {
        let text = value == null ? "" : String(value).normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ");
        if (!field.isMultiline()) text = text.replace(/\s*\n\s*/g, " ");
        text = text.trim();

        const limit = field.getMaxLength();
        if (limit !== undefined && text.length > limit) {
          // "A-123 456 789" and "123-45-6789" are fine once punctuation goes.
          const compact = text.replace(/[^\p{L}\p{N}]/gu, "");
          const digits = compact.replace(/^A(?=\d+$)/i, "");
          if (digits.length <= limit) text = digits;
          else {
            addIssue("too-long", name, text);
            text = "";
          }
        }

        setText(text || undefined);
        state.touched.add(field);
      };
      return field;
    }

    form.getTextField = name => {
      if (/^meta_/.test(name) && !answersEmbedded()) return Object.assign(missingField(name), { setText() {} });
      const field = resolve(name);
      return field instanceof PDFTextField ? prepareTextField(field) : missingField(name);
    };
    form.getCheckBox = name => resolve(name) || missingField(name);
    form.getRadioGroup = name => resolve(name) || missingField(name);
    form.getFieldMaybe = name => resolve(name);

    form.addInfo = (page, part, item, text) => {
      if (!text || !String(text).trim()) return false;
      state.info.push({ page: String(page), part: String(part), item: String(item), text: String(text).normalize("NFC").trim() });
      return true;
    };

    // These run at the end, in finish(), once every value is known.
    state.updateAppearances = form.updateFieldAppearances.bind(form);
    form.updateFieldAppearances = () => {};
    state.flattenNow = form.flatten.bind(form);
    form.flatten = () => { state.flatten = true; };

    form.fv = state;
    state.addIssue = addIssue;
    return form;
  }

  function answersEmbedded() {
    try { return window.localStorage.getItem(EMBED_ANSWERS_KEY) === "true"; } catch (err) { return false; }
  }

  // ── Text fitting ──────────────────────────────────────────────────────────

  function declaredFontSize(field) {
    const widget = field.acroField.getWidgets()[0];
    const appearance = field.acroField.getDefaultAppearance() || (widget && widget.getDefaultAppearance && widget.getDefaultAppearance()) || "";
    const match = appearance.match(/([\d.]+)\s+Tf/);
    return match ? Number(match[1]) : 0;
  }

  // Matches how pdf-lib lays out multi-line text, so the estimate is honest.
  const lineHeight = (font, size) => font.heightAtSize(size) * 1.2;

  function fitParagraph(state, text, rect, startSize, minSize) {
    const { font } = state;
    const width = rect.width - 6;
    const height = rect.height - 6;
    const latin = state.canEncode(text);
    const measureAt = size => latin ? line => font.widthOfTextAtSize(line, size) : canvasMeasure(size);

    for (let size = startSize; size >= minSize; size -= 0.5) {
      const lines = wrapLines(text, width, measureAt(size));
      if (lines.length * lineHeight(font, size) <= height) return { size, fits: text, rest: "" };
    }

    const lines = wrapLines(text, width, measureAt(minSize));
    const room = Math.max(1, Math.floor(height / lineHeight(font, minSize)) - 1);
    return { size: minSize, fits: lines.slice(0, room).join("\n"), rest: lines.slice(room).join(" ").trim() };
  }

  function setSize(field, size) {
    try { field.setFontSize(size); } catch (err) { /* no default appearance: pdf-lib sizes it itself */ }
  }

  // ── Non-Latin text ────────────────────────────────────────────────────────
  // The standard PDF fonts only cover Western European letters. Anything else
  // (Polish, Turkish, Vietnamese, Arabic, Chinese...) is drawn with the
  // person's own system fonts, while the field keeps the real Unicode text.

  const CANVAS_FONT = "Helvetica, Arial, 'Noto Sans', 'Noto Sans CJK SC', 'Noto Sans Arabic', 'Noto Sans Devanagari', sans-serif";
  let measureContext = null;

  function canvasMeasure(size) {
    if (!measureContext) measureContext = document.createElement("canvas").getContext("2d");
    return line => {
      measureContext.font = `${size}px ${CANVAS_FONT}`;
      return measureContext.measureText(line).width;
    };
  }

  function renderText(text, width, height, size, multiline) {
    const scale = 5;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    context.fillStyle = "#000";
    context.font = `${size}px ${CANVAS_FONT}`;

    const rtl = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);
    context.direction = rtl ? "rtl" : "ltr";
    context.textAlign = rtl ? "right" : "left";
    const x = rtl ? width - 2 : 2;

    if (multiline) {
      context.textBaseline = "top";
      wrapLines(text, width - 6, canvasMeasure(size)).forEach((line, index) => context.fillText(line, x, 3 + index * size * 1.35));
    } else {
      context.textBaseline = "middle";
      context.fillText(text, x, height / 2 + size * 0.05);
    }
    return base64ToBytes(canvas.toDataURL("image/png").split(",")[1]);
  }

  async function drawUnicodeField(pdfDoc, form, field, text, size) {
    const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, PDFName } = PDFLib;

    for (const widget of field.acroField.getWidgets()) {
      const { width, height } = widget.getRectangle();
      const image = await pdfDoc.embedPng(renderText(text, width, height, size, field.isMultiline()));
      const stream = pdfDoc.context.formXObject(
        [pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, 0, 0), drawObject("FvText"), popGraphicsState()],
        { BBox: pdfDoc.context.obj([0, 0, width, height]), Resources: { XObject: { FvText: image.ref } } }
      );
      widget.setNormalAppearance(pdfDoc.context.register(stream));
      widget.dict.delete(PDFName.of("MK"));
    }
    form.markFieldAsClean(field.ref);
  }

  /**
   * pdf-lib draws an unselected Yes/No box as a circle and a selected one as a
   * black square that misses the printed box. On a question like "Have you
   * ever been deported?" that is too easy to misread, so: empty, or an X.
   */
  function drawYesNoBoxes(pdfDoc, form) {
    const { PDFName, PDFRadioGroup, pushGraphicsState, popGraphicsState, setLineWidth, setStrokingRgbColor, moveTo, lineTo, stroke } = PDFLib;

    form.fv.fields.forEach(field => {
      if (!(field instanceof PDFRadioGroup)) return;
      field.acroField.getWidgets().forEach(widget => {
        const { width, height } = widget.getRectangle();
        const inset = Math.min(width, height) * 0.2;
        const box = operators => pdfDoc.context.register(pdfDoc.context.formXObject(operators, { BBox: pdfDoc.context.obj([0, 0, width, height]) }));
        const states = pdfDoc.context.obj({});
        states.set(widget.getOnValue() || PDFName.of(field.getName()), box([
          pushGraphicsState(), setStrokingRgbColor(0, 0, 0), setLineWidth(1.6),
          moveTo(inset, inset), lineTo(width - inset, height - inset),
          moveTo(inset, height - inset), lineTo(width - inset, inset), stroke(),
          popGraphicsState()
        ]));
        states.set(PDFName.of("Off"), box([]));
        widget.setNormalAppearance(states);
        widget.removeDownAppearance();
      });
      form.markFieldAsClean(field.ref);
    });
  }

  // ── Additional information and continuation sheets ────────────────────────

  function placeAdditionalInfo(form) {
    const state = form.fv;
    const slots = Array.from(state.fields.keys())
      .map(name => name.match(/^additional_info_description_(\d+)$/))
      .filter(Boolean)
      .map(match => Number(match[1]))
      .sort((a, b) => a - b);
    const overflow = [];

    state.info.forEach((entry, index) => {
      const slot = slots[index];
      if (slot === undefined) { overflow.push(entry); return; }

      const description = form.getTextField(`additional_info_description_${slot}`);
      const rect = description.acroField.getWidgets()[0].getRectangle();
      const start = declaredFontSize(description) || 10;
      let fit = fitParagraph(state, entry.text, rect, start, MIN_PARAGRAPH_SIZE);

      if (fit.rest) {
        overflow.push({ ...entry, text: fit.rest, continued: true });
        fit.fits += "\n(continued on attached sheet)";
      }

      form.getTextField(`additional_info_pgno_${slot}`).setText(entry.page);
      form.getTextField(`additional_info_ptno_${slot}`).setText(entry.part);
      form.getTextField(`additional_info_itno_${slot}`).setText(entry.item);
      description.enableMultiline();
      description.setText(fit.fits);
      description.fvSize = fit.size;
      setSize(description, fit.size);
    });

    return overflow;
  }

  async function addContinuationSheets(pdfDoc, form, entries) {
    if (!entries.length) return 0;

    const { StandardFonts, rgb } = PDFLib;
    const { config, font, canEncode } = form.fv;
    const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const read = name => { const field = name && form.fv.fields.get(name); return (field && field.getText && field.getText()) || ""; };
    const personName = form.fv.personName || [read(config.name[0]), config.name.slice(1).map(read).filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const aNumber = form.fv.personANumber || read(config.aNumber);

    const margin = 54;
    const width = 612;
    const height = 792;
    const bottom = 118;
    const sheets = [];
    let page;
    let y;

    async function put(text, x, yPos, size, useBold) {
      if (canEncode(text)) { page.drawText(text, { x, y: yPos, size, font: useBold ? bold : font }); return; }
      const boxWidth = Math.min(width - margin - x, canvasMeasure(size)(text) + 6);
      const image = await pdfDoc.embedPng(renderText(text, boxWidth, size * 1.6, size, false));
      page.drawImage(image, { x: x - 2, y: yPos - size * 0.45, width: boxWidth, height: size * 1.6 });
    }

    async function newSheet() {
      page = pdfDoc.addPage([width, height]);
      sheets.push(page);
      await put(`Form ${config.label} - ${config.part} (continued)`, margin, height - 60, 13, true);
      page.drawLine({ start: { x: margin, y: height - 68 }, end: { x: width - margin, y: height - 68 }, thickness: 1.2, color: rgb(0, 0, 0) });
      await put(`Name: ${personName || "______________________________"}`, margin, height - 88, 10.5);
      await put(`A-Number (if any): ${aNumber ? `A-${aNumber}` : "______________________"}`, 370, height - 88, 10.5);
      y = height - 118;
    }

    await newSheet();
    for (const entry of entries) {
      const measure = canEncode(entry.text) ? line => font.widthOfTextAtSize(line, 10.5) : canvasMeasure(10.5);
      const lines = wrapLines(entry.text, width - margin * 2, measure);
      if (y - 40 < bottom) await newSheet();
      const where = [`Page Number: ${entry.page}`, entry.part && `Part Number: ${entry.part}`, `Item Number: ${entry.item}`].filter(Boolean).join("     ");
      await put(where + (entry.continued ? "     (continued)" : ""), margin, y, 10.5, true);
      y -= 17;
      for (const line of lines) {
        if (y < bottom) await newSheet();
        if (line) await put(line, margin, y, 10.5);
        y -= 14.5;
      }
      y -= 14;
    }

    for (let index = 0; index < sheets.length; index += 1) {
      page = sheets[index];
      await put("Signature: ________________________________________", margin, 84, 10.5);
      await put("Date (mm/dd/yyyy): ________________", 370, 84, 10.5);
      await put(`Attached sheet ${index + 1} of ${sheets.length}`, margin, 52, 9);
    }
    return sheets.length;
  }

  function stampRejectedEdition(pdfDoc, info, font) {
    const { rgb, degrees } = PDFLib;
    const headline = "NOT FOR FILING";
    const detail = `USCIS no longer accepts the ${info.bundled} edition. Use the ${info.replacedBy} edition from ${info.url.replace("https://www.", "")}`;

    pdfDoc.getPages().forEach(page => {
      const { width, height } = page.getSize();
      page.drawText(headline, { x: width * 0.14, y: height * 0.27, size: 64, font, color: rgb(0.8, 0.08, 0.08), opacity: 0.22, rotate: degrees(45) });
      const size = 8.5;
      const textWidth = font.widthOfTextAtSize(detail, size);
      page.drawRectangle({ x: (width - textWidth) / 2 - 6, y: 5, width: textWidth + 12, height: 14, color: rgb(0.8, 0.08, 0.08) });
      page.drawText(detail, { x: (width - textWidth) / 2, y: 9, size, font, color: rgb(1, 1, 1) });
    });
  }

  /**
   * Removes a field without touching its appearance streams. pdf-lib's own
   * removeField() deletes them, and these PDFs share streams between fields.
   */
  function detachField(pdfDoc, form, name) {
    const field = form.fv.fields.get(name);
    if (!field) return;
    const refs = [field.ref];
    const kids = field.acroField.Kids();
    if (kids) refs.push(...kids.asArray());
    pdfDoc.getPages().forEach(page => refs.forEach(ref => page.node.removeAnnot(ref)));
    form.acroForm.removeField(field.acroField);
    form.fv.fields.delete(name);
  }

  // ── Finishing ─────────────────────────────────────────────────────────────

  async function finish(pdfDoc, form) {
    const state = form.fv;
    const overflow = placeAdditionalInfo(form);

    for (const field of state.touched) {
      const text = field.getText();
      if (!text) continue;

      const rect = field.acroField.getWidgets()[0].getRectangle();
      const declared = declaredFontSize(field);
      const latin = state.canEncode(text);

      if (field.isMultiline()) {
        let size = field.fvSize;
        let shown = text;
        if (!size) {
          const fit = fitParagraph(state, text, rect, declared || 11, 7);
          size = fit.size;
          if (fit.rest) {
            const pageIndex = pdfDoc.getPages().findIndex(page => page.ref === field.acroField.getWidgets()[0].P());
            const [part, item] = (state.config.places || {})[field.getName()] || ["", humanize(field.getName())];
            overflow.push({ page: String(pageIndex + 1), part, item, text: fit.rest, continued: true });
            shown = `${fit.fits}\n(continued on attached sheet)`;
            field.setText(shown);
          }
        }
        setSize(field, size);
        if (!latin) await drawUnicodeField(pdfDoc, form, field, shown, size);
        continue;
      }

      if (field.isCombed() && latin) continue;

      const base = declared || Math.min(12, rect.height * 0.7);
      const available = rect.width - 5;
      const natural = latin ? state.font.widthOfTextAtSize(text, base) : canvasMeasure(base)(text);
      let size = base;
      if (natural > available) size = Math.floor((base * available / natural) * 10) / 10;
      if (size < MIN_LINE_SIZE) {
        size = MIN_LINE_SIZE;
        state.addIssue("cut-off", field.getName(), text);
      }
      if (!latin) await drawUnicodeField(pdfDoc, form, field, text, size);
      else if (size !== base || declared === 0 && natural > available) setSize(field, size);
    }

    if (!answersEmbedded()) {
      // Older versions hid every raw answer inside the PDF. Leave no trace.
      ["meta_formdata", "meta_form_name"].forEach(name => detachField(pdfDoc, form, name));
    }

    drawYesNoBoxes(pdfDoc, form);
    state.updateAppearances(state.font);
    if (state.flatten) {
      // Flattening would print the hidden copy across the page.
      ["meta_formdata", "meta_form_name"].forEach(name => detachField(pdfDoc, form, name));
      // Read identity before flattening removes the fields.
      const read = name => { const field = name && state.fields.get(name); return (field && field.getText && field.getText()) || ""; };
      state.personName = [read(state.config.name[0]), state.config.name.slice(1).map(read).filter(Boolean).join(" ")].filter(Boolean).join(", ");
      state.personANumber = read(state.config.aNumber);
      state.flattenNow({ updateFieldAppearances: false });
    }

    const sheetCount = await addContinuationSheets(pdfDoc, form, overflow);
    const edition = window.FillvisaEditions && window.FillvisaEditions.status(state.formId);
    if (edition && edition.state === "rejected") {
      const bold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
      stampRejectedEdition(pdfDoc, edition, bold);
    }

    pdfDoc.setTitle(`Form ${state.config.label}`);
    pdfDoc.setProducer("Fillvisa OS");
    pdfDoc.setCreator("Fillvisa OS");

    const bytes = await pdfDoc.save({ updateFieldAppearances: false });
    api.lastReport = { formId: state.formId, issues: state.issues.slice(), sheetCount, attached: overflow, edition };
    renderReport(api.lastReport);
    return bytes;
  }

  // ── What the person needs to check ────────────────────────────────────────

  const ISSUE_TEXT = {
    "no-field": issue => `<strong>${escapeHtml(issue.label)}</strong>${issue.value === "Selected" ? "" : ` (“${escapeHtml(issue.value)}”)`} has no box this app can fill on the official form. Write it in by hand if the form asks for it.`,
    "too-long": issue => `<strong>${escapeHtml(issue.label)}</strong> was left blank, because “${escapeHtml(issue.value)}” has more characters than the form has boxes. Check the number and create the PDF again.`,
    "cut-off": issue => `<strong>${escapeHtml(issue.label)}</strong> is too long to print in full. Shorten it, or finish it by hand.`
  };

  function renderReport(report) {
    const section = document.getElementById("pdfPreviewSection");
    if (!section) return;

    let box = document.getElementById("fv-pdf-report");
    if (!box) {
      box = document.createElement("div");
      box.id = "fv-pdf-report";
      const frame = document.getElementById("pdfPreviewFrame");
      if (frame && section.contains(frame)) frame.insertAdjacentElement("beforebegin", box);
      else section.prepend(box);
    }

    const items = report.issues.map(ISSUE_TEXT_FOR);
    if (report.sheetCount) {
      items.push(`Your explanations did not fit, so ${report.sheetCount === 1 ? "a continuation sheet was" : `${report.sheetCount} continuation sheets were`} added at the end. <strong>Sign and date ${report.sheetCount === 1 ? "it" : "each one"}</strong>, as the form instructions require.`);
    }

    const rejected = report.edition && report.edition.state === "rejected";
    const blocks = [];
    if (rejected) {
      blocks.push(`<div class="alert alert-danger text-start" role="alert">${window.FillvisaEditions.message(report.edition)} Every page is stamped so it cannot be filed by mistake.</div>`);
    }
    blocks.push(items.length
      ? `<div class="alert alert-warning text-start" role="alert"><p class="fw-bold mb-2">Check ${items.length === 1 ? "this" : `these ${items.length} things`} before you ${rejected ? "copy your answers" : "file"}</p><ul class="mb-0">${items.map(item => `<li>${item}</li>`).join("")}</ul></div>`
      : `<div class="alert alert-success text-start" role="status">No problems came up while filling the form. Read every page before you sign.</div>`);
    box.innerHTML = blocks.join("");
  }

  function ISSUE_TEXT_FOR(issue) {
    return (ISSUE_TEXT[issue.type] || (() => escapeHtml(issue.label)))(issue);
  }

  /** Saves bytes as a file. Replaces the downloadjs package. */
  function downloadFile(data, fileName, mimeType) {
    const url = URL.createObjectURL(new Blob([data], { type: mimeType || "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  const api = { FORMS, loadTemplate, wrapForm, finish, downloadFile, humanize, wrapLines, lastReport: null };
  window.FillvisaPdf = api;
  window.download = downloadFile;
})();
