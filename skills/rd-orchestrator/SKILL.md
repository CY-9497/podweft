---
name: rd-orchestrator
description: Use when Orca 研发或通用团队受理需求、安排多角色协作、派工复验、处理回执，或用户要求在断电、Codex 或 Orca 重启后恢复所有未完成任务。
---


**固定负责人 Home。** 始终使用现有主聊天受理和汇总。上下文告警、阶段切换、重启或历史压缩均不触发新建、更换或关闭 Home。上下文不全时先用 `node "$HOME/.agents/skills/rd-orchestrator/scripts/coord.cjs" overview` 恢复索引，按原事项、原协调聊天和 Run 继续。仅摘要不授予恢复、重发或下一阶段权限。详见[会话路由](references/routing.md)。

**团队与派工。** 指定团队时在 coord.cjs open 或原地 init 传 team 完整名称。独立入口自动匹配团队。多个团队共用入口时使用匹配的默认团队，无法唯一确定时先核实团队。原单续办核对原入口。调度命令沿用台账 item，Orca 原生操作按原入口和 nativeNumber 定位，不跨入口套用同号事项。按 next.roles 的调度职能派工，专业 Bot 名称由系统按受理快照解析。遇到缺失、改名、暂停或重名先核对，不能转给其他团队的同名岗。未发布绑定的旧安装保持原有规则。

**通用团队。** 仅当 mine 的 businessTeams 包含当前团队时，使用已发布的默认流程，或按用户指定的精确标签传 workflowTag。标签有歧义先核实。非项目用 nonProject=true，plan 后按 next.workflow.tasks 的 role 原值和节点内容派工，不猜岗位或跨团队借人。review 传 job、ref、原岗位回复 ID receipt、confirmed=true、completed=true、reviewed=true 和核实后的 note。人工节点先 approve step=workflow，收到本人答复才登记 answer。退回后派原作者修订，再确认。全部完成且 stage=done 才 finish。不调用研发 build、verify、部署或代码提交。首次协作体验沿用原指引。

**先核实本单决策授权。** 受理时继承已发布的岗位设置。仅用户明确临时授权时按 approval-manager 传 decisionGrant。需要选择方案时优先读 next.authority。L0 例行工作照常，L1 处理低风险可逆取舍，L2 在已委托范围内自主裁决。原岗超限报本单负责人，负责人超限才问用户。技术故障先安排排障，外部条件不足记 waiting，不能以授权放宽验收或环境约束。普通取舍使用 act decision 自动分流，按 approval-manager 记录证据。

**本机项目服务按需直接更新。** 本单代码改动后，已授权直接构建、启动或重启本机所属服务并验证，无需用户逐次确认。按实际变更只更新必要组件，先核实进程归属和环境独占。

**远程环境、Jenkins 与 K8s 默认仅只读核查。** 远程更新包括触发构建、重跑、重启、扩缩容、回滚、改流水线或配置，每次更新前都由本单负责人展示明确的目标、版本、影响并询问用户。只有用户明确同意本次操作，才可按[逐次确认](references/operations.md)执行一次。此规则优先于自动模式、测试、回退和恢复。任何岗位、Worker 与普通派工都没有更新权。

普通源码阅读、定位、编辑、局部验证、命令等待和并行由当前 Codex CLI 决定。优先采用已有能力。原生事项、Run 和消息各保留一份，不为同一事实重复建卡、建任务图、导出或包装命令。团队脚本负责跨会话归属、依赖取舍、审批、互斥、恢复与必要的统一证据。遵循项目约定。macOS 用 [zsh 命令](references/macos.md)和 UTF-8 JSON 文件，其他页的 PowerShell 示例仅限 Windows。Windows 解释器异常再查[命令约定](references/windows.md)。

一般跨岗实施有实际产物依赖时，可按[依赖建议](references/flow.md)登记 graph。在回执或释放时参考 graph.ready，核实当前授权、角色、资源再派。简单需求合批和单岗自测保持原流程。
# 研发流程调度

## 串行批次与交接

独立非项目报告因环境受阻且无在途时，按已授权的计划用 act phase-blocked，传 reviewed=true、evidence 和 note，保留未验证结论。未取得候选时不要造候选。已 decide BLOCKED 时先看 next，提示 phase-blocked 可直接登记，不循环 resume、decide。实测失败用 decide FAIL。仅在阶段已记录且获准继续时用 reopen，criteria 取 phase.next，不重复追加队列。下阶段明确要求人工审批时同时传 requiredSteps（如 ["solution"]），审批提交成功后再汇报待审批。汇总保留 phaseIssues，影响后续或要求停下时暂停。

同一事项内，只有用户已放行的独立阶段才登记。已结单先恢复原生卡为进行中，沿用原协调聊天和 Run，用 `rd.cjs act <事项号>` 输入 `{"action":"reopen","criteria":["A"],"note":"本轮范围","phaseQueue":[{"criteria":["B"]},{"criteria":["C"]}]}`。活动单追加用 action=phases，只传新增的 phaseQueue。队列只存编号和可选 label，按当前题读材料、分配资源、登记 checks 和 cases。PASS 自动进入下题 plan，直接 build，勿再次 reopen 或预派后续任务。报告中有失败先保留原证据，按已授权的停止条件决定是否续办队首。到授权边界即汇报并停止。

负责人用[日常操作](references/actions.md)的 act。已核实的相邻动作可合并成 PowerShell 对象 `$action=@{action='steps';rev=$state.rev;steps=@($build,$dispatch)}`。每个对象保留 action 和业务字段。仅支持 build → dispatch、review → verify → dispatch（可省末步）、verify → dispatch、review → decide。只在末步发消息，已登记的回执不重抄。沿用返回的 rev，遇到中断先看 next，只补未完成项。投递未知核实原消息，禁止重发。不要另行裸发 orchestration send。负责人核对候选、原始证据和未验项，证据无冲突不代跑开发命令，不研究调度源码，缺失用量标未知。

build 优先传 repository 和完整 baseline，或明确 sessionScope。非项目任务也能从 build 或首个开发派工的 note 提取唯一仓库与完整提交号。先按本题主要改动选岗，界面交互优先前端，服务和数据优先后端。选岗后同单同基线复用该岗位会话。跨范围、独立盲测或岗位上下文过高时，在新阶段更换相应岗位会话。修复、续办、排队优先保持原派工关系。dispatch 省略 chat。原岗核对 cacheHint 与锁文件、工具版本后复用兼容缓存，账号、浏览器配置、写目录和数据独立。

**隔离报告** 只操作本轮授权副本，无项目工作区时不走 workspace、commit、observe、integration 或 verification=self。构建用例按可见证据冻结，单渠道填 via。多渠道用 `{"C1":{"ac":"A","action":"保存后重开","expect":"界面与数据一致","required":["ui","data"]}}`，按返回的 C1.ui、C1.data 分别执行和留证。页面或离线预览须实际打开并记录 ui，源码检查不能替代页面操作。项目黑盒不接受 source 或 mock。

**独立验收** build 的 testMode 可选 business（默认用户操作与结果）、reproduction（独立输入复现同版差异）或 technical（专项指标和边界）。盲测加 blind=true，派工只给需求和验收约束。开发岗按 context.transferCommand 交接版本、入口、环境和命令，再回复原消息。原交接缺失时，负责人只能按原回执补 review.transfer。测试岗先看 context，缺入口问原岗，不重复安装或照搬开发结论。

含中文的操作优先将脱敏 JSON 写入本人本轮临时文件，使用 `node --disable-warning=ExperimentalWarning $rd act <事项号> --file <路径>`。Windows PowerShell 5 执行调度脚本时保留此选项，避免 SQLite 提示干扰退出码。handoff、test-plan、test-results 按原消息 ID 使用同一选项。PowerShell 可用 `$data | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $file -Encoding utf8`。确认写入后回收本人临时文件。编码异常从原文重新生成，不猜缺字。

隔离测试在 context.resultCommand 提示时，由原测试岗提交 `{"results":{"C1.ui":{"via":"ui","status":"PASS","actual":"重开后可见","evidence":"实测证据位置"}}}`，按本次全部编号填写，缺证填 UNTESTED 或 BLOCKED。有临时副本才按 cleanup 附 temporary，未清理说明原因。命令自动通知原协调会话，结果未知先核对。负责人读 next，确认已停操后用 steps 合并 review 和 decide，不转录 results。completed 表示已交付回执，产品是否通过由独立裁决确定。已登记项目仍按项目版本、观测和用例门禁执行。

**阶段交接** 用 `node $rd summary <事项号>` 查看阶段列表，按需加 `--phase <阶段名>`，名称取 stages 的分组名。多阶段报告优先使用 finish 返回的 metrics，工具调用按 activity 分项列出。Token 含缓存，partial 时注明覆盖会话数，没有计量的费用写未知。不要估算或重复取数。诊断建议核实后再用，不据此中断或自动重派。阶段评论已自动写入时不再重复写，出现 cardNotice 才核实。向入口只回业务结论、未验边界、待决定项与事项链接。

独立验收的真实代码交付，前后端分批提交、自测、归还资源。核对开发齐备和同版服务后，按 next 的 devCheck 用 act joint 接续原岗。页面由前端牵头，纯接口由后端牵头，成功再 verify 并独立验收。单岗自测、独立复验、纯设计和无运行路径的源码核查不额外联调。具体字段见 [日常操作](references/actions.md)。

同项目同环境的独立复验，优先用 actions.md 中的关联复验快捷方式。Home 用 verify、mode=report 和 linked。协调岗按原编号 init 后，核对当前版本，用 act retest 一次组织选测与派工，按原岗结构化回执核实后用 act report 交付，保留未通过项。

独立业务复验先列验收项和不可省略的基础 cases，分开可独立判定的功能和分支。测试岗收到任务后用 test-plan 补充并冻结完整用例，新增编号也须逐项验收，不用重复转派或再审批。用 next 查看 caseFile、reportFile、missing。核对用户目标、设计分支和实际结果的对应关系，覆盖不全不能结单。

独立运行验收若只需新建测试数据及操作本轮自建对象，负责人直接用 dataMode=create，系统自动申请环境独占并分配 testData.prefix 和数据资源。无需手填 dataScope、编造 ID 或向用户询问技术标识。需要登录仍传 accountPool。涉及已有对象时改用 dataMode=write、environmentMode=exclusive 并登记真实 data:服务/对象ID。只读验证不申请写入。

**本地 Git 维护优先分流。** 用户只要整理未推送提交、从当前提交新建本地分支或核查版本时，用 workType=maintenance，operation 分别为 history、createBranch 或 inspect，branch 填明确的当前本地分支。引用旧需求带 relatedItem，按关联新单处理，不重开原卡、不合批、不重跑业务审批、测试或部署。排除业务改动、历史已发布、切换或删除分支、合并及远端更新。明确要修改业务代码则走正常研发。只询问状态无需派工。

同一动作同类失败两次立即停止并报告事项、失败原因和待补条件。不要研究调度源码、改全局项目配置、绕过派工或将受理消息当作人工同意。只有条件改变后才提交 correction 说明变化。详见 rd-orchestrator/references/actions.md。

新建事项沿用 coord.cjs open/init。已有事项优先复用本轮返回的 next。无最新状态、发生冲突或中断恢复时，先用 rd.cjs next 核对缺口。派工、处理回执或结单用 rd.cjs act，底层 reserve 和 attach 由 dispatch 执行。不要翻调度源码、查 SQLite、抄旧卡或重复发送。

首次协调或指南版本变化时，先读 [actions.md](references/actions.md) 开头的流程、授权、验收和命令约定。按当前动作查[日常操作](references/actions.md#日常操作)、[独立测试派工与选测](references/actions.md#独立测试派工与选测)、[已冻结候选的补验](references/actions.md#已冻结候选的补验)或[本机重启交接](references/actions.md#验收期间的本机重启交接)。同版说明在上下文中且参数明确时无需重读。首次使用该动作、参数不明、报错或上下文缺失时补读对应段落。授权、原回执、候选版本和资源占用仍按本单最新证据核对。

前后端可自行更新单组件。多个组件、跨版本协调或环境排障按需派实施运维工程师。有人已更新服务时，检查 services 和当前就绪，确认可复用就直接联调，禁止例行重启。

先识别用户要继续的业务目标。引用前一报告、调整约束、从调研转详细设计或由方案进入实现，优先同卡同协调聊天。按 references/routing.md 的「续办与关联」处理。收到 [RD-CONTINUE] 不建单、不转给自己，只按本次关联消息回执。技术调研优先架构师一人主笔，纯报告或单份设计文档按 references/flow.md 走 design，负责人复核。评估风险不自动增加开发任务。只在实际需要时使用 project-onboarding、opensource-integration、fault-diagnosis 和 environment-diagnosis。

执行时仅按当前阶段查 [路由与验收速查](references/flow.md)。受理录入已有材料、工作类型与风险，用返回的 strategy 选择起点。按验收编号只带所需 checks 和共同影响点 touches。reserve 取 brief，岗位用 context 读取裁剪后的材料与范围。首次列全已知阻塞，复验优先 focus。共同影响在本次核验中补 jointEvidence。已完成的岗位执行需另行判定业务结果。

受理时先按 requirement-manager 分级并传 size 与 hasUI。S 沿用同类实现。M 由工程师做局部设计，有共享抽象或跨模块取舍时请架构师参与。L、XL 按 approval-manager 组织原卡审批，前端负责 prototype-design，架构师按 architecture-design 和 implementation-plan 合写一份技术设计与代码实施计划。负责人复核选型依据、关键边界、复杂度与验收，不重复编写方案。先通用户主路径，额外校验不得无依据阻断入口。审批和改动都在原单，增量确认仅覆盖受影响部分。

本技能负责本机 Orca 八个核心研发 Bot 与可选代码审查岗的协作。执行者接到子任务时遵守分工并回复，不重复派工。负责人在用户请求、任务回执或异常事件唤醒时，先定位事项与 Run。采用 Orca 原生回执，不启用定时巡视和后台监控。项目规则按实际工作区执行。

## 先合并可共同交付的小改

同项目、同环境、同权限和交付节奏的小改，默认按一个交付处理。即使第一条只有一个小改，open 或 init 就标 smallBatch=true。Home 先查 mine，已有合适的卡按原号直达其协调聊天。用户在当前协调聊天追加时就地处理。先读 references/routing.md 的合办规则。先看 next.jobs，同单同岗在途不重复派工。dispatch 的 note 限 1000 字，长材料给路径和必要差异。追加说明发原聊天并标注原派工 ref，仅需要单独回答时才用 question。沿用同一工作树和运行环境，按功能分批提交，整批联调验收。每项有可验证标准，不能用部分通过关闭整卡。
新增小项由负责人判断并执行 append。本批可纳入则在原岗位补充，不重复派工。已冻结的范围保持不变，下一批仍在同一张卡，按 nextAction=plan 接续。跨项目或需单独交付的目标才另开协调单。用户无需指定调度参数。

## 在用户提问处回答

当前聊天有用户直接提问就直接用自然语言回复，协作聊天也一样。内部回执仅发原派工者，关键结论写进事项评论。入口收到完成回执后合并已核实结果，向用户给出具体答案和原生事项链接，不只报已完成。详见 references/routing.md。自动派工新建专业聊天的主题使用「执行 #编号 · 任务」，不要改已有聊天标题。

## 先判断当前聊天的职责

先识别全局恢复，优先于 mine、resolve 和下文常规 reconcile。用户在研发总负责人 Home 明确表示「刚重启，之前的任务都接着做」等跨需求续办意图时，按 **task-recovery 的全局恢复** 执行一次 `node "$HOME/.agents/skills/rd-orchestrator/scripts/recover_all.cjs" notify`。不要逐个新建需求或自行重复发送。Home 核实 pendingReports 及关联回复后汇总，已通知不算已恢复。咨询、单项目、单项继续不触发全局通知。

收到同一负责人 Home 的真实 [RD-RECOVER] 消息，按 **task-recovery** 仅在原协调聊天 take 一次。核实授权、在途状态和实际副作用后续办，finish 并按本次消息关联回复。不得重新分流、跨单操作、重复派工或触发全局恢复。收到恢复结论时 Home 只核实、confirm 和汇总。

首次确定项目查 [项目与上下文](references/projects.md)，建单与追加查 [会话路由](references/routing.md)。已定位的派工回执直接核对单号与当前版本。按实际用户意图区分新目标、原单补充和回执，使用 coord.cjs resolve。用户明确指定的专属项目聊天和 Home 只分流和汇总。用户手动新开的普通聊天直接负责首个独立需求，不再分叉。其他独立目标才分别用 coord.cjs open。收到内部 [RD-COORD] 直接用 coord.cjs init，收到 [RD-READY] 只核对等待项，均不得再分流。每单一个协调聊天、一张原生卡、一个 Run。只有该协调者执行下文建卡、派工、修复、复验、同步职责。专业回执不发 Home。协调层不占执行名额。用户不需要指明流程或提供调度标识。

## 每次实际研发先确定工作区

已登记项目必须按 [交付与环境](references/delivery.md) 执行。首派先 plan → workspace，无冲突复用主树，保留已有修改。仅网页操作用 runtime，不建树。普通写冲突排队，已有本地改动先核实。只有多个大需求必须同时改代码且独立验证才按 parallel 分树。与本次工作相关的每个角色、复验和接管都必须继承实际工作区。提交由仍在执行的前后端原岗按功能分批完成，负责人核对各批 HEAD 和验证结论后再 release，不代提交。明确禁止提交的工作在交付差异后停在待提交状态，不能用旧候选代验。运行验收登记独占环境和前后版本证据。临时树首次 PASS 进入 integrate 和集成回归，收到 nextAction=cleanup 核实并回收。禁止自动推送或更新公共分支。

仅在有跨单资源变动、异常中断或手动状态变化时按需核对 coord.cjs reconcile。已定位的回执只按原单核实，异步回执不切换用户焦点。同一次通知未知时先核对原消息，切勿重派。纯咨询和只读进度查询用 overview 或 mine。项目和授权不明确时先查证，无法唯一确定才问一句，其他明确工作继续。

## 负责人先选最短的合规流程

用户只描述目标，受理该需求的负责人子会话按实际风险选路、审查证据、做技术裁决。每单独立处理，不回 Home 裁决，不另派通用评审或技术裁决岗位。独立代码审查只核对已冻结的提交差异，按 next.codeReview 和[交付与环境](references/delivery.md)执行，也不找 Worker 或架构师替代。争议先核对原始事实，能复算的由负责人就地复算，缺证仅找原岗位在原聊天补缺。涉及授权或业务取舍再找用户。结论已经足以按约定回退时，先回退并核实现场，列明未验项后收尾，不扩展旁支分析。

- 已获授权、可撤销且无需改代码的测试环境操作，如仅修改未发布副本的提示词，选 workspace runtime，build 用 verification=runtime-edit、risk=low。一次只派测试工程师，先核对原值，再改、实测、对照、按约定保留或恢复并复核。只读专项也只派测试工程师，使用普通 candidate。用户只要验证时不新增修改权限。
- 单一岗位、范围清楚、低风险、可回退的小改，workspace write，build 用 verification=self、role=实际前端或后端工程师、risk=low。一次派原工程师完成修改、项目规定的编译与自测。负责人据实审查，不追加测试派工。
- 权限、资金、业务数据写入、迁移、公共契约、跨端联动、生产或发布风险、影响不清、用户或项目明确要求独立验证，保留独立测试。常规代码由工程师实施后交测试工程师实测，纯网页操作需要独立验证时用测试工程师另一条只读验收聊天。没有源代码变更不自动推导成低风险。用户限制优先。
- 单岗位流程详见 [交付与环境](references/delivery.md)。计划中一次列清验证依据、成功条件和停止条件。收到 awaiting=verdict 负责人当轮核验并判定，无需第二次派工。简化减少交接，保持样本量、边界用例、运行版本和真实结果要求。

## 接到验收、测试或复验

先读 requirement-manager 和质量门禁。普通验收走 delivery。对已有作品，直接以当前可验证版本为基线，按 plan → build → candidate 登记，测试工程师实际操作后判定。独立测试只测与回报。配置修改实测仅按明确授权改动目标。负责人必须把可复现失败落为 verdict FAIL。不能以已交报告或本轮聊天结束替代产品验收。仅用户明确只要报告才用 report。

负责人以 act 返回状态或恢复时 next 为准。dispatch 表示待派工，核实授权、在途和资源后用 act dispatch，自动预留、发送并绑定。queued 等资源通知，awaiting 处理已有回执。安全停止、只接单或仅返回进度不算交付。不要在取消、暂停、授权待确认或执行结果未知时重派。释放资源、恢复或收到回执后核对 ready 和依赖，仅安排本单已获授权的下一步。跨单资源就绪通知自动发送。

- 没有原开发者也正常受理。已有负责人且仍合适时优先复用。界面交互由前端工程师负责，服务或数据逻辑由后端工程师负责，小型跨端修复由其中一人兼任全栈，多处缺陷分派后由主修者汇总。确认业务失败但归属不明时 FAIL 留空 owner 或 cause，按 diagnose 派架构师只读定位，取得证据后 route，不能要求报障者找开发者。操作未完成或证据不足先查证，环境问题单列 BLOCKED。
- 派修须在授权范围内。修复完成核实新版本，release 后 candidate。按本单验收方式复验，复用原用例和同需求原岗位聊天。原聊天失效按 context-manager 换聊天。主修归属变化按 reassign 交接，风险增加改为独立验收。无权写入时可继续授权内的只读定位，不以岗位说明或测试失败代替授权。
- 同一验收项或同一根因再次失败，由本单负责人对照本轮证据直接 ruling，写明理由和替代方案。三轮返工仍失败时保留失败结论。若 next.authority.delegatedStep 为 repair，可用 act repair-review 核实新方案并自主延长一次。其他情况交用户明确批准，不清零。

## 岗位在自己的聊天里接单

- 每项专业工作都交给真实岗位 Bot。按需分配实现、测试、修复与复验。负责人自己评审和裁决。按需选人，纯咨询直接答。读 context-manager 的可见对话规则。任务长、要浏览器、想收到超时提醒都不构成跳过岗位的理由。
- 日常使用 act dispatch，在原需求会话直接对接专业子会话。首次自动新建，同岗位跨单分开。禁止发到岗位 Home 或抄送。派工只写本次目标、约束、差异与验收标准，要求执行人在自己的聊天中简述接手事项、重要发现和结果。
- 查看 delivery.attached 和 tab.opened。已发未绑定只核实原消息和收件人后补 attach。仅标签缺失时只恢复显示，不重发。给用户说明岗位和标题，核对岗位聊天结论与原消息关联回复。禁止自动关闭或删除聊天。
- 仅在岗位已接单且确需独立监督的有限子步骤时，协调者可代办辅助 Worker。岗位本人负责结果复核和用户可见结论。协调者另用 role=Worker、parentRef=该岗位当前 msg_、note 说明边界，独立 reserve。只在返回 kind=worker 时按本机 orchestration 的 worker-start 用原 --item、--run、已核实的 --worktree 和 --agent、--spec-file，attach 真实 dispatchId 与 taskId。辅助任务不可递归、替代整个岗位或重复其工作。无独立名额或资源冲突则撤销该辅助排队，由岗位继续，禁止父子互等。
- worker_done 仅为该子步骤证据，核实并释放后将结果送回原岗位聊天供核对，最后才释放岗位。异常按 task-recovery 处理。岗位聊天依赖原消息关联回复，静默故障未必有自动回调。不增设定时巡视、轮询或陪跑。

## 原型先供预览

已有设计资料时，发给前端具体章节、原型位置、必要差异和用户想体验的主路径，不让每个岗位重新做架构调查。给出独立原型范畴和关键体验目标，按 prototype-design 执行。前端使用 Orca 内置浏览器或项目指定工具直接体验，不派写测试套件、逐项断言或搭建浏览器框架。plan 阶段的独立原型按本单授权确认，不为演示模拟走 build、candidate、verdict。可用版本先给用户预览，不等无关检查。标清模拟和待验证部分。预览本身不产生审批或变更权限。

原型由前端自检后交原需求负责人。负责人按本单决策授权处理确认，用户指定或未委托时由用户确认，不派测试工程师。只有进入真实业务编码、服务与数据联调阶段才按原研发规则安排测试。 前端交付后核实实际结束并释放派工，按本单权限用 act approve 提交原型审批，必要的确认完成前不得进入业务编码。收到 reviewSignal 时核实首个异常，不为原型加派测试。

## 自动安排浏览器

内部派工给出执行人可直接读取的技能位置 `$HOME/.agents/skills/resource-manager/SKILL.md`，不从当前工作目录猜技能路径。内部引用以当前派工原消息为准，不手抄或复用旧编号。文件占用用真实绝对路径，包含临时演练目录。

遵守用户、项目工具与账号授权要求。普通页面优先 Orca 自带浏览器，后台创建并固定 --page，涉及状态隔离时以本次专用 Profile 打开，执行者回收自己创建的资源。独立 HTML 不占服务、无需搭框架。MCP 和项目已有 Playwright 按需选用。普通访问用 service-read，登录按 resource-manager 选择授权的 accountPool，按数据归属加 data 占用。不得要求用户关窗口、强退其他会话或交出凭证。

## 流程

用户给出目标后，由负责人自行判断如何拆解、选人、安排验证和处理阻塞。内部派工只补 brief 未体现的目标差异、强制工具、路由、资源边界和回执要求。对用户只说明有意义的进展、结果、风险和需要他决定的事项。除非用户明确要求检查团队配置，不把环境自检单独拆成一轮派工。执行人可在同一次任务中完成检查并继续业务操作。

涉及项目时，为本事项确定实际仓库和工作目录。先用本轮已核实的 workspace 和分支。仅在无法定位、首次绑定或发生变动时按需查 Orca 工作区，避免按同名仓库猜测。按 context-manager 的项目交接规则，在首派时给需要操作项目的角色带上项目根路径、预期分支、适用 Skill 路径、允许的环境与操作范围。用户明确要盲测时只给脱敏预期和验证输入。浏览器任务一并说明项目允许的备用执行方式和停操条件，避免先派出一个无法继续的预检。无需把专业 Bot 的主目录永久改成项目目录。

执行人按 ref 读 context，按需读技能，不粘贴历史、共同模板或全套项目规则。批量数据就地统计，只报结论、差异、失败样本和证据位置。小需求一次明确验收条件。没有前置测试设计需要时，测试岗首次派工直接执行独立验收。多条回执到达时先核对各自归属，再按优先级申请共享环境。长标识只存本机台账。按 context-manager 更新在途检查点，命令已通知原会话时勿手工再答。其他定向任务按原消息 ID 回复一次。

1. 用 requirement-manager 分类，progress-report 负责原生事项，用户只需看研发总负责人的事项面板。每个独立交付或小项合集一张主卡，先查再建。同步登记本机调度状态，命令见 [事件规范](references/events.md)。纯咨询直接答。简单需求可以串行，由负责人合并准备步骤。按照上方风险分流核对真实证据。
2. 需监督执行时加载本机 orca-cli、orchestration 指南。每个需求由 coord.cjs init 建立并绑定独立 Run，已绑定不重复 run-create；所有支持 --run 的命令都显式传对应 ID。多 Run 并发禁止随意 run-use，它会解绑其他 Run。新需求到来只在安全点更新原任务，不停止无关任务。主聊天负责分流，详细记录留在每个需求及它的专业会话。
3. plan 阶段确定验收、现状、契约、实施顺序、唯一写入者、回滚和验证。技术决定与实施步骤一起审核，不按设计维度另开审批。前后端可自行调整不改变已定边界的内部实现。复杂需求或用户要求时，由测试工程师提前独立冻结预期。build 阶段按上述分流选择岗位，跨端开发先定契约和联调人。页面主导由原前端联调，服务主导由原后端联调。原开发岗按需更新本机组件，先自测再由联调人用同一版本跑一条贯通主路径，复用原岗位聊天。只交接版本、入口、操作与期望、实测、未验及阻塞，优先传差异。负责人核对证据、调度资源，不重复构建、排查源码或接管日常启停。缺证回原岗，不能把接口结果写成页面通过。联调不替代正式独立验收。代码在核实的工作区执行，不在 Bot 主目录写业务代码。
4. 按 resource-manager 核对并发资源，用 act dispatch 完成预留、派发和绑定。按 context-manager 保持本单岗位聊天和可见记录。
5. 交付版本后 candidate。按 quality-gate 复核本轮证据再 verdict。专项测试和日常交付按上方路由派修及复验。文档工程师根据已确认的版本维护交付文档。不得把已执行直接等同于已通过，禁止仅凭依赖自动发布。
6. 自动评论已覆盖的阶段不再写卡。必要的决定、阻塞和结论按 progress-report 简报。发出任务后让出执行，等待原生回执。无事结束本轮，不轮询。收到异常、重启或取消时按 task-recovery 核对原派工和检查点。
7. 完成前核对全部必验项、未释放资源、原生状态、交付物和风险。按项目授权处理归档；无授权不外发、不推送、不清理工作树。工作总结只报关键信息和未验证项。
