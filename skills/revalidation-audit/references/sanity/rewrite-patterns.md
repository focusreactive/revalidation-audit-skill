# Rewrite patterns

Each pattern: the shape before, the shape after, what it does to the tags, and when it is not
equivalent. Tag effects come from `sync-tags.md`; prove every rewrite on the project with the
differential check before relying on it.

## Lookup by URL in a field not named `slug`

- Before: `*[_type == "page" && pathname.current == $path && language == $lang][0]` — type tag.
- After: the URL key in a field named `slug`, `*[_type == "page" && slug.current == $path && language == $lang][0]` — slug tag for that value.
- Needs a schema change and a backfill of every document of the type, and keeping the new
  field in sync with the old one for editors. A publish that renames the slug reaches the old
  and the new URL. Propose it with that cost.

## Language version through translation metadata

- Before: `*[_type == "page" && language == $lang && _id in *[_type == "translation.metadata" && references(^.^.ref._ref)][0].translations[].value._ref][0]` — the page type tag, from `_type` next to a correlated filter.
- After: reach the version by dereference from the metadata document, so the selector is an
  `_id` read from data: document tags for the versions, plus the `translation.metadata` type
  tag from the metadata lookup.
- Drop `_type` from a correlated lookup only with care: with nothing selective left next to
  the correlation, the scan gets no tag at all and the result can go stale (`sync-tags.md`,
  rule 4). Measure.

## An unselective scan next to anything selective

- Before: `{"items": *[defined(featured)], "settings": *[_id == "settings"][0]}` — the
  `items` scan is covered by nothing.
- After: `*[_type in ["article", "page"] && defined(featured)]` — one type tag per listed type.

## One query for every route

- Before: a superquery whose tags are the union of everything any route might show.
- After: one query per route's need, or the shared part fetched once on its own.
- Whether splitting helps depends on how the cache is scoped; measure before and after.

These are candidates from measurements on a test dataset; grow this list from fixes that
passed the full loop in `fix-loop.md`.
