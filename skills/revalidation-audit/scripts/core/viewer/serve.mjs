#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
// Serves the viewer over one audit directory: analysis.json and the files of one run at a time
// (runs/<id>.collected.json, runs/<id>.analysis.json), re-read on every request so a rebuilt
// audit shows on reload. Started again on a port a viewer already holds, it asks that one to
// stop and takes its place: never kill it by name.
//
//   node scripts/core/viewer/serve.mjs <audit dir> [--port 4800]
import { createServer } from "node:http";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { runFile } from "../runs.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { port: { type: "string", default: "4800" } },
});
if (!positionals[0]) {
  console.error("usage: node scripts/core/viewer/serve.mjs <audit dir> [--port 4800]");
  process.exit(1);
}
const DIR = resolve(positionals[0]);
const PAGE = resolve(import.meta.dirname, "index.html");
const STOP = "x-synctags-viewer";
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

// The page reads one run at a time. It gets the index of analysis.json with the selected run's
// analysis merged in, and that run's collected file with every other run as an id and label.
function views(runId) {
  const index = readJson(resolve(DIR, "analysis.json"));
  if (!index) return {};
  const runs = index.runs ?? [];
  const pick = runs.find((r) => r.id === runId) ?? runs.at(-1);
  if (!pick) return { analysis: { ...index, runs: [] } };
  const a = readJson(runFile(DIR, pick.id, "analysis"));
  const c = readJson(runFile(DIR, pick.id, "collected"));
  if (!a || !c) return { analysis: { ...index, runs: [] } };
  const { predicted, events, predictionCheck, cells, routes, aggregates, impact } = a;
  return {
    analysis: {
      ...index,
      predicted,
      events,
      predictionCheck: { [pick.id]: predictionCheck },
      runs: runs.map((r) => (r.id === pick.id ? { ...r, cells, routes, aggregates, impact } : r)),
    },
    collected: {
      ...c,
      runs: runs.map((r) =>
        r.id === pick.id ? c.run : { id: r.id, label: r.label, name: r.name },
      ),
    },
  };
}

const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  try {
    // Only another serve.mjs stops it: a page in the browser cannot send a POST with a custom
    // header to another origin without a CORS preflight, which this server never answers.
    if (path === "/__stop" && req.method === "POST" && req.headers[STOP] === "stop") {
      send(res, 200, "text/plain", "stopping");
      return server.close(() => process.exit(0));
    }
    if (path === "/") return send(res, 200, "text/html; charset=utf-8", readFileSync(PAGE));
    // Only what the page needs to know about access: the level, never tokens.
    if (path === "/permissions.json") {
      const file = resolve(DIR, "permissions.json");
      const p = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
      return send(res, 200, "application/json", JSON.stringify({ level: p.level ?? "code" }));
    }
    if (path === "/analysis.json" || path === "/collected.json") {
      const v = views(new URL(req.url, "http://x").searchParams.get("run"))[path.slice(1, -5)];
      // There is no collected run at level code; the page then draws the prediction alone.
      return v
        ? send(res, 200, "application/json", JSON.stringify(v))
        : send(res, 404, "text/plain", "not yet");
    }
    return send(res, 404, "text/plain", "not found");
  } catch (err) {
    return send(res, 500, "text/plain", String(err));
  }
});

const port = Number(values.port);
function start(retry) {
  server.once("error", (err) => {
    if (err.code !== "EADDRINUSE" || !retry) {
      console.error(
        err.code === "EADDRINUSE"
          ? `port ${port} is taken by something that is not a viewer: pass --port`
          : err.message,
      );
      process.exit(1);
    }
    void takeOver();
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`audit  ${DIR}`);
    console.log(`viewer http://127.0.0.1:${port}/`);
  });
}
start(true);

// Asks the viewer already on the port to stop, then takes the port.
async function takeOver() {
  await fetch(`http://127.0.0.1:${port}/__stop`, {
    method: "POST",
    headers: { [STOP]: "stop" },
  }).catch(() => {});
  setTimeout(() => start(false), 500);
}

function send(res, status, type, body) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}
