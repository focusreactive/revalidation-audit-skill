# revalidation-audit

A Claude Code skill that audits how a Next.js site on Sanity revalidates its cache, and fixes
it when asked.

About the skill:
[Revalidation Audit Skill: Fix Sanity Revalidation in Next.js](https://focusreactive.com/blog/nextjs-sanity-sync-tag-map/).

`next-sanity` tags each cached response with the sync tags Sanity returns. A publish clears
every cache entry that shares a tag with it. The query shape decides which tags a query gets.
One filter without a selector can make a single publish re-render the whole site, and content
read outside the tagged fetch is refreshed by no publish. The skill finds both, and shows the
query fragment or the fetch that causes each one.

![The coverage table: routes against documents, coloured by the tag through which a publish reaches the route](docs/coverage-table.png)

Rows are routes, columns are documents. The colour shows the tag through which a publish of
the document reaches the route: green through the document's own tag, orange through the tag
of its whole type, so any publish of that type re-renders the route. The shape shows how the
route uses the document. A hatched square is a re-render for nothing. A `!` is content that
never refreshes.

## What it does

- Reads the app and predicts which publishes reach which routes, per template and document
  type.
- With your permission, runs the queries read-only against the dataset and measures this for
  every route and document.
- Writes a report with the findings, worst first, and opens the table above on a local page.
- When you ask, fixes queries one at a time. Each fix comes with tests, a check of old against
  new results on every route, and a before and after comparison.

The audit never writes to your dataset.

## Install

As a Claude Code plugin, in a Claude Code session:

```
/plugin marketplace add focusreactive/revalidation-audit-skill
/plugin install revalidation-audit@revalidation-audit
```

Or as a skill only, with the [`skills`](https://www.npmjs.com/package/skills) CLI:

```bash
npx skills add focusreactive/revalidation-audit-skill            # this project
npx skills add focusreactive/revalidation-audit-skill --global   # all projects
```

Or copy this folder into the project's `.claude/skills/`.

Requirements: Node.js 20.11 or newer, no packages. The project uses the Next.js App Router
and `next-sanity`. Checked in December 2026 on Next.js 16.5 (Cache Components) with
`next-sanity` 13.5 and `sanity` 7.1.

## Use

In a Claude Code session started inside the project:

```
/revalidation-audit
```

If the skill is installed globally, from anywhere:

```
/revalidation-audit [path to the project]
```

The skill writes everything to `<project>/revalidation-audit/` and makes sure git ignores
that folder. What it may do is set in `<project>/revalidation-audit/permissions.json`:

| Level            | Allows                                                                           |
| ---------------- | -------------------------------------------------------------------------------- |
| `code` (default) | reading the code; a full prediction per template and document type               |
| `fetch`          | read-only queries against the dataset; the measured table per route and document |

## Read more

How sync tags work, how GROQ query shapes change them, and the pitfalls found on real sites:
[Sanity Sync Tags: How GROQ Queries Affect Next.js Cache Revalidation](https://focusreactive.com/blog/sanity-sync-tags-for-revalidation/).

## License

MIT, FocusReactive.
