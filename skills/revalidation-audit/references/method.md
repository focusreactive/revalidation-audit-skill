# The model

## What a route is

A route is one URL the app serves, or one non-page job that runs queries (a sitemap, a build
step). It runs one or more queries; in a Next.js app on `next-sanity`, its cache entry is
tagged with the `syncTags` of every response it fetched. A publish invalidates the entry when
the event and the entry share at least one tag.

Routes of one **template** (one file in the app tree) run the same queries, so they share
the query's shape: which tag classes it yields, such as the type tag every lookup by a
non-`slug` field carries. Which documents a route shows depends on that page's content:
one hero links to Pricing, another to Contact. So every route is enumerated and collected,
never sampled per template, and a template's sum says per document in how many of its routes
a relation occurs: all of them points at the template (the query, a shared header), a few at
the content of those pages.

| Role    | What it is                                                | Revalidated                                              |
| ------- | --------------------------------------------------------- | -------------------------------------------------------- |
| `page`  | a page rendered from content                              | yes                                                      |
| `list`  | a rendered list: sitemap, an index, a feed                | yes; broad tags are expected, a new document must appear |
| `build` | queries only a build runs, such as `generateStaticParams` | no; a new URL renders on its first request               |

## The layers of the map

| Layer         | Holds                                                                   | File                                      |
| ------------- | ----------------------------------------------------------------------- | ----------------------------------------- |
| routes        | templates, roles, queries, params, paths                                | `routes.json`, written by the agent       |
| response tags | every tag each route's queries carry                                    | `runs/<id>.collected.json`                |
| tag classes   | what each tag stands for, from probes                                   | `runs/<id>.collected.json`                |
| reads         | which document each value of a result came from, reached from which     | `runs/<id>.collected.json`                |
| events        | what a publish of each document sends: predicted, and observed by touch | `runs/<id>.analysis.json`, `touches.json` |
| relations     | per route and document: how the route uses it, what it reacts to        | `runs/<id>.analysis.json`                 |
| runs          | before and after a fix, as two run ids, compared by `compare.mjs`       | `runs/`, `compare-*.json`                 |

## A relation: route × document

Two independent things describe a pair.

**How the route uses the document** (`rel`), from the reads:

- `content`: it shows something of the document beyond what a URL is built from;
- `link`: it reads only the document's slug values and language, to build a link to it;
- none: the document is not in the route's result.

A link only needs refreshing when the target's URL changes; the tags cannot express that, the
audit can.

**What the route reacts to when the document is published**: the tags they share.

- `reach`, the broadest shared class. That is what the route actually reacts to: with the
  page type tag shared, its own document tag narrows nothing, since every page publish
  reaches the route anyway.
- `cover`, the most selective shared class. What would still cover the pair if the broader
  tags went away: the fix keeps the relation if `cover` is a document or slug.

## Verdicts, as the report draws them

| Shape          | `rel`   | `reach` | Means                                                    |
| -------------- | ------- | ------- | -------------------------------------------------------- |
| filled square  | content | set     | shown, and refreshed                                     |
| hollow square  | link    | set     | linked to, and refreshed                                 |
| hatched square | none    | set     | not shown, invalidated anyway: waste                     |
| `!`            | set     | none    | shown, never refreshed: stale content, the worst finding |

Colour is `reach`: `_id` green, slug blue, `_type` orange, "all" red. A page area that is
orange end to end is the classic finding: every page refreshes on every page publish.

## Predictions and proof

`code` gives a complete audit by template and document type, predicted from the query shapes
(`references/sanity/predict.md`), each tag with the fragment that causes it. `fetch` measures
the tags of every route and the documents it shows, and checks the prediction cell by cell.
Report each finding with the level it rests on.
