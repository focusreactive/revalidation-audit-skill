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

// The prediction from the agent's annotations, for the measured shapes of sync-tags.md rules 4,
// 5, 6 and 12: each template is one query, annotated per fragment as predict.md says.
function predictionOf(templates) {
  const dir = mkdtempSync(join(tmpdir(), "revalidation-audit-test-"));
  writeFileSync(join(dir, "routes.json"), JSON.stringify({
    name: "shapes", documentTypes: ["author", "post", "page", "settings"],
    templates: templates.map(([id, groq, predicted]) => ({ id, role: "page", queries: [{ name: id, groq, predicted }] })),
  }));
  node("analyze.mjs", dir);
  return json(dir, "analysis.json").prediction;
}
const dep = (types, cls, use, origin, rule) => ({ types, class: cls, use, origin, rule });
const reachCover = (p, tpl) => Object.fromEntries(Object.entries(p.cells[tpl]).map(([type, c]) => [type, [c.reach, c.cover]]));

test("a filter with neither a selector nor _type makes its whole query any (rule 6)", () => {
  const p = predictionOf([
    ["sibling", '{"a": *[_id == "settings"][0], "posts": *[references("settings")]{_id}}', [
      dep(["settings"], "document", "content", '*[_id == "settings"]', "sync-tags 1"),
      dep(["post"], "any", "content", '*[references("settings")]: no selector, no _type', "sync-tags 6"),
    ]],
    ["reverse", '*[_type == "author" && slug.current == $slug][0]{ name, "posts": *[references(^._id)]{title} }', [
      dep(["author"], "slug", "content", "slug.current == $slug", "sync-tags 1"),
      dep(["post"], "any", "content", "*[references(^._id)]: no selector, no _type", "sync-tags 6"),
    ]],
    ["deref", '*[defined(author)]{_id, "a": author->name}', [
      dep(["post"], "any", "content", "*[defined(author)]: no selector, no _type", "sync-tags 6"),
      dep(["author"], "document", "content", "author->", "dereference"),
    ]],
  ]);
  // Every type is reached through "any", and no part keeps a narrower cover.
  for (const tpl of ["sibling", "reverse", "deref"])
    for (const [type, [reach, cover]] of Object.entries(reachCover(p, tpl)))
      assert.deepEqual([reach, cover], ["any", "any"], `${tpl} × ${type}`);
  // The fragment's own class is kept, as what adding _type restores, and only on its own types.
  const own = p.cells.reverse.author.deps.find((d) => d.origin === "slug.current == $slug");
  assert.deepEqual([own.class, own.own], ["any", "slug"]);
  assert.equal(p.cells.reverse.settings.deps.some((d) => d.own), false);
  assert.deepEqual(p.risks, []);
});

test("_type on that filter gives the type tag and the other parts keep theirs (rule 6)", () => {
  const p = predictionOf([
    ["reverse", '*[_id == $id][0]{ name, "posts": *[_type == "post" && references(^._id)]{_id} }', [
      dep(["author"], "document", "content", "_id == $id", "sync-tags 1"),
      dep(["post"], "type", "content", '*[_type == "post" && references(^._id)]', "sync-tags 5"),
    ]],
  ]);
  assert.deepEqual(reachCover(p, "reverse"), { author: ["document", "document"], post: ["type", "type"] });
});

test("the empty-slug check gets the type tag (rule 12)", () => {
  const p = predictionOf([
    ["page", '*[_type == "page" && (slug.current == $slug || !defined(slug.current))][0]', [
      dep(["page"], "type", "content", "slug.current == $slug || !defined(slug.current): an operand is not a selector", "sync-tags 12"),
    ]],
  ]);
  assert.deepEqual(reachCover(p, "page"), { page: ["type", "type"] });
});

test("a correlated filter with no _type makes its query any (rules 4, 5)", () => {
  const p = predictionOf([
    ["count", '*[count(*[_id == "settings" && relatedId == ^._id]) > 0]', [
      dep(["settings"], "document", "filter", '*[_id == "settings" && ...]', "sync-tags 5"),
      dep(["post"], "any", "content", "count(...) > 0: no selector, no _type", "sync-tags 6"),
    ]],
    ["projection", '*[_id == "settings"][0]{"posts": *[references(^._id)]}', [
      dep(["settings"], "document", "content", '*[_id == "settings"]', "sync-tags 1"),
      dep(["post"], "any", "content", "*[references(^._id)]: no selector, no _type", "sync-tags 6"),
    ]],
  ]);
  assert.deepEqual(reachCover(p, "count").settings, ["any", "any"]);
  assert.deepEqual(reachCover(p, "projection").settings, ["any", "any"]);
});

test("content read with no sync tag is predicted never refreshed", () => {
  const p = predictionOf([
    ["untagged", "*[_type == \"author\"]", [dep(["author"], "none", "content", "a plain client.fetch outside sanityFetch", "fetch")]],
  ]);
  assert.equal(p.cells.untagged.author.reach, null);
  assert.deepEqual(p.risks, [{ template: "untagged", type: "author", deps: ["a plain client.fetch outside sanityFetch"] }]);
});

// Cache Components: every 'use cache' scope is a cache entry of its own. A tag of one entry
// re-renders that entry and the route's shell, not a sibling entry (measured on Next.js 16.5,
// next-sanity 13.5: references/nextjs/routes.md).
function entryPrediction(queries) {
  const dir = mkdtempSync(join(tmpdir(), "revalidation-audit-test-"));
  writeFileSync(join(dir, "routes.json"), JSON.stringify({
    name: "entries", documentTypes: ["person", "movie", "screening", "category"],
    templates: [{ id: "person", role: "page", queries }],
  }));
  node("analyze.mjs", dir);
  return json(dir, "analysis.json").prediction;
}

test("content read untagged in its own cache entry is never refreshed by another entry's any", () => {
  const p = entryPrediction([
    { name: "PERSON", entry: "Person", groq: '*[_type == "person" && slug.current == $slug][0]{ "movies": *[references(^._id)] }', predicted: [
      dep(["person"], "slug", "content", "slug.current == $slug", "sync-tags 1"),
      dep(["movie"], "any", "content", "*[references(^._id)]", "sync-tags 6"),
    ] },
    { name: "FOOTER", entry: "Footer", tagged: false, groq: '*[_type == "screening"]{ title }', predicted: [
      dep(["screening"], "type", "content", "client.fetch in Footer, outside sanityFetch", "sync-tags 1"),
    ] },
  ]);
  // A tagged: false query gets no tag whatever its shape.
  assert.equal(p.cells.person.screening.deps.find((d) => d.query === "FOOTER").class, "none");
  assert.equal(p.cells.person.screening.reach, null);
  assert.deepEqual(p.risks.map((r) => [r.template, r.type]), [["person", "screening"]]);
});

test("without entries, untagged content is covered by any the route carries", () => {
  const p = entryPrediction([
    { name: "PERSON", groq: "…", predicted: [dep(["movie"], "any", "content", "*[references(^._id)]", "sync-tags 6")] },
    { name: "FOOTER", tagged: false, groq: "…", predicted: [dep(["screening"], "none", "content", "client.fetch", "fetch")] },
  ]);
  assert.equal(p.cells.person.screening.reach, "any");
  assert.deepEqual(p.risks, []);
});

test("a type listed in its own entry is reached through that entry's tags", () => {
  const p = entryPrediction([
    { name: "PERSON", entry: "Person", groq: "…", predicted: [dep(["movie"], "any", "content", "*[references(^._id)]", "sync-tags 6")] },
    { name: "NAV", entry: "Nav", groq: '*[_type == "category"]', predicted: [dep(["category"], "type", "content", '*[_type == "category"]', "sync-tags 1")] },
  ]);
  assert.equal(p.cells.person.category.reach, "type");
});

test("a measured route split into entries refreshes a document only through the entries that read it", () => {
  const dir = syntheticAudit();
  const file = join(dir, "runs/v1.collected.json");
  const c = JSON.parse(readFileSync(file, "utf8"));
  // /b carries the page type tag in its "Page" entry; the header is read in a "Header" entry
  // that the app fetches untagged. Without entries the type tag would not cover the header
  // either (other type); give /b "any" in the Page entry to show that it still does not.
  const b = c.run.routes.find((r) => r.id === "/b");
  b.tags = ["s1:all"];
  b.entries = { Page: ["s1:all"], Header: [] };
  b.reads = b.reads.map((r) => ({ ...r, entry: r.doc === "header" ? "Header" : "Page" }));
  writeFileSync(file, JSON.stringify(c));
  node("analyze.mjs", dir, "--all");
  const a = json(dir, "runs/v1.analysis.json");
  assert.deepEqual([a.cells["/b"].header.rel, a.cells["/b"].header.reach], ["content", null]);
  assert.deepEqual([a.cells["/b"]["page-b"].rel, a.cells["/b"]["page-b"].reach], ["content", "any"]);
  // A document /b does not show is still reached through the route's tags.
  assert.deepEqual([a.cells["/b"]["page-a"].rel, a.cells["/b"]["page-a"].reach], [null, "any"]);
  assert.deepEqual(a.impact.header.missed, ["/b"]);
});

test("a run id that cannot name a file is refused", () => {
  assert.throws(() => execFileSync(process.execPath, [resolve(SCRIPTS, "../sanity/collect.mjs"), "--artifacts", mkdtempSync(join(tmpdir(), "x-")), "--run", "../up"], { stdio: "pipe" }), /run id/);
});
