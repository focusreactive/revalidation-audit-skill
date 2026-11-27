// Project-specific parts of collect.mjs. Copy this file to <artifacts>/hooks.mjs only when
// the declarative fields of routes.json cannot describe the project, and edit it there.
// Export only what you need; anything not exported falls back to routes.json.

// Params for every route of a template, when they do not come from one list query
// (routes.json "params"): from the file system, several queries, a config file.
// Return [{ params, row }] where params go to the template's queries and row feeds the path;
// return undefined to fall back to routes.json. As copied, it falls back for every template.
export async function enumerate() {
  return undefined;
}

// For example:
//
// export async function enumerate(template, { query, documents }) {
//   if (template.id !== "landing") return undefined;
//   const { result } = await query(`*[_type == "landing"]{ "slug": slug.current, market }`);
//   return result.map((row) => ({ params: { slug: row.slug }, row }));
// }

// The URL of one route, when a path template ("/{language}{pathname}") is not enough.
//
// export async function path(template, params, row, { documents }) {
//   return row.market === "global" ? `/${params.slug}` : `/${row.market}/${params.slug}`;
// }
