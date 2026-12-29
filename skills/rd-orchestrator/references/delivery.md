# 将同一需求的代码、环境和验收对应起来

先读 projects.md 和 events.md。下文事件均为 rd.cjs apply 的附加字段，仍需 op、唯一 event、item、rev 和 version。以 show、本轮原生卡和实际执行结果为准。未确认的工作不并行重发。Git 操作只在受理的项目内执行，登记目录以外的项目不套用该仓库策略。

## 规划和工作区

用户明确指定的现有本地开发分支仅绑定本事项，用 workspace 的 branch 和 reviewed=true。未指定仍用个人默认分支，分支不匹配不切换、不改项目配置。纯 Git 维护按 actions.md 直接派一位开发岗。

- coord.cjs init 已登记项目 ID、项目指南版本、环境名和测试数据前缀。专业角色首次派发前，先 plan，再 workspace，只改网页配置、只测平台或操作未发布副本用 mode=runtime。只读源码分析用 read。涉及修改代码按 write 登记。需要从 read 升级时先释放本单在途，再 workspace write。若提前知道要写代码，首派就用 write。
- 同一需求所有人包括接管者共享 workspace.path 和分支，直接读取 workspace 与 skillVersion.files 标明的主项目约束及本工作树适用的子目录规则。临时树通常不带忽略的 AGENTS.md、Wiki、图谱、项目 Skill 和本地配置。按主项目核实规则，用当前候选验证实际代码，不复制凭据、整仓或本地私有文件。项目规约变更先复核差异，使用 guides 事件带 reviewed=true 和 note，仅在没有在途工作时更新。遇到策略变更核实绑定后再迁移。
- 默认使用主目录和个人分支。普通本地未暂存修改与未跟踪文件按路径和摘要登记为 preserved，不能纳入本单资源、提交或验收变更，提交后再次核对。已有暂存、重叠或不明归属先核实或等释放。普通读写冲突返回 workspaceWait 和 queued，不占岗位，收到 ready 的 step=workspace 时按原 mode 重试，成功才派工。仅已确认两个大需求都有代码写入且必须并行分别验证时，后到的大单传 parallel=true 和 note 说明必要性。无并发写入不分树。合办单不分树。纯运行任务永远用主目录作项目入口，不分叉、不占代码写入名额、不承诺主目录源码已验收。工作只继承已提交基线，不能在新树缺少必要未提交代码时盲目继续。需要当前未提交成果时保留主目录，请用户界定变更归属或等原需求集成。不得擅自 stash、切换主分支或清理历史工作树。
- 依赖用 depend 和 items 整数数组登记。等待期间可做经核实的独立规划，不能执行依赖未满足的开发、提交及验收。前置单完成后检查 ready，已取消、版本改变或报告未通过的前置单需要重新评估。改变范围用 change，仅未审批的初始规划可用 revise。保留旧证据、原实施成果与返工次数。依赖目标的提交尚未进入本单基线时，先在本单分支整合该提交并回归，使用 adopt 核实新 HEAD，不可跳过。
- 全部资源一次申请，持有者不原地请求升级，不带锁等另一个任务。写代码时声明 file:实际绝对路径并避开 preserved，文件和上级目录互斥，主修者统一处理同一文件。按项目声明共享契约、schema、测试数据及服务。Maven 构建传 buildTool=maven，在途构建串行；独立运行验收若只需新建测试数据及操作本轮自建对象，负责人直接用 dataMode=create，系统自动申请环境独占并分配 testData.prefix 和数据资源。无需手填 dataScope、编造 ID 或向用户询问技术标识。需要登录仍传 accountPool。涉及已有对象时改用 dataMode=write、environmentMode=exclusive 并登记真实 data:服务/对象ID。只读验证不申请写入。不要读取、改写或清理其他需求的数据。
- 清楚告知执行者当前工作树、基线、分支、许可边界、环境、测试数据范围、项目技能和证据要求。派发时核实原生工作区与实际绝对路径。Orca 未识别新 Git 工作树时，按官方指南核实工作区，或让同岗位定向 Bot 使用已授权绝对目录，不能误用其他项目。实际 attach 之后，执行者按本轮 ref 执行 `node "$s/rd.cjs" context $ref`，核对路径、分支和环境。首次写入前、切换工作区、接管、基线变化和提交前核对实际 HEAD、分支及 git status。连续编辑同一批文件无需每次重复查询。脚本不拦截绕开调度器的手工命令。
- 先在本单工作区做项目要求的编译、自测和必要的文档更新。已授权的本地提交由原开发子会话在 build 或 fix 期间完成，负责人只核对归属与最终版本。拒绝混入已暂存、受保护或他人修改。若项目既有流程已完成本单提交或人工解决了冲突，先核对 git diff、文件归属和状态，用 adopt 带 previous、head 完整提交和 reviewed=true 登记快进的实际结果。执行结果不明时先核实，不重复提交。

## 开发岗分批提交

按可独立说明、核验和回退的功能或缺陷划分。实现和相应测试同行。相关的小改可以一笔，跨端各自提交，独立缺陷分开，联调修复另起一笔。无需按文件数拆分。相同文件只安排一个写入者，必要时按功能先后完成再改下一批。混有其他人改动的文件先核实，不整文件带入。共享契约与文档提前确定一名开发岗负责落库，作者与接手者明确核对差异，单独登记文件范围，遵守项目忽略和保护规则。

在当前派工内按批运行下方命令，原消息 ID 填入 $ref。只传相对文件清单和中文说明，不提交目录。用户要求暂不提交时不执行。单岗 self 先完成同版 before/after 再提交。普通跨岗开发每批先执行针对性检查。无需等其他无冲突岗位结束。

```powershell
$OutputEncoding=[Text.UTF8Encoding]::new($false)
@{files=@($batchFiles);message=$commitMessage} | ConvertTo-Json -Compress |
    node "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs" commit $ref
```

台账事务串行执行提交。每批返回 head 和 rev，下一批读取台账当前基线。结果未知先查 Git 和台账，不重放。禁止普通派工直接 git add、git commit、覆盖暂存区、改写历史或自动推送。一次回执列出各批短哈希、目的、实测与剩余项，负责人使用最新 rev 释放岗位，按最终组合版本联调验收。原岗遗漏文件时复用该会话补交。

## 代码审查和业务验收共用同一候选

项目 codeReview 可设 off、risk 或 all。off 关闭，默认 risk 在独立审查岗已绑定且命中风险时启用，all 对有代码提交的交付启用。新建交付单前先核实 all 对应的独立岗位绑定。未发布审查岗的旧团队不会因默认策略被拦截。运行配置、纯文档调研、只测报告不派代码审查。业务审批、原开发岗提交和 QA 验收各沿用原有边界。

- 已发布流程中的代码审查节点会触发按风险审查。高风险、较大需求、跨岗开发、公共逻辑、契约和数据变更按登记信息判断。用户明确要求审查、权限、异步并发等风险需补充标记时，在 act build 中传 codeReviewRequired=true，note 写清依据。若策略关闭或缺独立绑定，先处理冲突，不能让开发岗代审。
- act verify 后核对 next 的 codeReview。required=true 时可并行派业务验收与代码审查，两个 job 和聊天独立，QA 仍按原流程实测。工作流明确将两岗分为先后步骤时按 next 给出的顺序派工。审查岗只读差异，不分配写入、环境或账号。示例如下。
  ```json
  {"action":"dispatch","role":"代码审查工程师","job":"review-v1","note":"核实本轮提交的边界和兼容性，按 code-review 技能登记证据"}
  ```
- 审查岗用原派工消息 ID 执行 `node $rd code-review $ref`。负责人看到 jobs 中的 reviewReport，确认岗位已停止后用 act review 传 job、ref、confirmed=true、completed=true、note。不得改写、补造审查回执或拿 QA 结果抵扣。无问题或仅 P3 可继续。P2 由负责人用 act review-decision 传 candidate、reviewed=true、decision=accept 和 note 记录风险及接受理由，或选择修复。
- P0、P1 必须修复。两岗都结束后用下例退给主修岗，其他已确认的实测缺陷也要记录。不要伪造测试失败。原岗提交后复验新候选，审查岗逐项核对修复，复用稳定问题编号。两轮修复仍有同一问题时升级至负责人，用 ruling 核实新方案，达到总上限后沿用返工审批。
  ```json
  {"action":"review-decision","candidate":"本轮候选","reviewed":true,"decision":"fix","owner":"后端工程师","note":"按审查问题编号修复并补回归"}
  ```
- 只有当前候选审查已放行且业务验收满足原门禁时才可 act decide PASS。换版及集成后重新核对 next，保留原候选历史，不复用旧结论。

## 一次派工完成改动和实测

负责人在 plan 确认范围、用户授权、风险和验收用例。无需用户输入调度参数。单岗只在项目单选择，角色收到派工后用原消息 ref 读取 context 的 verification、criteria 和实际工作区。

| 情形 | workspace 和 build | reserve |
|---|---|---|
| 可回退的测试环境配置，无源码变更 | mode=runtime，verification=runtime-edit，risk=low，validation=runtime | 仅测试工程师，environmentMode=exclusive、dataMode=write，resources 登记 data:服务名/真实对象ID，按需使用账号池，禁止 file 和构建 |
| 单端小改 | mode=write，verification=self，role=前端工程师或后端工程师，risk=low，validation=runtime 或 source | 同一工程师声明改动文件。运行验证独占环境，Maven 构建登记 buildTool=maven |
| 高风险、范围不明、纯只读或明确独立验证 | build 使用默认验收模式。只测运行页面用 workspace runtime | 仅对确需改动的部分派实施。candidate 后再独立测试 |

1. build 的 note 写明低风险理由、唯一目标与边界。按 dispatch 只派一次。本轮在 build 或 fix 内修改，记录初始版本和可回退依据。执行者完成修改后、实际测试前用本次 ref 执行一次下文 observe before，实测后 observe after。配置任务每次从真实对象读回，并在 runtime 对象根级附 runtimeDigest（本次被测配置内容按同一规则生成的小写 SHA-256）。配置回退在 after 之后，按授权还原并通过刷新、重新进入核实原值，单列最终留存版本。验证失败同样回报。不要把回退后的值当作被测版本。
2. 代码自测前后锁定相同文件和内容。仅纯源码或单元测试可用 validation=source，此时两次 observe 的 runtime 传空对象。页面与运行功能须提交下文服务观测。不能拿代码自测替代项目规定的编译、测试或浏览器验证。
3. 原派工回执须包括本轮用例、预期、实测和版本。开发岗先按上述方式提交，负责人核实各批回执和最新 rev 后 release，传 completed=true、evidence 和正常停止依据。candidate 带相同 validation，网页配置另带被测 runtimeDigest。已记录的前后版本、改动文件和提交后内容必须一致。拿到 awaiting=verdict 当轮评审，PASS 带 independent=false、reviewed=true 和完整 passed。报告区分试验完成、方案是否通过及当前版本。
4. 缺项或版本变化仅补缺，无法继续按原方案验收时安全停操，按事件规范核实中断后 op=independent 转为独立验收。用户明确要求独立性时不得降级。高风险独立测试期间不得由修改者确认自己为独立验收人。临时树合入后的回归始终独立执行。

## 环境与验收

本机页面统一从 context 的 runtime.entry 进入。维护地址只改 ~/.orca-rd/environments.json 并核实实际 Nginx 配置。两个项目的本地 AI 路由在 runtime.localAI，其余业务经测试环境转发。fallback 表示远端上游，不能替代本机入口。必须同时核对主机、协议、端口和实际服务，避免同端口误认。涉及共享测试数据的写入另行核实授权、隔离和清理范围。
常规环境占用自动附加共享网关读占用。已获授权的网关维护操作需在同一次 reserve 的 resources 声明 service:nginx/<runtime.nginx>，等待所有使用者退出。切换单个项目的服务版本不等于网关维护。

- environments.json 维护运行入口和实际服务。默认一套服务，禁止为了并行给每个需求另起全套应用。Jenkins 和 K8s 更新必须依照[逐次确认](operations.md)先问用户，岗位仅允许只读核查。独占资源不构成授权。本机项目代码更新后的构建、启动、重启和版本验证已获持续授权，无需另问用户。按组件更新，热更新已生效时免重启。远程和共享上游不在此范围。执行本地运行操作时，reserve 传 environmentMode=exclusive，兼容的同版本只读分析可传 read。服务占用覆盖整个操作，切换结束核实进程和版本。需要强制停止其他服务时先核实归属和项目授权。同一机器上的服务别名按 projects.json 的 localHosts 匹配。入口未知先用项目规则核实。
- candidate 传唯一 candidate 标识。实际功能/页面验收 validation=runtime，只有明确纯源码、单元测试或文档任务才可用 source。代码候选须提交本单全部改动，保留的本地文件摘要必须不变，有 localBaseline 时标注基于本机环境验收。运行候选仅登记实际对象摘要。runtime 的实测人 reserve 必须独占本环境，确认实际服务已切到当前候选。不得仅凭声明、提交时间或固定端口判断。
- 测试者在同一 ref 下先后发两次观测。执行者可直接用 `$proof | ConvertTo-Json -Depth 6 -Compress | node "$s/rd.cjs" observe $ref`，proof 形如 `@{point='before';runtime=@{pid=$servicePid;artifact=$absoluteJar;deployment=$checkedBuild}}`。测完改为 after。或由协调者按回执写 observe 事件，明确 job、ref、point 和 runtime。PID 使用实际服务进程号，artifact 传候选的绝对构建产物。Vite/IDE 用 pid 和 deployment 说明经核实的工作目录、编译或加载依据。容器用 image=实际 sha256:摘要，deployment 写实际构建、Pod和源码对应依据。验证多个组件时用 runtime.components 数组逐一登记。操作前后提交、产物和进程必须一致，身份无法证明时报告 BLOCKED。脚本校验摘要和进程时间，实际端口属主、构建与源码映射仍由测试者独立核对。
- 正式业务实测按验收条件选择新增、刷新、重新进入和跨页等操作。需保持数据时使用同一任务的浏览器上下文。不要为接管复制会话状态。失败按原用例复验。全部观测结束后再 release 和 verdict。运行版本漂移或无法确认完成时不要勾 completed，按中断规则 checked、BLOCKED 和复验处理。

## 集成与回收

- 主树直接验收通过后保留提交。临时树无代码变化时验收完成可直接回收，有提交时验收通过后按 integrate 阶段排队，主树有未提交、其他持有者或不明操作时不切换。轮到本单才执行 integrate，脚本先检查合并冲突，在个人分支集成。运行版本或工作树变化后，按 next 补原岗联调再 verify。纯源码按原有集成候选复验。冲突时先用 reconcile-branch 返回 build，派原主修在本单临时树解决，核对新基线，重测后再集成。不得对主树直接强制合并或把其他未交付需求带进公共分支。
- 完成、仅报告未通过或取消时均检查 nextAction=cleanup。确认已无占用、派工和未保留内容，按原生状态结单并 sync，触发自动核实和回收。收到 cleaned=true 即结束。若中断，原负责人从 reconcile 或 show 识别待回收，用 cleanup 带 confirmed=true 核实重试。取消或仅报告失败时有代码提交一律保留。命令行进程检查无法覆盖所有编辑器句柄，关闭前先确认实际服务和终端已退出。任何异常仅报残留原因，不强删。存在被忽略产物先核实归属和正在使用的进程，只清理确认由本次产生且可重建的产物。禁止清理历史或他人工作树。主树永久保留。卡片和历史作为归档，mine 只展示近期已结事项。只在任务事件或下一次实际唤醒核对遗漏的待集成和待回收，不创建定时器。
- 远端跟踪引用不保证实时。仅在授权交付范围内获取最新公共基线，核对允许提交清单。紧急交付从公共基线独立挑选本单提交和必要依赖并回归。禁止默认将整个个人分支推到公共分支。按项目登记的分支和合并流程交付。所有项目默认不自动推送或部署。

## 开发交接与主路径联调

开发岗按 navigation 定位入口并核对当前代码。先验证一条最短可观察路径。优先跑相关方法、组件或用例，再跑影响模块，交付前补齐项目强制的构建、全量测试和浏览器检查。并行开发时按最终组合版本复用已覆盖的同版结果，遵守构建工具互斥。相同版本、配置、输入及假设不重复执行昂贵命令。失败留首错和受影响范围，只有基线证据才能认定为存量。先核对 Windows 实际解释器，PowerShell 管道和变量不能交给 cmd 解释。正常检索、编辑和浏览器操作由原生工具完成。

公共组件、数据转换、共用路由等影响不同调用方时，按业务意图验证新增和原有行为。回执给 regression 数组，每行含 scenario、expect、actual、status。状态取 PASS、FAIL 或 BLOCKED。示例字段如下，结果按实测填写。

```json
[{"scenario":"新建后读取","expect":"保留新字段","actual":"重开后值一致","status":"PASS"},
 {"scenario":"旧记录编辑","expect":"未提供字段维持旧值","actual":"回读值丢失","status":"FAIL"}]
```

修复沿用场景名更正，补齐相邻调用。只报“测试通过”不能消除旧失败。开发回执附必要的业务操作 usage 和服务变更 services。单岗自测仍按原流程。遇到重复耗时提醒时核对新增差异、假设和门禁，不为消除提示跳过检查。

收到 context.jointCheck 时复用已就绪服务，仅实测本次主路径。文件占用只用于避免验证期间改版。按本文 observe 规范对本次 ref 登记 before 和 after，跨端分别登记实际组件。页面从真实入口执行、看请求、确认展示或回读，接口从约定入口调用并核对业务结果。涉及流式返回要看首个可用输出、结束和中断。只使用本轮获准的测试对象，记录实际标识及状态。完成后回传 smokeStatus、evidence 和必要的账号状态。证据写清版本依据、操作、预期与实际、失败层和未测项。不能实测用 BLOCKED。不得改代码、提交、重启、用模拟响应报通过或代填 QA 结果。


## 手动结束与主工作区交接

收到原生状态事件、执行负责人 reconcile 或申请主工作区时，按 manual_state 核实用户操作、卡片归属、最新版本、会话终态与 Git 基线。手动完成或取消只结束本轮，不算验收通过，不补发原任务，不满足其他事项的验收依赖。暂停保留原工作区记录，恢复需核对原授权后重新申请。重开使用原流程核实版本，取消后需要继续时走关联需求。只停止聊天不能据此释放写入权。

manualHeld 有记录时，核实实际进程、checkStop、变更文件、审批与未完成操作。只释放已查明归属的主树占用，保留未提交内容。收到 [RD-READY] 时，在原协调会话先看 next，核对分支和授权。若指南已变化，只核实变化再登记 guides。按原 mode 和本轮已确认的 branch 重试 workspace，成功后才派工。状态已变、已经接手或通知未确认时不要重复执行。
