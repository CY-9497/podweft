import { text } from './labels'
import type { Ticket } from './store'
import type { CodeReview } from '../scheduler/code-review'
export function auditSummary(t: Ticket, grant?: { state: string; digest: string; head?: string }) {
  const r: CodeReview = t.codeReview
  return {
    item: t.item,
    status: r.status,
    reason: text(r.reason, 100),
    head: text(r.head, 12),
    evidence: text(r.evidence, 240),
    findings: (r.findings ?? []).map((f) => ({
      level: f.level,
      file: text(f.file, 140),
      line: f.line,
      problem: text(f.problem, 300),
      evidence: text(f.evidence, 300),
      suggestion: text(f.suggestion, 300),
    })),
    available:
      t.stage === 'done' &&
      !t.externalClosure &&
      !!t.testRef &&
      r.status === 'passed' &&
      r.head === t.workspace?.head &&
      r.candidate === t.candidate &&
      t.version === r.version,
    ...(grant && (!grant.head || grant.head === r.head)
      ? { publication: grant.state, ...(grant.state === 'approved' ? { stamp: grant.digest } : {}) }
      : {}),
  }
}
export type AuditSummary = ReturnType<typeof auditSummary>
