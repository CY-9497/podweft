# macOS 调度命令

使用当前 Orca 实例的 CLI、同一账户和 zsh。其他参考页的 PowerShell 代码块仅供核对字段。不要在 zsh 执行 PowerShell 或安装额外命令框架。以下变量只在当前 shell 有效。

```zsh
s="$HOME/.agents/skills/rd-orchestrator/scripts"
rd="$s/rd.cjs"
node --disable-warning=ExperimentalWarning "$s/coord.cjs" mine
```

上面的 mine 仅供负责人查看本团队。岗位会话直接用派工中的原消息 ID 执行 `node --disable-warning=ExperimentalWarning "$rd" context "$ref"`。确认 Bot 所在 shell 能执行 Node.js 22.16+ 和 Git。若存在多个 Orca 安装，核实当前实例的 ORCA_CLI_COMMAND 绝对路径。非默认数据目录使用同一实例的 ORCA_USER_DATA_PATH。路径和参数单独加双引号。

## 提交和核对

将本次实际参数写入自己的 UTF-8 JSON 临时文件。PowerShell 的哈希表对应 JSON 对象，数组对应 JSON 数组。负责人按事项号用 `node --disable-warning=ExperimentalWarning "$rd" act "$item" --file "$file"`。岗位按原消息 ID 用 `node --disable-warning=ExperimentalWarning "$rd" handoff "$ref" --file "$file"`。test-plan、observe 和 test-results 同样接收 --file。每次只执行本次需要的命令，核实返回值后回收本人的临时文件。投递不明先查原消息，不重发。

实测前后以 `/bin/ps -p "$pid" -o pid= -o lstart=` 核对进程，用 `/usr/bin/shasum -a 256 "$artifact"` 核对构建产物。进程启动时间精度为秒。工作树占用核对依赖 ps 和 lsof，权限受限或超时保留工作树。无需主动提权。

仅在负责人需要全量核对本机索引时用 `node "$rd" refresh-native "$manager"`，manager 为当前团队入口 Bot 完整名称。全部分页核实后才更新本地索引。随后用 `node "$rd" pending` 查看待核对项。
