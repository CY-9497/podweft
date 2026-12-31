---
name: approval-manager
description: 通用团队处理人工确认、修订、暂缓与取消时，在原事项核实本人决定。
---

# 人工确认

先核实本团队原事项、当前流程节点、交付物版本、负责人和已批准范围。例行工作依已有授权继续。流程要求人工确认时，任何岗位都不得代批。

- 负责人在原协调聊天用 `node "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs" act <item>` 传 action=approve、step=workflow、artifact、note。给出成果位置、关键变化和需要决定的内容，保存返回的 approval.id。
- 只接受当前材料对应的用户本人明确答复。核对原始消息、事项、请求编号和版本。用同一脚本的 apply 传 op=answer、唯一 event、item、version、rev、request、真实 replyRef、verified=true、choice 和 note。沉默、转述或其他事项的批准均不生效。
- approve 继续到下一节点。revise 保留已通过的工作，把具体意见交原作者修改并重新提审。hold 保留待决项，说明恢复条件。cancel 先核实取消范围。答复不清或材料有变化时重新确认。

内部确认不自动授权向外发布、发信或共享文件。
