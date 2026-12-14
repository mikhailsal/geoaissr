# Project instructions

Follow the repository structure, language rules, commands, and quality gates in [CLAUDE.md](CLAUDE.md).

## Verification

- Run the full quality gate, unit and integration tests, and browser tests in GitHub Actions for normal development and release verification. Local checks and test runs are reserved for explicitly requested local diagnosis.
- Push the candidate branch and open or update its pull request to trigger CI. For `/ship`, use a verification lane that waits for and reads the existing GitHub Actions run for the current commit.
- Verify that the CI run belongs to the exact candidate commit. Inspect `check`, `unit`, and all three `e2e` jobs. Keep the run URL and results. If an explicitly requested local run fails, record that result even when CI passes.
- Preserve existing assertions, test deadlines, and Git hooks unless the owner approved the change. Pre-push checks outgoing commits for `.env` files. The full quality gate runs in CI. Treat a failing GitHub Actions run as a failure to investigate.
- Do not merge or deploy as a consequence of choosing remote verification unless the user has authorized that action.

## Routine decisions

For routine, reversible workflow decisions, take the recommended option and continue without asking. Fix and verify findings instead of waiving a gate. Pause for a decision that would expand the agreed scope, accept a failed check or unverified requirement, incur unapproved spend, or merge or deploy without explicit authorization.

## Subagents

Use the Freehand CLI from the repository root when a workflow calls for a subagent. Start a fresh session for each independent role; do not use `-c` or `--resume` for a new reviewer. Put the scope, exact commit or diff range, required output format, and permitted actions in a prompt file outside the working tree.

```sh
freehand --effort low -p - < "$prompt_file" > "$result_file" 2> "$activity_log"
```

For a gstack subagent, prefix the command with `GSTACK_SESSION_KIND=spawned` so its preamble recognizes the child session. Choose the effort the workflow requests. Wait for the process to exit, then check its exit status and read the result file (including any required final JSON line). Treat a timeout or invalid result as incomplete. Give reviewers read-only scope; only the parent agent may commit, push, or advance release gates. Subagents follow the same CI-only verification rule.

<!-- thc:begin -->

Telegram chat history is available through the thc skill. Use thc search when earlier chat context is needed.
<!-- thc:end -->
