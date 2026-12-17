#!/usr/bin/env node
// Draws the conclusions (references/format.md, "analysis"). Two sources, either or both:
//   routes*.json              the agent's reading of the code, with the tags each query is
//                             predicted to carry: the prediction, template × document type
//                             (level code)
//   runs/<id>.collected.json  what was measured: route × document (level fetch and above)
// Writes runs/<id>.analysis.json per run, and analysis.json: the prediction and an index of
// the runs. A run is analysed again only when its collected file or its routes file is newer
// than its analysis, or with --all. Target-agnostic: everything it knows about the site comes
// from those files.
//
//   node analyze.mjs <artifacts dir> [--all]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";

import { byString, runFile, runIds } from "./runs.mjs";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { all: { type: "boolean" } },
});
const DIR = resolve(positionals[0] ?? ".");
const ids = runIds(DIR);
const hasRoutes = readdirSync(DIR).some((f) => /^routes(\.[\w-]+)?\.json$/.test(f));
if (!hasRoutes && !ids.length) {
  console.error(`${DIR} has neither routes.json nor runs/*.collected.json: nothing to analyse`);
  process.exit(1);
}

// Most selective first: the order a route's refresh is judged by.
const CLASSES = ["document", "slug", "type", "any"];
const USES = ["content", "link", "filter"];

// ---- prediction, from the code alone ------------------------------------------------------
// Each query in routes.json lists what it depends on: the document types, the class of tag
// the query gets for them, how it uses them, and the fragment that causes it. A publish of a
// document of type T sends its own tag, its slug tags, the tag of T and "any". So for one
// template and one type: the tags that reach a T publish are its "any" dependencies, its
// type dependencies on T, and its document or slug dependencies on T (only for the documents
// it actually points at). The broadest of them is what the template reacts to.
// A response that carries "any" carries it alone (sync-tags rules 6 and 9): in a query with an
// "any" dependency every other tagged dependency is "any" too, and `own` keeps the class its
// fragment gets once the cause of "any" is fixed.
// A query the app reads outside the tagged fetch (`tagged: false`) gets no tag at all, whatever
// its shape, so its dependencies are "none". `entry` is the cache entry the query runs in: the
// route, or a 'use cache' scope of its own with Cache Components (references/nextjs/routes.md).
const depsOf = (q) => {
  const tagged = q.tagged !== false;
  const entry = q.entry ?? "route";
  const all = tagged && (q.predicted ?? []).some((d) => d.class === "any");
  return (q.predicted ?? []).map((d) =>
    !tagged
      ? { ...d, class: "none", query: q.name, entry }
      : all && d.class !== "any" && CLASSES.includes(d.class)
        ? { ...d, class: "any", own: d.class, query: q.name, entry }
        : { ...d, query: q.name, entry },
  );
};
function predict(spec) {
  const types =
    spec.documentTypes ??
    [
      ...new Set(
        spec.templates.flatMap((t) =>
          t.queries.flatMap((q) => (q.predicted ?? []).flatMap((d) => d.types ?? [])),
        ),
      ),
    ]
      .filter((t) => t !== "*")
      .toSorted(byString);
  const cells = {};
  const risks = [];
  for (const tpl of spec.templates) {
    const deps = tpl.queries.flatMap(depsOf);
    const row = {};
    for (const type of types) {
      // "any" reaches every type; a dependency made "any" by its query stays with its own types,
      // since the query's own "any" dependency already reaches the rest.
      const mine = deps.filter(
        (d) =>
          (d.class === "any" && !d.own) ||
          (d.types ?? []).includes(type) ||
          (d.types ?? []).includes("*"),
      );
      if (!mine.length) continue;
      const tagging = mine.filter((d) => CLASSES.includes(d.class));
      // How the template uses documents of this type: only from dependencies that name it.
      const shown = mine.filter(
        (d) => (d.types ?? []).includes(type) && (d.use === "content" || d.use === "link"),
      );
      // A query that lists the whole type (a type or "any" tag) shows every document of it, so
      // only the tags of the cache entries it runs in refresh them. Otherwise some documents of
      // the type are not shown, and the tags of the whole route reach those.
      const shownIn = new Set(shown.map((d) => d.entry));
      const scoped = tagging.filter((d) => shownIn.has(d.entry));
      const pool = shown.some((d) => d.class === "type" || d.class === "any") ? scoped : tagging;
      const reach = CLASSES.toReversed().find((c) => pool.some((d) => d.class === c)) ?? null;
      const cover = CLASSES.find((c) => pool.some((d) => d.class === c)) ?? null;
      const rel = USES.slice(0, 2).find((u) => shown.some((d) => d.use === u)) ?? null;
      // A dependency that reaches the route with no tag at all (predict.md, "none"), with
      // nothing broader covering the type in the same cache entry: a tag of another entry
      // re-renders that entry, not this one.
      const lost = mine.filter(
        (d) =>
          d.class === "none" &&
          !tagging.some((t) => t.entry === d.entry && (t.class === "type" || t.class === "any")),
      );
      const missed = lost.length > 0;
      row[type] = {
        rel,
        reach: missed ? null : reach,
        cover,
        deps: mine.map(({ query, types: _t, entry, ...d }) => ({
          query,
          ...d,
          ...(entry === "route" ? {} : { entry }),
        })),
      };
      if (missed) risks.push({ template: tpl.id, type, deps: lost.map((d) => d.origin) });
    }
    cells[tpl.id] = row;
  }
  return {
    templates: spec.templates.map(({ id, label, role, route }) => ({
      id,
      label: label ?? id,
      role,
      route: route ?? null,
    })),
    types,
    cells,
    risks,
  };
}
// One prediction per routes file: routes.json, any routes.<name>.json beside it (a rewritten
// set of queries, to compare before collecting), and the file each collected run came from.
// The run's source is a path on the machine that collected it; when it is not there, the file
// of the same name in the artifacts folder stands in.
const sourceOf = (src) =>
  src && existsSync(src)
    ? src
    : src && existsSync(resolve(DIR, basename(src)))
      ? resolve(DIR, basename(src))
      : null;
const routeFiles = new Map();
for (const f of readdirSync(DIR).filter((name) => /^routes(\.[\w-]+)?\.json$/.test(name)))
  routeFiles.set(f, resolve(DIR, f));
const meta = new Map();
for (const id of ids) {
  // Only the head of the run is needed here; the whole file is read once, when it is analysed.
  const c = JSON.parse(readFileSync(runFile(DIR, id, "collected"), "utf8"));
  const src = sourceOf(c.run.source);
  if (src) routeFiles.set(basename(src), src);
  meta.set(id, {
    id,
    label: c.run.label ?? id,
    name: c.run.name ?? null,
    collectedAt: c.run.collectedAt,
    source: c.run.source ? basename(c.run.source) : null,
    routes: c.run.routes.length,
    target: c.target,
    sourceFile: src,
  });
}
const predictions = {};
for (const [key, file] of routeFiles) {
  const spec = JSON.parse(readFileSync(file, "utf8"));
  if (spec.templates?.some((t) => t.queries.some((q) => q.predicted)))
    predictions[key] = { source: key, ...predict(spec) };
}
const prediction = predictions["routes.json"] ?? Object.values(predictions)[0] ?? null;

// Revalidated templates only: a build-only template's tags cost nothing.
const broadOf = (p) =>
  Object.entries(p.cells)
    .filter(([t]) => p.templates.find((x) => x.id === t)?.role !== "build")
    .flatMap(([t, row]) =>
      Object.entries(row)
        .filter(([, c]) => c.reach === "type" || c.reach === "any")
        .map(([ty]) => `${t}×${ty}`),
    );
function summarise(p) {
  const n = { content: 0, link: 0, over: 0, missed: 0 };
  for (const row of Object.values(p.cells))
    for (const c of Object.values(row)) n[!c.reach ? "missed" : !c.rel ? "over" : c.rel]++;
  return `  prediction ${p.source}: ${Object.keys(p.cells).length} templates × ${p.types.length} types; content ${n.content}, link ${n.link}, invalidated without showing ${n.over}, never refreshed ${n.missed}; broad in revalidated templates: ${broadOf(p).length}`;
}

for (const p of Object.values(predictions)) console.log(summarise(p));
if (!prediction)
  console.log(
    "  no routes file has predicted tags: annotate the queries (references/sanity/predict.md)",
  );

// ---- one run, from its collected file --------------------------------------------------------

const norm = (path) => path.replace(/\[\d+\]/g, "[]");
const strongest = (keys, pick) => keys.map(pick).filter((x) => x && x !== "none");

function analyseRun(collected) {
  const { tags, documents } = collected;
  const classOf = (t) => tags[t]?.class ?? "unknown";
  const anyTag = Object.keys(tags).find((t) => tags[t].class === "any");
  const typeTag = Object.fromEntries(
    Object.entries(tags)
      .filter(([, v]) => v.class === "type")
      .map(([t, v]) => [v.ref, t]),
  );

  // What a publish of the document sends (references/sanity/sync-tags.md): its document
  // tag, its slug tag, its type tag, "any document". A Studio publish adds the draft tag.
  const predicted = Object.fromEntries(
    Object.entries(documents).map(([id, d]) => [
      id,
      {
        tags: [d.tags?.document, ...(d.tags?.slugs ?? []), typeTag[d.type], anyTag].filter(Boolean),
        draftTag: d.tags?.draft ?? null,
      },
    ]),
  );

  const events = [
    ...collected.events.map((e) => ({ ...e, kind: "observed" })),
    ...Object.entries(predicted).map(([id, p]) => ({
      id: `predicted:${id}`,
      kind: "predicted",
      label: id,
      document: id,
      tags: p.tags,
      draftTag: p.draftTag,
    })),
  ];

  // A read is a link when every value it took from the document is one a URL is built from:
  // a slug field's value or the language. Anything else (a title, a body) is content.
  function readKind(read) {
    const d = documents[read.doc];
    const urlish = new Set([...(d.urlValues ?? []), d.language].filter(Boolean));
    for (const [path, values] of Object.entries(read.fields)) {
      const last = path.split(".").at(-1).replace(/\[\]$/, "");
      if (last.startsWith("_") && last !== "_v") continue;
      if (values.some((v) => !urlish.has(v))) return "content";
    }
    return "link";
  }

  // The most selective class the route shares with the document's publish, or null. A route
  // split into cache entries (collect.mjs, `entries`) refreshes a document it shows only
  // through the tags of the entries that read it; `entries` is null otherwise.
  function cover(route, docId, entries = null) {
    const own = entries ? [...new Set(entries.flatMap((e) => route.entries?.[e] ?? []))] : route.tags;
    const shared = own.filter((t) => predicted[docId].tags.includes(t));
    const best = CLASSES.find((c) => shared.some((t) => classOf(t) === c)) ?? null;
    // The broadest shared class is what the route actually reacts to: with a type tag shared,
    // its own _id tag narrows nothing. The most selective one says what would still cover the
    // pair if the broader tags went away.
    const broadest = CLASSES.toReversed().find((c) => shared.some((t) => classOf(t) === c)) ?? null;
    return { cover: best, reach: broadest, shared };
  }

  // Where in the referring document a link comes from: the reference whose path matches the
  // read, with its label and the section it sits in. When the query took a language version
  // of the referenced document, the reference points at the original, and the via says so.
  function describeVia(from, at, docId) {
    const refs = documents[from]?.refs ?? [];
    const exact = refs.filter((r) => r.to === docId);
    const pick = exact.find((r) => norm(r.path) === at || norm(r.path).startsWith(at)) ?? exact[0];
    if (pick) return { path: pick.path, label: pick.label, scope: pick.scope };
    const sib = refs.find((r) => documents[r.to]?.translations?.includes(docId));
    if (sib) return { path: sib.path, label: sib.label, scope: sib.scope, translationOf: sib.to };
    return {};
  }

  const run = collected.run;
  const roleOf = Object.fromEntries(run.templates.map((t) => [t.id, t.role]));
  const cells = {};
  const routes = {};
  const agg = {};
  const bump = (row, col, key) => {
    const r = (agg[row] ??= {});
    const c = (r[col] ??= {});
    c[key] = (c[key] ?? 0) + 1;
  };

  for (const route of run.routes) {
    const rel = {};
    for (const read of route.reads) {
      const k = readKind(read);
      const cur = (rel[read.doc] ??= { rel: "link", via: [], entries: new Set() });
      if (k === "content") cur.rel = "content";
      if (route.entries) cur.entries.add(read.entry ?? "route");
      if (
        read.from &&
        cur.via.length < 6 &&
        !cur.via.some((v) => v.from === read.from && v.at === read.at)
      )
        cur.via.push({
          from: read.from,
          at: read.at,
          kind: k,
          ...describeVia(read.from, read.at, read.doc),
        });
      if (!read.from) cur.root = true;
    }
    const row = {};
    for (const docId of Object.keys(documents)) {
      const r = rel[docId];
      const c = cover(route, docId, route.entries && r ? [...r.entries] : null);
      if (!r && !c.cover) continue;
      row[docId] = {
        rel: r?.rel ?? null,
        reach: c.reach,
        cover: c.cover,
        shared: c.shared,
        ...(r?.root ? { root: true } : {}),
        ...(r?.via.length ? { via: r.via } : {}),
      };
      const key = `${r?.rel ?? "none"}:${c.reach ?? "none"}`;
      const type = `type:${documents[docId].type}`;
      bump(route.id, type, key);
      bump(`template:${route.template}`, docId, key);
      bump(`template:${route.template}`, type, key);
    }
    cells[route.id] = row;
    const byClass = {};
    for (const t of route.tags) byClass[classOf(t)] = (byClass[classOf(t)] ?? 0) + 1;
    routes[route.id] = {
      revalidated: roleOf[route.template] !== "build",
      shows: Object.keys(rel).length,
      tagsByClass: byClass,
    };
  }

  // Per document: which routes its publish invalidates, through which class, and which
  // routes show it without being invalidated.
  const impact = {};
  for (const docId of Object.keys(documents)) {
    const hit = [];
    const missed = [];
    for (const route of run.routes) {
      if (!routes[route.id].revalidated) continue;
      const c = cells[route.id][docId];
      if (c?.reach) hit.push({ route: route.id, reach: c.reach, cover: c.cover, rel: c.rel });
      else if (c?.rel) missed.push(route.id);
    }
    impact[docId] = { hit, missed };
  }

  const result = { cells, routes, aggregates: agg, impact };

  // The run against the prediction of the routes file it was collected from, per template and
  // document type: the broadest class and the strongest use each says. A difference means the
  // tag rules work differently on this project, or the reading of the code missed something.
  const key = run.source ? basename(run.source) : null;
  const p = key && predictions[key];
  let predictionCheck = null;
  if (p) {
    predictionCheck = [];
    for (const [tpl, row] of Object.entries(p.cells)) {
      const measuredRow = result.aggregates[`template:${tpl}`] ?? {};
      for (const type of p.types) {
        const c = row[type];
        const keys = Object.keys(measuredRow[`type:${type}`] ?? {});
        const mReach =
          CLASSES.toReversed().find((k) => strongest(keys, (x) => x.split(":")[1]).includes(k)) ??
          null;
        const mRel =
          ["content", "link"].find((u) => strongest(keys, (x) => x.split(":")[0]).includes(u)) ??
          null;
        // A pair shown and never refreshed, where the prediction says the type is covered: the
        // broadest class can agree while one route lost its tag.
        const mMissed = keys.some((k) => !k.startsWith("none:") && k.endsWith(":none"));
        // Predicted never refreshed, measured so on some routes: the documents of the type that
        // are not shown may still be reached, which the prediction does not try to say.
        const bothMissed = c?.rel && !c.reach && mMissed && c.rel === mRel;
        if (
          !bothMissed &&
          ((c?.reach ?? null) !== mReach || (c?.rel ?? null) !== mRel || (c?.reach && mMissed))
        )
          predictionCheck.push({
            template: tpl,
            type,
            predicted: { reach: c?.reach ?? null, rel: c?.rel ?? null },
            measured: { reach: mReach, rel: mRel, ...(mMissed ? { missed: true } : {}) },
          });
      }
    }
  }

  const counts = { content: 0, link: 0, over: 0, missed: 0 };
  for (const row of Object.values(result.cells))
    for (const c of Object.values(row)) {
      if (c.rel && !c.cover) counts.missed++;
      else if (!c.rel) counts.over++;
      else counts[c.rel]++;
    }
  return {
    format: "synctags-run-analysis/2",
    generatedAt: new Date().toISOString(),
    from: { collected: collected.generatedAt },
    id: run.id,
    prediction: p ? key : null,
    predictionCheck,
    predicted,
    events,
    counts,
    ...result,
  };
}

// ---- every run, then the index -----------------------------------------------------------------

const mtime = (f) => (f && existsSync(f) ? statSync(f).mtimeMs : 0);
const index = [];
for (const id of ids) {
  const m = meta.get(id);
  const inFile = runFile(DIR, id, "collected");
  const outFile = runFile(DIR, id, "analysis");
  const stale = args.all || mtime(outFile) < Math.max(mtime(inFile), mtime(m.sourceFile));
  let a;
  if (stale) {
    a = analyseRun(JSON.parse(readFileSync(inFile, "utf8")));
    writeFileSync(outFile, JSON.stringify(a) + "\n");
  } else a = JSON.parse(readFileSync(outFile, "utf8"));
  index.push({
    id,
    label: m.label,
    name: m.name,
    collectedAt: m.collectedAt,
    source: m.source,
    target: m.target,
    routes: m.routes,
    prediction: a.prediction,
    predictionDiffs: a.predictionCheck?.length ?? null,
    counts: a.counts,
  });
  console.log(
    `  ${id}${stale ? "" : " (unchanged)"}: content ${a.counts.content}, link ${a.counts.link}, invalidated without showing ${a.counts.over}, shown and never refreshed ${a.counts.missed}`,
  );
  if (a.prediction)
    console.log(
      `    against prediction ${a.prediction}: ${a.predictionCheck.length ? `${a.predictionCheck.length} template × type cells differ` : "every template × type cell agrees"}`,
    );
}
index.sort((a, b) => String(a.collectedAt).localeCompare(String(b.collectedAt)));

const analysis = {
  format: "synctags-analysis/2",
  generatedAt: new Date().toISOString(),
  level: ids.length ? "fetch" : "code",
  classes: CLASSES,
  from: { routes: [...routeFiles.keys()] },
  prediction,
  predictions,
  runs: index,
};
writeFileSync(resolve(DIR, "analysis.json"), JSON.stringify(analysis, null, 2) + "\n");
console.log(resolve(DIR, "analysis.json"));
