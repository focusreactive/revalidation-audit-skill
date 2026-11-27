# Code level: what a manual read found that the audit's report did not

Step: 1, audit from the code. Project: a Next.js 16 site with Cache Components, about 25
document types, three languages, language singletons with fixed ids, every filter scoped by
`_type` (checked in CI).

A reviewer read the same code without the skill. The skill's prediction was right on tag
width where the reviewer was not: the reviewer took "`_type` plus a field gives a type tag"
from the project's own notes and applied it to `slug.current` lookups. But the report
missed three things the reviewer found:

1. **A document read for one field on every route, edited for another.** The settings
   singleton holds the dictionary (every route) and shared sections (a few templates).
   Tags are per document, so editing the shared sections re-renders every route. The
   template × type table cannot show it. `predict.md` should ask, for each document read
   on every route, which of its fields each template uses, and the report should list the
   fields that only some templates need as a split candidate (a schema change).
2. **A `filter` dependency on every route.** The header checks that a singleton page
   exists (`defined(*[_id == ...][0]._id)`), so that page's every edit re-renders the whole
   language. It was predicted with `use: "filter"`, but the viewer draws it like a link and
   the report did not mention it. `report.md` should list every document a layout query
   reads without showing.
3. **Link-only dereferences in the layout.** Menu links dereference whole page documents
   for the slug, so a body edit of any page in the menu re-renders the whole language. It
   shows as link cells; the report should say how many documents that is and that only a
   denormalised slug would avoid it.

Also outside the skill's scope, but found by the reviewer and useful to the owner: no
time-based fallback in production, CDN headers on a cached route handler, caches outside
Sanity (form definitions, a cron-fed import).

At level fetch this was not found either: the settings documents had no shared sections and
an empty dictionary, so nothing showed. With data, the analysis would still miss it: it
counts per document. `reads[].fields` already holds the paths each route read; the analysis
could flag a document whose read paths differ between templates as a split candidate.
