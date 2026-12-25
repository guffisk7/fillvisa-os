/**
 * form-editions.js - which edition of each official PDF is bundled, and
 * whether USCIS still accepts it.
 *
 * USCIS rejects filings made on an outdated edition, so this file is the most
 * safety-critical data in the project. When USCIS publishes a new edition:
 *
 *   1. Check the "Edition Date" section on the form's own uscis.gov page.
 *   2. Set `rejectedFrom` to the first day the bundled edition is refused,
 *      and `replacedBy` to the new edition date.
 *   3. Update `EDITIONS_CHECKED_ON`.
 *   4. Once the new PDF is bundled and mapped, change `bundled` and clear
 *      `rejectedFrom` / `replacedBy`.
 *
 * Dates are ISO (YYYY-MM-DD) and compared in US Eastern time.
 */
(function (root) {
  "use strict";

  const EDITIONS_CHECKED_ON = "2026-12-25";
  const RECHECK_AFTER_DAYS = 60;

  const EDITIONS = {
    "ar-11": { label: "AR-11", bundled: "11/02/22", url: "https://www.uscis.gov/ar-11" },
    "g-1145": { label: "G-1145", bundled: "09/26/14", url: "https://www.uscis.gov/g-1145" },
    "i-90": { label: "I-90", bundled: "01/20/25", url: "https://www.uscis.gov/i-90" },
    "i-130": { label: "I-130", bundled: "04/01/24", url: "https://www.uscis.gov/i-130" },
    "i-485": {
      label: "I-485",
      bundled: "01/20/25",
      replacedBy: "09/18/26",
      rejectedFrom: "2026-09-18",
      url: "https://www.uscis.gov/i-485"
    },
    "i-765": { label: "I-765", bundled: "08/21/25", url: "https://www.uscis.gov/i-765" },
    "i-864": {
      label: "I-864",
      bundled: "10/17/24",
      replacedBy: "08/24/26",
      rejectedFrom: "2026-10-01",
      url: "https://www.uscis.gov/i-864"
    },
    "n-400": {
      label: "N-400",
      bundled: "01/20/25",
      replacedBy: "01/30/26",
      rejectedFrom: "2027-01-19",
      url: "https://www.uscis.gov/n-400"
    }
  };

  function isoToday(now) {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now || new Date());
  }

  function daysBetween(fromIso, toIso) {
    return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86400000);
  }

  function longDate(iso) {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));
  }

  /**
   * @returns {null|{state: "accepted"|"expiring"|"rejected"|"unverified", ...}}
   */
  function status(formId, now) {
    const edition = EDITIONS[formId];
    if (!edition) return null;

    const today = isoToday(now);
    let state = "accepted";
    let daysLeft = null;

    if (edition.rejectedFrom) {
      daysLeft = daysBetween(today, edition.rejectedFrom);
      state = daysLeft <= 0 ? "rejected" : "expiring";
    } else if (daysBetween(EDITIONS_CHECKED_ON, today) > RECHECK_AFTER_DAYS) {
      state = "unverified";
    }

    return { formId, state, daysLeft, checkedOn: EDITIONS_CHECKED_ON, ...edition };
  }

  function message(info) {
    const link = `<a href="${info.url}" target="_blank" rel="noopener noreferrer" class="alert-link">uscis.gov/${info.formId}</a>`;

    if (info.state === "rejected") {
      return `<strong>Do not file the PDF from this page.</strong> USCIS stopped accepting the ${info.bundled} edition of Form ${info.label} on ${longDate(info.rejectedFrom)} and now takes only the ${info.replacedBy} edition. You can still work through the questions here and copy your answers onto the current form from ${link}, but some questions have changed.`;
    }
    if (info.state === "expiring") {
      return `<strong>File soon, or use the new edition.</strong> This page uses the ${info.bundled} edition of Form ${info.label}. USCIS will reject it if it is postmarked or submitted on or after ${longDate(info.rejectedFrom)} (${info.daysLeft} ${info.daysLeft === 1 ? "day" : "days"} left). After that you need the ${info.replacedBy} edition from ${link}.`;
    }
    if (info.state === "unverified") {
      return `This page uses the ${info.bundled} edition of Form ${info.label}, last checked on ${longDate(info.checkedOn)}. Confirm it is still accepted at ${link} before you file.`;
    }
    return "";
  }

  function formIdFromPath(pathname) {
    const match = String(pathname).match(/\/form\/([^/]+)(?:\/|$)/);
    return match && EDITIONS[match[1]] ? match[1] : null;
  }

  function mountBanner() {
    const formId = formIdFromPath(root.location.pathname);
    const info = formId && status(formId);
    if (!info || info.state === "accepted" || document.getElementById("fv-edition-banner")) return;

    const banner = document.createElement("div");
    banner.id = "fv-edition-banner";
    banner.className = `fv-edition-banner fv-edition-${info.state}`;
    banner.setAttribute("role", info.state === "unverified" ? "note" : "alert");
    banner.innerHTML = `<div class="container"><p class="mb-0">${message(info)}</p></div>`;

    const header = document.querySelector("body > header");
    if (header) header.insertAdjacentElement("afterend", banner);
    else document.body.prepend(banner);
  }

  const api = { EDITIONS, EDITIONS_CHECKED_ON, RECHECK_AFTER_DAYS, status, message, formIdFromPath, mountBanner };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  root.FillvisaEditions = api;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountBanner);
  else mountBanner();
})(typeof window !== "undefined" ? window : globalThis);
