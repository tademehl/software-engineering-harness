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
    "maxDomNodes": 60,
    "maxHtmlBytes": 12000,
    "maxLcpMs": 2500,
    "maxTbtMs": 400,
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

objective: A Next.js, React, and TypeScript page with its own colors.
scope: This directory.
decisions: Tokens --harbor-ink #2a1214 and --harbor-paper #f8ece8. Liberation Sans. The Next build runs in a temporary copy so tsconfig.json and next-env.d.ts stay as committed.
rejected: Sharing tokens with field-notes, kiln, or relay. Committing the files Next rewrites.
failed attempts:
unresolved:
maintainability: One small Next page.
limitations: Measured timings stay in the audit JSON.
readiness: An example, not a product.
