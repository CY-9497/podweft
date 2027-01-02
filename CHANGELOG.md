# Changelog · 更新日志

This log covers user-visible changes. Entries under **Unreleased** are not part of the latest tagged build.

本页记录用户可见的变化。「未发布」中的功能尚未包含在最新标签中。

## [Unreleased] · 未发布

## [0.3.6] · 2027-01-02

- General teams can record a verified rejection with `review` and `result: "FAIL"`. Authors can revise without advancing the failed node. The original role or user reviews the new version.
  通用团队支持执行节点打回、上游原岗修订和复审。交付审核单与内容通过分开登记，打回无需额外核实停操。
- See eligible upstream roles after a rejection or user revision. Mark review-only nodes in the editor to exclude them from revisions. Parallel failures retain independent results.
  执行岗或用户退回后可查看上游修订岗位。流程编辑器支持标记仅审核节点。并行打回分别保留结果。
- Upgrade the shared scheduler in the Skills panel. If a local engine patch only handled this workaround, compare and restore that file when idle.
  升级后请同步共享调度器。仅为此问题打过补丁的用户，可在空闲时核对差异并单独恢复引擎文件。

## [0.3.5] · 2027-01-01

- Verify Orca Bot answers delivered to a Run, keep progress and unanswered notifications separate, and widen inbox reads on a miss. Renamed job chats can be verified from the original question.
  支持核验发送到 Run 邮箱的岗位答复，区分进度、未回答通知与正式回复。按需扩大历史查询，岗位会话改名后可通过原派工核实归属。
- Normalize native item states, include bound custom roles in activity attribution and clarify recovery for general teams. A blocked receipt can be reviewed in its original lead chat using the bundled scheduler while shared updates wait.
  统一原生事项状态，补齐自定义岗位统计和通用团队恢复指引。共享引擎等待空闲升级时，原负责人会话可用随包脚本核验受阻的回执。
- Compact workflow tabs and collapsible tag mappings keep the canvas in view.
  流程栏支持滚动，标签映射默认折叠，避免挤压画布。

## [0.3.4] · 2026-12-31

- General teams now start with six dedicated guides. Browse additional engineering Skills from the matrix or role editor. Configured, mounted, edited and referenced Skills stay visible.
  通用团队默认展示 6 项独立指引，可在能力矩阵和岗位配置中按需添加研发能力。已配置、已挂载、已编辑和已引用的能力仍可见。
- New general-team mounts use team copies and shared scheduler scripts. Upgrades leave existing links, custom drafts and the 16 engineering Skills intact.
  通用团队新挂载使用团队副本并共用调度脚本。升级保留已有链接、团队草稿和 16 项研发 Skill。

## [0.3.3] · 2026-12-31

- Install the shared scheduler from its version dialog before linking any Bots.
- 尚未创建 Bot 时，可直接从版本弹窗安装共享调度器。
- Added a marketplace cover and six screenshots. Fresh installs now guide users through creating the first Bot, linking roles and installing scheduler files. Fixed first-time Bot requests through the JSON bridge.
- 新增市场封面和六张截图。首次安装引导用户创建入口 Bot、绑定岗位和安装调度文件，修复首次申请 Bot 时参数无法传输的问题。

## [0.3.2] · 2026-12-31

### Fixed · 修复

- Added documented cleanup steps for Podweft-installed Skills, Bot links and local scheduler data.
  增加 Podweft 已安装 Skill、Bot 链接和本机调度数据的清理说明。

## [0.3.1] · 2026-12-31

### Added · 新增

- Team workspaces, individual first handoffs, team Skill drafts and mounts, and tagged non-project workflows with custom contributors and human approval.
  支持团队工作空间、分团队首次协作、Skill 草稿和独立挂载。通用团队可以发布带标签的业务流程，自定义执行岗并设置人工确认。

- Experimental macOS support for Orca discovery, scheduler commands, process checks and workspace handling. Full Mac desktop verification is pending.
  增加 macOS 实验性支持，适配 Orca 路径、调度命令、进程核对和工作区管理，Mac 桌面实测待完成。

- Export a clean plugin folder with `npm run plugin:dir` and share an offline HTML demo with `npm run preview`.
  开发目录支持导出可加载的插件目录。预览页可作为单个 HTML 离线分享。
- The empty board shows setup and role issues. The timeline, list and delivery records distinguish acceptance from manual closure, failure, blocked checks and missing verdicts.
  空看板提示安装与岗位问题。时间线、列表和交付记录区分验收通过、手动结束、未通过、受阻和无验收记录。
- Multi-stage report completion includes measured calls and attributable usage when available.
  多阶段报告结单时附上已采集的分项工具调用和可归属用量。

- Installation checks now show which session features remain available after an Orca schema change. Missing session data keeps workspace handoff on hold until idle status is known.
  安装检查可按功能展示会话库兼容情况。无法确认会话停止时，保留工作区占用。
- Scheduler failures include stable codes and optional English guidance. Resource and workflow validation messages follow the panel language.
  调度失败增加稳定错误码和可选英文提示。资源及流程配置错误随面板语言显示。

- Recover a compact list of open requests in the existing lead chat. Reuse specialist chats and compatible tool cache hints for the same repository and baseline.
  负责人可在原主聊天按需查看待办摘要。同一事项、仓库和基线可复用岗位会话及工具缓存线索。
- Submit UTF-8 handoffs and test results from files. Track required checks separately and preserve original QA receipts in isolated reports.
  交接和测试回执支持 UTF-8 文件。多渠道用例分项留证，隔离报告保留原测试岗回执。
- Compare adjacent phases in Efficiency and inspect call patterns alongside measured activity and attributable token counts.
  效能分析可对照相邻阶段的调用、派工与活跃时间，并按可归属的会话显示检索和测试准备建议。

- Compare bundled scheduler files with installed copies, reset individual files and queue an update until active handoffs finish.
  在能力中心逐行对比调度器文件，单独恢复文件，或等在途交接结束后再同步。
- Continue an existing request through a queue of approved stages. Developers can pass reproduction steps to QA, and related work can reuse the same specialist chat.
  在原事项中按已授权的阶段串行续办。开发岗可交接复现步骤，相关任务可复用岗位会话。
- Filter efficiency metrics by phase and expand paginated tool-call details. Shared chat tokens remain in the overall total when attribution is uncertain.
  效能分析支持按阶段筛选，工具调用明细可折叠和分页。无法准确拆分的共享会话用量保留在总计中。

### Changed · 调整

- Refresh the test toolchain, check encoding hints by platform and allow time for real Git and PowerShell operations in CI.
  更新测试工具链，按平台核对编码提示，并为 CI 中的 Git 和 PowerShell 集成测试预留运行时间。

- The English README is now the default. Both guides describe support limits and link to contribution and security reporting instructions.
  英文 README 作为默认首页。中英文指南均补充了支持边界、贡献方式和安全反馈入口。

### Fixed · 修复

- Omit undefined request fields at the HTML bridge boundary. All-teams and unfiltered board requests no longer report a false ledger error.
  面板请求会清理未定义字段，修复全部团队及无筛选看板误报台账不可用的问题。

- New assignments show “Dispatching” for up to 30 seconds. The panel rechecks unlinked messages once, reports explicit send failures immediately and clears stale warnings after linking.
  新派工在 30 秒内显示「正在派工」。到期仍未关联时复查一次，明确发送失败时立即提示，关联后自动清除旧告警。

- Post phase and batch progress as native comments after rechecking the active item. Report invalid handoff fields together and keep SQLite warnings out of Windows PowerShell command results.
  阶段和批次推进时复核在途事项，再追加原生评论。交接一次列明异常字段，调度示例避免 SQLite 警告干扰 Windows PowerShell 退出码。

- Leave unconfirmed messages pending verification. An obsolete wake cannot delay a new version of the same job. Process the next native item change even when an earlier read failed.
  消息回执缺失时保留待核实状态。过期通知不会延后新版本的同名任务。上次读取失败后仍会处理期间新到的原生事项变化。
- Validate panel requests before applying changes and retain existing stale-action responses during upgrades.
  在写入前核对面板请求，升级时保留原有的过期操作提示。

- Include identifiable native assignments and late reporting activity in efficiency metrics. Show coordination time separately from assignment duration.
  补计可核实的原生直派及结单后的汇报活动，区分协调用时和派工耗时。
- Align arrowheads with curved paths in dense collaboration graphs.
  协作图中密集分布的箭头沿原曲线方向显示。

## [0.3.0] · 2026-12-29

### Added · 首次发布

- Track requests in the Orca sidebar with a board, collaboration graph, timeline, delivery history and recovery actions.
  在 Orca 侧栏通过任务看板、协作图、时间线、交付记录和异常续办入口跟踪需求。
- Configure teams, role bindings, workflows, decision authority, local resources and shared Skills. Optionally require independent code review and authorize a single push.
  支持配置团队、岗位绑定、流程、决策权限、本机资源和共享 Skill，可选独立代码审查和单次推送授权。

[Unreleased]: https://github.com/CY-9497/podweft/compare/v0.3.6...main
[0.3.6]: https://github.com/CY-9497/podweft/releases/tag/v0.3.6
[0.3.5]: https://github.com/CY-9497/podweft/releases/tag/v0.3.5
[0.3.4]: https://github.com/CY-9497/podweft/releases/tag/v0.3.4
[0.3.3]: https://github.com/CY-9497/podweft/releases/tag/v0.3.3
[0.3.2]: https://github.com/CY-9497/podweft/releases/tag/v0.3.2
[0.3.1]: https://github.com/CY-9497/podweft/releases/tag/v0.3.1
[0.3.0]: https://github.com/CY-9497/podweft/releases/tag/v0.3.0
