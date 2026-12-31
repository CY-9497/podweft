# 路由与验收速查

原型设计与交互稿由前端自检后直接交用户确认，不派测试工程师，不增加独立测试或验收等待。只有进入真实业务编码、服务与数据联调阶段才按原研发规则安排测试。

## 按已发布的团队流程受理

- 负责人在 open 或直接 init 时按用户目标分型。只交原型传 workflowKind=prototype，修复接口传 workflowKind=api，专项验收用 workType=verify。已有原型材料不等于只交原型。原有 size、exposure、smallBatch、hasUI 仍如实填写。用户无需填写这些参数。
- 专项验收仅使用专项规则。交付按 L/XL 或高风险、指定场景、合批、无界面增量、S 的顺序识别。对应场景缺少规则则用团队默认，明确设为智能调度时沿用原 SOP。只看 next.workflow 的冻结版本、当前 tasks 和交付内容，未绑定时按原流程处理。
- strict 按阶段派主岗，guided 允许临时协作。并行岗位分别回执，提前派工不抵扣以后节点。独立验收先 verify 冻结候选，测试岗原始 results 全通过才能推进。代码审查、人工确认、独立验收不得省略。节点允许同岗联调时可用 joint 的通过回执。失败返工沿用原范围，用户退回后原岗修订再提交确认，不自动跳过。
- 普通节点确实不适用时，act 传 action=workflow-skip、workflowIndex=next.workflow.index、role 和具体 note。guided 留下理由，strict 等待原生事项逐项批准。暂缓保留原请求，打回或保留原流程时继续原节点。核实本单本人答复后用原 answer 流程，不得代批。候选、PASS 和 finish 分别核对，缺项先补齐。

## 纯调研或单份设计文档

- 用户只要调研或方案时选 workType=research。涉及开源项目由架构师按 opensource-integration 负责。已有资料先看实际差异。需要补充事实时，在 plan 阶段按缺口只读派给对应岗位，不把前端、后端、测试设为固定流水线。接手和设计通常合并一次派工。高风险、要求独立核验、开始业务编码或运行验证仍走独立验收。本流程不改变原审批要求。
- 只读报告用 mode=report、scopeReason、workspace 的 mode=read。允许落一份设计文档时主树 mode=write，仅登记 docs 内确切 Markdown 文件。build 传 verification=design、documentOnly=true、validation=source、note，写文件另传 document 仓库相对路径。派工一名架构师，读报告只用默认名额，写文档仅传该文件的 file 绝对路径。不申请运行、账号、数据库或构建资源。
- 架构师 release 使用 confirmed=true、completed=true、evidence 与 note。负责人核实实际材料、代码依据、约定范围和未确认项，candidate 用 validation=source。核对通过在 verdict 传 independent=false、reviewed=true 及逐项证据，不能宣称程序通过实测。原方案缺陷用 verdict FAIL、reviewed=true、independent=false、cause、note 和 failed 退原架构师改文档，沿用返工上限。新范围另走 change。要求独立复核切 independent。


用户说业务即可。由负责人根据当前谈话、已交材料和本项目约束填写参数。只看这次要执行的段落。不为分类、评审、模拟、确认收到另派角色。示例是内部字段，仍用原有 open → init，或普通聊天首单直接 init。沿用原卡走 append / change，原生事项、Run 和项目工作区照常关联。

## 选起点

open 或直接 init 可传 workType、materials、exposure。涉及明确高风险填 high，低风险填 low，其他默认 normal。入口指定的材料、规模、风险随受理号继承。材料用已核实的本地路径、约定文档或可定位的短引用，不发内容副本、认证参数或个人信息。本单已有资料只查差异。已有材料不代表已获审批。指定的确认、契约和审批节点仍按原卡执行，材料齐备时直接提交原件与差异。

| 目标 | workType | 先做什么 |
|---|---|---|
| 交付功能 | delivery | 按材料选择起点 |
| 出错、慢 | diagnose、measure | 复现或量基线，按授权修复 |
| 验证现有功能 | verify | 核对被测版本并直接实测 |
| 方案研究 | research | 有独立交付时只读比较，纯咨询直接答 |
| 原单追加 | amend | 仅处理变更影响，已有单用原卡 |

delivery 按已确认材料依次识别 plan、architecture、contract 或 sql、prototype、requirements。分别核实计划、补代码步骤、核对接口字段、检查原型差异、查漏。没有材料时先明确结果与边界，目标明确直接进入对应步骤。baseline 是对照基线。保留上游引用供本单按需加载。返回 strategy.label 说明起点。无需为跳过重复工作新增确认。dry run 只读执行 `node "$s/rd.cjs" strategy`，通过标准输入传同一对象。不要把自动判定当成授权，必须比对风险、实际环境与项目规范。

## 派单与复验

- init、plan、build、append、revise 和 change 可传 checks、touches。编号与 criteria 一致。把确实需要的维度写明，logic 取逻辑与真实数据，layout 取可见布局，flow 取完整交互，result 取其他结果。单项通用验收沿用 evidence，多个编号分别交证。新增小项在 append 同步登记。实施中途才发现公共影响，按实际在 candidate 的 jointReasons 传去重短名称。单岗任务须在实测前说明联动场景。
- reserve 的 scope 仅列本岗位负责的验收编号，不传即全部。合批写同文件时明确 scope。include 可指定必要材料类型数组，空数组表示不附引用。所有约束和禁止项仍需传达。验收和单岗实测覆盖整个本批，不能切成无人负责的零散证据。使用返回的 brief 组一条简短派工。附业务目标、授权、验收入口和例外即可，其余让原岗按本轮 ref 取 context。队列、接管不得擅改范围。辅助 Worker 默认沿用主岗验收范围且不带材料，仅可显式选取主岗范围内的部分验收项与引用。盲测不得暴露实现与他人判词。
- 同批不同验收编号共用 touches 中的模块、契约、数据对象或已关联的相同 file 资源，或者明确的 jointReasons 和冲突处理，触发 joint。在原来的一次验证中完成关联场景。共享浏览器、账号池、环境端口本身不触发。新候选需当前证据。新批次清理上一批的材料、关联和结论，沿用原项目和聊天。
- release.completed 只描述能否核实执行结束。按本轮验收回执裁定 verdict，保留现有 candidate、evidence、independent、reviewed 等要求。通过时 observations 按编号给出每一项已约定维度的真实结果或精确证据位置，jointEvidence 使用返回的 joint 键。遗漏只向原岗补缺，不重复已完成的工作。失败与受阻逐项列出，保留首次失败。不要拿旧构建的结果填本轮。
- 首轮把已知问题、同类位置和可重复操作一次列全。阻塞与建议分开，建议不启动循环。修复先看 focus，并核实相关依赖、受影响回归和本轮全项证据。仅主路径被要求且可逆的小改不附加额外门禁。失败归属、复验和三轮上限按现有规则。
- 状态更新、资源分配、同一事件去重和报表由脚本执行。不要每次进展都发唤醒消息，禁止为看板定时调用模型。

```json
{
  "workType":"delivery", "materials":{"prototype":"应用原型/index.html","sql":"取数.sql"},
  "checks":{"A":["logic"],"B":["layout","flow"]},
  "touches":{"A":["订单汇总"],"B":["订单汇总"]}
}
```

以下仅说明验收事件中的证据格式，必须替换为实际结果。单一布局变化无需强制补数据类验证。

```json
{
  "observations":{"A":{"logic":"部门 D1 金额与只读对照相符"},"B":{"layout":"宽屏无重叠","flow":"清空筛选恢复总额"}},
  "jointEvidence":{"订单汇总":"切换部门后卡片和明细合计同时刷新"}
}
```

## 调度成本与技术小试

brief.engine.tier 是建议档。微小事务和文档优先 light，日常 standard，诊断、复杂方案、高风险或多轮失败用 deep。岗位 Bot 的消息沿用已配置模型，不给 send 塞模型参数，不为分级另开会话。只有用户已选定的辅助 Worker 模型才填入 ~/.orca-rd/models.json 对应 profiles 档位的 model、effort，空对象继承。仅新启动的独立辅助 Worker 按 engine.args 逐个传参，受当前 CLI 和人的指定约束。不切换已有聊天。禁止仅为换模型增加派工。

关键技术抉择存在真实不确定性且小试收益足够时，由架构师选两个最小可行实现，限定相同输入、时限和退出条件。在隔离样本测量，禁止并行改生产或重复开发完整功能。先检查硬约束，给剩余可行方案统一评分，记录实测。标准输入传下方对象给 `rd.cjs compare`，或作为 plan / build 的 trial。权重 1 到 100，评分 1 到 5 越高越好，持平返回空。只辅助选择，重大取舍走项目审批，负责人保留裁定。

```json
{"metrics":[{"name":"响应时间","weight":2},{"name":"维护成本","weight":1}],"options":[{"name":"沿用","scores":[4,5],"proof":"对照记录 A"},{"name":"局部替换","scores":[5,2],"proof":"对照记录 B"}]}
```

## 观察运行

安装并启用本机插件后，Orca 右侧「研发协作」按本机台账分单。点原岗位回聊天，人工决定仍在原生事项。用量按唯一聊天累计，包含缓存和同一聊天附加问答，缺记录显示未采集。没有执行回执的聊天不能按名称猜测。优先核对派出到回执的时间、返工和关联验证，结合完成项比较同类型需求。未交付次数只说明需要核实，不能等同无效模型消耗。

## 单需求内的依赖建议

原生 Run 与回执能表达的简单顺序直接沿用。已建立原生任务依赖时不重复维护一份 graph。仅需按交付证据、岗位占用和剩余路径计算可并发工作时使用本地建议。

只在独立验收的多岗位常规实施阶段且确有依赖时使用。简化需求、合批和独立研究沿用原路。先在原卡 build 后的安全点发 graph，沿用 item、version、rev 和唯一 event。nodes 数组含 job、role、artifact、after 和可选 minutes，全部在同一单，使用各自独立的产物标识。

\`\`\`json
[
  {"job":"contract","role":"架构师","artifact":"接口契约 C1"},
  {"job":"frontend","role":"前端工程师","artifact":"页面 F1","after":["contract"],"minutes":12},
  {"job":"backend","role":"后端工程师","artifact":"查询接口 B1","after":["contract"],"minutes":18},
  {"job":"joint","role":"前端工程师","artifact":"联调证据 I1","after":["frontend","backend"]}
]
\`\`\`

若契约已经明确，直接列前后端和联调，别补派架构师。程序仅计算建议。原生派工仍须核实授权、原事项前置、资源、验收与当前有效版本。每次返回的 graph.ready 按剩余最长路径优先，一个岗位同时至多建议一个任务，show 的 graphStatus 可复查。按相同 job 和 role 走原有 reserve、attach。仅真实回执核实后 release，completed=true 并填写脱敏 evidence。needsProof 表示缺证，先查原回执。安全点可重新提交完整 nodes，产物或前置变化仅清除受影响的建议完成状态，空数组关闭。它不派消息、不替代真实验收、不会触发发布。
