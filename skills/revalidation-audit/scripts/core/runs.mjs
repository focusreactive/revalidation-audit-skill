// Where the files of each run live: <artifacts>/runs/<id>.collected.json, written by collect,
// and <artifacts>/runs/<id>.analysis.json, written by analyze. One file per run keeps every
// file small enough to write and to load, and lets a new run leave the others as they were.
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

// Code unit order, as Array#sort() without a compare function puts strings.
export const byString = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const RUN_ID = /^[A-Za-z0-9][\w.-]*$/;

export function runFile(dir, id, kind) {
  if (!RUN_ID.test(id ?? ""))
    throw new Error(`run id "${id}" must be letters, digits, ".", "_" or "-": it names a file`);
  return resolve(dir, "runs", `${id}.${kind}.json`);
}

// Run ids that have a collected file.
export function runIds(dir) {
  const runs = resolve(dir, "runs");
  if (!existsSync(runs)) return [];
  return readdirSync(runs)
    .filter((f) => f.endsWith(".collected.json"))
    .map((f) => f.slice(0, -".collected.json".length));
}
