# Security policy

[简体中文](#中文)

## Report a security concern privately

If Podweft discloses private data, changes files outside the intended scope or performs an action without the expected confirmation, **do not post the details in an issue, discussion or pull request**.

1. Open the repository’s [Security tab](https://github.com/CY-9497/podweft/security). If **Report a vulnerability** is available, submit the report there.
2. If the button is absent, use an existing private channel with the maintainer or the person who gave you repository access. If you have no private channel, ask only for a private reporting route. Withhold technical details until one is available.
3. Include the affected Podweft tag or commit, Orca and operating system versions, expected permission boundary, observed impact and minimal steps using fictional data. Mention whether a Bot was already running. State which actions, if any, you took to contain the issue.

Never attach credentials, authentication headers, full logs, chat exports, local databases, account pools or real project configuration. If a credential was exposed, revoke or rotate it through its provider. Keep a redacted record of the affected action. Disabling the plugin may not stop a Bot or an external job already in progress.

## Scope of local access

Podweft declares `trusted-worker`. It runs with the signed-in user's permissions. Only enable builds and development directories you trust. Hot reload executes changes to a loaded development copy.

| Action | Local effect |
| --- | --- |
| Open the panel | Reads local task and session records, usage data, Bot directories and Skills. Uses the local Orca CLI. Plugin preferences use `storage:own`. |
| Apply a role or Skill | Confirming a role update edits the introduction in the Bot’s `SOUL.md`. Installing or syncing Skills can write files under `~/.agents/skills/`, including executable scheduler scripts. Mount operations change links in the Bot’s skills directory. Team Skill copies live in `~/.orca-rd/teams/<teamId>/skills/`. Workspace filtering is not an OS access control boundary. |
| Save resources | Writes local configuration and ledger entries under `~/.orca-rd/`. Treat `account-pools.json`, project settings and `state.sqlite` as private. |
| Request work | Bot creation requests, first-task dispatch and enabled handoff notifications can start model turns and incur charges. Check the Bot's own provider and tool policies before sharing project data. |

The default manifest declares `storage:own`. The optional session-event subscription adds `agent:read`. These declarations do not sandbox a trusted Worker. See [local data and side effects](README.md#local-data-and-side-effects).

## Supported releases

Maintenance targets the current 0.3.x line. Include the exact affected build even if you have already upgraded. No response deadline or backport to every prior tag is guaranteed.

## 中文

### 私下报告安全问题

如果发现数据泄露、超出预期范围的文件修改或缺少必要确认的操作，**请勿在 Issue、讨论区或 PR 中披露细节**。

1. 查看仓库的 [Security 页面](https://github.com/CY-9497/podweft/security)。如果有 **Report a vulnerability** 按钮，请通过该入口私下提交。
2. 若页面没有此入口，请通过已有私密渠道联系维护者或邀请你访问仓库的人。没有私密渠道时，只询问如何私下联系，取得渠道后再提供细节。
3. 请提供 Podweft 标签或提交号、Orca 和操作系统版本、预期授权范围、实际影响及使用模拟数据的最小复现步骤。注明当时是否有 Bot 在运行，以及已采取的措施。

请勿附上凭据、认证头、完整日志、会话导出、数据库、账号池或真实项目配置。若凭据已经暴露，请到对应服务撤销或更换，并保留脱敏的操作记录。停用插件后，已经启动的 Bot 或外部任务仍可能继续运行。

### 本机权限与写入范围

插件使用 `trusted-worker`，具备当前用户的本机权限。请仅加载可信来源和目录，开发版热加载会执行目录中的更新。默认清单声明 `storage:own`，可选会话事件需要 `agent:read`。这些声明不限制可信 Worker 的系统权限。

- 浏览面板会读取本机台账、会话与用量记录、Bot 和 Skill 目录，并调用本机 Orca CLI。
- 确认同步岗位会修改 Bot 的 `SOUL.md` 简介。安装或同步 Skill 会写入 `~/.agents/skills/`，其中可能包含可执行脚本。团队副本位于 `~/.orca-rd/teams/<teamId>/skills/`。挂载会改变 Bot 目录中的链接。工作空间筛选不限制本机用户对台账的访问。
- 保存资源会更新 `~/.orca-rd/` 下的配置和台账。请保护账号池、项目配置和本机数据库。
- 建队申请、首单派发及已启用的交接通知可能唤起 Bot 并产生模型费用。交付真实项目材料前，请核对 Bot 所用模型服务与工具的数据处理规则。

当前维护范围为 0.3.x。请注明受影响的具体版本。暂不承诺固定响应时限或为所有旧标签提供补丁。详见[数据和权限边界](README.zh-CN.md#数据和权限边界)。
