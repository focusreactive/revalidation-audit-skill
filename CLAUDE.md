# This repository is the revalidation-audit plugin

The repository root is a Claude Code plugin and its own marketplace (`.claude-plugin/`). The
skill is `skills/revalidation-audit/`; `.claude/skills/revalidation-audit` is a symlink to it,
so a session started here has the skill loaded. Everything outside `skills/` and
`.claude-plugin/` is for developing it.

## Working from here

This repository is never the project being audited. At the start, name the project to work
with by its path; if nobody did, ask. The skill writes its artifacts into that project's
`revalidation-audit/` folder, never here, and works in that project's current branch.

An audit run from here must behave exactly as it would inside a client project, where only
the skill folder exists: the run follows `SKILL.md` and its references and nothing else in
this file. The one exception: remarks on how the skill behaved go to `dev/feedback/`, one file
each, as `dev/feedback/README.md` says.

## What lives outside the skill

| Path | What |
|---|---|
| `dev/demo.mjs` | a synthetic demo audit of an invented site, for the viewer and its screenshots |
| `dev/shoot.cjs` | screenshots of the viewer in several states, with console errors, for whoever changes the viewer |
| `dev/feedback/` | remarks from real runs, to fix the skill from; removed once fixed |
| `test/` | `node --test`: the analysis, run files and comparison on a synthetic audit |

## Rules for changing the skill

- Everything in the repository is in English.
- The repository holds no client, project or person, no project ids or dataset ids, no paths
  of a machine, no document ids from a client dataset, in code, examples, tests, feedback or
  commit messages.
- Scripts do mechanical runs and write their results to files; understanding a project is the
  agent's work, written as instructions in `SKILL.md` and `references/`. Project-specific
  code goes to the project's `hooks.mjs` or `<artifacts>/tools/`, never into a script here.
- A finding from a run that changes how the audit works goes into `references/`, with what
  was measured and when.
- Bump `version` in `.claude-plugin/plugin.json` when the skill's behaviour or a file format
  changes.
- Commit in small steps; the skill and the development material in separate commits where
  possible. Copyright holder FocusReactive, license MIT.
