# NightContract

Fix tomorrow's breaking changes tonight.

## Project summary

APIs can pass their own tests while breaking applications and SDKs that depend on them. NightContract is intended to compare API contracts, establish which consumers are affected, and coordinate compatible repairs before a release. Its proposed Repair Certificate links each verified change to the original contract, reproduced test failure, Tirion diff, passing tests, revision-specific SonarQube result, and pull request.

The planned architecture routes work through Contract Sentinel, Impact Investigator, Repair Engineer, and Quality Guardian on Omega. Tirion is the development and repair agent. GitHub is the source of revision and pull-request evidence. The dashboard and Morning Report will read from the same durable run history.

## Readiness

- [x] Created a public [GitHub repository](https://github.com/Abhishek-sharma2028/NightContract) during the hackathon on 2026-12-20 at 17:53:49 UTC.
- [x] Installed and imported the official Omega core, SDK, and memory packages at version 1.8.3 in a temporary verification directory.
- [ ] Substantive application code authored by Tirion, with verified development evidence.
- [ ] Working application and startup command.
- [ ] Licensed repository with a README, setup instructions, and AI tool disclosure.
- [ ] SonarQube Cloud project link and passing required quality gate on the published main revision.
- [ ] End-to-end contract regression, Tirion repair, revision-specific verification, and GitHub pull-request evidence.
- [ ] Application test and evaluation results, including the detection-only baseline comparison.
- [ ] Real worker termination and checkpoint recovery evidence.
- [ ] Unattended Omega run of at least six consecutive hours, with timestamped logs.
- [ ] Actual Morning Report, Repair Certificate, and dashboard screenshots.
- [ ] Demo video and sponsor feedback based on verified execution.

The Omega package import check is an environment check. Application tests, qualification activity, SonarQube results, and measured evaluation outcomes are pending. Codex performed setup, reference checks, and this submission draft.

## Demo outline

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
