// Shared by the worker and webview. Only the request number may be interpolated.
export const configMessages = {
  pool_name: {
    zh: '账号池名称无效',
    en: 'Invalid account pool name.',
  },
  pool_id: {
    zh: '账号池代号无效',
    en: 'Invalid account pool ID.',
  },
  site_origin: {
    zh: '站点应为 HTTP(S) 根地址，不含登录信息、路径或参数',
    en: 'Use an HTTP(S) site root without credentials, paths or parameters.',
  },
  pool_config: {
    zh: '请检查 pools 或 authDomain 配置',
    en: 'Check pools and authDomain in the account pool configuration.',
  },
  pool_layout: {
    zh: '站点或分组重复，或账号池格式异常',
    en: 'Check the pool format and remove duplicate sites or groups.',
  },
  pool_domain: {
    zh: '请检查资源池的统一认证域',
    en: 'Check the shared sign-in domain for the resource pool.',
  },
  login_format: {
    zh: '登录资料格式异常，未保存',
    en: 'Invalid sign-in details. Nothing was saved.',
  },
  account_id: {
    zh: '账号代号无效',
    en: 'Invalid account ID.',
  },
  account_duplicate: {
    zh: '同一池中不能重复登记账号',
    en: 'An account can appear only once per pool.',
  },
  config_redirect: {
    zh: '配置路径已重定向，未写入',
    en: 'The configuration path was redirected. Nothing was written.',
  },
  config_keys: {
    zh: '配置文件包含重复或无效字段',
    en: 'Remove duplicate or invalid configuration keys.',
  },
  config_object: {
    zh: '配置文件应为对象',
    en: 'The configuration must be a JSON object.',
  },
  config_format: {
    zh: '请核对本机配置文件格式',
    en: 'Check the format of the local configuration file.',
  },
  field_format: {
    zh: '字段格式不正确',
    en: 'Invalid field format.',
  },
  field_required: {
    zh: '请补充必填字段',
    en: 'Fill in the required fields.',
  },
  field_range: {
    zh: '数量和分钟应为 1 到 999 的整数',
    en: 'Enter a whole number from 1 to 999 for counts and minutes.',
  },
  site_url: {
    zh: '请使用 HTTP(S) 地址，不要包含凭据、查询参数或片段',
    en: 'Use an HTTP(S) URL without credentials, query parameters or fragments.',
  },
  key_format: {
    zh: '标识仅允许字母、数字、点、下划线及短横线',
    en: 'Use only letters, digits, dots, underscores and hyphens in IDs.',
  },
  key_conflict: {
    zh: '标识重复或原记录已变更',
    en: 'This ID already exists or the original record changed.',
  },
  project_environment: {
    zh: '目标环境未允许此项目，请先检查环境关联',
    en: 'Check that the environment allows this project.',
  },
  branch_conflict: {
    zh: '个人分支和远程主分支应分开',
    en: 'Choose different personal and integration branches.',
  },
  branch_format: {
    zh: '请检查 Git 远程名及分支名',
    en: 'Check the Git remote and branch names.',
  },
  repository_path: {
    zh: '请输入仓库的本机绝对路径',
    en: 'Enter the absolute local path to the repository.',
  },
  project_duplicate: {
    zh: '仓库、项目名或别名已在其他项目使用',
    en: 'Another project already uses this repository, name or alias.',
  },
  pool_missing: {
    zh: '资源池不存在',
    en: 'Resource pool not found.',
  },
  review_policy: {
    zh: '无效的代码审查策略',
    en: 'Invalid code review policy.',
  },
  jenkins_job: {
    zh: 'Jenkins 任务请填写目录/任务名或 /job/目录/job/任务名/',
    en: 'Use folder/job-name or /job/folder/job/job-name/ for the Jenkins job.',
  },
  service_format: {
    zh: '服务请按 主机/端口 填写，多个服务用逗号分隔',
    en: 'Use host/port and separate services with commas.',
  },
  project_id: {
    zh: '关联项目请使用项目标识',
    en: 'Use project IDs for linked projects.',
  },
  environment_default: {
    zh: '请保留将当前环境作为默认值的项目',
    en: 'Keep projects that use this environment by default.',
  },
  endpoint_in_use: {
    zh: '已有系统必须保留入口地址',
    en: 'Keep the URL of the existing system.',
  },
  endpoint_required: {
    zh: '请填写对应系统的入口地址',
    en: 'Enter the URL for this system.',
  },
  system_conflict: {
    zh: '目标系统名称冲突',
    en: 'The target system name is already in use.',
  },
  site_required: {
    zh: '请使用完整站点根地址',
    en: 'Enter the full site root URL.',
  },
  domain_format: {
    zh: '统一认证域使用小写字母、数字、点、短横线或下划线',
    en: 'Use lowercase letters, digits, dots, hyphens or underscores for the sign-in domain.',
  },
  domain_confirm: {
    zh: '认证域为所有站点共享，请确认变更范围',
    en: 'Confirm the change to the sign-in domain shared by all sites.',
  },
  domain_busy: {
    zh: '存在占用、待核实或排队账号，暂不可改认证域',
    en: 'Resolve busy, unverified or queued accounts before changing the sign-in domain.',
  },
  domain_legacy: {
    zh: '认证域已用于旧版代号池',
    en: 'A legacy ID pool already uses this sign-in domain.',
  },
  pool_duplicate: {
    zh: '此站点已配置资源池',
    en: 'A resource pool already exists for this site.',
  },
  site_changed: {
    zh: '原站点已变更',
    en: 'The original site changed. Refresh and check it.',
  },
  account_review: {
    zh: '待核实账号请选择保留、确认可用或停用',
    en: 'Choose whether to keep, enable or disable the unverified account.',
  },
  account_busy: {
    zh: '账号正在占用，任务释放后才能确认可用',
    en: 'Wait for the task to release this account before marking it available.',
  },
  account_changed: {
    zh: '账号状态已变化，请刷新核对',
    en: 'The account status changed. Refresh and check it.',
  },
  account_enable: {
    zh: '请选择是否启用',
    en: 'Choose whether to enable this account.',
  },
  account_shared: {
    zh: '该账号同时用于其他站点。请确认统一认证域范围的启用或停用。',
    en: 'Confirm the status change across all sites in this sign-in domain.',
  },
  logout_missing: {
    zh: '该条记录缺少退出事件，请核对调度台账',
    en: 'The sign-out event is missing. Check the scheduler ledger.',
  },
  review_changed: {
    zh: '待核实记录已变更，请刷新',
    en: 'The pending review changed. Refresh and check it.',
  },
  pool_select: {
    zh: '请选择已有账号池',
    en: 'Select an existing account pool.',
  },
  legacy_pool: {
    zh: '代号池仅支持维护备注和状态',
    en: 'Only notes and status can be edited for legacy ID pools.',
  },
  pool_required: {
    zh: '请先建立登录站点资源池',
    en: 'Create an account pool for the sign-in site first.',
  },
  username_format: {
    zh: '账号名称不能包含空白或斜杠',
    en: 'Account names cannot contain spaces or slashes.',
  },
  account_missing: {
    zh: '原账号未找到，请刷新',
    en: 'Original account not found. Refresh and check it.',
  },
  identity_busy: {
    zh: '账号正在使用，释放后可更换登录名或站点',
    en: 'Wait for the account to be released before changing its name or site.',
  },
  identity_review: {
    zh: '请先确认待核实账号的状态，再更换身份',
    en: 'Verify the account status before changing its identity.',
  },
  password_required: {
    zh: '更换登录站点或账号时需要重新输入密码',
    en: 'Re-enter the password when changing the site or account.',
  },
  target_busy: {
    zh: '目标账号被占用或待核实',
    en: 'The target account is busy or awaiting verification.',
  },
  username_duplicate: {
    zh: '该站点已有同名账号',
    en: 'This site already has an account with that name.',
  },
  password_invalid: {
    zh: '请填写有效登录密码',
    en: 'Enter a valid password.',
  },
  save_confirm: {
    zh: '请核对本次保存内容',
    en: 'Review the changes before saving.',
  },
  ledger_required: {
    zh: '找不到本机调度台账，请先初始化研发团队',
    en: 'Initialize the development team to create a local ledger.',
  },
  config_stale: {
    zh: '配置已被其他窗口修改，关闭表单并刷新后再试',
    en: 'Another window changed the settings. Close the form and refresh before trying again.',
  },
  operation_input: {
    zh: '操作参数不完整',
    en: 'Required fields are missing for this operation.',
  },
  operation_unsupported: {
    zh: '不支持此操作',
    en: 'Unsupported operation.',
  },
  project_busy: {
    zh: '项目仍有关联的未结事项 #{item}，修改会使其工作区基线失效，请在结单后保存',
    en: 'Wait until request #{item} closes. This change would invalidate its workspace baseline.',
  },
  environment_busy: {
    zh: '事项 #{item} 正在使用此环境或等待运维确认，请完成后再改',
    en: 'Request #{item} is using this environment or waiting for operations approval. Wait until it finishes.',
  },
  file_changed: {
    zh: '文件已变化，请核对后重试',
    en: 'The file changed. Check it before trying again.',
  },
  workflow_missing: {
    zh: '请先初始化本机调度台账',
    en: 'Initialize the local scheduler ledger first.',
  },
  workflow_stale: {
    zh: '配置已变化，请刷新后确认',
    en: 'Workflow settings changed. Refresh and review the current version.',
  },
  workflow_order: {
    zh: '同组岗位不可重复。负责人仅放首尾并单独成组。独立验收和代码审查放在开发后，与开发分组且各只安排一次。',
    en: 'Use each role once per group. Put the lead alone at the start or end. Schedule verification and review only once each, after development in separate stages from it.',
  },
  workflow_roles: {
    zh: '请使用已启用且可派工的岗位，独立验收选择测试工程师',
    en: 'Choose enabled roles that can receive assignments. Select the test engineer for independent verification.',
  },
  config_read: {
    zh: '无法读取资源配置，请检查本机台账和配置文件。',
    en: 'Cannot read resources. Check the local ledger and configuration files.',
  },
  config_write: {
    zh: '无法确认保存结果，请刷新核对，不要重复提交。',
    en: 'Save unconfirmed. Refresh and verify the result before submitting again.',
  },
} as const

export type ConfigCode = keyof typeof configMessages
export type ConfigError = { error: string; code?: ConfigCode; item?: number }

export function configMessage(code: ConfigCode, language: 'zh' | 'en', item?: number) {
  return configMessages[code][language].replace('{item}', Number.isSafeInteger(item) ? String(item) : '?')
}
export function configFailure(code: ConfigCode, item?: number) {
  return { code, error: configMessage(code, 'zh', item), ...(Number.isSafeInteger(item) ? { item } : {}) }
}
// An older worker may still be serving an open panel during an update.
export function configErrorText(result: Partial<ConfigError>, language: 'zh' | 'en') {
  if (result.code && Object.hasOwn(configMessages, result.code))
    return configMessage(result.code, language, result.item)
  const old = Object.values(configMessages).find((m) => m.zh === result.error)
  if (old) return old[language]
  return language === 'zh' && result.error
    ? result.error
    : language === 'zh'
      ? '请刷新并核对配置。'
      : 'Refresh and check the configuration.'
}
