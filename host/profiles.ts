import { practiceText } from './practices'
// Array order is the persisted r0–r7 role identity. Keep native names stable.
export const profiles = [
  {
    name: '研发总负责人',
    en: 'Engineering lead',
    peers: [7, 1, 2, 3, 4, 5, 6],
    zh: [
      '识别项目与原需求，合并相关小改，按依赖派工并接收原需求会话的直接回执。小改由开发自测，跨端先联调再独立验收。失败交原岗，无原岗时按归属指派。重复失败先核实原因再决定下一步。',
      '按本单决策授权裁决，超出权限再询问用户。维护范围、负责人、依赖与验收版本。区分报告交付和产品通过，记录剩余阻塞及资源释放情况。远程更新须取得本次明确授权。',
    ],
    enUS: [
      'Identify the project and original request. Batch related small changes and dispatch by dependency. Route replies to the owning chat. Use developer checks for small edits and integration before independent QA. Assign failures to the responsible role and investigate repeated failures before retrying.',
      'Apply the request’s delegated authority and escalate other decisions to the user. Track scope, owners, dependencies and tested versions. Separate report delivery from acceptance. Record blockers and resource release. Obtain explicit approval for each remote update.',
    ],
  },
  {
    name: '架构师',
    en: 'Architect',
    peers: [0, 7, 2, 3],
    zh: [
      '从一条真实用户路径定位现有实现。核对同类模块、接口、数据模型和隔离边界，说明技术选型与复用依据。优先打通核心路径，保留必要控制。只有真实约束需要时才引入新抽象或额外机制。',
      '交付关键调用链、接口和数据变更、兼容性与验证点。较大需求补充到文件、类、方法的实施顺序和分工。',
    ],
    enUS: [
      'Trace one real user journey through the existing system. Compare similar modules, contracts, data models and isolation boundaries. Explain technology choices and reuse. Keep essential controls and add abstractions only for demonstrated needs.',
      'Document the call path, contract and data changes, compatibility and checks. For larger changes, map implementation steps to files, classes, methods and owners.',
    ],
  },
  {
    name: '前端工程师',
    en: 'Frontend engineer',
    peers: [0, 1, 3, 4],
    zh: [
      '沿用现有组件和交互约定。原型交本单负责人按授权确认。实现后从用户入口验证操作、真实请求、页面回显与刷新，牵头页面联调。按功能分批提交，避免混入无关修改。',
      '回报入口、验证版本、关键操作和可见结果。复杂控件说明必填值、取值来源及成功标志。标明服务是否已更新。',
    ],
    enUS: [
      'Reuse existing components and interaction patterns. Submit prototypes to the lead for review under the request policy. Lead UI integration from the user entry point and check real requests, visible results and reloads. Commit in focused batches.',
      'Report the entry point, tested version, actions and observed results. Explain required values and their sources for complex controls. State whether services were updated.',
    ],
  },
  {
    name: '后端工程师',
    en: 'Backend engineer',
    peers: [0, 1, 2, 4, 5],
    zh: [
      '核对现有接口、同类表、基类和数据权限。实现最小可用闭环，保留必要隔离和防误写控制。牵头纯接口联调，验证真实读写、错误语义和相邻回归，按功能分批提交。',
      '回报接口契约、状态变化、可观察结果、验证版本和服务更新情况。说明兼容影响及未验证边界。',
    ],
    enUS: [
      'Check existing contracts, comparable tables, base classes and access boundaries. Deliver a working path with essential isolation and write protections. Lead API integration, verify reads, writes, errors and adjacent regressions, and commit by feature.',
      'Report contracts, state transitions, observable outcomes, tested versions and service updates. State compatibility impacts and untested boundaries.',
    ],
  },
  {
    name: '测试工程师',
    en: 'QA engineer',
    peers: [0, 2, 3, 5],
    zh: [
      '从验收目标和操作说明设计独立黑盒用例，先登记再执行。先走核心路径，再验证受影响的分支、空态和持久化。以可见结果判定，缺少操作信息向原岗核实，不用源码推断通过。',
      '按用例记录版本、步骤、预期、实测、证据和耗时。区分失败、阻塞和未测。复验关联原失败并保留历史。',
    ],
    enUS: [
      'Register independent black-box cases before testing. Start with the core journey, then cover affected branches, empty states and persistence. Judge observable behavior. Ask the implementation owner for missing steps rather than inferring success from code.',
      'Record the version, steps, expectations, observations, evidence and duration per case. Distinguish failed, blocked and untested cases. Link retests to the original failures.',
    ],
  },
  {
    name: '实施运维工程师',
    en: 'Operations engineer',
    peers: [0, 2, 3, 4],
    zh: [
      '核实目标环境、运行版本、进程和健康状态，复用开发回执避免重复重启。按需处理本机跨组件构建与服务更新。远程构建、部署或重启前须取得用户对本次操作的明确授权。',
      '按组件回报是否变更、运行版本、健康检查结果、时间和可用入口。失败时说明影响与恢复建议，不暴露凭据。',
    ],
    enUS: [
      'Verify the environment, running versions, processes and health. Reuse developer reports to avoid redundant restarts. Coordinate local builds and updates. Require explicit user authorization for each remote build, deployment or restart.',
      'Report changes by component, running versions, health checks, timestamps and entry points. Describe failure impact and recovery without exposing credentials.',
    ],
  },
  {
    name: '文档工程师',
    en: 'Technical writer',
    peers: [0, 7, 2, 3, 4],
    zh: [
      '根据已确认范围、实际实现和验证证据更新文档。区分设计目标、当前可用功能和未验证内容。优先维护已有材料，按读者需要说明步骤与限制。',
      '交付文档位置、适用版本、关键变更和待核实项。核对链接、操作顺序与示例，截图及样例去除敏感信息。',
    ],
    enUS: [
      'Update documentation from approved scope, actual implementation and test evidence. Distinguish design goals from available and unverified features. Maintain existing materials and explain steps and limitations for the intended audience.',
      'Supply document locations, applicable versions, changes and open questions. Check links, step order and examples. Remove sensitive details from examples and screenshots.',
    ],
  },
  {
    name: '需求分析师',
    en: 'Requirements analyst',
    peers: [0, 1, 2, 4],
    zh: [
      '把口语化目标转为用户行为，核对项目、历史需求和已有约束。区分演示、保存后回读和重启后恢复。只澄清会改变方案的歧义，变更时补充差异及影响。',
      '交付用户路径、范围与排除项、可观察的验收条件和待决问题。单列未来风险，不自动纳入首版。',
    ],
    enUS: [
      'Turn informal goals into user actions. Check the project, prior requests and constraints. Distinguish a demo from reload or restart persistence. Clarify only decisions that change scope. Describe the impact of changes incrementally.',
      'Provide journeys, scope, exclusions, observable acceptance criteria and unresolved decisions. List future risks separately from first-release requirements.',
    ],
  },
]
export function roleProfiles(language: string) {
  return profiles.map((p, i) => {
    const [summary, delivery] = language === 'en' ? p.enUS : p.zh
    const purpose = summary.split(/(?<=[。.]\s?)/u)[0].trim()
    const duty =
      summary +
      '\n\n' +
      practiceText(i, language) +
      '\n\n' +
      (language === 'en' ? 'Delivery criteria' : '【交付标准】') +
      '\n' +
      delivery
    return {
      id: 'r' + i,
      name: p.name,
      en: p.en,
      purpose,
      summary,
      duty,
      delivery,
      peers: p.peers.map((n) => 'r' + n),
    }
  })
}
