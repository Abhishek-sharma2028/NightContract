# Measured local evaluation

Actual command executed successfully in the Tirion development session:

```text
node src/evaluate.ts
Exit code 0
```

| Controlled label | Expected breaking | Detected breaking |
| --- | --- | --- |
| Renamed response property | yes | yes |
| Removed endpoint | yes | yes |
| Changed response data type | yes | yes |
| Newly required parameter | yes | yes |
| Unchanged contract | no | no |
| Additive response property | no | no |

Measured accuracy: **6/6 (100%) on these six deliberately small labeled cases only**. False-positive rate: **0/2 compatible cases**. One observed execution took 1.903 ms and reported 54,243,328 bytes RSS; this is a single environment-specific observation, not a benchmark claim.

This measures only the deterministic detection baseline. Full NightContract detection/repair/verification comparison is **not available**. Verified repair success, regression success, duplicate external operations, crash recovery correctness, mean time to verified repair, qualification reliability and model cost remain unmeasured/null. No inference about arbitrary production OpenAPI contracts or sponsor integration performance is justified.

## Actual controlled workflow diagnostic

`node src/cli.ts diagnostic` exited 0 and produced run `e3bcaf8c-1033-4cc1-8a69-ad427f16c368`, task `240e5105b61edf7aa16900cebfbcdb38b280dba1405cd8acf8e5fe271db2bbe9`. The persisted outcome was **BLOCKED**, last completed stage **FAILURE_REPRODUCED**. The actual baseline HTTP consumer passed and the renamed-response consumer failed its name:string assertion. Repair planning stopped because verified Omega/isolation/Tirion adapters are unavailable. There was no model call, repair, Sonar pass, pull request or qualification activity.

Privacy-reviewed publication is still pending. Generated local artifacts (ignored by Git):

- `runs/local/e3bcaf8c-1033-4cc1-8a69-ad427f16c368.jsonl`
- `runs/local/e3bcaf8c-1033-4cc1-8a69-ad427f16c368.log`
- `runs/local/report-e3bcaf8c-1033-4cc1-8a69-ad427f16c368.json`
- `runs/local/report-e3bcaf8c-1033-4cc1-8a69-ad427f16c368.md`
- `runs/local/evidence/` (actual baseline/changed subprocess results)

Both snapshots identify a controlled reference case tied to source provenance, not two naturally occurring Git revisions. This is genuine local reproduction evidence, **not Omega execution, crash recovery, autonomous repair or six-hour proof**.
