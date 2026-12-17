# Routes in a Next.js App Router project

What the agent reads to write `routes.json`. Read the code; do not guess from names.

## Finding the routes

- Every `page.tsx` under `app/` is a template; route groups `(name)` do not appear in the
  URL, `[param]`, `[...param]` and `[[...param]]` do. Note catch-all routes that resolve
  several document types (pages win over blog posts, for example): their query may look up
  more than one type before rendering.
- `generateStaticParams` says which params a template is built with. The query it runs is a
  `build` role entry, not revalidated. Use the same query, or one that returns the same rows
  with what the path needs, in the template's `params`.
- `sitemap.ts`, `robots.ts`, feeds and route handlers that fetch content are `list` routes:
  revalidated, and broad by nature.
- Layouts fetch too. A query in `layout.tsx` (header, footer, settings) is part of every
  route under it: list it in each template it covers.
- Metadata (`generateMetadata`) fetches count as well.

## When there is no app tree

Some projects keep their routes elsewhere: a map of route name to query and params in a
module, a script that renders pages, a non-Next framework. The source does not matter;
`routes.json` describes what is rendered. Group routes that run the same query into one
template, mark lists that only enumerate params as `build`, and say in the report where the
routes came from. Paths written without a router to follow are notional: say so too.

## Finding the queries

- Follow the data from the page: which loader or `sanityFetch` call, which query constant,
  which params. Write the GROQ text into `routes.json` as the app sends it, with `source`
  pointing at the file and line.
- `sanity typegen` output lists every query it found; use it to check that no query was
  missed, not as the source of which route runs what.
- Fragments interpolated into queries are part of the query; resolve them. When there are many,
  get the exact text the app sends by evaluating the query modules with the project's own
  tooling (its TypeScript runner or bundler, with `next-sanity` and path aliases resolved),
  and keep that script in `<artifacts>/tools/` so the GROQ in `routes.json` can be refreshed
  after every change to the queries, keeping each query's `source`.

## How the cache sees it

Read from `next-sanity` 13.5 and checked on a Next.js 16.5 app with Sanity 7.1 on 2026-12-17;
for an older `next-sanity`, read its `defineLive` in `node_modules` the same way.

- With `defineLive`, `sanityFetch` tags the cache entry with the response's `syncTags`, each
  prefixed `sanity:` (`sanity:s1:…`), plus the tags the caller passes. With Cache Components
  it calls `cacheTag` and `cacheLife` inside the caller's `'use cache'` scope; without them it
  passes the tags to `fetch` as `next.tags` with `revalidate: false`.
- **With Cache Components, every `'use cache'` scope is a cache entry of its own.** A tag
  re-renders the scopes that carry it and the route's shell; a sibling scope keeps its cached
  result. Measured: revalidating the "any" tag a person page carried from its main scope
  re-rendered that scope and left the layout's footer scope, which read content untagged, as
  it was. So give every query the `entry` it runs in (the function or component that holds
  the `'use cache'`), the same name for queries in one scope, in `routes.json`; without
  Cache Components leave `entry` out: the route is one entry.
- Content read outside `sanityFetch` (a plain `client.fetch`, an `unstable_cache` or `fetch`
  with no sync tags, a build-time import) gets no tag: mark the query `"tagged": false`.
  The collector still reads what it shows but adds none of its tags, so a route measures the
  tags the app really stores. In its own entry it is never refreshed; in an entry with tagged
  queries, or in a route without Cache Components, it is refreshed when they are.
- What revalidates: `<SanityLive>` (its default action calls `revalidateTag(tag, "max")` in
  production, so the first request after a publish still gets the old page and triggers the
  re-render; `updateTag` in development), or a Sync Tag Invalidate Function, alone or with
  `<SanityLive waitFor="function">`, or a webhook calling a route handler. **Check the
  prefix in every route handler that revalidates**: a function's `event.data.syncTags` comes
  without `sanity:`, and `revalidateTag("s1:…")` invalidates nothing that `sanityFetch`
  cached (measured: nothing re-rendered; with `sanity:s1:…` the scopes carrying it did).
  `parseTags` from `next-sanity/live` expects tags that already carry the prefix. A handler
  that passes the tags on unprefixed means no publish reaches the cache through it: the
  first finding of the report.
- A route that is not prerendered still gets its tags on first render; build output alone
  does not show every route's tags. For the prerendered ones, `next build` writes the tags it
  stored to `.next/server/app/<path>.meta` (`x-next-cache-tags`): at level `fetch`, when the
  person allows a build, compare them with the route's measured `tags` minus the prefix. They
  matched exactly on the test app once the untagged query was marked.
