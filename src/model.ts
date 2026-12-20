import type { Finding } from './contracts.ts';
export const stages = ['DISCOVERED', 'CONTRACT_ANALYZED', 'IMPACT_CONFIRMED', 'FAILURE_REPRODUCED', 'REPAIR_PLANNED', 'REPAIR_APPLIED', 'TESTS_VERIFIED', 'QUALITY_GATE_VERIFIED', 'PULL_REQUEST_CREATED', 'COMPLETED'] as const;
export type Stage = typeof stages[number];
export type Status = 'QUEUED' | 'RUNNING' | 'RETRY_PENDING' | 'BLOCKED' | 'NEEDS_HUMAN_REVIEW' | 'FAILED' | 'CANCELLED' | 'COMPLETED';
export type TaskInput = { repository: string; baseSha: string; candidateSha: string; before: unknown; after: unknown };
export type Evidence = { kind: string; sha: string; path?: string; detail: string; passed?: boolean };
export type Task = { id: string; input: TaskInput; findings: Finding[]; status: Status; stage: Stage; attempts: number; nextAttempt: number; evidence: Evidence[]; leaseOwner: string | null; leaseUntil: number; updatedAt: string };
export type Event = { sequence: number; runId: string; taskId: string | null; agent: string; timestamp: string; elapsedMs: number; stage: string; action: string; status: string; retry: number; commitSha: string | null; evidence: Evidence[] };
