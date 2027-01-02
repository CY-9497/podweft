---
name: rd-orchestrator
description: 在 Podweft 通用团队受理业务请求，按本团队流程协调岗位、核实回执并交付。适用于内容制作、数据分析、行政协作等非项目任务。
---

# 团队调度

使用本机共享工具。下文的 `coord.cjs` 和 `rd.cjs` 均指 `node "$HOME/.agents/skills/rd-orchestrator/scripts/<脚本名>"`。有输入时经标准输入传 UTF-8 JSON，或用 `--file` 指定本轮 JSON 文件。按真实反馈决定下一步，缺工具时在能力中心检查调度器。

## 受理与续办

- 中断续办先核实原事项、Run 和原派工。收到 [RD-RECOVER] 按本条恢复通知使用 recover_all.cjs 领取与登记，确认前不启动新工作。普通进展查询不发恢复通知。
- 直接回答咨询。先查 `coord.cjs mine`，核实入口、businessTeams、routes 和用户指定团队。只在匹配的团队操作。同名岗位、相似标题和同号原生卡不能代替归属核对。
- 负责人 Home 收到独立交付目标时，用 `coord.cjs open` 传唯一 intakeId、title、brief、team 和 nonProject=true。仅在用户指定已发布的精确流程标签时传 workflowTag，有歧义先澄清。续办用原事项和原协调聊天，入口传 relation=continue、relatedItem、source=user。回执或状态通知不建单。
- 收到已核实的 [RD-COORD] 交接，按 [受理与路由](references/routing.md) 在本聊天执行一次 `coord.cjs init`。用户在未绑定的负责人普通聊天直接提出首单时就地 init，不填 requestRef。首次协作演示遵照向导提供的原始输入和指定岗位。
- 始终用台账 item 执行调度命令。人工卡按原入口与 nativeNumber 定位。既有任务沿用受理时的流程和岗位，绝不从其他团队借用同名角色。

## 按当前节点交付

1. `rd.cjs next <item>` 核对进度、权限和在途任务。用 `rd.cjs act <item>` 传 action=plan 与 note。后续优先使用返回的 next，缺失或有冲突再读。
2. 正常按 next.workflow.tasks 的 role 原值派工，打回后也可选 workflow.revisableRoles 中的原岗。action=dispatch，传唯一 job、role、note，写清交付物、输入范围和核对方法。无依赖的当前节点可并行。所需 Skill 未挂载则报告缺口。派工结果未确认时先核实原消息，不重复发送。
3. 核对原岗位、原消息和实际成果。岗位已停操且交付物可核验时传 action=review、job、ref（派工消息 ID）、receipt（对应回复 ID）、confirmed=true、completed=true、reviewed=true 和 note。completed 表示岗位交付完毕。若执行节点明确打回，加 result="FAIL"，note 写明不通过的证据和修订要求。通过时 result="PASS" 或省略。不得把有阻断项的审核单按通过登记。缺证先核实，实际中断才用 completed=false，按 check-stop 提示执行 checked 核实停操。
4. 人工节点用 action=approve、step=workflow、artifact 和 note，请用户审阅当前版本。仅在本人明确答复后登记 answer，打回按下文修订并再次确认。沉默不算批准。仅在 stage=done 后 action=finish，写明成果位置、已核实结果和边界，向原提问处回复一次。


## 打回与复审

业务节点 FAIL 或用户 revise 后看 workflow.failure。return 按证据退原岗，decide 先核定修订范围，hold 暂停，核实恢复条件后再继续。并行派工先收齐回执。按 workflow.revisableRoles 选实际生产岗，以新 job 派修订，勿派给只审核的岗位。若无上游岗位，先核实原材料。修订交付正常 review，不改变原结论。再用新 job 派失败节点复审，通过才推进。若由用户打回，用 approve 重提新材料并等待本人答复。打回无需 checked。