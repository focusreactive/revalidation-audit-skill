# Sync tags: what Sanity tags, measured

Sanity documents the outline since late 2026 (https://www.sanity.io/docs/content-lake/sync-tags):
`_id`, `slug.current` and `_type` are the only selectors, `->` adds the referenced document,
anything else without `_type` gives the dataset-wide tag, and a response carries fewer than
100 tags. The rules below agree with that page and go further; where they differ, the
measurement is written down (rule 13). Everything here was measured on test datasets. The tag
classes and rules 1–9 and 12 were last measured on 2026-12-09 with Query API `v2026-11-02` and
`v2026-11-25`, perspectives `published` and `drafts`; rules 10, 11 and 13 say when they were
measured. Treat it as observed behaviour at that date; when a measurement on the audited
project disagrees, the measurement wins, and say so in the report.

## Tag classes

A response carries opaque tags `s1:xxxxxx`. Each stands for one of:

| Class    | Stands for                                   | Comes from                                                                               |
| -------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| document | one document `_id`                           | `_id == X`, `_id in [...]`, `_id in ^.arr`, `->` dereference (the id read from the data) |
| slug     | one value at a path ending in `slug.current` | `slug.current == V`, any type, any nesting                                               |
| type     | every document of one `_type`                | `_type == T` in a filter with no narrower selector                                       |
| any      | every document                               | any filter in the query with no selector and no `_type`; the response then has it alone  |

The audit finds out what each tag stands for with probe queries (`collect.mjs`), never by
guessing.

## Which shape gets which tag

1. **The narrowest selector in a filter wins.** `_type == "page" && _id == X` carries only
   document X. Adding `_type` next to `_id` widens nothing.
2. **The selector is the field name, not its type.** `slug.current == V` gets the slug tag.
   A field of the `slug` type under any other name (`pathname.current`, `path.current`) is not
   a selector: with `_type` in the filter the response gets the type tag, without it "any"
   (rule 6). So a lookup by URL is only narrow when the URL key lives in a field named `slug`.
3. **Tags come from the filter as executed, not from the result.** An `_id` that matches
   nothing still gets its tag, so a cached "not found" is invalidated when that document
   appears. A dereference gets the tag of whatever document the data points to.
4. **A filter condition that depends on `^` contributes no selector.** That includes
   `_id in *[... ^ ...]`, an id list taken from a correlated subquery, as in a language-sibling
   lookup `_id in *[_type == "translation.metadata" && references(^.^.ref._ref)][0].translations[].value._ref`.
   Whatever else is in the filter decides: `_type == T` next to it gives the type tag (the
   usual case, so such lookups are broad), `_id in [literal]` gives document tags, nothing
   leaves a filter with no selector and no `_type` (rule 6). An uncorrelated id list,
   `_id in *[_id == "x"].refs[]`, stays narrow (one document tag per id); so does `^` inside
   a projection (`*[_id == ^.ref]`).
5. **`references()` is not a selector.** Nor is a condition on a subquery's result:
   in `*[count(*[_id == "a" && relatedId == ^._id]) > 0]` the `_id` selects for the inner
   filter only, and the outer filter has no selector. With `_type == T` on the outer filter
   the response carries the inner document tag and the type tag.
6. **A filter with no selector and no `_type` gives the whole response the "any" tag
   alone.** One such filter anywhere in the query (the outer filter, a sibling field, a
   subquery in a projection, a correlated subquery such as `*[references(^._id)]` or
   `*[lang == ^.lang]`) and the response carries only "any": the document, slug and type
   tags of every other part, `->` dereferences included, are not in it. Measured:
   - `{"a": *[_id == "x"][0], "posts": *[references("x")]{_id}}` → "any" only;
   - `*[_type == "author" && slug.current == $slug][0]{ name, "posts": *[references(^._id)]{title} }`
     → "any" only;
   - `*[_id == "c"][0]{"articles": *[references(^._id)]}` → "any" only;
   - `*[count(*[_id == "a" && relatedId == ^._id]) > 0]` → "any" only;
   - `*[defined(author)]{_id, "a": author->name}` → "any" only.

   So every publish in the dataset invalidates such a route: the query is over-broad, not
   stale. `_type == T` (or `_type in [...]`) on that filter gives it the type tag instead, and
   the other parts keep their own tags:
   `*[_id == $id][0]{ name, "posts": *[_type == "post" && references(^._id)]{_id} }` gives
   the author's document tag and the `post` type tag.
7. **Tags are per document, not per field.** A query that reads only the `pathname` of a
   dereferenced page and one that reads its body carry the same document tag.
8. **Every branch of `coalesce()` is tagged, the one that won or not.** In
   `coalesce(*[sibling lookup][0], ref->)` the response carries the tags of the sibling
   lookup and the document tag of `ref->`, even when the sibling was found and the fallback
   document is not shown: its publish still reaches the route.
9. **Repeated correlated type scans coarsen the whole response.** A subquery that combines
   `_type == T` with a condition through `^` (`_id in *[... references(^...) ...]`,
   `... == ^.field`), inside an array projection so it runs once per element, and several such
   projections in one response: past a threshold the response's document tags of the scanned
   types are replaced by their type tags, and on a larger dataset the response collapsed to the
   single "any" tag (a header and a footer resolving their links that way were enough; either
   alone was not). The tag count does not predict it; the number of correlated type scans does.
   Rewriting those lookups to dereference removed it with identical results. To check a shape:
   run the whole query and each top-level projection alone; the whole carrying fewer tags than
   the union of its parts, type tags in place of document tags, or a lone "any" tag are the
   symptoms.

10. **A scan in a conditional branch is tagged whether the branch runs or not.** In a
    projection `sections[]{ _type == "jobList" => { "jobs": *[_type == "job"] } }`, or the
    same through `...select(_type == "jobList" => {...})`, the response carries the `job`
    type tag even when no element takes the branch. Only a condition that is constant false
    (`select(false => ...)`) drops it. So a type scan inside a shared projection reaches every
    route that uses the projection; move it into a query that only the routes showing it
    run. Measured November 2026 at API `v2025-02-19`, perspective `published`.
11. **A computed `_id` is a selector.** `_id == "header-" + $language` gets the document tag
    of the id it evaluates to, like a literal. Measured as rule 10.
12. **`||` is a selector only when every operand is one.** `_id == A || _id == B` gets both
    document tags. An operand that is not a selector, such as the empty-slug check in
    `*[_type == "page" && (slug.current == $slug || !defined(slug.current))][0]`, leaves the
    `||` with no selector: `_type == T` next to it gives the type tag (`page` here), and
    without `_type` the whole response gets "any" (rule 6). Measured with rules 1–9.

13. **A response carries at most 99 tags; past that it collapses.** `*[_id in $ids]` with 99
    ids gets 99 document tags; with 100 it gets one tag: the type tag of the documents it read
    when they share a type, "any" when no document matched. With `_type == T &&` in the filter
    the 99 ids still get 99 document tags and no type tag (rule 1); at 100 they collapse to the
    `T` type tag. Sanity's page says the `_type` filter counts as one more tag and collapses at
    99; measured, it does not. The `drafts` perspective adds a draft tag per id, so 49 ids get 98
    tags and 50 collapse. Every value-specific tag of the response counts, from all its parts,
    so a page with long reference lists can cross the limit. Measured 2026-12-17 at API
    `v2026-12-01`, perspectives `published` and `drafts`.

## What a publish sends

The event's tags come from the changed document alone, before and after the change:

1. always its `_id`, its type, and "any";
2. one slug tag per value at any non-array path ending in `slug.current`, from the version
   before and the version after, so a renamed slug reaches both URLs;
3. the draft id as well, when a publish deletes a draft (a publish from Studio does);
4. saving a draft sends nothing on the published stream, so a Sync Tag Invalidate Function
   is not invoked by draft edits.

So a route is reached by a publish when it shares any of those tags. A route holding a type
tag is reached by every publish of that type, and a route holding "any" by every publish.

## In next-sanity

`defineLive` / `sanityFetch` cache a response with its `syncTags`, each prefixed `sanity:`, and
the caller's own tags, and nothing else. A Sync Tag Invalidate Function receives an event's
tags without the prefix; whatever revalidates (`<SanityLive>`, a route handler the function
calls) calls `revalidateTag` for each with the prefix, so a cache entry is invalidated exactly
when it shares a tag with the event. How a project wires it, and what to check:
`references/nextjs/routes.md`.
