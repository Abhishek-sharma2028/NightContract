// Protocol test double only. This process DOES NOT implement OS isolation.
let input = '';
for await (const chunk of process.stdin) input += String(chunk);
const request = JSON.parse(input), mode = process.argv[2];
const receipt = { ...request, isolation: { filesystem: 'workspace-only', network: 'deny', memoryLimit: true,
  environment: 'narrowed', processTree: true, sourceAndGitReadOnly: true, degraded: false },
  result: { exitCode: 0, stdout: 'fixture output', stderr: '', timedOut: false, truncated: false, signal: null, durationMs: 1 } };
if (mode === 'invalid-json') console.log('not JSON');
else if (mode === 'transport-failure') process.exitCode = 1;
else {
  if (mode === 'nonce') receipt.nonce = 'wrong';
  if (mode === 'revision') receipt.revision = '0'.repeat(40);
  if (mode === 'workspace') receipt.workspace = '/other';
  if (mode === 'command') receipt.command = { executable: 'other', args: [] };
  if (mode === 'purpose') receipt.purpose = 'other';
  if (mode === 'network') receipt.isolation.network = 'allow';
  if (mode === 'degraded') receipt.isolation.degraded = true;
  if (mode === 'writable') receipt.isolation.sourceAndGitReadOnly = false;
  if (mode === 'exit') receipt.result.exitCode = -1;
  if (mode === 'duration') receipt.result.durationMs = -1;
  if (mode === 'overflow') receipt.result.stdout = 'x'.repeat(4097);
  console.log(JSON.stringify(receipt));
}
export {};
