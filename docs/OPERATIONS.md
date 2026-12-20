# Operations, recovery and verification

## Local core

1. Install Node 24.12+ and use `npm ci` with the existing lockfile. See [the current live pipeline guide](LIVE_PIPELINE.md) for explicit operator configuration and the latest unchecked wiring.
2. Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` after installation. Resolve all failures before any deployment.
3. Set a random `NIGHTCONTRACT_TOKEN` of at least 24 characters in the process environment. `npm run dev` serves the built dashboard on loopback port 4310. For frontend development use `npx vite --config apps/web/vite.config.ts` in a separate terminal after installation.
4. `npm run reference` starts the controlled API on port 4320. Optional modes: `npm run reference -- renamed` (or removed, typed, required, additive). These are intentionally engineered regression cases, not organic incidents.
5. `npm run diagnostic` runs deterministic detection, source-reference investigation and baseline/changed consumer execution, then legitimately stops BLOCKED at repair planning. SQLite results, JSONL/log exports and Morning Reports go into ignored `runs/local/`. This is not a qualification run.
6. `npm run shift:status`, `npm run report:generate`, `npm run evaluate`, and `npm run doctor` provide local inspection. `shift:start -- --operator <private-config>` now invokes genuine Omega wiring: bounded discovery if no isolated runtime is configured, or the real scheduler for explicitly configured repair mode. `shift:resume` additionally requires `--run <exact-id>` and matching operator identity. `shift:stop` records a persistent stop request only; it does not constitute process termination proof.

## Crash-recovery acceptance procedure — qualification still pending

The existing `tests/omega-workflow.test.ts` performs a genuine worker SIGKILL and SDK checkpoint restart with deterministic test handlers. Preserve this as deterministic integration proof, separate from live-repair/external-operation reconciliation and qualification. The user reported an independently passing baseline; the latest wiring was not executed in this no-shell session.

Use a disposable authorized checkout, never personal directories. Once actual Omega execution is wired, start a real workflow; wait for a completed substantive persisted checkpoint; record its task ID, checkpoint list and operation receipts; terminate the actual worker PID; restart against the same Omega memory and SQLite state after lease expiry. Verify completed checkpoint event counts remain one, the same task continues, GitHub reconciliation prevents duplicate branches/PRs, and the legitimate final outcome is reached. Save raw sanitized before/after artifacts and measured timestamps. No pull-the-plug success was demonstrated in this session. SQLite unit tests are not a substitute for this test.

## Qualification — NOT READY

Do not start the eight-hour default shift until genuine Omega persistence, an isolated Tirion repair, independent candidate tests, exact-SHA SonarQube verification and real draft-PR flow all pass. Configure an authorized least-privilege repository allowlist and a persistent runner. No runner/service was installed. For Windows, use an authorized persistent service or scheduled task, keep AC power and stable internet, and disable sleep while plugged in through system settings. Do not rely on a temporary coding-agent session. Keep crash tests separate from the uninterrupted six-hour run.

`verify:run` inspects timestamp ordering, observed duration, heartbeat gaps, monitoring and evidence references; it **always remains unverified pending independent sponsor/runner attestation**. This structural checker cannot prove authenticity. No qualification claims should be made from hand-edited event files. Evidence exported under `runs/local` remains private until reviewed for sensitive content.

## Live integration after review

Codex/operator must run the complete checks for the latest wiring, verify the effective OS launcher, and incorporate the native adapter owner's final CLI-flag corrections before authorizing repairs. The three owned sponsor modules were not edited by this wiring session. See LIVE_PIPELINE.md. Keep AutoScan selected by default; set `SONAR_ANALYSIS_MODE=ci` only after disabling AutoScan and configuring `SONAR_TOKEN` to avoid dual scans. Use `GITHUB_TOKEN` only at runtime with minimum repository permissions. Sonar configuration uses project `Abhishek-sharma2028_NightContract`, organization `abhishek-sharma2028`. Analyze the candidate SHA with a supported plan; where PR analysis is required, keep the candidate draft/pending until **that exact SHA** passes. No paid infrastructure, external resources, pushes, automatic merges, or live GitHub/Sonar calls were performed here.
