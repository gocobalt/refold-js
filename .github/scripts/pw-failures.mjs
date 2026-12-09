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
  // No report: a setup step failed (secrets, npm ci, browser install), or the run timed out or was
  // cancelled before Playwright wrote one.
  console.log("No test report was produced — the run failed, timed out or was cancelled before the tests finished.");
  process.exit(0);
}

const stats = report.stats ?? {};
const passed = stats.expected ?? 0;
const failed = stats.unexpected ?? 0;
const flaky = stats.flaky ?? 0;
const skipped = stats.skipped ?? 0;
// Errors outside any test — a spec that fails to load, the web server not starting, a global setup
// throwing. Playwright then runs no tests and reports them here, with every count at 0.
const errors = report.errors?.length ?? 0;

// Slack mrkdwn treats &, < and > as control characters (titles such as "/connect/<code>").
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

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
const errorLine = errors
  ? `*${errors} error${errors === 1 ? "" : "s"} outside the tests* (a spec failed to load, the web server didn't start, …)`
  : "";

const lines = failures
  .slice(0, MAX_LISTED)
  .map((f) => `• ${escape(f.title)}${f.project ? ` (${f.project})` : ""}`);
if (failures.length > MAX_LISTED) lines.push(`…and ${failures.length - MAX_LISTED} more`);

console.log([counts, errorLine, ...lines].filter(Boolean).join("\n"));
