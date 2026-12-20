# Operator-authorized live wiring

## Status and verification handoff

The CLI now calls the genuine `runShift`/`runOmegaWorkflow` modules. The owned files `src/omega-workflow.ts`, `src/shift.ts`, and `src/tirion-cli.ts` were **not modified** in this wiring session. The native adapter's owner is correcting actual CLI flags; the factory imports its exported `repairWithTirionCli` instead of duplicating any flags.

The user reported an independently passing 28-test baseline plus build/typecheck/lint before the latest additions, and Playwright desktop API/navigation/filter/download checks. Those are historical results, **not verification of this patch**. No shell, tests, build, browser, live API call or external write was executed in this session. Codex must run the checks listed below.

`tests/omega-workflow.test.ts` includes an actual worker-process SIGKILL, restart on the same persisted SDK checkpoint, stable task identity and non-repetition of the completed specialist. This is **deterministic SDK integration proof**, with test handlers and mocked external scheduler reads. It is not a live-model repair, real PR duplicate-prevention proof, or six-hour qualification evidence.

## Required explicit configuration

1. Keep `nightcontract.config.json` as the repository allowlist. Every entry names an authorized `owner/repository`, branch, JSON contract path, existing local checkout inside this workspace, literal consumer files and operator-reviewed independent command definitions. Nothing is inferred from an arbitrary repository issue or model output.
2. Copy `nightcontract.operator.example.json` to ignored `nightcontract.operator.local.json`. Supply an explicit workflow ID, exact 40-character initial GitHub revision per repository, and individually approved `{repository, baseSha, candidateSha}` pairs. The example intentionally authorizes no comparisons; **do not use fabricated SHAs**. Approvals occur before either contract is downloaded. GitHub file bytes are checked against their immutable Git blob IDs.
3. Keep `mode: "discovery"`, `runtime: null`, and `allowExternalWrites: false` until an actual isolated test/repair environment is available. `shift:start` then performs one bounded read-only Omega diagnostic and persists classification/source evidence with a BLOCKED or review-required outcome. It cannot qualify a run.
4. For repair mode, provide the runtime fields defined by `operatorSchema` in `src/operator.ts`: absolute native Git/Tirion paths; reviewed Tirion provider identifiers and bounded request/time limits; pinned launcher identity and any interpreter-loaded script hashes; six distinct command indices for unit, consumer, integration, regression, typecheck and lint checks; existing editable `src/` files; a concrete consumer assertion failure marker; Sonar project, automatic/CI mode, PR-analysis selection, polling interval and timeout. Runtime configuration must cover every authorized repository. Protected/security-related paths are refused.
5. Set host `GITHUB_TOKEN` for approved reads. Set `SONAR_TOKEN` only if analysis API access requires it; anonymous public-project reads are supported. These host tokens are not passed to subprocess environments. Native Tirion provider credentials stay in its operator-selected trusted configuration store; NightContract never reads them. `allowExternalWrites` is an explicit separate opt-in for candidate Git objects/ref/draft PR creation; default false.

Commands (after configuration and independent checks):

```text
npm run shift:start -- --operator nightcontract.operator.local.json
npm run shift:resume -- --operator nightcontract.operator.local.json --run <exact-persisted-run-id>
npm run shift:stop
npm run shift:status
```

Repair-mode scheduling is the owned scheduler, not a replacement timer in the CLI. Resume preserves the same workflow/run/deadline and persisted approved inputs. The derived workflow identity hashes the full operator configuration, so changing runtime commands, write permissions or approvals prevents silent takeover of an older execution. Unapproved future heads are reported BLOCKED rather than implicitly approved. Discovery is intentionally one-shot and cannot use `shift:resume`.

Read-only diagnostics use `runs/local/discovery/` with their own SQLite store and SDK checkpoints; they never poison the native scheduler's task/cursor identities. Inspect them with `NIGHTCONTRACT_DATA` pointed at that directory or read their exported artifacts. They do not appear as live repair tasks in the main store by default.

## Isolation launcher contract — not a sponsor API

A reviewed launcher is required; a plain command wrapper, worktree, environment filter or a test fixture is **not OS isolation**. There is no bundled permissive production launcher. The CLI does not substitute one. Missing or unrecognized effective isolation blocks execution.

`execution.isolationLauncher` supplies a fixed executable/argv. NightContract checks the executable SHA-256 and operator-declared loaded-file SHA-256 hashes before each invocation, launches without a shell under a narrowed environment, and sends one bounded JSON request on stdin:

- `protocol: "nightcontract-exec-v1"`, random nonce, exact canonical workspace and requested revision, command executable/argv, timeout/output bounds, purpose `git` or `test`.
- Required effective protections: workspace-only filesystem, denied network, enforced memory limit, narrowed environment and process-tree control. For tests, source and Git metadata must also be read-only; writable scratch/generated-output mounts must not permit modifying the tested source or test inputs.

The launcher must actually enforce those protections and return one JSON receipt with the matching protocol/nonce/workspace/revision/command/purpose, `isolation` fields `filesystem: "workspace-only"`, `network: "deny"`, `memoryLimit: true`, `environment: "narrowed"`, `processTree: true`, `degraded: false`, and for tests `sourceAndGitReadOnly: true`. Its `result` contains numeric exitCode, stdout/stderr, timedOut/truncated booleans, signal (null/string) and durationMs. The launcher's own zero exit means only successful transport; inner nonzero checks remain failures. Wrong/missing receipts, overflow, cancellation or timeout never pass. This receipt protocol is our interface; it is not claimed as an Omega or Tirion CLI method. The operator must independently verify the pinned launcher's implementation/effective sandbox; JSON assertions alone cannot establish isolation.

All Git worktree/commit commands also run through this launcher; untrusted target Git hooks/configuration are not executed on the credentialed host. Worktrees are SHA-pinned, deterministic and retained for reconciliation, not force-cleaned. An interrupted native edit without a committed repair receipt blocks human review rather than blindly repeating edits. Completed repair and independent-check receipts are durable and reused. Test receipts are tied to the committed repair SHA, and protected/extra/untracked changes are refused before publication. The checked-out target revision objects must already exist locally; this patch does not forward Git credentials into a clone/fetch child.

## Draft candidate and exact analysis

Only after all six independent candidate checks pass may the explicitly write-authorized host client publish the tested tree/commit and deterministic branch. GitHub object identities must equal the locally tested tree and commit; any mismatch stops before PR creation. Existing refs are never overwritten. PR reconciliation searches the deterministic head across all states, validates task/base/head identity, and refuses closed, unrelated or no-longer-draft candidates rather than duplicating them.

The candidate remains draft while Sonar runs. Analysis lookup requires the exact repair SHA and actual analysis ID; PR-specific lookup additionally requires successful CE task/scanner context binding both revision and PR number. Unsupported plan/API permissions or absent scanner context remain pending/blocked. No unrelated main-branch pass is accepted. Polling is bounded by the operator deadline. After timeout the draft stays BLOCKED/pending for explicit human follow-up; resume does not silently delete terminal SDK results or reset repair stages. A pass exposes artifact-backed verification and human approval PENDING; it never marks ready, approves a review, deploys or merges. The draft body initially states pending; the dashboard/certificate is the later verification handover.

## Automatic analysis versus CI analysis

AutoScan is currently enabled and the assigned Sonar way gate must remain unmodified. CI now uses `npm ci` against the existing lockfile (root manifest/workspace declarations reviewed; dependency upgrades were not introduced). With `SONAR_ANALYSIS_MODE` unset or `automatic`, CI skips its scanner and requires no `SONAR_TOKEN`; AutoScan remains the owner. Ordinary tests/build/lint still run.

To switch intentionally: disable automatic analysis in SonarQube Cloud, configure the repository secret `SONAR_TOKEN`, then set repository variable `SONAR_ANALYSIS_MODE=ci`. Only that explicit mode enables CI scanning/gate wait. CI mode without a token fails rather than pretending analysis ran. A token alone does not enable a second scan. Do not enable both owners. These settings require the operator; nothing was changed live in this session. Automatic analysis may not support candidate/PR verification on the current plan; leave draft/pending when exact analysis cannot be established.

## Checks for Codex (not run here)

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- New tests: `tests/live-specialists.test.ts` (real SDK/SQLite, mocked GitHub, no runtime/external writes), `tests/integrations.test.ts` (explicit HTTP fixtures only). Keep them distinct from live integration evidence.
- Run the existing actual process-kill SDK test unchanged; retain its deterministic-integration classification.
- Playwright at 390px: all seven navigation pages, populated long SHA/status/source/certificate content, severity filtering and report downloads; assert document/body scrollWidth is no larger than viewport. Repeat desktop smoke checks. Wrap/min-width changes intentionally do not hide overflow with `overflow-x: hidden`.
- Independently validate the real OS launcher and owner's final native CLI flags before authorizing repair. Exercise live read-only approved GitHub revisions first. No six-hour claim or real qualification start until the complete sponsor/test/analysis/runner path is verified on a durable environment.
