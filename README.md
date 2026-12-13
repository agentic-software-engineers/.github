# .github

Shared files for every repository of agentic-software-engineers. `rulesets/main.json` is the ruleset for each default branch, and each repository adds its own required checks in `.github/rulesets/checks.json`. The reusable workflow `.github/workflows/rulesets.yaml` checks that the live ruleset matches, and an admin applies it from the repository's root with `rulesets.sh apply`.
