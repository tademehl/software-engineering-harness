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
    "maxDomNodes": 24,
    "maxHtmlBytes": 1500,
    "maxLcpMs": 3000,
    "maxTbtMs": 300,
    "maxCls": 0.15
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

objective: A static log with its own type and colors.
scope: This directory.
decisions: Liberation Sans, ink #1e3a4c, ground #e7eef2.
rejected: Sharing tokens with field-notes, relay, or harbor.
failed attempts:
unresolved:
maintainability: One HTML file.
limitations: No package and no TypeScript.
readiness: An example, not a product.
