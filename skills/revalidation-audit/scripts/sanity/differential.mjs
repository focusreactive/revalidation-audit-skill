#!/usr/bin/env node
// The differential checks of a change to the queries (references/fix-loop.md). For every param
// set the routes of a collected run used, runs two variants back to back (in one request where
// it can, so both read the same state of the dataset), compares the results, and records the
// tags each carries on its own.
//
//   a rewrite      --template <id> --query <name> --candidate <file>
//                  the old GROQ, from the routes file the run came from, against the GROQ in
//                  <file>; writes differential-<template>-<query>.json
//   a new version  --versions <old>,<new> [--template <id>] [--query <name>]
//                  every query of every route (or the ones named) at two API versions, as
//                  when the app moves to another one; writes differential-versions-<old>-<new>.json
//
//   node differential.mjs --artifacts <dir> [--run <id>] (a rewrite | a new version)
//
// --run defaults to the run collected last. Prints the path it wrote and one summary line.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";

import { ensure, loadPermissions, PermissionError } from "../core/permissions.mjs";
import { byString, runFile, runIds } from "../core/runs.mjs";
import { client } from "./client.mjs";

const USAGE =
  "usage: node differential.mjs --artifacts <dir> [--run <id>] (--template <id> --query <name> --candidate <file> | --versions <old>,<new> [--template <id>] [--query <name>])";
const { values: args } = parseArgs({
  options: {
    artifacts: { type: "string" },
    template: { type: "string" },
    query: { type: "string" },
    candidate: { type: "string" },
    versions: { type: "string" },
    run: { type: "string" },
  },
});
const versions = args.versions
  ?.split(",")
  .map((v) => v.trim())
  .filter(Boolean);
if (
  !args.artifacts ||
  (versions ? versions.length !== 2 : !(args.template && args.query && args.candidate))
) {
  console.error(USAGE);
  process.exit(1);
}
const DIR = resolve(args.artifacts);

let perms;
try {
  perms = loadPermissions(DIR);
  ensure(perms, "fetch", "the differential check runs queries against the dataset");
} catch (err) {
  if (!(err instanceof PermissionError)) throw err;
  console.error(err.message);
  process.exit(2);
}

const latest = () =>
  runIds(DIR)
    .toSorted(
      (a, b) =>
        statSync(runFile(DIR, a, "collected")).mtimeMs -
        statSync(runFile(DIR, b, "collected")).mtimeMs,
    )
    .at(-1);
const runId = args.run ?? latest();
if (!runId || !existsSync(runFile(DIR, runId, "collected")))
  throw new Error(
    args.run
      ? `no run "${args.run}" in ${DIR}/runs`
      : `no collected run in ${DIR}/runs: run collect.mjs first`,
  );
const collected = JSON.parse(readFileSync(runFile(DIR, runId, "collected"), "utf8"));
const run = collected.run;
// The run's source is a path on the machine that collected it; the file of the same name in
// the artifacts folder stands in when it is not there.
const sourceFile = existsSync(run.source) ? run.source : resolve(DIR, basename(run.source));
const spec = JSON.parse(readFileSync(sourceFile, "utf8"));

// Key order is not part of a result; array order is.
const normalise = (v) =>
  Array.isArray(v)
    ? v.map(normalise)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .toSorted(byString)
            .map((k) => [k, normalise(v[k])]),
        )
      : v;
function differences(a, b, path = "", out = []) {
  if (out.length >= 10) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
      differences(a[k], b[k], Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k, out);
  } else out.push({ path: path || "(root)", old: a, new: b });
  return out;
}
const classOf = (t) => collected.tags[t]?.class ?? "unknown";
const byClass = (list) =>
  list.reduce((acc, t) => ({ ...acc, [classOf(t)]: (acc[classOf(t)] ?? 0) + 1 }), {});
// The order of a response's syncTags varies between identical requests: compare them as sets.
const tagDiff = (oldTags, newTags) => ({
  old: byClass(oldTags),
  new: byClass(newTags),
  added: newTags.filter((t) => !oldTags.includes(t)),
  removed: oldTags.filter((t) => !newTags.includes(t)),
});
const sum = (results, side) =>
  results.reduce((acc, x) => {
    for (const [k, v] of Object.entries(x.tags[side])) acc[k] = (acc[k] ?? 0) + v;
    return acc;
  }, {});

const results = [];
let out, head;

if (!versions) {
  const oldGroq = spec.templates
    .find((t) => t.id === args.template)
    ?.queries.find((q) => q.name === args.query)?.groq;
  if (!oldGroq)
    throw new Error(`${sourceFile} has no query "${args.query}" in template "${args.template}"`);
  if (!existsSync(args.candidate)) throw new Error(`no candidate file ${args.candidate}`);
  const newGroq = readFileSync(args.candidate, "utf8").trim();
  const sanity = client(perms);
  for (const r of run.routes.filter((x) => x.template === args.template)) {
    const params = r.queries.find((q) => q.name === args.query)?.params ?? r.params;
    const both = await sanity.query(`{"old": ${oldGroq}, "new": ${newGroq}}`, params);
    const oldTags = (await sanity.query(oldGroq, params)).syncTags;
    const newTags = (await sanity.query(newGroq, params)).syncTags;
    const diffs = differences(normalise(both.result.old), normalise(both.result.new));
    results.push({
      route: r.id,
      params,
      equal: diffs.length === 0,
      differences: diffs,
      tags: tagDiff(oldTags, newTags),
    });
  }
  out = resolve(DIR, `differential-${args.template}-${args.query}.json`);
  head = {
    kind: "rewrite",
    template: args.template,
    query: args.query,
    candidate: basename(args.candidate),
    old: oldGroq,
    new: newGroq,
  };
} else {
  // One request per version, back to back: as close as two versions come to one state.
  const [a, b] = versions.map((apiVersion) => client(perms, { apiVersion }));
  const groqOf = Object.fromEntries(
    spec.templates.map((t) => [t.id, Object.fromEntries(t.queries.map((q) => [q.name, q.groq]))]),
  );
  for (const r of run.routes.filter((x) => !args.template || x.template === args.template)) {
    for (const q of r.queries.filter((x) => !args.query || x.name === args.query)) {
      const groq = groqOf[r.template]?.[q.name];
      if (!groq) continue;
      const x = await a.query(groq, q.params);
      const y = await b.query(groq, q.params);
      const diffs = differences(normalise(x.result), normalise(y.result));
      results.push({
        route: r.id,
        query: q.name,
        params: q.params,
        equal: diffs.length === 0,
        differences: diffs,
        tags: tagDiff(x.syncTags, y.syncTags),
      });
    }
  }
  out = resolve(DIR, `differential-versions-${versions[0]}-${versions[1]}.json`);
  head = {
    kind: "versions",
    versions,
    ...(args.template ? { template: args.template } : {}),
    ...(args.query ? { query: args.query } : {}),
  };
}

writeFileSync(
  out,
  JSON.stringify(
    {
      format: "synctags-differential/2",
      at: new Date().toISOString(),
      run: run.id,
      ...head,
      routes: results,
    },
    null,
    2,
  ) + "\n",
);
const equal = results.filter((x) => x.equal).length;
const sameTags = results.filter((x) => !x.tags.added.length && !x.tags.removed.length).length;
console.log(out);
console.log(
  `results equal on ${equal} of ${results.length}; tags equal on ${sameTags} of ${results.length}; tags by class, old ${JSON.stringify(sum(results, "old"))} → new ${JSON.stringify(sum(results, "new"))}`,
);
