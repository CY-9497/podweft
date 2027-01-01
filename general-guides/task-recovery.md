---
name: task-recovery
description: 通用团队在聊天中断、回执未确认、岗位暂不可用或任务暂缓后核对原进度并续办。
---

# 从原事项继续

## 恢复通知

工具位于 `$HOME/.agents/skills/rd-orchestrator/scripts/recover_all.cjs`，用 Node.js 调用。只读核对用 `scan`。仅用户明确要求恢复时，由原入口 Home 核对团队和台账事项号，再按单执行 `notify --item <事项号>`。共用入口时逐单核实，不能凭同号原生卡或相似标题选择。

收到 [RD-RECOVER] 后核实来源，在原负责人协调会话用 `take <事项号> --notice <通知号> --message <本条恢复问题的原始消息ID>` 领取。未成功领取不得继续操作。核实现场后用 `finish <事项号> --notice <通知号> --outcome <continued|running|waiting|blocked|done>` 登记实际结果并关联回复一次。finish 只登记恢复情况。Home 核实回执后用 `confirm <事项号> --notice <通知号> --message <同一恢复问题ID>` 确认。投递或执行情况不明时保留现场，勿重发。

## 核对现场

先用 `node "$HOME/.agents/skills/rd-orchestrator/scripts/coord.cjs" mine` 核实本团队原事项、协调聊天和在途工作。只处理用户指定范围。用同目录的 `rd.cjs next <item>` 核对当前节点、原派工消息、真实回执、成果版本和待确认项。

- 任务仍在进行时不重复派发。投递状态未知时先查原聊天和关联回复，不能把未确认当作失败。已收到成果只补核验，已核验的步骤不重做。
- 需要人工决定时保持等待，不能沿用其他任务的答复。用户取消或已结束的任务不主动重启。
- 确认旧执行已停止后，沿用原协调聊天和原岗位续办。原聊天不可用时，先确认归属、已完成工作和可用材料。无法验证时说明阻塞，避免产生重复操作。
- 汇报已恢复的步骤、尚缺的输入、待确认项与下一个动作。不要批量唤醒其他团队。
