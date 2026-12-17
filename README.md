# software-engineering-harness

Version in `VERSION`.

## Adopt

Requires Node.js 22 or newer. From a checkout of the version you want:

```
node harness/adopt.mjs /path/to/project
```

This writes `harness.lock`, copies the checks into `.harness/`, copies `.cursor/rules/repeated-mistakes.mdc`, and registers a `stop` hook in `.cursor/hooks.json`.

Put references, tokens, and components in the project's `design/` directory. A token file (`tokens.css`, `tokens.json`, `*.tokens.css`, `*.tokens.json`) outside `design/` fails the check. To allow one path on purpose, add `{ "path", "id" }` to the `allow` array in `design/exceptions.json`.

A directory with its own `harness.lock` is a separate project. This project's check does not apply its design slot there.

## Upgrade

Check out the harness version you want and run adopt again on the project. Adopt rewrites the pin, the copied check, and the harness rule when that rule already belongs to this harness. It will not replace a rule or a `hooks.json` that this harness did not write.

## Remove

```
node harness/remove.mjs /path/to/project
```

This deletes the pin, `.harness/`, the harness rule, and the hook this harness wrote. It leaves `design/` in place.

## Check

```
node .harness/run.mjs
```

The runner exits 0 only when every pinned check passes. It prints every failure. It rejects a nested `package.json`, an import whose scheme is not `http`, `https`, `data`, or `node`, and any `src/` file that mentions `design/references`. The visual check measures contrast of visible text against its computed background and requires an `alt` attribute on images. Colors and type stay in the project's `design/` directory. `design/budget.json` sets `maxDomNodes` and `maxHtmlBytes` for that project. A `node_modules` directory must be gitignored. The security check fails when a text file contains a private key, an access key, a live secret, or a bearer token. `release/plan.json` lists deploy steps. Each step names an apply script and a different rollback script under `release/`. The check runs the applies, runs the rollbacks in reverse, and fails if the state directory is not back where it started.

```
node .harness/audit.mjs
```

Audit calls the same checks again. It does not read a previous log. When the project has a `src/` directory, the browser check opens `src/index.html` in Chrome. That page needs a non-empty title, a `data-check="reveal"` control, and a `data-check="result"` element that becomes visible when that control is clicked.
