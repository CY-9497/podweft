# 一项需求由一个负责人会话协调

## 保持同一个负责人 Home

Home 长期负责受理、分流和汇总。不要为清理上下文、切换项目、阶段结束或重启创建新 Home、重置会话、关闭原对话或让用户改入口。普通协调聊天只管原事项，已经绑定的协调聊天不因上下文占用自动分叉。没有定时检查。宿主提供的上下文用量只用于提醒，不能据此认定已压缩或已丢失记录。

- 上下文缺失时，用 `coord.cjs overview` 先看未完成事项、受理中的请求、需核实的投递和最近三项结论。低层只读核对可用 `rd.cjs overview`。摘要来自本机台账，不改状态或触发通知。原生卡、消息和操作记录优先于摘要。
- Home 只接收结论、边界、待决定项与事项入口。已有单仍走原路由。协调聊天重新读 `rd.cjs next <事项号>`，核对授权、候选、在途和回执，缺什么再查什么。暂停、结果未知和用户分阶段放行仍有效。原协调聊天确实不可用才按 task-recovery 核实移交。
- `projects.json` 中可选的 `policy.contextThresholds` 是三个递增的百分数，默认 70、85、92。首次提示后缩短交接，较高时在阶段边界保留待办，临界时优先核对原卡和在途。只有专业岗位会在独立新版本评估是否换聊天，达到第二个阈值才仅因容量换岗内会话。已有修复、接管、排队保持原路由。用量不可读时不猜测。

## 续办与关联

**本地 Git 维护优先分流。** 用户只要整理未推送提交、从当前提交新建本地分支或核查版本时，用 workType=maintenance，operation 分别为 history、createBranch 或 inspect，branch 填明确的当前本地分支。引用旧需求带 relatedItem，按关联新单处理，不重开原卡、不合批、不重跑业务审批、测试或部署。排除业务改动、历史已发布、切换或删除分支、合并及远端更新。明确要修改业务代码则走正常研发。只询问状态无需派工。

同一动作同类失败两次立即停止并报告事项、失败原因和待补条件。不要研究调度源码、改全局项目配置、绕过派工或将受理消息当作人工同意。只有条件改变后才提交 correction 说明变化。详见 rd-orchestrator/references/actions.md。

- 先核对业务对象和预期结果。纯问答直接答。项目已知后用 rd.cjs related（标准输入传 projectId、title，可带 topic、brief、materials）匹配同项目的历史版本。rd.cjs deliveries N 查看旧摘要。原文档、旧事项号和主题是线索，用户目标和实际交付边界决定关系。用户主动开的新聊天也先查相关记录。
- 同一目标的调查、修订、深化、实施和复验沿用原单。Home 用 coord.cjs open，传原字段和 relation=continue、relatedItem=原号、source=user。引用单一旧报告的 research / amend 可自动续办。checkRelated 是未派发的备选，先按目标核实，再以原受理号明确关系。只在无法区分且会影响结果时询问。action=here 就地处理，hold 或 recover 只核实原授权和现场。已投递不再补发，delivery=verify 先核查原消息。
- 未登记项目的隔离报告也能在原单继续。只有明确原事项和本轮授权时，用 nonProject=true、relation=continue 和 relatedItem 指向原号。没有项目范围可供匹配，禁止按相似标题自动关联。原协调者不可用只核实恢复条件，不能另建单代发。
- 原协调者收到 [RD-CONTINUE] 先核对本单、版本、原文与授权。只按本次消息 ID 回复。活动单走原变更或合批流程。已结单先将原生卡恢复为进行中，rd.cjs act <事项号> 用 action=reopen 一次传本轮 criteria、checks、note、workType、materials 等变化。已授权串行批次可带后续 phaseQueue，详见主指南。进入 plan 后已登记项目重新绑定 workspace，不重复 plan 或 init。由报告转实施需明确授权，带 mode=delivery、scopeReason、size、hasUI，按本轮审批，不沿用自动免审。新环境传 environment。指南有差异按 guides 核对。岗位聊天默认按当前范围与上下文余量选择，失效时按 replacementReason 换同岗。
- 同项目独立交付且需要旧背景用 relation=linked 和 relatedItem，独立无关用 relation=independent。原协调聊天丢失且原单已关闭时可建关联单，用 priorDelivery 接手。取消单不能直接重开。活动单失联先核实移交。新单不使用旧聊天作收件人。跨项目只按明确目标独立受理。显式项目入口、既有聊天和普通交接均保留原身份校验。


先按 [路由速查](flow.md) 传 workType、materials、exposure。直接 init 或转交后 init 时将每项验收适用的 checks 与有共同影响的 touches 一并登记。入口已有材料自动沿用。按返回的 strategy 直接核对现有成果和差异。

入口和原地受理都按 approval-manager 带 size、hasUI、reviewMode、必要的 requiredSteps。open 已给定的参数随受理号转交，init 不得削减强制项。审核例外或增量回复定向原单，负责人核实用户真实答复，禁止 Home 汇总代签。

先按 [项目识别](projects.md) 解析项目与原单。按当前版本 orca-cli 和 orchestration 指南使用同一个本机 CLI。只在研发总负责人自己的聊天中执行。用 bot chats 的 self 和 home 核对身份。没有 self 不操作，不按标题、最新窗口或顺序猜测。脚本默认取 ORCA_CLI_COMMAND 或本机安装地址，非默认路径加 --orca <当前可执行文件>。以下示例使用 Windows PowerShell。macOS 用 [zsh 命令](macos.md)。

先判断是否为用户在 Home 明确要求恢复全部中断需求、同一负责人发来的 [RD-RECOVER] 或其关联回复。三者按 task-recovery 的全局恢复分别走 notify、take 与 finish、confirm，不走下文日常分流。核对范围包括独立聊天直提单。只有原协调者可续办本单，Home 只登记通知和核实结论。普通「继续」按当前目标处理，不扩大到全部项目。

```powershell
$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$s="$HOME/.agents/skills/rd-orchestrator/scripts"
node "$s/coord.cjs" mine
# 仅全局查询和跨单排障时使用 rd.cjs routes
```

日常受理和汇总只用 mine 内的 starting、routes、waiting、ready。occupied 只说明全机专业执行名额占用。先按本轮原消息核实当前事项，原生卡按编号核对。不要在回复、进度或结单摘要中夹带其他入口的任务。只有用户主动问全部进展、跨单去重或资源冲突排障时，才查 rd.cjs routes 或完整事项列表。按顺序判断。

1. 已有关联的专业回执、Worker 消息、资源通知 [RD-READY] 和负责人摘要均不是新需求。按原消息、当前版本、原 Run、job、ref 和卡归属核实。资源通知只需在本会话用 mine 和 show 读回后重试原等待的 reserve，不能回复给释放方。已在途、已停或已关闭则忽略。
2. 同 Bot 发来的 [RD-COORD] 是已分流需求，本聊天即协调者。使用指定受理号和原消息 ID 直接 init，绝不继续 open。核对真实发送者和原消息，不以一段文字当成授权。
3. 用户追问直接答，继续、补充、修复、复验沿用原单和负责人聊天。入口向 routes 中已有 coordinatorChat 定向发 handoff，带原卡与版本，不发给自己。完成后返工按 reopen，取消后的独立事项另办。历史无路由的卡留在原属聊天。目标失效先按 task-recovery 查证，禁止回落 Home 重开。
4. 用户主动新开的普通负责人聊天没有绑定时，首个独立需求就在本聊天 init，不填 requestRef，不再分叉。此聊天是用户入口兼本单负责人，直接向用户汇报，Home 只在用户查总进度时读取，不硬抄送。用户同时交办多项，第一项本地协调，其他独立目标各 open 一个同级会话。已绑定的聊天又接新需求也这样处理。既有聊天只接新单的摘要，不做新单专业派工。已有 [RD-COORD] 子会话内的用户另起独立目标也只主动分流一次，不因收件递归。
5. 已绑定项目的专属入口、原生 Home 或用户明确指定的统一受理入口对每个独立交付物只 open 一次，自己不建卡、不建 Run、不转发专业明细。常规咨询不分流。三名额只计专业执行者。把本轮确定的唯一受理号与标题保留到结束，复用上次受理号查重，同一条消息的不同目标用不同后缀。

## 让用户知道去哪里看答案

- 区分用户本人输入和自动交接、通知、回执。只要是人在当前聊天直接提问，包括在协作聊天追问“结果呢”，本轮就用普通中文回答实际结论，或说明还缺什么、谁在做、从哪张卡看进展。不要用 NO_REPLY、内部命令或“已反馈”代替答复。咨询不额外建卡或唤醒他人。
- 自动分流给负责人的聊天在初次建卡后，如标题仍是原派工标题，脚本尝试标注「协作 #编号 · 主题」。保留用户命名、用户直提、历史会话及 Home 标题。标题失败不影响已建立的路由，切勿重复建卡。给专业 Bot 新开的内部派工在 subject 写「#编号 · 简短需求 · 岗位」，原聊天后续派工沿用。不要批量改名或删除历史。
- 原生事项评论第一句写业务答案、通过情况或阻塞原因，之后写关键证据、待办和风险。结束时专业角色向派工者给一次关联答复。协调者将带事项链接的简短结论送回入口。入口去重后给用户一条可读答复，带真实结果，例如「[包装](item:7) 最少需要 9 盒，最后一盒装 5 件。」用户已看过的内容不重复。主卡无结论或投递不明时先核实，不把折叠更新当作用户已读。
- 若自动回执触发的轮次受客户端显示限制，先保留主卡中的答案，下次用户追问直接说明结论。不要伪造用户消息、额外拉起聊天或循环转发来制造普通气泡。

## 负责人需求会话与岗位会话直接通信

用户在负责人 Home 提单时，Home 只分流和汇总。用户在负责人普通子会话直提首单时，该会话直接协调。各专业岗位的 Home 只保留给用户直接咨询，不负责分流、确认、转单、抄送或回传。

负责人需求子会话通过 act dispatch 直接派到岗位子会话。岗位按原消息 ID 回复原协调者，test-results 已自动关联时不重复回复。补充、修复和复验也直达。禁止先唤醒岗位 Home 再由它新开聊天。岗位聊天不可用时先核实停止，按原单接管，不得回落 Home。查询 bot list、bot chats 或打开标签均为本机操作，不发模型消息。只传必要的任务摘要和证据位置，不复制整段历史。

## 岗位对话可见性

按 reserve 的 route 指向本机岗位独立聊天，派单标题说明编号、需求和岗位。按原生回执传入真实目标，attach 已调用 bot chats 核实归属，attach 的 tab.opened 表示已请求显示，单独核实实际回答。若标签丢失，确认原聊天仍在用后执行 `ORCA bot chats open <UUID> --bot <岗位> --environment local --json`，不加 --focus。不恢复人为关闭的旧聊天。显示问题不改变消息投递状态。负责人只提供角色和标题导航，不编造旧 Worker 的岗位记录。

## 合办小改与中途追加

- 先按项目、授权、环境、依赖、回退与交付时间判断。可一起交付的低风险小改，即使分别属于前后端，也只组装一个 open 对象或一次本地 init，传 smallBatch=true、一个受理号，criteria 列出每项唯一编号和可见目标。共同标题说明业务范围。一组小项不要传成多条 open 数组。
- 用户陆续提出的小改先查 mine，按明确项目与上下文找到原合办卡。checkBatch 提示查已有卡，pendingBatch 表示正在建卡，先核实原受理结果，不能重发。Home 用原生 handoff 将新增内容一次发给本单协调聊天，带原卡编号、当前版本、项目和用户限制。自己就是该协调者则直接处理。只有原协调者写卡。跨项目、独立上线、紧急插单需要另交付、独立回退、权限或数据风险不同，才另开独立单，不用合办标记。不得依据标题相似自行扩大授权。
- 本单接收新增内容先读 show 核对项目、阶段和编号，使用 append。未派工直接纳入。开发中仅在新增不改变已派接口、资源或验收依据且不耽误交付时由负责人传 compatible=true，最多补入一次。只给原岗位补发差异，仍以原 ref 回执，先确认接收。已冻结、已联调、原岗自测已开、重复插入或可能拖延时排下一批。明确想顺延用 defer=true。新范围涉及权限、公共契约或业务数据时不走低风险追加。原需求缺陷、漏做或纠错必须回本批处理，不得当成新需求推迟。
- 每批按岗位分工，每人一次收到属于自己的清单。无冲突文件可并行，重叠文件定一名主修。各开发岗在各自派工内分批提交，交齐后负责人在同一工作区核对最终 HEAD 和范围，用一个 candidate 覆盖完整清单。单端低风险沿用原岗自测，跨端联调由测试工程师集中实测一次。验收遗漏任何一项都不能 PASS。返工只定位失败项和受影响面，最终核对同版全清单。非本批内容不能提前派工。
- 返回 nextAction=plan 表示本批已通过且仍有后续，向用户汇报本批结论，卡保持进行中。沿用同一编号、Run、岗位聊天和工作区，重读 show 后直接复核 workspace 并 build，不再 plan、bind 或另建卡。新版本必须有新回执。若本批阻塞先解阻，取消时注明还有哪些小项未完成。恢复看 batches、criteria、nextBatch、jobs 与检查点。全部完成才关闭。不要为等待新增需求空转。

## 分流新需求

用简明标题，brief 传用户意图、项目、授权与验收边界及必要的上下文，不传账号、秘密、历史全文。仅不同交付的多项对象才用数组，各自只发一条 handoff。多轮协调、分配任务后需要让出执行的资源通知用 handoff，一轮可直接回答的独立核算或咨询可用 question。受理号只用文字、数字、点、短横、下划线。脚本会在发送前登记，发送不明先核实，禁止换新号重发或另建卡。检查返回的每条 receipt，对照原始消息 ID 和新聊天。

```powershell
@{intakeId=$key;title=$title;brief=$goal;projectId=$project;source='user'} | ConvertTo-Json -Compress | node "$s/coord.cjs" open
```

## 协调者直接受理

使用原题名和受理号。$project 为注册 ID。仅非项目演练从 open 起指定 nonProject=true，省略 projectId 并在 init 提供演练 project 名。普通用户在独立聊天直提时自行生成唯一受理号，省略 requestRef。收到 [RD-COORD] 才传真实 msg_ 标识。执行前确认没有对应原生卡。

```powershell
$spec=@{intakeId=$key;title=$title;project=$project;projectId=$project;criteria=@('AC1');doneMeans=$criteriaText;priority='P2'}
if($originalMessageId){$spec.requestRef=$originalMessageId}
$spec | ConvertTo-Json -Compress -Depth 6 | node "$s/coord.cjs" init
```

init 依次建本聊天原生卡、new、run-create、bind。返回 item、rev、version 和 run 后按 events.md 从 plan、workspace 继续，详细规则见 [项目交付](delivery.md)。duplicate 先读取原单。若建卡结果不确定，按实际 chat.id 核实后加 existing=已有原生编号重新 init 仅补缺失登记。缺 Run 先查 run-list 和 run-show，若返回 bindManually 按实际标识 bind，禁止重复创建。后续 apply 自动核实 self。只在自己协调的聊天更新原生卡并 sync。按需改标题或给聊天命名，路由不依赖名称。

专业执行者经 reserve 后方可派发。每次操作检查返回。queued 时将原生卡标记 waiting 并写明资源释放后继续，本轮结束。资源释放后 rd.cjs 会对新就绪的其他负责人会话定向发一条 [RD-READY]，本单在 ready 中则当轮继续。收到 step=integrate 时先看前置条件、主树是否干净和集成优先级，执行 integrate 后重新派独立回归。通知不等于拿到名额。delivery 不确定先核实原消息，不重放 release。无轮询，后续收到消息或查询遇到已就绪未续派项时核对是否已通知和原负责人状态，再定向补办。

若收到 Orca 自动生成的 ended its turn without answering 提示，仅代表此轮未直接回答。先核实 routes、原生卡和 jobs，已有派工时不要重复派发、接管或向用户报业务失败。专业回复只回发问的协调者。子会话向入口按原 requestRef 用关联 reply 返回一次交付摘要，包含事项、验收和遗留风险。只有必要决策、重大异常或跨单冲突才提前上报。禁止回接单、转发过程或感谢回执。入口按原消息与事项归属核实后对用户合并同轮摘要，不等所有需求完成。原生事项始终可随时查。
