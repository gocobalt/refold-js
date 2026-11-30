#!/usr/bin/env node
// Summarise a Playwright JSON report into a short, Slack-ready block: a counts
// line plus the title (and project) of each failed case. Used by the nightly
// E2E (live UAT) workflow's Slack alert so the message says what broke, not just
// "it failed". Prints the summary to stdout; never exits non-zero.
//
// Usage: node .github/scripts/pw-failures.mjs <results.json>

import { readFileSync } from "node:fs";

const MAX_LISTED = 15; // keep the Slack message bounded

const path = process.argv[2];
if (!path) {
  console.log("No report path given.");
  process.exit(0);
}

let report;
try {
  report = JSON.parse(readFileSync(path, "utf8"));
} catch {
  // The run was cancelled or timed out before Playwright wrote a report.
  console.log("No test report was produced — the run was cancelled or timed out before tests finished.");
  process.exit(0);
}

const stats = report.stats ?? {};
const passed = stats.expected ?? 0;
const failed = stats.unexpected ?? 0;
const flaky = stats.flaky ?? 0;
const skipped = stats.skipped ?? 0;

// A failed test has status "unexpected". Suites nest, so walk recursively; each
// spec carries one `tests[]` entry per project (projectName tells chromium from webkit).
const failures = [];
const walk = (suites = []) => {
  for (const suite of suites) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (test.status === "unexpected") {
          failures.push({ title: spec.title, project: test.projectName || "" });
        }
      }
    }
    walk(suite.suites);
  }
};
walk(report.suites);

const counts = `*${failed} failed*, ${passed} passed, ${skipped} skipped${flaky ? `, ${flaky} flaky` : ""}`;

const lines = failures
  .slice(0, MAX_LISTED)
  .map((f) => `• ${f.title}${f.project ? ` (${f.project})` : ""}`);
if (failures.length > MAX_LISTED) lines.push(`…and ${failures.length - MAX_LISTED} more`);

console.log([counts, ...lines].join("\n"));
