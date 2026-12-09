# The report

`<artifacts>/report.md`, written by the agent from the analysis files, beside the viewer page.
For the person who owns the site: plain words, numbers from the files, no tag hashes.

1. **Verdict in two sentences.** How broad revalidation is today, in the terms that matter:
   "a publish of any page re-renders N of M pages".
2. **What was checked, and at which level.** Code read, queries measured. Anything only
   predicted is labelled so. A report at level `code` is
   a full report by template and type; it says what `fetch` would add.
3. **Findings, worst first.**
   - `!` relations: content shown and never refreshed. Each with route, document, and what
     loses the tag: a read outside the tagged fetch, or a measured response that disagrees
     with `sanity/sync-tags.md`.
   - Broad templates: which template carries which type or "all" tag, from which part of
     which query, and how many routes and publishes that affects.
   - Widest publishes: documents whose publish reaches many routes that do not show them.
4. **Recommendations**, each with: the query or structure to change, the rewrite pattern,
   what it narrows (from the tag rules or a differential run), its risk, and whether it needs
   a schema change or content writes.
5. **Before and after**, once fixes are made: the same numbers for the baseline and the last
   run, from `compare.mjs`, and per fix the documents whose publish changed reach and what
   the fix cost.

Say where the API version came from (`fetch.apiVersion`, or the default the scripts used),
and, for a project with no app tree, that the route paths are notional.

Keep the viewer as the place to look things up; the report says what matters and why.
