#!/usr/bin/env node
// Before and after: two analysed runs of one audit, compared on the routes and documents both
// have, so editors publishing between the two collects do not show up as an effect of the fix.
// What only one run has is listed, not counted. Reads runs/<id>.analysis.json and
// runs/<id>.collected.json; writes compare-<before>-<after>.json.
//
//   node compare.mjs <artifacts dir> <before run> <after run>
//
// Prints the path it wrote and a summary: route and document sets, tags per route, routes
// carrying type or "all" tags, routes each publish reaches by document type, and how many
// documents' publishes changed reach.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { byString, runFile } from "./runs.mjs";

const [dirArg, beforeId, afterId] = process.argv.slice(2);
if (!dirArg || !beforeId || !afterId) {
  console.error("usage: node compare.mjs <artifacts dir> <before run> <after run>");
  process.exit(1);
}
const DIR = resolve(dirArg);
function load(id) {
  const a = runFile(DIR, id, "analysis");
  const c = runFile(DIR, id, "collected");
  if (!existsSync(a) || !existsSync(c))
    throw new Error(`run "${id}" is not analysed: run collect.mjs and analyze.mjs first`);
  const collected = JSON.parse(readFileSync(c, "utf8"));
  return {
    analysis: JSON.parse(readFileSync(a, "utf8")),
    documents: collected.documents,
    routes: collected.run.routes,
  };
}
const before = load(beforeId);
const after = load(afterId);

const split = (a, b) => ({
  shared: a.filter((x) => b.includes(x)),
  onlyBefore: a.filter((x) => !b.includes(x)),
  onlyAfter: b.filter((x) => !a.includes(x)),
});
const routeSets = split(Object.keys(before.analysis.routes), Object.keys(after.analysis.routes));
const docSets = split(Object.keys(before.documents), Object.keys(after.documents));
const sharedRoutes = new Set(
  routeSets.shared.filter(
    (r) => before.analysis.routes[r].revalidated && after.analysis.routes[r].revalidated,
  ),
);

const median = (xs) => {
  if (!xs.length) return null;
  const s = xs.toSorted((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// Per run, over the shared revalidated routes: tags per route, and routes carrying each class.
function routeStats(run) {
  const tagCounts = [];
  const carrying = { document: 0, slug: 0, type: 0, any: 0 };
  for (const id of sharedRoutes) {
    const byClass = run.analysis.routes[id].tagsByClass;
    tagCounts.push(Object.values(byClass).reduce((a, b) => a + b, 0));
    for (const k of Object.keys(carrying)) if (byClass[k]) carrying[k]++;
  }
  return { medianTags: median(tagCounts), carrying };
}

// Per shared document: of the shared revalidated routes, how many its publish reaches, how
// many of those do not use it, show it, only link to it; and how many show it unrefreshed.
function reachOf(run, doc) {
  const imp = run.analysis.impact[doc] ?? { hit: [], missed: [] };
  const hit = imp.hit.filter((h) => sharedRoutes.has(h.route));
  return {
    hit: hit.length,
    over: hit.filter((h) => !h.rel).length,
    content: hit.filter((h) => h.rel === "content").length,
    link: hit.filter((h) => h.rel === "link").length,
    missed: imp.missed.filter((r) => sharedRoutes.has(r)).length,
  };
}

const changed = [];
const byType = {};
for (const doc of docSets.shared) {
  const type = after.documents[doc].type;
  const b = reachOf(before, doc);
  const a = reachOf(after, doc);
  (byType[type] ??= { before: [], after: [] }).before.push(b.hit);
  byType[type].after.push(a.hit);
  if (Object.keys(a).some((k) => a[k] !== b[k]))
    changed.push({ document: doc, type, before: b, after: a });
}
changed.sort((x, y) => x.after.hit - x.before.hit - (y.after.hit - y.before.hit));

const result = {
  format: "synctags-compare/1",
  generatedAt: new Date().toISOString(),
  before: beforeId,
  after: afterId,
  routes: {
    shared: routeSets.shared.length,
    comparedRevalidated: sharedRoutes.size,
    onlyBefore: routeSets.onlyBefore,
    onlyAfter: routeSets.onlyAfter,
  },
  documents: {
    shared: docSets.shared.length,
    onlyBefore: docSets.onlyBefore,
    onlyAfter: docSets.onlyAfter,
  },
  routeStats: { before: routeStats(before), after: routeStats(after) },
  publishByType: Object.fromEntries(
    Object.entries(byType)
      .toSorted((a, b) => byString(a[0], b[0]))
      .map(([t, v]) => [
        t,
        {
          documents: v.before.length,
          medianHitBefore: median(v.before),
          medianHitAfter: median(v.after),
        },
      ]),
  ),
  changed,
};
const out = resolve(DIR, `compare-${beforeId}-${afterId}.json`);
writeFileSync(out, JSON.stringify(result, null, 2) + "\n");

console.log(out);
const moved =
  routeSets.onlyBefore.length +
  routeSets.onlyAfter.length +
  docSets.onlyBefore.length +
  docSets.onlyAfter.length;
if (moved)
  console.log(
    `  the dataset moved between the runs: ${routeSets.onlyBefore.length}/${routeSets.onlyAfter.length} routes and ${docSets.onlyBefore.length}/${docSets.onlyAfter.length} documents only before/after; counted on what both share`,
  );
const s = result.routeStats;
console.log(
  `  ${sharedRoutes.size} revalidated routes compared; median tags per route ${s.before.medianTags} → ${s.after.medianTags}; routes carrying a type tag ${s.before.carrying.type} → ${s.after.carrying.type}, "all" ${s.before.carrying.any} → ${s.after.carrying.any}`,
);
for (const [t, v] of Object.entries(result.publishByType))
  if (v.medianHitBefore !== v.medianHitAfter)
    console.log(
      `  a ${t} publish reaches a median of ${v.medianHitBefore} → ${v.medianHitAfter} routes`,
    );
const lost = changed.filter((c) => c.after.missed > c.before.missed);
console.log(
  `  ${changed.length} documents changed reach${lost.length ? `; ${lost.length} now shown and never refreshed somewhere: ${lost.map((c) => c.document).join(", ")}` : ""}`,
);
