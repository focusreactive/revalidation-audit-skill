#!/usr/bin/env node
// Runs what routes.json describes against the dataset and writes the facts to
// <artifacts>/runs/<run>.collected.json (references/format.md). Mechanical only: which routes exist,
// which queries they run and how their params are found is decided by the agent and written
// in routes.json; this script never reads the project's code.
//
//   node collect.mjs --artifacts <dir> [--routes <file>] [--run <id>] [--label <text>]
//
// --routes defaults to <artifacts>/routes.json, --run to "current". Running it again with the
// same --run replaces that run's file, so "before" and "after" a fix are two run ids. Prints the
// path of the file it wrote and one summary line.
//
// Project-specific parts live in <artifacts>/hooks.mjs, copied from templates/hooks.mjs
// when the declarative fields of routes.json are not enough. The agent edits that file;
// this one stays the same for every project.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { ensure, loadPermissions, PermissionError } from "../core/permissions.mjs";
import { byString, runFile } from "../core/runs.mjs";
import { client } from "./client.mjs";

const { values: args } = parseArgs({
  options: {
    artifacts: { type: "string" },
    routes: { type: "string" },
    run: { type: "string", default: "current" },
    label: { type: "string" },
  },
});
if (!args.artifacts) {
  console.error(
    "usage: node collect.mjs --artifacts <dir> [--routes <file>] [--run <id>] [--label <text>]",
  );
  process.exit(1);
}
const DIR = resolve(args.artifacts);
try {
  runFile(DIR, args.run, "collected");
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const readJson = (file, fallback) =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;

let perms;
try {
  perms = loadPermissions(DIR);
  ensure(perms, "fetch", "collecting: every fact here comes from a query against the dataset");
} catch (err) {
  if (!(err instanceof PermissionError)) throw err;
  console.error(err.message);
  process.exit(2);
}
const sanity = client(perms);
const query = (groq, params) => sanity.query(groq, params);

const ROUTES_FILE = resolve(args.routes ?? resolve(DIR, "routes.json"));
if (!existsSync(ROUTES_FILE)) {
  console.error(
    `${ROUTES_FILE} is missing: the agent writes it at level "code" (references/method.md)`,
  );
  process.exit(1);
}
const routesSpec = JSON.parse(readFileSync(ROUTES_FILE, "utf8"));
const hooksFile = resolve(DIR, "hooks.mjs");
const hooks = existsSync(hooksFile) ? await import(pathToFileURL(hooksFile).href) : {};

// ---- helpers ------------------------------------------------------------------------------

async function pool(items, size, fn) {
  const out = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

// The query with `_id` added to every projection, and every bare `x->field` turned into a
// projection, so the result says which document each value came from. Filters are untouched.
function instrument(groq) {
  let out = "";
  for (let i = 0; i < groq.length; i++) {
    const c = groq[i];
    if (c === '"' || c === "'") {
      const end = groq.indexOf(c, i + 1);
      out += groq.slice(i, end + 1);
      i = end;
      continue;
    }
    if (c === "{") {
      out += '{"_id": _id, ';
      continue;
    }
    if (c === "-" && groq[i + 1] === ">") {
      const m = /^->\s*([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*)/.exec(groq.slice(i));
      if (m) {
        out += `->{"_id": _id, "_v": ${m[1]}}`;
        i += m[0].length - 1;
        continue;
      }
    }
    out += c;
  }
  return out;
}

// Every place a document appears in an instrumented result: the document it was reached from,
// and the scalar values read from it, by path relative to it.
function collectReads(value, owner, path, out, known) {
  if (Array.isArray(value))
    return value.forEach((v) => collectReads(v, owner, `${path}[]`, out, known));
  if (value && typeof value === "object") {
    if (typeof value._id === "string" && known[value._id]) {
      const node = {
        doc: value._id,
        from: owner?.doc ?? null,
        at: owner ? path : null,
        fields: {},
      };
      out.push(node);
      for (const [k, v] of Object.entries(value))
        if (k !== "_id") collectReads(v, node, k, out, known);
      return;
    }
    for (const [k, v] of Object.entries(value))
      collectReads(v, owner, path ? `${path}.${k}` : k, out, known);
    return;
  }
  if (!owner || value === null || value === undefined) return;
  const list = (owner.fields[path] ??= []);
  const v = typeof value === "string" && value.length > 80 ? value.slice(0, 80) + "…" : value;
  if (list.length < 3 && !list.includes(v)) list.push(v);
}

// References with the field they sit in; the values of slug-typed fields (a URL is built from
// those, so a projection that reads nothing else reads a link, not content); and the values
// at paths ending in `slug.current`, the only ones a publish sends a slug tag for, at any depth.
function walk(value, path, ancestors, refs, urlValues, slugValues) {
  if (Array.isArray(value))
    return value.forEach((v, i) => walk(v, `${path}[${i}]`, ancestors, refs, urlValues, null));
  if (!value || typeof value !== "object") return;
  if (value._type === "slug" && value.current) urlValues.add(value.current);
  if (slugValues && /(^|\.)slug$/.test(path) && typeof value.current === "string")
    slugValues.add(value.current);
  if (typeof value._ref === "string" && ancestors.length) {
    const inner = ancestors.slice(1);
    const owner = inner
      .toReversed()
      .find((a) => a.label || a.title || (a._type && a._type !== "reference"));
    refs.push({
      path,
      to: value._ref,
      label: owner?.label ?? owner?.title ?? null,
      within: owner?._type ?? null,
      scope: inner[0]?._type ?? null,
    });
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    if (k.startsWith("_")) continue;
    walk(v, path ? `${path}.${k}` : k, [...ancestors, value], refs, urlValues, slugValues);
  }
}

// "/{language}{pathname}" with values from the params and the row they came from; then
// doubled and trailing slashes are dropped, so "/en" + "/" is "/en".
function fillPath(template, values) {
  const filled = template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? `{${k}}`);
  return filled.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");
}

// ---- documents and what each tag stands for ------------------------------------------------

const ignore = routesSpec.ignoreTypes ?? [];
const { result: full } = await query(
  `*[!(_id in path("drafts.**")) && !(_type in $ignore) && !(_id in path("_.**"))] | order(_type, _id)`,
  { ignore },
);

const documents = {};
for (const d of full) {
  const refs = [];
  const urlValues = new Set();
  const slugValues = new Set();
  walk(d, "", [], refs, urlValues, slugValues);
  documents[d._id] = {
    type: d._type,
    title: d.title ?? d.name ?? d._id,
    language: d.language ?? null,
    urlValues: [...urlValues],
    slugValues: [...slugValues],
    refs,
  };
}
// Language versions grouped by @sanity/document-internationalization.
for (const d of full.filter((x) => x._type === "translation.metadata")) {
  const ids = (d.translations ?? []).map((t) => t.value?._ref).filter((id) => documents[id]);
  for (const id of ids) documents[id].translations = ids.filter((x) => x !== id);
}

const tags = {};
const claim = (tag, cls, ref) => {
  if (!tag) return;
  const prev = tags[tag];
  if (prev && (prev.class !== cls || prev.ref !== ref)) prev.conflict = `${cls}:${ref}`;
  else tags[tag] = { class: cls, ref };
};
const first = async (groq, params) => (await query(groq, params)).syncTags[0];

// Probe queries, one per shape: their single tag is what that shape stands for.
claim(await first(`*[defined(_createdAt)][0]{_id}`), "any", "*");
for (const type of new Set(full.map((d) => d._type)))
  claim(await first(`*[_type == $type][0]{_id}`, { type }), "type", type);
await pool(full, 8, async (d) => {
  const own = await first(`*[_id == $id][0]{_id}`, { id: d._id });
  const draft = await first(`*[_id == $id][0]{_id}`, { id: `drafts.${d._id}` });
  const slugs = [];
  for (const value of documents[d._id].slugValues) {
    const t = await first(`*[slug.current == $slug][0]{_id}`, { slug: value });
    claim(t, "slug", value);
    if (t) slugs.push(t);
  }
  claim(own, "document", d._id);
  claim(draft, "draft", d._id);
  documents[d._id].tags = { document: own ?? null, draft: draft ?? null, slugs };
});

// ---- routes --------------------------------------------------------------------------------

async function paramSets(tpl) {
  if (hooks.enumerate) {
    const custom = await hooks.enumerate(tpl, { query, documents });
    if (custom) return custom;
  }
  if (!tpl.params) return [{ params: {}, row: {} }];
  const { result } = await query(tpl.params.groq, tpl.params.groqParams ?? {});
  return result.map((row) => ({
    params: {
      ...tpl.params.const,
      ...Object.fromEntries(
        Object.entries(tpl.params.map ?? {}).map(([p, field]) => [p, row[field]]),
      ),
    },
    row,
  }));
}

const planned = [];
for (const tpl of routesSpec.templates)
  for (const set of await paramSets(tpl)) planned.push({ tpl, ...set });

const routes = await pool(planned, 4, async ({ tpl, params, row }) => {
  const tagSet = new Set();
  const reads = [];
  const queries = [];
  // A route is one cache entry unless its queries name others (`entry`: a 'use cache' scope
  // with Cache Components). A query the app reads outside the tagged fetch (`tagged: false`)
  // adds its reads but none of its tags, to its entry or to the route.
  const split = tpl.queries.some((q) => q.entry || q.tagged === false);
  const entries = {};
  for (const q of tpl.queries) {
    const p = { ...params, ...q.params };
    const entry = q.entry ?? "route";
    const tagged = q.tagged !== false;
    const plain = await query(q.groq, p);
    const probe = await query(instrument(q.groq), p);
    const own = (entries[entry] ??= new Set());
    if (tagged)
      plain.syncTags.forEach((t) => {
        tagSet.add(t);
        own.add(t);
      });
    const same =
      plain.syncTags.length === probe.syncTags.length &&
      plain.syncTags.every((t) => probe.syncTags.includes(t));
    const found = [];
    collectReads(probe.result, null, "", found, documents);
    reads.push(...(split ? found.map((r) => ({ ...r, entry })) : found));
    queries.push({
      name: q.name,
      params: p,
      ...(split ? { entry } : {}),
      ...(tagged ? {} : { tagged: false }),
      ...(same ? {} : { warning: "instrumented query carried other tags than the original" }),
    });
  }
  for (const t of tagSet) if (!tags[t]) tags[t] = { class: "unknown", ref: null };
  const path = hooks.path
    ? await hooks.path(tpl, params, row, { documents })
    : fillPath(tpl.path ?? tpl.id, { ...row, ...params });
  const root = tpl.role === "page" ? (reads.find((r) => r.from === null)?.doc ?? null) : null;
  return {
    id: path,
    template: tpl.id,
    path,
    alias: row?.alias ?? null,
    root,
    params,
    queries,
    tags: [...tagSet].toSorted(byString),
    ...(split
      ? {
          entries: Object.fromEntries(
            Object.entries(entries).map(([e, t]) => [e, [...t].toSorted(byString)]),
          ),
        }
      : {}),
    reads,
  };
});

// ---- observed events: what the person recorded from the function logs or the network ----------

const events = readJson(resolve(DIR, "observed-events.json"), []).map((e, i) => ({
  id: `observed:${i}:${e.label}`,
  source: e.source ?? "observed",
  ...e,
}));

// ---- write -----------------------------------------------------------------------------------
// One file per run, with the documents and tags as they were when it was collected: runs of
// one audit are compared, not merged, and a project with a few hundred routes outgrows what
// one JSON string may hold after a handful of runs.

const run = {
  id: args.run,
  label: args.label ?? args.run,
  name: routesSpec.name ?? null,
  collectedAt: new Date().toISOString(),
  source: ROUTES_FILE,
  templates: routesSpec.templates.map(({ id, label, role, route, queries }) => ({
    id,
    label: label ?? id,
    role,
    route: route ?? null,
    queries: queries.map((q) => q.name),
  })),
  routes,
};
const collected = {
  format: "synctags-collected/2",
  generatedAt: run.collectedAt,
  target: {
    name: routesSpec.name ?? null,
    project: perms.fetch.projectId,
    dataset: perms.fetch.dataset,
    apiVersion: sanity.apiVersion,
    apiVersionFrom: perms.fetch.apiVersion ? "permissions.json" : "default",
    perspective: "published",
  },
  tags,
  documents,
  events,
  run,
};
const out = runFile(DIR, run.id, "collected");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(collected) + "\n");

const unknown = Object.values(tags).filter((t) => t.class === "unknown" || t.conflict).length;
const warnings = routes.flatMap((r) => r.queries.filter((q) => q.warning)).length;
console.log(out);
console.log(
  `run ${run.id}: ${routes.length} routes, ${Object.keys(documents).length} documents, ${Object.keys(tags).length} tags, ${events.length} observed events${unknown ? `, ${unknown} unclassified tags` : ""}${warnings ? `, ${warnings} instrumentation warnings` : ""}`,
);
if (!perms.fetch.apiVersion)
  console.log(
    `  no fetch.apiVersion in permissions.json: queried at the default ${sanity.apiVersion}, which may not be what the app sends`,
  );
