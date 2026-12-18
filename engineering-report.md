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
  "mutations": [
    "a release check that passes a missing plan is rejected",
    "a security check that ignores findings is rejected",
    "a pin check that accepts an empty manifest is rejected",
    "a visual diff that accepts every screenshot is rejected",
    "a performance result with no measured LCP is rejected",
    "a qualification that ignores an unexpected change is rejected",
    "an incremental run that claims full qualification is rejected"
  ],
  "visual": {
    "compared": true,
    "changed": false,
    "previous": null
  },
  "budget": null,
  "entryPoints": [
    "AGENTS.md",
    "engineering-report.md",
    ".cursor/CLOUD.md",
    ".cursor/rules/repeated-mistakes.mdc",
    ".cursor/environment.json",
    ".cursor/hooks.json",
    ".github/workflows/check.yml",
    "harness.lock"
  ],
  "links": [
    ".harness/audit.mjs",
    "harness/mutation.test.mjs"
  ]
}
<!-- verified:end -->

## Judgment

objective: An adopted project keeps a generated engineering record, and a fresh agent can find it from the repository.
scope: This repository and the example projects it adopts. The Janta site was not edited.
decisions: The Verified section is regenerated from git. A merge onto the default branch keeps the source branch, the merge-base of that merge's parents, and the pull request named by the merge. The revision SHA stays in the audit JSON because this file is inside the revision. Qualification runs on that merge revision before integration. Builds run in a temporary copy. A file created during qualification is listed and fails the audit.
rejected: Copying the commit SHA into this file. Treating a missing CI run as a pass. Replacing an existing AGENTS.md, engineering report, rule, hook, or .cursor/environment.json.
failed attempts: A cloud agent on 0.10.0, asked only to quote a preloaded rule, reported that none was preloaded. Harbor's Next.js build rewrote tsconfig.json, and later projects then looked dirty.
unresolved: The saved cloud environment does not read .cursor/environment.json. Whether a fresh agent receives AGENTS.md is recorded after that run, not assumed here.
maintainability: One short AGENTS.md, one always-applied rule, and this report.
limitations: LCP, CLS, and TBT stay in the audit JSON. The next run's numbers differ, so they are not copied here. A screenshot comparison uses design/baseline.png. design/before.png and design/after.png are not project files.
readiness: Not a merge recommendation. The audit note states whether to merge.
