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
    "maxDomNodes": 40,
    "maxHtmlBytes": 2000,
    "maxLcpMs": 2500,
    "maxTbtMs": 300,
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

objective: A Vite, React, and TypeScript page with its own colors.
scope: This directory.
decisions: Tokens --relay-ink #10231c and --relay-paper #e5f4ec. Liberation Sans.
rejected: Sharing tokens with field-notes, kiln, or harbor.
failed attempts:
unresolved:
maintainability: One small React page.
limitations: Measured timings stay in the audit JSON.
readiness: An example, not a product.
