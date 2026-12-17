# revalidation-audit

A Claude Code skill that audits and fixes how a Next.js site on Sanity revalidates its cache:
which publish re-renders which routes, where one publish re-renders far too much, and where
content is never refreshed.

About the skill:
[Revalidation Audit Skill: Fix Sanity Revalidation in Next.js](https://focusreactive.com/blog/nextjs-sanity-sync-tag-map/).

![The coverage table: routes against documents, coloured by the tag through which a publish reaches the route](https://raw.githubusercontent.com/focusreactive/revalidation-audit-skill/main/skills/revalidation-audit/docs/coverage-table.png)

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

## Use

In a Claude Code session, run `/revalidation-audit` inside the project, or
`/revalidation-audit [path to the project]` if the skill is installed globally. It starts by
reading the code only; it runs read-only queries against your dataset only after you allow it
in `revalidation-audit/permissions.json`, and it never writes to the dataset. What it does,
how to read the table and the access levels: [`skills/revalidation-audit/README.md`](https://github.com/focusreactive/revalidation-audit-skill/blob/main/skills/revalidation-audit/README.md).

## Supported versions

Checked in December 2026 on Next.js 16.5 (App Router, Cache Components) with `next-sanity`
13.5, `sanity` 7.1 and Query API `v2026-12-01`. The project must use the App Router and
`next-sanity`. The skill's scripts need Node.js 20.11 or newer and no packages.

## Read more

How sync tags work, how GROQ query shapes change them, and the pitfalls found on real sites:
[Sanity Sync Tags: How GROQ Queries Affect Next.js Cache Revalidation](https://focusreactive.com/blog/sanity-sync-tags-for-revalidation/).

## Development

The repository root is the plugin and its own marketplace (`.claude-plugin/`); the skill is
`skills/revalidation-audit/`. How to work on it: [`CLAUDE.md`](https://github.com/focusreactive/revalidation-audit-skill/blob/main/CLAUDE.md). Tests:
`node --test`.

## Built by FocusReactive

We are a Sanity agency partner. We build and maintain Sanity + Next.js sites: custom Studio,
migrations, caching and revalidation. [Work with us](https://focusreactive.com/sanity-expert-agency/).

## License

MIT, FocusReactive. See [`LICENSE`](https://github.com/focusreactive/revalidation-audit-skill/blob/main/LICENSE).
