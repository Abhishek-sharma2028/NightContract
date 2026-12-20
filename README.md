# NightContract

Fix tomorrow's breaking changes tonight.

NightContract is a WeMakeDevs Night Shift Hackathon project for catching API changes that break downstream applications and SDKs. The intended workflow follows a contract change from the original revision to a reproduced consumer failure, a Tirion repair, and independently verified evidence for human review.

The TypeScript core and read-only operations desk now have genuine Omega workflow/scheduler modules, a bounded native Tirion adapter and operator-authorized live specialist wiring. Independent controlled proof is saved under [`runs/controlled-diagnostic`](runs/controlled-diagnostic). **Not submission-ready:** the latest wiring still needs independent checks and an independently validated production isolation launcher; the full external repair PR, required application quality gate and six-hour qualification remain pending. See the [live pipeline and operator setup](docs/LIVE_PIPELINE.md) and [submission checklist](SUBMISSION.md).

The GitHub repository is connected to [SonarQube Cloud](https://sonarcloud.io/project/overview?id=Abhishek-sharma2028_NightContract). GitHub CI is configured to generate `coverage/lcov.info`; `sonar-project.properties` imports it. Scanning and assigned-gate waiting require explicit `SONAR_ANALYSIS_MODE=ci` and `SONAR_TOKEN`, after disabling automatic analysis. Configuration is not proof of a passing required gate on the published application revision.

## Run locally

Requires Node **24.12+**. Dependencies and a lockfile are now present. The lockfile root matches the declared workspaces/dependencies; this patch does not upgrade them. CI installs reproducibly with `npm ci`.

```powershell
npm ci
npm test
npm run typecheck
npm run lint
npm run build
$env:NIGHTCONTRACT_TOKEN = '<at-least-24-random-characters>'
npm run dev
```

After installation/build, open **http://127.0.0.1:4310** and enter the token. The UI displays actual persisted data with honest empty states. It includes Command Center, Agent Operations, contract snapshots/filtering, repair evidence export, recovery timeline, downloadable Morning Report, and read-only policy inspection. Independent verification reported **30 passing tests before the latest wiring**, plus successful build/typecheck/lint and a dashboard Playwright smoke at **390px**, including authenticated navigation and downloads. Those historical results do not verify the latest runtime wiring or the focused tests added here. No shell was used in this editing session; Codex will test and publish.

### Dependency-free core commands

```powershell
node --test tests/contracts.test.ts tests/reference.test.ts tests/quality.test.ts tests/security.test.ts
npm run reference                  # real controlled API, port 4320
npm run reference -- renamed       # deliberately incompatible reference mode
npm run evaluate                   # labeled comparator evaluation, no fabricated repair rates
npm run doctor
npm run diagnostic -- --operator nightcontract.operator.local.json # Local reproduction; requires runtime.gitExecutable; NOT qualification
npm run shift:status
npm run report:generate
npm run verify:run                 # fails honestly without qualification evidence
```

`diagnostic` requires a private operator configuration with an operator-owned absolute native `runtime.gitExecutable`. It records the actual checkout HEAD as provenance for both controlled contract snapshots, not invented fixture Git revisions. It does not resolve Git through PATH.

`shift:start -- --operator nightcontract.operator.local.json` uses explicitly approved immutable GitHub comparisons. Discovery mode is a bounded, read-only Omega diagnostic in its own store; repair mode invokes the real durable scheduler and requires configured effective isolation. Resume requires the exact operator file and `--run <id>`. External writes default off. `shift:stop` records a graceful stop request, not a kill receipt. No live external writes were performed in this development session.

## Implemented boundaries

- OpenAPI 3 JSON directional comparison with stable finding IDs and conservative review of unsupported schemas.
- Working local API and consumer with renamed property, endpoint removal, type change, required parameter and additive variants.
- SQLite task deduplication, transactional checkpoints/events, leases, operation receipts and bounded retry scheduling (two independent persistence/atomicity tests passed after the earlier stalled run).
- Actual controlled baseline/changed consumer subprocesses, source-reference evidence and review-required repair handoff.
- No-shell subprocess transport with output/time limits and explicit unsuccessful results when termination is unconfirmed; this is not OS isolation.
- Allowlisted GitHub REST/draft-PR reconciliation client, exact-revision Sonar lookup/quality policy and operator-authorized specialist wiring; the complete external repair/PR/analysis path remains unverified.
- Structured JSONL/log export, pending Repair Certificate JSON and JSON/Markdown Morning Reports; no fake production evidence.

Earlier focused engineering checks passed **19/19** core tests and **2/2** storage tests; the later independent baseline reached **30 passing tests before the latest wiring**. The comparator measured 6/6 small labeled cases correctly. The saved controlled diagnostic `0be7334e-1abc-49ac-8d3a-3bde77808058` reproduced the HTTP consumer failure and stopped BLOCKED before repair. Separately, `tirion-controlled-repair.json` records an actual isolated Tirion reference repair: baseline exit 0, incompatible consumer exit 1, repaired consumer exit 0 and the source patch. Its review-required result is not a published or verified external repair. `omega-recovery.json` and `omega-recovery.tap` record four passing SDK integration tests, including actual worker termination and same-task checkpoint resume. These are independent controlled proofs, not one completed end-to-end run. See [evaluation](docs/EVALUATION.md); older [test notes](docs/TEST_RESULTS.md) predate these results. Latest-wiring checks remain for Codex.

Read [architecture](docs/ARCHITECTURE.md), [operations/recovery](docs/OPERATIONS.md), [security policy](SECURITY.md), and [contribution guide](CONTRIBUTING.md). The owned Omega 1.8.3 workflow/scheduler modules and native Tirion adapter are imported rather than duplicated. The actual SDK process-kill/restart test is deterministic integration proof, not qualification or live sponsor-model repair evidence. The older local diagnostic harness remains explicitly separate. See [live wiring, AutoScan/CI selection and verification handoff](docs/LIVE_PIPELINE.md).

## Qualification environment

For a Windows qualification run, keep the machine on AC power with a stable connection and use **Settings → System → Power & battery** to keep it awake while plugged in. If the laptop lid will be closed, check the lid action in Control Panel as well. Start the unattended run after the end-to-end integration and workflow checks pass. The worker needs to run under a persistent local runner or an authorized cloud runtime.

## AI tools

Codex performed environment checks, repository setup, initial documentation, orchestration and verification. Tirion authored the substantive TypeScript application, dashboard, tests and implementation documentation in this session using its configured OpenAI Codex model provider. Development authorship is distinct from runtime proof: the separate controlled repair and SDK recovery artifacts above provide bounded runtime evidence, not a complete external pipeline or qualification. Provider identity and coding-tool role are distinct. The submission checklist tracks remaining evidence.

## License

[MIT](LICENSE).
