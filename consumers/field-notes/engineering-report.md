# Engineering report

## Verified

<!-- verified:start -->
{
  "branch": "cursor/merge-revision-evidence-aee4",
  "baseline": "5da1405182ad8aebc49a6ad4ee2ceb1f60ae0823",
  "revision": "printed by node .harness/audit.mjs as revision",
  "pr": "https://github.com/tademehl/software-engineering-harness/pull/5",
  "checks": [
    "design-slot",
    "dependency",
    "architecture",
    "typescript",
    "security",
    "browser",
    "visual",
    "performance",
    "release",
    "report",
    "ci"
  ],
  "mutations": [],
  "visual": {
    "compared": true,
    "changed": false,
    "previous": "design/baseline.png"
  },
  "budget": {
    "maxDomNodes": 30,
    "maxHtmlBytes": 2000,
    "maxLcpMs": 2500,
    "maxTbtMs": 200,
    "maxCls": 0.1
  },
  "entryPoints": [
    "AGENTS.md",
    "engineering-report.md",
    ".cursor/CLOUD.md",
    ".cursor/rules/repeated-mistakes.mdc",
    ".cursor/hooks.json",
    "harness.lock"
  ],
  "links": [
    ".harness/audit.mjs",
    "design/baseline.png"
  ]
}
<!-- verified:end -->

## Judgment

objective: A static page with its own type and colors.
scope: This directory.
decisions: Liberation Sans, ink #1c1917, paper #f4f1ea.
rejected: Sharing tokens with kiln, relay, or harbor.
failed attempts:
unresolved:
maintainability: One HTML file.
limitations: No package and no TypeScript.
readiness: An example, not a product.
