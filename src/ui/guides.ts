import { ui, language, type MessageKey } from './i18n'
export const schedulerFileLabels: Readonly<Record<string, MessageKey>> = {
  'SKILL.md': '研发调度操作指南',
  'references/actions.md': '负责人派工与回执处理',
  'references/blackbox.md': '独立黑盒验收与测试交接',
  'references/delivery.md': '代码交付、环境与验收版本',
  'references/events.md': '本机调度命令与事件',
  'references/flow.md': '需求分流与验收规则',
  'references/operations.md': 'Jenkins 与 K8s 更新授权',
  'references/projects.md': '项目识别与事项定位',
  'references/routing.md': '负责人会话分配与需求续办',
  'references/macos.md': 'macOS 命令与操作约定',
  'references/windows.md': 'Windows 命令与操作约定',
  'scripts/coord.cjs': '需求受理与协调入口',
  'scripts/engine.cjs': '调度引擎实现',
  'scripts/rd.cjs': '事项操作命令入口',
  'scripts/recover_all.cjs': '中断任务恢复入口',
  'scripts/refresh.ps1': '同步 Orca 原生事项',
}
export const engineeringToggle = (shown = false) =>
  shown
    ? ui('收起未使用的研发能力', 'Hide unused engineering Skills')
    : ui('添加其他内置能力', 'Browse engineering Skills')
export const guideFor = (s: { id: string; guide?: boolean }) =>
  s.guide && s.id === 'rd-orchestrator'
    ? [
        'Team coordination',
        'Route work within the selected team, check replies and follow the published approval steps.',
      ]
    : s.guide && s.id === 'resource-manager'
      ? [
          'Resource coordination',
          'Coordinate access to shared materials, versions and editing responsibilities.',
        ]
      : skillGuide[s.id]
export const skillLabel = (s: { id: string; name: string; guide?: boolean }) =>
  language === 'en' ? guideFor(s)?.[0] || s.id : s.name
// Reader-facing summaries only. The editor always contains the unmodified executable Skill.
export const skillGuide: Record<string, [string, string]> = {
  'code-review': [
    'Code review',
    'Check the assigned diff against the accepted candidate. Report reproducible findings with severity and evidence. Do not change code or release without permission.',
  ],
  'rd-orchestrator': [
    'Engineering coordination',
    'Use for intake, routing, delivery and recovery. Identify the owning request, dispatch by dependency and reconcile replies against the current candidate before closing.',
  ],
  'context-manager': [
    'Handoffs and context',
    'Use when a worker joins or resumes a task. Provide the goal, current version, scope and relevant evidence. Route replies directly to the owning chat and check stale results.',
  ],
  'resource-manager': [
    'Resource allocation',
    'Use before borrowing accounts, browsers, services or workspaces. Check existing allocations, isolate concurrent work and report release or unresolved ownership.',
  ],
  'requirement-manager': [
    'Request intake',
    'Use for informal requests and follow-ups. Identify the project and the intended outcome. Extend a related request when appropriate and clarify only material ambiguity.',
  ],
  'approval-manager': [
    'Approval decisions',
    'Use when work requires user review or a decision changes scope. Record approval, revision, pause or cancellation on the original request and assess the affected steps.',
  ],
  'architecture-design': [
    'Architecture design',
    'Use for new modules or significant trade-offs. Trace the current implementation and compare design options against a working user journey, data boundaries and existing contracts.',
  ],
  'implementation-plan': [
    'Implementation planning',
    'Use after selecting a technical approach. Break changes into files, classes, methods and checks. State dependencies, owners and verification steps.',
  ],
  'prototype-design': [
    'Interactive prototypes',
    'Use for a new or revised interface. Reuse established design patterns, demonstrate key interactions and present the prototype for user review.',
  ],
  'project-onboarding': [
    'Project orientation',
    'Use when joining an existing module or continuing work without the old chat. Establish the current version and find relevant code, decisions and delivery evidence.',
  ],
  'quality-gate': [
    'Acceptance testing',
    'Use before acceptance and retests. Select cases by impact, freeze the candidate and compare expected outcomes with observed behavior. Preserve failures, blockers and untested cases.',
  ],
  'environment-diagnosis': [
    'Environment diagnostics',
    'Use to distinguish local and remote services. Check the running version, build, workload, effective settings and upstream health before proposing changes.',
  ],
  'fault-diagnosis': [
    'Fault isolation',
    'Use for errors, regressions or slow responses. Reproduce the symptom, isolate the failing layer and give the responsible role a focused verification plan.',
  ],
  'task-recovery': [
    'Task recovery',
    'Use after crashes, lost chats or interrupted work. Reconcile outstanding assignments, workspaces and resources before resuming. Avoid duplicate execution.',
  ],
  'progress-report': [
    'Progress reporting',
    'Use to reconcile native items and local records. Prioritize active work, blockers, decisions and evidence of completion across projects.',
  ],
  'opensource-integration': [
    'Open-source integration',
    'Use to evaluate a dependency or replacement. Check the implementation, license and integration boundaries. Define the smallest useful first release.',
  ],
}
