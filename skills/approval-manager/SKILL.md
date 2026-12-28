---
name: approval-manager
description: Orca 研发总负责人在受理时选择审批节点，核实人工批准、打回、暂缓、取消、增量变更和超限返工时使用。只在原需求负责人聊天更新原卡。
---


**远程环境更新逐次确认。** 本机项目构建和进程更新按交付规则直接执行，不走环境审批。 所有规模、auto 模式和紧急恢复均遵守 ../rd-orchestrator/references/operations.md。Jenkins 触发和重跑、K8s 发布、重启、扩缩容、回滚、配置变更须先在原单问用户。operations 为单次专用审批，不能作为普通设计审批预批。仅明确同意本次变更才可取用一次。取消该更新只放弃本次操作，原需求继续。
# 审批只确认真正需要决定的内容

原型设计与交互稿由前端自检后直接交用户确认，不派测试工程师，不增加独立测试或验收等待。只有进入真实业务编码、服务与数据联调阶段才按原研发规则安排测试。

负责人受理时结合用户和项目要求为 coord.cjs open 或 init 传 size、hasUI、reviewMode 和必要的 requiredSteps。脚本仅执行传入规则，用户无需说参数。旧单查 show，不追造历史审批。缺规模兼容为 M，合办默认为 S，新单应明确分级。

- S 微小，文案、样式或单点可逆配置。M 一般，局部功能或常规修复。默认不加人工步骤。重要取舍、风险或用户要求时加指定项。操作授权、项目强制审批仍保留。
- L 较大，跨层且交付复杂，默认需求与原型合审 experience，无界面为 requirements，再审 solution。XL 新模块或系统级变更，requirements → prototype（无界面跳过）→ solution。必要时 reviewSteps 加 architecture 单审关键取舍。solution 即一份技术设计与代码实施计划。
- smart 按上述执行。staged 逐阶段。specified 采用明确指定节点。auto 只在用户授权内简化。后两者附 reviewReason。requiredSteps 追加项目或用户强制节点，自动模式也要执行。不得以低风险名义绕开必要确认。审批范围不代表推送或上线授权。
- plan 期可派分析、设计、只读核查或临时独立原型。只申请必需资源，待审前结束相关派工和租用。负责人先自审，写结论、材料版本和需选事项。在本单 rd.cjs apply 发 review，带 step、artifact、note。返回的 approval.id 标识本次请求。检查原生卡 needs-you、材料和选项，按 progress-report 核实同步。不要代用户同意。

## 处理反馈

由当前负责人核实用户真实答复、事项、需求版本、对应材料和审批编号。把真实回复唯一引用带入 answer，传 request、replyRef、verified=true、choice 和 note。脚本核对归属和引用，无法独立判定消息内容。无明确答复保持等待，沉默、其他卡的答复和工具成功均不构成审批。材料变了重新提审。

- approve 仅放行该节点。若返回 prepare-review，用 reviewStep 确定下一项，review 保留完整分级和审批进度。原岗准备对应材料，所有必要节点通过才 build。revise 打回，按意见在原岗原聊天修订同一步并重新 review，禁止整单回退。hold 暂缓并保留原请求，待新答复，不占执行资源。cancel 普通审批取消本单，增量则仅放弃本次变更。暂缓后卡面重新呈现同一请求。若明确取消整个需求而非仅当前变更，核实后 cancel 传 wholeTask=true。核实原生状态后 sync。若有 cardNotice 只补卡面差异，勿重放业务事件。
- 晚期变更用 change。传 origin、完整 criteria、affected、impact、note 和 artifact。说明旧新差异、已完成工作、受影响文件/契约、补验范围。无已审冲突、无删项且用户已明确的低风险补充可 risk=low 与 reviewed=true，强制项用 required=true。其他情况在原卡发起增量确认。在途返回 deferred 就保留原工作，核实已停的影响部分，等安全点重新提交合并后的差异。打回后先改差异材料，再 change 重提。批准后保留旧审批与已完成成果，用新候选覆盖受影响验证和关联回归，未影响项核实后引用。不要让旧测试直接代表新版本。
- 同一失败项或同因再失败，负责人核证后 ruling。三轮耗尽保持 decision，若有新方案用 repair-review 传 artifact、note。用户批准只给一次额外修复，负责人还须按新依据 ruling，失败再次停住。不得自行无限延长。环境故障另记 BLOCKED。
