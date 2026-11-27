// What the audit may do to a target, read from <audit dir>/permissions.json on every run.
// Every operation beyond reading code goes through ensure(), which throws, with the reason,
// when the file does not allow it. The skill never edits the file; the person does.
//
//   level    code     read the code only: queries, schema, the app tree
//            fetch    also run read-only queries against the dataset, build the app
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const LEVELS = ["code", "fetch"];

// What each operation needs.
const NEEDS = {
  fetch: { level: "fetch" },
  build: { level: "fetch" },
};

export class PermissionError extends Error {}

export function loadPermissions(auditDir) {
  const file = resolve(auditDir, "permissions.json");
  const p = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const level = p.level ?? "code";
  if (!LEVELS.includes(level))
    throw new PermissionError(
      `${file}: unknown level "${level}", expected one of ${LEVELS.join(", ")}`,
    );
  // "env": files of NAME=value lines to look tokens up in, relative to the project (the folder
  // that holds the artifacts folder), such as the app's .env.local. The process env wins.
  const env = {};
  for (const name of [].concat(p.env ?? [])) {
    const path = resolve(dirname(resolve(auditDir)), name);
    if (!existsSync(path)) throw new PermissionError(`${file}: env file ${path} does not exist`);
    Object.assign(env, parseEnv(readFileSync(path, "utf8")));
  }
  // projectId and dataset are not secrets, but projects keep them in env files too, so they
  // may be given as "env:NAME" as well.
  const fetch = { ...p.fetch };
  for (const key of ["projectId", "dataset"]) {
    const ref = fetch[key];
    if (typeof ref !== "string" || !ref.startsWith("env:")) continue;
    fetch[key] = fromEnv(ref.slice(4), env);
    if (!fetch[key])
      throw new PermissionError(
        `${file}: ${ref.slice(4)} (fetch.${key}) is set neither in the environment nor in the env files`,
      );
  }
  return { file, level, fetch, env };
}

// The one place the scripts read the environment. They run on their own, outside the app and
// its env module, so they read process.env directly.
// oxlint-disable-next-line node/no-process-env
const fromEnv = (name, files) => process.env[name] || files?.[name];

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

export function allows(perms, op) {
  const need = NEEDS[op];
  if (!need) throw new Error(`unknown operation "${op}"`);
  return LEVELS.indexOf(perms.level) >= LEVELS.indexOf(need.level);
}

export function ensure(perms, op, what = op) {
  if (allows(perms, op)) return;
  const need = NEEDS[op];
  throw new PermissionError(
    `Not allowed: ${what}. It needs level "${need.level}" (the file has "${perms.level}") in ${perms.file}. Only the person raises it.`,
  );
}

// A token named in the file as "env:NAME" is read from the environment, or from the env files
// the permissions name; it never sits in permissions.json, and nothing prints it.
export function token(ref, perms) {
  if (!ref) return null;
  if (!String(ref).startsWith("env:"))
    throw new PermissionError(`a token must be given as "env:NAME", not inline`);
  const name = ref.slice(4);
  const value = fromEnv(name, perms?.env);
  if (!value)
    throw new PermissionError(
      `${name} is set neither in the environment nor in the env files of permissions.json`,
    );
  return value;
}
