#!/usr/bin/env node
/**
 * Lists each bundled PDF edition and exits with an error when someone should
 * look at uscis.gov again: the data is over 30 days old, or an edition stops
 * being accepted within 30 days.
 */
import { createRequire } from "node:module";

const { EDITIONS, EDITIONS_CHECKED_ON, status } = createRequire(import.meta.url)("../assets/js/form-editions.js");
const age = Math.floor((Date.now() - Date.parse(EDITIONS_CHECKED_ON)) / 86400000);
const problems = [];

for (const id of Object.keys(EDITIONS)) {
  const info = status(id);
  const note = info.state === "rejected" ? `REJECTED since ${info.rejectedFrom}, needs ${info.replacedBy}` : info.state === "expiring" ? `ends ${info.rejectedFrom} (${info.daysLeft} days), then ${info.replacedBy}` : "accepted when last checked";
  console.log(`${info.label.padEnd(7)} ${info.bundled}  ${note}`);
  if (info.state === "expiring" && info.daysLeft <= 30) problems.push(`${info.label} ${info.bundled} is rejected from ${info.rejectedFrom}. Bundle the ${info.replacedBy} edition.`);
}
if (age > 30) problems.push(`Editions were last checked ${age} days ago. Check https://www.uscis.gov/forms/forms-updates and update EDITIONS_CHECKED_ON.`);

if (problems.length) {
  console.error(`\n${problems.join("\n")}`);
  process.exit(1);
}
