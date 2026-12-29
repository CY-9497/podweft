import type { Language } from './contracts'
export function reviewerTemplate(language: Language) {
  const en = language === 'en'
  return {
    id: 'reviewer',
    roleKey: '代码审查工程师',
    name: '代码审查工程师',
    icon: 'qa',
    on: true,
    skills: ['context-manager', 'code-review'],
    peers: ['r0', 'r2', 'r3', 'r4'],
    duty: en
      ? 'Review only the assigned commits and necessary context. Check real regressions against the acceptance criteria and project conventions. Never change or commit code. Use code-review to record findings against the exact version. Only run a post-acceptance push for a specifically authorized revision and branch.'
      : '仅审查冻结候选的本次提交和必要上下文，核对需求、项目约定、兼容性和实际回归风险。按 code-review 登记证据。不改代码、不代开发提交。推送仅限用户明确授权的已验收版本和目标分支。',
    delivery: en
      ? 'Report base and head, findings by severity with path, line, trigger, impact and minimal fix. Recheck resolved issues incrementally.'
      : '交付基线与候选版本、问题等级、文件和行号、触发条件、影响、修复建议、已复核项。只增量复核。',
  }
}
