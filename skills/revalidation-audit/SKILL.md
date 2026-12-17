---
name: revalidation-audit
description: Audit and fix how a Next.js site on a headless CMS (Sanity today) revalidates its cache — which content changes mark which routes stale, where one publish re-renders far too much, where a route shows content whose publish never reaches it — with a report page, recommendations, and query fixes proven by tests and measurements. Use when asked to audit revalidation, cache tags or sync tags, to find out why one publish invalidates the whole site, or to make revalidation granular. Invoked as /revalidation-audit [path to the project].
---

# Revalidation audit

You audit one project: a Next.js app that reads content from Sanity and revalidates its
cache with the sync tags of the responses. You measure which routes each publish marks
stale, explain every broad or missing relation by the query shape or fetch behind it,
recommend fixes, and, when the person asks, apply them one query at a time with proof that
nothing broke.

Everything Sanity-specific is in `references/sanity/` and `scripts/sanity/`. Read those when
the project uses `next-sanity`; other CMSs would get their own folders. Paths of references,
scripts and templates are relative to this skill's folder. The scripts need Node.js 20.11 or
newer and no packages.

## 1. The project and its artifacts

- **Which project.** The path given with the command. Without one: the repository this skill
  sits in when it was copied into a project (`<repo>/.claude/skills/revalidation-audit`);
  otherwise the current working directory, once the person confirms it. Never audit the
  repository the skill is developed in.
- **Artifacts** go to `<project>/revalidation-audit/`. Create it, then check with
  `git check-ignore -q <project>/revalidation-audit/routes.json` whether git already ignores
  it (a `.gitignore` higher up may cover it). Only if not, add `revalidation-audit/` to the
  `.gitignore` at the repository root and say which file you changed. Nothing in that folder
  is committed: it is regenerated, large, and holds values from the dataset.
- **Branch.** Work in the current worktree and branch. Before the first change, check
  `git status`: if the tree is not clean, ask before going on, and never commit files you
  did not change.

## 2. What you may do: permissions.json

Read `<project>/revalidation-audit/permissions.json` at the start of every run and before
every step that needs more than the code. A missing file means level `code`.

| Level   | Allows                                                                               | Produces                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`  | reading the project's code: queries, schema, the app tree, the revalidation route    | a full audit by template and document type, predicted from the query shapes: the report page, every broad tag with the fragment that causes it, stale-content risks |
| `fetch` | running queries against the dataset with the project's credentials; building the app | the same measured, down to each route and document: which documents each page shows, links, needless invalidations, real tags; the prediction checked               |

The audit only reads: no level writes to the dataset. The scripts enforce the level
themselves and stop with the reason; do not work around a refusal.

Tokens are named in the file as `env:NAME`, looked up in the environment and in the env files
the file lists (`"env": [".env.local"]`, relative to the project). Never read a token from
any other file, a CLI config included, and never print one.

Every level ends with something to look at, the viewer page included. When
you stop at a level, say in one line what the next one would add and what it touches ("level
fetch: the same table per route and document, measured; queries run read-only against the
dataset"), and wait. Create or change the file only when they say so, writing
exactly what they allowed. The format and a template: `references/format.md`,
`templates/permissions.json`.

## 3. Who does what

**Scripts do mechanical work and write files.** They run many queries or probes,
write the result to a file in the artifacts folder, and print its path with a
one-line summary. You decide when to run them and with what arguments, then read the file
yourself or with the usual analysis tools.

**You do everything that needs understanding.** How the app is organised, which routes exist,
what each one fetches and how its params are found, what a measurement means, what to
recommend, how to rewrite a query. Do not turn that into a universal script or a regex that
guesses; read the code. When a script needs something project-specific, put it in
`<artifacts>/hooks.mjs` (copied from `templates/hooks.mjs`) and leave the scripts as they are.

| Script                                                                                                | Level             | Writes                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/sanity/collect.mjs --artifacts <dir> --run <id>`                                             | fetch             | `runs/<id>.collected.json`: routes, their tags, what each query read, documents, tag classes                                                                                                     |
| `scripts/core/analyze.mjs <dir>`                                                                      | none, local files | `analysis.json`: the prediction from every `routes*.json` and an index of the runs; `runs/<id>.analysis.json` per run: relations, verdicts, sums, impact of each publish, the prediction checked |
| `scripts/core/compare.mjs <dir> <before> <after>`                                                     | none, local files | `compare-<before>-<after>.json`: two runs on the routes and documents both have                                                                                                                  |
| `scripts/core/viewer/serve.mjs <dir>`                                                                 | none              | the report page, at a local URL                                                                                                                                                                  |
| `scripts/sanity/differential.mjs --artifacts <dir> --template <id> --query <name> --candidate <file>` | fetch             | `differential-<template>-<query>.json`: old against new result and tags, per param set                                                                                                           |
| `scripts/sanity/differential.mjs --artifacts <dir> --versions <old>,<new>`                            | fetch             | `differential-versions-*.json`: every query of every route at two API versions                                                                                                                   |

Each run is two files under `runs/`, so a project with hundreds of routes and many runs stays
workable. **Keep every run; never delete one on your own.** A new measurement gets a new run
id; an id is reused only to redo the same measurement, such as the before and after of the
current fix. After each collect, when `runs/` holds runs other than the audit's baseline and
the before and after of the current fix, list them for the person (id, label, collected date,
size on disk) and offer to delete them. Delete only the runs they name, both files of each.

When the project needs a script of its own (extracting the GROQ the app builds from fragments,
a one-off check), put it in `<artifacts>/tools/`, never in this skill's folder.

## 4. The audit

1. **Audit from the code** (level `code`, always). Nothing is run against the dataset, and
   nothing is missing for that: tag classes follow the measured rules, so you predict them.
   - Find the Next.js and `next-sanity` versions and whether Cache Components are on; how
     content is fetched (`defineLive`, `sanityFetch`, a fetch wrapper) and how responses become
     cache tags, with which prefix; with Cache Components, which `'use cache'` scope each query
     runs in; any content read outside that fetch (a plain `client.fetch`, a build-time
     import), which no publish refreshes; what revalidates (a Sync Tag Invalidate Function, a
     webhook route, `<SanityLive>`) and whether it revalidates the tags with the prefix the
     cache stores; every route of the app tree, its role, every query it runs and where its
     params come from (`references/nextjs/routes.md`).
   - Find the Sanity API version the deployed app sends: the client config, env files in the
     repository, the hosting project's env if the person can show it, or ask. It goes into
     `fetch.apiVersion`, and the report says where it came from. Without it the scripts
     query at a default version and say so; tags have matched across versions so far, but
     that is measured, not promised.
   - Write `<artifacts>/routes.json` from `templates/routes.json`, and annotate every query
     with the tags it is predicted to carry, each with the fragment that causes it
     (`references/sanity/predict.md`, `references/sanity/sync-tags.md`).
   - Run `analyze.mjs`, start the viewer, give the person its URL: template × document type,
     predicted. Write the report from it (step 3), marked as predicted.
   - The viewer is finished code: to check it is up, a 200 for `<url>/analysis.json` is
     enough; no screenshots. To restart it, start `serve.mjs` again on the same port: it
     replaces the running one. Never stop it with `pkill`.
2. **Measure** (level `fetch`). Run `collect.mjs`, then `analyze.mjs`. Read
   `runs/<id>.analysis.json`: `predictionCheck` first (every difference from the prediction
   is a finding: the reading missed something, or the rules differ here), then which
   documents' publishes reach most routes without being shown there, which relations are
   never refreshed. The viewer's Fetch level now opens the measured table, per route
   and document, beside the prediction at Code.
3. **Report.** Write `<artifacts>/report.md` with `references/report.md`: the findings,
   each with the query shape behind it, and the recommendations in order of what they
   save. Summarise it in the conversation with the viewer URL.

## 5. Fixing, when the person asks

Follow `references/fix-loop.md`. In short: before changing a query, cover it with tests that
pin the tag classes it must carry and its result; rewrite with
`references/sanity/rewrite-patterns.md`; prove the rewrite with `differential.mjs`, the
project's type generation, and the rendered routes; then collect a new run and show with
`compare.mjs` that selectivity improved and nothing was lost. When rewriting one query cannot do it (one query
serving routes with different needs, content cut into documents the wrong way), propose a
change in how the data is fetched instead, and say what it costs.

**Commits**: in the current branch, small, each building and passing tests; nothing from the
artifacts folder. `references/commits.md` has the order and the rest.

## References

| File                                    | When                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| `references/method.md`                  | the model: routes, tags, relations, verdicts, colours and shapes in the report |
| `references/format.md`                  | the files: permissions, routes, collected, analysis, differential              |
| `references/sanity/predict.md`          | level code: annotating each query with its predicted tags and their origin     |
| `references/report.md`                  | what the report says and in what order                                         |
| `references/fix-loop.md`                | the checks a fix must pass                                                     |
| `references/commits.md`                 | commit policy                                                                  |
| `references/nextjs/routes.md`           | finding routes, roles, queries and params in an App Router project             |
| `references/sanity/sync-tags.md`        | which query shapes get which tags, what a publish sends; measured              |
| `references/sanity/rewrite-patterns.md` | query rewrites and what each does to the tags                                  |
