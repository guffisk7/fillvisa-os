# Changes in this fork

Compared with athos2113/fillvisa-os at `94a2e63`.

## Forms that could get someone rejected

- I-485 (01/20/25) and I-864 (10/17/24) are editions USCIS no longer accepts. Every page now says so, and their PDFs are stamped "NOT FOR FILING". N-400 (01/20/25) counts down to January 19, 2027 and then does the same.

## Answers that were wrong, missing, or stopped the PDF

- **I-90**: the physical address printed the mailing country. Reason 3.e never printed. The port of entry (2.h.1.a) printed without its reason box. The mailing postal code was lost on reload.
- **N-400**: any USCIS online account number over 9 digits stopped the PDF. So did sandy hair. After 12 explanations, the rest were dropped without a word.
- **N-400**: unselected Yes/No boxes were drawn with a circle in them, and selected ones with a square that missed the printed box. Now they are empty or crossed.
- **I-485**: sandy hair, a "Flr." physical address, or a marriage city, state or country over 9 letters stopped the PDF. An outside employer's unit number and ZIP code, and the postal code of a recent address, never printed.
- **I-864**: raw data was printed across the top of page one.
- **All forms**: a name with letters outside Western European (Polish, Turkish, Vietnamese, Arabic, Chinese and others) stopped the PDF. Long answers ran out of their boxes. A-Numbers on the I-130 and N-400 did not line up with their digit boxes.
- Explanations that do not fit now continue on a sheet with the name, A-Number, page, part, item, signature and date lines the instructions ask for.
- After creating a PDF, the page lists anything that needs checking by hand.

## Privacy

- Removed all code from other sites on pages that can read answers: unpkg, jsDelivr (one library was loaded as `@latest`), a video widget and Reddit's widget. Fonts and libraries now ship with the site.
- Added a Content Security Policy that blocks those pages from sending data elsewhere.
- PDFs no longer carry a hidden copy of every raw answer. It can be switched back on under Your saved answers.
- Answers are no longer written to the browser console, including on the CEAC website.

## Keeping work safe

- New page, Your saved answers: back up (with optional password), restore, erase.
- Closing a page right after typing no longer loses the last answer.
- Clear warnings when the browser cannot save, or the same section changed in another tab.
- The unzipped folder works without a server, and hosted forms work offline after the first visit.

## Easier to use

- Copy details from one form to another.
- Problems are listed together with links to each question, instead of in a pop-up. "Submit" is now "Check this section", because nothing is submitted to USCIS.
- Fixed a script error on 97 pages, garbled characters on 9 pages, 6 broken links, and previews that vanished on the one-page forms.
- Screen readers announce problems, and reduced-motion settings are respected.

## Project

- 3,000 unused files removed.
- Test suite, continuous integration, and a weekly reminder to check USCIS editions.

## Known gaps

- The new I-485, I-864 and N-400 editions are not included. They need new PDFs and new questions.
- The DS-160 autofill does not type company details when a company pays for the trip. It never did; the page now says so.
- The DS-160 autofill has not been tested against the live CEAC website.
