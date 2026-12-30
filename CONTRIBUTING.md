# Contributing to Podweft

[简体中文](#中文)

Reports and pull requests in English or Chinese are welcome. For sensitive reports, follow the [security policy](SECURITY.md) before sharing any details.

## Choose a change

The 0.3.x series prioritizes fixes, host compatibility, maintenance and regression tests. Discuss new roles, scheduling modes or permissions before starting a large patch.

- Use **Bug report** for a reproducible behavior, **Orca compatibility** for a host or installation problem, or **Feature request** to describe a workflow you cannot complete.
- Include the exact tag or commit and a minimal example with synthetic names and data. A screenshot should show only the affected control.
- Keep one change per pull request. Describe the user-visible result, verification, any steps you skipped and any new access or local writes.

## Run locally

Use Windows, Git, PowerShell and Node.js 22.16 or later. From the repository root, install the locked dependencies and generate a read-only preview with sample data. Open the local URL printed by the command. This preview does not require Orca or live Bots.

```powershell
npm ci
npm run preview
```

For host integration, use Orca ≥ 1.4.291 with Node SQLite and the local CLI. The documented test version is 1.4.324. Use a disposable profile for integration work. Avoid live assignments, shared account pools and production services.

## Inspect a clean export

Orca can reject a development directory with more than 2,000 entries. From a trusted checkout, export the tracked files from the current commit into a new temporary directory. This leaves your dependencies and working files in place.

```powershell
$export = Join-Path ([IO.Path]::GetTempPath()) ("podweft-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $export | Out-Null
$zip = Join-Path $export 'source.zip'
$plugin = Join-Path $export 'plugin'
git archive --format=zip --output=$zip HEAD
if ($LASTEXITCODE -ne 0) { throw 'git archive failed' }
Expand-Archive -LiteralPath $zip -DestinationPath $plugin
orca plugin inspect $plugin --json
```

This checks **HEAD** only. Uncommitted edits and future changes to the checkout do not appear in the export. For hot reload, follow [development loading](README.md#install-podweft) in a trusted, clean checkout. Do not enable multiple copies.

## Edit and verify

| Area | Source |
| --- | --- |
| Vue panel, translations and replay | `src/`, including `src/ui/i18n.ts` |
| Worker and Orca integration | `worker.ts`, `host/`, `library.ts` |
| Ledger, usage and scheduling | `engine/`, `scheduler/` |
| Bundled Bot guidance and tests | `skills/`, `tests/` |

Use `host/cli-contract.ts`, `host/items.ts` and `host/sessions.ts` for Orca response and database access. Test missing fields independently of version numbers. Worker and CLI queries share `engine/store.ts`. Keep the scheduler's explicit transaction boundaries so receipts are committed before a host call. The ledger encoder preserves historical fingerprint bytes, Unicode escapes and Windows FILETIME integers. Changing those formats requires compatibility tests against existing records.

Keep UI labels available in both languages and render user-provided strings as text. For scheduling changes, test successful handoff, incomplete evidence and duplicate delivery. Use temporary data. Never commit personal settings, local paths, private chats or credentials.

```powershell
npm run build
npm run check
node node_modules/playwright-core/cli.js install chromium
npm run test:panel
```

Run the Chromium install once per environment. For documentation-only changes, check the links, examples and relevant contract tests. Windows CI also measures coverage. See [development commands](README.md#development) for additional checks.

Commit regenerated `worker.mjs`, `src/panel.js` and `skills/rd-orchestrator/scripts/engine.cjs` alongside their source changes. Resolve conflicts in source and rebuild. Add user-visible changes to [Unreleased](CHANGELOG.md). Keep release tags unchanged.

## 中文

欢迎用中文或英文反馈。涉及敏感信息时，请先阅读[安全策略](SECURITY.md#中文)。

### 选择贡献范围

0.3.x 优先接受缺陷修复、兼容性、维护和回归测试。新增岗位、调度模式或权限前，建议先讨论使用场景。请分别使用缺陷、Orca 兼容性或功能建议表单，并提供版本和最小模拟示例。

### 在本机验证

1. 使用 Windows、Git、PowerShell 和 Node.js 22.16 及以上版本。在仓库根目录执行 `npm ci` 和 `npm run preview`，打开输出的本机地址。预览使用模拟数据，无需连接 Orca。
2. 宿主联调需要 Orca ≥ 1.4.291、Node SQLite 和本机 CLI。已验证版本为 1.4.324。使用隔离配置，避开真实任务、共享账号池和生产服务。若遇到 2,000 条目限制，请按[干净导出步骤](#inspect-a-clean-export)检查当前提交。导出不含未提交修改，也不会跟随源码热更新。
3. 页面改动需兼顾中英文，用户输入按文本渲染。调度改动请覆盖正常交接、证据缺失和重复投递。使用临时数据，不提交个人配置、路径、会话或凭据。
4. 按[构建与验证步骤](#edit-and-verify)执行构建、检查和面板测试。首次运行浏览器测试前安装 Chromium。纯文档改动核对链接、示例和相关契约测试即可。
5. 每个 PR 聚焦一项改动，说明验证结果、跳过项和权限变化。生成文件跟随源码提交，冲突时先解决源码再构建。用户可见改动写入[更新日志](CHANGELOG.md)的「未发布」部分。
