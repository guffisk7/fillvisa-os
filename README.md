<a href="https://fillvisa.com/" target="_blank" rel="noopener">
  <picture>
    <source media="(prefers-color-scheme: dark)" alt="Fillvisa" srcset="https://github.com/athos2113/fillvisa-os/blob/main/assets/fillvisa_banner.png" />
    <img alt="Fillvisa" src="https://github.com/athos2113/fillvisa-os/blob/main/assets/fillvisa_banner.png" />
  </picture>
</a>

<h4 align="center">
  <a href="https://github.com/athos2113/fillvisa-os/releases">Download Latest Release</a> |
  <a href="https://fillvisa.com">Fillvisa Hosted</a> |
  <a href="https://blog.fillvisa.com/blog">Blog</a> |
  <a href="https://changelog.fillvisa.com/">Changelog</a> |
  <a href="https://plus.fillvisa.com">Fillvisa Plus</a>
</h4>

<div align="center">
  <h2>
    An open-source platform for U.S. immigration forms. </br>
    Transparent, browser-based, and privacy-first. </br>
  <br />
  </h2>
</div>

<br />
<p align="center">
  <a href="https://github.com/athos2113/fillvisa-os/blob/master/LICENSE">
    <img alt="Fillvisa OS is released under the AGPL license." src="https://img.shields.io/badge/License-AGPL_v3-blue.svg"  /></a>
</p>

<div align="center">
  <figure>
    <a href="https://fillvisa.com" target="_blank" rel="noopener">
      <img src="https://github.com/athos2113/fillvisa-os/blob/main/assets/product_info.png" alt="Product showcase" />
    </a>
    <figcaption>
      <p align="center">
        Complete U.S. immigration forms in a private, browser-based workflow and download ready-to-review PDFs.
      </p>
    </figcaption>
  </figure>
</div>

## Features

- Free & open-source.
- Browser-based U.S. immigration form workflows.
- DS-160 support for nonimmigrant visa applications.
- DS-160 bookmarklet that helps autofill the official CEAC website.
- Family-based immigration form workflows.
- USCIS official PDF output for supported PDF-based forms.
- Ready-to-review completed PDFs.
- Self-hostable static frontend that also works offline.
- No backend required for the open-source core.
- Form-specific validation and guidance.
- Public source code for transparency and auditability.
- Forkable and customizable for community use.
- AGPL-licensed open-source core.


## Forms and editions

USCIS rejects forms filed on an outdated edition. This table was checked against uscis.gov on December 25, 2026.

| Form | Edition included | Can you file it? |
| --- | --- | --- |
| DS-160 | Online form | Yes. Fills the CEAC website through a bookmarklet |
| AR-11 | 11/02/22 | Yes |
| G-1145 | 09/26/14 | Yes |
| I-90 | 01/20/25 | Yes |
| I-130 | 04/01/24 | Yes. A new edition has been proposed |
| I-765 | 08/21/25 | Yes |
| N-400 | 01/20/25 | Until January 18, 2027. After that, only 01/30/26 |
| I-485 | 01/20/25 | **No.** Only 09/18/26 since September 18, 2026 |
| I-864 | 10/17/24 | **No.** Only 08/24/26 since October 1, 2026 |

The app shows these limits on every page of the form and stamps rejected editions "NOT FOR FILING". The dates live in [`assets/js/form-editions.js`](assets/js/form-editions.js), with instructions for updating them.

## Fillvisa.com

The app hosted at [fillvisa.com](https://fillvisa.com) is the official hosted version of Fillvisa OS. It provides a simple browser-based way to complete supported U.S. immigration forms and download ready-to-review official PDF outputs.

The hosted app features:

- Browser-based form workflows.
- Local-first support for free forms, with progress saved in the browser.
- Single-player mode only.
- DS-160 support for nonimmigrant visa applications.
- DS-160 bookmarklet to help autofill the official CEAC website.
- Family-based immigration form workflows.
- USCIS official PDF output for supported PDF-based forms.
- No account required for supported free forms.
- Fillvisa Plus upgrade path for cloud sync, collaborators, and additional workflows.

## Quick start

Nothing to install or build.

1. Download this repository as a ZIP and unzip it.
2. Open `index.html` in Chrome or Edge.

Firefox and Safari limit what pages opened from disk can save. For those, or to host the site, serve the folder with any static web server:

```bash
node tools/serve.mjs          # http://127.0.0.1:8080
python3 -m http.server 8080   # or this
```

Over `https://` or `localhost`, a form you have opened once keeps working without a connection.

## Your answers

- They stay in your browser. Pages where you type load nothing from other sites, and a Content Security Policy stops them from sending data anywhere else.
- **Your saved answers** (`my-data.html`) makes a backup file, optionally protected with a password (AES-256-GCM), and restores or erases everything.
- Details typed into one form can be copied into the next one.

## Development

```bash
npm ci
npx playwright install chromium
npm test                 # everything, about 4 minutes
npm run check            # quick checks only, no browser
npm run build:offline    # after changing a PDF, form-data.json or a form's pages
```

The tests answer every question on every page of all eight PDF forms, four different ways, reload each page, create the PDF, and compare what was typed with what was printed.

| File | What it does |
| --- | --- |
| `assets/js/pdf-engine.js` | Puts answers on the official PDFs. Handles names in any alphabet, long text, continuation sheets and problem reports |
| `assets/js/form-editions.js` | Which edition is included and whether USCIS accepts it |
| `assets/js/form-companion.js` | Saving, problem lists and reuse on every form page |
| `assets/js/answer-reuse.js` | Which boxes mean the same thing on different forms |
| `assets/js/data-vault.js` | Backup, restore and erase |
| `sw.js`, `tools/build-offline.mjs` | Offline use |

## Contributing

Fillvisa OS is open source, but we are not accepting pull requests right now.

- Found a bug or have a suggestion? [Report it here](https://tally.so/r/q45je8).
- Post on [r/fillvisa](https://www.reddit.com/r/fillvisa/).
- Email me at [junaid@fillvisa.com](mailto:junaid@fillvisa.com).

## For founders, developers, and nonprofits

You can self-host Fillvisa OS, customize it for your community or workflow, and build services with it under the AGPL license.

This can be useful for:

- Founders exploring immigration-tech products.
- Developers building custom form workflows or integrations.
- Nonprofits, clinics, and community organizations supporting applicants.
- Attorneys and legal teams that want a private, self-hosted tool.

If you are interested in building with Fillvisa OS, learning more, or talking directly with the founder, you can [share your contact details here](https://tally.so/r/Y5l4B5).

## Sponsors & support

- Found Fillvisa useful? [Leave a review](https://www.trustpilot.com/evaluate/fillvisa.com).
- Want to support the project? [Buy me a coffee](https://dodo.pe/z466okphgg).



## Star History

<a href="https://www.star-history.com/?repos=athos2113%2Ffillvisa-os&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=athos2113/fillvisa-os&type=date&theme=dark&legend=top-left&sealed_token=EaFsq3gYtqwTY6Q1HXkvbwTPxkzDx9FKsCJPuS_Gmj_4wa6FzbuYVN_C1ZnM-CDkYYETVRvca4mJEsPeIxt6-ohqc2JeHp8WzN6tUXSWQLZTmX37ybfdMKaZna6mzLPAC8aW6oK_YYm55U3-y6Qj8hkc0abJGFKcCQrUjJoTJX82F4R4O5OqnMY_PYrP" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=athos2113/fillvisa-os&type=date&legend=top-left&sealed_token=EaFsq3gYtqwTY6Q1HXkvbwTPxkzDx9FKsCJPuS_Gmj_4wa6FzbuYVN_C1ZnM-CDkYYETVRvca4mJEsPeIxt6-ohqc2JeHp8WzN6tUXSWQLZTmX37ybfdMKaZna6mzLPAC8aW6oK_YYm55U3-y6Qj8hkc0abJGFKcCQrUjJoTJX82F4R4O5OqnMY_PYrP" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=athos2113/fillvisa-os&type=date&legend=top-left&sealed_token=EaFsq3gYtqwTY6Q1HXkvbwTPxkzDx9FKsCJPuS_Gmj_4wa6FzbuYVN_C1ZnM-CDkYYETVRvca4mJEsPeIxt6-ohqc2JeHp8WzN6tUXSWQLZTmX37ybfdMKaZna6mzLPAC8aW6oK_YYm55U3-y6Qj8hkc0abJGFKcCQrUjJoTJX82F4R4O5OqnMY_PYrP" />
 </picture>
</a>
