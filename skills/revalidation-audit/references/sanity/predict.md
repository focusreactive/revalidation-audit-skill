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
  { "types": ["post"], "class": "any", "use": "content",
    "origin": "`*[defined(featured)]`: no selector and no `_type`, so the whole response carries only \"any\"", "rule": "sync-tags 6" }
]
```

- `types`: the document types the dependency is about. For a dereference, the types the
  reference field allows (`to: [...]` in the schema).
- `class`: the tag the fragment gets: `document`, `slug`, `type` or `any`. Write each
  fragment's own class even in a query that rule 6 makes "any": `analyze.mjs` turns every
  dependency of a query with an `any` dependency into `any` and keeps the fragment's class as
  `own`, which is what a fix of the "any" restores. `none` is for content that reaches the
  route with no sync tag at all, which no query shape in `sync-tags.md` causes: it is read
  outside the fetch that tags the cache entry (a plain `client.fetch`, a `fetch` with its own
  tags or none, a cache of another layer), or at build time and baked into the output. That
  is the stale-content risk. Mark such a query `"tagged": false` too, so the collector does not
  count its tags; every dependency of it is `none` then, whatever class it is written with.
- `use`: `content` when the result shows something of those documents beyond their URL;
  `link` when it reads only slug values or language to build a link; `filter` when the
  documents only decide what is returned and are not shown.
- `origin`: the fragment, quoted, and why it gets that class. Name interpolated fragments by
  their constant.
- `rule`: which rule of `sync-tags.md` applies, or `dereference`.

With Cache Components, write each query's `entry` (`references/nextjs/routes.md`). A `none`
dependency is then covered only by a type or "any" tag of its own entry, and a type listed in
one entry is refreshed through that entry's tags, whatever else the route carries.

Also write `documentTypes` at the top of `routes.json`: every document type the schema
defines, including the ones no query reads, so they show up as untouched rather than missing.

## How to read a query

Go fragment by fragment, outer filter first:

1. The outer filter: the narrowest selector in it decides its class (`_id` → document,
   `slug.current` → slug, `_type` → type, neither a selector nor `_type` → any). A
   correlated condition (`^`), `references()`, a condition on a subquery's result and an `||`
   with an operand that is not a selector (an empty-slug check) add nothing (rules 4, 5, 12).
2. Every subquery in a filter or projection: the same reading, separately.
3. Every dereference `->`: a document tag for the target, whatever the projection reads.
   Every branch of a `coalesce()` counts, the fallback too (rule 8).
4. Rule 6: one filter anywhere in the query with neither a selector nor `_type` makes the
   whole response "any". Name that filter in the `origin` of its `any` entry: adding `_type`
   to it is the fix. Rule 9: several correlated type scans in array projections of one
   response may coarsen it; predict the type tags, and flag the risk of a collapse to "any"
   for the measurement. Rule 13: a response with 100 or more value-specific tags (a long
   `_id in` list, many dereferences in one page) collapses to type tags or "any"; predict the
   collapse when the count can pass 99 and say so in `origin`.
5. For each, decide `use` from what the projection returns.
6. A slug tag stands for the value, not the type: a publish of any document with the same
   slug value reaches the route (a post and a movie both at `aliens`). The prediction cannot
   know the values; the measurement shows it, and it is a finding only when it costs much.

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
