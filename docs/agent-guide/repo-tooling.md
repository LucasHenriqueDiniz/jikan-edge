# Commit hook and house style

Moved verbatim from `.claude/CLAUDE.md` (2026-12-08) to keep the always-loaded guide small. Nothing here was reworded.

## Commit hook

`.githooks/commit-msg` strips AI attribution trailers from commit messages. Git does not version
`.git/hooks`, so what makes the hook run is one line of local config — and a fresh clone does not
have it. The root `prepare` script sets it on `pnpm install`, and only when nothing else claims it:

```
git config --get core.hooksPath >/dev/null 2>&1 || git config core.hooksPath .githooks
```

If you already point `core.hooksPath` somewhere else, the script leaves your value alone and this
repo's hook stays inert — wire it by hand, or move the file into whatever directory you do use.

## House style comes from the `hexagram` plugin, not from this repo

**There is no `.claude/rules/` directory, and that is on purpose.** Nothing in this repo carries a
copy of the house style. It lives in the `hexagram` plugin, installed once per machine at the
version of whoever cloned it, and it is read from there:

`architecture`, `naming`, `git`, `language`, `testing`, `clean-code`, `diagrams`, `workflow`,
`terraform`, `setup-machine`, `research`, `postmortem`, `lint` — one skill of the plugin each. The
same plugin also ships `board`, `pitch` and `init-project`, which are workflow tooling rather than
rules.

Two consequences to know before you go looking for a local rule file. A rule can change with no
commit in this repo, because it is versioned where the plugin is, not here. And a machine without
the plugin has no house style at all — the rules are not vendored, so there is nothing to fall back
on.
