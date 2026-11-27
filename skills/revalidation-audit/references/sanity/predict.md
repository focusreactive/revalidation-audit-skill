# Predicting tags from the code

Level `code` is a full audit at the level of templates and document types, with no query run.
Actual tag hashes are not needed: the classes follow the rules in `sync-tags.md`, and every
predicted tag says which fragment of which query causes it. That origin is also the answer to
"which line to change", which measured tags alone cannot give.

## What to write

For every query in `routes.json`, a `predicted` list: one entry per thing the query depends
on.

```jsonc
"predicted": [
  { "types": ["page"], "class": "type", "use": "content",
    "origin": "the page lookup `_type == \"page\" && pathname.current == $pathname`: pathname is not named slug",
    "rule": "sync-tags 2" },
  { "types": ["page", "post"], "class": "document", "use": "link",
    "origin": "LINK_FRAGMENT: `url->{ \"slug\": slug.current }`", "rule": "dereference" },
  { "types": ["translation.metadata"], "class": "type", "use": "filter",
    "origin": "language lookup `*[_type == \"translation.metadata\" && references(^._id)]` in a filter", "rule": "sync-tags 5" },
  { "types": ["post"], "class": "none", "use": "content",
    "origin": "`*[defined(featured)]` next to a selective sibling: covered by nothing", "rule": "sync-tags 6" }
]
```

- `types`: the document types the dependency is about. For a dereference, the types the
  reference field allows (`to: [...]` in the schema).
- `class`: the tag the query gets for it: `document`, `slug`, `type`, `any`, or `none` when the
  rules say it gets no tag at all (the stale-content risk).
- `use`: `content` when the result shows something of those documents beyond their URL;
  `link` when it reads only slug values or language to build a link; `filter` when the
  documents only decide what is returned and are not shown.
- `origin`: the fragment, quoted, and why it gets that class. Name interpolated fragments by
  their constant.
- `rule`: which rule of `sync-tags.md` applies, or `dereference`.

Also write `documentTypes` at the top of `routes.json`: every document type the schema
defines, including the ones no query reads, so they show up as untouched rather than missing.

## How to read a query

Go fragment by fragment, outer filter first:

1. The outer filter: the narrowest selector in it decides its class (`_id` → document,
   `slug.current` → slug, `_type` → type, nothing selective → any, but see rule 6). A
   correlated condition (`^`) or `references()` adds nothing.
2. Every subquery in a filter or projection: the same reading, separately.
3. Every dereference `->`: a document tag for the target, whatever the projection reads.
   Every branch of a `coalesce()` counts, the fallback too (rule 8).
4. Rule 6: if any part of the query has a selector, every unselective scan in it is `none`.
   Rule 9: several correlated type scans in array projections of one response may coarsen it;
   predict the type tags, and flag the risk of a collapse to "any" for the measurement.
5. For each, decide `use` from what the projection returns.

When the project has a second set of queries to compare (a rewrite in progress), write it as
`routes.<name>.json` beside `routes.json`: `analyze.mjs` predicts every routes file, and the
viewer's Code mode switches between them. Collect each with its own `--routes` and `--run`.

If the repository already holds recorded tags or events (test fixtures, logs, scripts that
saved `syncTags`), check the prediction against them before any level is raised, and say so
in the report.

Then run `scripts/core/analyze.mjs <artifacts>`: it builds template × type from these lists and
the viewer draws it as "Predicted from code". Once `collect.mjs` has run, `analyze.mjs`
compares the two in `predictionCheck`; every difference goes into the report, because it
means either the reading missed something or the rules differ on this project.
