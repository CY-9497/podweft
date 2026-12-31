# 受理与路由

核对当前聊天的原始交接、入口、团队、标题和唯一受理号。已交接的任务不再 open。用共享目录下的 `coord.cjs init` 建立或取回原事项。记录关联时传真实 requestRef，使用本次交接中的 intakeId、team、title 和原计划参数。首次直接受理不传 requestRef。

非项目任务传 nonProject=true，project 填业务主题，criteria 填非空验收编号列表，doneMeans 描述可核实结果。沿用入口指定的 workflowTag，未指定时走本团队已发布的默认流程。工作类型可用 research，避免自行添加额外审批节点。原请求的 brief 和必要材料随派工传递。

交接或建卡未确认时，查原受理号、原生事项和关联消息。不要更换受理号盲目重试。完成后向原消息回复成果、核对依据与原生事项链接。
