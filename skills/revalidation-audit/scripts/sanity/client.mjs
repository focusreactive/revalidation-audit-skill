// The only way the skill reaches Sanity, and it only reads. Each call checks permissions.json
// first, so a script cannot do more than the file allows, whatever its caller asks for.
import { ensure, token } from "../core/permissions.mjs";

// The version the audit queries with when permissions.json names none. It should be the one
// the deployed app sends (SKILL.md, step 1); this default only keeps a first run going.
export const DEFAULT_API_VERSION = "v2026-10-22";

const auth = (t) => (t ? { authorization: `Bearer ${t}` } : {});

export function client(perms, { apiVersion = perms.fetch.apiVersion ?? DEFAULT_API_VERSION } = {}) {
  const { projectId, dataset } = perms.fetch;
  if (!projectId || !dataset) throw new Error(`${perms.file}: "fetch" needs projectId and dataset`);
  // Apps write the version as next-sanity takes it ("2025-02-19"); the URL needs the "v".
  if (!String(apiVersion).startsWith("v")) apiVersion = `v${apiVersion}`;
  const host = `https://${projectId}.api.sanity.io/${apiVersion}`;
  const readToken = () => token(perms.fetch.token, perms);

  // POST with the GROQ and params in the body: queries that inline many fragments pass the
  // length a URL may have, and the API then answers a GET with an HTML error page.
  async function query(groq, params = {}) {
    ensure(perms, "fetch", "running a query against the dataset");
    const res = await fetch(`${host}/data/query/${dataset}?perspective=published`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth(readToken()) },
      body: JSON.stringify({ query: groq, params }),
    });
    const body = await read(res);
    return { result: body.result, syncTags: body.syncTags ?? [] };
  }

  return { query, apiVersion };
}

// The body of a response, with the status in the error when the request failed or the API
// answered with something that is not JSON (a gateway page, a proxy error).
async function read(res) {
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${res.status} ${res.statusText}: not JSON: ${text.slice(0, 200)}`);
  }
  if (!res.ok)
    throw new Error(
      `${res.status}: ${body.error?.description ?? body.message ?? text.slice(0, 200)}`,
    );
  return body;
}
