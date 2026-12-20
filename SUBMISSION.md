# NightContract

Fix tomorrow's breaking changes tonight.

## Project summary

APIs can pass their own tests while breaking applications and SDKs that depend on them. NightContract is intended to compare API contracts, establish which consumers are affected, and coordinate compatible repairs before a release. Its proposed Repair Certificate links each verified change to the original contract, reproduced test failure, Tirion diff, passing tests, revision-specific SonarQube result, and pull request.

The planned architecture routes work through Contract Sentinel, Impact Investigator, Repair Engineer, and Quality Guardian on Omega. Tirion is the development and repair agent. GitHub is the source of revision and pull-request evidence. The dashboard and Morning Report will read from the same durable run history.

## Readiness

- [x] Created a public [GitHub repository](https://github.com/Abhishek-sharma2028/NightContract) during the hackathon on 2026-12-20 at 17:53:49 UTC.
- [x] Imported the official Omega core, SDK, and memory packages at version 1.8.3 and independently ran an SDK smoke workflow that emitted four checkpoint events.
- [x] Installed the official Windows Tirion CLI, version 0.5.0.983, and verified a real headless Ollama model turn.
- [x] Imported the repository into [SonarQube Cloud](https://sonarcloud.io/project/overview?id=Abhishek-sharma2028_NightContract). The initial analysis started from the documentation commit.
- [x] Substantive application code authored by Tirion; development receipts saved under `runs/controlled-diagnostic/tirion-development.json`.
- [x] Working application and startup command; independent dashboard Playwright smoke at 390px included authenticated navigation and downloads.
- [x] Licensed repository with a README, setup instructions, and AI tool disclosure.
- [ ] Passing required SonarQube quality gate on the published application revision of `main`.
- [ ] End-to-end contract regression, Tirion repair, revision-specific verification, and GitHub pull-request evidence.
- [x] Application test and detection-only evaluation results: 30 passing tests before the latest wiring; latest-wiring verification remains pending.
- [x] Real SDK worker termination and same-task checkpoint recovery evidence (deterministic integration, not qualification).
- [ ] Unattended Omega run of at least six consecutive hours, with timestamped logs.
- [ ] Actual Morning Report, Repair Certificate, and dashboard screenshots.
- [ ] Demo video and sponsor feedback based on verified execution.

The earlier Omega and Tirion smoke checks concern setup. Separate independent controlled artifacts now establish an actual isolated Tirion reference repair and SDK worker kill/resume; neither establishes the complete external repair pipeline. SonarQube returned no gate result for the docs-only scan, and the required application gate remains pending. Codex performed setup, reference checks and orchestration; Tirion authored substantive application implementation using the configured OpenAI Codex model provider.

## Current implementation handover

Implemented: strict TypeScript core; OpenAPI comparator; controlled HTTP API and consumer; SQLite store/leases/checkpoints/events; genuine Omega workflow/scheduler modules; bounded native Tirion adapter; operator-authorized live specialist wiring; isolated-runner protocol and SHA-pinned Git worktree management; exact-SHA quality policy and GitHub/Sonar clients; authenticated read-only Fastify API; React/Vite/Tailwind dashboard; report exports, evidence certificates and comparator evaluation.

Independent verification reported **30 passing tests before the latest wiring**, successful build/typecheck/lint and a successful **390px dashboard Playwright smoke including authenticated navigation and downloads**. These are historical results, not verification of the latest wiring. Earlier 19/19 core and 2/2 storage checks in `docs/TEST_RESULTS.md` are superseded as the baseline, not fabricated into a new test run. A dependency lockfile is present. This editing session used no shell and ran no tests; Codex will test and publish the changes.

Independent proof under [`runs/controlled-diagnostic`](runs/controlled-diagnostic):

- `tirion-development.json`: substantive Tirion development receipts, distinguishing completed and step-limited sessions.
- `report-0be7334e-1abc-49ac-8d3a-3bde77808058.json` / `.md`, matching JSONL/log and evidence: real controlled consumer failure, legitimately BLOCKED at FAILURE_REPRODUCED; no repair or qualification claimed by that run.
- `tirion-controlled-repair.json`: separate actual isolated Tirion reference repair, with baseline exit 0, original incompatible consumer exit 1, repaired consumer exit 0 and an actual `src/server.ts` compatibility patch. The adapter returned completed/review-required with `applied: false`; this is not a published PR or independently gate-verified external candidate.
- `omega-recovery.json` / `.tap`: four passing SDK integration tests, including actual worker termination and restart on the same task/checkpoint without repeating the completed specialist. Test handlers/mocked external reads make this deterministic SDK proof, not live sponsor-model repair or six-hour qualification.

GitHub Sonar CI is configured in the existing workflow: tests generate `coverage/lcov.info`, which `sonar-project.properties` imports. The scanner and assigned-gate wait run only with `SONAR_ANALYSIS_MODE=ci` and `SONAR_TOKEN`, after automatic analysis is disabled; otherwise automatic analysis remains the owner. Configuration does not establish a successful CI analysis or required gate. CI configuration was not changed here.

**Pending:** independent checks of the latest runtime wiring and added focused tests; production launcher/effective isolation validation; full external contract regression → Tirion repair → six independent checks → exact-revision Sonar analysis → draft PR evidence; passing required application quality gate on published `main`; and an unattended six-hour qualification with timestamped logs. External writes remain operator-controlled, with no PR, push or live resource change in this editing session. See `docs/LIVE_PIPELINE.md` for the launcher/configuration contract; its older verification baseline predates the results summarized here.

Morning Report: the saved controlled diagnostic JSON/Markdown report exists, but no successful overnight report or fully verified external Repair Certificate exists. Evaluation measured 6/6 labeled detection cases correctly and 0/2 compatible false positives, with narrow limitations in `docs/EVALUATION.md`; full-pipeline metrics remain null. A controlled-diagnostic screenshot exists at `docs/screenshots/controlled-diagnostic.png`; final demo screenshots, three-minute recording and public qualification evidence remain pending. Official rules were not rechecked here. No claim of eligibility or judging score is made.

## Demo outline

Independent verification passed 37 tests, TypeScript, ESLint, and the production dashboard build. The [controlled GitHub discovery report](runs/controlled-github-discovery/report-23894633-7a1f-42fb-81c8-f3150f405f7f.md) records one real repository check and two findings from the deliberately changed reference contract. The controlled workflow paused at contract analysis because an isolated test launcher was unavailable.

| Time | Show on screen |
| --- | --- |
| 00:00–00:20 | Explain one API compatibility failure from the validation repository. |
| 00:20–00:40 | Show the four Omega roles and a genuine Tirion development session. |
| 00:40–01:25 | Show the workflow finding the change, identifying a consumer, reproducing the failure, and applying a Tirion patch. |
| 01:25–01:50 | Show the test output and SonarQube result tied to the candidate SHA. |
| 01:50–02:20 | Show actual worker termination, the saved checkpoint, and the resumed workflow with its original task ID. |
| 02:20–02:45 | Show the timestamps of the unattended run and its generated Morning Report. |
| 02:45–03:00 | Open the Repair Certificate and show the evidence available to a reviewer. |

Submit by December 23, 2026, at 11:59 PM IST. For the optional draw, star [Omega on GitHub](https://github.com/future-agi/omega) before the deadline. See the [official Night Shift rules](https://www.wemakedevs.org/hackathons/nightshift/rules).
