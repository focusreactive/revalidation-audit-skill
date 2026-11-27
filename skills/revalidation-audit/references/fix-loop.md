# Fixing a query

A fix changes one query at a time and is done only when every check below passes. Each check
answers a different way a rewrite can go wrong; none replaces another.

## Before the change

0. **Runs to compare.** A fix is judged by two runs of the same dataset state: the run before
   is collected right before the run after, from the code without the fix, not taken from the
   morning. Editors publishing in between show up as routes and documents only one run has;
   `compare.mjs` counts what both share and lists the rest, and when the lists are long,
   collect both again. Older runs stay; SKILL.md §3 says how to offer their removal.
1. Pick the query from the report: the one whose type or "all" tag reaches the most routes
   that do not show the publishing document, or that leaves a relation never refreshed.
2. **Pin today's behaviour in the project's tests**, with the project's test runner. For each
   query to change, a test that runs it with real params and asserts:
   - the tag classes it must carry after the fix and must never carry (for example: the page
     lookup carries a document or slug tag and no type tag). Classify tags with the probe
     queries in `references/sanity/sync-tags.md`, not by hash;
   - its result shape, from the project's type generation if it has one.
     The tag assertion is expected to fail until the fix; mark it so the suite stays green
     (`it.fails`, `test.failing`, or the runner's equivalent). If the project has no test
     runner, ask before adding one. Commit: "pin the tags of <query>".

## The rewrite

3. Write the candidate query in a file and run
   `scripts/sanity/differential.mjs --artifacts <dir> --template <id> --query <name> --candidate <file>`.
   It runs `{"old": <old>, "new": <new>}` in one request for every param set the template's
   routes use, so both read the same state of the dataset. Equal on every param set, or
   explain each difference and get the person's agreement.
4. Edge cases the content does not exercise today (a missing translation, an empty array, a
   missing reference): the audit never writes to the dataset, so ask the person for fixture
   documents in a dataset they choose, run the differential there, and have them removed after.
   Without them, list the untested edge cases in the report.
5. Put the query in the code. Run the project's type generation. A changed generated type is
   not a failure by itself: when the type check passes and the code that reads the result
   handles the new type, tell the person what changed and why, and record it as a cost of
   the fix in the report. When the type check fails, the rewrite is not equivalent yet.
6. Build the app and fetch every route of the affected templates before and after; the HTML,
   with build ids and nonces stripped, must not change.
7. **Predict before collecting.** Update `predicted` of every rewritten query in the routes
   file of the fix (`routes.<fix>.json`), run `analyze.mjs`, and read the prediction for it.
   The prediction check after the collect then tests the rule, not an annotation copied from
   the old query.
8. Collect the run before and the run after back to back (`collect.mjs --run before-<fix>`,
   `--run after-<fix> --routes routes.<fix>.json`), analyse, and run
   `compare.mjs <artifacts> before-<fix> after-<fix>`: the template's tag classes narrowed as
   intended, no document is newly shown and never refreshed, the hatched cells it was meant to
   remove are gone.
9. Flip the pinned tag test to a normal test; it must pass. Commit: one commit for this fix,
   with the query and its test.

None of these steps is skipped because a pull request is being opened, or because another
skill takes over after the commit. If one cannot run (the app does not build locally, the
project has no type generation), say which and why before handing the fix over.

## What a fix shows

Not the whole site: the documents whose publish changed reach, from `compare.mjs` `changed`,
before → after, and what the fix costs (a widened generated type, a schema change, content
writes). Whole-site numbers belong to the audit's report, after the last fix.

## When a rewrite is not enough

- One query serves routes with different needs (a shared superquery): split it, so each
  route carries only the tags of what it shows.
- A lookup cannot be narrow because the URL key is not in a `slug` field: the fix is a schema
  field named `slug` and a backfill, which writes to every document of the type. Propose it
  with that cost; do not do it without the person's decision.
- The broad tag comes from a shared part every route renders (a header with language
  fallbacks): fetch that part once with its own query, so its tags stay on it.
- Content cut so that a link and a body share a document: tags are per document, so only a
  schema change separates them. Recommend; do not do.

## Finishing

After the last fix: run the whole test suite, the type check and the build; collect a final
run; update the report with before and after; commit any final cleanup separately.
