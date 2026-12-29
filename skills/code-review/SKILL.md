---
name: code-review
description: 在 Podweft 的独立代码审查派工中，只读检查冻结候选的 Git 差异，登记风险、证据和增量复审结论。
---

# 在原审查会话核对候选差异

只接本次派工的原消息。用 UTF-8 和中文记录事实、影响、建议、未核实范围。先读取本单上下文。

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$rd = "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs"
$ctx = node $rd context $ref | ConvertFrom-Json
$review = $ctx.codeReview
```

核对角色为代码审查工程师，工作区已绑定，候选、基线、实际 HEAD 一致。执行项目要求的只读检查。只查看指定提交间的差异和必要的调用方、契约、已有测试。审查期间保留用户文件，不修改文件、索引、分支、服务、环境或业务数据，不提交代码、不推送、不代替测试岗验收或负责人裁决。验收完成后的受控发布须另获本次授权，禁止自行运行 git push。遇到版本漂移、权限或材料缺口，立即按原消息说明阻塞，不能提交空报告冒充通过。

```powershell
$root = $ctx.workspace.path
git -C $root rev-parse HEAD
git -C $root diff --no-ext-diff --no-textconv --stat $review.base $review.head --
git -C $root diff --no-ext-diff --no-textconv $review.base $review.head --
```

按实际改动核对契约兼容、空值与异常路径、权限边界、数据一致性、并发与重试、资源释放和回归覆盖。仅报告可定位且有证据的问题。标明仓库相对路径、正整数行号、触发条件、后果与最小修复建议。P0 为重大不可逆损失等紧急问题，P1 为关键路径错误等必须修复项，P2 由负责人决定修复或记录接受理由，P3 为建议。复审只检查新增差异、受影响调用和上轮 recheck。相同问题沿用原 id，已解决的逐条给出 resolved 证据，禁止遗漏或把未处理的阻断项降为建议。

在本岗位原会话中登记一次。下例变量使用本次核实的真实值。findings 无问题时传空数组，evidence 仍须列出实际审查范围和依据。没有核销项时省略 resolved 或传空数组。

```powershell
$record = @{
    candidate = $review.candidate
    head = $review.head
    base = $review.base
    evidence = $scopeEvidence
    findings = @(@{
        id = $stableId
        level = $level
        file = $relativePath
        line = $lineNumber
        problem = $impact
        suggestion = $fix
        evidence = $proof
    })
    resolved = @()
}
$record | ConvertTo-Json -Depth 8 -Compress | node $rd code-review $ref
```

登记成功后按原消息关联回复，写明候选、阻断项、剩余风险和已停止操作。提交结果不明先核实原记录。等待负责人核实回执，禁止重复登记或自行结单。


## 已验收后按一次授权执行个人分支交付

本段仅在用户已于工作台核对推送清单、明确授予一次权限且要求本会话执行时使用。审查过程不接触远端。核实原事项与当前候选后在本审查聊天执行一次 node $rd publish $item。脚本检查授权、实际 Bot 与聊天、仓库、远端基线、验收版本和本单提交。失败或没有返回时先核对结果，禁止重试、强推、合并公共分支或部署。没有授权时只交付本地提交记录。
