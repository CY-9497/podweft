# 本机调度命令

受理起点、已有材料引用、按岗派工范围和逐项验收字段见[路由与验收速查](flow.md)。沿用现有命令，不为这些字段增加单独的派工或确认。

项目类事件见 [交付与环境](delivery.md)，协调操作在负责人的实际会话中执行。岗位用 context、checkpoint 和 observe，已授权的前后端开发子会话另可用 commit 专用入口。项目单先 plan，再 workspace；有依赖时先 depend。实测前冻结被测内容与预期，单岗位流程在原派工内做前后观测，再登记候选。

先按 [会话路由](routing.md) 确定当前职责。新单用 coord.cjs init，以下手动 new 仅说明底层字段供历史兼容。rd.cjs routes 汇总各单、未绑定受理号、空闲后可续派项。协调者负责写入，执行者回报证据。路由单 apply 用本机 Orca 核对 self，会在有新的跨单可用资源时定向通知，不定时调用模型。Windows PowerShell 用以下方式传入 JSON，避免 shell 改写引号。岗位命令需要 Node.js 22.16 或更高版本。

```powershell
$rd = "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs"
$OutputEncoding = [Text.UTF8Encoding]::new($false)
node $rd list
$e = @{op="new";event="item-$n-new";item=[int]$n;project=$project;title=$title;criteria=@("AC1","AC2");priority="P2"}
$e | ConvertTo-Json -Compress -Depth 6 | node $rd apply -
node $rd show $n
```

$n 用已读取的原生事项编号，验收编号的具体条件写进原生 done-means。传入短项目名、摘要及稳定资源标识，勿存凭证、原始日志和个人数据。目录 ~/.orca-rd 保存本机状态。仅调度脚本的自测使用 --sandbox 加同一个独立临时目录，真实专项验收沿用本机台账。所有指令都应检查退出码与输出。脚本返回的 board 是需要同步的建议，原生写入由卡片所属会话使用 progress-report 完成。

每个事件都带 op、item 和唯一 event。同一次操作重试使用原事件及完全相同字段，超时先读回。除 new 外带本地 show 返回的 rev 和 version。先核实回执的 item、Run、版本、候选构建和任务匹配，不能给迟到结果简单换上新的 rev。并发写冲突重读再判断。history N 查看事件，pending 看未核对项。只读汇报用 list。默认只用 Orca 原生事项，用户明确要求导出本地 HTML 时才执行 board。

| op | 额外字段和条件 |
|---|---|
| new | 新路由登记 coordinatorChat、intakeId，入口分流的另带 parentChat、requestRef。project、title、criteria 字符串数组、priority P0 至 P3，进入 queued。mode 默认 delivery，明确仅报告时才能用 report 并附 scopeReason |
| depend | items 为前置需求编号数组，重新核实后才可更新，拒绝循环依赖 |
| append | 合办追加使用 projectId、risk=low、criteria 数组和 note。开发中已核实无影响传 compatible=true，明确顺延传 defer=true。placement 为 current 或 next。自动按原生版本更新本卡完成条件和评论。cardNotice 时先读卡，只补缺，不重发事件 |
| workspace | 纯线上或浏览器配置和验证用 mode=runtime，只读源码用 read，代码变更用 write。runtime 只绑定主目录。改为源码任务要另核实授权，提供 reviewed=true 和 note。主树冲突默认排队。仅两大需求需并发修改并分别验证时用 parallel=true 和 note |
| guides | reviewed=true、note，核实团队或项目指南变动后更新 |
| commit | 仅前后端原岗在 build 或 fix 使用 rd.cjs commit <ref>，传单批 files 和中文 message，见 delivery.md。不要用 apply 提交代码 |
| adopt | 已核实快进的本单提交，用 previous、head、reviewed=true 登记 |
| integrate | 临时工作树验收后进入个人分支集成，成功自动生成回归候选 |
| reconcile-branch | 临时树合并冲突后回 build，在本单工作树内解决冲突再验收 |
| cleanup | 完成或取消并 sync 时自动核实。未完成回收时原协调者核实无占用后传 confirmed=true，仅回收安全临时树和分支 |
| observe | job、ref、point=before 或 after、runtime。执行者优先用专用入口，普通验收在 test 记录，单岗位在 build 或 fix 记录 |
| bind | run 为 Orca 实际 Run ID，每个需求唯一 |
| plan / build | note 说明范围、风险依据和下一步。按 queued → plan → workspace → build 执行。低风险单岗 build 传 verification=runtime-edit 或 self、risk=low、validation=runtime 或 source，self 另传 role。默认 independent |
| priority | priority，调整排序，不强制抢占 |
| note | note、可选 owner，更新下一步，不释放资源 |
| reserve | job 为本轮任务编号、role、resources 非空字符串数组、note。在 plan、build、diagnose、fix 或 test 先登记再派工，裁决阶段只由负责人处理。有专用池时传 accountPool。必须已 bind。路由单满员或资源冲突进入 slotWait，需账号则进入 accountWait。queued 不派工。wake 只在资源新就绪时通知其他协调会话，不可替它 reserve。路由单省略 chat 自动选本单该角色原聊天或 new。按返回的 route 给真实岗位发 question。仅受监督辅助任务用 role=Worker 和 parentRef=本单在途岗位消息 ID，另派独立子步骤。聊天失效则确认旧派工停止，传 chat=new 和 replacementReason |
| attach | job、ref 为回执中真实的 dispatch 或消息标识。定向 Bot 首派标题以 #事项数字 开头，如「#4 · 查询 · 测试工程师」。另传 chat 为已核对的目标聊天 UUID，成功后保留在 chats 供复验。不要用聊天 ID 代替 ref。登记后脚本尝试在岗位 Bot 打开聊天标签，不抢焦点。仅已关联岗位的辅助 Worker 省略 chat，填 ref=dispatchId 和 taskId=本次原生任务标识，以便核对异常事件 |
| escalation | 负责人收到原生异常回执后，event 取原消息 ID，另带 run、job、taskId、ref=dispatchId、stopReason。只写标识和原因，不传原始输出，按 task-recovery 核实 inspect 列出的 Worker。原先没有登记 taskId 的旧派工直接只读核实，不补造历史 |
| release | job、ref、confirmed 为布尔真、note 说明停止证据。若确证尚未发出，ref 用空字符串。执行中不能先释放。核对本次实际成果或实测结论后加 completed=true，只有安全停止、未发、未完成或结果不明时用 false（默认）。涉及账号附 accountStatus。单岗实测 completed=true 必须附 evidence 简明依据 |
| candidate | candidate 为新构建唯一标识。build 或 fix 进入 test。原岗实测复用本次回执，返回 awaiting=verdict。普通验收派测试工程师。runtime 工作区附 runtimeDigest。版本变动必须复验 |
| verdict | candidate、result、evidence 脱敏证据。项目单 PASS 需核实被测提交和验收类型对应的证据，临时树会进入待集成。PASS 传完整 passed 数组。独立验收传 independent=true。单岗需 independent=false、reviewed=true。FAIL 给 failed 编号数组、note，已定位附稳定 cause 和主修 owner，runtime-edit 归原测试工程师，归属未明自动进入 diagnose。BLOCKED 给 note。明确 report 模式的 FAIL 需保留失败项并注明产品未通过 |
| route | diagnose 中由架构师只读定位，收到定位结论后传 cause、owner、note。根因明确才进入返工或裁决 |
| reassign | fix 换主修岗位传 owner，test 重新核实独立验收传 tester=测试工程师。note 记录原因。原派工先停并释放。新聊天 reserve 用 chat=new 和 replacementReason，旧证据失效，不增加轮次 |
| ruling | 同一验收项或同一根因再次失败，awaiting=ruling，由本单负责人核对 testRef 和 evidence，传 reviewed=true、note 写依据和处理方案、owner 指定主修人，无需另派。三轮耗尽停下，经实际用户批准新方案后可再试一次 |
| independent | 单岗发现范围扩大、证据不足或需独立复验，先安全释放，在 build、fix 或 test 带 note 停用自测证据并交独立测试。配置返工阶段转为代码需求须先核实授权和 owner |
| paused / blocked / decision | note 为原因、恢复条件和责任人，必须先核实执行者已退出或安全暂停并释放 |
| resume | note 为恢复核实结果，回到原阶段，核对 dispatch、awaiting、ready 和在途后继续 |
| revise | 仅限未审批初期修正，项目带 impact、完整 criteria 和 note，不用于清空返工 |
| review | 按 approval-manager 传 step、artifact、note。原卡待确认，按本次 approval.id 等待 |
| answer | 原协调者核实真实用户答复，带 request、replyRef、verified=true、choice 与 note。核对卡面后 sync |
| change | 当前版本增量。传 origin、criteria、affected、impact、note、artifact。在途 deferred 时先核实执行，到安全点合并重提。保留原进度与计数 |
| repair-review | 三轮返工用尽后以 artifact、note 说明替代方案。批准后仅开放一次 ruling |
| cancel / reopen | note，取消须用户明确要求。仅已完成事项可以重开，保留历史。由报告改为修复时带 mode=delivery 和 scopeReason，写明用户的新指示。已取消单按用户授权另建关联单 |
| release | 对应 act review。通用团队当前执行节点已交审核单但内容被打回时，传原 job、ref、receipt、confirmed=true、completed=true、reviewed=true、result="FAIL" 和 note。通过可传 PASS 或省略 result。必须核实本次原岗回复。打回保留 workflow.failure，不完成该节点，不产生 check-stop。仅实际中断使用 completed=false |
| checked | show 有 checkStop 时由负责人逐项核实，传 job、原 ref、note 记录实际副作用及后续可安全操作的范围。只在非暂停、非阻塞状态下找回同一派工、同一版本的完整交付证据时可加 completed=true，单岗补记附 evidence，须有原回执前后观测。仅核实停止不要填 true。随后按状态 resume 或仅补做未完成工作 |
| checkpoint | 执行角色优先用下文的专用命令，只有在途 ref 可写当前任务。检查点不变更主卡 rev，不影响其他人的派工回执 |
| unqueue | job、note，仅撤销对应的执行名额、资源或账号排队意向，不释放在途资源 |
| sync | 核对原生事项与本地摘要相符后直接提交。已绑定的协调会话会自动读取本卡，免全量刷新，带原生 nativeVersion、本地 rev 和 version，不改变业务阶段 |

apply 和 show N 按当前阶段给出下一步。dispatch 是待执行指示，核对真实状态后负责人当轮派工并 attach。仅收到 dispatch 才派工。awaiting 指已有证据，核实后做对应的 route、ruling、candidate 或 verdict，不重复派工。check-stop 先核实中断原因与副作用，执行范围仍有效且可安全继续才重新派工。中断、重复事件或写入超时先查 show 与 history。仅查询进度不派工。

工程师、定位者、测试者的结果须与本轮角色及原消息相符。负责人依据本轮证据裁决。release 用 confirmed=true 确认安全停止，用 completed=true 表示已核实该岗位的实际交付。测试实测发现失败也属于完成实测，随后以 verdict FAIL 记录具体结果。环境阻塞用 BLOCKED，恢复后重验。测试回执 testRef 随候选版本、阻塞、改派失效。缺本轮实测证据不得 PASS 或 FAIL。交付模式按照修复、复验、裁决继续，限定报告模式保留失败证据和产品未通过说明。

示例中 42 是演示编号。使用真实事件号、版本和角色对应的 chats 值替换示例，复验优先核对并复用可用的原测试聊天，失效时按上方方式交接。首派时 chat 填 new，原派工释放前禁止重复预留同一事项的同一角色聊天。Orca 内置浏览器按页面和 Profile 隔离。释放前核实本次临时资源已回收，异常时保留归属线索。

```json
{"op":"reserve","event":"42-v1-qa2-reserve","item":42,"rev":12,"version":1,"job":"qa2","role":"测试工程师","chat":"<原测试聊天 UUID>","resources":["service-read:host1/8080"],"accountPool":"sso/dev/team/reader/shared","note":"复验 AC2 和相邻用例"}
```

## 检查点、异常回执和会话接管

- 执行者按 context-manager 通过标准输入提交 done、next、sideEffects，可带 evidence，各不超过 400 字，用 `rd.cjs checkpoint <本次原始派工消息ID>`。检查点用于进展。独立运行验收的测试岗在实测前另用 test-plan 登记本轮用例。执行者不操作主卡或任何协调事件。自动保留登记、派工引用、最近进展和停止结果。
- 负责人用 `rd.cjs handover N` 看阶段、目标和现场，`rd.cjs show N` 查聊天、派工和版本，必要时查 history。技术故障处理按 task-recovery。confirmed 只用于已经确认停止的派工。
- checked 可选 recover，允许 chat-unavailable、process-exited、context-full 或 transport-restored。note 记录确定的实际结果和接手条件，核实不了保留 checkStop。不能同 completed=true 同用。重派使用 dispatch.job、role、resources、accountPool，保留 environmentMode、dataMode 和 buildTool。旧记录缺字段时先查原 reserve。定向 Bot 原聊天失效时用 new。辅助 Worker 保持 parentRef 并省略 chat，核实原 Task 和最新 Dispatch，重试时 attach 仍须用原 taskId 和新的 ref。派发给接手者时交接 checkpoint 和 verified，核对授权和最新版本。中断的运行验收重新登记前后观测。技术故障连续接管两次后仍失败转 decision，用户明确决定继续时 resume 另填 userDecision。不得通过换号或改名重试。
- 以原生回执为准。收到 escalation 时对照 show 和原生 Run，确认一致才登记。awaiting=inspect-worker 只要求核实执行状态，不触发重复派工、回收或返工。在途 Worker 新检查点会清除已处理的提示。原定时巡视保持关闭。

## 专用测试账号池

本机配置文件为 `~/.orca-rd/account-pools.json`，UTF-8。当前网址分组共用顶层 authDomain。一个网站对应一个 pools 键，使用 http 或 https 的完整根地址。每条登录记录沿用本机的“账号/密码”格式，仅在第一个斜杠处分割。用户只需维护本机文件。禁止打印或复制原文件、明文、凭据和登录态。以 `rd.cjs accounts` 查看去掉登录资料后的站点和代号。不要把 HTTP 和 HTTPS、不同主机或端口当作同一站点，即使账号同名。仅可在已经授权且角色、租户、数据范围相符的站点使用。此文件以明文保存，禁止入库或传入任务。

网址模式 reserve 将 accountPool 设为相应站点根地址，执行者按 resource-manager 核对当前 ref 与已分配账号，在内存解析对应站点的一条记录，通过 Orca 原生 fill --value-stdin 输入。统一认证域只用于防止同身份并发，禁止跨站点转用登录资料。更改认证域或账号前核实占用和隔离状态。私有测试数据需固定已授权的同一身份，无法确认时先核实。以下旧版代号模式保持兼容，仅供未使用网址分组的项目。

```json
{"pools":{"sso/dev/team/reader/shared":["read-a","read-b"],"sso/dev/team/editor/private-a":["edit-a"]}}
```

池键依次为认证域、环境、租户、角色、数据范围。仅小写字母、数字、短横线、下划线、点，首字符为字母或数字。一个认证域内同一身份永远使用同一代号，即使出现在多个池，不能改名绕过占用。仅在同一账号能访问的范围登记。专用池成员不另用手填 account 键。独占客户样本或账户私有数据使用单成员池。旧代号模式通过项目既有授权流程登录。两种模式均不得向事件、聊天、脚本或回执写入登录资料。

1. `node $rd accounts` 查看 free、busy、verify、排队和 ready。free 只说明本机可分配。需要池时 reserve 传 `"accountPool":"sso/dev/team/reader/shared"`，resources 仍声明服务、数据和目录，不手填账号。账号和资源在同一事务分配。返回 account 时执行原派工，运行器向脚本传入该代号。queued=true 时没有预留成功，不发消息。不同项目的无登录任务无需配置池。
2. 结束时 release 传 accountStatus，确认本次正常登出为 logged-out，确认没用过为 unused，平台已在线且确认没有发起业务动作为 online，其余不确定为 unknown。已发出却缺少账号回执按 unknown。online 或 unknown 只释放执行名额，账号隔离待核实。online 自动登记原池排队，unknown 必须先核实业务动作。
3. 每次资源释放、核实和协调者唤醒时核对 ready，按优先级读取 show、history 和原任务，复用原 job、角色、池和必要资源，以新事件号重新 reserve。ready 只表示具备重查条件，不是资源已锁定。不要自动重放不确定写操作。取消等待用 unqueue，原单取消自动撤销等待。无后台轮询，由真实消息或执行回执唤醒。
4. 只有经授权核实该专用身份已离线后才执行下方命令。account 和 event 取 accounts 对应代号和 hold.event，过期确认会被拒绝。禁止挤下其他会话、导出登录态或轮换试密。

```powershell
@{account=$account;event=$holdEvent;confirmedOffline=$true} | ConvertTo-Json -Compress | node $rd account-clear
```

本机 SQLite 只约束遵守流程的团队执行者。多台机器需使用独立账号集合或统一租约服务，不共享 SQLite 文件。

## 交付与环境

- new 或 open / init 可带 topic、environment、relatedItem、independentRequired。项目默认入口只适用于没指定其他环境的场景。用 rd.cjs environment 接收 projectId 和可选 entry、environment、system。共享中间件和运维入口按 environment-diagnosis 核实。本机环境配置见 ~/.orca-rd/environments.json。管理站点和账号池引用分开，配置中不放登录资料。
- 纯设计复核按 flow.md。原有 build、candidate、verdict 继续适用。verdict 的 deliverySummary 为可选对象，支持 summary、module、implementation、decisions、risks、nextSteps 等脱敏短句，files 为仓库相对路径数组。提交、环境、交付结果和用例观察从本轮提取。关闭前优先记清后续能用的证据和已知限制，不能只写“参考聊天”。
- rd.cjs deliveries N 查看历史，rd.cjs related 按 projectId、title 或 topic 查询。旧版交付记录不可覆盖，重新提交新的范围走原单下一版本。历史记录不证明部署现状，也不授予操作权限。

## 远程更新、任务依赖与命令异常

- 只读查询使用 environment。Jenkins 和 K8s 写操作须先询问用户，在原卡走 [ops-review → answer → ops-take → ops-result](operations.md)。放弃未取用许可用 ops-drop。没有当前取用响应时禁止执行，不自动发布或重试。
- 一般跨岗实施用可选的[依赖建议](flow.md)，graph 事件只影响任务建议。命令异常按 [Windows 执行约定](windows.md)或 [macOS 执行约定](macos.md)处理。
