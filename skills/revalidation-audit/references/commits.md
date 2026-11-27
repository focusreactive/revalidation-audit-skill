# Commits

- Work in the current branch of the current worktree. Do not create branches unless asked.
- Before the first change, the tree must be clean or the person must say what to do with
  what is there. Stage only files you changed; never `git add -A` in someone else's project.
- Commit in small steps, each one building and passing the tests:
  1. tests that pin today's behaviour of the queries you will change;
  2. one commit per logically separate fix: the query, its test made to pass, and any
     generated types that follow from it;
  3. the final check and cleanup.
- The `.gitignore` line for `revalidation-audit/` goes into the first commit.
- Never commit anything from `revalidation-audit/`, and never a token.
- Follow the project's commit message style; read `git log` first. Say what changed and why
  in plain words; the measurement belongs in the report, not the message.
- Do not push, open a pull request or amend published history unless asked.
