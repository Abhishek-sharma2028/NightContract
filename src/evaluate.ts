import { compareContracts } from './contracts.ts';
import { contract } from '../reference/contracts.ts';
const start = performance.now();
const cases = ['renamed', 'removed', 'typed', 'required', 'compatible', 'additive'] as const;
const results = cases.map(version => { const expected = !['compatible', 'additive'].includes(version); const detected = compareContracts(contract(), contract(version)).some(f => f.severity === 'breaking'); return { version, expected, detected, correct: expected === detected }; });
console.log(JSON.stringify({ scope: 'Labeled controlled reference cases, not production incidents', baseline: 'Deterministic OpenAPI comparator', results,
  accuracy: results.filter(r => r.correct).length / results.length,
  falsePositiveRate: results.filter(r => !r.expected && r.detected).length / results.filter(r => !r.expected).length,
  workflowRepairSuccessRate: null, regressionPassRate: null, duplicateExternalOperations: null, checkpointRecoveryCorrectness: null,
  meanTimeToVerifiedRepair: null, qualificationReliability: null, elapsedMs: performance.now() - start, memoryBytes: process.memoryUsage().rss,
  limitations: 'Six small cases only. Full pipeline/Omega/Tirion/live integrations have not been evaluated.' }, null, 2));
