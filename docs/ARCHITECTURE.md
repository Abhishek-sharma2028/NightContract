# Architecture and implementation boundary

NightContract is a strict TypeScript monorepo. `src` holds the service/core, `apps/web` the React/Vite/Tailwind dashboard, `reference` a working controlled HTTP application and consumer, and `tests` isolated engineering tests. Node 24.12+ is currently required (native TypeScript and experimental `node:sqlite`); supporting Node 22 is pending.

```text
Authorized OpenAPI JSON → Contract Sentinel → SQLite checkpoints/events
                                              ↓
                                 Impact Investigator / real consumer
                                              ↓
                                 Repair Engineer [blocked adapter]
                                              ↓
                                 Quality Guardian [exact SHA gate]
                                              ↓
                             draft PR / human review; NEVER merge

SQLite → authenticated Fastify API → React operations desk / exports
```

## Working code versus integration work

The directional comparator detects endpoint/property removals, type changes, required parameters/bodies/fields, response guarantees, media/status changes and selected validation restrictions. Stable SHA-256 identities deduplicate findings. References, schema composition, dictionary semantics and some constraints produce review findings rather than fabricated compatibility decisions. JSON only; this is not a complete OpenAPI compatibility checker. Response properties removed from a request can produce conservative false positives. Optional request property removal needs human interpretation.

`Store` implements SQLite WAL, immediate transactions, task leases, checkpoint/event atomicity, cursors and operation receipts. `workflow.ts` is a **local diagnostic stage harness, not Omega**. Completed checkpoints are skipped and retry times are persisted with bounded exponential backoff. Production startup intentionally fails closed while sponsor orchestration remains incomplete.

The checked-in reference specialists find a literal endpoint reference and run actual baseline/changed HTTP consumer processes. They stop at a review-required repair boundary. Controlled contract snapshots are not Git commit changes; the diagnostic records the current source SHA for provenance and explicitly identifies the controlled comparison. Never use these artifacts as production repair certificates.

`integrations.ts` implements allowlisted GitHub REST reads, draft-PR reconciliation before creation, and Sonar analysis lookup followed by analysis-ID gate lookup. These clients were **not called live**. PR creation requires a separately published branch; no push, merge or external resource creation is implemented in the CLI. Search is bounded to 1,000 Sonar analyses; PR-specific analysis support is pending. An unrelated main-branch pass cannot approve a candidate.

`repair.ts` defines our isolation-launcher transport protocol. It is **not** Tirion's CLI interface. No CLI flags or Omega SDK methods were invented. A reviewed adapter using the actually documented installed interfaces and an OS-enforced filesystem/network/memory/model-budget boundary is still needed. The transport is disconnected from production workflows. No production model is mocked or substituted.

## Security boundary

Dashboard listens on loopback, requires an in-memory bearer token for all API access, checks origin, rate-limits requests, and exposes no mutations. There are no webhooks. Target code must never be executed by the trusted-reference helper. Runtime coding is disabled by default. Output redaction is defense-in-depth, not a guarantee for arbitrary personal data. Do not capture private source or raw provider output in public artifacts.

The subprocess utility uses argument arrays, no shell, a minimal environment, output/time bounds and process-tree cancellation. If termination cannot be confirmed, it returns an unsuccessful `TERMINATION_UNCONFIRMED` result. That environment is not a sandbox by itself. A timeout-test stall was observed on this Windows execution host; the final guard addresses indefinite transport waits, but production cancellation/isolation still needs independent verification.

## Omega follow-up (blocking)

Official `@future-agi/omega-core`, `omega-sdk`, and `omega-memory` version 1.8.3 are declared. Installation was denied by this session's network policy. The task also prohibited package/reference reads. Therefore no verified SDK API was available to wire actual persistent agent execution. The earlier setup smoke check described in SUBMISSION is not evidence that NightContract uses Omega. Verify installed exports and cookbook recipes 39, 41 and 52, then implement actual specialist handoffs and persistent execution; do not relabel the local harness.
