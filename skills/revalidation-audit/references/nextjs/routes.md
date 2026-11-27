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

- With `defineLive`, `sanityFetch` tags the cache entry with the response's `syncTags` (in a
  `'use cache'` scope with Cache Components, through `cacheTag`) plus the tags the caller
  passes.
- What revalidates: a Sync Tag Invalidate Function or a webhook calling a route handler that
  calls `revalidateTag` for each event tag; or `<SanityLive>` in the browser. Read which
  one the project uses and with which tag prefix.
- A route that is not prerendered still gets its tags on first render; build output alone
  does not show every route's tags.
