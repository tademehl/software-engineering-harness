# software-engineering-harness

Version in `VERSION`.

## Adopt

Requires Node.js 22 or newer, Chrome, and [gitleaks](https://github.com/gitleaks/gitleaks) 8.28. From a checkout of the version you want:

```
node harness/adopt.mjs /path/to/project
```

This writes `harness.lock`, copies the checks into `.harness/`, copies `.cursor/rules/repeated-mistakes.mdc`, and adds a `stop` hook to `.cursor/hooks.json`. Files the harness did not write are left in place. An existing rule or hook file that this harness did not write is kept. `.cursor/environment.json` is not modified.

Put references, tokens, components, `budget.json`, and `baseline.png` in the project's `design/` directory. A token file (`tokens.css`, `tokens.json`, `*.tokens.css`, `*.tokens.json`) outside `design/` fails the check. To allow one path on purpose, add `{ "path", "id" }` to the `allow` array in `design/exceptions.json`.

A directory is a separate project only when its `harness.lock` names this version and every pinned file matches this checkout. Anything else is still scanned. A parent pass does not qualify those projects. `node .harness/qualify.mjs` audits this project and each nested project.

## Upgrade

Check out the harness version you want and run adopt again. Adopt rewrites the pin, the copied checks, and the harness rule when that rule already belongs to this harness.

## Remove

```
node harness/remove.mjs /path/to/project
```

This deletes the pin and the files this harness wrote, and removes only its hook. It leaves `design/`, unrelated files in `.harness/`, other rules, other hooks, and `.cursor/environment.json` in place.

## Check

```
node .harness/run.mjs
```

The runner exits 0 only when every applicable check passes. It prints every failure. `not-applicable` is not a pass. `node .harness/run.mjs --incremental` runs the file checks only and prints `qualification: incomplete`. It does not qualify the project.

`node .harness/audit.mjs` runs the full checks again and prints a JSON record for the current git revision. It does not read a previous record. A dirty tree or a tree that is not a commit is not a revision pass. A file that appears during the check is listed and fails the record. `--incremental` is rejected.

`engineering-report.md` is the version-controlled record. `node .harness/report.mjs --write` refreshes the Verified section from git and leaves Judgment in place. The check fails when that section does not match, when a count replaces a listed result, or when a changed `design/baseline.png` has no before and after screenshot. `AGENTS.md` is the short entry point. An existing `AGENTS.md`, engineering report, or `.cursor/environment.json` is left in place.

The checks cover the pinned files and the hook, dependency lock integrity, nested packages and import schemes, TypeScript when `tsconfig.json` exists, secrets, browser interaction, axe-core, a screenshot against `design/baseline.png`, Chrome LCP, CLS, and TBT against `design/budget.json`, and `release/plan.json`. A project with a page, a Vite app, or a Next.js app is opened in Chrome. A missing tool, baseline, budget, or release plan fails the check.

`release/plan.json` lists steps. Each step names a different apply, verify, and rollback script under `release/`. Apply must change an isolated directory and must not change the project. Verify must fail before apply, pass after it, and fail again after rollback.
