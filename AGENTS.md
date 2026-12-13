# Project instructions

Follow the repository structure, language rules, commands, and quality gates in [CLAUDE.md](CLAUDE.md).

## Verification

- Run the full quality gate, unit and integration tests, and browser tests in GitHub Actions for normal development and release verification. Local checks and test runs are reserved for explicitly requested local diagnosis.
- Push the candidate branch and open or update its pull request to trigger CI. For `/ship`, use a verification lane that waits for and reads the existing GitHub Actions run for the current commit.
- Verify that the CI run belongs to the exact candidate commit. Inspect `check`, `unit`, and all three `e2e` jobs. Keep the run URL and results. If an explicitly requested local run fails, record that result even when CI passes.
- Preserve existing assertions, test deadlines, and Git hooks unless the owner approved the change. Pre-push checks outgoing commits for `.env` files. The full quality gate runs in CI. Treat a failing GitHub Actions run as a failure to investigate.
- Do not merge or deploy as a consequence of choosing remote verification unless the user has authorized that action.

<!-- thc:begin -->

Telegram chat history is available through the thc skill. Use thc search when earlier chat context is needed.
<!-- thc:end -->
