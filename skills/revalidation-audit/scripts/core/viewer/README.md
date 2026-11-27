# Viewer

A static page over one audit: `analysis.json` and the files of one run
(`../../../references/format.md`), handed out by `serve.mjs` one run at a time. It renders
them and draws no conclusion of its own. No build, no dependencies.

```bash
A=<project>/revalidation-audit
node scripts/sanity/collect.mjs --artifacts $A --run v1   # writes $A/runs/v1.collected.json
node scripts/core/analyze.mjs $A                          # writes $A/runs/v1.analysis.json, $A/analysis.json
node scripts/core/viewer/serve.mjs $A                     # http://127.0.0.1:4800/
```

The server re-reads the files on every request: rebuild, reload. Choosing another run loads
that run's files. Level, run, event, selection and open groups are kept in the URL hash, so a
link reopens the view. Started again on the same port, `serve.mjs` stops the running viewer
with a POST only another `serve.mjs` sends, and takes its place.

## One visual language

- **Colour** is what the route reacts to when a document is published, the broadest tag
  the two share (`reach`): `_id` green (subscribed to the document itself), slug blue, `_type`
  orange (subscribed to the whole type, so every publish of the type reaches it), all red. The same colours mark tags everywhere.
- **Shape** is how the route uses the document: a filled square shows its content, a hollow
  one only a link to it, a hatched one does not show it and is invalidated anyway, a `!` shows
  it and is never refreshed.

## Levels

One table, at two levels of detail, one per level of access: Code the prediction by template
and document type, Fetch the measured table by route and document. A level `permissions.json`
does not allow says, quietly, what it would give, what it touches, and that it needs the
person's explicit approval; the server passes the page only `level` from that file, never a
token.

## The coverage table

Rows are route templates grouped by role (pages, rendered lists, build only); ▸ opens a
template into its URLs. Columns are document types; ▸ opens a type into its documents. Σ rows
and columns are the sums from `analysis.aggregates`: a Σ cell shows only how many route ×
document pairs it holds, with a red ! when one is never refreshed, because no single glyph can
stand for a mix of them. "Only intersections" keeps the columns that meet the selected row, or
the rows that meet the selected column. A publish chosen in the On Publish menu, or by a
document's column header, marks at the right of each row the routes it invalidates and through
which tag. Chosen in the menu, it also opens the side panel full screen; closing the panel
keeps the publish selected.

## Side panel

It shows the last thing clicked: a cell (Σ or not) its intersection, a row header its route
or template, a column header its document's publish or its type, the On Publish menu its publish.
× closes it and any click in the table opens it again; ⤢ opens it full screen (Esc returns),
where routes, publishes and pairs show what the query read from each document.
