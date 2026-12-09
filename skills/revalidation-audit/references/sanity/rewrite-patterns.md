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
- Keep `_type` in a correlated lookup: with nothing selective left next to the correlation,
  the filter has neither a selector nor `_type`, and the whole response carries only "any"
  (`sync-tags.md`, rules 4 and 6).

## A filter with neither a selector nor `_type`

- Before: `{"items": *[defined(featured)], "settings": *[_id == "settings"][0]}`, or a reverse
  lookup `*[_id == $id][0]{ name, "posts": *[references(^._id)]{title} }` — the whole response
  carries only "any": every publish in the dataset reaches the route, and the other parts'
  own tags (here the settings or the author document tag) are not in it.
- After: `_type` on that filter, `*[_type in ["article", "page"] && defined(featured)]` or
  `*[_type == "post" && references(^._id)]` — one type tag per listed type, and the other
  parts keep their own tags.
- Not equivalent when a document of a type not listed matched before: list every type the
  filter can match, from the schema and the data.

## Empty-slug check in a lookup by slug

- Before: `*[_type == "page" && (slug.current == $slug || !defined(slug.current))][0]` — the
  `||` has an operand that is not a selector, so the lookup gets the `page` type tag
  (`sync-tags.md`, rule 12).
- After: the document without a slug (usually the home page) looked up on its own, by `_id`
  or by its own query on its route, and `*[_type == "page" && slug.current == $slug][0]`
  everywhere else — the slug tag.
- Not equivalent when the app relies on the fallback for a slug that matches nothing: then
  the route showed the slugless document under any unknown URL. Check what the app does with
  "not found" before splitting.

## One query for every route

- Before: a superquery whose tags are the union of everything any route might show.
- After: one query per route's need, or the shared part fetched once on its own.
- Whether splitting helps depends on how the cache is scoped; measure before and after.

These are candidates from measurements on a test dataset; grow this list from fixes that
passed the full loop in `fix-loop.md`.
