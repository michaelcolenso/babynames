#!/usr/bin/env tsx
// Regression tests covering the December 2026 security, UX, D1, manifest,
// and static-asset audit remediations.
//
//   npm run test:audit-2026-12

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { safeDecodeURIComponent, parseClampedInt } from "../apps/web/functions/_params";
import { isSameOriginAnalyticsRequest } from "../apps/web/functions/api/analytics/event";
import { productionAliasRedirect } from "../apps/web/functions/_middleware";
import { describeStatus } from "../packages/shared/src/render-name";
import { enrichNameFromSeries } from "../packages/shared/src/enrich";

const REPO = path.resolve(import.meta.dirname ?? __dirname, "..");

function walkHtmlFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkHtmlFiles(full));
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out.sort();
}

test("safeDecodeURIComponent handles valid strings and malformed escapes", () => {
  assert.equal(safeDecodeURIComponent("Mary%20Anne"), "Mary Anne");
  assert.equal(safeDecodeURIComponent("O%27Connor"), "O'Connor");
  assert.equal(safeDecodeURIComponent("%E0%A4%A"), null);
  assert.equal(safeDecodeURIComponent("%zz"), null);
});

test("parseClampedInt falls back on invalid values and clamps valid integers", () => {
  assert.equal(parseClampedInt(null, 10, 1, 25), 10);
  assert.equal(parseClampedInt("", 10, 1, 25), 10);
  assert.equal(parseClampedInt("NaN", 10, 1, 25), 10);
  assert.equal(parseClampedInt("-1", 10, 1, 25), 1);
  assert.equal(parseClampedInt("999", 10, 1, 25), 25);
  assert.equal(parseClampedInt("12", 10, 1, 25), 12);
  assert.equal(parseClampedInt("12.9", 10, 1, 25), 12);
});

test("isSameOriginAnalyticsRequest enforces same-origin Origin or Referer", () => {
  const target = new URL("https://nobodynamed.com/api/analytics/event");

  assert.equal(
    isSameOriginAnalyticsRequest(
      new Request(target, { method: "POST", headers: { Origin: "https://nobodynamed.com" } }),
      target,
    ),
    true,
  );
  assert.equal(
    isSameOriginAnalyticsRequest(
      new Request(target, { method: "POST", headers: { Referer: "https://nobodynamed.com/name/Mary/" } }),
      target,
    ),
    true,
  );
  assert.equal(
    isSameOriginAnalyticsRequest(
      new Request(target, { method: "POST", headers: { Origin: "https://evil.example" } }),
      target,
    ),
    false,
  );
  assert.equal(
    isSameOriginAnalyticsRequest(
      new Request(target, { method: "POST", headers: { Referer: "https://evil.example/page" } }),
      target,
    ),
    false,
  );
  assert.equal(isSameOriginAnalyticsRequest(new Request(target, { method: "POST" }), target), false);
});

test("productionAliasRedirect redirects pages.dev aliases and spares machine endpoints", () => {
  assert.equal(
    productionAliasRedirect(new URL("https://name-vitals.pages.dev/name/mary"), "GET"),
    "https://nobodynamed.com/name/mary",
  );
  assert.equal(
    productionAliasRedirect(new URL("https://name-vitals.pages.dev/rising/"), "GET"),
    "https://nobodynamed.com/rising",
  );
  assert.equal(
    productionAliasRedirect(new URL("https://nobodynamed.pages.dev/about?ref=1"), "HEAD"),
    "https://nobodynamed.com/about?ref=1",
  );
  assert.equal(productionAliasRedirect(new URL("https://nobodynamed.pages.dev/api/search?q=ma"), "GET"), null);
  assert.equal(productionAliasRedirect(new URL("https://nobodynamed.pages.dev/mcp"), "POST"), null);
  assert.equal(productionAliasRedirect(new URL("https://nobodynamed.com/about"), "GET"), null);
});

test("describeStatus marks Endangered names with 1000-4999 recent births as Receding", () => {
  const record = {
    name: "Mary",
    sex: "F" as const,
    ym: 1880,
    yM: 2025,
    series: { 1921: 73985, 2025: 2500 },
  };
  const cls = {
    firstYear: 1880,
    lastYear: 2025,
    peakYear: 1921,
    peakCount: 73985,
    totalCount: 4135000,
    latestCount: 2500,
    status: "endangered" as const,
    declinePct: 97,
    prevDecadeTotal: 30000,
    currDecadeTotal: 25000,
    growthX: 0.83,
  };
  const desc = describeStatus(record, cls);
  assert.equal(desc.status, "Endangered");
  assert.equal(desc.vitality, "Receding");
  assert.notEqual(desc.vitality, "Healthy");
});

test("enrichNameFromSeries builds snippet without mangling CamelCase", () => {
  const result = enrichNameFromSeries(
    "McKenna",
    "F",
    [
      { year: 1995, count: 1200 },
      { year: 2005, count: 5400 },
      { year: 2025, count: 2100 },
    ],
    2025,
  );
  assert.equal(result.name, "McKenna");
  assert.equal(result.sex, "F");
  assert.match(result.snippet, /^McKenna /);
  assert.match(result.snippet, /2005/);
});

test("agent-skills/index.json SHA-256 matches name-data-api.md on disk", () => {
  const indexJson = JSON.parse(
    readFileSync(path.join(REPO, "apps/web/public/.well-known/agent-skills/index.json"), "utf8"),
  ) as { skills: { name: string; digest: string }[] };
  const skill = indexJson.skills.find((s) => s.name === "name-data-api");
  assert.ok(skill, "name-data-api entry missing in agent-skills/index.json");

  const skillBytes = readFileSync(path.join(REPO, "apps/web/public/.well-known/agent-skills/name-data-api.md"));
  const expectedDigest = `sha256:${createHash("sha256").update(skillBytes).digest("hex")}`;
  assert.equal(skill.digest, expectedDigest);
});

test("static HTML files have clean stylesheets, scripts, and single footers", () => {
  const htmlFiles = walkHtmlFiles(path.join(REPO, "apps/web/public"));
  assert.ok(htmlFiles.length > 0);

  for (const file of htmlFiles) {
    const rel = path.relative(REPO, file);
    const html = readFileSync(file, "utf8");

    assert.equal(
      /["']\/assets\/style\.css["']/.test(html),
      false,
      `${rel} must version /assets/style.css?v=...`,
    );
    assert.equal(
      html.includes("Run Name Vitals"),
      false,
      `${rel} must not contain "Run Name Vitals"`,
    );
    assert.equal(
      /<script\b[^>]*>[^<]*<script\b/i.test(html),
      false,
      `${rel} must not contain nested <script> tags`,
    );
    assert.equal(
      /type=["'][^"']*-text\/javascript["']/i.test(html),
      false,
      `${rel} must not contain Rocket Loader script types`,
    );
    const footerCount = (html.match(/<footer\b/g) || []).length;
    assert.ok(footerCount <= 1, `${rel} expected <= 1 <footer>, found ${footerCount}`);
  }
});
