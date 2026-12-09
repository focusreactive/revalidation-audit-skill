// A synthetic audit of a small invented site, for screenshots of the viewer and for whoever
// changes it. Nothing here comes from a real project.
//
//   node dev/demo.mjs [out dir, default dev/demo-audit]
//   node skills/revalidation-audit/scripts/core/viewer/serve.mjs dev/demo-audit
//
// The site: pages looked up by slug, blog posts looked up by a field not named slug (so every
// post publish reaches every post), a blog index whose "more by the author" lookup has no
// `_type` (so its whole response carries only the "all" tag), a sitemap that reads everything,
// and one post whose author is shown with no tag of the author's own (never refreshed).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, "demo-audit"));
const ANALYZE = resolve(import.meta.dirname, "../skills/revalidation-audit/scripts/core/analyze.mjs");

const tags = { all: { class: "any", ref: "*" } };
const documents = {};
const add = (id, type, title, { slug, pathname, refs = [] } = {}) => {
  tags[`d:${id}`] = { class: "document", ref: id };
  tags[`t:${type}`] = { class: "type", ref: type };
  if (slug) tags[`s:${slug}`] = { class: "slug", ref: slug };
  documents[id] = {
    type, title, language: "en",
    urlValues: slug ? [slug] : pathname ? [pathname] : [], slugValues: slug ? [slug] : [],
    tags: { document: `d:${id}`, draft: null, slugs: slug ? [`s:${slug}`] : [] },
    refs: refs.map(([path, to, label]) => ({ path, to, label, within: "link", scope: "link" })),
  };
};

const PAGES = ["home", "about", "pricing", "contact"];
const PLANS = ["plan-free", "plan-pro", "plan-team"];
const POSTS = [["post-launch", "launch", "author-ann", "We launched"], ["post-pricing", "new-pricing", "author-bob", "New pricing"], ["post-hiring", "hiring", "author-bob", "We are hiring"]];
for (const p of PAGES) add(`page-${p}`, "page", p[0].toUpperCase() + p.slice(1), { slug: p });
for (const p of PLANS) add(p, "plan", p.slice(5));
add("author-ann", "author", "Ann");
add("author-bob", "author", "Bob");
for (const [id, path, author, title] of POSTS) add(id, "post", title, { pathname: path, refs: [["author", author, null]] });
add("header", "header", "Header", { refs: [["links[0].page", "page-about", "About"], ["links[1].page", "page-pricing", "Pricing"]] });
add("footer", "footer", "Footer", { refs: [["links[0].page", "page-contact", "Contact"], ["links[1].post", "post-launch", "Launch"]] });

// A read of content takes the title; a link takes only what the URL is built from.
const read = (doc, from = null, at = null) => ({ doc, from, at, fields: { title: [documents[doc].title] } });
const link = (doc, from = null, at = null) => ({ doc, from, at, fields: { slug: documents[doc].urlValues } });
const layout = {
  tags: ["d:header", "d:footer", "d:page-about", "d:page-pricing", "d:page-contact", "d:post-launch"],
  reads: [read("header"), read("footer"), link("page-about", "header", "links[].page"), link("page-pricing", "header", "links[].page"), link("page-contact", "footer", "links[].page"), link("post-launch", "footer", "links[].post")],
};
const route = (template, path, root, own, reads, queries, withLayout = true) => ({
  id: path, template, path, alias: null, root, params: {}, queries: queries.map((name) => ({ name, params: {} })),
  tags: [...new Set([...own, ...(withLayout ? layout.tags : [])])].sort(),
  reads: [...reads, ...(withLayout ? layout.reads : [])],
});

const routes = [
  ...PAGES.map((p) => p === "pricing"
    ? route("page", `/${p}`, `page-${p}`, [`s:${p}`, "t:plan"], [read(`page-${p}`), ...PLANS.map((x) => read(x))], ["PAGE", "PLANS", "LAYOUT"])
    : route("page", `/${p}`, `page-${p}`, [`s:${p}`], [read(`page-${p}`)], ["PAGE", "LAYOUT"])),
  // The last post shows its author with no tag of the author's own: never refreshed.
  ...POSTS.map(([id, path, author], i) => route("post", `/blog/${path}`, id, ["t:post", ...(i < 2 ? [`d:${author}`] : [])], [read(id), read(author, id, "author")], ["POST", "LAYOUT"])),
  route("blog", "/blog", null, ["all"], POSTS.flatMap(([id, , author]) => [read(id), read(author, id, "author")]), ["POSTS", "LAYOUT"]),
  route("sitemap", "/sitemap.xml", null, ["all"], [...PAGES.map((p) => link(`page-${p}`)), ...POSTS.map(([id]) => link(id))], ["SITEMAP"], false),
];

const templates = [
  { id: "page", label: "/{slug}", role: "page", route: "app/[slug]/page.tsx", queries: ["PAGE", "PLANS", "LAYOUT"] },
  { id: "post", label: "/blog/{pathname}", role: "page", route: "app/blog/[pathname]/page.tsx", queries: ["POST", "LAYOUT"] },
  { id: "blog", label: "/blog", role: "list", route: "app/blog/page.tsx", queries: ["POSTS", "LAYOUT"] },
  { id: "sitemap", label: "/sitemap.xml", role: "list", route: "app/sitemap.ts", queries: ["SITEMAP"] },
];

const P = (types, cls, use, origin, rule) => ({ types, class: cls, use, origin, rule });
const LAYOUT = { name: "LAYOUT", groq: '{ "header": *[_id == "header"][0]{ links[]{ page->{ slug } } }, "footer": *[_id == "footer"][0]{ links[]{ page->, post-> } } }', predicted: [
  P(["header", "footer"], "document", "content", "*[_id == \"header\"]", "lookup by _id"),
  P(["page", "post"], "document", "link", "links[]{ page-> }", "dereference"),
] };
const spec = {
  name: "demo",
  documentTypes: ["page", "post", "author", "plan", "header", "footer"],
  templates: [
    { ...templates[0], queries: [
      { name: "PAGE", groq: '*[_type == "page" && slug.current == $slug][0]', predicted: [P(["page"], "slug", "content", "slug.current == $slug", "lookup by slug")] },
      { name: "PLANS", groq: '*[_type == "plan"]', predicted: [P(["plan"], "type", "content", '*[_type == "plan"]', "list of a type")] },
      LAYOUT,
    ] },
    { ...templates[1], queries: [
      { name: "POST", groq: '*[_type == "post" && pathname == $pathname][0]{ ..., author-> }', predicted: [
        P(["post"], "type", "content", "pathname == $pathname", "lookup by a field not named slug"),
        P(["author"], "document", "content", "author->", "dereference"),
      ] },
      LAYOUT,
    ] },
    { ...templates[2], queries: [
      { name: "POSTS", groq: '*[_type == "post"]{ title, author->, "more": *[references(^.author._ref)]{ title } }', predicted: [
        P(["post"], "type", "content", '*[_type == "post"]', "list of a type"),
        P(["author"], "document", "content", "author->", "dereference"),
        P(["post"], "any", "content", "*[references(^.author._ref)]: no selector and no _type, so the whole response carries only \"all\"", "sync-tags 6"),
      ] },
      LAYOUT,
    ] },
    { ...templates[3], queries: [
      { name: "SITEMAP", groq: "*[defined(slug.current) || defined(pathname)]{ slug, pathname }", predicted: [P(["page", "post"], "any", "link", "defined(slug.current) || defined(pathname)", "filter on a field, no type")] },
    ] },
  ],
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "runs"), { recursive: true });
const write = (file, data) => writeFileSync(join(OUT, file), JSON.stringify(data, null, 2) + "\n");
write("routes.json", spec);
write("permissions.json", { level: "fetch" });
write("runs/v1.collected.json", {
  format: "synctags-collected/2", generatedAt: "2026-01-01T00:00:00.000Z",
  target: { name: "demo", project: "demo", dataset: "production", apiVersion: "v2026-01-01", perspective: "published" },
  tags, documents, events: [],
  run: { id: "v1", label: "v1", name: "demo", collectedAt: "2026-01-01T00:00:00.000Z", source: "routes.json", templates, routes },
});
execFileSync(process.execPath, [ANALYZE, OUT], { stdio: "inherit" });
console.log(`demo audit in ${OUT}`);
