// The analysis on a synthetic audit: two pages, a header, two runs. Run with `node --test` from the repository root.
//
// Run v1: /a shows page-a (slug tag), the header (document tag) and links to page-b (document
// tag); /b shows page-b through a page type tag, so a publish of page-a reaches it without it
// using page-a, and shows the header with no tag of its own: never refreshed. Run v2 fixes /b.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPTS = resolve(import.meta.dirname, "../skills/revalidation-audit/scripts/core");
const node = (script, ...args) => execFileSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: "utf8" });
const json = (dir, file) => JSON.parse(readFileSync(join(dir, file), "utf8"));

const tags = {
  "s1:pa": { class: "document", ref: "page-a" },
  "s1:pb": { class: "document", ref: "page-b" },
  "s1:h": { class: "document", ref: "header" },
  "s1:sa": { class: "slug", ref: "a" },
  "s1:sb": { class: "slug", ref: "b" },
  "s1:tp": { class: "type", ref: "page" },
  "s1:th": { class: "type", ref: "header" },
  "s1:all": { class: "any", ref: "*" },
};
const documents = {
  "page-a": { type: "page", title: "A", language: "en", urlValues: ["a"], slugValues: ["a"], tags: { document: "s1:pa", draft: null, slugs: ["s1:sa"] }, refs: [] },
  "page-b": { type: "page", title: "B", language: "en", urlValues: ["b"], slugValues: ["b"], tags: { document: "s1:pb", draft: null, slugs: ["s1:sb"] }, refs: [] },
  header: { type: "header", title: "Header", language: "en", urlValues: [], slugValues: [], tags: { document: "s1:h", draft: null, slugs: [] }, refs: [{ path: "links[0].url", to: "page-b", label: "B", within: "link", scope: "link" }] },
};
const reads = {
  a: [
    { doc: "page-a", from: null, at: null, fields: { title: ["A"] } },
    { doc: "header", from: null, at: null, fields: { title: ["Header"] } },
    { doc: "page-b", from: "header", at: "links[].url", fields: { _v: ["b"] } },
  ],
  b: [
    { doc: "page-b", from: null, at: null, fields: { title: ["B"] } },
    { doc: "header", from: null, at: null, fields: { title: ["Header"] } },
  ],
};
const run = (id, routesFile, bTags) => ({
  id, label: id, name: "synthetic", collectedAt: `2026-01-0${id === "v1" ? 1 : 2}T00:00:00.000Z`, source: routesFile,
  templates: [{ id: "page", label: "/{slug}", role: "page", route: "app/[slug]/page.tsx", queries: ["PAGE", "HEADER"] }],
  routes: [
    { id: "/a", template: "page", path: "/a", root: "page-a", params: { slug: "a" }, queries: [], tags: ["s1:sa", "s1:h", "s1:pb"], reads: reads.a },
    { id: "/b", template: "page", path: "/b", root: "page-b", params: { slug: "b" }, queries: [], tags: bTags, reads: reads.b },
  ],
});
const routesSpec = {
  name: "synthetic",
  documentTypes: ["page", "header"],
  templates: [{
    id: "page", label: "/{slug}", role: "page", route: "app/[slug]/page.tsx",
    queries: [
      { name: "PAGE", groq: "*[_type == \"page\" && slug.current == $slug][0]", predicted: [{ types: ["page"], class: "slug", use: "content", origin: "slug lookup", rule: "sync-tags 2" }] },
      { name: "HEADER", groq: "*[_id == \"header\"][0]{ title, links[]{ url->{ slug } } }", predicted: [
        { types: ["header"], class: "document", use: "content", origin: "_id lookup", rule: "sync-tags 1" },
        { types: ["page"], class: "document", use: "link", origin: "url->", rule: "dereference" },
      ] },
    ],
  }],
};

// The audit as collect.mjs leaves it: one collected file per run.
function syntheticAudit() {
  const dir = mkdtempSync(join(tmpdir(), "revalidation-audit-test-"));
  const routesFile = join(dir, "routes.json");
  writeFileSync(routesFile, JSON.stringify(routesSpec));
  const events = [{ id: "observed:0:header", source: "observed", label: "header", document: "header", tags: ["s1:h", "s1:th", "s1:all"] }];
  mkdirSync(join(dir, "runs"));
  for (const r of [run("v1", routesFile, ["s1:tp"]), run("v2", routesFile, ["s1:sb", "s1:h"])]) {
    writeFileSync(join(dir, `runs/${r.id}.collected.json`), JSON.stringify({
      format: "synctags-collected/2", generatedAt: r.collectedAt,
      target: { name: "synthetic", project: "p", dataset: "d", apiVersion: "v2026-10-22", perspective: "published" },
      tags, documents, events, run: r,
    }));
  }
  return dir;
}

test("relations, verdicts and impact of one run", () => {
  const dir = syntheticAudit();
  node("analyze.mjs", dir);
  const a = json(dir, "runs/v1.analysis.json");
  const cell = (r, d) => a.cells[r][d];
  assert.deepEqual([cell("/a", "page-a").rel, cell("/a", "page-a").reach], ["content", "slug"]);
  assert.deepEqual([cell("/a", "page-b").rel, cell("/a", "page-b").reach], ["link", "document"]);
  assert.deepEqual([cell("/b", "page-a").rel, cell("/b", "page-a").reach], [null, "type"]);
  assert.deepEqual([cell("/b", "header").rel, cell("/b", "header").reach], ["content", null]);
  assert.deepEqual(a.counts, { content: 3, link: 1, over: 1, missed: 1 });
  assert.deepEqual(a.impact.header.missed, ["/b"]);
  assert.deepEqual(a.impact["page-a"].hit.map((h) => [h.route, h.reach, h.rel]), [["/a", "slug", "content"], ["/b", "type", null]]);
  assert.deepEqual(a.cells["/a"]["page-b"].via.map((v) => [v.from, v.kind, v.label]), [["header", "link", "B"]]);
});

test("the prediction is checked against the run of its routes file", () => {
  const dir = syntheticAudit();
  node("analyze.mjs", dir);
  const index = json(dir, "analysis.json");
  assert.equal(index.format, "synctags-analysis/2");
  assert.equal(index.level, "fetch");
  assert.equal(index.prediction.cells.page.page.reach, "slug");
  const v1 = json(dir, "runs/v1.analysis.json");
  assert.equal(v1.prediction, "routes.json");
  // v1 measures the page type tag on /b and no tag for the header there: both differ.
  assert.deepEqual(v1.predictionCheck.map((d) => [d.type, d.measured.reach]).sort(), [["header", "document"], ["page", "type"]]);
  assert.equal(v1.predictionCheck.find((d) => d.type === "header").measured.missed, true);
  assert.deepEqual(json(dir, "runs/v2.analysis.json").predictionCheck, []);
  assert.deepEqual(index.runs.map((r) => [r.id, r.predictionDiffs]), [["v1", 2], ["v2", 0]]);
});

test("a publish is predicted to send the document, slug, type and any tags", () => {
  const dir = syntheticAudit();
  node("analyze.mjs", dir);
  const a = json(dir, "runs/v1.analysis.json");
  assert.deepEqual(a.predicted.header.tags, ["s1:h", "s1:th", "s1:all"]);
  assert.deepEqual(a.predicted["page-a"].tags, ["s1:pa", "s1:sa", "s1:tp", "s1:all"]);
  assert.deepEqual(a.events.filter((e) => e.kind === "observed").map((e) => e.id), ["observed:0:header"]);
});

test("an unchanged run is not analysed again", () => {
  const dir = syntheticAudit();
  node("analyze.mjs", dir);
  const out = node("analyze.mjs", dir);
  assert.match(out, /v1 \(unchanged\)/);
  assert.match(node("analyze.mjs", dir, "--all"), /v1: content/);
});

test("compare shows the documents whose reach changed", () => {
  const dir = syntheticAudit();
  node("analyze.mjs", dir);
  node("compare.mjs", dir, "v1", "v2");
  const c = json(dir, "compare-v1-v2.json");
  const changed = Object.fromEntries(c.changed.map((x) => [x.document, x]));
  assert.deepEqual(Object.keys(changed).sort(), ["header", "page-a"]);
  assert.deepEqual([changed["page-a"].before.over, changed["page-a"].after.over], [1, 0]);
  assert.deepEqual([changed.header.before.missed, changed.header.after.missed], [1, 0]);
  assert.deepEqual([c.routeStats.before.carrying.type, c.routeStats.after.carrying.type], [1, 0]);
});

test("a run id that cannot name a file is refused", () => {
  assert.throws(() => execFileSync(process.execPath, [resolve(SCRIPTS, "../sanity/collect.mjs"), "--artifacts", mkdtempSync(join(tmpdir(), "x-")), "--run", "../up"], { stdio: "pipe" }), /run id/);
});
