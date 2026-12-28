---
name: environment-diagnosis
description: 需要区分本机与远程环境、查 Jenkins 构建、K8s 工作负载、Nacos 有效配置、日志或上游依赖时使用。
---


本技能只读。目标信息来自 ~/.orca-rd/environments.json，站点凭据沿用独立站点引用，不输出登录资料。Jenkins 即使只点构建或重跑也可能直接部署。每次更新前，包括 K8s 重启、回滚和配置调整，必须由本单负责人按 ../rd-orchestrator/references/operations.md 询问用户并得到对本次目标和版本的明确答复。岗位不得直接写入或代替批准。
# 先定位真实运行对象

通过本机 ~/.agents/skills/rd-orchestrator/scripts/rd.cjs environment 的 UTF-8 JSON 标准输入查询。传 projectId 返回该项目可选入口。再加 environment 或明确的 entry（仅协议、主机、端口）读取登记值。按需加 system 取 jenkins、k8s 或 nacos。脚本只读本地配置。派工按本轮 context.environment 复核。入口与派工不符先反馈，不自行改用回源站点。

- 本机 Nginx 根据 localAI 判断本地服务范围，其余请求沿 fallback 和 upstream 查证。相同端口、共享网关或同一命名空间都不足以确定目标服务。
- 新功能未生效，核对 Git 提交、Jenkins 实际构建参数和产物、K8s 部署镜像及运行实例。服务故障按请求时间、路由、工作负载和容器日志定位。仅提取有关时间窗的脱敏错误，核对副本及重启时间。
- 配置不符，核对应用实际启动参数、激活环境、Nacos 地址、Namespace、Group、Data ID 和覆盖顺序。不把候选配置当成运行事实。无权限查看实例时标明还缺什么证据。
- 只读查证。系统地址由 ~/.orca-rd/environments.json 统一登记。账号池引用仅提示站点，登录沿用 resource-manager 与项目规定，账号是否可用按 rd.cjs accounts 核实。不要读取或转发凭据。没有映射就标记待核实，不能套用其他项目的服务或身份。
- 记录实际环境、运行版本、关键差异和下一步。修改配置、触发构建、重启或发布均须另有本轮授权。
