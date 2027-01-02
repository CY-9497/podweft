# 负责人日常操作

若 next 含 workflow，按冻结的 tasks 核对当前阶段、岗位和交付要求。与本单授权、原审批、实际角色或验收规则冲突时以原规则为准，不因模板扩大范围。并行步骤分别按本阶段派工，交接回执只认本次 job。验收失败、阻塞和未执行分别记录。优先核对 workflow.failure 和当前阶段，return 交原责任岗，decide 由本单负责人按授权裁决，hold 在确认失败或退回后保留进度并暂停。并行岗位先核实回执，不抢先暂停其他在途任务。恢复后只处理未通过项。reviewStep 为 workflow 时用 approve 传 step=workflow、artifact、note，经原生事项取得明确答复再推进，不能代批。

**通用团队打回**。审核岗已交付审核单、内容未通过时，用 `rd.cjs act <item>` 一次登记，替换下列示例的原派工和对应答复 ID。

```json
{"action":"review","job":"audit1","ref":"msg_audit1","receipt":"msg_answer1","confirmed":true,"completed":true,"reviewed":true,"result":"FAIL","note":"数据来源缺失，交作者补证后复审"}
```

`completed` 表示岗位已经交付并停操，`result` 表示被审内容的结论。通过可传 PASS 或省略。FAIL 只用于当前执行节点，不能用于上游修订交付。不得用 smokeStatus、results 或 completed=false 表示打回。实际中断才用 completed=false，出现 check-stop 时按原 job、ref 执行 checked 核实停操。

执行打回或用户 revise 后，看 workflow.failure 和 workflow.revisableRoles。待并行回执收齐、暂停解除并核实责任后，用 `{"action":"dispatch","role":"custom:作者","job":"revise1","note":"补齐数据来源"}` 派给列出的原岗。核实新 ref、receipt，正常 review 修订交付。原失败节点保持未通过。再用新 job（如 audit2）派原审核岗，核实新答复后 review 通过。用户退回则用 approve、step=workflow 重提新版本，等待本人答复。没有上游岗位时核实原材料，重新派当前节点。每次派工都用新 job。

独立业务复验先列验收项和不可省略的基础 cases，分开可独立判定的功能和分支。测试岗收到任务后用 test-plan 补充并冻结完整用例，新增编号也须逐项验收，不用重复转派或再审批。用 next 查看 caseFile、reportFile、missing。先按变更影响选必要用例和相邻回归，补验只覆盖缺项及受影响路径。只在明确全验时列全本次功能基准，不能要求整个模块历史全跑。核对用户目标、设计分支和实际结果的对应关系，覆盖不全不能结单。

Home 分流和原单接续沿用 coord.cjs open、init。进入本单协调子会话后使用以下入口，原生消息、版本、资源与权限仍由原调度器核实。不要查 SQLite、脚本实现、历史任务模板或全量会话。自然语言答复留在当前聊天。

```powershell
$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$rd="$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs"
node $rd next $item
$action | ConvertTo-Json -Depth 12 -Compress | node $rd act $item
```

收到 [RD-COORD] 时使用原题名、注册项目 ID、受理号和本条原消息 ID。已有绑定直接 next。首次登记用以下示例，沿用入口传来的范围，按实际补充 checks、workType 和分类。非项目及异常恢复见 routing.md。

```powershell
@{intakeId=$key;requestRef=$originalMessageId;title=$title;project=$project;projectId=$project;criteria=@('AC1');checks=@{AC1=@('flow')};doneMeans=$criteriaText;priority='P2'} | ConvertTo-Json -Compress -Depth 8 | node "$HOME/.agents/skills/rd-orchestrator/scripts/coord.cjs" init
```

每步将 $action 设为下表的一个对象。直接用上一步返回的 next、jobs、services、missing 和 results，不重复查状态。无状态或发生冲突才查 next。不要传 event、item、version 或 run。可带 rev 限制只按刚看到的状态执行。多步骤中断先读 next，只补缺项。动作报错按具体提示修正，重复两次仍不明确就报告工具问题。其他特殊事件按 events.md 对应行处理。

### 本地 Git 维护

入口按 routing.md 区分。Home 在 open 传 workType=maintenance、operation、branch，关联旧卡加 relatedItem。创建本地分支另传 newBranch。使用已登记项目和受理号，不传 smallBatch。init 沿用入口设置，验收条件写实际 Git 目标，checks 用 result，无页面审批。仅在事实确定后使用 reviewed。未授权历史重写、发现已发布提交或当前分支不符时停下反馈。

1. plan 说明授权范围和功能分组。workspace 用 `@{action='workspace';reviewed=$true;base=$base}`。base 为整理区间之前的实际提交哈希，仅 history 需要。自动沿用本任务分支，不切换。其他研发任务明确指定分支时可用 `@{action='workspace';mode='write';branch=$branch;reviewed=$true}`。
2. 直接 dispatch 一名开发工程师。只传 job、role、note，不传文件或服务，自动独占主树。核对远端状态后用原生 Git 按范围整理，原内容、暂存及未跟踪改动保持不变。无需 build、verify、decide。禁止绕过派工绑定直接发消息。
3. 实际核实原回复和各批功能后，传 `@{action='review';job=$job;ref=$question;receipt=$reply;head=$newHead;confirmed=$true;completed=$true;reviewed=$true;note=$summary}`，由调度器比对版本并结单。中断按事实处理。确认 stage=done 后执行 finish 并仅回复原入口一次。

同一版本同类操作连续两次失败时终止盲重试，向负责人报告原因，条件确有变化后才附 correction。不得把入口消息、转派或旧设计审批作为当次人工审批。不得修改 projects.json 解决分支不一致。

### 关联复验快捷方式

Home 受理只出报告的复验，在 coord.cjs open 中传 workType=verify、mode=report、scopeReason、relation=linked、relatedItem、projectId。不要重开原卡。原协调聊天收到复验单后，init 的 criteria 用选中用例的稳定编号，沿用项目、受理号、原始消息 ID 和标题。先查业务变更影响、上次缺口和相邻回归，只有明确全验才选整个基准。不要自行扩大写权限。

已知原单和本轮运行版本时，在新卡 queued 阶段用一个动作。替换变量为本单真实值，先核对本机实际运行进程和产物，runtimeDigest 不可沿抄旧摘要。

```powershell
$action=@{action='retest';fromItem=$previous;reviewed=$true;job='qa1';candidate=$candidate;runtimeDigest=$digest;accountPool=$site;dataMode='create';copyFrom=$sourceName;note=$boundary}
$action | ConvertTo-Json -Depth 10 -Compress | node $rd act $item
```

该动作按已有授权依次完成 plan、workspace、build、verify 和独立派工。无须重建基础用例。无复制来源省略 copyFrom，需要测试从零创建时不要复用。仅查看选 read 并省略 copyFrom。禁止将原对象用于写入、启停、运行、发布或清理。出现异常仅查 next 补缺，不重复执行 retest。不同项目、环境或未验证的来源不用快捷方式，改走常规授权流程。

收到测试通知或恢复中断事项时，先看 next 的 health 和 decision。pending 表示待发送，unknown 表示发送结果未知，notified 表示原生接口已返回消息编号，delivered 表示收件记录已核实。以上状态仅代表交接进度，不能代替验收。已收到结果时只处理原回执，不重新派工。

若中断后 next 返回 pendingNotice，只能由指定岗位的原会话把其中 action、job、ref 传给 act，补发还未认领的通知。unknown 只核对原生收件证据，不能重发。测试已登记结果时，负责人可直接从原回执核实，无须等重复消息。

原测试岗完成 test-results 后，负责人用 next 核对 jobs 中的 receipt，逐项核对真实证据、候选、缺口和退出状态。确认原岗停止后提交 `@{action='report';candidate=$candidate;ref=$question;result=$outcome;reviewed=$true;confirmed=$true;note=$summary}`。系统复用已登记结果并串联 review、decide、finish，原消息回复入口一次。任何阻塞必须保留，不能标 PASS。仅报告任务允许 BLOCKED 或 FAIL 的报告交付，不代表产品通过。仍有未测、真实渠道不符或需要其他验证时走常规 review，补验缺项。普通研发任务不适用快捷结单。

### 独立测试派工与选测

首次交接、选测或出现操作缺口时按需查[岗位分工与短消息示例](blackbox.md)。

入口说明项目、业务目标、验收范围及禁止动作。纯测试与出报告用 mode=report，附 scopeReason。已知可用环境时，交付现有启动记录、产物和入口，复核后直接派 QA。需要实施岗先做核验时，须已进入 build。只把本轮目标发给岗位，context 已有的提交、环境、用例和账号不用抄一遍。网页操作含数据写入时按 create 或 write 区分。原生回复中 checkpoint 或阶段状态不算完成。登录任务 review 必须传 accountStatus，按已确认的实际退出结果填写。mode=report 且独立测试逐项回传、仅受渠道阻塞时，decide BLOCKED 保留阻塞项并允许 finish 完成交付。普通研发交付仍需复验。若误登记为 delivery，只有原生卡已关闭且明确仅报告、已核查同版本报告时才用 reconcile-report，传 reviewed=true、reportOnly=true、candidate、note。不得代替研发验收。

- 默认只验证直接变更和相邻回归。关联旧交付时，先看功能用例目录的稳定编号。引用同项目已有已登记用例，build 传 `fromItem=$originalItem;select=@{'LIST-06'='AC1';'LIST-07'='AC2'}`，值为本轮已登记的验收项，用当前事项替换示例。额外新增项仍用 cases。只选本次必测，不复制历史报告。原定义已变时按新定义设计，不能无意覆盖旧用例。
- 从明确的测试任务到报告只派测试岗一次，默认不附长历史。交付操作说明按“入口、已满足前置、非直观操作、可观察结果位置、不可测范围”提供。常规项省略。每个确切障碍询问对应岗位一次，同一轮连续追加在原回复上。需要环境排查且 QA 正持有独占资源时先核实进度和实际停止状态，避免双岗争用同一环境。
- 测试岗自己提交 test-plan，负责人无须照抄 steps 或重发。实测结束由 QA 按每个编号给出实际渠道、结果、证据与耗时。review 后以 reportFile 为准，若存在缺口，保留原结果且不得整体验收通过。每份报告单独反映实际执行的版本、范围和未覆盖项。

### 日常操作

#### 效率提示

仅在检查点、回执或查看进度时核实。开发或联调超过 15 分钟无进展更新时提示核查。一次开发派工中，同一构建参数或测试范围至少 3 次、每次至少 20 秒且合计至少 120 秒时提示复盘。输出重定向和日志过滤不重复计作新测试范围。提醒不代表无效工作。先看中间变更、失败原因和必跑门禁，不自动中断或发送新消息。

#### 编码到独立验收

1. 用已有 cases 决定主路径。页面优先，纯接口由后端负责。需要明确时 build 附 integration=ui 或 api。无运行入口的代码检查可用 integration=source 并注明 sourceReason，不得降低已约定的页面或接口验收。小改按既有 self 处理。纯测试从 verify 或 retest 进入。
2. 架构回执有 navigation 时随 review 登记。涉及公共逻辑，dispatch 附 sharedLogic=true。开发中才发现则在 review 传 sharedLogic=true 及原岗 regression，按 [开发交接](delivery.md) 逐项保留结果。仅传本次差异、usage、已就绪的 services 和实际证据。核实岗位停止后 release，不让工程师在线等另一个岗位。
3. 依赖图有开发项待交付时先完成，缺证据定点补问。核对最终提交、服务就绪及权限，执行下表的 joint。开发阶段持有文件的派工要先结束。服务缺失就让原岗或实施岗按授权恢复，联调不能兼任修改。测试数据和登录规则与独立验收相同，使用各自的隔离对象和本轮账号。
4. 联调回执中的 completed=true 表示本轮操作已结束。PASS 需要本次 ref 的前后观测与实际结果。FAIL 交故障所在原岗修复，BLOCKED 先处理运行条件。按原会话处理，附变化说明 correction，使用新 job 定向重验。连续同因无进展两次，汇总证据与待决条件给负责人，停止原样重试。确认是技术中断按原 job 接管。只有有效联调通过才 verify，QA 独立实测。不得拿开发 evidence 填 results。
5. next 的 devCheck 是派工建议，lastSmoke.current 表示联调证据仍匹配。服务更新、提交或工作树变化要复核。若仅做源码检查、原型、纯测试、单岗自测，不为填字段增派岗位。

复杂业务在 review 时转入原开发岗的 usage 操作说明，原样保留可核实操作信息。测试员从 context.usage 获取，不追加技术材料或抄送自测结论。无提示不拦截派工，原作者不可用时依据现有业务设计。只有实际操作遇到项目特有规则缺口才向原岗定点补问。收到阶段反馈或 progressHint 时先核实最新进展，缺少检查点不能证明卡死，不自动重建、重派或释放资源。

开发回执示例可附 `usage=$receivedUsage`。例如“打开示例列表，切换分类后点击保存视图。刷新后再次打开该视图，检查分类和结果条数。”仅在本版本规则核实后使用。

| 目的 | $action 示例或参数 |
|---|---|
| 指南变化 | 无在途并核实变化后用 @{action='guides';reviewed=$true;note=$changes} |
| 中断核实 | @{action='checked';job=$job;ref=$original;completed=$false;note=$observed}，完成副作用核查后使用 |
| 计划并同步已受理的原卡 | @{action='plan';note='验证订单录入后可回查'} |
| 主工作区 | @{action='workspace';mode='write'}。只查在线页面用 runtime，纯源码核验用 read |
| 实施 | @{action='build';note='实现登记';cases=@{C1=@{ac='登记';via='ui';action='新增一条并刷新';expect='列表保留一条相同记录'}}} |
| 派工 | @{action='dispatch';job='ui1';role='前端工程师';note='实现登记并在本岗分批提交';resources=@('file:'+ $absolutePath)} |
| 核查服务 | @{action='dispatch';job='health1';role='实施运维工程师';environmentMode='read';note='仅核实已运行服务，按组件回传 services，禁止更新'}。不传 resources 或 dataMode。实际更新使用 exclusive，后端 Maven 加 buildTool='maven'，仅在本机开发工作区做构建。 |
| 处理终态回执 | @{action='review';job='health1';ref=$original;confirmed=$true;completed=$true;note='服务已就绪';services=$received}。原岗自测还需 evidence，账号操作还需 accountStatus。 |
| 原岗联调 | `@{action='joint';job='link1';dataMode='create';accountPool=$site}`。仅查看省略 dataMode，不需登录省略 accountPool。自动选岗、沿用聊天、独占本地环境，无文件写入权。 |
| 联调回执 | `@{action='review';job='link1';ref=$original;confirmed=$true;completed=$true;smokeStatus=$status;evidence=$actual;note=$summary}`。如使用账号，附 accountStatus。 |
| 形成候选 | @{action='verify';candidate=$uniqueVersion;validation='runtime';note='已完成联调'}。仅 runtime 工作区另带 runtimeDigest，取实际被测版本 SHA256。纯源码或文档用 source |
| 独立新建及验证 | `@{action='dispatch';role='测试工程师';job='qa1';dataMode='create';accountPool=$site;note='仅新建隔离数据并验收'}`。独立运行验收若只需新建测试数据及操作本轮自建对象，负责人直接用 dataMode=create，系统自动申请环境独占并分配 testData.prefix 和数据资源。无需手填 dataScope、编造 ID 或向用户询问技术标识。需要登录仍传 accountPool。涉及已有对象时改用 dataMode=write、environmentMode=exclusive 并登记真实 data:服务/对象ID。只读验证不申请写入。 |
| 派独立验收 | @{action='dispatch';job='qa1';role='测试工程师';environmentMode='exclusive';note='按 context.cases 先验主路径，再验边界，附 results'}。涉及账号或写数据按 resource-manager 登记。 |
| 测试回执 | @{action='review';job='qa1';ref=$original;confirmed=$true;completed=$true;note='已交实测';results=$received} |
| 验收裁决 | @{action='decide';candidate=$candidate;reviewed=$true;result='PASS';evidence=$summary}。缺不同维度时附 observations，共同影响附 jointEvidence。失败传 result='FAIL'、failed 数组、note 和已知 owner、cause。环境阻断用 BLOCKED 与 note。 |
| 原卡结单和同步 | @{action='finish';note=$summary}。仅在 done 后，按原 requestRef 原生 reply 给入口一次。 |
| 审批或变更 | approve 对应 review 事件，change 对应 change 事件，保留原审批语义。审批答复、恢复和远程操作见原专项规则。 |

dispatch 已含 reserve、发送 question、attach 和打开岗位标签。job 每轮唯一。queued 时等资源通知。delivery.pending 时绝不重发，按 subject 和原消息核实，若确已送达且未绑定，仅用 @{action='attach';job=$job;ref=$original;chat=$chatId} 补登记。真实投递结果不明时留在原任务核查。

review 前核实原回执、岗位已交付并停止操作。进展不是结束。completed 表示此次交付真实发生，包括发现缺陷，不等于验收通过。保留真实失败，确认中断用 completed=false，再按 checked 处理。发布权限不随回执传递。

独立验收须先 verify 再派测试。首次只读核查如错填渠道，verify 可附 channels（纯 result 项的用例编号映射到 ops 或 manual）和 channelReason，不改目标或预期。用例渠道为 ui、api、data、ops、manual、source、mock。服务状态核验用 ops，浏览器操作用 ui。仅同一候选、岗位和相同运行观测允许补验保留前次合格项。提交 BLOCKED 也要附 evidence。
 
cases 用稳定编号关联 criteria，每项至少覆盖一条业务路径。普通交付在 plan 或 build 给出。按 quality-gate 的业务说明确定粒度。独立复验不复用旧版本的结果。单岗 self 的 results 在原开发回执登记，必须配合原有实测前后观测。原型和设计审批不额外增加测试。仅验证场景照样按真实入口和范围核验，不扩大为开发或部署。

### 变更后继续独立验收

用 `node $rd next $item` 查看 `caseIssue`。变更渠道或验收项时，让 `change` 同时携带 `affected` 和按原编号组织的 `cases`。未受影响的定义会保留。待审期间以审批材料为准，核准后再继续。只读首轮核查以外不要用 `channels` 修改已冻结的定义。

独立运行验收必须覆盖全部验收项。仅当页面操作或接口确实可观测时才选择相应渠道。仅有模拟或源码证据时应说明缺口，不能把模拟结果当成实测。开发联调不替代独立验收。原生事项暂停时先核实用户决定，再由原负责人恢复原卡。

### 已冻结候选的补验

- 按测试回执逐项区分产品失败、方法缺失、账号与环境条件。只把有实际 FAIL 的验收项送开发返工，未测和条件阻塞保留原状。没有失败时先补齐条件，不消耗返工次数。缺操作方法时请原开发岗提供最短业务路径、输入与预期可见结果，不能用组件测试代替缺失的端到端证据。
- 原单已 BLOCKED 且用户已要求继续时，核对并恢复原生卡进行中，原协调会话用 act resume，按 next.followup.pending 派原测试岗。沿用相同候选、环境和原计划。若代码、产物或运行基线变更，重新核实候选。明确要完整重测时 dispatch 传 fullRetest=true。不复用其他候选的通过项。
- 条件齐备就在原单补验。跨身份测试按同站点 accountPool 和 accountCount=2 成对领取已登记的测试身份，分别正常登录、分别注销，任一退出未确认就按 unknown 回执。仅使用本轮获分配身份和独立测试对象。不得在原始输出、命令或报告暴露凭据。
- 本地重启验证由负责人确认服务归属、原启动参数、同一产物、环境独占与恢复方案，指定重启用例编号 restartCase，并传 environmentMode=exclusive。最后执行重启项。仅本机当前项目服务可按用户已有授权操作，操作前排除其他任务占用。远程服务、Jenkins、K8s 更新仍须先明确获准。

### 验收期间的本机重启交接

只在用例明确涉及重启时指定 restartCase。测试岗在原任务使用 checkpoint 上报 restartReady=true，原环境、账号和测试现场继续归测试岗独占，同时直接通知原负责人。负责人核实服务归属和操作边界后，根据服务情况自行决定由实施运维工程师或熟悉该服务的原开发岗处理。不要等外部 Codex 会话，不让测试岗自行杀进程。

通过 act dispatch 指定 role、新 job、restartFor（原测试 job 名）、environmentMode=exclusive 和 note。执行人只在已分配的本机环境按 context.localRestart 执行，不申请新账户、构建、项目文件或其他环境。核实同一产物、原启动方式、服务进程和业务就绪情况，回传 services。负责人用 act review 核实执行人原回执，成功会自动向原测试子会话发续验消息。核对 continuation，投递不明先核实原消息，只补缺失通知。失败说明具体原因，不重复重启。测试岗使用原 ref 完成后测及终态回执。远程服务更新仍需用户明确授权。
