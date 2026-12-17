# Audit data format

Everything lives in `<project>/revalidation-audit/`, which is git-ignored.

```
the person   →  permissions.json            what the audit may do
the agent    →  routes.json, routes.*.json  what the app is: templates, roles, queries, params
               hooks.mjs (optional)         the project-specific parts of collecting
               tools/ (optional)            the project's own helper scripts
collect      →  runs/<id>.collected.json    facts measured on the dataset: no judgement
analyze      →  runs/<id>.analysis.json     conclusions drawn from that run's collected file
               analysis.json                the prediction, and an index of the runs
compare      →  compare-<a>-<b>.json        two runs on what both share
differential →  differential-*.json         old against new query, or two API versions
the agent    →  report.md                   findings and recommendations
viewer       →  renders one run at a time, computes nothing about the site
```

A conclusion the viewer shows exists in the analysis files, so an agent reading the files
sees the same thing a person sees on the page. Each run keeps its own files, with the
documents and tags as they were when it was collected. A run is dropped by deleting both,
only when the person asks.

## The tag classes

Every sync tag is classified by a probe query (`sanity/sync-tags.md`), most selective first. The viewer gives each class one colour, everywhere:

| Class      | Stands for                    | Colour |
| ---------- | ----------------------------- | ------ |
| `document` | one document, by `_id`        | green  |
| `slug`     | documents with one slug value | blue   |
| `type`     | every document of one `_type` | orange |
| `any`      | any document at all ("all")   | red    |
| `draft`    | one draft id                  | grey   |

## permissions.json

Written by the person, or by the agent only on the person's explicit words; read by every
script on every run (`scripts/core/permissions.mjs`). Missing means level `code`.

```jsonc
{
  "level": "code|fetch",
  "env": [".env.local"],                    // optional: files to look tokens up in, relative to the project
  "fetch": { "projectId", "dataset", "apiVersion": "the version the deployed app sends", "token": "env:NAME|null" }
  // projectId and dataset may also be "env:NAME", read the same way as the token
}
```

Tokens are named as `env:NAME` and read from the environment or the `env` files, never
written in this file. The audit only reads: no level writes to the dataset.

## routes.json

Written by the agent at level `code`, from reading the app; `templates/routes.json` is an
example. Per template: `id`, `label` (the route pattern), `role` (`page | list | build`),
`route` (the file), `queries` (`name`, `source` as file:line, `groq` as the app sends it,
optional fixed `params`, optional `entry`: the `'use cache'` scope it runs in with Cache
Components, optional `tagged: false`: read outside the fetch that tags the cache entry),
`params` (how to enumerate its routes: a `groq` list query, a `map`
from query param to row field, `const` params), and `path` (`/{language}/{slug}`, filled
from the params and the row). `ignoreTypes` leaves fixture types out. What this cannot
describe goes into `hooks.mjs` (`templates/hooks.mjs`).

Each query may carry `predicted`: what it depends on and the tag it gets for it, written by
the agent at level `code` (`sanity/predict.md`): `[{ "types", "class": "document|slug|type|any|none", "use": "content|link|filter", "origin", "rule" }]`.
`documentTypes` at the top lists every document type the schema defines.

## observed-events.json

Optional, written by the agent from what the person or the function logs show: an array of
`{ "label", "document", "tags": [], "source" }`. The collector adds them to `events`.

## `runs/<id>.collected.json` · `synctags-collected/2`

One per run, written by `collect.mjs`; collecting again with the same `--run` replaces it.

```jsonc
{
  "format": "synctags-collected/2",
  "generatedAt": "ISO date",
  "target": { "name", "project", "dataset", "apiVersion", "apiVersionFrom": "permissions.json|default", "perspective" },
  "tags": { "s1:…": { "class": "document|slug|type|any|draft|unknown", "ref": "page-about-en", "label": "optional" } },
  "documents": {
    "page-about-en": {
      "type": "page", "title": "About us", "language": "en",
      "urlValues": ["/about"],                 // values of slug-typed fields: what a URL is built from
      "slugValues": [],                        // values at paths ending in slug.current: what a publish sends tags for
      "tags": { "document": "s1:…", "draft": "s1:…", "slugs": ["s1:…"] },
      "refs": [ { "path": "sections[0].cta.url", "to": "page-pricing-en", "label": "Pricing", "within": "link", "scope": "section.hero" } ],
      "translations": ["page-about-fr"]        // language versions, from translation.metadata
    }
  },
  "events": [ { "id", "source": "observed", "label", "document": "id|null", "tags": [] } ],
  "run": {
    "id": "v1", "label", "name": "the routes file's name", "collectedAt": "ISO date", "source": "the routes file it ran",
    "templates": [ { "id": "page", "label": "/[lang]/[...pathname]", "role": "page|list|build", "route": "file", "queries": ["name"] } ],
    "routes": [ {
      "id": "/en/about", "template": "page", "path": "/en/about", "alias": "pageAboutEn|null",
      "root": "page-about-en|null",            // the main document, for a page
      "params": {}, "queries": [ { "name", "params", "entry": "optional", "tagged": "false, optional", "warning": "optional" } ],
      "tags": [],                              // union of syncTags of every tagged query the route runs
      "entries": { "Movie": ["s1:…"], "Footer": [] },  // only when a query names an entry or is untagged
      "reads": [ { "doc": "header-en", "from": "page-about-en", "at": "header", "fields": { "title": ["Main header"] } } ]
    } ]
  }
}
```

- `role`: `page` is rendered from content and revalidated; `list` is a rendered list
  (sitemap, an index), revalidated and broad on purpose; `build` runs only at build
  (`generateStaticParams`) and is never revalidated.
- `reads`: every place a document appears in the route's result, from running each query
  with `_id` added to every projection. `from` is the document it was reached through, `at`
  the path in that document's projection, `fields` the scalar values read from it (up to
  three per path). Documents a filter only reads are not in it. With `entries`, each read has
  the `entry` of the query that read it, and the analysis refreshes a document the route shows
  only through the tags of those entries.

## analysis.json · `synctags-analysis/2`

The prediction, and one line per analysed run. `analyze.mjs` analyses a run again only when
its collected file or its routes file is newer than its analysis (`--all` forces every run).

```jsonc
{
  "format": "synctags-analysis/2",
  "generatedAt": "ISO date",
  "level": "code|fetch",                   // code: no run collected, only the predictions
  "classes": ["document", "slug", "type", "any"],
  "from": { "routes": ["routes.json"] },
  "predictions": { "routes.json": { "source": "routes.json", "…": "as prediction" } },   // one per routes file
  "prediction": {                          // the one of routes.json; template × document type
    "templates": [ { "id", "label", "role", "route" } ], "types": ["page"],
    "cells": { "page": { "header": { "rel": "content|link|null", "reach": "…|null", "cover": "…|null", "deps": [ { "query", "class", "use", "origin", "rule", "own": "only when class is any because of its query" } ] } } },
    "risks": [ { "template", "type", "deps": ["origin"] } ]
  },
  "runs": [ {
    "id": "v1", "label", "name", "collectedAt", "source": "routes.json", "target": {}, "routes": 38,
    "prediction": "routes.json|null", "predictionDiffs": 0,
    "counts": { "content": 198, "link": 387, "over": 389, "missed": 0 }
  } ]
}
```

## `runs/<id>.analysis.json` · `synctags-run-analysis/2`

```jsonc
{
  "format": "synctags-run-analysis/2",
  "generatedAt": "ISO date",
  "from": { "collected": "generatedAt of the collected file it was drawn from" },
  "id": "v1",
  "prediction": "the routes file it is checked against|null",
  "predictionCheck": [ { "template", "type", "predicted": { "reach", "rel" }, "measured": { "reach", "rel", "missed": "true when a pair is shown and never refreshed" } } ],
  "predicted": { "page-about-en": { "tags": [], "draftTag": "s1:…" } },
  "events": [ { "id", "kind": "observed|predicted", "label", "document", "tags": [], "draftTag": "optional" } ],
  "counts": { "content", "link", "over", "missed" },
  "cells": { "/en/about": { "page-pricing-en": {
    "rel": "content|link|null",              // how the route uses the document; null: not at all
    "reach": "document|slug|type|any|null",  // broadest class shared with its publish: what the route reacts to
    "cover": "document|slug|type|any|null",  // most selective one: what would still cover it without the broader tags
    "shared": ["s1:…"],
    "via": [ { "from": "header-en", "at": "links[].url", "kind": "link" } ]
  } } },
  "routes": { "/en/about": { "revalidated": true, "shows": 11, "tagsByClass": { "document": 11, "type": 3 } } },
  "aggregates": { "<route id | template:id>": { "<doc id | type:name>": { "<rel|none>:<reach|none>": 3 } } },
  "impact": { "page-about-en": { "hit": [ { "route", "reach", "cover", "rel" } ], "missed": ["route id"] } }
}
```

- A pair is in `cells` only when the route uses the document or its publish invalidates
  the route.
- `rel`: `content` when the route reads anything from the document beyond what a URL is
  built from; `link` when every value read is a slug value or the language. The sync tags
  carry no such distinction; the audit does, because a link only needs refreshing when the
  target's URL changes.
- `reach` and `cover` differ when a route shares both a document's own tag and its type
  tag: the route reacts to every publish of the type (`reach` type), and would still be
  covered precisely if the type tag went (`cover` document). The viewer colours by `reach`.
- The four shapes the viewer draws come from `rel` and `reach`: content (`rel` content),
  link (`rel` link), invalidated without showing (`rel` null, `reach` set), never refreshed
  (`rel` set, `reach` null).
- `predicted`: what a publish of the document sends: its document tag, its slug tags, its
  type tag and the "any" tag (`sanity/sync-tags.md`). A Studio publish adds `draftTag`.
- `impact.hit` and `impact.missed` cover revalidated routes only.

## differential-*.json · `synctags-differential/2`

Written by `scripts/sanity/differential.mjs`. `kind: "rewrite"`
(`differential-<template>-<query>.json`): the old and the new GROQ, and per param set the
route, whether the results are equal, up to ten differing paths with both values, and the tags
of each query on its own, by class, with the ones added and removed. `kind: "versions"`
(`differential-versions-<old>-<new>.json`): the same per route and query, for one GROQ at two
API versions.

## compare-<before>-<after>.json · `synctags-compare/1`

Written by `scripts/core/compare.mjs`, on the revalidated routes and the documents both runs
have: `routes` and `documents` (how many are shared, which only one run has), `routeStats`
(median tags per route, routes carrying each class), `publishByType` (median routes a publish
of each type reaches), and `changed`: every document whose reach differs, with `hit`, `over`
(reached without being used), `content`, `link` and `missed` (shown, never refreshed) before
and after. `changed` is what a single fix shows.
