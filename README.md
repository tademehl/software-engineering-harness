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
node .harness/check.mjs
node .harness/browser-check.mjs
```

`check.mjs` exits 0 when the pinned files match `harness.lock` and every token file is in `design/` or listed in `design/exceptions.json`. `browser-check.mjs` opens `src/index.html` in Chrome when the project has a `src/` directory. The page needs a non-empty title, a `data-check="reveal"` control, and a `data-check="result"` element that becomes visible when that control is clicked.
