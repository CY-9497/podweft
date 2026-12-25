# Podweft

[English](#english) · [简体中文](#简体中文)

**Orca desktop plugin** · Windows · Orca ≥ 1.4.291 · Python 3.11 · [MIT License](LICENSE)

## English

Podweft brings a development team's tasks, Bot handoffs and usage into Orca's native sidebar. Start with a week of work, open one request, then follow each assignment to its reply without leaving the current chat.

| View | What you can do |
| --- | --- |
| Task board | Scan one or two weeks, filter by project, status or keyword, and open a request. |
| Run workspace | Replay assignments and replies, compare parallel work, inspect deliveries and jump to an available Bot chat. |
| Organization and roles | Build nested groups, move roles, bind existing Bots and edit responsibilities. |
| Workflows | Start from a blank flow or copy one of five templates. Add parallel steps and human decisions. |
| Skills | Compare 15 bundled Skills with local copies, edit one, reset it or change its Bot mounts. |
| Resources | Manage account pools, environments, build targets, project branches and active allocations. |
| Efficiency | Compare role-level token usage, tool failures, repeated reads and handoffs. |

### Product tour

Screenshots use fictional projects and the bundled role templates. No production sessions or accounts are shown.

![Task timeline for seven example requests](docs/images/board-en.png)

**Follow a team from structure to delivery.** The organization chart shows who is assigned to each group. The workflow editor shows parallel stages and approval points.

| Organization | Workflow |
| --- | --- |
| ![Team hierarchy](docs/images/organization-en.png) | ![Workflow editor](docs/images/workflow-en.png) |

### What works on a fresh install

You can explore the team templates and bundled Skills immediately. **Live data requires an existing compatible local coordinator.** The board reads `~/.orca-rd/state.sqlite`. Choose **Create empty ledger** to set up a local database, then add environments and projects in Resources. Existing ledgers are never replaced. Use **EN** in the header to switch the navigation, onboarding and common controls. Some forms, messages and bundled content remain in Chinese. The repository does not include a working team's accounts, task history or Bots.

Workflow edits are saved as configuration. They do not dispatch tasks, change Bot prompts or approve releases. All teams currently share the local run history. The included coordinator scripts do not run automatically on installation.

### Install and open

Use Orca Desktop with the Orca CLI and Python 3.11 available to the worker. Tested with Orca 1.4.321 on Windows. Review the source and bundled Skills before granting access.

For a private repository, sign Git into an account with read access on the Orca host. To install from a reviewed local checkout, use the second command instead. Enable one copy at a time.

```powershell
orca plugin install CY-9497/podweft --json
# Local checkout
orca plugin install . --json
```

If Orca returns `approval_required`, review the publisher, code and permissions before using the exact approval command Orca provides. Podweft runs a **trusted worker** with your operating system user's access. It invokes the local CLI and Python, reads local session metadata and can write configuration, Skill files and directory links.

Click **Podweft** in the status bar or choose **Podweft · 打开任务看板** in the command palette. The board opens in the native right sidebar. Use the sidebar toggle to hide it. If the board is empty, check the local coordinator first. If multiple copies are active, disable the extra copy before opening the board.

### Set up eight core Bots

Open **Set up team** from the first-run board or the team menu. **Create team template** saves a separate Podweft team, an empty ledger if needed and five workflows. The template covers the engineering lead, analyst, architect, frontend, backend, QA, operations and technical writing. It excludes project advisors.

1. Podweft links unambiguous, active matches by native name. The coordinator uses Chinese Bot names even in English mode. Existing bindings are preserved.
2. On an empty Orca installation, create one Codex Bot named **研发总负责人** first. Choose an active host and click **Send creation request** to ask it for the missing Bot cards in a new chat. This may use model credits. If delivery is uncertain, check the chat before using the copyable fallback or retrying.
3. Accept each native Orca creation card. Return and click **Refresh and link roles**. A sent request does not prove that Bots were created.
4. **Install and link missing Skills** adds missing shared Skill folders and links for matching Bots. Existing files are kept. Links affect all teams sharing that Bot. Wait for active tasks to finish. Reload existing Bot chats if necessary.

### Working with the team

1. In **组织架构**, add a group or move an existing role. A narrow sidebar uses the hierarchy list. In **岗位配置**, bind the role to an existing Bot. Duplicating a role leaves its Bot binding empty.
2. In **流程编排**, copy a template before changing the stages. Editing a flow leaves past replays intact.
3. In **能力中心**, check the team matrix and actual mounts separately. Resetting the matrix preserves Skill text. Resetting one Skill removes its saved override. Applying it locally writes to `~/.agents/skills/<name>/SKILL.md` after confirmation. Mount changes affect every team using that Bot. Existing chats may need to reload.
4. In **资源中心**, check the authentication domain before editing a shared account. The panel displays login names and does not return stored passwords. Saving an environment records local settings only. It does not start a build or deploy a service.
5. In **任务看板**, select a request. Use **运行工作台** to compare assignment and reply times, then **效能分析** to check coverage before comparing roles.

### Usage and privacy

Podweft matches Orca sessions to Codex threads by explicit identifiers. It discovers `.codex*` folders under the user profile and reads `CODEX_HOME`. To include extra local profiles, create `~/.orca-rd/podweft-usage.json` with a list of directories containing a compatible `state_*.sqlite` index.

```json
{"roots":["D:/profiles/codex"]}
```

Each thread contributes its largest valid cumulative total across the index, usage log and Orca cache. Cached input and reasoning output are included in their respective totals. Shared or unlinked activity is excluded from attribution. Thread totals cover the thread's lifetime and cannot establish a bill. Nonzero exits and repeated reads may be legitimate.

The worker checks for closed requests at startup and on ledger changes. It stores fingerprints, timestamps and counts under `~/.orca-rd/podweft-usage/`. A snapshot may be captured after completion. Missing associations cannot be reconstructed from the snapshot if they were already gone. The usage cache contains no command text or chat bodies. The panel makes no model calls and runs no scheduled audits. Redact internal names, addresses and task contents before sharing screenshots.

### Develop and test

Run these commands from the plugin root. Development mode reloads changes from a trusted folder. Use it only for a checkout you control.

```powershell
orca plugin inspect . --json
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
python3.11 -B -m unittest test_bridge test_desk test_resources test_usage
orca plugin dev load . --json
```

The worker lives in [worker.mjs](worker.mjs). [library.mjs](library.mjs) manages Skills, [bridge.py](bridge.py) connects to the local data layer and [src](src/) contains the panel. Keep local settings, databases and screenshots out of Git.

---

## 简体中文

Podweft 是 Orca 原生右侧面板里的研发协作工作台。从一周的任务时间线进入具体需求，可以查看负责人如何派工、各岗位何时回执、哪些步骤并行执行，以及各会话消耗了多少 Token。

| 工作区 | 可以做什么 |
| --- | --- |
| 任务看板 | 按周或双周查看排期，按项目、状态和关键词定位需求。 |
| 运行工作台 | 回放派工和回执，对比并行时序，检查交付记录，打开仍可用的原会话。 |
| 组织架构与岗位配置 | 建立多级分组，调整岗位归属，绑定已有 Bot，维护职责。 |
| 流程编排 | 从空白流程或五套默认模板开始，增加并行岗位和人工确认节点。 |
| 能力中心 | 管理 15 个内置 Skill，核对挂载，编辑或单独恢复默认。 |
| 资源中心 | 维护账号池、环境、构建入口和项目分支，查看资源占用。 |
| 效能分析 | 对比岗位用量、工具失败、重复读取和派工情况。 |

### 界面预览

以下截图使用虚构项目与内置岗位模板。点击图片可以查看大图。

![按周查看七项模拟需求的执行进度](docs/images/board.png)

| 组织架构与岗位归属 | 流程编排、并行步骤与人工确认 |
| --- | --- |
| ![组织架构](docs/images/organization.png) | ![流程编排](docs/images/workflow.png) |

### 首次使用

1. 点击顶部 **EN / 中文** 切换导航、首次使用引导和常用操作。偏好保存在插件内，部分表单、提示和内置内容仍为中文。
2. 先浏览团队模板和内置 Skill。需要本机资源管理时，在任务看板点击「创建空台账」。插件会创建 `~/.orca-rd/state.sqlite`，保留已有文件。
3. 在资源中心配置环境和项目，按需添加账号，再将岗位绑定到已有 Bot。
4. 由兼容的调度器登记真实需求，时间线才会出现记录。安装插件不会自动创建 Bot、导入模拟数据或启动派工。

### 一键组建研发团队

在首次使用的看板或左上角团队菜单中进入「一键组建研发团队」。点击「一键建立团队」会保存独立的 Podweft 团队和五套流程，并在台账不存在时创建空台账。模板只含研发总负责人、需求分析师、架构师、前端工程师、后端工程师、测试工程师、实施运维工程师和文档工程师，不含项目顾问。

1. 名称唯一且可用的 Bot 将自动绑定。暂停、同名冲突和已有绑定保持不变。调度器使用中文岗位名，切换界面语言不会改名。
2. 全新机器请先在 Orca 创建一个名为「研发总负责人」的 Codex Bot。选择发起 Bot，点击「发送创建申请」，由它在新聊天中为缺少的岗位申请创建卡片。此操作可能消耗模型额度。发送结果未确认时请先检查聊天，再决定是否复制提示词或重新申请。
3. 在 Orca 逐张确认卡片。回到建队界面点击「刷新并绑定岗位」。以实际 Bot 清单为准。
4. 按需点击「安装并挂载缺失能力」，只补充缺失目录和链接，已有文件保留。同一 Bot 的其他团队也会看到这些链接。在途任务结束后再安装，已打开的聊天可能需要重载。

### 安装与打开

需要 Orca 桌面端 1.4.291 及以上、Orca CLI 和 Python 3.11。已在 Windows 上使用 Orca 1.4.321 验证。安装前请审查源码、内置 Skill 和 Worker 权限。

私有仓库需要先在 Orca 所在机器上为 Git 登录有读取权限的 GitHub 账号。已下载源码时可选择本地安装。以下方式任选其一，同一时间只启用一份 Podweft。

```powershell
orca plugin install CY-9497/podweft --json
# 在本地源码根目录安装
orca plugin install . --json
```

开发调试时，在受信任的源码目录执行以下命令。开发目录加载后支持热更新。

```powershell
orca plugin inspect . --json
orca plugin dev load . --json
```

Orca 若返回 approval_required，请本人核对本次权限和目录指纹，再按 CLI 提示批准。开发目录后续改动会热加载，保持在自己信任的路径下。点击 Orca 右下角的「Podweft」或在命令面板选择「Podweft · 打开任务看板」。右侧原生面板会显示本周时间线。使用 Orca 的右侧栏开关收起面板，当前聊天保持原位。

### 查找与复盘需求

打开即进入任务看板的时间线，按周或双周查看，每页 12 条，短任务以圆点表示。需求列表每页 15 条，按项目、关键字和状态筛选。运行工作台和效能分析中的「切换需求」可按项目或进展搜索并切换。

效能分析通过 Orca 会话与 Codex 线程的明确关联统计用量。插件自动发现用户主目录下的 `.codex*` 和 CODEX_HOME。其他本地目录可在 `~/.orca-rd/podweft-usage.json` 中配置，例如 `{"roots":["D:/profiles/codex"]}`。目录中应有带 threads 表的 state_*.sqlite。重新打开效能分析即可读取。

同一线程在索引、末次累计用量日志和 Orca 缓存中只取最大的有效累计值。数值不一致时仅使用总量相同的分项。输入包含缓存，输出包含推理。上下文峰值不参与求和。共用会话及跨会话复用的线程不归属。用量按线程全生命周期计算，不能据此直接计算费用。工具非零退出也计入失败。重复读取仅统计同一会话内识别出的相同读取请求，复核和搜索无匹配都可能是正常工作。

启动和台账变动时检查结单版本，按需补全历史。查看效能分析时也会补采。快照采集时间可能晚于实际结单时间。插件将匿名指纹、时间与计数保存在 `~/.orca-rd/podweft-usage/`，不保存命令、正文或文件路径。续办不会套用旧版本快照。首次采集前已丢失的关联无法自动恢复。无定时巡检或模型调用。

### 自定义流程

在「流程编排」点击「＋」，从空白流程或已有模板创建副本。选中步骤后可添加同阶段并行岗位、插入后续阶段或设置人工确认。保存后保留原有历史回放。

### 组织架构和岗位配置

组织架构默认展示研发总负责人和四个分组。宽面板支持拖动岗位或分组到目标组，拖动画布空白处平移，工具栏可缩放、适应画布或切换层级列表。窄面板默认使用列表，选中节点后在抽屉编辑。选择分组可新增下级、改颜色、选择上级或调整同级顺序。按住 Ctrl 滚动可缩放画布。删除分组前会提示直属岗位的迁移目标，子分组提升一级。恢复默认分组时保留自定义岗位并移入「待分组」。

岗位配置可按岗位名、Bot 或分组搜索，支持新增、复制、停用和移除岗位。复制时不继承原生 Bot 绑定。编辑基本信息、能力和协作规范后点击保存。拖拽归属与团队矩阵勾选会自动保存。流程中仍引用的岗位不能直接删除。内置岗位的默认能力可恢复，自定义岗位保留原配置。

首次读取旧配置时，插件将数组下标配置迁移为稳定分组 ID、岗位 ID 和流程节点岗位 ID，下一次保存团队配置时写入。组织层级不增加派工环节。岗位职责、协作关系和交付标准保存在插件内，保存不会修改 Bot 提示词或触发实际派工。

### 管理共享 Skill

- **团队矩阵**的勾选表示目标配置。更改保存在插件私有存储。恢复默认只影响所选团队的岗位勾选，保留岗位绑定、自定义流程及所有 Skill 正文。
- **本机挂载**优先展示本机目录，后台核对 Orca 状态。同一 Bot 绑定多个岗位时，按本团队启用岗位需要的能力并集核对。逐一比对 Orca 当前可见的 Bot 和该 Bot 的 skills 目录，区分共享目录、本地独立文件、未挂载和无法确认。核对差异后可以逐项挂载或解除共享目录链接。操作影响同一个 Bot 的所有团队，无法核对或独立目录不做删除。目录挂载成功不代表旧会话已经重新加载。
- **Skill 管理**提供 15 个内置 Skill。编辑对象为选中目录的 SKILL.md，保留头部 name 和 description。保存为插件全局覆盖版本，不会自动覆盖本机。可对比内置、编辑和本机版本。恢复内置版本仅清除该条覆盖。若本机存在独立内容，先用「取本机内容」载入再编辑。
- **应用到本机**在二次确认后更新用户目录 `.agents/skills/<名称>/SKILL.md`。已有目录只改正文，缺少该目录时会同时安装随附的参考资料和脚本。不会自动更新已安装的脚本。遇到在途任务、版本冲突、目录重定向或文件异常时先核实。岗位使用的团队指南发生变化后，协调会话按已有流程核对指南版本。已有会话可能需要重新加载。
- 多个窗口同时修改团队配置时，过期版本不会覆盖新版本。保存前留意有无冲突提示。

### 管理本机资源

在工作台进入「资源中心」。在已初始化的本机调度目录中，只有点击表单保存才会修改配置。资源由本机团队共享，多窗口编辑冲突时先刷新核对。

- **共享资源池**按 HTTP(S) 登录站点建池。编辑统一认证域会影响全部站点，需勾选确认。全机并行执行者上限更新到 `projects.json` 的 policy。浏览器规划容量与空闲提示阈值是规划信息，不会强制回收。
- **账号管理**按资源池展开，池内分页。支持新增、更换密码、修改备注、按站点及状态筛选、启停账号。账号沿用本机 `account-pools.json`，已有密码不回填。更换登录名或站点时需重新输入密码。停用通过调度器的账号保留记录生效，同域同名账号同时受影响。待核实通常表示上次派工没有确认退出。编辑资料默认保留标记，确认已退出后可点击「确认可用」。共享账号需勾选同域生效。占用中仍可改密码、备注及后续分配状态，不改动在途任务的身份和站点。旧式代号池可以维护备注和调度状态。
- **环境与构建**编辑 `environments.json` 的应用入口、服务标识、Jenkins 任务、Kubernetes 工作负载和 Nacos 参数。可复制为新环境。修改平台地址会分开保存，保留其他环境的原引用。这里只保存本机配置，不发起任何远程操作。
- **项目与分支**维护 `projects.json` 的项目目录、别名、远程、开发和集成分支、默认环境。在途事项所依赖的配置暂不可改。资源池名称、规划参数、备注和项目关联池保存在调度台账的 podweft:resources 项。项目关联池用于展示，实际账号仍按登录站点分配。
- **资源占用**核对占用岗位、任务、时间和登录名。没有占用时仍可从资源池进入账号管理。

### 数据和权限边界

- 任务时间线按实际受理至结束日期绘制，含等待时间。协作图按原始派工消息与回执配对，重复派工按岗位子会话分轮。交付记录独立于回放。确认结束执行与独立验收通过分别展示。点击会话只定位台账和原生 Bot 均可核对的原聊天。
- 仅在进入资源中心后加载资源信息。账号使用本机账号池的登录名与调度资源键匹配。密码不随查询返回。账号表、项目名、内部地址及需求内容仍属本机私有信息，公开截图前须脱敏。
- 运行工作台按需读取当前事项，列表与协作图短时复用查询，台账更新或手动刷新后重新获取。效能分析单独读取用量。本机台账在 `~/.orca-rd/state.sqlite`。看板、历史及用量复用现有研发团队的记录。未初始化台账的机器可以使用能力中心，不能自动取得既有任务。台账与账号池不随源码分发，模板不会自动建立 Bot。
- 团队与流程可编辑、持久化。当前版本不接管负责人派工和审批，不执行工作流或发布。运行视图共同读取本机台账，尚未按所选团队隔离历史。
- 插件 Worker 在本机用户权限下运行，读取上述台账、Orca 会话映射与用量缓存、Bot 和 Skill 目录。通过本机 CLI 打开右侧面板、查询岗位和定位原会话。没有模型调用、后台定时巡检或远程部署。编排器脚本作为内置资料随包提供，不在插件加载时执行。

### 开发验证

```powershell
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
python3.11 -B -m unittest test_bridge test_desk test_resources test_usage
```

worker.mjs 管理本机消息与配置，library.mjs 负责 Skill 版本、挂载和应用，bridge.py 与 desk.py 提供运行视图，resource_store.py 负责本机配置读写。src 下为工作台界面。测试使用临时台账、临时技能目录、模拟 Bot 和 Orca 测试存储。禁止将 .orca 下的本机截图或实际运行配置加入公开仓库。

## License / 许可证

[MIT](LICENSE) · Copyright © 2026 Podweft contributors

