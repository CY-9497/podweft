"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target2, all) => {
  for (var name in all)
    __defProp(target2, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key9 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key9) && key9 !== except)
        __defProp(to, key9, { get: () => from[key9], enumerable: !(desc = __getOwnPropDesc(from, key9)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target2) => (target2 = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target2, "default", { value: mod, enumerable: true }) : target2,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// scheduler/cli.ts
var cli_exports = {};
__export(cli_exports, {
  main: () => main2
});
module.exports = __toCommonJS(cli_exports);
var import_node_path15 = require("node:path");
var import_node_fs13 = require("node:fs");

// scheduler/roles.ts
var PHASES = {
  integrate: "待集成",
  queued: "排队",
  plan: "方案",
  build: "开发",
  test: "验收",
  fix: "返工",
  diagnose: "定位",
  escalate: "负责人裁决",
  blocked: "阻塞",
  paused: "暂停",
  decision: "待决策",
  done: "完成",
  canceled: "取消"
};
var ENGINEERS = /* @__PURE__ */ new Set(["前端工程师", "后端工程师"]);
var REVIEWER = "代码审查工程师";
var QA = "测试工程师";
var OPS = "实施运维工程师";
var SPECIALISTS = /* @__PURE__ */ new Set([
  ...ENGINEERS,
  QA,
  REVIEWER,
  OPS,
  "需求分析师",
  "架构师",
  "文档工程师"
]);

// engine/domain-error.ts
var DomainError = class extends Error {
};

// scheduler/collections.ts
var import_node_util = require("node:util");
var ValueError = class extends DomainError {
  constructor(s, reason = "operation_blocked", field3, completed) {
    super(s);
    this.reason = reason;
    this.field = field3;
    this.completed = completed;
    this.name = "ValueError";
  }
  reason;
  field;
  completed;
};
var Exit = class extends Error {
  constructor(status4) {
    super("exit");
    this.status = status4;
  }
  status;
};
var CliError = class extends ValueError {
  code;
  constructor(err, reason = "orca_rejected") {
    super(
      String(err?.code || "Orca CLI") + " " + String(err?.message || "请求失败").slice(0, 320) + " 请先核对实际结果，不要重复发送",
      reason
    );
    this.code = err?.code;
  }
};
function ensure(ok, why, reason) {
  if (!nonempty(ok)) throw new ValueError(why, reason);
}
var sensitiveText = /(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?:\/\/[^/\s]*@|[?&]\S+=|sk-[A-Za-z0-9_-]{12,})/i;
function textProblem(v, limit) {
  if (typeof v !== "string" || !v.trim()) return "empty";
  if ([...v].length > limit) return "too_long";
  if (sensitiveText.test(v)) return "redact";
}
function safeText(v, n = 300) {
  ensure(!textProblem(v, n), "请用脱敏短文本或本地材料位置", "invalid_text");
  return String(v).trim();
}
var isKind = (v, k) => k === "dict" ? !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Set) && !Buffer.isBuffer(v) : k === "int" ? Number.isSafeInteger(v) || typeof v === "bigint" : k === "bool" ? typeof v === "boolean" : k === "list" ? Array.isArray(v) : k === "str" ? typeof v === "string" : k === "ValueError" ? v instanceof ValueError : typeof v === k;
function nonempty(v) {
  if (!v) return false;
  if (Array.isArray(v) || Buffer.isBuffer(v)) return v.length !== 0;
  if (v instanceof Map || v instanceof Set) return v.size > 0;
  return typeof v !== "object" || v.constructor !== Object || Object.keys(v).length > 0;
}
var str = (v) => v instanceof Error ? v.message : v === null ? "None" : v === true ? "True" : v === false ? "False" : String(v);
var int = (n) => {
  if (typeof n === "string" && !/^[+-]?\d+$/.test(n.trim()) || n == null || !Number.isFinite(Number(n)))
    throw new ValueError("需要整数");
  return Math.trunc(Number(n));
};
var equal = (a, b) => a === b || (0, import_node_util.isDeepStrictEqual)(a, b);
function at(v, k) {
  if (v != null && Object.hasOwn(Object(v), k)) return Reflect.get(Object(v), k);
  throw new ValueError(
    "缺少字段 " + String(k).slice(0, 80),
    "missing_field",
    String(k).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80)
  );
}

// scheduler/transfer.ts
var transferFields = [
  "root",
  "baseline",
  "candidate",
  "setup",
  "command",
  "entry",
  "changed",
  "limits",
  "evidence",
  "cache"
];
function explain(issues, limit, lang) {
  const descriptions = lang === "en" ? {
    empty: "provide a non-empty string",
    too_long: "limit " + limit + " characters",
    redact: "omit credentials and query strings or use a local reference",
    encoding: "check encoding and submit UTF-8 with --file"
  } : {
    empty: "请填写非空字符串",
    too_long: "最多 " + limit + " 字",
    redact: "去掉凭据和查询串，或改填本地材料位置",
    encoding: "疑似编码损坏，请核对原文，保存为 UTF-8 后使用 --file 重新登记"
  };
  return issues.map(({ field: field3, code }) => field3 + " " + descriptions[code]).join(lang === "en" ? ". " : "。");
}
var TextInputError = class extends ValueError {
  constructor(issues, limit) {
    super(explain(issues, limit, "zh"), "invalid_text", issues.length === 1 ? issues[0].field : void 0);
    this.issues = issues;
    this.limit = limit;
  }
  issues;
  limit;
  english() {
    return explain(this.issues, this.limit, "en");
  }
};
function damaged(value) {
  return typeof value === "string" && (/\uFFFD|\?{5,}/u.test(value) || (value.match(/\?{3,}/g)?.length ?? 0) >= 2);
}
function checkDispatchNote(note) {
  const code = damaged(note) ? "encoding" : textProblem(note, 1e3);
  if (code) throw new TextInputError([{ field: "note", code }], 1e3);
}
function transfer(value) {
  if (!isKind(value, "dict") || !value || typeof value !== "object" || !Object.keys(value).length)
    throw new ValueError("请填写交接字段");
  const result3 = {};
  const issues = [];
  for (const [k, v] of Object.entries(value)) {
    ensure(
      transferFields.some((f) => f === k),
      "交接只接受 " + transferFields.join(", ")
    );
    const field3 = k;
    const code = damaged(v) ? "encoding" : textProblem(v, 500);
    if (code) issues.push({ field: field3, code });
    else result3[field3] = String(v).trim();
  }
  if (issues.length) throw new TextInputError(issues, 500);
  return result3;
}
function checkEncoding(field3, value) {
  if (damaged(value))
    throw new ValueError(field3 + " 疑似编码损坏，请核对原文，保存为 UTF-8 后使用 --file 重新登记");
}
function acceptTransfer(t, j, value) {
  if (!j.transfer && value === void 0) {
    if (ENGINEERS.has(j.role) && !j.parentRef && !j.jointCheck && ["build", "fix"].includes(t.stage))
      delete t.transfer?.[j.role];
    return;
  }
  ensure(
    ENGINEERS.has(j.role) && ["build", "fix"].includes(t.stage) && j.ref && !j.parentRef && !j.jointCheck,
    "仅接收本轮开发岗交接"
  );
  const details = j.transfer ?? transfer(value);
  if (j.transfer && value !== void 0)
    ensure(
      Object.entries(transfer(value)).every(([k, v]) => details[k] === v),
      "不得改写原开发交接"
    );
  (t.transfer ??= {})[j.role] = { version: t.version, scope: j.scope ?? t.criteria, ref: j.ref, details };
  if (t.sessionScope && details.cache && /@(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(t.sessionScope))
    t.setupHint = { key: t.sessionScope, version: t.version, cache: details.cache };
}
function saveTransfer(t, job, ref, actor, value) {
  const j = t.jobs[job];
  ensure(
    j && j.ref === ref && j.chat && j.chat === actor && t.chats?.[j.role] === actor && ENGINEERS.has(j.role) && !j.jointCheck && !j.parentRef && ["build", "fix"].includes(t.stage),
    "仅本轮在途开发岗可登记交接"
  );
  j.transfer = transfer(value);
}

// scheduler/command-examples.ts
var nodeCommand = "node --disable-warning=ExperimentalWarning";
var rdCommand = nodeCommand + (process.platform === "darwin" ? ' "$rd"' : " $rd");
function submissionHelp(argv, lang) {
  const [name, flag2, locale, language] = argv;
  if (name !== "handoff" && name !== "test-results" || flag2 !== "--help" || !(argv.length === 2 || argv.length === 4 && locale === "--lang" && language === lang))
    return;
  const usage2 = rdCommand + " " + name + " <ref> --file <UTF-8 JSON>";
  const hint = lang === "en" ? "Use the original assignment ID. Omit credentials and query strings." : "使用本次原消息 ID，去掉凭据和查询串。";
  if (name === "handoff") return { usage: usage2, hint, fields: transferFields, limit: 500 };
  return {
    usage: usage2,
    hint,
    fields: {
      results: {
        "<context.cases ID>": {
          via: "<channel>",
          status: "PASS | FAIL | BLOCKED | UNTESTED",
          actual: "<text>",
          evidence: "<text>"
        }
      }
    },
    limit: 500
  };
}

// host/cli-contract.ts
var CliShapeError = class extends CliError {
  constructor(issue2) {
    super(
      {
        code: "incompatible_output",
        message: "返回结构不兼容，请核对当前 Orca 与 CLI 版本。字段 " + issue2 + "。"
      },
      "orca_incompatible"
    );
    this.issue = issue2;
  }
  issue;
};
var hasReference = (value) => typeof value === "string" && !!value.trim();
var text = hasReference;
var flag = (value) => value === void 0 || typeof value === "boolean";
function isReadCommand([command2, sub, action2]) {
  return command2 === "status" || command2 === "plugin" && sub === "list" || command2 === "bot" && (sub === "list" || sub === "chats" && (!action2 || action2.startsWith("--")) || sub === "item" && (action2 === "list" || action2 === "show")) || command2 === "orchestration" && sub === "inbox";
}
function cliIssue(args, result3) {
  if (!isReadCommand(args)) return;
  const [command2, sub, action2] = args;
  if (command2 === "status") {
    if (typeof result3?.app?.running !== "boolean") return "app.running";
    if (result3.target && result3.target.kind !== "local") return "target.kind";
    if (!flag(result3.runtime?.reachable)) return "runtime.reachable";
  }
  if (command2 === "bot" && sub === "list") {
    if (!Array.isArray(result3?.bots)) return "bots";
    for (const bot of result3.bots) {
      if (!text(bot?.id)) return "bots[].id";
      if (!text(bot.name)) return "bots[].name";
      if (!flag(bot.paused)) return "bots[].paused";
    }
  }
  if (command2 === "plugin" && sub === "list") {
    if (!Array.isArray(result3?.plugins)) return "plugins";
    for (const plugin of result3.plugins) {
      if (!text(plugin?.pluginKey)) return "plugins[].pluginKey";
      for (const key9 of ["commands", "panels"]) {
        const entries3 = plugin[key9];
        if (entries3 != null && (!Array.isArray(entries3) || entries3.some((e) => !text(e?.id))))
          return "plugins[]." + key9;
      }
    }
  }
  if (command2 === "bot" && sub === "chats" && action2 !== "open") {
    if (result3?.bot != null && !text(result3.bot)) return "bot";
    if (!flag(result3?.truncated)) return "truncated";
    if (!Array.isArray(result3?.chats)) return "chats";
    for (const chat of result3.chats) {
      if (!text(chat?.id)) return "chats[].id";
      if (chat.title != null && typeof chat.title !== "string") return "chats[].title";
      if (!flag(chat.home) || !flag(chat.closed) || !flag(chat.self)) return "chats[].flags";
    }
  }
  if (command2 === "bot" && sub === "item" && (action2 === "show" || action2 === "list")) {
    const cards = action2 === "list" ? result3?.items : [result3?.item];
    if (!Array.isArray(cards)) return "items";
    for (const card2 of cards) {
      if (!Number.isSafeInteger(card2?.number)) return "item.number";
      if (!Number.isSafeInteger(card2.version)) return "item.version";
      if (!text(card2.status)) return "item.status";
      if (card2.updatedAt != null && !Number.isSafeInteger(card2.updatedAt)) return "item.updatedAt";
      if (card2.doneMeans != null && typeof card2.doneMeans !== "string") return "item.doneMeans";
      if (card2.title != null && typeof card2.title !== "string") return "item.title";
      if (card2.chat != null && !text(card2.chat.id)) return "item.chat.id";
      if (card2.owner != null && !text(card2.owner.botId)) return "item.owner.botId";
    }
    if (action2 === "list" && result3.nextCursor != null && typeof result3.nextCursor !== "string")
      return "nextCursor";
  }
  if (command2 === "orchestration" && sub === "inbox") {
    if (!Array.isArray(result3?.messages)) return "messages";
    for (const entry of result3.messages) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return "messages[]";
      for (const field3 of ["id", "run_id", "from_handle", "to_handle", "thread_id", "reply_to", "type"])
        if (entry[field3] != null && !text(entry[field3])) return "messages[]." + field3;
      if (entry.delivered_at != null && !Number.isFinite(entry.delivered_at) && !text(entry.delivered_at))
        return "messages[].delivered_at";
    }
  }
}

// host/run-inbox.ts
var inboxLimits = [100, 500, 2e3, 8e3];
function inboxArgs(run2, limit) {
  return ["orchestration", "inbox", "--run", run2, "--full", "--limit", String(limit)];
}
function inboxRows(box) {
  if (!Array.isArray(box?.messages)) throw new CliShapeError("messages");
  return box.messages;
}
function readInbox(cli2, run2, found) {
  let rows = [];
  for (const limit of inboxLimits) {
    rows = inboxRows(cli2(...inboxArgs(run2, limit)));
    if (rows.length < limit || found(rows)) break;
  }
  return rows;
}

// host/item-status.ts
function itemStatus(status4) {
  switch (status4) {
    case "working":
    case "in_progress":
      return "in-progress";
    case "needs_you":
      return "needs-you";
    case "cancelled":
      return "canceled";
    default:
      return status4;
  }
}

// engine/labels.ts
var STAGES = {
  queued: "待安排",
  plan: "方案",
  build: "实施",
  test: "验收",
  fix: "修复",
  escalate: "待裁定",
  diagnose: "定位",
  integrate: "集成",
  done: "已完成",
  decision: "待决定",
  blocked: "阻塞",
  canceled: "已取消",
  paused: "暂停"
};
var NATIVE = {
  done: "done",
  canceled: "canceled",
  "in-progress": "native",
  "needs-you": "decision",
  planned: "queued",
  waiting: "blocked",
  paused: "paused"
};
var OPS2 = {
  new: "受理需求",
  "restore-case-definitions": "恢复用例定义",
  plan: "确定方案",
  bind: "关联运行",
  workspace: "绑定工作区",
  append: "追加小项",
  change: "登记变更",
  revise: "修订范围",
  candidate: "提交候选",
  review: "提交审批",
  "workflow-skip": "申请调整流程节点",
  answer: "记录答复",
  build: "进入实施",
  verdict: "验收裁定",
  attach: "派工",
  release: "结束执行",
  escalation: "执行异常",
  checked: "核实现场",
  "code-review": "提交代码审查",
  "review-decision": "裁决审查意见",
  commit: "本地提交",
  integrate: "分支集成",
  transfer: "移交协调",
  cleanup: "回收工作区",
  decision: "待决定",
  paused: "暂停",
  blocked: "阻塞",
  resume: "恢复",
  independent: "转独立验收",
  ruling: "负责人裁定",
  route: "确认修复人",
  cancel: "取消",
  reopen: "续办",
  phases: "追加阶段",
  "phase-blocked": "登记阶段阻塞",
  handoff: "登记开发交接",
  checkpoint: "进展",
  unqueue: "退出排队",
  priority: "调整优先级",
  depend: "依赖变化",
  observe: "运行观测",
  guides: "更新约定"
};
var LEAD = "研发总负责人";
var ROLES = /* @__PURE__ */ new Set([
  LEAD,
  "需求分析师",
  "架构师",
  "前端工程师",
  "后端工程师",
  "测试工程师",
  "文档工程师",
  "实施运维工程师",
  "代码审查工程师"
]);
var valid = (x) => typeof x === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(x);
function ownership(t) {
  const links = /* @__PURE__ */ new Map();
  for (const c of [t.coordinatorChat, ...t.coordinatorHistory || []]) if (valid(c)) links.set(c, LEAD);
  for (const [role2, id] of Object.entries(t.chats || {})) if (valid(id)) links.set(id, role2);
  return links;
}
function text2(s, n = 120, multiline = false) {
  const v = String(s || "").trim().replace(/\r\n?/g, "\n").replace(multiline ? /[^\S\n]+/g : /\s+/g, " ");
  if (/(?:bearer\s|sk-[a-z0-9_-]{10}|(?:password|passwd|authorization|cookie|token|密码|密钥|api.?key)\s*[=:：]|https?:\/\/[^/\s]*@)/i.test(
    multiline ? v.replace(/\s+/g, " ") : v
  ))
    return "含敏感信息，已省略";
  return v.replace(/(https?:\/\/[^\s?]+)\?\S+/g, "$1").slice(0, n);
}
function display(s, n, multiline = false) {
  return text2(s, n, multiline).replace(/(?:(?<![a-z])[a-z]:[/\\]|file:\/\/\/|\/Users\/|\/home\/)[^\s，。；]*/gi, "本地文件").replace(/https?:\/\/[^\s，。；]+/gi, "链接").replace(
    /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:[a-z0-9_]+-)*[0-9a-f]{12,}|(?:msg|ctx|run|chat|dispatch|task)_[\w-]+/gi,
    ""
  );
}
var title = (s) => display(s, Infinity).trim().replace(/\s+/g, " ") || "未命名事项";
function cleanLabel(s, multiline) {
  return display(s, multiline ? Infinity : 2400, multiline).replace(/[（(]\s*(?:关联|续|来自|源)?\s*#\d+\s*[）)]/g, "").replace(/#\d+|(?<![a-z0-9])AC[-_]?\d+[a-z]?(?:[/、]\d+[a-z]?)*(?![a-z0-9])/gi, "").replace(multiline ? /[^\S\n]+/g : /\s+/g, " ");
}
var deliveryText = (s) => cleanLabel(s, true).trim();
function label(s, n = 160) {
  const v = cleanLabel(s, false).replace(/^[ /·，,。；：()（）-]+|[ /·，,。；：()（）-]+$/g, "");
  return v.slice(0, n).trimEnd() + (v.length > n ? "…" : "");
}
function secs(a, b) {
  const diff = (Date.parse(b || "") - Date.parse(a || "")) / 1e3;
  return Number.isFinite(diff) ? Math.max(0, Math.trunc(diff)) : null;
}

// engine/native-address.ts
var nativeNumber = (t) => t.nativeNumber ?? t.item;
var nativeOwner = (t) => t.nativeOwner ?? t.teamScope?.bots?.[LEAD]?.id;
var legacyOwner = (db) => db.one("SELECT data FROM config WHERE name='bot'")?.data;
function address(db, item) {
  const row = db.one("SELECT data FROM tickets WHERE id=?", item) ?? db.one("SELECT data FROM native WHERE id=?", item);
  return row ? JSON.parse(row.data) : { item };
}
var key = (owner2, n) => "podweft:card:" + JSON.stringify([owner2, n]);
function mappedItem(db, owner2, n) {
  const link2 = db.one("SELECT data FROM config WHERE name=?", key(owner2, n));
  if (link2) return Number(link2.data);
  const prior = address(db, n);
  if (db.one("SELECT id FROM tickets WHERE id=? UNION SELECT id FROM native WHERE id=?", n, n) && nativeNumber(prior) === n && (nativeOwner(prior) ?? legacyOwner(db)) === owner2)
    return n;
}
function allocateItem(db, owner2, n) {
  if (!owner2 || !Number.isSafeInteger(n) || n < 1) throw new DomainError("原生事项身份无效");
  const existing = mappedItem(db, owner2, n);
  const occupied2 = db.one("SELECT id FROM tickets WHERE id=? UNION SELECT id FROM native WHERE id=?", n, n);
  const item = existing ?? (occupied2 ? Number(
    db.one(
      "SELECT max(id) AS last FROM (SELECT max(id) id FROM tickets UNION ALL SELECT max(id) FROM native)"
    )?.last
  ) + 1 : n);
  if (!Number.isSafeInteger(item) || item < 1) throw new DomainError("本地事项编号无效");
  db.put(key(owner2, n), item);
  return item;
}

// engine/binding-policy.ts
var customRole = (role2) => /^custom:[^:\r\n]{1,60}$/u.test(role2);

// engine/role-binding.ts
function customBinding(t, role2) {
  return customRole(role2) && !!t.teamScope?.general && Object.hasOwn(t.teamScope.bots, role2);
}
function botName(t, role2) {
  const scope2 = t.teamScope;
  if (!scope2 || role2 === "Worker") return role2;
  if (role2 === LEAD) return scope2.bots[LEAD]?.name ?? LEAD;
  if (!ROLES.has(role2) && !customBinding(t, role2) || !Object.hasOwn(scope2.bots, role2))
    throw new DomainError("当前团队未发布该岗位的 Bot 绑定，请先核实分工");
  return scope2.bots[role2].name;
}
function matchesBinding(bots, name, id) {
  const matches2 = bots.filter((b) => b.name === name);
  return matches2.length === 1 && !matches2[0].paused && (!id || matches2[0].id === id);
}

// scheduler/mac-process.ts
var environment = () => ({ ...process.env, LC_ALL: "C", TZ: "UTC" });
var uncertain = "无法核实 macOS 进程启动时间，请核对进程权限。";
function macStamps(pids, run2) {
  const ids = new Set(pids);
  const stamps = /* @__PURE__ */ new Map();
  if (!ids.size) return stamps;
  ensure(
    [...ids].every((pid) => Number.isInteger(pid) && pid > 0 && pid <= 2147483647),
    "无效 PID"
  );
  const r = run2("/bin/ps", ["-p", [...ids].join(","), "-o", "pid=", "-o", "lstart="], 6e3, environment());
  if (r.status === 1 && !r.stdout.trim() && !r.stderr.trim()) return stamps;
  ensure(r.status === 0 && !r.stderr.trim(), uncertain);
  for (const row of r.stdout.trim().split(/\r?\n/)) {
    const match2 = /^\s*(\d+)\s+([A-Za-z]{3} [A-Za-z]{3}\s+\d{1,2} \d\d:\d\d:\d\d \d{4})$/.exec(row);
    const pid = Number(match2?.[1]);
    const ms = Date.parse(match2?.[2] + " UTC");
    ensure(ids.has(pid) && !stamps.has(pid) && Number.isFinite(ms), uncertain);
    const [weekday, month, day, time2, year] = match2[2].split(/\s+/);
    ensure(
      new Date(ms).toUTCString() === weekday + ", " + day.padStart(2, "0") + " " + month + " " + year + " " + time2 + " GMT",
      uncertain
    );
    stamps.set(pid, (BigInt(ms) + 11644473600000n) * 10000n);
  }
  return stamps;
}
function macTreeInUse(dir, run2) {
  if (!dir.startsWith("/") || dir === "/") return true;
  try {
    const ps = run2("/bin/ps", ["-axww", "-o", "pid=", "-o", "command="], 6e3, environment());
    if (ps.status !== 0 || ps.stderr.trim() || !/^\s*\d+\s+\S/.test(ps.stdout)) return true;
    const text5 = ps.stdout.normalize().toLowerCase();
    const root = dir.normalize().toLowerCase();
    const alias = root.replace(/^\/private\/(var|tmp)\//, "/$1/");
    if (text5.includes(alias)) return true;
    const files = run2("/usr/sbin/lsof", ["-nP", "-Fp", "+D", dir], 12e3, environment());
    return files.status !== 1 || !!files.stdout.trim() || !!files.stderr.trim();
  } catch {
    return true;
  }
}

// host/cli.ts
var import_node_child_process = require("node:child_process");

// host/mac.ts
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");
function macProfile(home2, exists = import_node_fs.existsSync) {
  const base = import_node_path.posix.join(home2, "Library", "Application Support");
  const normal = import_node_path.posix.join(base, "Orca");
  const lower = import_node_path.posix.join(base, "orca");
  return !exists(normal) && exists(lower) ? lower : normal;
}
function macCliPaths(home2, execPath) {
  const bundle = execPath.match(/^(.+?\.app\/Contents)\//)?.[1];
  const roots = bundle ? [bundle] : ["/Applications", import_node_path.posix.join(home2, "Applications")].map((p) => import_node_path.posix.join(p, "Orca.app/Contents"));
  return roots.map((p) => import_node_path.posix.join(p, "Resources/bin/orca"));
}

// host/cli.ts
var import_node_fs2 = require("node:fs");
var import_node_os = require("node:os");
var import_node_path2 = require("node:path");
var windows = process.platform === "win32";
var key2 = (file) => windows ? (0, import_node_path2.normalize)(file).toLowerCase() : (0, import_node_path2.normalize)(file);
var unavailable = () => new CliError({ message: "请核对当前实例的 Orca CLI 路径与安装状态。" }, "orca_unavailable");
var uncertain2 = () => new CliError({ message: "无法确认本次命令的执行结果。" }, "orca_unconfirmed");
function orcaProfile(env = process.env) {
  return env.ORCA_USER_DATA_PATH ? (0, import_node_path2.resolve)(env.ORCA_USER_DATA_PATH) : process.platform === "darwin" ? macProfile((0, import_node_os.homedir)()) : (0, import_node_path2.join)(env.APPDATA || (0, import_node_path2.join)((0, import_node_os.homedir)(), "AppData", "Roaming"), "Orca");
}
function executable(option, env) {
  const pinned2 = env.ORCA_CLI_COMMAND;
  if (option && pinned2 && key2(option) !== key2(pinned2))
    throw new CliError({ message: "请使用当前 Orca 实例指定的 CLI。" }, "orca_unavailable");
  let file = option || pinned2;
  if (!file) {
    const resources = env.ORCA_APP_RESOURCES_PATH || process.resourcesPath;
    if (resources) file = (0, import_node_path2.join)(resources, "bin", windows ? "orca.exe" : "orca");
    else if (process.platform === "darwin" && !env.ORCA_DEV_REPO_ROOT) {
      const found = macCliPaths((0, import_node_os.homedir)(), process.execPath).filter((path2) => {
        try {
          return (0, import_node_fs2.statSync)(path2, { throwIfNoEntry: false })?.isFile();
        } catch {
          throw unavailable();
        }
      });
      if (found.length !== 1) throw unavailable();
      file = found[0];
    } else if (windows && !env.ORCA_DEV_REPO_ROOT) {
      const local = env.LOCALAPPDATA || (0, import_node_path2.join)((0, import_node_os.homedir)(), "AppData", "Local");
      file = (0, import_node_path2.join)(local, "Programs", "orca", "resources", "bin", "orca.exe");
    }
  }
  if (!file || !(0, import_node_path2.isAbsolute)(file) || windows && !/^[a-z]:[\\/].*\.exe$/i.test(file)) throw unavailable();
  try {
    if ((0, import_node_fs2.statSync)(file).isFile()) return file;
  } catch {
  }
  throw unavailable();
}
function argsFor(args) {
  const at2 = args.indexOf("--environment");
  if (at2 >= 0 && (args[at2 + 1] !== "local" || at2 !== args.lastIndexOf("--environment")) || args.some((arg) => /^--(?:environment=|pairing-code(?:=|$))/.test(arg)))
    throw new CliError({ message: "只能使用当前实例的本机环境。" });
  return at2 < 0 ? [...args, "--environment", "local", "--json"] : [...args, "--json"];
}
function result(status4, stdout, parse4, args) {
  if (status4 === null) throw uncertain2();
  const invalid = () => status4 === 0 && isReadCommand(args) ? new CliShapeError("ok/result") : uncertain2();
  let doc;
  try {
    doc = parse4(stdout.replace(/^\uFEFF/, ""));
  } catch {
    throw invalid();
  }
  if (doc?.ok === false) {
    const code = doc.error?.code;
    if (args[0] === "orchestration" && args[1] === "send" && (doc.result?.messageId || doc.result?.sent === true || typeof code === "string" && /(?:timeout|timed_out)/i.test(code)))
      throw uncertain2();
    throw new CliError({
      code: typeof code === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : void 0
    });
  }
  if (status4 !== 0 || doc?.ok !== true || !doc.result || typeof doc.result !== "object" || Array.isArray(doc.result))
    throw invalid();
  if (args[0] === "orchestration" && args[1] === "send" && doc.result.sent === false && doc.result.messageId == null)
    throw new CliError({ message: "Orca 未发出派工消息。" });
  if (args[0] === "orchestration" && ["send", "reply"].includes(args[1]) && (doc.result.sent === false || doc.result.ok === false))
    throw uncertain2();
  const issue2 = cliIssue(args, doc.result);
  if (issue2) throw new CliShapeError(issue2);
  if (args[0] === "bot" && args[1] === "item") {
    const cards = args[2] === "list" ? doc.result.items : [doc.result.item ?? doc.result];
    for (const card2 of cards) if (typeof card2?.status === "string") card2.status = itemStatus(card2.status);
  }
  return doc.result;
}
var options = { encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
function runOrcaSync(option, args, parse4) {
  const file = executable(option, process.env);
  const argv = argsFor(args);
  let response;
  try {
    response = (0, import_node_child_process.spawnSync)(file, argv, { ...options, env: process.env, timeout: 45e3 });
  } catch {
    throw uncertain2();
  }
  if (response.error) throw uncertain2();
  return result(response.status, response.stdout, parse4, args);
}

// engine/codec.ts
function decodeLedger(raw) {
  return JSON.parse(raw, (_key, value, ctx) => {
    const literal2 = ctx?.source;
    return typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value) && literal2 && /^-?\d+$/.test(literal2) ? BigInt(literal2) : value;
  });
}
function encodeLedger(value, options5 = {}) {
  const encode2 = (v) => {
    if (v == null) return "null";
    if (typeof v === "bigint") return v.toString();
    if (Array.isArray(v) || v instanceof Set) return "[" + Array.from(v, encode2).join(", ") + "]";
    if (typeof v === "object") {
      if ("toJSON" in v && typeof v.toJSON === "function") return encode2(v.toJSON());
      const record8 = v;
      const keys = Object.keys(record8);
      if (options5.sortKeys) keys.sort();
      return "{" + keys.map((k) => encode2(k) + ": " + encode2(record8[k])).join(", ") + "}";
    }
    const encoded = JSON.stringify(v);
    return options5.escapeUnicode === false ? encoded : encoded.replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  };
  return encode2(value);
}
var canonicalJson = (value) => encodeLedger(value, { sortKeys: true });

// scheduler/paths.ts
var fs = __toESM(require("node:fs"), 1);
var path = __toESM(require("node:path"), 1);
var import_node_os2 = require("node:os");
function canonicalPath(p, strict = false) {
  const absolute = path.resolve(p);
  if (strict || fs.existsSync(absolute)) return fs.realpathSync.native(absolute);
  const up = path.dirname(absolute);
  return up === absolute ? absolute : path.join(canonicalPath(up), path.basename(absolute));
}
var FilePath = class {
  value;
  constructor(raw) {
    if (raw == null) throw new ValueError("路径缺失");
    this.value = String(raw).replaceAll("/", path.sep);
  }
  toString() {
    return this.value;
  }
  toJSON() {
    return this.value;
  }
  valueOf() {
    return this.value;
  }
  get name() {
    return path.basename(this.value);
  }
  get parent() {
    return Path(path.dirname(this.value));
  }
  get anchor() {
    return path.parse(this.value).root;
  }
  get parts() {
    return [this.anchor, ...this.value.slice(this.anchor.length).split(path.sep)].filter(Boolean);
  }
  isReserved() {
    return /^(?:CON|NUL|PRN|AUX|COM\d|LPT\d)(?:[.:]|$)/i.test(this.name);
  }
  resolve(opt = {}) {
    return Path(canonicalPath(this.value, !!opt.strict));
  }
  toPosix() {
    return this.value.replaceAll("\\", "/");
  }
  isAbsolute() {
    return path.isAbsolute(this.value);
  }
  exists() {
    return fs.existsSync(this.value);
  }
  isFile() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isFile() || false;
  }
  isDirectory() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isDirectory() || false;
  }
  isSymlink() {
    return fs.lstatSync(this.value, { throwIfNoEntry: false })?.isSymbolicLink() || false;
  }
  isWithin(base) {
    const rel = path.relative(String(base), this.value);
    return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep);
  }
  relativeTo(base) {
    ensure(this.isWithin(base), "路径不属于当前目录");
    return Path(path.relative(String(base), this.value));
  }
  stat() {
    return fs.statSync(this.value);
  }
  mkdir() {
    fs.mkdirSync(this.value, { recursive: true });
  }
  readText() {
    return fs.readFileSync(this.value, "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  }
  readBytes() {
    return fs.readFileSync(this.value);
  }
  glob(pattern) {
    return this.isDirectory() ? fs.globSync(pattern, { cwd: this.value }).map((s) => joinPath(this, s)) : [];
  }
};
var Path = Object.assign((p) => new FilePath(p), {
  home: () => new FilePath((0, import_node_os2.homedir)())
});
function joinPath(a, b) {
  return Path(path.isAbsolute(String(b)) ? String(b) : path.join(String(a), String(b)));
}
function temporaryDirectory(prefix2) {
  const name = fs.mkdtempSync(path.join((0, import_node_os2.tmpdir)(), prefix2));
  return { value: name, finish: () => fs.rmSync(name, { recursive: true, force: true }) };
}

// scheduler/ledger-connection.ts
var import_node_fs5 = require("node:fs");
var import_node_sqlite2 = require("node:sqlite");

// engine/platform-path.ts
var import_node_fs3 = require("node:fs");
var import_node_path3 = require("node:path");
function expandSystemPath(path2) {
  if (process.platform === "darwin") {
    const root = path2.match(/^\/(var|tmp)(?=\/|$)/)?.[0];
    if (root)
      try {
        if (import_node_fs3.realpathSync.native(root) === "/private" + root) return "/private" + path2;
      } catch {
      }
    return path2;
  }
  if (process.platform !== "win32" || !/~\d+(?:\.[^\\/]*)?(?:[\\/]|$)/.test(path2)) return path2;
  try {
    if ((0, import_node_path3.relative)(path2, (0, import_node_fs3.realpathSync)(path2))) return path2;
    return import_node_fs3.realpathSync.native(path2);
  } catch {
    return path2;
  }
}

// engine/store.ts
var import_node_sqlite = require("node:sqlite");
var import_node_crypto = require("node:crypto");
var import_node_fs4 = require("node:fs");
var import_node_path4 = require("node:path");
function locations(profile, roaming) {
  const home2 = expandSystemPath(profile);
  const base = (0, import_node_path4.join)(home2, ".orca-rd");
  const cache = roaming === void 0 && process.platform === "darwin" ? macProfile(home2) : (0, import_node_path4.join)(roaming === void 0 ? (0, import_node_path4.join)(home2, "AppData", "Roaming") : expandSystemPath(roaming), "Orca");
  return { home: home2, base, db: (0, import_node_path4.join)(base, "state.sqlite"), cache };
}
var entries = (v) => Object.entries(v || {});
var values = (v) => Object.values(v || {});
var any = (v) => v && typeof v === "object" ? Object.keys(v).length > 0 : !!v;
var digest = (s) => (0, import_node_crypto.createHash)("sha256").update(s).digest("hex");
var uid = () => (0, import_node_crypto.randomUUID)().replaceAll("-", "");
var iso = (stamp = Date.now()) => new Date(stamp).toISOString().replace(/\.000Z$/, "Z").replace(/(\.\d{3})Z$/, (_, d) => d + "000Z").replace("Z", "+00:00");
function jsonFile(path2) {
  try {
    const value = JSON.parse((0, import_node_fs4.readFileSync)(path2, "utf8").replace(/^\uFEFF/, ""));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {
  }
  return {};
}
function writeFileAtomic(path2, data) {
  const tmp = (0, import_node_path4.join)((0, import_node_path4.dirname)(path2), ".pw-" + uid() + ".tmp");
  const fd = (0, import_node_fs4.openSync)(tmp, "wx", 384);
  try {
    try {
      (0, import_node_fs4.writeFileSync)(fd, data);
      (0, import_node_fs4.fsyncSync)(fd);
    } finally {
      (0, import_node_fs4.closeSync)(fd);
    }
    (0, import_node_fs4.renameSync)(tmp, path2);
  } finally {
    if ((0, import_node_fs4.existsSync)(tmp)) (0, import_node_fs4.unlinkSync)(tmp);
  }
}
var Store = class {
  constructor(db) {
    this.db = db;
  }
  db;
  all(sql, ...args) {
    return this.db.prepare(sql).all(...args);
  }
  one(sql, ...args) {
    return this.db.prepare(sql).get(...args);
  }
  run(sql, ...args) {
    return this.db.prepare(sql).run(...args);
  }
  has(table2) {
    return !!this.one("SELECT 1 FROM sqlite_master WHERE name=?", table2);
  }
  columns(table2) {
    return new Set(this.all("PRAGMA table_info(" + table2 + ")").map((r) => r.name));
  }
  tickets() {
    return this.all("SELECT data FROM tickets").map((r) => decodeLedger(r.data));
  }
  put(key9, value) {
    this.run("INSERT OR REPLACE INTO config(name,data) VALUES(?,?)", key9, JSON.stringify(value));
  }
};
function withDb(path2, work, mode = "read", readTimeoutMs = 450) {
  if (mode !== "create" && !(0, import_node_fs4.existsSync)(path2)) throw Error("台账不存在");
  const ro = mode === "read";
  const con = new import_node_sqlite.DatabaseSync(path2, { readOnly: ro });
  try {
    con.exec(
      ro ? "PRAGMA busy_timeout=" + Math.max(0, Math.trunc(readTimeoutMs)) + ";PRAGMA query_only=ON;BEGIN" : "PRAGMA busy_timeout=3000;BEGIN IMMEDIATE"
    );
    const result3 = work(new Store(con));
    if (result3 instanceof Promise) throw Error("Database transactions must be synchronous");
    con.exec("COMMIT");
    return result3;
  } finally {
    con.close();
  }
}
function createLedgerTables({ db }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT);CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER);CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT);"
  );
}

// scheduler/ledger-connection.ts
var Connection = class extends Store {
  managed = false;
  filename;
  constructor(file, opts = {}) {
    const filename = String(file);
    if (opts.readOnly && !(0, import_node_fs5.existsSync)(filename)) throw new ValueError("找不到调度台账", "ledger_missing");
    super(new import_node_sqlite2.DatabaseSync(filename, { readOnly: opts.readOnly }));
    this.filename = filename;
    this.db.exec("PRAGMA busy_timeout=" + Math.trunc((opts.timeout ?? 5) * 1e3));
  }
  commit() {
    if (this.db.isTransaction) this.db.exec("COMMIT");
  }
  rollback() {
    if (this.db.isTransaction) this.db.exec("ROLLBACK");
  }
  finish(ok) {
    try {
      if (this.managed && ok) this.commit();
      else this.rollback();
    } finally {
      this.db.close();
    }
  }
};
function ledger(home2, write = false) {
  const f = joinPath(home2, "state.sqlite");
  ensure(f.isFile(), "找不到调度台账", "ledger_missing");
  const db = new Connection(f, { readOnly: !write, timeout: 10 });
  try {
    db.run(write ? "BEGIN IMMEDIATE" : "BEGIN");
    db.managed = true;
    return db;
  } catch (e) {
    db.finish(false);
    throw e;
  }
}
var transaction = (home2) => ledger(home2, true);

// scheduler/runtime.ts
var fs2 = __toESM(require("node:fs"), 1);
var import_node_crypto2 = require("node:crypto");
var import_node_child_process2 = require("node:child_process");

// engine/config-errors.ts
var configMessages = {
  pool_name: {
    zh: "账号池名称无效",
    en: "Invalid account pool name."
  },
  pool_id: {
    zh: "账号池代号无效",
    en: "Invalid account pool ID."
  },
  site_origin: {
    zh: "站点应为 HTTP(S) 根地址，不含登录信息、路径或参数",
    en: "Use an HTTP(S) site root without credentials, paths or parameters."
  },
  pool_config: {
    zh: "请检查 pools 或 authDomain 配置",
    en: "Check pools and authDomain in the account pool configuration."
  },
  pool_layout: {
    zh: "站点或分组重复，或账号池格式异常",
    en: "Check the pool format and remove duplicate sites or groups."
  },
  pool_domain: {
    zh: "请检查资源池的统一认证域",
    en: "Check the shared sign-in domain for the resource pool."
  },
  login_format: {
    zh: "登录资料格式异常，未保存",
    en: "Invalid sign-in details. Nothing was saved."
  },
  account_id: {
    zh: "账号代号无效",
    en: "Invalid account ID."
  },
  account_duplicate: {
    zh: "同一池中不能重复登记账号",
    en: "An account can appear only once per pool."
  },
  config_redirect: {
    zh: "配置路径已重定向，未写入",
    en: "The configuration path was redirected. Nothing was written."
  },
  config_keys: {
    zh: "配置文件包含重复或无效字段",
    en: "Remove duplicate or invalid configuration keys."
  },
  config_object: {
    zh: "配置文件应为对象",
    en: "The configuration must be a JSON object."
  },
  config_format: {
    zh: "请核对本机配置文件格式",
    en: "Check the format of the local configuration file."
  },
  field_format: {
    zh: "字段格式不正确",
    en: "Invalid field format."
  },
  field_required: {
    zh: "请补充必填字段",
    en: "Fill in the required fields."
  },
  field_range: {
    zh: "数量和分钟应为 1 到 999 的整数",
    en: "Enter a whole number from 1 to 999 for counts and minutes."
  },
  site_url: {
    zh: "请使用 HTTP(S) 地址，不要包含凭据、查询参数或片段",
    en: "Use an HTTP(S) URL without credentials, query parameters or fragments."
  },
  key_format: {
    zh: "标识仅允许字母、数字、点、下划线及短横线",
    en: "Use only letters, digits, dots, underscores and hyphens in IDs."
  },
  key_conflict: {
    zh: "标识重复或原记录已变更",
    en: "This ID already exists or the original record changed."
  },
  project_environment: {
    zh: "目标环境未允许此项目，请先检查环境关联",
    en: "Check that the environment allows this project."
  },
  branch_conflict: {
    zh: "个人分支和远程主分支应分开",
    en: "Choose different personal and integration branches."
  },
  branch_format: {
    zh: "请检查 Git 远程名及分支名",
    en: "Check the Git remote and branch names."
  },
  repository_path: {
    zh: "请输入仓库的本机绝对路径",
    en: "Enter the absolute local path to the repository."
  },
  project_duplicate: {
    zh: "仓库、项目名或别名已在其他项目使用",
    en: "Another project already uses this repository, name or alias."
  },
  pool_missing: {
    zh: "资源池不存在",
    en: "Resource pool not found."
  },
  review_policy: {
    zh: "无效的代码审查策略",
    en: "Invalid code review policy."
  },
  jenkins_job: {
    zh: "Jenkins 任务请填写目录/任务名或 /job/目录/job/任务名/",
    en: "Use folder/job-name or /job/folder/job/job-name/ for the Jenkins job."
  },
  service_format: {
    zh: "服务请按 主机/端口 填写，多个服务用逗号分隔",
    en: "Use host/port and separate services with commas."
  },
  project_id: {
    zh: "关联项目请使用项目标识",
    en: "Use project IDs for linked projects."
  },
  environment_default: {
    zh: "请保留将当前环境作为默认值的项目",
    en: "Keep projects that use this environment by default."
  },
  endpoint_in_use: {
    zh: "已有系统必须保留入口地址",
    en: "Keep the URL of the existing system."
  },
  endpoint_required: {
    zh: "请填写对应系统的入口地址",
    en: "Enter the URL for this system."
  },
  system_conflict: {
    zh: "目标系统名称冲突",
    en: "The target system name is already in use."
  },
  site_required: {
    zh: "请使用完整站点根地址",
    en: "Enter the full site root URL."
  },
  domain_format: {
    zh: "统一认证域使用小写字母、数字、点、短横线或下划线",
    en: "Use lowercase letters, digits, dots, hyphens or underscores for the sign-in domain."
  },
  domain_confirm: {
    zh: "认证域为所有站点共享，请确认变更范围",
    en: "Confirm the change to the sign-in domain shared by all sites."
  },
  domain_busy: {
    zh: "存在占用、待核实或排队账号，暂不可改认证域",
    en: "Resolve busy, unverified or queued accounts before changing the sign-in domain."
  },
  domain_legacy: {
    zh: "认证域已用于旧版代号池",
    en: "A legacy ID pool already uses this sign-in domain."
  },
  pool_duplicate: {
    zh: "此站点已配置资源池",
    en: "A resource pool already exists for this site."
  },
  site_changed: {
    zh: "原站点已变更",
    en: "The original site changed. Refresh and check it."
  },
  account_review: {
    zh: "待核实账号请选择保留、确认可用或停用",
    en: "Choose whether to keep, enable or disable the unverified account."
  },
  account_busy: {
    zh: "账号正在占用，任务释放后才能确认可用",
    en: "Wait for the task to release this account before marking it available."
  },
  account_changed: {
    zh: "账号状态已变化，请刷新核对",
    en: "The account status changed. Refresh and check it."
  },
  account_enable: {
    zh: "请选择是否启用",
    en: "Choose whether to enable this account."
  },
  account_shared: {
    zh: "该账号同时用于其他站点。请确认统一认证域范围的启用或停用。",
    en: "Confirm the status change across all sites in this sign-in domain."
  },
  logout_missing: {
    zh: "该条记录缺少退出事件，请核对调度台账",
    en: "The sign-out event is missing. Check the scheduler ledger."
  },
  review_changed: {
    zh: "待核实记录已变更，请刷新",
    en: "The pending review changed. Refresh and check it."
  },
  pool_select: {
    zh: "请选择已有账号池",
    en: "Select an existing account pool."
  },
  legacy_pool: {
    zh: "代号池仅支持维护备注和状态",
    en: "Only notes and status can be edited for legacy ID pools."
  },
  pool_required: {
    zh: "请先建立登录站点资源池",
    en: "Create an account pool for the sign-in site first."
  },
  username_format: {
    zh: "账号名称不能包含空白或斜杠",
    en: "Account names cannot contain spaces or slashes."
  },
  account_missing: {
    zh: "原账号未找到，请刷新",
    en: "Original account not found. Refresh and check it."
  },
  identity_busy: {
    zh: "账号正在使用，释放后可更换登录名或站点",
    en: "Wait for the account to be released before changing its name or site."
  },
  identity_review: {
    zh: "请先确认待核实账号的状态，再更换身份",
    en: "Verify the account status before changing its identity."
  },
  password_required: {
    zh: "更换登录站点或账号时需要重新输入密码",
    en: "Re-enter the password when changing the site or account."
  },
  target_busy: {
    zh: "目标账号被占用或待核实",
    en: "The target account is busy or awaiting verification."
  },
  username_duplicate: {
    zh: "该站点已有同名账号",
    en: "This site already has an account with that name."
  },
  password_invalid: {
    zh: "请填写有效登录密码",
    en: "Enter a valid password."
  },
  save_confirm: {
    zh: "请核对本次保存内容",
    en: "Review the changes before saving."
  },
  ledger_required: {
    zh: "找不到本机调度台账，请先初始化研发团队",
    en: "Initialize the development team to create a local ledger."
  },
  config_stale: {
    zh: "配置已被其他窗口修改，关闭表单并刷新后再试",
    en: "Another window changed the settings. Close the form and refresh before trying again."
  },
  operation_input: {
    zh: "操作参数不完整",
    en: "Required fields are missing for this operation."
  },
  operation_unsupported: {
    zh: "不支持此操作",
    en: "Unsupported operation."
  },
  project_busy: {
    zh: "项目仍有关联的未结事项 #{item}，修改会使其工作区基线失效，请在结单后保存",
    en: "Wait until request #{item} closes. This change would invalidate its workspace baseline."
  },
  environment_busy: {
    zh: "事项 #{item} 正在使用此环境或等待运维确认，请完成后再改",
    en: "Request #{item} is using this environment or waiting for operations approval. Wait until it finishes."
  },
  file_changed: {
    zh: "文件已变化，请核对后重试",
    en: "The file changed. Check it before trying again."
  },
  workflow_missing: {
    zh: "请先初始化本机调度台账",
    en: "Initialize the local scheduler ledger first."
  },
  workflow_stale: {
    zh: "配置已变化，请刷新后确认",
    en: "Workflow settings changed. Refresh and review the current version."
  },
  workflow_order: {
    zh: "同组岗位不可重复。负责人仅放首尾并单独成组。独立验收和代码审查放在开发后，与开发分组且各只安排一次。",
    en: "Use each role once per group. Put the lead alone at the start or end. Schedule verification and review only once each, after development in separate stages from it."
  },
  workflow_roles: {
    zh: "请使用已启用且可派工的岗位，独立验收选择测试工程师",
    en: "Choose enabled roles that can receive assignments. Select the test engineer for independent verification."
  },
  config_read: {
    zh: "无法读取资源配置，请检查本机台账和配置文件。",
    en: "Cannot read resources. Check the local ledger and configuration files."
  },
  config_write: {
    zh: "无法确认保存结果，请刷新核对，不要重复提交。",
    en: "Save unconfirmed. Refresh and verify the result before submitting again."
  }
};
function configMessage(code, language, item) {
  return configMessages[code][language].replace("{item}", Number.isSafeInteger(item) ? String(item) : "?");
}

// engine/config.ts
var Invalid = class extends Error {
  constructor(code, item) {
    super(configMessage(code, "zh", item));
    this.code = code;
    this.item = item;
  }
  code;
  item;
};
function requireValid(cond, code, item) {
  if (!cond) throw new Invalid(code, item);
}
var part = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
var fold = (s) => Array.from(s, (c) => c === "ı" ? c : c === "ẞ" ? "ss" : c.toUpperCase().toLowerCase()).join("");
var slot = (site, user) => digest(site + "\0" + fold(user));
var identity = (domain, user) => "account:" + domain + "/id-" + slot(domain, user).slice(0, 24);
function cleanUrl(s) {
  if (typeof s !== "string" || !/^https?:\/\/[^/?#\\@]+(?:\/[^?#\\]*)?$/i.test(s) || /\s/.test(s)) return "";
  try {
    const u = new URL(s);
    return u.hostname && !u.username && !u.password && u.port !== "0" ? s : "";
  } catch {
    return "";
  }
}
function canonical(name) {
  requireValid(typeof name === "string", "pool_name");
  if (!name.includes("://")) {
    const list = name.split("/");
    requireValid(list.length === 5 && list.every((v) => part.test(v)), "pool_id");
    return name;
  }
  requireValid(cleanUrl(name) && /^https?:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(name), "site_origin");
  return new URL(name).origin;
}
function inventory(doc) {
  const sites = /* @__PURE__ */ new Map(), domain = doc.authDomain;
  requireValid(
    Object.keys(doc).every((k) => k === "authDomain" || k === "pools") && (!Object.hasOwn(doc, "authDomain") || typeof domain === "string" && part.test(domain)),
    "pool_config"
  );
  for (const [raw, items] of entries(doc.pools)) {
    const site = canonical(raw), web = site.includes("://"), prefix2 = site.split("/")[0];
    requireValid(!sites.has(site) && Array.isArray(items), "pool_layout");
    requireValid(web ? !!domain : domain !== prefix2, "pool_domain");
    const ids = items.map((pair) => {
      requireValid(typeof pair === "string", "login_format");
      if (!web) {
        requireValid(part.test(pair), "account_id");
        return "account:" + prefix2 + "/" + pair;
      }
      const i = pair.indexOf("/"), user = pair.slice(0, i);
      requireValid(
        i > 0 && i < pair.length - 1 && user.trim() === user && !/[\x00-\x1f]/.test(pair),
        "login_format"
      );
      return identity(domain, user);
    });
    requireValid(new Set(ids).size === ids.length, "account_duplicate");
    sites.set(site, ids);
  }
  return sites;
}
function decodeConfig(raw) {
  if (!raw) return {};
  try {
    const s = raw.toString("utf8").replace(/^\uFEFF/, "");
    const doc = JSON.parse(s);
    const stack = [];
    for (const m of s.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
      const token = m[0];
      if (token === "{") stack.push(/* @__PURE__ */ new Set());
      else if (token === "}") stack.pop();
      else if (token.endsWith(":")) {
        const k = JSON.parse(token.slice(0, -1)), keys = stack.at(-1);
        requireValid(!keys.has(k) && k !== "__proto__", "config_keys");
        keys.add(k);
      }
    }
    requireValid(doc && typeof doc === "object" && !Array.isArray(doc), "config_object");
    return doc;
  } catch (e) {
    if (e instanceof Invalid) throw e;
    throw new Invalid("config_format");
  }
}

// scheduler/strings.ts
var escapeHtml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// scheduler/runtime.ts
var entryFile = typeof __filename === "string" ? __filename : process.argv[1];
function UUID(v) {
  const hex = v.replaceAll("-", "").toLowerCase();
  ensure(/^[0-9a-f]{32}$/.test(hex), "无效的会话 ID");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, "$1-$2-$3-$4-$5");
}
var stdin = { read: () => fs2.readFileSync(0, "utf8").replace(/^\uFEFF/, "") };
var print = (text5) => process.stdout.write(text5 + "\n");
function fileDigest(paths) {
  const hash = (0, import_node_crypto2.createHash)("sha256"), block3 = Buffer.alloc(524288);
  for (const file of paths) {
    const name = String(file);
    hash.update(name);
    const fd = fs2.openSync(name, "r");
    try {
      let n;
      while (n = fs2.readSync(fd, block3, 0, block3.length, null)) hash.update(block3.subarray(0, n));
    } finally {
      fs2.closeSync(fd);
    }
  }
  return hash.digest("hex");
}
var parse2 = (raw) => decodeLedger(raw);
function command(exe, args, timeout, environment2 = process.env) {
  const r = (0, import_node_child_process2.spawnSync)(exe, args, {
    encoding: "utf8",
    timeout,
    env: environment2,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  });
  if (r.error) throw new ValueError("本机命令未完成，请先核实执行结果");
  return r;
}
function gitWithStatus(root, args, ok) {
  const vars = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_COMMON_DIR"]) delete vars[k];
  const r = command(
    "git",
    ["--no-optional-locks", "-c", "core.quotepath=false", "-C", String(root), ...args.map(String)],
    1e5,
    vars
  );
  ensure(
    r.status !== null && ok.includes(r.status),
    "Git " + args[0] + " 未完成。核实分支、工作树和实际结果，禁止强制覆盖或重试未知写入"
  );
  return r.stdout.replace(/\n+$/, "");
}
function git(root, ...args) {
  return gitWithStatus(root, args, [0]);
}
function orca(exe, ...args) {
  return runOrcaSync(exe, args.map(String), parse2);
}
function processUsing(dir) {
  if (process.platform === "darwin") return macTreeInUse(String(dir), command);
  if (process.platform !== "win32") return true;
  const cmd = "$ErrorActionPreference='Stop';$root=$env:RD_CHECK_TREE.Replace('/','\\');$busy=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Replace('/','\\').IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0} | Select-Object -First 1; if($busy){'busy'}else{'free'}";
  const r = command("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], 12e3, {
    ...process.env,
    RD_CHECK_TREE: String(dir)
  });
  return r.status !== 0 || r.stdout.trim() !== "free";
}
function processStamps(pids) {
  if (process.platform === "darwin") return macStamps(pids, command);
  const ids = [...new Set(pids)];
  const stamps = /* @__PURE__ */ new Map();
  if (!ids.length) return stamps;
  ensure(
    ids.every((pid) => Number.isInteger(pid) && pid > 0 && pid <= 4294967295),
    "无效 PID"
  );
  const code = "Get-Process -Id " + ids.join(",") + " -ErrorAction SilentlyContinue | ForEach-Object { if ($_.StartTime){$_.Id.ToString() + '=' + $_.StartTime.ToUniversalTime().ToFileTimeUtc().ToString()} }";
  const r = command("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", code], 6e3);
  if (r.status === 0)
    for (const line of r.stdout.trim().split(/\r?\n/)) {
      const m = /^(\d+)=(\d+)$/.exec(line);
      if (m) stamps.set(Number(m[1]), BigInt(m[2]));
    }
  return stamps;
}
function processStamp(pid) {
  return processStamps([pid]).get(pid) ?? null;
}

// engine/team-scope.ts
var implicitKey = "podweft:implicit-team";
var defaultKey = "podweft:default-team";
var key3 = (team2) => "podweft:bindings:" + team2;
function get(db, k) {
  return db.one("SELECT data FROM config WHERE name=?", k)?.data;
}
function defaultTeam(db) {
  const data = get(db, defaultKey);
  return data ? JSON.parse(data) : void 0;
}
function status(db, name) {
  const data = get(db, key3(name)), scope2 = data ? JSON.parse(data) : void 0;
  const current4 = defaultTeam(db);
  return {
    revision: scope2?.revision ?? 0,
    ...scope2 ? { scope: scope2 } : {},
    ...current4 ? { defaultTeam: current4 } : {}
  };
}
function publishedTeams(db) {
  return db.all("SELECT data FROM config WHERE name LIKE 'podweft:bindings:%'").map((r) => JSON.parse(r.data));
}
function resolveEntry(db, owner2, requested) {
  if (!owner2) return resolveTeam(db, requested);
  const choices2 = publishedTeams(db).filter((t) => t.bots[LEAD]?.id === owner2);
  if (!requested && !choices2.length && !defaultTeam(db) && get(db, "bot") === owner2) return;
  const name = requested ?? (choices2.length === 1 ? choices2[0].team : defaultTeam(db));
  const selected2 = choices2.find((s) => s.team === name);
  if (!selected2) throw new DomainError("请从对应团队的入口 Bot 受理，多个团队共用时明确团队名称");
  return selected2;
}
function resolveTeam(db, requested) {
  const name = requested ?? defaultTeam(db);
  if (name === void 0) return;
  if (typeof name !== "string" || !name.trim()) throw new DomainError("团队名称无效");
  const scope2 = status(db, name).scope;
  if (!scope2) throw new DomainError("请先在 Podweft 发布目标团队的岗位绑定");
  return scope2;
}
function policyRow(db, base, team2) {
  const implicit = get(db, implicitKey);
  const name = team2 ?? defaultTeam(db) ?? (implicit ? JSON.parse(implicit) : void 0);
  if (name) {
    const row = get(db, base + ":" + name);
    if (row) return JSON.parse(row);
  }
  const old = get(db, base);
  if (!old) return;
  const value = JSON.parse(old);
  if (!name || name === (value.team ?? value.active?.team)) return value;
}

// engine/skill-contract.ts
var catalog = {
  "rd-orchestrator": "研发调度",
  "context-manager": "上下文管理",
  "resource-manager": "资源管理",
  "requirement-manager": "需求管理",
  "approval-manager": "审批管理",
  "architecture-design": "架构设计",
  "implementation-plan": "实施计划",
  "prototype-design": "原型设计",
  "project-onboarding": "项目接手",
  "code-review": "代码审查",
  "quality-gate": "质量验收",
  "environment-diagnosis": "环境诊断",
  "fault-diagnosis": "故障诊断",
  "task-recovery": "任务恢复",
  "progress-report": "进度汇报",
  "opensource-integration": "开源集成"
};
var normalize2 = (text5) => text5.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
var skillId = (id) => /^[a-z][a-z0-9-]{0,59}$/.test(id) && !/^(?:con|nul|prn|aux|lpt\d|com\d)$/.test(id);
var valid2 = (id) => typeof id === "string" && Object.hasOwn(catalog, id);
function check(id, raw, team2 = false) {
  if (!(team2 ? skillId(id) : valid2(id)) || typeof raw !== "string" || raw.length > 58e3)
    throw Error("invalid skill");
  const text5 = normalize2(raw);
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(text5);
  if (!parts || !parts[2].trim() || parts[1].match(/^name:[ \t]*(.+)$/m)?.[1].trim() !== id || !/^description:[ \t]+\S/m.test(parts[1]) || parts[1].match(/^name:/gm)?.length !== 1 || parts[1].match(/^description:/gm)?.length !== 1)
    throw Error("invalid metadata");
  return text5;
}

// engine/workflow-policy.ts
function matchScope(workType, profile, highRisk) {
  if (workType === "verify") return "verify";
  if (highRisk || profile.size === "L" || profile.size === "XL") return "large";
  if (profile.workflowKind) return profile.workflowKind;
  if (profile.smallBatch) return "small";
  if (workType === "amend" && profile.hasUI === false) return "api";
  return profile.size === "S" ? "small" : "default";
}

// engine/workflow.ts
var activeKey = "podweft:workflow";
function settings(db, team2) {
  return policyRow(db, activeKey, team2) ?? { revision: "0", active: null };
}
function isCheck(n) {
  return n.kind === 2 || n.role === "代码审查工程师";
}
function businessRoutes(db, team2) {
  const config3 = settings(db, team2.team);
  return {
    team: team2.team,
    tags: team2.tags,
    default: config3.active?.name,
    workflowTags: Object.fromEntries(Object.entries(config3.tagged ?? {}).map(([k, t]) => [k, t.name]))
  };
}
function businessFlow(db, team2, tag) {
  const config3 = settings(db, team2.team);
  const selected2 = tag === void 0 ? config3.active : typeof tag === "string" && config3.tagged && Object.hasOwn(config3.tagged, tag) ? config3.tagged[tag] : null;
  if (!selected2?.business || selected2.team !== team2.team || !selected2.stages.flat().every(
    (n) => n.kind === 1 || Object.hasOwn(team2.bots, n.role) && (!n.skill || team2.capabilities?.[n.role]?.includes(n.skill))
  ))
    throw new DomainError("请核对本团队已发布的业务流程、标签和岗位绑定");
  return selected2;
}
function bindWorkflow(db, t, profile = {}) {
  if (t.teamScope?.general) {
    const selected3 = businessFlow(db, t.teamScope, profile.workflowTag);
    t.workflow = { ...selected3, current: 0, completed: [] };
    return;
  }
  if (profile.workflowTag !== void 0) throw new DomainError("流程标签匹配仅用于通用团队");
  const work = t.strategy?.workType ?? "delivery";
  if (work !== "verify" && (t.mode !== "delivery" || !["delivery", "amend"].includes(work))) return;
  const config3 = settings(db, t.teamScope?.team);
  const scope2 = matchScope(work, profile, t.strategy?.exposure === "high");
  const override = scope2 !== "default" && Object.hasOwn(config3.routes ?? {}, scope2);
  const selected2 = override ? config3.routes?.[scope2] : work === "verify" ? null : config3.active;
  if (selected2 && !selected2.business)
    t.workflow = {
      ...selected2,
      mode: selected2.mode ?? "guided",
      scope: override ? scope2 : "default",
      current: 0,
      completed: []
    };
}
function workflowNext(flow) {
  if (!flow || !Array.isArray(flow.stages) || !Array.isArray(flow.completed)) return;
  const group = flow.stages[flow.current] ?? [];
  const tasks = group.filter((_, idx) => !flow.completed.includes(idx));
  const human = tasks.some((n) => n.kind === 1) && tasks.every((n) => n.kind === 1);
  return {
    mode: flow.mode ?? "guided",
    scope: flow.scope ?? "default",
    ...flow.skipped?.length ? { skipped: flow.skipped } : {},
    team: flow.team,
    name: flow.name,
    revision: flow.revision,
    index: flow.current,
    total: flow.stages.length,
    step: tasks.map((t) => t.label).join(" / "),
    tasks,
    ...flow.failure ? { failure: flow.failure } : {},
    ...flow.business && flow.failure ? {
      revisableRoles: revisionTasks(flow).map((n) => n.role),
      ...flow.otherFailures?.length ? { otherFailures: flow.otherFailures } : {}
    } : {},
    ...human ? { reviewStep: "workflow" } : {}
  };
}
function revisionTasks(flow) {
  if (flow?.business && flow.failure) {
    const blocked = /* @__PURE__ */ new Set([
      LEAD,
      flow.failure.role,
      ...(flow.stages[flow.current] ?? []).map((n) => n.role)
    ]);
    const authors = /* @__PURE__ */ new Map();
    for (let i = flow.current - 1; i >= 0; i--) {
      for (const n of flow.stages[i]) {
        if (n.kind !== 0 || n.reviewOnly || isCheck(n) || blocked.has(n.role) || authors.has(n.role) || flow.skipped?.some((s) => s.stage === i && s.role === n.role))
          continue;
        authors.set(n.role, n);
      }
    }
    return [...authors.values()];
  }
  if (flow?.failure?.role !== "用户") return [];
  for (let i = flow.current; i >= 0; i--) {
    const tasks = flow.stages[i].filter(
      (n) => n.kind === 0 && !isCheck(n) && n.role !== LEAD && !flow.skipped?.some((s) => s.stage === i && s.role === n.role)
    );
    if (tasks.length) return tasks;
  }
  return [];
}
function workflowTask(flow, role2) {
  return workflowNext(flow)?.tasks.find((n) => n.role === role2) ?? (flow.business ? revisionTasks(flow).find((n) => n.role === role2) : void 0);
}
function pinStep(flow, job) {
  if (!flow || job.restartFor || job.parentRef || !workflowNext(flow)?.tasks.some(
    (s) => s.kind !== 1 && s.role === job.role && (!job.jointCheck || s.acceptJoint)
  ))
    return;
  job.flowStage = flow.current;
  job.flowRevision = flow.revision;
}
function completePinned(flow, event2, job) {
  if (!flow || job.flowStage !== flow.current || job.flowRevision !== flow.revision || job.restartFor || job.parentRef)
    return;
  recordStep(flow, event2, job.role);
}
function recordStep(flow, event2, role2) {
  if (!flow) return;
  const group = flow.stages[flow.current];
  if (!group) return;
  const review4 = role2 === "代码审查工程师" && ["release", "checked", "review-decision"].includes(event2.op);
  if (review4 && event2.reviewStatus !== "passed" && event2.reviewStatus !== "blocked") return;
  const failed2 = group.findIndex(
    (n, i) => !flow.completed.includes(i) && (n.kind === 1 && event2.op === "answer" && event2.choice === "revise" || n.role === role2 && (review4 || event2.op === "release" || event2.op === "checked") && (flow.business ? n.kind === 0 && event2.op === "release" && event2.completed === true && event2.result === "FAIL" : review4 && event2.reviewStatus === "blocked" || event2.smokeStatus === "FAIL" || Object.values(event2.results ?? {}).some((r) => r.status === "FAIL")))
  );
  if (failed2 >= 0) {
    const node = group[failed2];
    const failure3 = {
      action: ["return", "decide", "hold"][node.fail],
      role: node.role,
      label: node.label,
      index: failed2
    };
    if (flow.business && flow.failure) {
      const others = [flow.failure, ...flow.otherFailures ?? []].filter((f) => f.index !== failed2);
      if (failure3.action === "hold") others.unshift(failure3);
      else others.push(failure3);
      flow.failure = others.shift();
      if (others.length) flow.otherFailures = others;
      else delete flow.otherFailures;
    } else flow.failure = failure3;
    return;
  }
  const idx = group.findIndex((n, i) => {
    if (flow.completed.includes(i)) return false;
    if (n.kind === 1) return event2.op === "answer" && event2.choice === "approve";
    if (n.role === LEAD) return event2.op === "plan" || event2.op === "verdict" && event2.result === "PASS";
    if (event2.smokeStatus && event2.smokeStatus !== "PASS") return false;
    const outcomes = Object.values(event2.results ?? {});
    if (n.kind === 2 && !outcomes.length || outcomes.some((r) => r.status !== "PASS")) return false;
    if (review4) return n.role === role2 && event2.reviewStatus === "passed";
    return (event2.op === "release" || event2.op === "checked") && event2.completed === true && n.role === role2;
  });
  if (idx === -1) return;
  finishNode(flow, idx);
}
function finishNode(flow, idx) {
  const group = flow.stages[flow.current];
  if (flow.failure?.index === idx) {
    const next2 = flow.otherFailures?.shift();
    if (next2) flow.failure = next2;
    else delete flow.failure;
  } else if (flow.otherFailures) flow.otherFailures = flow.otherFailures.filter((f) => f.index !== idx);
  if (!flow.otherFailures?.length) delete flow.otherFailures;
  if (!flow.failure) delete flow.policyPending;
  flow.completed.push(idx);
  if (flow.completed.length === group.length) {
    flow.current++;
    flow.completed = [];
  }
}

// engine/queue-policy.ts
var import_node_path5 = require("node:path");

// engine/resource-policy.ts
function slotCost(request2, jobs) {
  const owner2 = request2.restartFor && jobs?.[request2.restartFor];
  return owner2 && owner2.restartReady && !owner2.restartResult && !owner2.after ? 0 : 1;
}
function selectAccounts(pool, held, busy3, count2 = 1) {
  if (!Number.isInteger(count2) || count2 < 1) return;
  const selected2 = [];
  for (const key9 of new Set(pool)) {
    if (held[key9] || busy3.some((group) => group.includes(key9))) continue;
    selected2.push(key9);
    if (selected2.length === count2) return selected2;
  }
}
function overlap(a, b) {
  if (a.startsWith("service-read:") && b.startsWith("service-read:")) return false;
  const first = a.replace(/^service-read:/, "service:"), second = b.replace(/^service-read:/, "service:");
  return first === second || first.startsWith(second + "/") || second.startsWith(first + "/");
}

// engine/queue-policy.ts
var HOLD = /* @__PURE__ */ new Set(["blocked", "paused", "decision"]);
var CLOSED = /* @__PURE__ */ new Set(["done", "canceled"]);
var occupied = (v) => v && typeof v === "object" ? !!Object.keys(v).length : !!v;
function pathKey(path2, aliases) {
  const absolute = (0, import_node_path5.resolve)(aliases?.get(path2) ?? path2);
  if (process.platform === "darwin") return absolute.normalize().toLowerCase();
  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
}
var compare = (a = "", b = "") => a < b ? -1 : a > b ? 1 : 0;
function permits(t, card2) {
  if (!card2 || !occupied(card2)) return true;
  const status4 = itemStatus(card2.status ?? "");
  if (card2.chat && t.coordinatorChat && t.coordinatorChat !== card2.chat) return false;
  if (!status4 || card2.title !== t.title || ["canceled", "done", "needs-you", "paused"].includes(status4))
    return false;
  if (status4 === "planned" && (t.startedNative || (t.nativeVersion ?? card2.nativeVersion ?? 0) < (card2.nativeVersion ?? 0)))
    return false;
  return status4 !== "waiting" || [t.slotWait, t.accountWait, t.workspaceWait, t.waitingGrant].some(occupied);
}
function unmet(t, all) {
  return (t.dependsOn ?? []).filter((id) => {
    const d = all.get(id);
    return d?.stage !== "done" || d.version == null || occupied(d.reportedFailures) || occupied(d.phaseIssues) || !!d.externalClosure || t.dependencyVersions?.[id] !== d.version;
  });
}
function fences(data) {
  return data.flatMap(
    (t) => Object.values(t.checkStop ?? {}).map(
      (j) => (j.resources ?? []).filter((r) => !/^slot:|^account:/.test(r))
    )
  );
}
function workspaceOwners(t, data, root, aliases) {
  const key9 = pathKey(root, aliases);
  return data.filter(
    (o) => o.item !== t.item && o.projectId === t.projectId && o.workspace?.mode !== "runtime" && (occupied(o.integrationOwner) || o.workspace?.path && !o.workspace.removed && pathKey(o.workspace.path, aliases) === key9) && (!CLOSED.has(o.stage) || occupied(o.jobs) || occupied(o.checkStop))
  );
}
var queued = (t) => !!(t.slotWait || t.accountWait || t.workspaceWait || t.stage === "integrate");
function planQueue({ tickets: tickets3, projects, native: native2, now: now2, held, inventory: inventory4, request: request2 }, aliases) {
  const policy3 = { maxExecutors: 3, agingMinutes: 30, ...projects.policy };
  const all = new Map(tickets3.map((t) => [t.item, t]));
  const running = tickets3.flatMap((t) => Object.values(t.jobs ?? {}).map((j) => j.resources ?? []));
  let slots = policy3.maxExecutors - running.length;
  const busy3 = [
    ...running,
    ...fences(tickets3),
    ...tickets3.flatMap((t) => t.opsRunning?.resources ? [t.opsRunning.resources] : [])
  ];
  const candidates3 = tickets3.filter(
    (t) => (queued(t) || request2?.[0] === t.item) && !HOLD.has(t.stage) && !CLOSED.has(t.stage) && permits(t, native2.get(t.item)) && !unmet(t, all).length
  );
  const waits2 = candidates3.filter((t) => !occupied(t.checkStop) && !occupied(t.recoveryLimit)).flatMap((t) => {
    const jobs = { ...t.slotWait, ...t.accountWait };
    if (request2?.[0] === t.item && !Object.hasOwn(jobs, request2[1])) jobs[request2[1]] = request2[2];
    return Object.entries(jobs).map(([job, w]) => {
      const age = Math.max(0, now2 - (w.since ?? now2));
      const rank = Math.max(0, Number(t.priority?.[1] || 0) - Math.floor(age / (60 * policy3.agingMinutes)));
      return { job, w, t, rank };
    });
  }).sort(
    (a, b) => Number(!!a.w.deferred) - Number(!!b.w.deferred) || a.rank - b.rank || (a.w.since ?? 0) - (b.w.since ?? 0) || a.t.item - b.t.item || compare(a.job, b.job)
  );
  const grants = [];
  for (const { job, w, t } of waits2) {
    const cost = slotCost(w, t.jobs);
    if (cost && slots <= 0) continue;
    const resources = [...w.resources];
    let account = null;
    if (w.pool) {
      const ids = selectAccounts(inventory4.get(w.pool) ?? [], held, busy3, w.accountCount);
      if (!ids) continue;
      resources.push(...ids);
      account = ids.length === 1 ? ids[0] : ids;
    }
    if (resources.some((a) => busy3.some((group) => group.some((b) => overlap(a, b))))) continue;
    busy3.push(resources);
    slots -= cost;
    grants.push([{ item: t.item, job, version: t.version, coordinatorChat: t.coordinatorChat }, account]);
  }
  const ready3 = grants.map(([target2]) => target2);
  const seen = /* @__PURE__ */ new Set();
  candidates3.sort(
    (a, b) => compare(a.priority, b.priority) || compare(a.created, b.created) || a.item - b.item
  );
  for (const step2 of ["integrate", "workspace"])
    for (const t of candidates3) {
      const id = t.projectId, root = id && projects.projects?.[id]?.root;
      if (!id || !root || seen.has(id) || (step2 === "integrate" ? t.stage !== "integrate" : !t.workspaceWait))
        continue;
      const holders2 = workspaceOwners(t, tickets3, root, aliases);
      if (holders2.length && (step2 !== "workspace" || t.workspaceWait?.mode !== "read" || holders2.some((o) => o.workspace?.mode === "write")))
        continue;
      seen.add(id);
      ready3.push({ item: t.item, version: t.version, job: step2, step: step2, coordinatorChat: t.coordinatorChat });
    }
  return { grants, ready: ready3 };
}

// scheduler/read-tasks.ts
function readTasks(db) {
  const data = db.all("SELECT data FROM tickets").map((r) => decodeLedger(r.data));
  const compare3 = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  return data.sort(
    (a, b) => compare3(a.priority, b.priority) || compare3(a.created, b.created) || a.item - b.item
  );
}

// scheduler/assignment.ts
function assignment(t) {
  switch (t.stage) {
    case "test":
      return t.tester ?? t.repair?.tester ?? "测试工程师";
    case "fix":
      return t.repair?.owner ?? null;
    case "diagnose":
      return "架构师";
    case "build":
      return t.verification?.role ?? null;
    default:
      return null;
  }
}
var waits = (t) => ({
  ...t.slotWait,
  ...t.accountWait
});

// host/sessions.ts
var import_node_path6 = require("node:path");
var sessionPath = (cache) => (0, import_node_path6.join)(cache, "agent-session-domain.db");
function capabilities(db) {
  const journal = db.columns("journal_items"), records = db.columns("agent_session_records");
  const activity2 = ["session_id", "kind", "payload_json"].every((k) => journal.has(k));
  const features = {
    activity: activity2,
    threads: journal.has("session_id") && journal.has("codex_thread_id"),
    context: activity2 && journal.has("ordinal"),
    notices: activity2 && journal.has("message_role"),
    signals: activity2 && journal.has("hidden"),
    settlement: records.has("session_id") && records.has("record_json")
  };
  return features;
}
var journalQuery = `SELECT json_extract(payload_json,'$.observedAt') atMs,
 json_extract(payload_json,'$.body.input.command') command,
 json_extract(payload_json,'$.body.exitCode') code,json_extract(payload_json,'$.body.durationMs') ms,
 substr(json_extract(payload_json,'$.body.output.head'),1,512) head,json_extract(payload_json,'$.body.state') state,
 json_extract(payload_json,'$.body.output.digest') digest,json_extract(payload_json,'$.body.output.byteLength') size,json_extract(payload_json,'$.body.name') name
 FROM journal_items WHERE session_id=? AND kind='tool-call' AND hidden=0 AND json_valid(payload_json)
 AND json_extract(payload_json,'$.observedAt') BETWEEN ? AND ? ORDER BY atMs`;
var Sessions = class {
  constructor(db) {
    this.db = db;
    this.features = capabilities(db);
  }
  db;
  features;
  threads() {
    const db = this.db;
    return this.features.threads ? db.all(
      "SELECT DISTINCT session_id chat,codex_thread_id k FROM journal_items WHERE codex_thread_id IS NOT NULL"
    ) : [];
  }
  lastTurn(chat) {
    if (!this.features.settlement) return;
    const rows = this.db.all(
      "SELECT CASE WHEN json_valid(record_json) THEN json_extract(record_json,'$.lastTurn.state') END state,CASE WHEN json_valid(record_json) THEN json_extract(record_json,'$.lastTurn.outcome') END outcome FROM agent_session_records WHERE session_id=? LIMIT 2",
      chat
    );
    return rows.length === 1 ? rows[0] : void 0;
  }
  context(chat) {
    if (!this.features.context) return;
    const db = this.db;
    const row = db.one(
      "SELECT json_extract(payload_json,'$.body.contextUsage.used') AS usage FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) AND json_type(payload_json,'$.body.contextUsage.used')='object' ORDER BY ordinal DESC LIMIT 1",
      chat
    );
    const usage2 = JSON.parse(row?.usage ?? "null");
    if (Number.isFinite(usage2?.windowTokens) && usage2.windowTokens > 0 && Number.isFinite(usage2.usedTokens) && usage2.usedTokens >= 0)
      return usage2.usedTokens / usage2.windowTokens;
    if (Number.isFinite(usage2?.percentage) && usage2.percentage >= 0) return usage2.percentage / 100;
  }
  turns(chat) {
    if (!this.features.activity) return [];
    const db = this.db;
    return db.all(
      "SELECT json_extract(payload_json,'$.body.startedAt') start, json_extract(payload_json,'$.body.completedAt') finish, json_extract(payload_json,'$.body.state') state FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) ORDER BY start",
      chat
    );
  }
  toolTimes(chat) {
    if (!this.features.activity) return [];
    const db = this.db;
    return db.all(
      "SELECT json_extract(payload_json,'$.observedAt') atMs FROM journal_items WHERE session_id=? AND kind='tool-call' AND json_valid(payload_json)",
      chat
    );
  }
  stats(chat) {
    if (!this.features.activity) return;
    const db = this.db;
    return db.one(
      "SELECT count(*) n,sum(kind='tool-call') tools,sum(kind='turn') turns,MAX(CASE WHEN kind='turn' AND json_valid(payload_json) THEN json_extract(payload_json,'$.body.contextUsage.used.usedTokens') END) peak FROM journal_items WHERE session_id=? AND kind in ('tool-call','turn')",
      chat
    );
  }
  tools(chat) {
    if (!this.features.activity) return [];
    const db = this.db;
    const sql = "SELECT json_extract(payload_json,'$.body.name') name,json_extract(payload_json,'$.body.state') state,json_extract(payload_json,'$.body.exitCode') code,json_extract(payload_json,'$.body.input') raw,json_extract(payload_json,'$.body.output.digest') hash,json_extract(payload_json,'$.body.output.byteLength') bytes,json_extract(payload_json,'$.body.durationMs') ms FROM journal_items WHERE session_id=? AND kind='tool-call' AND json_valid(payload_json) ORDER BY json_extract(payload_json,'$.observedAt')";
    return db.db.prepare(sql).iterate(chat);
  }
  calls(chat, lo, hi) {
    if (!this.features.signals) return null;
    const q = this.db.db.prepare(journalQuery);
    const text5 = (x) => typeof x === "string" ? x : null;
    const num = (x) => typeof x === "number" && Number.isFinite(x) ? x : null;
    return Array.from(q.iterate(chat, lo, hi), (row) => {
      const { atMs: at2, command: command2, code, ms, head, state, digest: digest3, size, name } = row;
      return [
        num(at2),
        text5(command2),
        num(code),
        num(ms),
        text5(head),
        text5(state),
        text5(digest3),
        num(size),
        text5(name) ?? void 0
      ];
    });
  }
  direct(t, links, assignments) {
    if (!this.features.notices) return /* @__PURE__ */ new Map();
    return directChats(this.db, t, links, assignments);
  }
};
function readSessions(cache, read2, file = sessionPath(cache), timeoutMs = 450) {
  return withDb(file, (db) => read2(new Sessions(db)), "read", timeoutMs);
}
function directChats(db, t, links, assignments) {
  const extra2 = /* @__PURE__ */ new Map();
  if (!t.run || !valid(t.coordinatorChat)) return extra2;
  const from = "orca_session_id:" + t.coordinatorChat;
  const sql = `SELECT session_id chat,
    json_extract(payload_json,'$.observedAt') sent,
    json_extract(payload_json,'$.body.from.orchestration') envelope,
    json_extract(payload_json,'$.body.blocks[0].text') firstLine
    FROM journal_items WHERE kind='message' AND message_role='user' AND json_valid(payload_json)
    AND json_extract(payload_json,'$.body.from.orchestration.messages[0].runId')=?`;
  const refused = /* @__PURE__ */ new Set();
  for (const row of db.all(sql, t.run)) {
    const { chat } = row;
    if (!valid(chat) || links.has(chat) || refused.has(chat) || typeof row.firstLine !== "string") continue;
    if (typeof row.envelope !== "string" || !row.envelope.startsWith("{")) continue;
    const env = JSON.parse(row.envelope);
    const m = env?.messages?.[0];
    if (!m || typeof m.messageId !== "string" || !Array.isArray(env.messages) || !Number.isSafeInteger(row.sent))
      continue;
    if (env.message !== "mail-notice" || env.mailbox !== "orca_session_id:" + chat || env.messages.length !== 1 || m.from !== from || !m.messageId)
      continue;
    if (!Array.isArray(m.content?.subject)) continue;
    const [a, b] = m.content.subject;
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b <= a || b > row.firstLine.length || !row.firstLine.slice(0, a).includes("(question)"))
      continue;
    const parts = row.firstLine.slice(a, b).split(" · ");
    const role2 = parts.slice(1, 3).filter(
      (part2) => part2 !== LEAD && (t.teamScope?.general ? customBinding(t, part2) : ROLES.has(part2))
    );
    if (parts[0] !== "#" + t.item || role2.length !== 1) {
      extra2.delete(chat);
      refused.add(chat);
      continue;
    }
    if (extra2.has(chat) && extra2.get(chat) !== role2[0]) {
      extra2.delete(chat);
      refused.add(chat);
      continue;
    }
    extra2.set(chat, role2[0]);
    const previous = assignments.get(m.messageId);
    if (!previous) assignments.set(m.messageId, { chat, start: row.sent });
    else if (previous.chat !== chat) {
      for (const id of [previous.chat, chat]) {
        refused.add(id);
        extra2.delete(id);
      }
    } else if (Number.isSafeInteger(row.sent)) previous.start = Math.min(previous.start ?? row.sent, row.sent);
  }
  for (const chat of extra2.keys()) {
    const mixed = db.one(
      `SELECT 1 FROM journal_items WHERE session_id=? AND kind='message' AND message_role='user'
      AND (NOT json_valid(payload_json) OR json_extract(payload_json,'$.body.from.orchestration.messages[0].runId') IS NOT ?
        OR json_extract(payload_json,'$.body.from.orchestration.messages[0].from') IS NOT ?) LIMIT 1`,
      chat,
      t.run,
      from
    );
    if (mixed) extra2.delete(chat);
  }
  for (const [ref, a] of assignments) if (!extra2.has(a.chat)) assignments.delete(ref);
  if (assignments.size)
    for (const row of db.all(
      `SELECT json_extract(payload_json,'$.observedAt') atMs,
    json_extract(payload_json,'$.body.from.orchestration') envelope,
    json_extract(payload_json,'$.body.blocks[0].text') content
    FROM journal_items WHERE session_id=? AND kind='message' AND message_role='user' AND json_valid(payload_json)
    AND json_extract(payload_json,'$.body.from.orchestration.message')='mail-notice'`,
      t.coordinatorChat
    )) {
      const env = JSON.parse(row.envelope);
      if (env.mailbox !== "run:" + t.run || !Array.isArray(env.messages) || typeof row.content !== "string")
        continue;
      for (const m of env.messages) {
        const range = m?.content?.payload;
        if (m?.runId !== t.run || !Array.isArray(range) || !range.every(Number.isSafeInteger) || range.length !== 2 || range[0] < 0 || range[1] > row.content.length)
          continue;
        try {
          const payload2 = JSON.parse(row.content.slice(...range));
          const a = assignments.get(payload2.requestId);
          if (!a || m.from !== "orca_session_id:" + a.chat || !payload2.botAnswer || !Number.isSafeInteger(row.atMs) || row.atMs < (a.start ?? 0))
            continue;
          a.end = Math.max(a.end ?? 0, row.atMs);
        } catch {
          continue;
        }
      }
    }
  return extra2;
}

// scheduler/registry.ts
function requireConnection(db) {
  if (!db) throw new ValueError("需要已关联的调度台账");
  return db;
}
function home(db) {
  db = requireConnection(db);
  return Path(db.filename).resolve().parent;
}
function config(db, file = "projects") {
  const path2 = joinPath(home(db), file + ".json");
  return path2.isFile() ? parse2(path2.readText()) : {};
}
function match(db, name) {
  if (typeof name !== "string") throw new ValueError("请明确项目或使用登记的完整目录", "project_required");
  const norm = (s) => fold(s.replaceAll("\\", "/").replace(/\/+$/, "").replace(/\s+/g, ""));
  const candidates3 = config(db).projects ?? {};
  if (Object.hasOwn(candidates3, name)) return name;
  const ids = Object.keys(candidates3).filter((id) => {
    const p = candidates3[id];
    return [p.name, p.root, ...p.aliases ?? []].some((v) => norm(v) === norm(name));
  });
  ensure(ids.length === 1, "请明确项目或使用登记的完整目录", "project_required");
  return ids[0];
}
function project(db, pid) {
  const p = config(db).projects;
  if (!p || !Object.hasOwn(p, pid)) throw new ValueError("未登记该项目", "project_required");
  return p[pid];
}
function registry(db, pid) {
  const p = project(db, pid);
  const runtime = config(db, "environments").environments?.[p.environment];
  if (!runtime || runtime.mode !== "single") throw new ValueError("未登记单实例环境", "environment_missing");
  ensure(p.personalBranch !== p.integrationBranch, "个人分支和公共分支必须分开");
  ensure(/^[a-zA-Z0-9_.-]+$/.test(pid) && pid !== "." && pid !== "..", "项目 ID 无效");
  return { ...p, id: pid, runtime };
}
function select(db, pid, name) {
  const main3 = project(db, pid).environment, key9 = name || main3;
  const runtime = config(db, "environments").environments?.[key9];
  if (!runtime || (runtime.projects?.length || key9 !== main3) && !runtime.projects?.includes(pid))
    throw new ValueError("环境未登记或与项目不符", "environment_missing");
  ensure(runtime.mode === "single" && runtime.services?.length, "环境必须有可协调的服务");
  return runtime;
}

// scheduler/session-policy.ts
var defaults = [70, 85, 92];
function thresholds(db) {
  try {
    const values2 = db && config(db).policy?.contextThresholds;
    if (Array.isArray(values2) && values2.length === 3 && values2.every((n, i) => Number.isInteger(n) && n > 0 && n <= 100 && (!i || n > values2[i - 1])))
      return values2;
  } catch {
  }
  return defaults;
}
function contextAdvice(kind2, ratio, limits = defaults) {
  if (ratio === void 0 || !Number.isFinite(ratio) || ratio < 0) return;
  const percent = Math.floor(ratio * 100 + 1e-8);
  if (percent < limits[0]) return;
  const level = percent >= limits[2] ? "critical" : percent >= limits[1] ? "high" : "watch";
  const advice2 = kind2 === "home" ? "固定当前 Home。只收结论、待决定项与事项入口。压缩后按需读 coord.cjs overview，勿新建或关闭 Home。" : "保留原事项、Run 和回执路由。阶段边界用 next 核对版本、在途和待验项，先留简短交接再继续，不自动分叉。";
  return { percent, level, rotate: false, advice: advice2 };
}
function inferScope(x) {
  const note = typeof x.note === "string" ? x.note : "";
  const hashes = new Set(
    typeof x.baseline === "string" ? [x.baseline] : note.match(/\b(?:[a-f0-9]{64}|[a-f0-9]{40})\b/gi) ?? []
  );
  if (hashes.size !== 1) return;
  const sha = [...hashes][0];
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha)) return;
  const hints = typeof x.repository === "string" ? [x.repository] : [
    ...note.match(/https?:\/\/[\w.-]+(?::\d+)?\/[\w.-]+(?:\/[\w.-]+)+/gi) ?? [],
    ...Array.from(
      note.matchAll(/(?:^|[\s"'(])([\w.-]+\/[\w.-]+)@(?:[a-f0-9]{64}|[a-f0-9]{40})\b/gi),
      (m) => m[1]
    )
  ];
  const repos = new Set(
    hints.map((h) => {
      const github = /^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)(?:\/|$)/i.exec(h);
      return (github?.[1] ?? h.replace(/^https?:\/\//i, "")).replace(/\/$/, "").replace(/\.git$/i, "");
    })
  );
  if (repos.size !== 1) return;
  const repo = [...repos][0];
  if (!/^[\w.-]+(?::\d+)?(?:\/[\w.-]+)+$/.test(repo) || repo.length > 95) return;
  return repo + "@" + sha.toLowerCase();
}
function contextLoad(chat) {
  try {
    return readSessions(orcaProfile(), (db) => db.context(chat));
  } catch {
  }
}
function scopeKey(t) {
  return t.sessionScope || (t.currentPhase ? "phase:" + t.version : t.projectId ? "project:" + t.projectId : "");
}
function chatChoice(t, role2, load3, limits = defaults) {
  const chat = t.chats?.[role2];
  const previous = t.chatScopes?.[role2];
  const scope2 = scopeKey(t);
  if (!chat) return { chat: "new" };
  if (t.handoffs?.[role2] || Object.values(waits(t)).some((w) => w.role === role2) || ["fix", "diagnose"].includes(t.stage))
    return { chat };
  if (role2 === QA && t.blind && previous?.version !== t.version)
    return { chat: "new", replacementReason: "独立盲测，隔离上轮测试信息" };
  if (scope2 && (previous ? previous.key !== scope2 : !!t.currentPhase || !!t.sessionScope) || !scope2 && previous?.key && previous.version !== t.version)
    return { chat: "new", replacementReason: "项目、基线或独立阶段变化，保留原会话记录" };
  if (load3 !== void 0 && load3 >= limits[1] / 100 && (previous ? previous.version !== t.version : !!t.currentPhase))
    return { chat: "new", replacementReason: "上轮上下文已达 " + limits[1] + "%，在版本边界交接" };
  return {
    chat,
    ...load3 !== void 0 && load3 >= limits[0] / 100 ? { contextAdvice: "上下文已达 " + limits[0] + "%，下个独立阶段优先换会话" } : {}
  };
}
function scopeValue(value) {
  return safeText(value, 160);
}

// scheduler/overview.ts
function overview(home2, me) {
  const path2 = joinPath(home2, "state.sqlite");
  if (!path2.isFile()) return { open: [], recent: [], missing: true };
  const db = new Connection(path2, { readOnly: true });
  try {
    db.run("BEGIN");
    const legacy = db.has("config") ? legacyOwner(db) : void 0;
    const tasks = readTasks(db).filter((t) => !me?.entry || (nativeOwner(t) ?? legacy) === me.entry.id);
    const data = tasks.filter(
      (t) => !me || me.home || t.coordinatorChat === me.id || t.entryChat === me.id || t.parentChat === me.id
    );
    const native2 = /* @__PURE__ */ new Map();
    if (db.has("native"))
      for (const row of db.all("SELECT id,data FROM native")) native2.set(row.id, JSON.parse(row.data));
    const policy3 = thresholds(db);
    const context = me ? contextAdvice(me.home ? "home" : "coordinator", contextLoad(me.id), policy3) : void 0;
    const views = data.map((t) => {
      const mirror2 = native2.get(t.item);
      const jobs = Object.values(t.jobs ?? {});
      const states = jobs.map((j) => j.notice?.state);
      const alerts = [];
      if (t.approval || t.stage === "decision") alerts.push("等待决定");
      if (states.some((s) => s === "unknown" || s === "notified")) alerts.push("投递待核实");
      if (states.includes("pending")) alerts.push("待原会话续发");
      if (jobs.some((j) => !j.ref)) alerts.push("派工绑定待核实");
      if (jobs.some((j) => j.receipt)) alerts.push("回执待核对");
      if (nonempty(t.checkStop) || nonempty(t.handoffs) || nonempty(t.recoveryLimit))
        alerts.push("交接待核实");
      if (t.stage === "paused" || t.stage === "blocked") alerts.push("保留暂停或阻塞，核实恢复条件");
      if (t.workspaceWait || nonempty(waits(t))) alerts.push("资源等待");
      if (mirror2 && (!CLOSED.has(t.stage) && mirror2.chat && t.coordinatorChat && mirror2.chat !== t.coordinatorChat || CLOSED.has(mirror2.status) !== CLOSED.has(t.stage)))
        alerts.push("核对原生事项");
      if (t.phaseQueue?.length && t.stage === "done" && !t.externalClosure) alerts.push("仍有未完成阶段");
      const open3 = !CLOSED.has(t.stage) || jobs.length > 0 || alerts.length > 0;
      const pendingCleanupVersions = Object.entries(t.qaCleanup ?? {}).filter(([, s]) => s === "pending").map(([v]) => Number(v));
      return {
        item: t.item,
        ...t.nativeNumber ? { nativeNumber: t.nativeNumber } : {},
        ...t.teamScope ? { team: t.teamScope.team } : {},
        title: text2(t.title, 64),
        project: text2(t.projectId || t.project, 40),
        stage: t.stage,
        version: t.version,
        updated: t.updated,
        open: open3,
        alerts,
        ...pendingCleanupVersions.length ? { pendingCleanupVersions } : {},
        ...t.coordinatorChat ? { coordinatorChat: t.coordinatorChat } : {},
        ...open3 ? {
          run: t.run,
          rev: t.rev,
          roles: jobs.map((j) => j.role),
          remaining: t.phaseQueue?.length ?? 0,
          ...t.currentPhase ? { phase: text2(t.currentPhase, 48) } : {},
          ...t.approval?.step ? { approval: t.approval.step } : {},
          next: alerts[0] ?? (jobs.length ? "等待原岗位回执" : "由原协调会话核对 next " + t.item)
        } : {
          outcome: t.externalClosure ? "未验收" : t.reportedFailures?.length || t.phaseIssues?.length || nonempty(t.reportGaps) ? "含失败或阻塞" : t.assessment?.result ?? t.stage
        }
      };
    });
    const limit = config(db).policy?.summaryLimit;
    const recent = views.filter((v) => !v.open).sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
    const open2 = views.filter((v) => v.open);
    const max = limit && Number.isSafeInteger(limit) && limit > 0 ? limit : 24;
    const known = new Set(tasks.map((t) => t.intakeId));
    const pendingCleanup = views.flatMap(
      (v) => v.pendingCleanupVersions?.length ? [{ item: v.item, versions: v.pendingCleanupVersions }] : []
    );
    const starting = db.has("config") ? db.all(
      "SELECT json_extract(data,'$.title') title,json_extract(data,'$.nativeOwner') owner, json_extract(data,'$.parentChat') parent,json_extract(data,'$.intakeId') id, json_extract(data,'$.delivery') delivery FROM config WHERE name LIKE 'intake:%' AND json_valid(data)"
    ).filter(
      (x) => !known.has(x.id) && (!me?.entry || (x.owner ?? legacy) === me.entry.id) && (!me || me.home || x.parent === me.id)
    ).map((x) => ({
      title: text2(x.title, 64),
      status: x.delivery === "sent" ? "已投递待建卡" : "先核对投递，勿重发"
    })) : [];
    return {
      open: open2.slice(0, max),
      openCount: open2.length,
      more: Math.max(0, open2.length - max),
      recent: recent.slice(0, 3),
      starting: starting.slice(0, max),
      startingCount: starting.length,
      ...pendingCleanup.length ? { pendingCleanup: pendingCleanup.slice(0, max), pendingCleanupCount: pendingCleanup.length } : {},
      ...context ? { context } : {},
      instruction: "固定当前 Home。按原事项和协调会话续办，投递状态不明先核对，勿重发。审批、手动暂停与阶段授权保持原样。超出摘要范围时按原卡核对 routes。"
    };
  } finally {
    db.finish(false);
  }
}

// scheduler/coord-host.ts
var import_node_fs6 = require("node:fs");
var import_node_path7 = require("node:path");

// scheduler/fields.ts
function field(input, key9) {
  return Object.hasOwn(input, key9) ? Reflect.get(input, key9) : void 0;
}
function val(input, k, n = 200) {
  const limit = k === "note" && n === 200 ? 1e3 : n;
  const v = field(input, k);
  if (typeof v !== "string" || !v.trim() || [...v.trim()].length > limit)
    throw new ValueError(k + " 必填，最多 " + limit + " 字", "missing_field", k);
  return v.trim();
}
function names(input, k) {
  const list = field(input, k);
  if (!Array.isArray(list) || !list.length || !list.every((v) => typeof v === "string" && v.trim()))
    throw new ValueError(k + " 需要非空字符串数组", "missing_field", k);
  const values2 = list.map((v) => v.trim());
  ensure(new Set(values2).size === values2.length, k + " 存在重复项");
  return values2;
}
function key4(k) {
  const raw = k.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  const s = fold(raw);
  const sep2 = s.indexOf(":"), kind2 = s.slice(0, sep2), part2 = s.slice(sep2 + 1);
  ensure(sep2 !== -1 && !s.split("/").includes("..") && part2.trim(), "资源须含类型和稳定标识");
  if (kind2 === "service" || kind2 === "service-read") {
    const [host, ...tail] = part2.split("/");
    if (["localhost", "127.0.0.1", "[::1]", "::1"].includes(host))
      return kind2 + ":localhost/" + tail.join("/");
  }
  if (kind2 === "account") {
    const pair = part2.split("/");
    ensure(pair.length === 2 && pair.every((s2) => s2.trim()), "请使用认证域和稳定账号代号");
  }
  if (kind2 === "file") {
    const path2 = Path(raw.slice(sep2 + 1));
    ensure(path2.isAbsolute(), "file 资源请用实际绝对路径，不能用相对名称或临时别名");
    return "file:" + fold(path2.resolve().toPosix().replace(/\/+$/, ""));
  }
  return s;
}
function check_chat(t, role2, input, all, current4) {
  const chat = UUID(input.replace(/^orca_session_id:/, ""));
  ensure(
    !all.some((o) => [o.coordinatorChat, o.parentChat, o.entryChat].includes(chat)),
    "负责人聊天不能用作专业执行聊天"
  );
  ensure(
    !all.some((o) => o.item !== t.item && o.usedChats?.includes(chat)),
    "其他需求已使用此聊天，核实收件人，禁止继续派发"
  );
  ensure(
    !all.some(
      (o) => Object.values(o.jobs).some((j) => j !== current4 && (j.chat === chat || j.target === chat))
    ),
    "此聊天仍有在途派工"
  );
  ensure(!Object.entries(t.chats ?? {}).some(([k, id]) => k !== role2 && id === chat), "不同角色不能共用聊天");
  return chat;
}
function register_route(t, x, all) {
  const chat = UUID(val(x, "coordinatorChat"));
  ensure(
    !all.some((o) => o.coordinatorChat === chat || o.usedChats?.includes(chat)),
    "协调聊天已用于其他需求或专业派工"
  );
  if (Object.hasOwn(x, "parentChat") || Object.hasOwn(x, "requestRef")) {
    const parent = UUID(val(x, "parentChat")), ref = val(x, "requestRef");
    ensure(parent !== chat && !all.some((o) => o.usedChats?.includes(parent)), "无效入口聊天");
    ensure(!all.some((o) => o.requestRef === ref), "原消息已有归属，不可重复受理");
    Object.assign(t, { parentChat: parent, requestRef: ref });
  }
  if (Object.hasOwn(x, "intakeId")) {
    const id = val(x, "intakeId");
    ensure(!all.some((o) => o.intakeId === id), "受理号已经关联其他事项");
    t.intakeId = id;
  }
  t.coordinatorChat = chat;
  return null;
}

// scheduler/coord-host.ts
var HOME = joinPath(Path.home(), ".orca-rd");
var MANAGER = LEAD;
var cli = orca;
function chats(exe, role2) {
  const listing = cli(exe, "bot", "chats", "--bot", role2);
  if (!Array.isArray(listing.chats)) throw new ValueError("未能核实岗位聊天");
  return { bot: listing.bot, chats: listing.chats };
}
function entries2() {
  const file = joinPath(joinPath(Path.home(), ".orca-rd"), "state.sqlite");
  if (!file.isFile()) return [];
  return withDb(String(file), (db) => {
    if (!db.has("config")) return [];
    const byId = /* @__PURE__ */ new Map();
    const legacy = legacyOwner(db);
    if (legacy) byId.set(legacy, { name: MANAGER, id: legacy });
    if (db.has("tickets"))
      for (const row of db.all(
        "SELECT DISTINCT json_extract(data,?) AS lead FROM tickets WHERE json_extract(data,'$.stage') NOT IN ('done','canceled') AND json_extract(data,'$.teamScope') IS NOT NULL",
        "$.teamScope.bots." + LEAD
      )) {
        if (!row.lead) continue;
        const entry = JSON.parse(row.lead);
        byId.set(entry.id, entry);
      }
    for (const scope2 of publishedTeams(db)) {
      const entry = scope2.bots[LEAD];
      if (entry) byId.set(entry.id, entry);
    }
    return [...byId.values()];
  });
}
function identity2(exe, expected) {
  const choices2 = expected ? [expected] : entries2();
  const multiple = choices2.length > 1;
  const listing = multiple ? cli(exe, "bot", "chats") : chats(exe, expected?.id ?? choices2[0]?.id ?? MANAGER);
  if (!Array.isArray(listing.chats)) throw new ValueError("未能核实岗位聊天");
  let entry = choices2[0];
  if (multiple) {
    const bots = cli(exe, "bot", "list").bots ?? [];
    const matches2 = choices2.filter((b) => b.name === listing.bot && matchesBinding(bots, b.name, b.id));
    ensure(matches2.length === 1, "请从已发布团队的入口 Bot 聊天受理", "wrong_chat");
    entry = matches2[0];
  } else if (entry && (expected || listing.bot || entry.name !== MANAGER)) {
    ensure(listing.bot === entry.name, "入口 Bot 已变化，核对并重新发布岗位绑定", "wrong_chat");
    if (!expected)
      ensure(
        matchesBinding(cli(exe, "bot", "list").bots ?? [], entry.name, entry.id),
        "入口 Bot 已变化，核对并重新发布岗位绑定"
      );
  }
  const active2 = listing.chats.filter((c) => !c.closed);
  const me = active2.filter((c) => c.self);
  ensure(me.length === 1, "需从本机团队入口 Bot 自己的聊天使用，不能代入其他会话", "wrong_chat");
  return [entry ? { ...me[0], entry } : me[0], new Set(active2.map((c) => c.id))];
}
function bareSubject(title2, manager) {
  return title2.startsWith(manager) ? title2.slice(manager.length).replace(/^\s*[:：]\s*/, "") : title2;
}
function questionChat(exe, t, ref, subject) {
  if (!t.run || !t.coordinatorChat) return;
  const messages = readInbox(
    (...args) => cli(exe, ...args),
    t.run,
    (rows) => rows.some((m2) => m2.id === ref)
  );
  const hits = messages.filter((m2) => m2.id === ref);
  if (hits.length !== 1) return;
  const m = hits[0];
  if (m.run_id !== t.run || m.type !== "question" || m.from_handle !== "orca_session_id:" + t.coordinatorChat || !m.to_handle?.startsWith("orca_session_id:") || !m.subject?.startsWith("#" + t.item + " · ") || subject !== void 0 && m.subject !== subject)
    return;
  return m.to_handle.slice("orca_session_id:".length);
}
function verify_chat(exe, role2, chat, item = null, manager = MANAGER, original) {
  const listing = chats(exe, role2);
  const matches2 = listing.chats.filter((c) => c.id === chat && !c.home && !c.closed);
  ensure(listing.bot === role2 && matches2.length === 1, "未核实该岗位的独立在用聊天，保留原派工，禁止重复发送");
  if (item !== null) {
    const label2 = bareSubject(matches2[0].title || "", manager);
    const tag = /^(?:执行\s*)?#(\d+)\b/.exec(label2);
    ensure(
      tag ? Number(tag[1]) === item : original?.() === chat,
      "首次派工须核实本单编号与岗位聊天标题，核对原消息，勿重发"
    );
  }
  return null;
}
function preflight(exe, t, ev) {
  if (ev.op === "reserve") {
    const role2 = val(ev, "role");
    if (role2 === "Worker") return null;
    ensure(
      SPECIALISTS.has(role2) || customBinding(t, role2),
      "仅向团队在用岗位派工，评审和裁决由本单负责人负责"
    );
    const { bots } = cli(exe, "bot", "list");
    const name = botName(t, role2);
    ensure(
      name !== botName(t, LEAD) && matchesBinding(bots ?? [], name, t.teamScope?.bots[role2]?.id),
      "请先核实本机唯一可用的岗位 Bot 及已发布绑定"
    );
    const skill = t.workflow?.business ? workflowTask(t.workflow, role2)?.skill : void 0;
    if (skill) {
      const team2 = t.teamScope, bot = team2?.bots[role2];
      if (!team2 || !bot || !team2.capabilities?.[role2]?.includes(skill) || !skillId(skill))
        throw new ValueError("请核实当前节点所需的团队能力");
      let mounted = false;
      try {
        for (const entry of Path((0, import_node_path7.join)(String(Path.home()), ".orca", "bots")).glob("*/bot.json")) {
          let info;
          try {
            info = JSON.parse(entry.readText());
          } catch {
            continue;
          }
          if (info.id !== bot.id || info.name !== bot.name) continue;
          const path2 = import_node_fs6.realpathSync.native((0, import_node_path7.join)(String(entry.parent), "skills", skill, "SKILL.md"));
          const allowed4 = valid2(skill) ? [(0, import_node_path7.join)(String(Path.home()), ".agents", "skills", skill, "SKILL.md")] : [];
          if (team2.teamId) allowed4.push((0, import_node_path7.join)(String(HOME), "teams", team2.teamId, "skills", skill, "SKILL.md"));
          if (allowed4.includes(path2)) {
            check(skill, (0, import_node_fs6.readFileSync)(path2, "utf8"), true);
            mounted = true;
          }
          break;
        }
      } catch {
      }
      ensure(mounted, "未核实本节点所需的 Skill 挂载，请在能力中心应用后重试 · " + skill);
    }
    const target2 = ev.chat || t.handoffs?.[role2]?.chat || t.chats?.[role2];
    if (target2 && target2 !== "new") verify_chat(exe, name, UUID(target2.replace(/^orca_session_id:/, "")));
  } else if (ev.op === "attach") {
    const key9 = val(ev, "job");
    const job = t.jobs[key9];
    ensure(Object.hasOwn(t.jobs, key9) && job && !job.ref, "请先核实派工预留和已登记的回执");
    if (Object.hasOwn(job, "target")) {
      ensure(/^msg_[\p{L}\p{N}_-]+$/u.test(val(ev, "ref")), "需要原始 Bot 派工消息 ID");
      const chat = UUID(val(ev, "chat").replace(/^orca_session_id:/, ""));
      verify_chat(
        exe,
        botName(t, job.role),
        chat,
        job.target === "new" ? t.item : null,
        botName(t, LEAD),
        () => questionChat(exe, t, val(ev, "ref"))
      );
      return [botName(t, job.role), chat];
    }
  }
  return null;
}
function open_tab(exe, role2, chat) {
  try {
    cli(exe, "bot", "chats", "open", chat, "--bot", role2);
    return { role: role2, chat, opened: true };
  } catch (error) {
    if (error instanceof Exit) throw error;
    return {
      role: role2,
      chat,
      opened: false,
      notice: "派工已登记，标签显示待核实。仅用 bot chats open 恢复显示，禁止重发任务"
    };
  }
}
function manager_item(exe, t, include_closed = false) {
  const chat = t.coordinatorChat;
  if (!chat) throw new ValueError("原生主卡聊天或负责人不符");
  const manager = botName(t, LEAD);
  const args = ["bot", "item", "list", "--bot", manager, "--chat", chat, "--limit", "100"];
  if (include_closed) args.push("--all");
  const seen = /* @__PURE__ */ new Set();
  let owner2, cursor;
  while (true) {
    const page = cli(exe, ...args, ...cursor ? ["--cursor", cursor] : []);
    ensure(
      page.botName === manager && page.botId && (!nativeOwner(t) || nativeOwner(t) === page.botId) && (!owner2 || page.botId === owner2),
      "未能核实原生主卡负责人"
    );
    owner2 = page.botId;
    const matches2 = page.items?.filter((c) => c.number === nativeNumber(t)) ?? [];
    if (matches2.length) {
      const [card2] = matches2;
      ensure(
        matches2.length === 1 && card2.owner?.botId === owner2 && card2.chat?.id === chat,
        "原生主卡聊天或负责人不符"
      );
      return card2;
    }
    cursor = page.nextCursor || page.cursor;
    if (!cursor || seen.has(cursor))
      throw new ValueError("未找到协调聊天的在途主卡或游标重复，交由原协调者核实");
    seen.add(cursor);
  }
}
function mail(exe, chat, title2, body, kind2 = "handoff", manager = MANAGER) {
  const folder = temporaryDirectory("rd-message-");
  try {
    const file = (0, import_node_path7.join)(folder.value, "body.txt");
    (0, import_node_fs6.writeFileSync)(file, body, { mode: 384 });
    const receipt2 = cli(
      exe,
      "orchestration",
      "send",
      "--type",
      kind2,
      "--to",
      "bot:" + manager,
      "--chat",
      chat,
      "--subject",
      title2,
      "--body-file",
      file
    );
    const id = receipt2?.messageId;
    if (!hasReference(id)) throw new CliError({ message: "消息回执缺少有效编号。" }, "orca_unconfirmed");
    return { ...receipt2, messageId: id };
  } finally {
    folder.finish();
  }
}
function comment(exe, item, message3) {
  const receipt2 = cli(exe, "bot", "item", "comment", item, "--text", message3);
  if (!receipt2 || !Object.keys(receipt2).length || receipt2.ok === false || receipt2.item?.number !== void 0 && receipt2.item.number !== item)
    throw new CliError({ message: "进度评论回执待核实。" }, "orca_unconfirmed");
}
function update_batch(exe, card2, out, ev) {
  const { batch } = out, opts = [];
  let msg;
  if (ev.op === "append") {
    const label2 = out.placement === "current" ? "并入本批" : "排入下一批";
    const changed2 = names(ev, "criteria").join("、");
    msg = label2 + " · " + changed2 + "。" + ev.note;
    ensure(Object.hasOwn(card2, "doneMeans"), "原生验收条件未读全，请核对原卡");
    opts.push("--done-means", (card2.doneMeans || "").trimEnd() + "\n新增验收项 · " + changed2);
  } else {
    msg = "上一批已通过，开始第 " + (batch.passed + 1) + " 批。";
  }
  msg += "\n本批 · " + batch.criteria.join("、");
  if (batch.nextBatch.length) msg += "\n下一批 · " + batch.nextBatch.join("、");
  if (ev.op === "append")
    cli(exe, "bot", "item", "set", out.item, "--expected-version", card2.version, ...opts, "--comment", msg);
  else comment(exe, out.item, msg);
  return "已更新原卡";
}
function update_phase(exe, out) {
  const compact3 = (list) => list.join("、").slice(0, 100);
  const msg = (out.phase.passed?.length ? compact3(out.phase.passed) : "上一阶段") + " 验收通过。当前阶段 · " + compact3(out.phase.criteria);
  comment(exe, out.item, msg);
  return "已更新阶段进度";
}

// scheduler/coord-intake.ts
var import_node_util9 = require("node:util");

// engine/authority.ts
var LABELS = {
  requirements: "需求范围",
  prototype: "交互原型",
  experience: "需求与原型",
  architecture: "架构取舍",
  solution: "技术设计与代码实施计划",
  change: "增量变更",
  repair: "新修复方案",
  operations: "环境更新",
  workflow: "流程节点确认",
  choice: "方案选择"
};
var scopes = [
  "technical",
  "planning",
  "fix",
  "testing",
  "recovery",
  "local",
  "prototype",
  "architecture",
  "solution",
  "requirements",
  "repair"
];
var names2 = {
  technical: ["技术方案选择", "Technical choices"],
  planning: ["计划与任务调整", "Planning and scheduling"],
  fix: ["缺陷修复方案", "Fix strategy"],
  testing: ["测试与补验策略", "Test strategy"],
  recovery: ["异常恢复处理", "Recovery"],
  local: ["本机环境更新", "Local services"],
  prototype: ["交互原型确认", "Prototype review"],
  architecture: ["重大架构取舍", "Architecture review"],
  solution: ["技术设计与实施计划", "Solution review"],
  requirements: ["需求范围确认", "Requirements review"],
  repair: ["超限返工一次", "One extra repair"]
};
var scopeLabel = (s, en = false) => names2[s][en ? 1 : 0];
var levelLabel = (n, en = false) => (en ? ["L0 · Human decisions", "L1 · Limited autonomy", "L2 · Full autonomy"] : ["L0 · 人工决策", "L1 · 有限自主决策", "L2 · 完全自主决策"])[n];
var routine = ["technical", "planning", "fix", "testing", "recovery", "local"];
var developer = ["technical", "fix", "testing", "recovery", "local"];
var byRole = /* @__PURE__ */ new Map([
  [LEAD, routine],
  ["前端工程师", developer],
  ["后端工程师", developer],
  ["需求分析师", ["planning", "recovery"]],
  ["架构师", ["technical", "planning", "fix", "recovery"]],
  ["代码审查工程师", ["technical", "recovery"]],
  ["测试工程师", ["testing", "recovery"]],
  ["实施运维工程师", ["local", "recovery", "technical"]],
  ["文档工程师", ["planning", "technical", "recovery"]]
]);
function permitted(role2, level) {
  if (level === 0) return [];
  if (role2 === LEAD && level === 2) return [...scopes];
  return [...byRole.get(role2) ?? ["planning", "recovery"]];
}
function preset(level, role2 = LEAD) {
  return { level, scopes: permitted(role2, level) };
}
function validAuthority(x, role2 = LEAD) {
  if (!x || typeof x !== "object" || !("level" in x) || !("scopes" in x) || !Array.isArray(x.scopes))
    return false;
  if (x.level !== 0 && x.level !== 1 && x.level !== 2) return false;
  const valid4 = permitted(role2, x.level);
  return new Set(x.scopes).size === x.scopes.length && x.scopes.every((s) => valid4.includes(s));
}
function canDecide(a, category2, risk2, reversible) {
  return reversible === true && a.scopes.includes(category2) && (a.level === 1 ? risk2 === "low" : a.level === 2 && typeof risk2 === "string" && ["low", "normal", "high"].includes(risk2));
}
function effective(policy3, role2 = LEAD) {
  const stored = policy3?.roles?.[role2];
  const base = validAuthority(stored, role2) ? stored : preset(0);
  const override = policy3?.override;
  if (!override) return base;
  if (!validAuthority(override)) return preset(0);
  if (role2 === LEAD) return { level: override.level, scopes: override.scopes };
  return {
    level: Math.min(override.level, base.level),
    scopes: base.scopes.filter((s) => override.scopes.includes(s))
  };
}
function authorityView(policy3, editable) {
  return {
    ...effective(policy3),
    source: policy3?.override?.source ?? (policy3?.team ? "team" : "default"),
    ...policy3?.team ? { team: policy3.team } : {},
    revision: policy3?.revision ?? 0,
    editable
  };
}

// scheduler/review-policy.ts
var FIELDS = ["size", "hasUI", "reviewMode", "reviewSteps", "requiredSteps", "reviewReason"];
function options2(x) {
  return Object.fromEntries(Object.entries(x).filter(([k]) => FIELDS.includes(k)));
}
function policy(x) {
  if (x.workType === "maintenance") {
    ensure(
      !nonempty(x.requiredSteps) && !nonempty(x.reviewSteps) && (x.reviewMode === void 0 || x.reviewMode === "smart") && (x.size === void 0 || x.size === "S") && !x.hasUI,
      "维护不承接产品审批或功能改动，单独关联原事项"
    );
    x = { ...x, size: "S", hasUI: false };
  }
  const {
    size = x.smallBatch ? "S" : "M",
    hasUI = true,
    reviewMode: mode = "smart",
    reviewSteps: chosen = [],
    requiredSteps: forced = [],
    reviewReason: reason = ""
  } = x;
  ensure(["S", "M", "L", "XL"].includes(size) && typeof hasUI === "boolean", "规模或界面标识无效");
  ensure(!x.smallBatch || ["S", "M"].includes(size), "大需求不能借小项合办跳过评审");
  ensure(["smart", "staged", "specified", "auto"].includes(mode), "审批模式无效");
  for (const list of [chosen, forced])
    ensure(
      Array.isArray(list) && list.every(
        (k) => Object.hasOwn(LABELS, k) && !["change", "repair", "operations", "workflow", "choice"].includes(k)
      ),
      "审批节点无效"
    );
  ensure(mode !== "specified" || chosen.length, "按需审批需指定节点");
  if (mode === "auto" || mode === "specified")
    ensure(String(reason || "").trim(), "核实用户明确选择的审批方式");
  const normal = hasUI ? ["requirements", "prototype", "solution"] : ["requirements", "solution"];
  const smart = size === "XL" ? normal : size === "L" ? [hasUI ? "experience" : "requirements", "solution"] : [];
  const defaults3 = mode === "smart" ? smart : mode === "staged" ? normal : [];
  const requested = /* @__PURE__ */ new Set([...defaults3, ...chosen, ...forced]);
  if (requested.has("experience") && (requested.has("requirements") || requested.has("prototype"))) {
    requested.delete("experience");
    requested.add("requirements");
    if (hasUI) requested.add("prototype");
  }
  const accepted2 = {};
  return {
    size,
    classified: Object.hasOwn(x, "size"),
    hasUI,
    mode,
    steps: Object.keys(LABELS).filter((k) => requested.has(k)),
    required: forced,
    // An explicit request for human review survives a change in autonomy.
    manual: [.../* @__PURE__ */ new Set([...forced, ...chosen, ...mode === "staged" ? normal : []])],
    reason,
    accepted: accepted2
  };
}

// scheduler/task-helpers.ts
var now = () => (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "+00:00");
var dump = (x) => encodeLedger(x, { escapeUnicode: false, sortKeys: true });
function save_proof(t, job, completed) {
  if (job.jointCheck || job.parentRef || job.role !== assignment(t) || t.stage === "build") return null;
  const target2 = t.stage === "test" ? t : at(t, "repair");
  const key9 = t.stage + "Ref";
  Reflect.deleteProperty(target2, key9);
  if (nonempty(completed)) Reflect.set(target2, key9, at(job, "ref"));
  return null;
}
function reset_check(t) {
  for (const key9 of ["verification", "inlineProof", "testRef", "runtimeProof", "tester"])
    Reflect.deleteProperty(t, key9);
  return null;
}

// scheduler/review-state.ts
function pending(t) {
  const review4 = t.review;
  return review4?.steps?.find((step2) => !Object.hasOwn(review4.accepted ?? {}, step2)) ?? null;
}
function start(t, x, step2, extra2) {
  ensure(
    ![t.approval, t.jobs, waits(t), t.checkStop, t.handoffs, t.workspaceWait].some(nonempty),
    "请先核实实际执行与未决派工"
  );
  ensure(Object.hasOwn(LABELS, step2), "审批节点无效");
  t.approval = {
    id: uid(),
    step: step2,
    version: t.version,
    prior: t.stage,
    artifact: val(x, "artifact", 600),
    summary: val(x, "note", 800),
    ...extra2
  };
  t.stage = "decision";
  t.next = "待确认 · " + LABELS[step2];
  return null;
}

// scheduler/delegation.ts
var gates = /* @__PURE__ */ new Map([
  ["prototype", ["prototype"]],
  ["requirements", ["requirements"]],
  ["experience", ["requirements", "prototype"]],
  ["architecture", ["architecture"]],
  ["solution", ["solution"]],
  ["repair", ["repair"]]
]);
function delegatedStep(t, step2) {
  if (!step2 || t.approval || !t.run || [t.jobs, waits(t), t.handoffs, t.workspaceWait, t.recoveryLimit, t.checkStop].some(nonempty))
    return;
  const grant = effective(t.authority), categories = gates.get(step2);
  if (!categories || grant.level !== 2 || !categories.every((s) => grant.scopes.includes(s))) return;
  if (step2 === "repair") {
    if (t.stage !== "decision" || t.previous !== "escalate" || !t.repair || t.rounds !== 3 || t.extraRepair || t.authority?.repairUsed === t.version)
      return;
  } else {
    const review4 = t.review;
    if (t.stage !== "plan" || !review4 || pending(t) !== step2 || review4.mode !== "smart" || !review4.manual)
      return;
    if ([...review4.manual, ...review4.required ?? []].some(
      (key9) => key9 === step2 || gates.get(key9)?.some((s) => categories.includes(s))
    ))
      return;
  }
  return categories[0];
}
function authorityHint(t) {
  const a = effective(t.authority);
  const step2 = t.stage === "decision" ? "repair" : pending(t) ?? void 0;
  const delegated = delegatedStep(t, step2);
  return {
    level: a.level,
    scopes: a.scopes,
    revision: t.authority?.revision ?? 0,
    source: t.authority?.override?.source ?? (t.authority?.team ? "team" : "default"),
    ...delegated ? { delegatedStep: step2 } : {}
  };
}
function actorRole(t, x, actor) {
  if (!actor || !t.coordinatorChat || !t.run || CLOSED.has(t.stage))
    throw new ValueError("仅本单在途会话可登记决策");
  if (x.job === void 0 && x.ref === void 0) {
    ensure(actor === t.coordinatorChat, "请交原需求负责人裁决");
    return LEAD;
  }
  const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : void 0;
  if (!job || !job.ref || job.ref !== x.ref || job.chat !== actor || job.parentRef || t.chats?.[job.role] !== actor || actor === t.coordinatorChat || job.role === LEAD || !ROLES.has(job.role))
    throw new ValueError("仅本单原岗位及派工引用可登记决策");
  return job.role;
}
var shared = ["item", "event", "op", "rev", "version", "job", "ref", "role", "evidence"];
function recordDecision(db, t, x, actor) {
  const role2 = actorRole(t, x, actor);
  const keys = x.op === "decision-result" ? ["decision", "outcome"] : ["category", "step", "reason", "impact", "plan", "risk", "reversible", "artifact"];
  ensure(
    Object.keys(x).every((k) => shared.includes(k) || keys.includes(k)) && (!Object.hasOwn(x, "role") || x.role === role2),
    "仅记录本次决策字段，不能代替审批、运维或交付"
  );
  if (x.op === "decision-result") {
    const decision3 = val(x, "decision");
    const original = db.one(
      "select json_extract(data,'$.role') role,json_extract(data,'$.ref') ref from events where item=? and token=? and json_extract(data,'$.op')='resolve-decision' and json_extract(data,'$.version')=?",
      t.item,
      decision3,
      t.version
    );
    ensure(
      original && (role2 === LEAD || original.role === role2 && original.ref === x.ref),
      "核实原决策、版本和岗位"
    );
    ensure(
      !db.one(
        "select 1 from events where item=? and json_extract(data,'$.op')='decision-result' and json_extract(data,'$.decision')=?",
        t.item,
        decision3
      ),
      "本决策已有验证结果"
    );
    ensure(["pass", "fail", "rework"].includes(x.outcome), "请核实决策验证结果");
    return { ...x, role: role2, decision: decision3, evidence: safeText(x.evidence, 500) };
  }
  const authority = effective(t.authority, role2);
  ensure(
    scopes.includes(x.category) && canDecide(authority, x.category, x.risk, x.reversible),
    role2 === LEAD ? "超出本单自主决策范围，需用户确认" : "超出岗位授权，交原需求负责人裁决"
  );
  const reason = safeText(x.reason, 500), impact = safeText(x.impact, 500), plan5 = safeText(x.plan, 600);
  if (x.evidence !== void 0) safeText(x.evidence, 500);
  const kind2 = role2 === LEAD ? "lead" : "auto";
  if (x.step !== void 0) {
    const step2 = val(x, "step");
    ensure(role2 === LEAD && delegatedStep(t, step2) === x.category, "该节点需人工确认或并非当前待审项");
    ensure(
      ![t.jobs, waits(t), t.checkStop, t.handoffs, t.workspaceWait, t.changeDraft].some(nonempty),
      "先核实在途工作及待处理的增量"
    );
    const artifact = safeText(x.artifact, 600);
    if (step2 === "repair") {
      if (!t.authority) throw new ValueError("无追加授权");
      t.authority.repairUsed = t.version;
      t.extraRepair = true;
      t.stage = "escalate";
      delete t.previous;
      t.next = "仅追加一次替代方案，核实失败原因后裁决";
    } else {
      const review4 = t.review;
      if (!review4) throw new ValueError("找不到当前待审材料");
      review4.accepted[step2] = { artifact, request: x.event, version: t.version, by: "bot" };
      t.next = pending(t) ? "继续准备下一项设计材料" : "已完成授权内的设计裁决，按计划推进";
    }
  } else {
    ensure(
      !HOLD.has(t.stage) && !t.approval && !t.recoveryLimit && !t.changeDraft,
      "先核实原单暂停、待确认或恢复条件"
    );
    ensure(
      (!gates.has(x.category) || x.category === "architecture") && x.artifact === void 0,
      "审批类决策须绑定当前步骤与材料"
    );
  }
  return { ...x, role: role2, kind: kind2, reason, impact, plan: plan5 };
}
function validateGrant(x) {
  if (!x || x.verified !== true || ![0, 1, 2].includes(x.level))
    throw new ValueError("仅限已核实的用户明确授权");
  const authority = { level: x.level, scopes: x.scopes === void 0 ? preset(x.level).scopes : x.scopes };
  ensure(validAuthority(authority), "请核实授权等级与类别");
  const replyRef = val(x, "replyRef", 240), note = safeText(x.note, 500);
  return { ...authority, replyRef, note, verified: true };
}
function grantRequest(db, t, x, actor) {
  ensure(
    t.coordinatorChat && t.coordinatorChat === actor && !CLOSED.has(t.stage),
    "仅当前负责人可记录本单用户授权"
  );
  ensure(
    Object.keys(x).every(
      (k) => ["op", "event", "item", "version", "rev", "level", "scopes", "replyRef", "note", "verified"].includes(
        k
      )
    ),
    "仅记录用户明确授权，不修改审批或验收范围"
  );
  const grant = validateGrant(x);
  ensureGrantRef(db, grant.replyRef, t);
  const p = t.authority ??= { revision: 0, roles: {} };
  p.override = { level: grant.level, scopes: grant.scopes, source: "user" };
  p.revision++;
  return { ...x, ...grant, source: "user" };
}
function ensureGrantRef(db, ref, t) {
  ensure(
    ref !== t?.requestRef && !Object.values(t?.jobs ?? {}).some((j) => j.ref === ref) && !db.one(
      "SELECT 1 FROM events WHERE json_extract(data,'$.replyRef')=? OR json_extract(data,'$.ref')=? OR json_extract(data,'$.requestRef')=? LIMIT 1",
      ref,
      ref,
      ref
    ) && !db.one(
      "SELECT 1 FROM config WHERE (name LIKE 'follow:%' OR name LIKE 'intake:%') AND json_extract(data,'$.sentRef')=? LIMIT 1",
      ref
    ),
    "已使用的回执或派工消息不能作为授权"
  );
}
function consult(t, x) {
  const { step: step2, risk: risk2, reversible } = x;
  const category2 = scopes.find((s) => s === x.category);
  const user = { route: "user", reason: "未授权、缺少必要信息或必须人工确认" };
  if (CLOSED.has(t.stage) || t.approval || t.recoveryLimit || t.checkStop || HOLD.has(t.stage) && step2 !== "repair")
    return { route: "hold", reason: "保留当前暂停、审批或停止状态" };
  if (!category2 || reversible !== true || typeof risk2 !== "string" || !["low", "normal", "high"].includes(risk2))
    return user;
  if (step2 !== void 0 || gates.has(category2) && category2 !== "architecture") {
    if (typeof step2 !== "string" || delegatedStep(t, step2) !== category2) return user;
    return { route: "lead", action: step2 === "repair" ? "repair-review" : "approve", step: step2 };
  }
  if (typeof x.role === "string" && x.role !== LEAD && ROLES.has(x.role) && Object.values(t.jobs).some((j) => j.role === x.role && j.ref && j.chat && !j.parentRef) && canDecide(effective(t.authority, x.role), category2, risk2, reversible))
    return { route: "role", role: x.role, action: "resolve-decision" };
  if (canDecide(effective(t.authority), category2, risk2, reversible))
    return { route: "lead", action: "resolve-decision" };
  return user;
}
function requestChoice(t, x, actor) {
  ensure(
    actor && t.coordinatorChat === actor && t.run && !CLOSED.has(t.stage) && !HOLD.has(t.stage) && !t.changeDraft && !t.recoveryLimit,
    "核实负责人及当前在途状态"
  );
  ensure(
    Object.keys(x).every(
      (k) => [
        "item",
        "event",
        "op",
        "version",
        "rev",
        "category",
        "reason",
        "impact",
        "plan",
        "risk",
        "reversible",
        "human",
        "evidence"
      ].includes(k)
    ),
    "普通方案选择不能执行其他操作"
  );
  ensure(
    scopes.includes(x.category) && (!gates.has(x.category) || x.category === "architecture"),
    "正式审批按当前节点提审"
  );
  ensure(
    typeof x.reversible === "boolean" && ["low", "normal", "high"].includes(x.risk),
    "标明实际风险与可撤销性"
  );
  const note = scopeLabel(x.category) + " · " + safeText(x.reason, 350) + "。影响范围 · " + safeText(x.impact, 300);
  const artifact = safeText(x.plan, 550);
  if (x.evidence !== void 0) safeText(x.evidence, 500);
  start(t, { artifact, note }, "choice");
  return {
    ...x,
    note,
    artifact,
    avoidable: !x.human && canDecide(effective(t.authority), x.category, x.risk, x.reversible)
  };
}

// scheduler/git-baseline.ts
var import_node_crypto3 = require("node:crypto");
function active(t) {
  return t.strategy?.workType === "maintenance";
}
function branch(p, name) {
  if (typeof name !== "string" || !name || name.startsWith("-") || name.startsWith("refs/") || fold(name) === fold(at(p, "integrationBranch"))) {
    throw new ValueError("仅限已明确指定的本地非公共分支");
  }
  return name;
}
function fingerprint(path2) {
  return (0, import_node_crypto3.createHash)("sha256").update(git(path2, "ls-files", "--stage", "-z")).digest("hex");
}
function oid(path2, value) {
  if (typeof value !== "string" || !/^[0-9a-f]{7,64}$/.test(value)) throw new ValueError("提供实际提交哈希");
  return git(path2, "rev-parse", "--verify", value + "^{commit}");
}
function verify_root(root, branch2, common2) {
  const path2 = Path(root).resolve({ strict: true });
  ensure(
    equal(Path(git(path2, "rev-parse", "--show-toplevel")).resolve(), path2) && equal(Path(git(path2, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve(), common2),
    "Git 工作树或项目归属不符"
  );
  const actual = git(path2, "branch", "--show-current");
  ensure(
    actual === branch2,
    "当前分支 " + actual + " 与登记 " + branch2 + " 不符。用户已指定当前开发分支时，首次 workspace 传 branch 和 reviewed=true。不要修改项目登记或自动切换。"
  );
  git(path2, "check-ref-format", "--branch", branch2);
  for (const marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]) {
    const file = git(path2, "rev-parse", "--path-format=absolute", "--git-path", marker);
    ensure(!Path(file).exists(), "先处理现有 Git 操作");
  }
  return git(path2, "rev-parse", "HEAD");
}
function setup(t, p, x) {
  if (!active(t)) return null;
  ensure(
    x.mode === "write" && !x.parallel && x.reviewed === true,
    "维护只在指定主工作区，核实本次授权后传 reviewed=true"
  );
  const name = branch(p, x.branch);
  ensure(name === at(t.strategy, "branch"), "维护分支与入口授权不一致");
  const operation = at(t.strategy, "operation");
  if (operation !== "inspect" && operation !== "createBranch" && operation !== "history")
    throw new ValueError("维护操作类型无效");
  ensure(operation === "inspect" || p.autoCommit, "项目不允许自动修改 Git 历史或分支");
  if (nonempty(t.workspace)) return null;
  const path2 = Path(at(p, "root")).resolve();
  const before = verify_root(path2, name, joinPath(path2, ".git").resolve());
  const baseline2 = { operation, before, index: fingerprint(path2) };
  if (operation === "history") {
    const base = oid(path2, x.base);
    ensure(
      base !== before && git(path2, "merge-base", base, before) === base,
      "基线必须是调整范围之前的祖先提交"
    );
    const range = base + ".." + before;
    ensure(!git(path2, "rev-list", "--merges", range), "含合并提交，单独核实范围");
    const [first] = git(path2, "rev-list", "--reverse", range).split(/\r?\n/);
    ensure(!git(path2, "branch", "-r", "--contains", first), "范围包含已推送记录，停止重排");
    baseline2.base = base;
  } else if (operation === "createBranch") {
    const dest = branch(p, at(t.strategy, "newBranch"));
    git(path2, "check-ref-format", "--branch", dest);
    ensure(!git(path2, "branch", "--list", dest), "目标分支已存在");
    baseline2.newBranch = dest;
  }
  t.maintenance = baseline2;
  return null;
}

// engine/queue.ts
function mirror(db, id) {
  if (!db.has("native")) return;
  const row = db.one("SELECT data,version FROM native WHERE id=?", id);
  if (row) {
    const card2 = JSON.parse(row.data);
    if (typeof card2.status === "string") card2.status = itemStatus(card2.status);
    return { ...card2, nativeVersion: row.version };
  }
}
function workspaceAliases(tickets3, roots) {
  const aliases = /* @__PURE__ */ new Map();
  const add2 = (p) => {
    if (!aliases.has(p) && (p.includes("~") || process.platform === "darwin"))
      aliases.set(p, expandSystemPath(p));
  };
  for (const root of roots) add2(root);
  for (const t of tickets3) if (t.workspace?.path && !t.workspace.removed) add2(t.workspace.path);
  return aliases;
}
function queueSnapshot(db, tickets3, request2) {
  const native2 = /* @__PURE__ */ new Map();
  let needsPool = !!request2?.[2].pool;
  for (const t of tickets3) {
    if (!queued(t) && t.item !== request2?.[0]) continue;
    const card2 = mirror(db, t.item);
    if (card2) native2.set(t.item, card2);
    if (!needsPool) needsPool = Object.values({ ...t.slotWait, ...t.accountWait }).some((w) => !!w.pool);
  }
  return { native: native2, needsPool };
}
function planLocalQueue(input) {
  const roots = /* @__PURE__ */ new Set();
  for (const t of input.tickets) {
    if (!t.projectId || !t.workspaceWait && t.stage !== "integrate") continue;
    const root = input.projects.projects?.[t.projectId]?.root;
    if (root) roots.add(root);
  }
  return planQueue(input, roots.size ? workspaceAliases(input.tickets, roots) : void 0);
}
var pending2 = (db) => db.all("SELECT data FROM config WHERE name LIKE 'wake:%'").map((r) => JSON.parse(r.data));
function notifications(db, before, after, local) {
  const records = pending2(db), wake2 = [];
  const keys = new Set(before.map(canonicalJson)), active2 = new Set(after.map(canonicalJson));
  for (const r of records) {
    const key9 = canonicalJson(r.target);
    if (!active2.has(key9)) db.run("DELETE FROM config WHERE name=?", "wake:" + r.id);
    keys.add(key9);
  }
  for (const target2 of after) {
    const key9 = canonicalJson(target2);
    if (!target2.coordinatorChat || target2.item === local || keys.has(key9)) continue;
    keys.add(key9);
    const id = uid();
    db.put("wake:" + id, { id, target: target2, status: "pending", since: Date.now() / 1e3 });
    wake2.push(target2);
  }
  return wake2;
}

// scheduler/projects.ts
var require2 = ensure;
function get2(db, key9, fallback = null) {
  const row = db.one("SELECT data FROM config WHERE name=?", key9);
  return row ? parse2(row.data) : fallback;
}
function put(db, key9, value) {
  db.run("INSERT OR REPLACE INTO config VALUES(?,?)", key9, encodeLedger(value, { escapeUnicode: false }));
  return null;
}
function tickets(db) {
  return Object.fromEntries(db.all("SELECT id,data FROM tickets").map(({ id, data }) => [id, parse2(data)]));
}
function bind(db, chat, key9) {
  require2(!Object.values(tickets(db)).some((t) => t.coordinatorChat === chat), "需求协调会话不能改为项目入口");
  const records = db.all("SELECT data FROM config WHERE name LIKE 'intake:%'");
  require2(!records.some(
    (r) => parse2(r.data).coordinatorChat === chat
  ), "此会话正在受理需求");
  const projectId = nonempty(key9) ? match(db, key9) : null;
  put(db, "entry:" + chat, projectId);
  put(db, "focus:" + chat, null);
  return { projectId };
}
function focus(db, chat, n, source2) {
  require2(source2 === "user", "只有用户明确指向的消息才改变焦点");
  const t = tickets(db)[int(n)];
  require2(t?.projectId, "未绑定项目的历史单须先核实");
  const fixed = get2(db, "entry:" + chat);
  require2(fixed === null || fixed === t.projectId, "不能改变项目专属入口的归属");
  put(db, "focus:" + chat, { item: t.item, version: t.version, projectId: t.projectId });
  return { focus: n };
}
function resolve4(db, chat, x) {
  const byId = tickets(db), all = Object.values(byId), own2 = all.find((t2) => t2.coordinatorChat === chat);
  const fixed = get2(db, "entry:" + chat), f = get2(db, "focus:" + chat) ?? {};
  const choices2 = all.flatMap(
    (t2) => t2.projectId && (!fixed || t2.projectId === fixed) && !["done", "canceled"].includes(t2.stage) && ([t2.entryChat, t2.coordinatorChat, t2.parentChat].includes(chat) || t2.item === f.item) ? [{ item: t2.item, projectId: t2.projectId, title: t2.title }] : []
  );
  const options5 = { clarify: true, choices: choices2 };
  const intent2 = x.intent === void 0 ? "follow" : x.intent;
  require2(["follow", "new", "event", "query"].includes(intent2), "意图无效");
  let pid;
  try {
    pid = x.projectId ? match(db, x.projectId) : null;
  } catch (e) {
    if (e instanceof Exit) throw e;
    return options5;
  }
  if (pid && fixed && pid !== fixed) return options5;
  if (intent2 === "event") {
    const hits = all.filter(
      (t3) => x.ref && (t3.requestRef === x.ref || t3.run === x.ref || Object.values(t3.jobs).some((j) => j.ref === x.ref))
    );
    const t2 = hits[0];
    if (hits.length !== 1 || x.item && String(t2.item) !== String(x.item) || pid && pid !== t2.projectId || fixed && fixed !== t2.projectId || x.version && x.version !== t2.version)
      return { ignore: true };
    return {
      item: t2.item,
      projectId: t2.projectId ?? null,
      coordinatorChat: t2.coordinatorChat ?? null,
      version: t2.version
    };
  }
  if (intent2 === "new") {
    const projectId = pid || fixed || f.projectId || own2?.projectId;
    return projectId ? { projectId } : options5;
  }
  let item = x.item ? Number(x.item) : f.item || own2?.item;
  if (x.item && (!Number.isSafeInteger(item) || String(item) !== String(x.item))) return options5;
  if (pid && !x.item && (!item || byId[item]?.projectId !== pid))
    item = own2?.projectId === pid ? own2.item : void 0;
  if (f.intakeId && !x.item && (!pid || f.projectId === pid))
    return { pending: f.intakeId, projectId: f.projectId };
  if (!item) {
    const matches2 = choices2.filter((c) => {
      const t2 = byId[c.item];
      return (!pid || c.projectId === pid) && (t2.parentChat === chat || t2.entryChat === chat);
    });
    if (matches2.length !== 1) return options5;
    item = matches2[0].item;
  }
  const t = byId[item];
  if (!t?.projectId || t.stage === "canceled" && intent2 === "follow" || (pid || fixed) && (pid || fixed) !== t.projectId)
    return options5;
  if (!x.item && item === f.item && t.version !== f.version && own2?.item !== item) return options5;
  return {
    item: t.item,
    projectId: t.projectId,
    stage: t.stage,
    version: t.version,
    coordinatorChat: at(t, "coordinatorChat")
  };
}
var digest2 = fileDigest;
function guides(root) {
  const skill = Path(entryFile).resolve().parent.parent;
  const team2 = [
    "rd-orchestrator",
    "requirement-manager",
    "quality-gate",
    "code-review",
    "progress-report",
    "task-recovery",
    "context-manager",
    "resource-manager"
  ].map((k) => joinPath(skill.parent, k + "/SKILL.md"));
  for (const k of [
    "prototype-design",
    "architecture-design",
    "implementation-plan",
    "approval-manager",
    "opensource-integration",
    "environment-diagnosis",
    "fault-diagnosis",
    "project-onboarding"
  ])
    team2.push(...joinPath(skill.parent, k).glob("**/*.md"));
  team2.push(...joinPath(skill, "references").glob("*.md"), ...joinPath(skill, "scripts").glob("*.cjs"));
  const files = [joinPath(root, "AGENTS.md"), joinPath(root, "wiki/index.md")];
  for (const k of [".agents/skills", ".zcode/skills"]) files.push(...joinPath(root, k).glob("*/SKILL.md"));
  const present = (list) => list.filter((f) => f.isFile()).sort();
  const sources = present(files);
  return { team: digest2(present(team2)), project: digest2(sources), files: sources.map(String) };
}
function assign(db, t, x, data) {
  if (t.parentChat)
    t.entryChat = data.find((a) => a.coordinatorChat === t.parentChat)?.entryChat ?? t.parentChat;
  else if (t.coordinatorChat) t.entryChat = t.coordinatorChat;
  if (!x.projectId) return null;
  const pid = match(db, x.projectId);
  require2(match(db, x.project) === pid, "项目与项目编号冲突");
  const p = registry(db, pid), environment2 = x.environment || p.environment;
  const runtime = select(db, pid, environment2);
  Object.assign(t, {
    projectId: pid,
    environment: environment2,
    project: p.name,
    policyHash: fingerprint2({ ...p, environment: environment2, runtime }),
    skillVersion: guides(p.root),
    dataScope: pid + "/item-" + t.item,
    attemptCount: 0
  });
  return null;
}
function fingerprint2(p) {
  return digest(canonicalJson(p));
}
function bound(db, t) {
  const id = at(t, "projectId");
  const p = registry(db, id);
  if (t.environment) Object.assign(p, { environment: t.environment, runtime: select(db, id, t.environment) });
  require2(at(t, "policyHash") === fingerprint2(p), "项目配置变化，先核实原工作区和分支策略", "project_changed");
  return p;
}

// scheduler/delivery-workspace.ts
function clean(path2) {
  return !git(path2, "status", "--porcelain=v1", "--untracked-files=normal");
}
function primary(p) {
  const root = Path(p.root).resolve({ strict: true });
  const common2 = joinPath(root, ".git").resolve({ strict: true });
  ensure(common2.isDirectory(), "主工作区必须是本项目原始仓库");
  return [root, common2, verify_root(root, p.personalBranch, common2)];
}
function inspect(p) {
  const root = Path(p.root).resolve({ strict: true });
  const branch2 = git(root, "branch", "--show-current");
  const commit2 = verify_root(root, branch2, joinPath(root, ".git").resolve());
  return {
    projectId: at(p, "id"),
    root: String(root),
    branch: branch2,
    personalBranch: p.personalBranch,
    commit: commit2,
    integration: p.integrationBranch,
    clean: clean(root),
    environment: p.environment,
    localTracking: git(
      root,
      "rev-parse",
      "--verify",
      "refs/remotes/" + at(p, "remote") + "/" + at(p, "integrationBranch")
    )
  };
}
function file_states(path2, files) {
  const names3 = files instanceof Set || Array.isArray(files) ? [...files] : Object.keys(files);
  const root = expandSystemPath(String(path2));
  const states = {};
  for (const name of names3.sort()) {
    const file = joinPath(root, name);
    ensure(
      !file.isSymlink() && file.resolve().isWithin(root) && !file.isDirectory(),
      "自测仅对工作区内的普通文件生效"
    );
    states[name] = file.exists() ? digest(file.readBytes()) : null;
  }
  return states;
}
function changed_files(path2, base) {
  const tracked = git(path2, "diff", "--no-renames", "--name-only", "-z", base, "--");
  const untracked = git(path2, "ls-files", "--others", "--exclude-standard", "-z");
  return new Set([...tracked.split("\0"), ...untracked.split("\0")].filter(Boolean));
}
function taskChanges(path2, base, w) {
  const files = changed_files(path2, base);
  for (const name of Object.keys(w.preserved ?? {})) files.delete(name);
  return files;
}
function private_path(db, t, generation) {
  const base = joinPath(joinPath(home(db).resolve(), "trees"), at(t, "projectId"));
  const path2 = joinPath(base, at(t, "item") + "-v" + generation);
  ensure(equal(path2.resolve(), path2), "团队工作树根路径含重定向");
  return path2;
}
function verify(db, t, strict = false) {
  const p = bound(db, t);
  if (!t.workspace || !nonempty(t.workspace) || t.workspace.removed)
    throw new ValueError("需登记本版本工作区");
  const w = t.workspace;
  const path2 = Path(w.path).resolve({ strict: true });
  const root = Path(p.root).resolve({ strict: true });
  const expected = at(w, "kind") === "primary" ? root : private_path(db, t, at(w, "generation"));
  ensure(equal(path2, expected), "工作区路径异常");
  const head = verify_root(path2, at(w, "branch"), joinPath(root, ".git").resolve());
  ensure(head === at(w, "head"), "提交基线已变化，先人工核实归属");
  if (at(w, "mode") === "runtime") {
    ensure(w.kind === "primary", "网页操作仅绑定主目录作为项目入口");
    return path2;
  }
  const design = strict && t.verification?.kind === "design";
  const old = w.preserved ?? {};
  if (design || nonempty(old)) {
    ensure(equal(file_states(path2, old), old), "用户已有文件发生变化，先核实当前基线");
    if (design) {
      const files = taskChanges(path2, head, w);
      files.delete(at(t.verification, "document"));
      ensure(!files.size, "纯设计任务不得修改业务代码");
    } else if (strict || w.mode === "read") {
      ensure(equal(changed_files(path2, head), new Set(Object.keys(old))), "本单仍有未提交内容或基线变化");
    }
  } else if (strict || w.mode === "read") {
    ensure(clean(path2), "被测代码存在未提交变更，不能冻结版本");
  }
  return path2;
}
function holders(t, data, root) {
  return workspaceOwners(t, data, String(root), workspaceAliases(data, [String(root)])).map((o) => o.item);
}
function eligible(t) {
  return !nonempty(t.smallBatch) && (!t.review?.classified || ["L", "XL"].includes(at(t.review, "size")));
}
function checkedProject(db, t, x) {
  const p = bound(db, t);
  const old = t.workspace;
  if (x.branch != null) {
    const branch2 = branch(p, x.branch);
    ensure(
      x.reviewed === true && !x.parallel && x.mode !== "runtime" && (!nonempty(old) || old?.removed || at(old, "branch") === branch2),
      "指定分支须经本次授权，传 reviewed=true，主树分支必须一致"
    );
    return { ...p, personalBranch: branch2 };
  }
  if (old?.kind === "primary" && old.mode === "read" && x.mode === "write") {
    ensure(at(old, "branch") === p.personalBranch, "本次写入需明确指定当前分支");
  }
  return p;
}
function runtimeRoot(p) {
  const root = Path(p.root).resolve({ strict: true });
  const branch2 = git(root, "branch", "--show-current");
  const common2 = joinPath(root, ".git").resolve({ strict: true });
  ensure(branch2 && common2.isDirectory(), "核对本机项目入口和当前分支");
  return [root, common2, verify_root(root, branch2, common2), branch2];
}
function temporaryBranch(p, item, generation) {
  return at(p, "temporaryBranchPrefix") + "/" + item + "-v" + generation;
}
function assign2(db, t, x, data) {
  ensure(["plan", "build", "fix", "diagnose"].includes(at(t, "stage")), "当前阶段不能切换工作区");
  const { mode } = x;
  if (mode !== "read" && mode !== "write" && mode !== "runtime")
    throw new ValueError("mode 为 read、write 或 runtime");
  const p = checkedProject(db, t, x);
  const old = t.workspace;
  if (old?.mode === "runtime" && mode !== "runtime") {
    ensure(x.reviewed === true && x.note?.trim(), "范围变为代码任务，需核实新授权和说明原因");
  }
  ensure(!x.isolate, "不再按 isolate 创建工作树。仅确需同时编码并分别验证的大需求使用 parallel=true 和 note");
  if (old && nonempty(old) && !old.removed) {
    ensure(mode !== "runtime" || old.mode === "runtime", "不得用运行环境模式覆盖代码工作区");
    if (at(old, "mode") === mode || old.mode === "write") {
      verify(db, t);
      delete t.workspaceWait;
      return null;
    }
    if (old.mode === "read") {
      verify(db, t, true);
      if (old.kind === "temporary" && mode === "write") {
        old.mode = "write";
        return null;
      }
    }
  }
  const [root, common2, head, current4 = p.personalBranch] = mode === "runtime" ? runtimeRoot(p) : primary(p);
  const owners = holders(t, data, root);
  const writers = data.filter((o) => owners.includes(o.item) && o.workspace?.mode === "write");
  const conflict2 = mode !== "runtime" && (writers.length > 0 || mode === "write" && owners.length > 0);
  if (x.parallel === true) {
    ensure(eligible(t), "明确判为微小或一般的需求共用主树，冲突时排队");
    ensure(
      mode === "write" && String(x.note || "").trim(),
      "只有并行编码、独立验证的大需求可分叉，请说明必要性"
    );
  }
  const fork = x.parallel === true && writers.some(eligible);
  if (conflict2 && !fork) {
    if (old?.mode === "read" && !old.removed) {
      ensure(t.stage === "plan" && !t.candidate, "已有候选，先核实原版本，重新规划后再升级");
      delete t.workspace;
    }
    t.workspaceWait = { mode, owners };
    if (x.branch && x.reviewed === true) t.workspaceWait.branch = current4;
    t.next = "等待主工作区释放，再按最新基线绑定";
    return null;
  }
  setup(t, p, x);
  if (nonempty(t.workspaceWait)) t.waitingGrant = true;
  delete t.workspaceWait;
  let path2 = root;
  let branch2 = current4;
  if (fork) {
    path2 = private_path(db, t, at(t, "version"));
    branch2 = temporaryBranch(p, t.item, t.version);
    git(root, "check-ref-format", "--branch", branch2);
    ensure(!path2.exists() && !path2.isSymlink(), "目标工作树已存在，先核实原操作");
    path2.parent.mkdir();
    git(root, "worktree", "add", "-b", branch2, path2, head);
    verify_root(path2, branch2, common2);
  }
  const workspace = {
    path: String(path2),
    branch: branch2,
    kind: fork ? "temporary" : "primary",
    mode,
    base: head,
    head,
    generation: at(t, "version")
  };
  t.workspace = workspace;
  delete t.pausedWorkspace;
  if (!fork && mode !== "runtime" && !clean(path2)) {
    ensure(
      active(t) || !git(path2, "diff", "--cached", "--name-only"),
      "已有暂存内容不能混入，需核实归属或显式隔离"
    );
    workspace.preserved = file_states(path2, changed_files(path2, head));
  }
  t.next = "按本单工作区和项目指南执行";
  return null;
}
function capture_code(t, j, path2) {
  const workspace = at(t, "workspace");
  const base = at(workspace, "head");
  const files = taskChanges(path2, base, workspace);
  const leases = j.resources.filter((k) => k.startsWith("file:"));
  ensure(
    files.size && [...files].every((file) => leases.some((k) => overlap(k, key4("file:" + joinPath(path2, file))))),
    "需核实实际变更仅落在已声明文件内，范围扩大改为独立测试"
  );
  return { base, files: file_states(path2, files) };
}
function commit(db, t, x) {
  ensure(
    ["build", "fix"].includes(at(t, "stage")) && at(at(t, "workspace"), "mode") === "write",
    "仅开发和修复可提交"
  );
  const p = bound(db, t);
  const path2 = verify(db, t);
  const j = at(t.jobs, at(x, "job"));
  ensure(!nonempty(t.checkStop) && !nonempty(t.handoffs), "存在待核实的任务写入");
  ensure(!j.jointCheck, "联调仅核验，禁止提交");
  const leases = j.resources.filter((k) => k.startsWith("file:"));
  const measured = t.verification?.kind === "self" ? j.after?.code : void 0;
  if (t.verification?.kind === "self") {
    ensure(
      measured && equal(j.after, j.before) && equal(file_states(path2, measured.files), measured.files),
      "先完成同版自测，修改后重新核验"
    );
  }
  const files = names(x, "files");
  const message3 = val(x, "message", 500);
  ensure(p.autoCommit && /[一-鿿]/.test(message3), "请核对本项目提交策略及中文说明");
  ensure(!git(path2, "diff", "--cached", "--name-only"), "已有暂存，请先核实归属");
  const w = at(t, "workspace");
  const protectedNames = new Set([...p.protected ?? [], ...Object.keys(w.preserved ?? {})].map(fold));
  const targets = files.map((file) => {
    const target2 = joinPath(path2, file);
    const item = target2.resolve();
    ensure(
      !Path(file).isAbsolute() && item.isWithin(path2) && !item.isDirectory() && !target2.isSymlink() && !Path(file).parts.includes(".."),
      "只能按工作区相对文件路径提交"
    );
    const rel = item.relativeTo(path2).toPosix();
    ensure(
      !protectedNames.has(fold(rel)) && !rel.startsWith(".git/") && !rel.startsWith(".env"),
      "受保护文件不允许自动提交"
    );
    const resource = key4("file:" + item);
    ensure(
      leases.some((k) => resource === k || resource.startsWith(k + "/")),
      "文件不在本次开发岗位的写入范围"
    );
    ensure(!measured || Object.hasOwn(measured.files, rel), "文件不在本轮自测范围");
    return ":(literal)" + rel;
  });
  git(path2, "add", "--", ...targets);
  ensure(git(path2, "diff", "--cached", "--name-only"), "没有可提交变更");
  git(path2, "commit", "--only", "-m", message3, "--", ...targets);
  w.head = git(path2, "rev-parse", "HEAD");
  (w.commits ??= []).push(w.head);
  (j.commits ??= []).push(w.head);
  return null;
}

// scheduler/evolution.ts
var import_node_path8 = require("node:path");

// scheduler/routing-strategy.ts
var FIELDS2 = ["materials", "workType", "exposure"];
var DOCUMENTS = ["requirements", "prototype", "sql", "contract", "architecture", "plan", "baseline"];
var ENTRIES = {
  scope: "澄清目标与验收范围",
  gap: "核对已有需求与缺口",
  prototype: "核对原型和交互",
  mapping: "核对字段与接口映射",
  plan: "补齐代码实施计划",
  implement: "核对现有计划后实施",
  diagnose: "复现和定位",
  measure: "测量基线与瓶颈",
  verify: "直接核实候选并实测",
  maintenance: "本地 Git 维护，直接派一名开发岗",
  research: "先做只读方案比较",
  amend: "只核对原单差异"
};
var priorities = [
  ["plan", "implement"],
  ["architecture", "plan"],
  ["contract", "mapping"],
  ["sql", "mapping"],
  ["prototype", "prototype"],
  ["requirements", "gap"]
];
function isWorkType(work) {
  return ["delivery", "diagnose", "measure", "verify", "research", "amend", "maintenance"].includes(work);
}
function options3(x) {
  const fields2 = x.workType === "maintenance" ? [...FIELDS2, "operation", "branch", "newBranch"] : FIELDS2;
  return Object.fromEntries(Object.entries(x).filter(([key9]) => fields2.includes(key9)));
}
function route(x) {
  ensure(
    x.workflowKind === void 0 || x.workflowKind === "api" || x.workflowKind === "prototype",
    "workflowKind 仅用于原型或接口修复"
  );
  const { materials: docs = {}, workType = "delivery", exposure = "normal" } = x;
  ensure(
    docs && typeof docs === "object" && !Array.isArray(docs) && Object.keys(docs).every((k) => DOCUMENTS.includes(k)),
    "材料类型不在支持范围"
  );
  const materials = Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, safeText(v, 480)]));
  if (!isWorkType(workType) || !["low", "normal", "high"].includes(exposure))
    throw new ValueError("核实工作类型及影响范围");
  if (workType === "maintenance") {
    ensure(
      ["history", "createBranch", "inspect"].includes(x.operation ?? "") && !x.smallBatch && exposure !== "high" && !x.independentRequired,
      "维护仅支持本地历史整理、从当前 HEAD 新建分支或核查"
    );
    return {
      workType,
      entry: workType,
      label: ENTRIES.maintenance,
      materials: {},
      exposure,
      operation: x.operation,
      branch: safeText(x.branch, 150),
      ...x.operation === "createBranch" && { newBranch: safeText(x.newBranch, 150) }
    };
  }
  const entry = workType === "delivery" ? priorities.find(([k]) => Object.hasOwn(materials, k))?.[1] ?? "scope" : workType;
  return { workType, exposure, materials, entry, label: ENTRIES[entry] };
}
function preview(x) {
  const r = route(x);
  const { size, steps: steps2 } = policy(x);
  const design = r.workType === "research" && x.documentOnly === true && r.exposure !== "high" && !x.independentRequired && !x.smallBatch && x.risk !== "high";
  const independent3 = !design && (r.exposure === "high" || ["L", "XL"].includes(size) || !!x.independentRequired);
  return {
    ...r,
    size,
    steps: steps2,
    independent: independent3,
    reuse: Object.keys(r.materials),
    ...design && { verification: "design", role: "架构师", validation: "source" }
  };
}
function engine(t, role2, config3) {
  const size = t.review?.size;
  const deep = ["diagnose", "escalate"].includes(t.stage) || (t.rounds ?? 0) >= 2 || role2 === "架构师" || t.strategy?.workType === "diagnose" || t.strategy?.exposure === "high" || (size === "L" || size === "XL") && t.stage === "plan";
  const tier = deep ? "deep" : size === "S" || role2 === "文档工程师" ? "light" : "standard";
  const args = [];
  const profile = config3.profiles?.[tier];
  if (role2 === "Worker" && nonempty(profile?.model)) {
    if (typeof profile?.model !== "string" || !/^[a-zA-Z0-9][\w.:/-]{0,120}$/.test(profile.model))
      throw new ValueError("核对模型配置");
    args.push("--model", profile.model);
    if (profile.effort) {
      ensure(/^[a-zA-Z0-9_-]{1,30}$/.test(profile.effort), "核对推理级别");
      args.push("--effort", safeText(profile.effort, 32));
    }
  }
  return { tier, args, source: args.length ? "configured" : "inherit" };
}

// scheduler/evolution.ts
var COLUMNS = ["summary", "decisions", "implementation", "risks", "nextSteps", "module"];
var REF = /(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)/g;
var DOC = /[\p{L}\p{N}_.-]{4,}\.(?:md|docx|pdf|html|xlsx)\b/giu;
var SENSITIVE = /bearer\s+|(?:密码|密钥|口令|password|passwd|cookie|token|authorization|secret|api[_-]?key)\s*[:=：]|sk-[\p{L}\p{N}_-]{12}|:\/\/[^/\s]*@|https?:\/\/\S+\?/iu;
var IDENTITY = /\b(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:msg|run|ctx)_[\p{L}\p{N}_-]+)\b/iu;
function clean2(value, size = 400) {
  const text5 = String(value || "").trim().replace(/\s+/g, " ");
  if (SENSITIVE.test(text5)) return "敏感字段已省略";
  return text5.replace(new RegExp(IDENTITY, "giu"), "").replace(/\/(?:Users|Volumes|private\/(?:var|tmp))\/(?:[^\s,，;；/]+\/)*([^\s,，;；/]+)/gi, "$1").replace(/[a-z]:[\\/](?:[^\s,，;；]+[\\/])+([^\\/\s,，;；]+)/gi, "$1").slice(0, size);
}
function isRecord(input) {
  return !!input && typeof input === "object" && !Array.isArray(input) && !(input instanceof Set) && !Buffer.isBuffer(input);
}
var columns = /* @__PURE__ */ new Set([...COLUMNS, "files"]);
function extra(x) {
  const { deliverySummary: data = {} } = x;
  if (!isRecord(data) || !Object.keys(data).every((k) => columns.has(k)))
    throw new ValueError("交付摘要字段无效");
  for (const [key9, value] of Object.entries(data)) {
    if (key9 === "files") {
      if (!Array.isArray(value) || value.length > 16) throw new ValueError("只交关键文件");
      for (const name of value) {
        const file = safeText(name, 240);
        ensure(
          !import_node_path8.win32.parse(file).root && !file.split(/[\\/]/).includes("..") && !SENSITIVE.test(file),
          "交付文件请写仓库相对路径"
        );
      }
    } else {
      const text5 = safeText(value, 480);
      ensure(!SENSITIVE.test(text5) && !IDENTITY.test(text5), "摘要不写登录信息或会话标识");
    }
  }
  return data;
}
function cited(text5) {
  return [...text5.matchAll(REF)].map((match2) => Number(match2[1]));
}
function references(t) {
  const parents = new Set(t.relatedItem ? [t.relatedItem] : []);
  for (const text5 of [t.title ?? "", ...Object.values(t.strategy?.materials ?? {})]) {
    for (const n of cited(text5)) parents.add(n);
  }
  return [...parents].filter((n) => Number.isSafeInteger(n) && n > 0 && n < t.item).sort((a, b) => a - b);
}
var key5 = (item, version2) => "delivery:" + item + ":" + version2;
function record(db, t, x, ts, legacy = false) {
  const version2 = x.version || t.version;
  const id = key5(t.item, version2);
  if (!t.projectId || get2(db, id)) return null;
  const current4 = t.version === version2;
  const build3 = current4 ? t.build : void 0;
  const details = legacy ? {} : extra(x);
  const summary3 = clean2(details.summary || x.evidence || x.note, 480);
  const conditions = Object.entries(x.observations ?? {}).flatMap(
    ([k, rec]) => isRecord(rec) ? [clean2(k + " · " + Object.values(rec).join(", "), 230)] : []
  );
  const scope2 = current4 ? t.criteria : x.passed;
  const files = details.files?.length ? details.files : build3?.document ? [build3.document.file] : [...new Set(summary3.match(DOC) ?? [])];
  const row = {
    item: t.item,
    version: version2,
    projectId: t.projectId,
    title: clean2(t.title, 150),
    at: ts,
    related: references(t),
    result: x.result || (x.op === "cancel" ? "CANCELED" : "UNVERIFIED"),
    summary: summary3,
    conditions,
    scope: (scope2 ?? []).map((a) => clean2(a, 130)),
    mode: current4 ? t.mode ?? null : null,
    verification: current4 ? t.verification?.kind ?? null : null,
    head: build3?.head ?? null,
    environment: build3?.environment ?? null,
    validation: build3?.validation ?? null,
    candidate: clean2(x.candidate, 96),
    module: clean2(t.topic, 96),
    legacy,
    ...Object.fromEntries(
      COLUMNS.filter((k) => Object.hasOwn(details, k)).map((k) => [k, clean2(details[k], 480)])
    ),
    files: files.map((f) => clean2(f, 240)),
    ...build3?.document ? { documentHash: build3.document.digest } : {},
    ...build3?.runtimeDigest ? { runtimeDigest: build3.runtimeDigest } : {}
  };
  put(db, id, row);
  return null;
}
function tickets2(db) {
  return tickets(db);
}
function versions(db, item) {
  return db.all("SELECT data FROM config WHERE name LIKE ?", "delivery:" + int(item) + ":%").map((r) => decodeLedger(r.data)).sort((a, b) => a.version - b.version);
}
function brief(db, item) {
  const latest = versions(db, item).at(-1);
  if (!latest) return {};
  const fields2 = [
    "item",
    "version",
    "result",
    "module",
    "mode",
    "head",
    "environment",
    "summary",
    "decisions",
    "risks",
    "implementation",
    "files",
    "nextSteps"
  ];
  return Object.fromEntries(fields2.filter((k) => nonempty(latest[k])).map((k) => [k, latest[k]]));
}
function terms(value) {
  const text5 = fold(value), words = new Set(text5.match(/[a-z][a-z0-9_-]{2,}/g) ?? []);
  for (const phrase of text5.match(/[一-鿿]{2,}/g) ?? []) {
    for (let i = 0; i < phrase.length - 1; i++) words.add(phrase.slice(i, i + 2));
  }
  return words;
}
function candidates(db, pid, x) {
  const { title: title2 = "", topic = "", materials = {}, brief: description = "" } = x;
  const query = [title2, topic, ...Object.values(materials), description].join(" ");
  const files = new Set((query.match(DOC) ?? []).map(fold));
  const ids = new Set(cited(query));
  const needles = terms(topic || title2), results = [];
  for (const t of Object.values(tickets2(db))) {
    if (t.projectId !== pid || x.team && t.teamScope?.team !== x.team) continue;
    const prior = brief(db, t.item);
    const linked2 = prior.files?.some((file) => files.has(fold(import_node_path8.win32.basename(file)))) ?? false;
    const common2 = [...terms([t.title, t.topic, prior.module].join(" "))].filter((word) => needles.has(word));
    const same = !!topic && topic === t.topic;
    const named = ids.has(t.item);
    if (!same && !linked2 && !named && common2.length < 3 && !common2.some((word) => word.length > 4)) continue;
    const reason = named ? "明确引用" : linked2 ? "同一交付文件" : same ? "同主题" : "内容相近";
    const score = 100 * Number(named) + 90 * Number(linked2) + 70 * Number(same) + Math.min(common2.length, 40);
    results.push({
      item: t.item,
      version: t.version,
      title: clean2(t.title, 130),
      stage: t.stage,
      reason,
      score
    });
  }
  return results.sort((a, b) => b.score - a.score || b.item - a.item);
}
function link(db, t, x) {
  if (Object.hasOwn(x, "topic")) t.topic = safeText(x.topic, 96);
  if (x.relatedItem) {
    const other = tickets2(db)[x.relatedItem];
    ensure(other && other.projectId === t.projectId && other.item < t.item, "只关联本项目既有事项");
    t.relatedItem = other.item;
  }
  if (x.independentRequired) t.independentRequired = true;
  return null;
}
function carry(db, t) {
  if (!t.projectId) return {};
  for (const item of [t.item, ...references(t).reverse()]) {
    if (item !== t.item) {
      const row = db.one("SELECT json_extract(data,'$.projectId') AS project FROM tickets WHERE id=?", item);
      if (row?.project !== t.projectId) continue;
    }
    const delivery = brief(db, item);
    if (delivery.version && (item !== t.item || delivery.version < t.version)) return delivery;
  }
  return {};
}
function decide(db, pid, x, live, caller) {
  const { relation, workType } = x;
  ensure(
    relation == null || ["continue", "independent", "linked"].includes(relation),
    "关系须为 continue、independent 或 linked"
  );
  let item = x.relatedItem;
  if (pid === null)
    ensure(
      relation === "continue" && Number.isSafeInteger(item) && Number(item) > 0,
      "非项目续办须明确原事项编号"
    );
  if (workType === "maintenance") {
    if (!item) return null;
    ensure(pid && tickets2(db)[item]?.projectId === pid, "维护原事项项目不匹配");
    return { link: item };
  }
  if (relation === "independent") return null;
  if (item == null) {
    if (!pid) throw new ValueError("请核实原事项");
    if (x.smallBatch && !relation) return null;
    const choices2 = candidates(db, pid, x);
    const exact2 = choices2.filter((c) => c.reason !== "内容相近");
    if (exact2.length === 1 && relation !== "linked" && (relation === "continue" || (workType === "research" || workType === "amend") && exact2[0].reason !== "同主题"))
      item = exact2[0].item;
    else if (choices2.length) return { checkRelated: choices2 };
    else {
      ensure(!relation, "未定位原单，请先核实项目与事项");
      return null;
    }
  }
  const t = tickets2(db)[item];
  ensure(
    t && (pid === null ? !t.projectId : !!pid && t.projectId === pid) && (!x.team || !t.teamScope || x.team === t.teamScope.team),
    "核实关联单及项目和团队"
  );
  const { stage, version: version2, coordinatorChat } = t;
  if (pid === null) {
    if (stage === "canceled") return { hold: item, stage };
    if (!coordinatorChat || !live?.has(coordinatorChat)) return { recover: item, stage };
  }
  if (relation === "linked" || stage === "canceled" || live && (!coordinatorChat || !live.has(coordinatorChat))) {
    return !CLOSED.has(stage) && relation !== "linked" ? { recover: item, stage } : { link: item };
  }
  if (!relation && x.relatedItem && workType !== "research" && workType !== "amend")
    return { checkRelated: [{ item, stage, title: t.title }] };
  if (HOLD.has(stage) || [t.approval, t.checkStop, t.recoveryLimit].some(nonempty))
    return { hold: item, stage };
  if (!coordinatorChat) return { checkRelated: [{ item, stage }] };
  return {
    continueItem: item,
    coordinatorChat,
    version: version2,
    stage,
    action: caller === coordinatorChat ? "here" : stage === "done" ? "reopen" : "follow"
  };
}
function reopen(t, x) {
  if (Object.hasOwn(x, "criteria")) {
    t.criteria = names(x, "criteria");
    for (const field3 of ["touches", "sourceImpact", "jointReasons", "assessment", "comparison"])
      Reflect.deleteProperty(t, field3);
    t.checks = {};
  }
  if (["workType", "materials", "exposure"].some((k) => Object.hasOwn(x, k)))
    t.strategy = route({ ...options3(t.strategy ?? {}), ...options3(x) });
  const manualReport = !t.projectId && t.mode === "report" && (x.requiredSteps?.length || x.reviewSteps?.length || x.reviewMode === "staged" || x.reviewMode === "specified");
  if (manualReport || t.projectId && (Object.hasOwn(x, "size") || Object.hasOwn(x, "reviewMode"))) {
    const old = t.review;
    const { size = old?.size ?? "M", hasUI = old?.hasUI ?? true } = x;
    const inherited = manualReport ? old?.steps : old?.required;
    const requiredSteps = [.../* @__PURE__ */ new Set([...inherited ?? [], ...x.requiredSteps ?? []])];
    t.review = policy({ ...x, size, hasUI, requiredSteps });
  }
  if (x.independentRequired) t.independentRequired = true;
  if (t.mode === "delivery" && !Object.hasOwn(x, "workType") && t.strategy?.workType === "research")
    t.strategy = route({ ...t.strategy, workType: "delivery" });
  for (const field3 of ["externalClosure", "build", "lastStep", "waitingGrant"])
    Reflect.deleteProperty(t, field3);
  return null;
}

// scheduler/coord-signal.ts
var import_node_util2 = require("node:util");
function signal(exe, target2, ready3) {
  const { coordinatorChat: chat, item, version: version2, job, step: step2 } = target2;
  const [me, live] = identity2(exe);
  if (!chat || chat === me.id) throw new ValueError("目标聊天不在线，先核实原事项");
  const db = transaction(HOME);
  let entry;
  try {
    entry = address(db, item).teamScope?.bots[LEAD];
    if (!ready3(db).some((dest) => (0, import_node_util2.isDeepStrictEqual)(dest, target2))) return false;
  } finally {
    db.finish(false);
  }
  if (entry && entry.id !== me.entry?.id) {
    const listing = cli(exe, "bot", "chats", "--bot", entry.id);
    if (listing.bot !== entry.name || !listing.chats?.some(
      (c) => c.id === chat && !c.closed && !c.home
    ))
      throw new ValueError("目标入口已变化");
  } else if (!live.has(chat)) throw new ValueError("目标聊天不在线，先核实原事项");
  const mail2 = (ex, id, subject2, body) => mail(ex, id, subject2, body, "handoff", entry?.id ?? me.entry?.id);
  const subject = "#" + item + " ";
  const prefix2 = "[RD-READY] #" + item + " v" + version2 + " ";
  if (step2 === "workspace") {
    mail2(
      exe,
      chat,
      subject + "主工作区可重查",
      prefix2 + "核实 workspaceWait 后按原 mode 重试 workspace，成功后继续，不另开树。"
    );
  } else if (step2 === "integrate") {
    mail2(
      exe,
      chat,
      subject + "集成可重查",
      prefix2 + "核对本单集成队列，仍符合条件才执行 integrate 和回归。无需回复通知者。"
    );
  } else {
    mail2(
      exe,
      chat,
      subject + "等待资源可重查",
      prefix2 + "的 " + job + " 可重查。仅按本会话原单 show 和 coord.cjs mine 核实等待项，按原资源重新 reserve，成功才派工。已在途、已结、暂停或版本变化则忽略。这是资源通知，不建单、不反馈给通知者。"
    );
  }
  return true;
}

// scheduler/account-source.ts
function canonical2(name) {
  try {
    return canonical(name);
  } catch (e) {
    if (e instanceof Invalid) throw e;
    throw new ValueError("账号池名称无效", "config_invalid");
  }
}
function load(db, requested) {
  const path2 = joinPath(Path(db.filename).resolve().parent, "account-pools.json");
  if (!path2.exists()) return [{}, null];
  try {
    const doc = decodeConfig(path2.readBytes());
    if (!doc || !isKind(doc.pools, "dict")) throw new Invalid("pool_config");
    const sites = inventory(doc);
    let selected2 = null;
    if (requested) {
      const [site, alias] = requested;
      const index = sites.get(site)?.indexOf(alias) ?? -1;
      if (index !== -1 && site.includes("://")) {
        const key9 = Object.keys(doc.pools).find((k) => canonical(k) === site);
        const pair = doc.pools[key9][index];
        const split = pair.indexOf("/");
        selected2 = { origin: site, user: pair.slice(0, split), password: pair.slice(split + 1) };
      }
    }
    return [Object.fromEntries(sites), selected2];
  } catch (e) {
    if (e instanceof Invalid) throw e;
    throw new ValueError("请核对 account-pools.json 格式和可读性", "config_invalid");
  }
}
var inventory2 = (db) => load(db)[0];
function holds(db) {
  const records = db.all("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'");
  return Object.fromEntries(
    records.map(
      (row) => [row.name.slice(5), decodeLedger(row.data)]
    )
  );
}

// scheduler/queue-snapshot.ts
function snapshot(db, tickets3, request2) {
  const { native: native2, needsPool } = queueSnapshot(db, tickets3, request2);
  let inventory4 = /* @__PURE__ */ new Map();
  if (needsPool) {
    try {
      inventory4 = new Map(Object.entries(inventory2(db)));
    } catch (error) {
      if (!(error instanceof ValueError) && !(error instanceof Invalid)) throw error;
    }
  }
  return planLocalQueue({
    tickets: tickets3,
    native: native2,
    request: request2,
    inventory: inventory4,
    projects: config(db),
    held: holds(db),
    now: Date.now() / 1e3
  });
}
var plan = (db, tickets3, request2) => snapshot(db, tickets3, request2).grants;
var available = (db, tickets3) => snapshot(db, tickets3).ready;

// scheduler/account_pool.ts
function clear(db, account, event2) {
  if (!account.startsWith("account:")) throw new ValueError("需给出原账号资源键");
  if (!event2 || holds(db)[account]?.event !== event2) throw new ValueError("待核实记录已变更，请重新核实");
  db.run("DELETE FROM config WHERE name=?", "hold:" + account);
  return null;
}
function busy(data) {
  const result3 = {};
  for (const t of data)
    for (const [job, j] of Object.entries(t.jobs ?? {}))
      for (const a of j.resources ?? []) {
        if (a.startsWith("account:")) result3[a] = { item: t.item, job };
      }
  return result3;
}
function direct(db, resources) {
  const keys = resources.filter((s) => s.startsWith("account:"));
  if (!keys.length) return null;
  const conn = requireConnection(db), blocked = holds(conn), pools = inventory2(conn);
  const managed = new Set(Object.values(pools).flat());
  const domains = new Set(
    Object.entries(pools).filter(([k]) => k.includes("://")).flatMap(([, ids]) => ids.map((a) => a.split("/")[0]))
  );
  for (const a of keys) {
    if (Object.hasOwn(blocked, a)) throw new ValueError("账号待核实，不可直接使用");
    if (managed.has(a) || domains.has(a.split("/")[0]))
      throw new ValueError("池内身份请按权限范围使用 accountPool 申请");
  }
  return null;
}
function allocate(db, data, name) {
  const conn = requireConnection(db), ids = inventory2(conn)[name];
  if (!ids?.length) throw new ValueError("没有该范围的专用账号，请核实配置与权限，不改用其他身份");
  const unavailable3 = /* @__PURE__ */ new Set([...Object.keys(busy(data)), ...Object.keys(holds(conn))]);
  return ids.find((a) => !unavailable3.has(a)) ?? null;
}
function release(db, t, job, x) {
  const keys = job.resources.filter((a) => a.startsWith("account:"));
  if (!keys.length) return null;
  const status4 = x.accountStatus === void 0 ? job.ref ? "unknown" : "unused" : x.accountStatus;
  if (!["unused", "logged-out", "online", "unknown"].includes(status4))
    throw new ValueError("需说明本次账号退出情况");
  if (status4 === "online" && (x.completed || !job.ref)) throw new ValueError("登录冲突不能当成交付");
  if (status4 === "unknown" || status4 === "online") {
    const store = requireConnection(db);
    for (const a of keys)
      store.run(
        "INSERT OR REPLACE INTO config VALUES(?,?)",
        "hold:" + a,
        encodeLedger({ event: at(x, "event"), item: t.item, reason: status4 })
      );
  }
  if (status4 === "online" && job.accountPool)
    wait(
      t,
      x.job.trim(),
      job.accountPool,
      job.role,
      job.resources.filter((a) => !keys.includes(a))
    );
  return null;
}
function wait(t, job, pool, role2, resources) {
  ;
  (t.accountWait ??= {})[job] = { pool, role: role2, resources };
  t.next = "等待匹配的测试账号，释放或核实后重查";
  return null;
}
function clear_wait(t, job) {
  if (t.accountWait) delete t.accountWait[job];
  if (!nonempty(t.accountWait)) delete t.accountWait;
  return null;
}
function ready(db, data) {
  if (!data.some((t) => nonempty(t.accountWait))) return [];
  const byId = new Map(data.map((t) => [t.item, t]));
  return [
    ...new Set(
      plan(db, data).filter(([d]) => byId.get(d.item)?.accountWait?.[d.job]).map(([d]) => d.item)
    )
  ];
}
function status2(db, data) {
  const pools = inventory2(db), pending5 = holds(db), taken = busy(data);
  const keys = /* @__PURE__ */ new Set([...Object.keys(pending5), ...Object.keys(taken), ...Object.values(pools).flat()]);
  const accounts = Object.fromEntries(
    [...keys].sort().map((key9) => [
      key9,
      taken[key9] ? { state: "busy", ...taken[key9] } : pending5[key9] ? { state: "verify", hold: pending5[key9] } : { state: "free" }
    ])
  );
  return {
    pools,
    accounts,
    ready: ready(db, data),
    waiting: data.filter((t) => nonempty(t.accountWait)).map((t) => t.item)
  };
}

// scheduler/ledger.ts
function withLedger(home2, write, work) {
  const db = ledger(home2, write);
  let success = false;
  try {
    const result3 = work(db);
    success = true;
    return result3;
  } finally {
    db.finish(success);
  }
}

// scheduler/schedule.ts
var native = (db, n) => mirror(db, n) ?? {};
var allowed = (db, t) => permits(t, native(db, t.item));
var prerequisites = (t, data) => unmet(t, new Map(data.map((d) => [d.item, d])));
function depend(t, x, data) {
  const targets = at(x, "items");
  ensure(
    Array.isArray(targets) && targets.every(Number.isInteger) && !nonempty(t.jobs),
    "依赖使用事项编号数组，先结束在途工作"
  );
  const byId = new Map(data.map((o) => [o.item, o]));
  const pending5 = [...targets], seen = /* @__PURE__ */ new Set();
  while (pending5.length) {
    const id = pending5.pop(), ticket2 = byId.get(id);
    if (!ticket2 || id === t.item) throw new ValueError("依赖不存在或形成循环");
    if (!seen.has(id)) {
      seen.add(id);
      pending5.push(...ticket2.dependsOn ?? []);
    }
  }
  t.dependsOn = [...new Set(targets)].sort((a, b) => a - b);
  t.dependencyVersions = Object.fromEntries(targets.map((id) => [String(id), at(byId.get(id), "version")]));
  return null;
}
function policy2(db) {
  return { maxExecutors: 3, offerSeconds: 180, agingMinutes: 30, ...config(db).policy };
}
function request(db, data, t, x, job, role2, resources) {
  const conn = requireConnection(db), old = waits(t)[job], local = policy2(conn).localHosts ?? [];
  for (const [i, a] of resources.entries()) {
    const match2 = /^(service(?:-read)?):([^/]+)\/(.*)$/.exec(a);
    if (match2 && local.includes(match2[2])) resources[i] = match2[1] + ":localhost/" + match2[3];
  }
  const w = {
    role: role2,
    resources: [...resources],
    note: val(x, "note"),
    since: old?.since ?? Date.now() / 1e3
  };
  for (const k of [
    "jointCheck",
    "accountCount",
    "restartCase",
    "restartFor",
    "fullRetest",
    "sharedLogic",
    "environmentMode",
    "chat",
    "replacementReason",
    "parentRef",
    "dataMode",
    "testData",
    "buildTool",
    "scope",
    "include"
  ])
    if (Object.hasOwn(x, k)) Reflect.set(w, k, Reflect.get(x, k));
  if (Object.hasOwn(x, "accountPool")) {
    const pool = val(x, "accountPool", 350);
    w.pool = pool;
    ensure(!resources.some((a) => a.startsWith("account:")), "不能重复指定身份");
    allocate(conn, data, pool);
    if (w.accountCount === 2)
      ensure(
        new Set(inventory2(conn)[pool]).size >= 2,
        "该站点未登记足够的独立测试身份，请保留跨身份缺口，不轮换试用"
      );
  }
  const choice2 = plan(conn, data, [t.item, job, w]).find(([d]) => d.item === t.item && d.job === job);
  if (!choice2) {
    const queue = w.pool ? "accountWait" : "slotWait";
    (t[queue] ??= {})[job] = w;
    const deps = prerequisites(t, data);
    t.next = deps.length ? "等待前置事项 " + String(deps) : "等待执行名额或共享资源，释放后按原任务续派";
    return [false, null];
  }
  if (nonempty(old)) t.waitingGrant = true;
  return [true, choice2[1]];
}
var pending3 = (db) => pending2(db);
function notifications2(db, before, after, local = null) {
  return notifications(db, before, after, local);
}
function deliver(home2, exe, dest) {
  const record8 = withLedger(home2, true, (db) => {
    const record9 = pending3(db).find((r) => r.status === "pending" && equal(r.target, dest));
    if (!record9) return;
    record9.status = "verify";
    put(db, "wake:" + record9.id, record9);
    return record9;
  });
  if (!record8) return "已由其他事件处理";
  const sent = signal(exe, dest, (db) => available(db, readTasks(db)));
  withLedger(home2, true, (db) => {
    const key9 = "wake:" + record8.id;
    if (!equal(get2(db, key9), record8)) return;
    if (sent) put(db, key9, { ...record8, status: "sent" });
    else db.run("DELETE FROM config WHERE name=?", key9);
  });
  return sent ? "已通知" : "已变化，无需唤醒";
}
function reconcile(db) {
  const data = readTasks(db), before = available(db, data);
  const ttl = policy2(db).offerSeconds;
  for (const record8 of pending3(db)) {
    if (record8.status !== "sent" || Date.now() / 1e3 - record8.since < ttl) continue;
    const target2 = record8.target, t = data.find((t2) => t2.item === target2.item);
    if (!t || target2.step || t.version !== target2.version || t.coordinatorChat !== target2.coordinatorChat)
      continue;
    const w = waits(t)[target2.job];
    if (w && !w.deferred) {
      Object.assign(w, { since: Date.now() / 1e3, deferred: true });
      db.run("UPDATE tickets SET data=? WHERE id=?", dump(t), t.item);
      put(db, "wake:" + record8.id, { ...record8, status: "verify" });
    }
  }
  notifications2(db, before, available(db, data));
  return pending3(db);
}

// scheduler/git_maintenance.ts
var allowed2 = /* @__PURE__ */ new Set([
  "new",
  "bind",
  "plan",
  "workspace",
  "guides",
  "reserve",
  "attach",
  "checkpoint",
  "release",
  "sync",
  "note",
  "cancel",
  "checked",
  "pause",
  "resume",
  "blocked",
  "escalation",
  "priority",
  "depend",
  "unqueue"
]);
function guard(t, x) {
  if (!active(t)) return null;
  ensure(allowed2.has(at(x, "op")), "仅限本地 Git 维护，业务变更按原研发路径受理");
  if (x.op === "reserve") {
    const extras = [
      x.resources,
      x.buildTool,
      x.environmentMode,
      x.dataMode,
      x.accountPool,
      x.system,
      x.parentRef
    ];
    ensure(
      nonempty(t.maintenance) && at(t, "stage") === "plan" && !nonempty(at(t, "jobs")) && Object.keys(waits(t)).every((job) => job === x.job) && ENGINEERS.has(x.role ?? "") && !extras.some(nonempty),
      "仅派一名开发工程师，不传额外资源，不构建或更新环境"
    );
  }
  if (x.op === "release" && x.completed) {
    ensure(
      x.confirmed === true && x.ref && x.job !== void 0 && Object.hasOwn(t.jobs, x.job) && t.jobs[x.job].chat && t.stage === "plan",
      "核实维护派工和原岗位终态"
    );
  }
  if (x.op === "checked") ensure(!x.completed, "未核实的维护不能补记通过");
  return null;
}
function verify_history(path2, before, after, base) {
  const range = base + ".." + after;
  ensure(
    before !== after && git(path2, "merge-base", after, base) === base && !git(path2, "rev-list", "--merges", range),
    "需同一基线的新线性提交链"
  );
  const tree = git(path2, "rev-parse", after + "^{tree}");
  ensure(tree === git(path2, "rev-parse", before + "^{tree}"), "最终 Git tree 不一致，停止结单");
  const commits = git(path2, "rev-list", "--reverse", range).split(/\r?\n/).filter(Boolean);
  ensure(commits.length, "缺少新提交");
  return { tree, commits };
}
var message = /^msg_[\p{L}\p{N}_-]+$/u;
function complete(db, t, x, ts) {
  ensure(allowed(db, t), "原卡已暂停或变更，先核实");
  const m = at(t, "maintenance");
  const workspace = at(t, "workspace");
  const p = bound(db, t);
  const path2 = Path(at(p, "root")).resolve();
  const after = verify_root(path2, at(workspace, "branch"), joinPath(path2, ".git").resolve());
  ensure(
    x.reviewed === true && after === oid(path2, x.head) && x.receipt,
    "按开发岗终态核实后传 reviewed=true、head、receipt（原回执消息 ID）"
  );
  ensure(fingerprint(path2) === at(m, "index"), "暂存内容改变，先核实");
  if (at(m, "operation") === "history") {
    Object.assign(m, verify_history(path2, at(m, "before"), after, at(m, "base")));
  } else {
    ensure(after === at(m, "before"), "原分支发生变化");
    if (m.newBranch) {
      ensure(
        git(path2, "rev-parse", "--verify", "refs/heads/" + m.newBranch) === after,
        "目标本地分支指向不符"
      );
    }
  }
  workspace.head = after;
  verify(db, t, true);
  const tickets3 = tickets(db);
  ensure(
    !Object.values(tickets3).some((other) => other.maintenance?.receipt === x.receipt),
    "此回执已记入另一维护事项"
  );
  ensure(message.test(val(x, "receipt")) && at(x, "ref") !== at(x, "receipt"), "需要原岗位回复编号");
  Object.assign(m, { after, ref: x.ref, receipt: x.receipt });
  const evidence = val(x, "note", 500);
  Object.assign(t, {
    stage: "done",
    candidate: after,
    owner: "研发总负责人",
    next: "维护已核验，关闭原卡",
    evidence,
    build: { head: after, validation: "git" },
    verification: { kind: "maintenance", label: "Git 维护核验" }
  });
  record(db, t, { version: at(t, "version"), result: "PASS", candidate: after, evidence }, ts);
  return null;
}
function supersedeDecision(t, x) {
  const accepted2 = t.review?.accepted;
  ensure(
    nonempty(accepted2) && t.version > 1 && !t.candidate && !t.independentRequired && !nonempty(t.review?.required),
    "仅支持已核实误用审批的历史维护结单，不能为产品需求补记通过"
  );
  const reply = val(x, "misappliedReply");
  const matches2 = t.decisions?.filter((d) => at(d, "version") === t.version && at(d, "replyRef") === reply) ?? [];
  const [decision3] = matches2;
  ensure(
    matches2.length === 1 && accepted2 && Object.keys(accepted2).length === 1 && Object.hasOwn(accepted2, at(decision3, "step")) && at(accepted2[decision3.step], "request") === at(decision3, "id"),
    "误用授权与历史决策不匹配"
  );
  decision3.superseded = "只授权 Git 历史整理，不构成设计审批";
  if (accepted2) delete accepted2[decision3.step];
}
function reconcile2(db, t, x, data, ts) {
  const card2 = native(db, at(t, "item"));
  const pending5 = [
    t.workspace,
    t.jobs,
    waits(t),
    t.approval,
    t.handoffs,
    t.checkStop,
    t.changeDraft,
    t.repair,
    t.workspaceWait,
    t.nextBatch
  ];
  ensure(
    at(t, "stage") === "plan" && !pending5.some(nonempty) && card2.status === "done" && card2.chat === at(t, "coordinatorChat") && at(card2, "title") === at(t, "title") && x.reviewed === true,
    "仅核对原生已关闭、无在途操作的误重开维护事项"
  );
  const p = bound(db, t);
  const path2 = Path(at(p, "root")).resolve();
  ensure(!holders(t, data, path2).length, "原项目仍有在途改动");
  const head = verify_root(path2, branch(p, x.branch), joinPath(path2, ".git").resolve());
  const before = oid(path2, x.before);
  const base = oid(path2, x.base);
  const prior = versions(db, t.item);
  ensure(
    head === oid(path2, x.head) && base !== before && git(path2, "merge-base", base, before) === base && prior.some((v) => at(v, "result") === "PASS" && v.head === before && at(v, "version") < t.version),
    "需核实原验收记录及同一分支的前后提交"
  );
  const proof2 = verify_history(path2, before, head, base);
  ensure(
    message.test(val(x, "receipt")) && x.ref !== x.receipt && message.test(val(x, "ref")),
    "需核实原岗位派工与回复"
  );
  supersedeDecision(t, x);
  Object.assign(t, {
    stage: "done",
    owner: "研发总负责人",
    next: "原生维护结单已核对，业务沿用原验收版本",
    maintenance: {
      ...proof2,
      before,
      after: head,
      base,
      ref: x.ref,
      receipt: x.receipt,
      operation: "history"
    },
    candidate: head,
    evidence: val(x, "note", 500),
    nativeVersion: at(card2, "nativeVersion"),
    synced: at(t, "rev") + 1,
    verification: { kind: "maintenance", label: "已核对本地 Git 维护" }
  });
  return null;
}

// scheduler/task-card.ts
var cardStates = {
  queued: "planned",
  paused: "planned",
  blocked: "waiting",
  decision: "needs-you",
  done: "done",
  canceled: "canceled"
};
function card(t) {
  const autoRepair = delegatedStep(t, "repair");
  let status4 = autoRepair ? "in-progress" : cardStates[t.stage] ?? "in-progress";
  const people = Object.values(t.jobs).map((j) => j.role).join("、") || t.owner;
  let phase = t.stage === "done" && nonempty(t.reportedFailures) ? "报告完成，产品未通过" : PHASES[t.stage];
  if (t.stage === "done" && t.phaseIssues?.length) phase = "分阶段报告含失败或阻塞";
  if (nonempty(active(t)) && t.stage === "plan") phase = "本地 Git 维护";
  if (t.externalClosure) phase = "原生结束 · 未判通过";
  if (t.smallBatch)
    phase += " · 本批 " + t.criteria.length + " 项 · 后续 " + (t.nextBatch?.length ?? 0) + " 项";
  if (t.firstHandoff?.receipt) phase += " · 首次协作已核实";
  else if (["build", "fix", "test", "done"].includes(t.stage) && !t.externalClosure)
    phase += " · " + (t.verification?.label ?? "独立测试");
  if ((nonempty(waits(t)) || nonempty(t.workspaceWait)) && !nonempty(t.jobs) && !HOLD.has(t.stage))
    status4 = "waiting";
  const summary3 = [t.priority, phase, people, "需求 v" + t.version, "返工 " + t.rounds].join(" · ");
  return {
    status: status4,
    summary: summary3,
    title: t.title,
    next: autoRepair ? "负责人核实一次替代修复方案" : t.next,
    item: t.item
  };
}
function fresh(x, ts) {
  const criteria = names(x, "criteria");
  const mode = x.mode === void 0 ? "delivery" : x.mode;
  ensure(mode === "delivery" || mode === "report", "mode 为 delivery 或 report");
  const scopeReason = mode === "report" ? val(x, "scopeReason") : "";
  return {
    item: at(x, "item"),
    title: val(x, "title", 120),
    project: val(x, "project"),
    priority: x.priority === void 0 ? "P2" : x.priority,
    mode: mode === "report" ? "report" : "delivery",
    scopeReason,
    criteria,
    stage: "queued",
    version: 1,
    rev: 0,
    owner: "研发总负责人",
    jobs: {},
    rounds: 0,
    causes: {},
    candidate: "",
    run: "",
    evidence: "",
    next: "需求分析",
    created: ts,
    updated: ts,
    synced: 0,
    ...x.phaseQueue?.length ? { phaseQueue: x.phaseQueue.map((phase) => ({ ...phase, criteria: [...phase.criteria] })) } : {}
  };
}

// scheduler/native-cards.ts
var ROOT = Path(entryFile).resolve().parent.parent;
var stages = {
  planned: "queued",
  "in-progress": "build",
  "needs-you": "decision",
  waiting: "blocked",
  done: "done",
  canceled: "canceled"
};
function native_view(db, data) {
  const mirrored = new Map(
    db.all("SELECT id,data FROM native ORDER BY id").map((row) => [Number(row.id), decodeLedger(row.data)])
  );
  for (const t of data) {
    const record8 = mirrored.get(t.item);
    if (!record8) continue;
    mirrored.delete(t.item);
    if (record8.status !== card(t).status || record8.title !== t.title) t.synced = 0;
  }
  return [...mirrored.values()].map(({ item, title: title2, status: status4, updated }) => ({
    item,
    title: title2,
    project: "原生事项",
    stage: stages[status4] ?? "decision",
    priority: "",
    status: status4,
    summary: "仅原生记录 · " + status4,
    next: "未关联研发验收记录",
    candidate: "",
    resources: [],
    updated,
    pending: false
  }));
}
function import_native(db, x) {
  if (!x || typeof x !== "object" || !("items" in x) || !Array.isArray(x.items))
    throw new ValueError("请传原生事项列表");
  const owner2 = val(x, "botId");
  const old = legacyOwner(db);
  const scopes2 = publishedTeams(db);
  ensure(
    !old && !scopes2.length || old === owner2 || scopes2.some((s) => s.bots[LEAD]?.id === owner2) || db.one("SELECT 1 FROM tickets WHERE json_extract(data,'$.nativeOwner')=? LIMIT 1", owner2),
    "负责人不匹配，请核实本机团队"
  );
  db.run("INSERT OR IGNORE INTO config VALUES('bot',?)", owner2);
  for (const row of x.items) {
    const n = at(row, "number");
    ensure(isKind(n, "int") && n > 0 && at(at(row, "owner"), "botId") === owner2, "事项归属不匹配");
    const item = allocateItem(db, owner2, n);
    const value = {
      item,
      nativeNumber: n,
      nativeOwner: owner2,
      title: val(row, "title", 500),
      status: itemStatus(val(row, "status")),
      chat: row.chat?.id ?? null,
      updated: iso(Number(at(row, "updatedAt")))
    };
    db.run(
      "INSERT INTO native VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version",
      item,
      dump(value),
      int(at(row, "version"))
    );
  }
  return { read: x.items.length };
}
function render(data, path2, other = []) {
  const template = joinPath(ROOT, "assets/board.html").readText();
  const visible = data.map((t) => ({
    ...card(t),
    stage: t.stage,
    priority: t.priority,
    project: t.project,
    updated: t.updated,
    candidate: t.candidate,
    resources: Object.values(t.jobs).flatMap((j) => j.resources),
    pending: t.rev !== t.synced
  }));
  const payload2 = dump([...visible, ...other]).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");
  path2.parent.mkdir();
  writeFileAtomic(String(path2), Buffer.from(template.replaceAll("__SNAPSHOT__", () => payload2)));
  return null;
}

// scheduler/environments.ts
var POLICY = "read-only / explicit-confirmation";
function origin(value) {
  const authority = /^(https?):\/\/([^/?#]+)/i.exec(value);
  if (!authority || authority[2].includes("@") || !URL.canParse(value) || !new URL(value).hostname)
    throw new ValueError("请输入明确的 HTTP(S) 站点");
  return authority[1].toLowerCase() + "://" + authority[2].toLowerCase();
}
function copyFields(target2, source2, keys) {
  for (const k of keys) if (Object.hasOwn(source2, k)) Reflect.set(target2, k, Reflect.get(source2, k));
}
function lookup(db, x) {
  const projectId = match(db, at(x, "projectId")), cfg = config(db, "environments"), main3 = project(db, projectId).environment;
  const ids = Object.entries(cfg.environments ?? {}).filter(([k, v]) => k === main3 || v.projects?.includes(projectId)).map(([k]) => k);
  let name = x.environment;
  const entry = (k) => origin(select(db, projectId, k).entry);
  if (Object.hasOwn(x, "entry")) {
    const matched = ids.filter((k) => entry(k) === origin(x.entry));
    ensure(
      matched.length === 1 && (!name || name === matched[0]),
      "入口不唯一或与环境不符，先核对项目及实际运行站点"
    );
    name = matched[0];
  }
  if (!name)
    return {
      projectId,
      default: main3,
      choices: ids.map((environment2) => ({ environment: environment2, entry: entry(environment2) }))
    };
  const runtime = select(db, projectId, name);
  const result3 = {
    projectId,
    environment: name,
    entry: origin(runtime.entry),
    services: runtime.services
  };
  if (cfg.upstreams && Object.hasOwn(cfg.upstreams, name)) result3.upstream = cfg.upstreams[name];
  copyFields(result3, runtime, ["localAI", "nginx", "fallback", "note"]);
  for (const [key9, source2] of Object.entries(runtime.systems ?? {})) {
    if (x.system && key9 !== x.system) continue;
    const sys = cfg.systems?.[source2.site];
    if (!sys) throw new DomainError("此环境未登记该系统，核实后再查");
    const item = { entry: origin(sys.url) };
    if (key9 === "jenkins" || key9 === "k8s") {
      item.policy = POLICY;
      item.access = sys.access === void 0 ? "read-only" : sys.access;
      item.mutation = sys.mutation === void 0 ? "ask-each-time" : sys.mutation;
      copyFields(item, sys, ["cluster", "workspace"]);
      if (key9 === "jenkins") copyFields(item, source2, ["branchParameter", "release"]);
    }
    if (sys.poolRef) item.accountPool = origin(sys.poolRef);
    copyFields(item, source2, [
      "namespace",
      "group",
      "dataIds",
      "jobs",
      "workloads",
      "logHint",
      "note",
      "webRoot",
      "routes",
      "project"
    ]);
    (result3.systems ??= {})[key9] = item;
  }
  if (x.system) ensure(result3.systems, "此环境未登记该系统，核实后再查");
  return result3;
}

// engine/call-signals.ts
var read = /(?:^|[\s;|"'&])(?:Get-Content|Select-String|Get-ChildItem|cat|type|more|head|tail|sed\s+-n|rg(?:\.exe)?|git\s+(?:grep|show))\s/i;
var check2 = /(?:^|[\s"';&|/\\])(?:(?:jest|vitest|pytest)(?:\.cmd|\.exe)?|playwright(?:\.cmd)?\s+test|(?:npm|pnpm|bun|yarn)(?:\.cmd)?\s+(?:run\s+)?test(?::[\w-]+)?|(?:mvnw?|gradlew?)(?:\.cmd|\.bat)?\s+(?:[^;|\r\n]*\s)?(?:test|verify))(?=$|[\s"';&|])/i;
var search = /(?:^|[\s;|"'])((?:rg(?:\.exe)?|git\s+grep)\s)/i;
var install = /\bplaywright(?:\.cmd)?\s+install\b/i;
var CallSignals = class {
  digests = /* @__PURE__ */ new Set();
  totals = {
    duplicateContent: 0,
    searchMiss: 0,
    testExit: 0,
    unclassified: 0,
    browserSetup: 0,
    lookupsBeforeTest: 0,
    checks: 0,
    largeReads: 0
  };
  record(call) {
    if (["running", "cancelled", "canceled"].includes(call.state ?? "")) return;
    const cmd = typeof call.command === "string" ? call.command : "";
    const failed2 = call.state === "failed" || Number.isInteger(call.code) && call.code !== 0;
    const test2 = check2.test(cmd) && (!read.test(cmd) || /[;\n]|&&/.test(cmd));
    const lookup3 = !test2 && (call.name === "read" || read.test(cmd));
    if (test2) this.totals.checks++;
    if (lookup3 && !this.totals.checks) this.totals.lookupsBeforeTest++;
    if (install.test(cmd) && (failed2 || (call.ms ?? 0) >= 6e4)) this.totals.browserSetup++;
    if (failed2) {
      if (test2) this.totals.testExit++;
      else if (call.code === 1 && call.bytes === 0 && search.test(cmd)) this.totals.searchMiss++;
      else this.totals.unclassified++;
      return;
    }
    if (!lookup3) return;
    if ((call.bytes ?? 0) >= 128 * 1024) this.totals.largeReads++;
    if (typeof call.digest !== "string" || !call.digest || (call.bytes ?? 0) < 256) return;
    if (this.digests.has(call.digest)) this.totals.duplicateContent++;
    this.digests.add(call.digest);
  }
  counts() {
    return { ...this.totals };
  }
};
function suggestions(s, en = false) {
  const reasons4 = [];
  if (s.browserSetup)
    reasons4.push(
      en ? "Check installed browser versions, paths and test settings before retrying setup." : "浏览器准备耗时或失败，先核实本机兼容版本、可执行路径和现有测试配置。"
    );
  if (s.checks && s.lookupsBeforeTest >= 30)
    reasons4.push(
      en ? "Try a targeted reproduction earlier to narrow the search." : "首次识别到测试命令前检索较多，可提前构造最小复现，缩小检索范围。"
    );
  if (s.duplicateContent >= 3)
    reasons4.push(
      en ? "Several reads returned identical content. Check what changed before rereading." : "多次读取相同内容，先核对是否有新变更，仅补差异。"
    );
  if (s.largeReads)
    reasons4.push(
      en ? "Some reads returned at least 128 KiB. Narrow the scope to relevant files or lines." : "单次检索输出达 128 KiB，可先定位相关文件和片段。"
    );
  return reasons4;
}
function summarizeSignals(rows, en = false) {
  const samples = rows.flatMap((r) => r.activity?.signals ? [r.activity.signals] : []);
  if (!samples.length) return null;
  const sum = (k) => samples.reduce((n, s) => n + s[k], 0);
  const measured = samples.filter((s) => s.checks > 0);
  return {
    coverage: samples.length,
    duplicateContent: sum("duplicateContent"),
    searchMiss: sum("searchMiss"),
    testExit: sum("testExit"),
    unclassified: sum("unclassified"),
    browserSetup: sum("browserSetup"),
    largeReads: sum("largeReads"),
    checks: sum("checks"),
    maxLookupsBeforeTest: measured.length ? Math.max(...measured.map((s) => s.lookupsBeforeTest)) : null,
    recommendations: [...new Set(samples.flatMap((s) => suggestions(s, en)))]
  };
}

// scheduler/efficiency.ts
var CMD = /^\s*"?(?:[a-z]:[\\/][^"]*?[\\/])?cmd(?:\.exe)?"?\s+(?:\/[dsq]\s+)*\/c\s+(.+)/is;
var PS = /\$(?:[a-z_][\p{L}\p{N}_]*|\{[^}]+\})|\b(?:Get-Content|Select-Object|ForEach-Object|Get-ChildItem|Select-String|Where-Object|Set-Location|Get-Item|Test-Path|ConvertFrom-Json)\b/iu;
var BRIDGE = /\b(?:powershell|pwsh)(?:\.exe)?\b/i;
var TIP = "同一轮出现 cmd 与 PowerShell 混用。由执行者选择合适的原生工具，禁止重复执行可能已写入的动作。";
var LEVELS = ["ok", "record", "hint", "lead"];
function mismatch(cmd, code) {
  if (typeof cmd !== "string" || code !== 1 && code !== 255 && code !== 9009) return false;
  const command2 = CMD.exec(cmd)?.[1];
  return !!command2 && !BRIDGE.test(command2) && PS.test(command2);
}
function summarize(samples) {
  const times = samples.filter((t) => typeof t === "number").sort((a, b) => a - b);
  const batches = [];
  for (const time2 of times) {
    const last = batches.at(-1);
    if (last === void 0 || time2 - last > 2e3) batches.push(time2);
  }
  const first = batches.find((v, i) => i >= 2 && v - batches[i - 2] <= 3e5);
  const repeats = batches.some((v, i) => i > 0 && v - batches[i - 1] <= 3e5);
  const level = first !== void 0 ? "lead" : repeats ? "hint" : batches.length ? "record" : "ok";
  return {
    level,
    batches: batches.length,
    errors: samples.length,
    ...first === void 0 ? {} : { firstAlert: iso(first) }
  };
}
var runner = /(?:^|[\s;&|"'])(?:node(?:\.exe)?(?:\s+|['"]\s+)|(?:npx|pnpm|bun)\s+(?:exec\s+)?playwright\s+test\b)/i;
var reasons = [
  [/timeout|timed out|超时/i, "timeout"],
  [/AssertionError|ERR_ASSERTION|Scenario failed:\s*assertion/i, "assertion"],
  [/SyntaxError|ReferenceError|TypeError|ParserError|script-error|regex parse error|parse error/i, "script"],
  [/strict mode violation|selector|not a valid selector/i, "locator"],
  [/Cannot find module|browser executable|failed to launch/i, "environment"]
];
function category(cmd, code, head) {
  if (mismatch(cmd, code)) return ["interpreter", "interpreter"];
  if (code === 1 && /(?:^|\W)(?:rg(?:\.exe)?\s|git\s+(?:diff|grep)\s)/i.test(cmd) && !head.trim())
    return [null, null];
  const test2 = runner.test(cmd) && !/regex parse error/i.test(head);
  const kind2 = reasons.find(([pattern]) => pattern.test(head))?.[1] ?? "unclassified";
  return [test2 ? "test" : kind2, kind2];
}
var BUILD = /(?:^|[\s\\/'";&|])(?<tool>mvnw?(?:\.cmd)?|\$(?:maven|mvn)|(?:pnpm|npm|bun|yarn)(?:\.cmd)?|gradlew?(?:\.bat)?|dotnet)[\\'"]*\s+(?<args>[^\r\n;|>]+)/gi;
var GOAL = /(?:^|\s)(?:clean|test|verify|package|install|compile|build|typecheck)(?:\s|$)/i;
function build_key(cmd) {
  if (typeof cmd !== "string") return null;
  for (const match2 of cmd.matchAll(BUILD)) {
    if (!match2.groups) continue;
    let tool = match2.groups.tool.toLowerCase().replace(/\.(?:cmd|bat)$/, "");
    const args = match2.groups.args.trim().replace(/^['"]+|['"]+$/g, "").replace(/\s+(?:\d|\*|&{1,2})$/, "").replace(/^['" ]+|['" ]+$/g, "");
    if (!GOAL.test(args)) continue;
    if (tool.startsWith("$")) {
      const binding = new RegExp("\\$" + tool.slice(1) + "\\s*=[^;\\r\\n]*\\bmvnw?(?:\\.cmd)?\\b", "i");
      if (!binding.test(cmd.slice(0, match2.index))) continue;
      tool = "mvn";
    }
    return [tool, args];
  }
  return null;
}
var COST_TIP = "同一耗时构建或测试在本次派工重复至少三次，合计至少两分钟。核对中间改动和新假设，优先定向检查。保留项目规定的完整验证。";
function aggregate(rows) {
  const signals = new CallSignals();
  const groups = {}, samples = /* @__PURE__ */ new Map(), costly = /* @__PURE__ */ new Map();
  let calls = 0, failedCalls = 0, knownFailedMs = 0, unknownDuration = 0;
  for (const [when, cmd, rc, ms, head, state, digest3, bytes, name] of rows) {
    signals.record({ command: cmd, code: rc, ms, state, digest: digest3, bytes, name });
    calls++;
    if (state === "running" || state === "cancelled" || state === "canceled") continue;
    if (typeof ms === "number" && ms >= 2e4) {
      const key9 = build_key(cmd);
      if (key9) {
        const id = JSON.stringify(key9);
        const cost = costly.get(id) ?? { count: 0, ms: 0 };
        cost.count++;
        cost.ms += ms;
        costly.set(id, cost);
      }
    }
    if ((rc === 0 || rc === null) && state !== "failed") continue;
    failedCalls++;
    if (typeof ms === "number" && ms > 0) knownFailedMs += ms;
    else unknownDuration++;
    const [family2, kind2] = category(cmd || "", rc, head || "");
    if (!family2) continue;
    groups[kind2] = (groups[kind2] ?? 0) + 1;
    if (family2 === "unclassified") continue;
    const times = samples.get(family2) ?? [];
    times.push(when);
    samples.set(family2, times);
  }
  let top = summarize([]), family = null;
  for (const [name, times] of samples) {
    const summary3 = summarize(times);
    const rank = LEVELS.indexOf(summary3.level) - LEVELS.indexOf(top.level);
    if (rank > 0 || rank === 0 && summary3.errors > top.errors) {
      top = summary3;
      family = name;
    }
  }
  const repeatedBuild = [...costly.values()].filter((c) => c.count >= 3 && c.ms >= 12e4).sort((a, b) => b.count - a.count || b.ms - a.ms)[0];
  return {
    ...top,
    signals: signals.counts(),
    family,
    groups,
    calls,
    failedCalls,
    knownFailedMs,
    unknownDuration,
    ...repeatedBuild ? { repeatedBuild } : {}
  };
}
function advice(stats) {
  if (stats.family === void 0 || stats.family === "interpreter") return TIP;
  if (stats.family === "test")
    return "同一轮多批测试工具失败。先定位失败组、页面实际状态和首个异常。仅定向复测，保留原断言，最终同版回归。";
  return "同类异常重复出现。核对首错和实际环境，先验证最小步骤，不重放不确定的写入。";
}
function milliseconds(stamp) {
  const time2 = Date.parse(stamp);
  if (!Number.isFinite(time2)) throw new ValueError("日期格式不正确");
  return time2;
}
function probe(chat, since, until, path2) {
  if (!chat || !since) return null;
  try {
    const lo = milliseconds(since), hi = until ? milliseconds(until) + 999 : 2 ** 62;
    const rows = readSessions(
      orcaProfile(),
      (db) => db.calls(chat.replace(/^orca_session_id:/, ""), lo, hi),
      path2?.resolve().toString(),
      120
    );
    return rows ? aggregate(rows) : null;
  } catch (error) {
    if (error instanceof Exit) throw error;
    return null;
  }
}
function progress_hint(job, now2) {
  if (!job.ref || !job.progressAt) return null;
  const elapsed = (now2?.valueOf() ?? Date.now()) - milliseconds(job.progressAt);
  const minutes = Math.floor(elapsed / 6e4);
  if (ENGINEERS.has(job.role) && (job.jointCheck || job.development) && minutes >= 15)
    return {
      minutes,
      advice: "开发或联调十五分钟未更新。核实已有差异、定向结果或具体阻塞，长构建按实际进度判断，无须重派。"
    };
  if (job.role === QA && minutes >= 5)
    return { minutes, advice: "超过五分钟没有新检查点。核实主路径进展和阻塞，不重复派工、不自动中断。" };
  return null;
}
function observe(job) {
  const stats = probe(job.chat, job.since);
  if (!stats) return null;
  let cost = null;
  if (stats.repeatedBuild && job.development && !job.costHint) {
    cost = { role: job.role, advice: COST_TIP, ...stats.repeatedBuild };
    job.costHint = cost;
  }
  const insights = suggestions(stats.signals);
  const newHints = insights.filter((x) => !job.performanceAdvice?.includes(x));
  if (newHints.length) {
    job.performanceAdvice = insights;
    cost ??= { role: job.role, advice: newHints.join(""), signals: stats.signals };
  }
  if (!stats.errors) return cost;
  const prev = job.shellHealth?.level ?? "ok";
  job.shellHealth = stats;
  if ((stats.level === "hint" || stats.level === "lead") && stats.level !== prev)
    return { role: job.role, advice: advice(stats), ...stats };
  return cost;
}
function report(db, t) {
  const pending5 = /* @__PURE__ */ new Map(), runs = [];
  const events2 = db.all(
    "SELECT ts,data FROM events WHERE item=? AND json_extract(data,'$.op') in ('reserve','attach','release') ORDER BY rowid",
    t.item
  );
  for (const { ts, data } of events2) {
    const { op, job, role: role2, chat, ref } = decodeLedger(data);
    const current4 = pending5.get(job);
    if (op === "reserve") pending5.set(job, { role: role2 ?? null, since: ts });
    else if (current4 && op === "attach") Object.assign(current4, { chat, ref });
    else if (current4 && op === "release") {
      pending5.delete(job);
      if (current4.ref && current4.ref === ref) runs.push({ ...current4, until: ts });
    }
  }
  runs.push(...[...pending5.values()].filter((r) => r.ref));
  const attempts = runs.map(({ role: role2, since, until, chat }) => ({
    role: role2,
    since,
    ...until ? { until } : {},
    signal: probe(chat, since, until)
  }));
  return {
    item: t.item,
    attempts,
    coverage: attempts.filter((r) => r.signal !== null).length,
    timing: "按派工统计各类失败。batches 与 errors 对应最高级别一组，knownFailedMs 是有记录的失败调用耗时总和，不是可节省的墙钟时间。"
  };
}

// scheduler/queries.ts
function statistics(data, item, time2) {
  const all = new Map(data.map((t) => [t.item, t]));
  return data.filter((t) => item == null || t.item === item).map((t) => {
    const stop = CLOSED.has(t.stage) ? t.updated : time2;
    const elapsed = (Date.parse(stop) - Date.parse(t.created)) / 1e3;
    ensure(Number.isFinite(elapsed), "日期格式不正确");
    return {
      item: t.item,
      projectId: t.projectId ?? null,
      stage: t.stage,
      attempts: t.attemptCount ?? 0,
      rounds: t.rounds,
      waiting: Object.keys(waits(t)),
      waitingFor: unmet(t, all),
      elapsedSeconds: Math.trunc(elapsed)
    };
  });
}
function lookup2(opt, home2, context) {
  const db = new Connection(joinPath(home2, "state.sqlite"), { readOnly: true });
  try {
    if (opt.action === "context") {
      db.run("BEGIN");
      return context(db, val({ ref: opt.arg }, "ref"));
    }
    if (opt.action === "efficiency") {
      ensure(!opt.sandbox, "真实用量诊断不读模拟会话");
      const t = tickets(db)[int(opt.arg)];
      ensure(t, "找不到该事项", "missing_request");
      return report(db, t);
    }
    if (opt.action === "deliveries") return versions(db, int(opt.arg));
    const input = parse2(
      opt.inputText ?? stdin.read()
    );
    if (opt.action === "related")
      return candidates(db, match(db, at(input, "projectId")), input);
    return lookup(db, input);
  } finally {
    db.finish(false);
  }
}
function reference(db, ref, missing) {
  const hits = db.all(
    "SELECT t.data as ticket,j.key as job FROM tickets AS t,json_each(t.data,'$.jobs') AS j WHERE json_extract(j.value,'$.ref')=? LIMIT 2",
    ref
  );
  ensure(hits.length === 1, missing, "assignment_missing");
  return [decodeLedger(hits[0].ticket), hits[0].job];
}

// scheduler/coord-ledger.ts
function withLedger2(work) {
  return withLedger(HOME, true, work);
}
function claim(db, id, parentChat, title2) {
  ensure(/^[\p{L}\p{N}_.-]{1,120}$/u.test(id), "受理号只含文字、数字、点、短横或下划线");
  const result3 = db.run(
    "INSERT OR IGNORE INTO config VALUES(?,?)",
    "intake:" + id,
    dump({ intakeId: id, parentChat, title: title2, created: now() })
  );
  return Number(result3.changes);
}
function intake(db, id) {
  const record8 = get2(db, "intake:" + id);
  if (!record8) throw new ValueError("未登记受理号");
  return record8;
}
function update(db, record8) {
  db.run("UPDATE config SET data=? WHERE name=?", dump(record8), "intake:" + record8.intakeId);
  return null;
}
function intakes(db) {
  return db.all("SELECT data FROM config WHERE name LIKE 'intake:%'").map((row) => decodeLedger(row.data));
}
function routes(db, entry = null) {
  const data = readTasks(db);
  const visible = (r) => entry === null || [r.coordinatorChat, r.parentChat, r.entryChat].includes(entry);
  const bound2 = new Set(data.map((t) => t.intakeId));
  const fields2 = [
    "project",
    "projectId",
    "entryChat",
    "dependsOn",
    "priority",
    "version",
    "run",
    "coordinatorChat",
    "parentChat",
    "requestRef",
    "intakeId",
    "smallBatch",
    "workspaceWait"
  ];
  return {
    routes: data.filter((t) => t.coordinatorChat && visible(t)).map((t) => {
      const route2 = { item: t.item, title: t.title, stage: t.stage };
      for (const field3 of fields2) if (Object.hasOwn(t, field3)) Object.assign(route2, { [field3]: t[field3] });
      return {
        ...route2,
        ...t.nativeNumber ? { nativeNumber: t.nativeNumber } : {},
        ...t.teamScope ? { team: t.teamScope.team } : {},
        active: Object.keys(t.jobs).length,
        waiting: Object.keys(waits(t))
      };
    }),
    starting: intakes(db).filter((r) => !bound2.has(r.intakeId) && visible(r)),
    ready: available(db, data).filter(visible),
    occupied: data.reduce((count2, t) => count2 + Object.keys(t.jobs).length, 0)
  };
}
function hasProjects(db) {
  return Object.keys(config(db).projects ?? {}).length > 0;
}
function prepare(db, me, x) {
  const chat = me.id;
  ensure(!me.home, "Home 只受理和汇总，请用 open 分流");
  const id = val(x, "intakeId", 120), title2 = val(x, "title", 120), ref = x.requestRef;
  const old = readTasks(db).find((t) => t.intakeId === id || t.coordinatorChat === chat);
  if (old && me.entry && nativeOwner(old))
    ensure(nativeOwner(old) === me.entry.id, "受理号已被另一入口使用，请换用唯一受理号");
  if (old) return { duplicate: true, item: old.item, coordinatorChat: old.coordinatorChat };
  ensure(!get2(db, "entry:" + chat), "项目入口只用 open");
  if (!ref) claim(db, id, chat, title2);
  const record8 = intake(db, id);
  if (record8.nativeOwner) ensure(record8.nativeOwner === me.entry?.id, "请从原入口 Bot 继续受理");
  if (me.entry) record8.nativeOwner = me.entry.id;
  if (record8.sentRef) ensure(ref === record8.sentRef, "原交接消息不符");
  if (hasProjects(db) && !record8.nonProject && (ref || x.nonProject !== true)) {
    const pid = match(db, x.projectId || record8.projectId || x.project);
    ensure(!record8.projectId || record8.projectId === pid, "上游项目与本次不一致");
    ensure(match(db, x.project) === pid, "项目名不一致");
    registry(db, pid);
    record8.projectId = pid;
  }
  ensure(record8.title === title2, "请沿用受理标题");
  if (ref) {
    ensure(
      typeof ref === "string" && /^msg_[\p{L}\p{N}_-]+$/u.test(ref) && record8.parentChat !== chat,
      "需要原始协调消息 ID"
    );
    ensure(!record8.requestRef || ref === record8.requestRef, "原消息不一致");
  } else {
    ensure(record8.parentChat === chat, "该需求应在单独的接收会话中受理");
  }
  ensure(
    !intakes(db).some(
      (r) => r.intakeId !== id && (r.coordinatorChat === chat || ref && r.requestRef === ref)
    ),
    "另有受理记录，先查 routes"
  );
  ensure(!record8.coordinatorChat || record8.coordinatorChat === chat, "已由其他会话接手");
  if (record8.coordinatorChat && !x.existing) return { duplicate: true, check: record8 };
  record8.coordinatorChat = chat;
  if (ref) record8.requestRef = ref;
  update(db, record8);
  return record8;
}
function transfer2(db, me, live, x, card2) {
  const item = int(x.item), chat = me.id, data = readTasks(db);
  const ticket2 = data.find((t) => t.item === item);
  const old = ticket2?.coordinatorChat;
  if (!ticket2 || !old || old !== x.previous || live.has(old) || x.stopped !== true || me.home)
    throw new ValueError("原协调者仍可用或未确认停止，请恢复原聊天");
  ensure(
    card2.number === nativeNumber(ticket2) && (!nativeOwner(ticket2) || nativeOwner(ticket2) === card2.owner?.botId) && card2.chat?.id === chat && card2.title === ticket2.title && ["in-progress", "waiting", "planned"].includes(itemStatus(card2.status)) && card2.version === x.nativeVersion,
    "原生卡归属未转移或版本不符，禁止新建替代卡或冒领"
  );
  ensure(
    ticket2.rev === x.rev && ticket2.run === x.run && x.runVerified === true && !CLOSED.has(ticket2.stage) && !get2(db, "entry:" + chat),
    "Run、协调权或版本不符"
  );
  ensure(!data.some((t) => chat === t.coordinatorChat || t.usedChats?.includes(chat)), "需空闲独立会话");
  ticket2.coordinatorHistory = [...ticket2.coordinatorHistory ?? [], old];
  if (ticket2.entryChat === old) ticket2.entryChat = chat;
  ticket2.coordinatorChat = chat;
  ticket2.rev++;
  ticket2.updated = now();
  db.run("UPDATE tickets SET data=? WHERE id=?", dump(ticket2), item);
  db.run(
    "INSERT INTO events VALUES(?,?,?,?)",
    val(x, "event"),
    item,
    now(),
    dump({ op: "transfer", previous: old, chat })
  );
  import_native(db, { botId: card2.owner?.botId, items: [card2] });
  return { item, rev: ticket2.rev, review: "核对原 Run、在途和检查点后继续" };
}

// node_modules/zod/v4/core/util.js
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
var Cached = class {
  constructor(getter) {
    this._getter = getter;
    this._value = void 0;
  }
  get value() {
    const getter = this._getter;
    if (getter !== void 0) {
      this._value = getter();
      this._getter = void 0;
    }
    return this._value;
  }
};
function cached(getter) {
  return new Cached(getter);
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source2) {
  const start3 = source2.startsWith("^") ? 1 : 0;
  const end = source2.endsWith("$") ? source2.length - 1 : source2.length;
  return source2.slice(start3, end);
}
function assignProp(target2, prop, value) {
  Object.defineProperty(target2, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function escapeRegex(str2) {
  return str2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path2, issues) {
  return issues.map((iss) => {
    var _a2;
    (_a2 = iss).path ?? (_a2.path = []);
    iss.path.unshift(path2);
    return iss;
  });
}
function unwrapMessage(message3) {
  return typeof message3 === "string" ? message3 : message3?.message;
}
function sizeCaps(defChecks) {
  const caps = [];
  for (const ch of defChecks ?? []) {
    const d = ch._zod.def;
    if (!/_(length|size)$|_equals$/.test(d.check))
      break;
    const max = d.maximum ?? d.length ?? d.size;
    if (max >= 0)
      caps.push([max, ch]);
  }
  return caps;
}
function attachSchema(issues, start3, inst) {
  var _a2;
  for (let i = start3; i < issues.length; i++) {
    (_a2 = issues[i]).schema ?? (_a2.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config3) {
  var _a2;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a2 = iss).schema ?? (_a2.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0;
  const message3 = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config3.customError?.(iss)) ?? unwrapMessage(config3.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message3;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str2) {
  const units = str2.length;
  if (!highSurrogate.test(str2))
    return units;
  let count2 = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str2.charCodeAt(i) & 64512) === 55296 && (str2.charCodeAt(i + 1) & 64512) === 56320) {
      count2--;
      i++;
    }
  }
  return count2;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function members(proto, table2) {
  for (const key9 in table2) {
    const desc = Object.getOwnPropertyDescriptor(table2, key9);
    if (desc.get)
      Object.defineProperty(proto, key9, { ...desc, enumerable: false });
    else
      defineBound(proto, key9, desc.value);
  }
}
function own(inst, key9, value, enumerable = true) {
  Object.defineProperty(inst, key9, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key9, value) {
  return own(inst, key9, value, false);
}
function defineBound(proto, key9, fn) {
  Object.defineProperty(proto, key9, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key9, fn.bind(this));
    },
    set(value) {
      own(this, key9, value);
    }
  });
}
function claim2(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? void 0 : proto;
}
var installing;
var broke = false;
var breaker = {
  configurable: true,
  get() {
    broke = true;
    return void 0;
  }
};
function defineLazyInternal(inst, key9, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key9 in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key9, {
    configurable: true,
    get() {
      Object.defineProperty(this, key9, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key9];
        else
          Object.defineProperty(this, key9, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key9];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key9, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key9, make, enumerable) {
  const proto = claim2(inst, key9);
  if (!proto)
    return;
  Object.defineProperty(proto, key9, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key9, desc);
      desc.value = make(this);
      Object.defineProperty(this, key9, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key9, { configurable: true, writable: true, enumerable, value });
    }
  });
}

// node_modules/zod/v4/core/core.js
var _a;
var _zodDesc = { value: void 0, enumerable: false };
var _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved = E.stackTraceLimit;
    if (typeof saved === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition();
      }
      try {
        return new Definition();
      } finally {
        E.stackTraceLimit = saved;
      }
    }
  }
  return new Definition();
}
// @__NO_SIDE_EFFECTS__
function $constructor(name, initializer2, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = /* @__PURE__ */ new Set();
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && /* @__PURE__ */ new WeakSet();
  function init2(inst, def) {
    if (!inst._zod) {
      _zodDesc.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc);
      } finally {
        _zodDesc.value = void 0;
      }
    } else if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer2(inst, def);
    if (initialized) {
      const own2 = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own2;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target2 = up ?? own2;
      if (!initialized.has(target2)) {
        initialized.add(target2);
        members(target2, protoMembers);
      }
    }
    const proto2 = _.prototype;
    for (const k in proto2) {
      if (!Object.prototype.hasOwnProperty.call(proto2, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto2[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init2(inst, def);
    const deferred = inst._zod.deferred;
    if (deferred) {
      for (const fn of deferred) {
        fn();
      }
      inst._zod.deferred = void 0;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init2 });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $ZodAsyncError = class extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
};
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config2(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}

// node_modules/zod/v4/core/errors.js
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
var _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
var _issuesDesc = { value: void 0, enumerable: false };
var _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _issuesDesc.value = void 0;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, void 0, {
  Parent: Error
});

// node_modules/zod/v4/core/parse.js
var _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result3 = schema._zod.run({ value, issues: [] }, ctx);
    if (result3 instanceof Promise) {
      throw new $ZodAsyncError();
    }
    if (result3.issues.length) {
      const e = new (_params?.Err ?? _Err)(result3.issues.map((iss) => finalizeIssue(iss, ctx, config2())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result3.value;
  };
  return fn;
};
var parse3 = /* @__PURE__ */ _parse($ZodRealError);
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result3 = schema._zod.run({ value, issues: [] }, ctx);
    if (result3 instanceof Promise)
      result3 = await result3;
    if (result3.issues.length) {
      const e = new (params?.Err ?? _Err)(result3.issues.map((iss) => finalizeIssue(iss, ctx, config2())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result3.value;
  };
  return fn;
};
var parseAsync = /* @__PURE__ */ _parseAsync($ZodRealError);
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result3 = schema._zod.run({ value, issues: [] }, ctx);
  if (result3 instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result3.issues.length ? failure(_Err, result3.issues, ctx) : { success: true, data: result3.value };
};
var safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
function failure(Err, issues, ctx) {
  let error;
  return {
    success: false,
    get error() {
      if (!error) {
        error = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config2())));
        issues = void 0;
        ctx = void 0;
      }
      return error;
    },
    set error(e) {
      error = e;
      issues = void 0;
      ctx = void 0;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result3 = schema._zod.run({ value, issues: [] }, ctx);
  if (result3 instanceof Promise)
    result3 = await result3;
  return result3.issues.length ? failure(_Err, result3.issues, ctx) : { success: true, data: result3.value };
};
var safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);

// node_modules/zod/v4/core/regexes.js
var anyString = /^[\s\S]{0,}$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;

// node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a2;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a2 = inst._zod).onattach ?? (_a2.onattach = []);
});
var _whenHasLength = (payload2) => {
  const val2 = payload2.value;
  return !nullish(val2) && val2.length !== void 0;
};
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin2 = numericOriginMap[typeof def.value];
  inst._zod.check = (payload2) => {
    if (def.inclusive ? payload2.value >= def.value : payload2.value > def.value) {
      return;
    }
    payload2.issues.push({
      origin: numericOriginMap[typeof payload2.value] ?? origin2,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload2.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin2 = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload2) => {
    const input = payload2.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload2.issues.push({
          expected: origin2,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload2.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin: origin2,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload2.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin: origin2,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload2.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload2.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a2;
  $ZodCheck.init(inst, def);
  (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
  inst._zod.check = (payload2) => {
    const input = payload2.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin2 = getLengthableOrigin(input);
    payload2.issues.push({
      origin: origin2,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});

// node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 6,
  patch: 7
};

// node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a2;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload2, checks2, ctx) => {
      if (payload2.memo)
        return payload2;
      let isAborted = aborted(payload2);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload2))
            continue;
          const shouldRun = ch._zod.def.when(payload2);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload2.issues.length;
        const _ = ch._zod.check(payload2);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload2.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload2.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload2, currLen);
          });
        } else {
          const nextLen = payload2.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload2.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload2, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload2;
        });
      }
      return payload2;
    };
    const handleCanaryResult = (canary, payload2, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload2, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload2, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload2, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload2.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload2, ctx);
          });
        }
        return handleCanaryResult(canary, payload2, ctx);
      }
      const result3 = inst._zod.parse(payload2, ctx);
      if (result3 instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result3.then((result4) => runChecks(result4, checks, ctx));
      }
      return runChecks(result3, checks, ctx);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config2())) } : { value: r.value };
async function validateAsync(inst, value) {
  const ctx = { async: true };
  return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
}
function standardProps(inst) {
  return {
    validate: (value) => {
      const ctx = { async: false };
      try {
        const r = inst._zod.run({ value, issues: [] }, ctx);
        if (!(r instanceof Promise))
          return toStandardResult(r, ctx);
      } catch (_) {
      }
      return validateAsync(inst, value);
    },
    vendor: "zod",
    version: 1
  };
}
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = def.pattern ?? anyString;
  inst._zod.parse = (payload2, _) => {
    if (def.coerce)
      try {
        payload2.value = String(payload2.value);
      } catch (_2) {
      }
    if (typeof payload2.value === "string")
      return payload2;
    payload2.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload2.value,
      inst
    });
    return payload2;
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload2, _ctx) => {
    if (def.coerce)
      try {
        payload2.value = Number(payload2.value);
      } catch (_) {
      }
    const input = payload2.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload2;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
    payload2.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload2;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload2, _ctx) => {
    if (def.coerce)
      try {
        payload2.value = Boolean(payload2.value);
      } catch (_) {
      }
    const input = payload2.value;
    if (typeof input === "boolean")
      return payload2;
    payload2.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload2;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload2) => payload2;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload2, _ctx) => {
    payload2.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload2.value,
      inst
    });
    return payload2;
  };
});
function capSize(inst, size) {
  const caps = sizeCaps(inst._zod.def.checks);
  if (!caps.length)
    return;
  const cap = Math.min(...caps.map((c) => c[0]));
  const parse4 = inst._zod.parse;
  inst._zod.parse = (payload2, ctx) => {
    const n = size(payload2.value);
    if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
      for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
        if (n > max && ch._zod.def.when(payload2)) {
          const start3 = payload2.issues.length;
          ch._zod.check(payload2);
          payload2.issues[start3].continue = false;
          attachSchema(payload2.issues, start3, inst);
          return payload2;
        }
      }
    }
    return parse4(payload2, ctx);
  };
}
var arraySize = (input) => Array.isArray(input) ? input.length : -1;
function handleArrayResult(result3, final, index) {
  if (result3.issues.length) {
    final.issues.push(...prefixIssues(index, result3.issues));
  }
  final.value[index] = result3.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload2, ctx) => {
    const input = payload2.value;
    if (!Array.isArray(input)) {
      payload2.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload2;
    }
    payload2.value = memo ? memo.alloc(inst, payload2, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    const abortEarly = ctx?.abortEarly;
    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      const result3 = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result3 instanceof Promise) {
        proms.push(result3.then((result4) => handleArrayResult(result4, payload2, i)));
      } else {
        handleArrayResult(result3, payload2, i);
        if (abortEarly && result3.issues.length !== 0 && aborted(result3))
          break;
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload2);
    }
    return payload2;
  };
  capSize(inst, arraySize);
});
function handlePropertyResult(result3, final, key9, input, optin, optout) {
  const isPresent = key9 in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result3.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key9, result3.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result3.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key9]
      });
    }
    return;
  }
  if (result3.value === void 0) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key9] = void 0;
    }
  } else {
    final.value[key9] = result3.value;
  }
}
var NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload2, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key9 in input) {
    if (abortEarly && payload2.issues.length !== seen) {
      if (aborted(payload2, seen))
        break;
      seen = payload2.issues.length;
    }
    if (keySet.has(key9))
      continue;
    if (key9 === "__proto__") {
      if (t === "never")
        unrecognized.push(key9);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key9);
      continue;
    }
    const r = _catchall.run({ value: input[key9], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload2, key9, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload2, key9, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload2.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
      continue: true
    });
  }
  if (!proms.length)
    return payload2;
  return Promise.all(proms).then(() => {
    return payload2;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  const sh = desc?.get ? desc.get.raw : def.shape ?? {};
  if (sh) {
    const get3 = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get3.raw = newSh;
      return newSh;
    };
    get3.raw = sh;
    Object.defineProperty(def, "shape", { get: get3 });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key9 in shape) {
      const field3 = shape[key9]._zod;
      if (field3.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key9)) {
          assignProp(propValues, key9, /* @__PURE__ */ new Set());
        }
        for (const v of field3.values)
          propValues[key9].add(v);
        if (field3.optin !== void 0)
          propValues[key9].add(void 0);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload2, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload2.value;
    if (!isObject2(input)) {
      payload2.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload2;
    }
    payload2.value = memo ? memo.alloc(inst, payload2, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload2.issues.length;
    for (const key9 of value.allKeys) {
      if (abortEarly && payload2.issues.length !== seen) {
        if (aborted(payload2, seen))
          break;
        seen = payload2.issues.length;
      }
      if (key9 === "__proto__")
        continue;
      const el = shape[key9];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key9], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload2, key9, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload2, key9, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload2) : payload2;
    }
    return handleCatchall(proms, input, payload2, ctx, _normalized.value, inst, abortEarly === true);
  };
});
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload2, ctx) => {
    const input = payload2.value;
    if (!isPlainObject(input)) {
      payload2.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload2;
    }
    const proms = [];
    const values2 = def.keyType._zod.values;
    if (values2 && !def.partial) {
      payload2.value = memo ? memo.alloc(inst, payload2, {}, ctx) : {};
      const recordKeys = /* @__PURE__ */ new Set();
      for (const key9 of values2) {
        if (typeof key9 === "string" || typeof key9 === "number" || typeof key9 === "symbol") {
          recordKeys.add(typeof key9 === "number" ? key9.toString() : key9);
          if (key9 === "__proto__")
            continue;
          const keyResult = def.keyType._zod.run({ value: key9, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload2.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config2())),
              input: key9,
              path: [key9],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          if (outKey === "__proto__")
            continue;
          const result3 = def.valueType._zod.run({ value: input[key9], issues: [] }, ctx);
          if (result3 instanceof Promise) {
            proms.push(result3.then((result4) => {
              if (result4.issues.length) {
                payload2.issues.push(...prefixIssues(key9, result4.issues));
              }
              payload2.value[outKey] = result4.value;
            }));
          } else {
            if (result3.issues.length) {
              payload2.issues.push(...prefixIssues(key9, result3.issues));
            }
            payload2.value[outKey] = result3.value;
          }
        }
      }
      let unrecognized;
      for (const key9 in input) {
        if (!recordKeys.has(key9)) {
          if (def.mode === "loose") {
            if (key9 === "__proto__")
              continue;
            payload2.value[key9] = input[key9];
          } else {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key9);
          }
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload2.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    } else {
      payload2.value = memo ? memo.alloc(inst, payload2, {}, ctx) : {};
      let unrecognized;
      for (const key9 of Reflect.ownKeys(input)) {
        if (key9 === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key9))
          continue;
        let keyResult = def.keyType._zod.run({ value: key9, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key9 === "string" && number.test(key9) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key9), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload2.value[key9] = input[key9];
          } else if (values2) {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key9);
          } else {
            payload2.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config2())),
              input: key9,
              path: [key9],
              inst
            });
          }
          continue;
        }
        const outKey = keyResult.value;
        if (outKey === "__proto__")
          continue;
        const result3 = def.valueType._zod.run({ value: input[key9], issues: [] }, ctx);
        if (result3 instanceof Promise) {
          proms.push(result3.then((result4) => {
            if (result4.issues.length) {
              payload2.issues.push(...prefixIssues(key9, result4.issues));
            }
            payload2.value[outKey] = result4.value;
          }));
        } else {
          if (result3.issues.length) {
            payload2.issues.push(...prefixIssues(key9, result3.issues));
          }
          payload2.value[outKey] = result3.value;
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload2.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload2);
    }
    return payload2;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values2 = new Set(def.values);
  inst._zod.values = values2;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload2, _ctx) => {
    const input = payload2.value;
    if (values2.has(input)) {
      return payload2;
    }
    payload2.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload2;
  };
});
function handleOptionalResult(payload2, result3) {
  payload2.value = result3.issues.length ? void 0 : result3.value;
  return payload2;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values2 = zod.def.innerType._zod.values;
    return values2 ? /* @__PURE__ */ new Set([...values2, void 0]) : void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload2, ctx) => {
    if (payload2.value === void 0) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload2;
      const result3 = def.innerType._zod.run({ value: payload2.value, issues: [] }, ctx);
      if (result3 instanceof Promise)
        return result3.then((result4) => handleOptionalResult(payload2, result4));
      return handleOptionalResult(payload2, result3);
    }
    return def.innerType._zod.run(payload2, ctx);
  };
});

// node_modules/zod/v4/core/api.js
function snapshotChecks(def) {
  if (def.checks)
    def.checks = [...def.checks];
  return def;
}
// @__NO_SIDE_EFFECTS__
function _string(Class, params) {
  return new Class(snapshotChecks({ type: "string", ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _int(Class, params) {
  return new Class({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _boolean(Class, params) {
  return new Class({
    type: "boolean",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _unknown(Class) {
  return new Class({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function _never(Class, params) {
  return new Class({
    type: "never",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _positive(params) {
  return /* @__PURE__ */ _gt(0, params);
}
// @__NO_SIDE_EFFECTS__
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}

// node_modules/zod/v4/mini/schemas.js
var ZodMiniType = /* @__PURE__ */ $constructor("ZodMiniType", (inst, def) => {
  if (!inst._zod)
    throw new Error("Uninitialized schema in ZodMiniType.");
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
}, {
  // `with` is an alias for `check`: the same function object, not a wrapper.
  get with() {
    return this.check;
  },
  set with(value) {
    own(this, "with", value);
  },
  parse(data, params) {
    return parse3(this, data, params, { callee: this.parse });
  },
  parseAsync(data, params) {
    return parseAsync(this, data, params, { callee: this.parseAsync });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  check(...checks) {
    const def = this.def;
    return this.clone({
      ...def,
      checks: [
        ...def.checks ?? [],
        ...checks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }, { parent: true });
  },
  clone(_def, params) {
    return clone(this, _def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta2) {
    reg.add(this, meta2);
    return this;
  },
  apply(fn, ...args) {
    return args.length === 0 ? fn(this) : fn(this, ...args);
  }
});
var ZodMiniString = /* @__PURE__ */ $constructor("ZodMiniString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function string2(params) {
  return _string(ZodMiniString, params);
}
var ZodMiniNumber = /* @__PURE__ */ $constructor("ZodMiniNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodMiniType.init(inst, def);
});
var ZodMiniNumberFormat = /* @__PURE__ */ $constructor("ZodMiniNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodMiniNumber.init(inst, def);
});
function int2(params) {
  return _int(ZodMiniNumberFormat, params);
}
var ZodMiniBoolean = /* @__PURE__ */ $constructor("ZodMiniBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function boolean2(params) {
  return _boolean(ZodMiniBoolean, params);
}
var ZodMiniUnknown = /* @__PURE__ */ $constructor("ZodMiniUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function unknown() {
  return _unknown(ZodMiniUnknown);
}
var ZodMiniNever = /* @__PURE__ */ $constructor("ZodMiniNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function never(params) {
  return _never(ZodMiniNever, params);
}
var ZodMiniArray = /* @__PURE__ */ $constructor("ZodMiniArray", (inst, def) => {
  $ZodArray.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function array(element, params) {
  return new ZodMiniArray({
    type: "array",
    element,
    ...normalizeParams(params)
  });
}
var ZodMiniObject = /* @__PURE__ */ $constructor("ZodMiniObject", (inst, def) => {
  $ZodObject.init(inst, def);
  ZodMiniType.init(inst, def);
  installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
});
// @__NO_SIDE_EFFECTS__
function strictObject(shape, params) {
  return new ZodMiniObject({
    type: "object",
    shape,
    catchall: /* @__PURE__ */ never(),
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function looseObject(shape, params) {
  return new ZodMiniObject({
    type: "object",
    shape,
    catchall: /* @__PURE__ */ unknown(),
    ...normalizeParams(params)
  });
}
var ZodMiniRecord = /* @__PURE__ */ $constructor("ZodMiniRecord", (inst, def) => {
  $ZodRecord.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function record2(keyType, valueType, params) {
  if (!valueType || !valueType._zod) {
    return new ZodMiniRecord({
      type: "record",
      keyType: /* @__PURE__ */ string2(),
      valueType: keyType,
      ...normalizeParams(valueType)
    });
  }
  return new ZodMiniRecord({
    type: "record",
    keyType,
    valueType,
    ...normalizeParams(params)
  });
}
var ZodMiniLiteral = /* @__PURE__ */ $constructor("ZodMiniLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function literal(value, params) {
  return new ZodMiniLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...normalizeParams(params)
  });
}
var ZodMiniOptional = /* @__PURE__ */ $constructor("ZodMiniOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function optional(innerType) {
  return new ZodMiniOptional({
    type: "optional",
    innerType
  });
}

// scheduler/code-review.ts
var text3 = string2().check(_minLength(1));
var finding = strictObject({
  id: text3,
  level: literal(["P0", "P1", "P2", "P3"]),
  file: text3,
  line: int2().check(_positive()),
  problem: text3,
  suggestion: text3,
  evidence: text3
});
var report2 = strictObject({
  candidate: text3,
  head: text3,
  base: text3,
  evidence: text3,
  findings: array(finding),
  resolved: optional(array(strictObject({ id: text3, evidence: text3 })))
});
function firstCheck(t) {
  const flow = t.workflow;
  if (!flow || t.stage !== "test" || t.codeReview?.status !== "pending" || t.testRef || t.tester !== QA)
    return;
  const next2 = (role2) => flow.stages.findIndex(
    (group, i) => i >= flow.current && group.some((node, k) => node.role === role2 && (i !== flow.current || !flow.completed.includes(k)))
  );
  const review4 = next2(REVIEWER), qa4 = next2(QA);
  if (review4 < 0 || qa4 < 0 || review4 === qa4) return;
  return review4 < qa4 ? REVIEWER : QA;
}
function risk(t) {
  if (t.codeReviewRequired) return "负责人明确要求";
  if (t.codeReview?.required) return "候选变化后复审";
  if (t.workflow?.stages.some((group) => group.some((node) => node.kind !== 1 && node.role === REVIEWER)))
    return "已发布流程指定代码审查";
  if (t.strategy?.exposure === "high" || ["L", "XL"].includes(t.review?.size ?? "")) return "高风险或较大需求";
  if (Object.keys(t.developers ?? {}).filter((k) => ENGINEERS.has(k)).length > 1) return "跨岗开发";
  if (t.reviewRisk || nonempty(t.regressions) || nonempty(t.jointReasons)) return "公共逻辑或关联变更";
  if (t.strategy?.materials?.contract || t.strategy?.materials?.sql || Object.values(t.cases ?? {}).some((c) => c.via === "data"))
    return "契约或数据变更";
  return "";
}
function distinctBot(team2) {
  const bots = team2?.bots;
  const bot = bots?.[REVIEWER];
  if (!bot?.id || !bot.name) return false;
  return !Object.entries(bots ?? {}).some(
    ([role2, b]) => role2 !== REVIEWER && (b.id === bot.id || b.name === bot.name)
  );
}
function requireReviewBinding(team2, policy3 = "risk", task) {
  if (task.mode === "report" || !["delivery", "amend"].includes(task.workType ?? "delivery")) return;
  if (task.codeReviewRequired)
    ensure(policy3 !== "off" && distinctBot(team2), "已要求代码审查，请先启用并绑定独立代码审查工程师");
  ensure(
    policy3 !== "all" || distinctBot(team2),
    "项目要求全部代码审查，请先为团队发布独立代码审查工程师绑定，再受理交付"
  );
}
function independent(t) {
  return !!t.coordinatorChat && distinctBot(t.teamScope);
}
function freezeReview(t, policy3 = "risk") {
  const prior = t.codeReview;
  const w = t.workspace;
  const start3 = t.batchBase ?? w?.base;
  if (t.mode !== "delivery" || w?.mode !== "write" || !start3 || t.verification?.kind === "design" || start3 === w.head && !prior?.required) {
    delete t.codeReview;
    return;
  }
  ensure(["risk", "off", "all"].includes(policy3), "代码审查设置须为 off、risk 或 all");
  const bound2 = independent(t);
  const requiredByLead = t.codeReviewRequired || policy3 === "all";
  ensure(!requiredByLead || policy3 !== "off" && bound2, "已要求代码审查，请先启用并绑定独立代码审查工程师");
  const trigger = policy3 === "all" ? "项目要求全部审查" : risk(t);
  const required3 = policy3 !== "off" && !!trigger && bound2;
  if (required3 && !prior?.required && w.path && !git(w.path, "diff", "--name-only", "--no-renames", "-z", start3, w.head, "--")) {
    delete t.codeReview;
    return;
  }
  const reason = policy3 === "off" ? "项目已关闭代码审查" : !bound2 ? "未绑定独立代码审查工程师" : trigger || "未命中审查条件";
  const previous = prior?.required ? prior : void 0;
  const recheck = previous?.status === "passed" ? [] : previous?.findings?.filter((f) => f.level !== "P3") ?? previous?.recheck;
  if (previous?.ref && previous.head === w.head && recheck?.length)
    throw new ValueError("上轮审查问题尚无新提交，请修复后再冻结候选");
  const base = previous?.ref && previous.head !== w.head ? previous.head : previous?.base ?? start3;
  t.codeReview = {
    version: t.version,
    candidate: t.candidate,
    head: w.head,
    base,
    policy: policy3,
    required: required3,
    reason,
    status: required3 ? "pending" : "skipped",
    ...recheck?.length ? { recheck } : {}
  };
  if (required3) {
    const first = firstCheck(t);
    t.next = first ? "按流程先派" + first : t.testRef ? "派独立代码审查，保留当前实测证据" : "同一候选并行派独立验收和代码审查";
  }
}
function current(t) {
  const r = t.codeReview;
  if (!r?.required || !independent(t) || r.version !== t.version || r.candidate !== t.candidate || r.head !== t.workspace?.head || r.head !== t.build?.head || r.candidate !== t.build?.candidate || r.version !== t.build?.version)
    throw new ValueError("缺少本轮已冻结候选及独立代码审查绑定");
  return r;
}
function requireReview(t) {
  if (!t.codeReview?.required) return;
  const r = current(t);
  ensure(
    r.status === "passed" && r.ref && r.evidence && r.ref !== t.testRef,
    "代码审查未通过，先核实当前候选的独立审查回执及阻断项"
  );
}
function reserveReview(t, x, resources) {
  const r = current(t);
  ensure(t.stage === "test" && r.status === "pending", "仅待审候选可派代码审查工程师");
  ensure(
    !x.parentRef && !x.jointCheck && !x.restartFor && !x.accountPool && !x.environmentMode && !x.dataMode && !x.buildTool && !x.system && !x.sharedLogic && resources.every((k) => k.startsWith("slot:")) && (!x.scope || x.scope.length === t.criteria.length),
    "代码审查只读完整候选差异，仅使用执行名额"
  );
}
function submitReview(t, x, actor) {
  const r = current(t);
  const j = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : void 0;
  if (!actor || actor === t.coordinatorChat || !j?.ref || j.ref !== x.ref || j.chat !== actor || t.chats?.[REVIEWER] !== actor || j.role !== REVIEWER || j.parentRef || Object.entries(t.chats).some(([role2, chat]) => role2 !== REVIEWER && chat === actor))
    throw new ValueError("仅本次在途独立审查岗原会话可提交");
  ensure(t.stage === "test" && r.status === "pending" && !j.reviewReport, "仅可提交一次当前候选审查回执");
  const parsed = safeParse(report2, x.report);
  if (!parsed.success)
    throw new ValueError(
      "审查传 candidate、head、base、evidence 和 findings，逐项填写 id、level、file、line、problem、suggestion、evidence"
    );
  const data = parsed.data;
  ensure(
    data.candidate === r.candidate && data.head === r.head && data.base === r.base,
    "审查差异与冻结候选不符"
  );
  safeText(data.evidence, 1e3);
  const path2 = t.workspace?.path;
  if (!path2) throw new ValueError("缺少审查工作区");
  const files = new Set(
    git(path2, "diff", "--name-only", "--no-renames", "-z", r.base, r.head, "--").split("\0").filter(Boolean)
  );
  const prior = new Map(r.recheck?.map((f) => [f.id, f]));
  const seen = /* @__PURE__ */ new Set();
  for (const f of data.findings) {
    const id = safeText(f.id, 80);
    ensure(id === f.id && !seen.has(id), "审查问题编号须稳定且唯一");
    seen.add(id);
    const old = prior.get(id);
    ensure(
      !old || !["P0", "P1"].includes(old.level) || ["P0", "P1"].includes(f.level),
      "未解决的阻断项须沿用 P0 或 P1，修复后用 resolved 给出证据"
    );
    ensure(files.has(f.file) || prior.get(id)?.file === f.file, "问题文件不属于本轮差异或复审范围");
    for (const value of [f.file, f.problem, f.suggestion, f.evidence]) safeText(value, 500);
  }
  for (const f of data.resolved ?? []) {
    ensure(prior.has(f.id) && !seen.has(f.id), "只可核销上轮未解决的问题，编号不得重复");
    ensure(files.size > 0 && r.head !== r.base, "没有代码差异，不能核销上轮问题");
    safeText(f.evidence, 500);
    seen.add(f.id);
  }
  ensure(
    [...prior.keys()].every((id) => seen.has(id)),
    "复审须逐项保留原编号或在 resolved 给出修复证据"
  );
  j.reviewReport = data;
}
function finishReview(t, j) {
  const r = current(t);
  const data = j.reviewReport;
  if (!data || j.role !== REVIEWER || t.stage !== "test" || r.status !== "pending" || data.head !== r.head || data.candidate !== r.candidate || data.base !== r.base || !j.ref || !j.chat || j.chat !== t.chats?.[REVIEWER])
    throw new ValueError("代码审查尚无本轮原岗登记的有效回执");
  r.ref = j.ref;
  if (j.flowRevision && j.flowStage !== void 0) {
    r.flowRevision = j.flowRevision;
    r.flowStage = j.flowStage;
  }
  r.evidence = data.evidence;
  if (data.resolved?.length) r.resolved = data.resolved;
  r.findings = data.findings.map((f) => {
    const old = r.recheck?.find((o) => o.id === f.id);
    return { ...f, rechecks: old ? old.rechecks + 1 : 0 };
  });
  delete r.recheck;
  r.status = r.findings.some((f) => f.level === "P0" || f.level === "P1") ? "blocked" : r.findings.some((f) => f.level === "P2") ? "decision" : "passed";
}
function decideReview(t, x) {
  const r = current(t);
  ensure(
    t.stage === "test" && x.candidate === r.candidate && x.reviewed === true && r.ref && !r.decision && (r.status === "blocked" || r.status === "decision"),
    "请核实当前候选待处理的审查意见"
  );
  const note = safeText(x.note, 500);
  if (x.decision === "accept") {
    ensure(r.status === "decision", "P0、P1 必须修复并重新审查");
    r.status = "passed";
    r.decision = { choice: "accept", note };
    return null;
  }
  const owner2 = x.owner;
  if (x.decision !== "fix" || !owner2 || !ENGINEERS.has(owner2))
    throw new ValueError("返工须传 decision=fix 并指定前端或后端主修岗位");
  const blockers = (r.findings ?? []).filter((f) => f.level !== "P3");
  r.decision = { choice: "fix", note };
  r.status = "blocked";
  const cause = "代码审查 · " + blockers.map((f) => f.id).join("、");
  t.repair = {
    tester: t.tester ?? QA,
    owner: owner2,
    failed: [...t.criteria],
    defects: [],
    baseline: t.candidate,
    cause,
    reviewRef: r.ref
  };
  t.evidence = note;
  if (t.verification && t.verification.role !== owner2) delete t.verification;
  if (t.rounds >= 3) {
    t.stage = "decision";
    t.previous = "escalate";
    t.owner = "研发总负责人";
    t.next = "已达返工上限，按原流程审批新方案";
  } else if (blockers.some((f) => f.rechecks >= 2)) {
    t.stage = "escalate";
    t.owner = "研发总负责人";
    t.next = "同一审查问题两轮修复未消除，负责人核实证据后裁决新方案";
  } else {
    t.rounds++;
    t.stage = "fix";
    t.owner = owner2;
    t.next = note;
  }
  return null;
}

// host/orchestration-reply.ts
function record3(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function payload(value) {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return void 0;
    }
  }
  return value;
}
function noAnswerNotice(m, ref, bot) {
  if (m.type !== "status" || m.thread_id !== ref || m.reply_to != null && m.reply_to !== ref) return false;
  if (m.body !== bot + " ended its turn without answering your question, so do it yourself or tell your owner that " + bot + " couldn't take it.")
    return false;
  if (m.payload == null || m.payload === "") return true;
  const data = payload(m.payload);
  return record3(data) && data.botRequestNotice === ref && Object.keys(data).every(
    (k) => k === "botRequestNotice" || k === "aboutRequest" && data.aboutRequest === ref
  );
}
function botAnswer(raw, question2) {
  const value = payload(raw);
  if (!record3(value) || Object.hasOwn(value, "botRequestNotice") || value.requestId !== question2 || value.aboutRequest != null && value.aboutRequest !== question2)
    return false;
  const answer2 = value.botAnswer;
  return record3(answer2) && typeof answer2.from === "string" && !!answer2.from.trim() && typeof answer2.answers === "string" && !!answer2.answers.trim();
}
function matchesReply(m, mail2, run2, question2, from, to) {
  if (!run2 || !question2 || !from || !to || !m.id || m.id === question2 || m.thread_id !== question2 || m.run_id !== run2 || m.from_handle !== "orca_session_id:" + from || m.reply_to != null && m.reply_to !== question2)
    return false;
  const coordinator = "orca_session_id:" + to;
  if (m.type === "answer" || m.type === "reply") return m.to_handle === coordinator;
  if (m.type !== "status" || m.to_handle !== "run:" + run2 && m.to_handle !== coordinator || typeof m.body !== "string" || !m.body.trim() || !botAnswer(m.payload, question2))
    return false;
  const originals = mail2.filter((v) => v.id === question2);
  return originals.length === 0 || originals.length === 1 && originals[0].type === "question" && originals[0].run_id === run2 && originals[0].from_handle === coordinator && originals[0].to_handle === m.from_handle;
}

// scheduler/first-task.ts
var import_node_util3 = require("node:util");

// engine/first-task.ts
var firstTaskKey = "podweft:first-task";
var firstKey = (team2) => firstTaskKey + ":" + team2;
var firstJob = "first-handoff";

// scheduler/first-task.ts
function reservation(db, id, scope2) {
  if (!id) return;
  const request2 = (scope2 && get2(db, firstKey(scope2.team))) ?? get2(db, firstTaskKey);
  if (request2?.intakeId !== id || !request2.spec) return;
  ensure(
    scope2?.team === request2.team && scope2.revision === request2.revision && scope2.bots[request2.role]?.id,
    "首次协作的团队绑定已变更，请核对原请求，勿重发"
  );
  return request2;
}
function checkFirstInput(db, input, scope2) {
  const first = reservation(db, input.intakeId, scope2);
  if (!first) return;
  const { existing: _existing, ...spec } = input;
  ensure((0, import_node_util3.isDeepStrictEqual)(first.spec, spec), "首次协作只使用原始只读请求，勿另建任务");
  return true;
}
function bindFirst(db, t) {
  const first = reservation(db, t.intakeId, t.teamScope);
  if (!first) return;
  const intake2 = get2(db, "intake:" + t.intakeId);
  ensure(
    t.coordinatorChat && intake2?.coordinatorChat === t.coordinatorChat && !t.requestRef && t.mode === "report" && t.strategy?.workType === "research" && !t.projectId && t.title === first.spec.title && t.project === first.spec.project && (0, import_node_util3.isDeepStrictEqual)(t.criteria, first.spec.criteria) && !t.independentRequired && !t.workflow && !t.review?.steps.length,
    "首次协作仅允许已确认的非项目只读任务"
  );
  t.firstHandoff = { role: first.role };
}
function checkFirstAction(t, x) {
  if (!t.firstHandoff) return;
  if (x.op === "release")
    ensure(x.ref && x.job === firstJob, "首次协作派工未确认，请先核实原消息并补 attach，勿重发");
  if (x.op === "reserve") {
    ensure(
      t.stage === "plan" && t.version === 1 && !t.attemptCount && x.job === firstJob && x.role === t.firstHandoff.role && !x.parentRef && !x.accountPool && !x.dataMode && !x.environmentMode && !x.buildTool && !x.system && !x.resources,
      "首次协作仅派给指定岗位一次，不使用项目或账号资源"
    );
  }
  ensure(!["build", "revise", "reopen"].includes(x.op), "首次协作不进入研发、变更或续办");
}
function firstReceipt(t, event2, messages) {
  const job = t.jobs[t.workflow?.business ? val(event2, "job") : firstJob];
  const id = val(event2, "receipt");
  const candidates3 = Array.isArray(messages) ? messages.filter((m2) => m2.id === id) : [];
  const m = candidates3[0];
  ensure(
    candidates3.length === 1 && messages && job?.chat && job.ref && t.run && t.coordinatorChat && matchesReply(m, messages, t.run, job.ref, job.chat, t.coordinatorChat) && (m.delivered_at || m.read === 1) && typeof m.body === "string" && m.body.trim(),
    "未核实原岗位本次派工的回复回执，请核对原消息，勿重发"
  );
  return id;
}
function completeFirst(t, x, receipt2) {
  if (!t.firstHandoff || !x.completed) return;
  ensure(
    t.stage === "plan" && t.version === 1 && t.attemptCount === 1 && x.job === firstJob && t.lastStep?.role === t.firstHandoff.role && t.lastStep.ref === x.ref && !nonempty(t.jobs) && !nonempty(t.checkStop) && !t.approval && x.reviewed === true && receipt2 && receipt2 === x.receipt,
    "首次协作须由原负责人核实本轮真实回执后再结单"
  );
  t.firstHandoff.receipt = x.receipt;
  t.evidence = val(x, "note", 500);
  t.stage = "done";
  t.next = "已核实首次协作回执";
}

// scheduler/workflow-guard.ts
var remaining = (flow) => flow.stages.slice(flow.current).flatMap((group, n) => group.filter((_, i) => n > 0 || !flow.completed.includes(i)));
function revisionRoles(flow) {
  return revisionTasks(flow).map((n) => n.role);
}
function requireWorkflow(t, event2) {
  const flow = t.workflow;
  if (!flow) return;
  const next2 = workflowNext(flow);
  if (!next2) throw new ValueError("流程快照无效，请核对本单流程");
  const { tasks, step: step2 } = next2;
  const finalLead = flow.current === flow.stages.length - 1 && tasks.length === 1 && tasks[0].role === LEAD;
  if (event2.op === "verdict" && event2.result === "PASS") {
    ensure(flow.current === flow.stages.length || finalLead, "流程未完成，不能通过 · " + step2);
  }
  if (event2.op === "candidate" && tasks.length && !finalLead) {
    ensure(
      tasks.some(isCheck) && tasks.every((n) => isCheck(n) || n.kind === 1),
      "流程未完成，暂不能提交候选 · " + step2
    );
  }
  if (event2.op !== "reserve") return;
  const role2 = val(event2, "role");
  if (flow.business) {
    if (flow.failure) {
      const authors = revisionRoles(flow);
      const revising = authors.includes(role2);
      const failed2 = [flow.failure, ...flow.otherFailures ?? []].map((f) => f.role);
      const active2 = [
        ...Object.values(t.jobs),
        ...Object.values(waits(t)),
        ...Object.values(t.checkStop ?? {})
      ];
      ensure(
        !(flow.policyPending && (revising || failed2.includes(role2))) && !active2.some(
          (job) => revising ? failed2.includes(job.role) : failed2.includes(role2) && authors.includes(job.role)
        ),
        "先核实在途派工和修订回执，再派修订或复审"
      );
    }
    ensure(
      !event2.restartFor && !event2.parentRef && !event2.jointCheck && (tasks.some((n) => n.kind === 0 && n.role === role2) || revisionRoles(flow).includes(role2)),
      "只能派给当前业务节点或原修订岗位"
    );
    return;
  }
  if (role2 === "Worker" && event2.parentRef || event2.restartFor || t.stage === "fix" || t.stage === "diagnose")
    return;
  const current4 = tasks.find((n) => n.role === role2);
  if (current4 && isCheck(current4)) ensure(t.stage === "test", "先冻结候选版本，再按流程验收或审查");
  if (flow.mode !== "strict") return;
  if (event2.jointCheck === true || revisionRoles(flow).includes(role2)) return;
  if (t.stage === "test" && (role2 === QA || role2 === REVIEWER) && !remaining(flow).some((n) => n.role === role2))
    return;
  ensure(
    current4 && current4.kind !== 1 && role2 !== LEAD,
    "严格流程仅可派当前未完成岗位 · " + (step2 || "已完成")
  );
}
function skipWorkflow(t, event2) {
  const flow = t.workflow;
  if (!flow || flow.current !== event2.workflowIndex || !["plan", "build"].includes(t.stage) || !t.run)
    throw new ValueError("请核对当前流程阶段");
  ensure(
    !pending(t) && ![
      t.approval,
      t.changeDraft,
      t.jobs,
      waits(t),
      t.checkStop,
      t.handoffs,
      t.recoveryLimit,
      t.workspaceWait,
      t.repair,
      flow.failure
    ].some(nonempty),
    "先核实审批、派工及失败记录"
  );
  const role2 = val(event2, "role"), reason = val(event2, "note", 500);
  const node = workflowNext(flow)?.tasks.find((n) => n.role === role2);
  if (!node || node.kind !== 0 || role2 === QA || role2 === REVIEWER || role2 === LEAD)
    throw new ValueError("只允许调整当前待执行的普通岗位");
  if (flow.mode === "strict") {
    return start(
      t,
      {
        note: "申请跳过流程节点「" + node.label + "」 · " + role2 + " · " + reason,
        artifact: node.work || node.label
      },
      "workflow",
      {
        workflowIndex: flow.current,
        workflowRevision: flow.revision,
        workflowSkip: { role: role2, reason }
      }
    );
  }
  omit2(flow, role2, reason);
  t.next = "已记录流程调整 · " + reason;
  return null;
}
function omit2(flow, role2, reason, request2) {
  const stage = flow.current, group = flow.stages[stage];
  const index = group?.findIndex((n, i) => n.role === role2 && !flow.completed.includes(i));
  ensure(index >= 0, "流程节点已变化");
  (flow.skipped ??= []).push({
    stage,
    role: role2,
    label: group[index].label,
    reason,
    ...request2 ? { request: request2 } : {}
  });
  finishNode(flow, index);
}
function restartWorkflow(flow) {
  flow.current = 0;
  flow.completed = [];
  delete flow.failure;
  delete flow.otherFailures;
  delete flow.policyPending;
  delete flow.skipped;
  recordStep(flow, { op: "plan" });
}

// scheduler/workflow-failure.ts
function checkBusinessResult(flow, job, event2) {
  if (flow?.business)
    ensure(
      event2.outcome === void 0 && event2.smokeStatus === void 0 && event2.results === void 0,
      "业务节点请用 result=PASS 或 FAIL，不能混用 outcome、smokeStatus 或 results"
    );
  if (event2.result === void 0) return;
  ensure(
    flow?.business && (event2.result === "PASS" || event2.result === "FAIL") && event2.completed === true && event2.confirmed === true && event2.reviewed === true && typeof event2.receipt === "string" && !!event2.receipt.trim(),
    "业务结论须有完整交付、核实标记和原岗位 receipt"
  );
  if (event2.result === "FAIL")
    ensure(
      flow && job && job.flowStage === flow.current && job.flowRevision === flow.revision && flow.stages[flow.current]?.some(
        (n, i) => n.kind === 0 && n.role === job.role && !flow.completed.includes(i)
      ),
      "仅当前业务执行节点可打回，修订交付不改变原结论"
    );
}
function applyFailurePolicy(t, event2) {
  const f = t.workflow?.failure;
  if (!f || CLOSED.has(t.stage) || HOLD.has(t.stage) || t.stage === "escalate") return;
  const business = t.workflow?.business && event2.op === "release" && (event2.result === "FAIL" || t.workflow.policyPending);
  if (Object.keys(t.jobs).length) {
    if (business && t.workflow) t.workflow.policyPending = true;
    return;
  }
  if (business && t.workflow) delete t.workflow.policyPending;
  const confirmed = business || event2.op === "verdict" && event2.result === "FAIL" && f.role === QA || event2.op === "answer" && event2.choice === "revise" && f.role === "用户" || event2.op === "review-decision" && event2.decision === "fix" && f.role === REVIEWER;
  if (!confirmed) return;
  const action2 = {
    return: "按证据退回原责任岗",
    decide: "负责人核定修复范围",
    hold: "按流程暂缓，核实恢复条件后续办"
  }[f.action];
  t.next = (f.label + " · " + action2 + " · " + t.next).slice(0, 500);
  if (f.action === "hold") {
    t.previous = t.stage;
    t.stage = "paused";
  }
}

// engine/report-phase.ts
function recordedPhaseBlock(t) {
  const a = t.assessment;
  return t.mode === "report" && !t.projectId && !!t.currentPhase && (t.stage === "test" || t.stage === "blocked" && t.previous === "test") && !!t.candidate && typeof t.evidence === "string" && !!t.evidence.trim() && a?.result === "BLOCKED" && Number.isSafeInteger(t.version) && a.version === t.version && a.candidate === t.candidate && a.testRef === null && !a.failed?.length && !a.passed?.length && !t.testRef && !t.caseReport && !t.verification && !t.build?.caseDesign && !t.workflow && !t.firstHandoff && !t.approval && !t.workspaceWait && !t.workspace && !t.opsRunning && !t.opsGrant && !t.waitingGrant && !t.changeDraft && !t.integrationOwner && !t.externalClosure && ![t.jobs, t.slotWait, t.accountWait, t.checkStop, t.handoffs, t.recoveryLimit].some(any);
}

// scheduler/phases.ts
var blockHint = "已登记当前候选受阻。条件已恢复时补验。若计划允许保留未验证结论，用 act phase-blocked，传 reviewed=true、evidence 和 note。勿重复 decide 或直接 reopen。";
function recordIssue(t, result3) {
  if (!t.currentPhase && !t.phaseQueue?.length) return;
  (t.phaseIssues ??= []).push({ version: t.version, criteria: [...t.criteria], result: result3 });
}
function enqueue(t, queue) {
  ensure(Array.isArray(queue) && queue.length > 0, "phaseQueue 需要非空阶段数组");
  ensure(!t.nextBatch?.length && !t.smallBatch, "阶段队列不能与小改合批混用");
  const ids = /* @__PURE__ */ new Set([...t.criteria, ...(t.phaseQueue ?? []).flatMap((p) => p.criteria)]);
  const added = queue.map((p) => {
    ensure(
      p && typeof p === "object" && Object.keys(p).every((k) => k === "criteria" || k === "label"),
      "阶段只传 criteria 和可选 label"
    );
    const criteria = names(p, "criteria");
    for (const id of criteria) {
      ensure(!ids.has(id), "阶段验收编号重复，请核对已登记的阶段");
      ids.add(id);
    }
    return { criteria, ...p.label === void 0 ? {} : { label: val(p, "label", 100) } };
  });
  t.phaseQueue = [...t.phaseQueue ?? [], ...added];
  t.currentPhase ??= t.criteria.join("、");
  return null;
}

// scheduler/approval.ts
var import_node_util7 = require("node:util");

// scheduler/handoff.ts
var import_node_util5 = require("node:util");

// engine/health.ts
function linked(t, job) {
  return [t.jobs, t.slotWait, t.checkStop, t.handoffs].some(
    (bag) => Object.values(bag ?? {}).some((child) => child.restartFor === job)
  );
}
function summarize2(j) {
  const values2 = Object.values(j.receipt?.results ?? {});
  const count2 = (s) => values2.filter((row) => row?.status === s).length;
  return {
    passed: count2("PASS"),
    failed: count2("FAIL"),
    blocked: count2("BLOCKED"),
    untested: count2("UNTESTED")
  };
}
function decision(t) {
  if (t.stage !== "test") return;
  const pair = Object.entries(t.jobs ?? {}).find(([, job2]) => job2.receipt?.results);
  if (!pair) return;
  const [job, j] = pair;
  return {
    action: t.mode === "report" && Object.keys(t.jobs ?? {}).length === 1 && !summarize2(j).untested ? "report" : "review",
    job,
    role: j.role,
    reason: "实测已登记，先核实原岗位已停止操作，再复核原回执",
    summary: summarize2(j)
  };
}
function serviceState(r) {
  return /\b(?:DOWN|503|OUT_OF_SERVICE)\b/i.test(r.health ?? "") ? "down" : r.state ?? "unknown";
}
var linkWindow = 3e4;
function dispatchDeadline(j, now2) {
  if (!j.role || !j.target || j.ref || j.sendFailed || j.attention || j.receipt || !j.since) return;
  const since = Date.parse(j.since);
  if (since <= now2 && now2 < since + linkWindow) return since + linkWindow;
}
function jobHealth(t, id, j, now2 = Date.now()) {
  if (!j.role) return;
  if (j.attention) return "attention";
  if (j.notice && (j.notice.kind === "results" ? j.receipt : !j.after)) return j.notice.state;
  if (j.receipt) return "registered";
  if (!j.ref && j.target) {
    if (j.sendFailed) return "sendFailed";
    return dispatchDeadline(j, now2) !== void 0 ? "dispatching" : "unbound";
  }
  if (j.restartReady && !j.after && !linked(t, id)) return j.restartResult ? "unknown" : "restart";
}
function health(t, now2 = Date.now()) {
  const jobs = Object.entries(t.jobs ?? {});
  const rows = jobs.map(([id, j]) => {
    const code = jobHealth(t, id, j, now2);
    if (code) return { role: j.role, code };
  }).filter((r) => !!r);
  if (!jobs.length && t.lastStep?.completed) rows.push({ role: t.lastStep.role, code: "reviewed" });
  if (t.stage === "blocked") rows.push({ role: "研发总负责人", code: "blocked" });
  return rows;
}
function noticeTarget(t, job, kind2, ref) {
  const j = t.jobs?.[job];
  const lead = t.coordinatorChat;
  if (!lead || !t.run || !t.version || t.stage !== "test" || j?.role !== "测试工程师" || !j.chat || j.chat === lead || t.chats?.[j.role] !== j.chat || !j.ref || !/^msg_[\w-]+$/.test(j.ref))
    return;
  const qa4 = kind2 === "results";
  if (qa4 ? !j.receipt?.results || j.ref !== ref : !j.restartReady || j.after || j.receipt || j.restartResult?.ref !== ref)
    return;
  return {
    kind: kind2,
    ref,
    question: j.ref,
    from: qa4 ? j.chat : lead,
    to: qa4 ? lead : j.chat,
    version: t.version,
    run: t.run,
    candidate: t.candidate,
    state: "pending"
  };
}
function matchesNotice(a, b) {
  return a.kind === b.kind && a.question === b.question && a.ref === b.ref && a.from === b.from && a.to === b.to && a.version === b.version && a.run === b.run && a.candidate === b.candidate;
}
function currentNotice(t, job) {
  const notice = t.jobs?.[job]?.notice;
  if (!notice || !["results", "restart"].includes(notice.kind)) return;
  const current4 = noticeTarget(t, job, notice.kind, notice.ref);
  if (current4 && matchesNotice(notice, current4)) return notice;
}
function pendingNotice(t) {
  if (t.stage !== "test") return;
  for (const job of Object.keys(t.jobs ?? {})) {
    const notice = currentNotice(t, job);
    if (notice?.state === "pending")
      return {
        action: "resume-notice",
        job,
        ref: notice.ref,
        role: notice.kind === "restart" ? "研发总负责人" : "测试工程师"
      };
  }
}

// scheduler/followup.ts
var qa = "测试工程师";
var signature = (t) => digest(
  canonicalJson({
    cases: t.cases,
    steps: t.casePlan?.steps,
    criteria: t.criteria,
    checks: t.checks,
    build: t.build,
    environment: t.environment,
    version: t.version,
    candidate: t.candidate
  })
);
function applicable(t) {
  const r = t.caseReport, plan5 = t.casePlan, b = t.build;
  if (!plan5 || !r?.ref || !r.file || !t.candidate || !b?.caseDesign || b.validation !== "runtime" || t.verification || !["test", "blocked"].includes(t.stage) || r.role !== qa || t.tester !== qa || ![r, plan5, b].every((v) => v?.candidate === t.candidate && v.version === t.version) || b.head !== t.workspace?.head || b.environment !== t.environment || !equal(Object.keys(plan5.steps || {}).sort(), Object.keys(t.cases || {}).sort()) || r.scopeHash && r.scopeHash !== signature(t))
    return false;
  if (t.testRef === r.ref) return true;
  return !t.testRef && t.assessment?.result === "BLOCKED" && t.assessment.testRef === r.ref && t.assessment.version === t.version && t.assessment.candidate === t.candidate && t.runtimeProof?.ref === r.ref && t.runtimeProof.candidate === t.candidate && equal(t.runtimeProof.observed, r.observed) && !!r.observed;
}
function followup(t) {
  if (!applicable(t) || !t.caseReport || !t.cases) return;
  const r = t.caseReport, cases = t.cases;
  const pending5 = Object.keys(cases).filter(
    (id) => r.results?.[id]?.status !== "PASS" || r.results[id].via !== cases[id].via || !r.refs?.[id]
  );
  if (!pending5.length) return;
  const observed = r.observed;
  return {
    pending: pending5,
    passed: Object.keys(t.cases).length - pending5.length,
    baseline: observed?.pid ? { pid: observed.pid, deployment: observed.deployment, artifact: observed.artifact } : void 0,
    note: "仅补缺口，保留原始来源。核对实际进程与产物再上报观测。基线改变时不可沿用。"
  };
}
function observationMatches(prior, now2) {
  if (equal(prior, now2)) return true;
  return !!prior?.pid && !!prior.stamp && !prior.artifact && !!now2?.artifact && !!now2.digest && equal({ ...prior, artifact: now2.artifact, digest: now2.digest }, now2);
}
function inherits(t, j) {
  const r = t.caseReport;
  return !j.fullRetest && t.stage === "test" && applicable(t) && !!r && j.role === r.role && !!j.before && !!j.after && observationMatches(r.observed, j.before) && validPair(j);
}
function canRestart(j, before, after) {
  return !!j.restartCase && j.role === qa && j.environmentMode === "exclusive" && !!before?.artifact && !!before.digest && !!before.pid && !!before.stamp && !!after?.pid && !!after.stamp && before.stamp < after.stamp && equal({ ...before, pid: after.pid, stamp: after.stamp }, after);
}
function validPair(job) {
  return !!job.before && !!job.after && (equal(job.before, job.after) || job.restartObserved === true && canRestart(job, job.before, job.after));
}
function verifyAfter(job, after) {
  if (equal(job.before, after)) return;
  if (!job.before?.pid) throw new DomainError("缺少重启前进程");
  ensure(
    canRestart(job, job.before, after),
    "运行版本变化。普通实测必须前后一致，指定重启仅允许同产物、同部署说明且进程更新。"
  );
  ensure(processStamp(job.before.pid) !== job.before.stamp, "原进程仍在运行，不能登记重启");
  job.restartObserved = true;
}
function validateResults(t, j, results) {
  if (j.restartCase && results[j.restartCase]?.status === "PASS") {
    ensure(j.restartObserved && canRestart(j, j.before, j.after), "重启项缺同产物重启前后证据，不可判通过");
  }
  const missing = Object.keys(t.cases || {}).filter((id) => !Object.hasOwn(results, id));
  if (!missing.length) return;
  const plan5 = followup(t);
  ensure(plan5 && inherits(t, j), "缺少同候选同运行基线的旧回执，不得覆盖历史。请核实版本后补全逐项结果");
  const gaps2 = plan5.pending.filter((id) => missing.includes(id));
  ensure(!gaps2.length, "补验还缺 " + gaps2.join("、") + "，未执行填 UNTESTED，受阻填 BLOCKED");
}
function validateFailure(t, x) {
  if (!t.build?.caseDesign || t.verification || x.result !== "FAIL") return;
  const report3 = t.caseReport;
  if (!report3) throw new DomainError("缺少当前候选的测试回执");
  ensure(
    report3?.ref && t.testRef === report3.ref && report3.candidate === t.candidate && report3.version === t.version,
    "缺少当前候选的测试回执"
  );
  const confirmed = new Set(
    Object.entries(t.cases || {}).filter(([k, c]) => report3.results?.[k]?.status === "FAIL" && report3.results[k].via === c.via).map(([, c]) => c.ac)
  );
  ensure(confirmed.size > 0, "本轮没有实测失败，缺证请补验或裁定 BLOCKED，不计开发返工");
  ensure(
    Array.isArray(x.failed) && x.failed.every((ac) => confirmed.has(ac)),
    "failed 仅可填有实测 FAIL 的验收项，阻塞和未测单列"
  );
}
function reconcileRounds(t, db) {
  if (!db || t.stage !== "blocked" || t.previous !== "test" || !followup(t) || !t.rounds || t.repairAccounting?.version === t.version)
    return;
  const events2 = db.all(
    "SELECT data FROM events WHERE item=? AND json_extract(data,'$.version')=? ORDER BY rowid",
    t.item,
    t.version
  ).map((row) => decodeLedger(row.data));
  const tests = events2.filter((e) => e.op === "verdict" && e.result === "FAIL");
  if (tests.length !== t.rounds) return;
  const excluded = [];
  for (const verdict2 of tests) {
    const receipt2 = events2.find(
      (e) => e.op === "release" && e.rev + 1 === verdict2.rev && e.completed === true && e.confirmed === true && e.results
    );
    if (!receipt2 || !receipt2.results || !receipt2.ref || !verdict2.event || !verdict2.reviewed || !equal(Object.keys(receipt2.results).sort(), Object.keys(t.cases || {}).sort()))
      return;
    const statuses = Object.values(receipt2.results).map((v) => v.status);
    if (!statuses.every((s) => ["PASS", "BLOCKED", "FAIL", "UNTESTED"].includes(s))) return;
    if (!statuses.includes("FAIL") && statuses.some((s) => s === "BLOCKED" || s === "UNTESTED"))
      excluded.push(verdict2.event);
  }
  if (!excluded.length) return;
  t.repairAccounting = {
    version: t.version,
    previous: t.rounds,
    excluded,
    reason: "已核对原测试回执，仅缺验证条件的轮次不计开发返工"
  };
  t.rounds -= excluded.length;
}

// scheduler/check-baseline.ts
var FRONT = "前端工程师";
var BACK = "后端工程师";
var ROLES2 = /* @__PURE__ */ new Set([FRONT, BACK]);
function kind(t) {
  const via = new Set(Object.values(t.cases ?? {}).map((c) => at(c, "via")));
  if (via.has("ui")) return "ui";
  if (via.has("api")) return t.integration === "ui" ? "ui" : "api";
  if (t.integration) return t.integration;
  if (via.size === 1 && via.has("source")) return "source";
  return Object.hasOwn(t.developers ?? {}, FRONT) ? "ui" : "api";
}
function owner(t) {
  return kind(t) === "ui" ? FRONT : BACK;
}
function current2(t) {
  const w = at(t, "workspace");
  return {
    head: at(w, "head"),
    version: at(t, "version"),
    path: w.path ?? null,
    environment: at(t, "environment"),
    rounds: at(t, "rounds"),
    criteria: [...at(t, "criteria")],
    cases: Object.keys(t.cases ?? {}).sort()
  };
}
function matchesSmoke(t) {
  const proof2 = t.smoke;
  if (!proof2) return false;
  const expected = current2(t);
  if (equal(proof2.baseline, expected)) return true;
  const a = t.caseRestoration;
  if (proof2.via !== "ui" || !a?.smokeRef || !a.restored.every((id) => t.cases?.[id]?.via === "api") || proof2.ref !== a.smokeRef || kind(t) !== proof2.via || a.version !== t.version || !equal(a.cases, t.cases)) {
    return false;
  }
  return equal(proof2.baseline, {
    ...expected,
    cases: expected.cases.filter((id) => !a.restored.includes(id))
  });
}

// scheduler/task_graph.ts
var import_node_util4 = require("node:util");
function dependencyOrder(graph) {
  const pending5 = new Map(Object.entries(graph)), result3 = [];
  while (pending5.size) {
    const ready3 = [...pending5].filter(([, deps]) => deps.every((d) => !pending5.has(d)));
    if (!ready3.length) throw new ValueError("任务之间存在循环依赖");
    for (const [key9] of ready3) {
      pending5.delete(key9);
      result3.push(key9);
    }
  }
  return result3;
}
function reset(t, nodes) {
  ensure(
    t.stage === "build" && ![t.verification, t.smallBatch, t.jobs, waits(t), t.checkStop, t.handoffs, t.changeDraft].some(
      nonempty
    ),
    "仅在常规实施阶段的安全点调整依赖，保留当前在途工作"
  );
  if (!Array.isArray(nodes)) throw new ValueError("节点应为数组，空数组停用建议");
  if (!nodes.length) {
    delete t.graph;
    return null;
  }
  const graph = {};
  for (const row of nodes) {
    ensure(
      isKind(row, "dict") && Object.keys(row).every((k) => ["job", "role", "artifact", "after", "minutes"].includes(k)),
      "只接收产物依赖，不接收操作指令"
    );
    const job = safeText(row.job, 72);
    ensure(!Object.hasOwn(graph, job) && SPECIALISTS.has(row.role), "节点重复或岗位无效");
    const { minutes = 1, after = [] } = row;
    ensure(Array.isArray(after), "前置任务使用数组");
    const deps = after.length ? names(row, "after") : [];
    ensure(Number.isSafeInteger(minutes) && minutes > 0, "耗时估计使用正整数");
    const node = {
      role: row.role,
      after: deps,
      artifact: safeText(row.artifact, 140),
      minutes,
      remaining: minutes
    };
    Object.defineProperty(graph, job, { value: node, enumerable: true, configurable: true, writable: true });
  }
  ensure(
    Object.values(graph).every((n) => n.after.every((k) => Object.hasOwn(graph, k))),
    "找不到前置任务"
  );
  const edges = Object.fromEntries(Object.entries(graph).map(([key9, node]) => [key9, node.after]));
  const order = dependencyOrder(edges);
  const old = t.graph;
  if (old?.version === t.version) {
    const changed2 = /* @__PURE__ */ new Set();
    for (const key9 of order) {
      const node = graph[key9], prev = old.nodes[key9];
      if (!prev || prev.role !== node.role || prev.artifact !== node.artifact || !(0, import_node_util4.isDeepStrictEqual)(prev.after, node.after) || node.after.some((dep) => changed2.has(dep)))
        changed2.add(key9);
      else if (prev.proof) node.proof = prev.proof;
    }
  }
  for (const key9 of [...order].reverse()) {
    const node = graph[key9];
    for (const id of node.after) {
      const parent = graph[id];
      parent.remaining = Math.max(parent.remaining, parent.minutes + node.remaining);
    }
  }
  t.graph = { nodes: graph, order, version: t.version };
  return null;
}
function record4(t, x, active2) {
  const g = t.graph;
  if (!g) return null;
  if (g.version !== t.version || ["done", "canceled", "test", "fix", "integrate"].includes(t.stage)) {
    delete t.graph;
    return null;
  }
  if (t.stage !== "build" || !["release", "checked"].includes(x.op) || !active2) return null;
  if (!x.job) throw new ValueError("缺少字段 job");
  const node = g.nodes[x.job.trim()];
  if (!node || node.role !== active2.role || !x.completed) return null;
  if (active2.jointCheck && x.smokeStatus !== "PASS") return null;
  if (t.regressions?.[active2.role]?.some((r) => r.status !== "PASS")) return null;
  if (!active2.graphReady || !node.after.every((k) => g.nodes[k].proof)) return null;
  if (typeof x.evidence === "string" && x.evidence.trim()) {
    if (!x.event) throw new ValueError("缺少字段 event");
    node.proof = x.event;
    delete node.needsProof;
  } else node.needsProof = true;
  return null;
}
function preview2(t) {
  const g = t.graph;
  if (!g || g.version !== t.version || t.stage !== "build") return {};
  const held = { ...waits(t), ...t.jobs };
  const blocked = [
    t.opsRunning,
    t.opsGrant,
    t.changeDraft,
    t.checkStop,
    t.recoveryLimit,
    t.handoffs,
    t.workspaceWait
  ].some(nonempty);
  const roles = new Set(Object.values(held).map((j) => j.role));
  const ready3 = [], done = [], needsProof = [], waiting = {};
  for (const key9 of g.order) {
    const node = g.nodes[key9];
    if (node.proof) done.push(key9);
    else if (node.needsProof) needsProof.push(key9);
    else if (!Object.hasOwn(held, key9)) {
      const need = node.after.filter((k) => !g.nodes[k].proof);
      if (need.length) waiting[key9] = need;
      else if (!blocked && !roles.has(node.role)) ready3.push(key9);
    }
  }
  ready3.sort((a, b) => g.nodes[b].remaining - g.nodes[a].remaining);
  const selected2 = ready3.filter((key9) => {
    const role2 = g.nodes[key9].role;
    if (roles.has(role2)) return false;
    roles.add(role2);
    return true;
  });
  const active2 = Object.keys(held).filter((k) => Object.hasOwn(g.nodes, k));
  return { graph: { advisory: true, ready: selected2, done, waiting, needsProof, active: active2 } };
}

// scheduler/devcheck.ts
function eligible2(t) {
  return t.mode === "delivery" && t.workspace?.mode === "write" && (t.stage === "build" || t.stage === "fix") && !nonempty(t.verification) && !["verify", "research", "maintenance"].includes(t.strategy?.workType ?? "");
}
function hasRuntimeCases(t) {
  return Object.values(t.cases ?? {}).some((c) => ["ui", "api"].includes(at(c, "via")));
}
function configure(t, x) {
  if (!Object.hasOwn(x, "integration")) return null;
  const { integration, verification: verification2 = "independent" } = x;
  ensure(
    ["ui", "api", "source"].includes(integration ?? "") && t.workspace?.mode === "write" && (verification2 === "independent" || verification2 === "self" && integration === "source"),
    "integration 仅用于独立验收前的代码任务，填 ui、api 或 source"
  );
  ensure(
    integration !== "api" || !Object.values(t.cases ?? {}).some((c) => at(c, "via") === "ui"),
    "有页面用例时由前端牵头"
  );
  if (integration === "source") {
    t.sourceReason = safeText(x.sourceReason ?? "低风险源码变更由实施岗位同版自测");
    ensure(!hasRuntimeCases(t), "真实页面或接口用例不能降为纯源码验证");
  }
  t.integration = integration;
  return null;
}
function fresh2(t, check_artifacts = true) {
  const proof2 = t.smoke;
  if (!proof2 || !nonempty(proof2) || !matchesSmoke(t) || at(proof2, "via") !== kind(t)) return false;
  const observed = at(proof2, "observed");
  const parts = observed.components ?? [observed];
  try {
    const stamps = processStamps(
      parts.filter((c) => Object.hasOwn(c, "pid")).map((c) => at(c, "pid"))
    );
    return parts.every((c) => {
      if (Object.hasOwn(c, "pid") && stamps.get(at(c, "pid")) !== (c.stamp ?? null)) return false;
      if (check_artifacts && Object.hasOwn(c, "artifact"))
        return fileDigest([Path(c.artifact)]) === at(c, "digest");
      return true;
    });
  } catch (error) {
    if (error instanceof Exit) throw error;
    return false;
  }
}
function changed(t) {
  const w = t.workspace;
  return nonempty(t.developers) || !!w?.base && w.head !== (t.batchBase ?? w.base);
}
function transfer_self(t) {
  const v = t.verification, proof2 = t.inlineProof;
  if (v?.kind !== "self" || !proof2 || !nonempty(proof2)) return null;
  const role2 = at(v, "role");
  const developers = t.developers ??= {};
  developers[role2] = { ref: at(proof2, "ref"), scope: at(t, "criteria"), summary: at(proof2, "evidence") };
  const observed = at(proof2, "observed");
  if (at(v, "validation") !== "runtime" || role2 !== owner(t) || at(proof2, "rounds") !== at(t, "rounds") || at(proof2, "version") !== at(t, "version") || unfinished(t).length)
    return null;
  const results = t.caseReport?.results ?? {};
  if (Object.values(results).some((r) => at(r, "status") !== "PASS") || Object.entries(t.cases ?? {}).some(
    ([id, c]) => !Object.hasOwn(results, id) || results[id].status !== "PASS" || at(results[id], "via") !== at(c, "via")
  ))
    return null;
  const workspace = at(t, "workspace");
  const path2 = Path(at(workspace, "path"));
  const code = at(observed, "code");
  if (!equal(taskChanges(path2, at(code, "base"), workspace), new Set(Object.keys(code.files))) || !equal(file_states(path2, code.files), code.files))
    return null;
  const { code: _code, ...runtime } = observed;
  const { ref, evidence } = proof2;
  t.smoke = { baseline: current2(t), ref, role: role2, via: kind(t), observed: runtime, evidence };
  t.lastSmoke = { status: "同版自测", role: role2, evidence, ref };
  return null;
}
function pending4(t) {
  return eligible2(t) && changed(t) && kind(t) !== "source" && !fresh2(t);
}
function failed(t) {
  return t.lastSmoke?.status === "FAIL" || t.lastSmoke?.status === "BLOCKED";
}
function awaitingRepair(t) {
  return t.stage === "fix" && nonempty(t.repair) && !t.repair?.fixRef;
}
function suggest(t) {
  if (nonempty(at(t, "jobs")) || !pending4(t) || nonempty(t.checkStop) || nonempty(t.handoffs) || nonempty(waits(t)) || nonempty(t.workspaceWait) || awaitingRepair(t))
    return null;
  const role2 = owner(t);
  const gaps2 = unfinished(t);
  if (gaps2.length) return { action: "dispatch", gaps: gaps2, note: "交原岗修复或补证，同名场景回传更正结果" };
  if (failed(t))
    return { action: "先修复或恢复环境", role: role2, note: "按失败层退原岗。条件变化后再 joint，附 correction。" };
  if (nonempty(t.graph)) {
    const ready3 = preview2(t).graph?.ready ?? [];
    if (ready3.length) return { action: "核对就绪产物，开发齐备后 joint", ready: ready3, role: role2 };
  }
  return {
    role: role2,
    chat: t.chats?.[role2] ?? "new",
    via: kind(t),
    head: at(at(t, "workspace"), "head"),
    action: "joint",
    note: "确认本轮开发交付齐备、服务就绪，再由原岗联调。缺陷先退原岗，不能冒充独立验收。"
  };
}
function prepare2(t, x, prior) {
  if (Object.hasOwn(x, "sharedLogic")) {
    ensure(
      ROLES2.has(at(x, "role")) && typeof x.sharedLogic === "boolean" && ["build", "fix"].includes(at(t, "stage")),
      "sharedLogic 仅用于前后端开发"
    );
  }
  if (!x.jointCheck) return null;
  ensure(changed(t), "先核对本次开发交付，纯测试请按 verify 办理");
  ensure(
    x.jointCheck === true && pending4(t) && at(x, "role") === owner(t) && t.coordinatorChat && !nonempty(at(t, "jobs")) && !nonempty(t.checkStop) && Object.keys(waits(t)).every((id) => id === x.job) && !x.parentRef && !x.system && !x.buildTool && !x.sharedLogic,
    "联调须待开发交付后由对应原岗单独实测，不改代码或构建"
  );
  ensure(!awaitingRepair(t), "先取得本轮修复回执");
  ensure(!unfinished(t).length, "公共逻辑回归未通过，请先交原岗处理");
  if (failed(t) && !nonempty(prior)) {
    ensure(x.correction, "上轮未通过，先说明修复或环境变化 correction");
    safeText(x.correction);
  }
  ensure(x.environmentMode === void 0 || x.environmentMode === "exclusive", "联调需独占已就绪的本地环境");
  ensure(x.dataMode == null || ["read", "write", "create"].includes(x.dataMode), "核实联调数据范围");
  if (!nonempty(prior)) {
    ensure(
      x.chat === void 0 || x.chat === (t.chats?.[x.role] ?? "new"),
      "联调复用原岗聊天，技术中断走接管"
    );
    ensure(
      (x.resources ?? []).every((resource) => /^(data|slot|account):/.test(key4(resource))),
      "联调不分配文件、构建或契约写入"
    );
  }
  x.environmentMode = "exclusive";
  return null;
}
function unavailable2(service) {
  return service.state === "down" || service.state === "degraded" || service.action === "failed";
}
function jointResult(t, j, x, services2) {
  ensure(
    !["usage", "regression", "results", "sharedLogic"].some((k) => Object.hasOwn(x, k)),
    "联调回执仅传 smokeStatus 和 evidence，不计独立结果"
  );
  const status4 = x.smokeStatus;
  if (!status4 || !["PASS", "FAIL", "BLOCKED"].includes(status4))
    throw new ValueError("联调填 smokeStatus 和 evidence，未证实用 BLOCKED");
  const evidence = safeText(x.evidence, 500);
  const { role: role2, ref } = j;
  if (status4 === "PASS") {
    ensure(
      !services2.some((r) => !isKind(r, "dict") || unavailable2(r)),
      "本轮所需服务不可用时请按实际情况填 BLOCKED 或 FAIL"
    );
    const baseline2 = current2(t);
    ensure(
      nonempty(j.after) && equal(j.after, j.before) && equal(j.smokeBaseline, baseline2) && role2 === owner(t),
      "缺少同一提交、环境及进程的联调前后观测"
    );
    t.smoke = { baseline: baseline2, ref, role: role2, via: kind(t), observed: j.after, evidence };
  } else {
    delete t.smoke;
  }
  t.lastSmoke = { status: status4, role: role2, evidence, ref };
}
function recordRegression(t, role2, rows) {
  if (!Array.isArray(rows) || rows.length < 2)
    throw new ValueError("公共逻辑需列本次行为和至少一种相邻调用或原有行为");
  const fields2 = /* @__PURE__ */ new Set(["scenario", "expect", "actual", "status"]);
  for (const row of rows) {
    ensure(
      isKind(row, "dict") && equal(new Set(Object.keys(row)), fields2) && ["PASS", "FAIL", "BLOCKED"].includes(row.status),
      "逐项填 scenario、expect、actual、status"
    );
    for (const text5 of [row.scenario, row.expect, row.actual]) safeText(text5, 400);
  }
  ensure(new Set(rows.map((row) => row.scenario.trim())).size === rows.length, "各行要代表不同业务意图");
  const regressions = t.regressions ??= {};
  const merged2 = [...regressions[role2] ?? [], ...rows];
  regressions[role2] = Object.values(Object.fromEntries(merged2.map((row) => [row.scenario.trim(), row])));
}
function record5(t, j, x) {
  const role2 = at(j, "role");
  if (x.navigation != null) {
    ensure(role2 === "架构师" && j.ref && x.completed, "改动导航只接收架构师的交付");
    t.navigation = safeText(x.navigation, 3e3);
  }
  const services2 = Object.values(x.services ?? {});
  if (services2.some(
    (v) => isKind(v, "dict") && (unavailable2(v) || ["started", "restarted", "hot", "stopped"].includes(v.action ?? ""))
  ))
    delete t.smoke;
  if (!x.completed || !j.ref) return null;
  if (x.smokeStatus != null) ensure(j.jointCheck, "只接收本次联调派工的状态");
  if (j.jointCheck) {
    jointResult(t, j, x, services2);
    return null;
  }
  if (!ROLES2.has(role2) || !["build", "fix"].includes(t.stage) || t.workspace?.mode !== "write") return null;
  if (j.sharedLogic || x.sharedLogic || Object.hasOwn(x, "regression"))
    recordRegression(t, role2, x.regression);
  if (unfinished(t).length) delete t.inlineProof;
  if (eligible2(t)) {
    delete t.smoke;
    delete t.lastSmoke;
    const developers = t.developers ??= {};
    developers[role2] = {
      ref: j.ref,
      summary: safeText(x.evidence || at(x, "note"), 1e3),
      commits: j.commits ?? [],
      scope: nonempty(j.scope) ? j.scope : at(t, "criteria")
    };
  }
  return null;
}
function failedScenarios(rows) {
  return rows.filter((r) => at(r, "status") !== "PASS").map((r) => at(r, "scenario"));
}
function unfinished(t) {
  return Object.values(t.regressions ?? {}).flatMap(failedScenarios);
}
function candidate(t, x) {
  const failures = unfinished(t);
  ensure(!failures.length, "公共逻辑回归尚未通过：" + failures.join("、"));
  if (!eligible2(t)) return null;
  const runtime = hasRuntimeCases(t);
  if (t.integration === "ui" || t.integration === "api" || t.intakeId && runtime) {
    ensure(changed(t), "先完成本次开发交付。纯验收请走 verify 任务");
  }
  if (!changed(t)) return null;
  const { validation = "runtime" } = x;
  if (kind(t) === "source") {
    ensure(validation === "source", "纯源码任务需明确 source");
  } else if (validation === "runtime" || t.integration || runtime) {
    ensure(
      validation === "runtime" && fresh2(t),
      "先用 act joint 派" + owner(t) + "完成当前版本真实联调，再独立验收"
    );
  }
  return null;
}
function brief2(t, j, result3) {
  const role2 = at(j, "role");
  if (role2 === "架构师") {
    result3.navigationHint = "跨端设计按需在原稿列入口、调用链、既有能力、责任边界、相邻回归、未决点，回执附 navigation。";
  }
  if (!ROLES2.has(role2)) return null;
  if (t.navigation) result3.navigation = t.navigation;
  if (j.jointCheck) {
    delete result3.commit;
    delete result3.local;
    result3.jointCheck = {
      via: kind(t),
      baseline: at(j, "smokeBaseline"),
      handoff: t.developers ?? {},
      usage: Object.fromEntries(Object.entries(t.usage ?? {}).map(([k, v]) => [k, at(v, "text")]))
    };
    result3.goal = "先核服务与提交一致，再实测最短主路径。使用本次 ref 登记 observe before/after，回传 smokeStatus 与 evidence。不得改代码、重启或替代 QA。";
  } else if (["build", "fix"].includes(at(t, "stage"))) {
    result3.validationHint = "先定向验证，交付按项目门禁补齐。公共逻辑变更按业务意图列 regression，单个缺陷不能代替相邻回归。";
    const failed2 = failedScenarios(t.regressions?.[role2] ?? []);
    if (failed2.length) result3.regressionGaps = failed2;
    if (j.sharedLogic || failed2.length) result3.regressionRequired = true;
  }
  return null;
}

// scheduler/handoff.ts
var CHANNELS = /* @__PURE__ */ new Set(["ui", "api", "data", "manual", "source", "mock", "ops"]);
var dictionary = (value) => isKind(value, "dict");
function exact(value, keys) {
  return isKind(value, "dict") && !!value && Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k));
}
function expandCases(input) {
  if (!dictionary(input) || !nonempty(input)) throw new ValueError("用例按稳定编号提供");
  const result3 = /* @__PURE__ */ Object.create(null);
  for (const [id, value] of Object.entries(input)) {
    if (!dictionary(value)) throw new ValueError(id + " 需要 ac、via、action、expect");
    const { required: required3, via, ...fields2 } = value;
    const mixed = required3 !== void 0 || typeof via === "string" && via.includes("+");
    const channels = required3 !== void 0 ? required3 : typeof via === "string" ? via.split("+") : [via];
    if (required3 !== void 0 && via !== void 0 || !Array.isArray(channels) || !channels.length || channels.length !== new Set(channels).size || channels.some((v) => !CHANNELS.has(v)))
      throw new ValueError(id + " 的 via 或 required 需要不重复的渠道，可选 " + [...CHANNELS].join("、"));
    for (const channel of channels) {
      const key9 = mixed ? id + "." + channel : id;
      ensure(!Object.hasOwn(result3, key9), "用例编号冲突 " + key9);
      result3[key9] = { ...fields2, via: channel };
    }
  }
  return result3;
}
function validateCases(t, cases) {
  if (!dictionary(cases) || !cases || !nonempty(cases)) throw new ValueError("用例按稳定编号提供");
  for (const [key9, c] of Object.entries(cases)) {
    safeText(key9, 64);
    if (!exact(c, ["ac", "via", "action", "expect"]) || typeof c.ac !== "string" || !t.criteria.includes(c.ac))
      throw new ValueError("用例需要 ac、via、action、expect 并关联本批验收项");
    ensure(
      typeof c.via === "string" && CHANNELS.has(c.via),
      key9 + " 的 via 可选 " + [...CHANNELS].sort().join(", ")
    );
    checkEncoding(key9 + ".action", c.action);
    checkEncoding(key9 + ".expect", c.expect);
    safeText(c.action);
    safeText(c.expect);
    if (t.cases && Object.hasOwn(t.cases, key9))
      ensure((0, import_node_util5.isDeepStrictEqual)(t.cases[key9], c), "已冻结的用例变更走需求变更");
  }
}
function define(t, x) {
  if (!Object.hasOwn(x, "cases")) return null;
  const cases = expandCases(x.cases);
  validateCases(t, cases);
  t.cases = { ...t.cases, ...cases };
  if (t.review?.hasUI || t.checks)
    for (const [ac, checks] of Object.entries(t.checks ?? {})) {
      if (!checks.includes("flow")) continue;
      const matching = Object.values(t.cases).filter((c) => c.ac === ac);
      ensure(
        !matching.length || matching.some((c) => c.via === "ui"),
        ac + " 缺少页面操作用例，请为 flow 登记 via=ui 并实际交互"
      );
    }
  return null;
}
function prepare3(t, x) {
  define(t, x);
  if (!Object.hasOwn(x, "channels")) return null;
  ensure(
    ![t.history, t.caseReport, t.verification].some(nonempty) && t.stage === "build" && t.strategy?.workType === "verify",
    "仅首次只读核查候选前可更正结果项渠道"
  );
  safeText(x.channelReason);
  if (!x.channels) throw new ValueError("请核实更正渠道");
  for (const [key9, via] of Object.entries(x.channels)) {
    const c = t.cases?.[key9];
    if (!c || !(0, import_node_util5.isDeepStrictEqual)(t.checks?.[c.ac], ["result"]) || !["ops", "manual"].includes(via))
      throw new ValueError("仅更正运维或人工核查的结果项，不能替代页面、逻辑或布局实测");
    c.via = via;
  }
  return null;
}
function usage_text(value) {
  if (typeof value !== "string") throw new ValueError("usage 需要脱敏操作说明文本");
  checkEncoding("usage", value);
  return safeText(value, [...value].length);
}
function isolatedReport(t) {
  return t.stage === "test" && t.mode === "report" && !t.projectId && !t.workspace && !t.verification && !t.build?.caseDesign && t.build?.validation !== "runtime" && !!t.candidate && nonempty(t.cases);
}
function validateRows(t, results) {
  if (!results || !dictionary(results) || !nonempty(results) || !Object.keys(results).every((k) => Object.hasOwn(t.cases ?? {}, k)))
    throw new ValueError("用例编号不属于本轮。按 context.cases 的编号分别登记，多渠道用例须保留各自后缀");
  for (const [key9, row] of Object.entries(results)) {
    if (!exact(row, ["via", "status", "actual", "evidence"]))
      throw new ValueError(key9 + " 仅接受 via、status、actual、evidence 四项");
    const actual = typeof row.via === "string" ? row.via.split("+") : [];
    const supported = actual.length === 1 || isolatedReport(t) && new Set(actual).size === actual.length && !actual.includes("mock");
    ensure(
      actual.length && supported && actual.every((v) => CHANNELS.has(v)),
      key9 + " 的 via 无效，预计 " + t.cases?.[key9].via + "，可选 " + [...CHANNELS].join("、") + "。请保留真实验证方式，不要降级"
    );
    ensure(
      typeof row.status === "string" && ["PASS", "FAIL", "BLOCKED", "UNTESTED"].includes(row.status),
      key9 + " 的 status 需要 PASS、FAIL、BLOCKED 或 UNTESTED"
    );
    checkEncoding(key9 + ".actual", row.actual);
    checkEncoding(key9 + ".evidence", row.evidence);
    safeText(row.actual, 500);
    safeText(row.evidence, 500);
  }
}
function recordCases(t, j, x) {
  const { results } = x;
  ensure(
    j.role === assignment(t) && (t.stage === "test" || nonempty(t.verification)) && x.completed && j.ref,
    "仅本轮实际验收回执可登记用例"
  );
  validateRows(t, results);
  if (t.stage === "test" && t.build?.caseDesign && !t.verification) validateResults(t, j, results);
  const old = t.caseReport;
  const previous = old && inherits(t, j) ? Object.fromEntries(
    Object.entries(old.results).filter(
      ([key9, row]) => row.status === "PASS" && old.refs?.[key9] && t.cases?.[key9]?.via === row.via
    )
  ) : {};
  const retested = {};
  if (old && old.candidate === t.candidate && old.version === t.version) {
    Object.assign(retested, old.retested);
    for (const key9 of Object.keys(results))
      if (Object.hasOwn(old.results ?? {}, key9)) retested[key9] = old.results[key9].status;
  }
  const merged2 = { ...previous, ...results };
  const refs = Object.fromEntries(
    Object.keys(merged2).map((k) => [k, Object.hasOwn(results, k) ? j.ref : old?.refs[k]])
  );
  const report3 = {
    retested,
    scopeHash: signature(t),
    ...j.restartObserved && { restart: { case: j.restartCase, from: j.before, to: j.after } },
    ref: j.ref,
    version: t.version,
    candidate: t.candidate ?? null,
    role: j.role,
    observed: j.after ?? null,
    results: merged2,
    refs
  };
  Object.assign(t, { caseReport: report3 });
}
function fixture(t, j, x) {
  const data = x.fixture;
  const prefix2 = j.testData?.prefix;
  if (!t.caseReport || !nonempty(x.results) || !prefix2 || !exact(data, ["name", "method", "retained", "note"]) || data.method !== "copy" && data.method !== "new" || typeof data.retained !== "boolean" || !safeText(data.name, 180).startsWith(prefix2 + "-"))
    throw new ValueError("只登记本轮前缀的副本或独立新建对象，填写 name、method、retained 和 note");
  safeText(data.note, 400);
  ensure(data.method !== "copy" || j.testData?.copyFrom, "未指定复制来源");
  Object.assign(t.caseReport, { fixture: data });
}
function serviceRecord(t, j, component, r) {
  safeText(component, 70);
  ensure(
    isKind(r, "dict") && Object.keys(r).every((k) => ["action", "head", "version", "pid", "health", "state"].includes(k)) && ["started", "restarted", "hot", "reused", "stopped", "failed", "observed"].includes(r.action),
    component + " 需 action、pid、health、state 和实际 head 或独立 version"
  );
  if (j.environmentMode === "read" || j.jointCheck)
    ensure(["observed", "reused", "failed"].includes(r.action), "只读诊断不能登记服务更新");
  const { state = "unknown", pid = null } = r;
  ensure(
    ["ready", "degraded", "down", "unknown"].includes(state),
    component + " state 需 ready/degraded/down/unknown"
  );
  const ended = r.action === "stopped" || r.action === "failed";
  ensure(!ended || state !== "ready", "停止或失败不能标就绪");
  if (Object.hasOwn(r, "head"))
    ensure(t.workspace && r.head === t.workspace.head, component + " 版本不符，记录实际 version 并报告差异");
  if (Object.hasOwn(r, "version")) safeText(r.version, 180);
  ensure(ended || r.head || r.version, component + " 需要实际版本依据");
  safeText(r.health, 500);
  if (!(ended && pid === null) && !(pid != null && Number.isSafeInteger(pid) && pid > 0 && pid < 2 ** 32))
    throw new ValueError(component + " 需要实际 pid");
  const stamp = ended || pid === null ? null : processStamp(pid);
  ensure(stamp || ended, "进程已退出，先核实运行结果");
  if (!t.environment) throw new ValueError("缺少字段 environment");
  return { ...r, state, stamp, ref: j.ref, environment: t.environment, at: now() };
}
function record6(t, job, x) {
  const j = { ...job, resources: job.resources ?? [] };
  if (x.temporary !== void 0) {
    ensure(
      isolatedReport(t) && j.role === assignment(t) && x.completed && x.results && ["removed", "retained", "pending"].includes(x.temporary),
      "仅隔离测试回执可登记本轮临时副本状态 removed、retained 或 pending"
    );
    (t.qaCleanup ??= {})[t.version] = x.temporary;
  }
  if (Object.hasOwn(x, "usage")) {
    ensure(
      ENGINEERS.has(j.role) && ["build", "fix"].includes(t.stage) && j.ref && x.completed,
      "操作提示仅随已完成的开发回执传递"
    );
    const usage2 = t.usage ??= {};
    usage2[j.role] = { text: usage_text(x.usage), ac: j.scope?.length ? j.scope : t.criteria };
  }
  if (x.results != null) recordCases(t, j, x);
  if (Object.hasOwn(x, "fixture")) fixture(t, j, x);
  const updates = x.services;
  if (updates != null) ensure(isKind(updates, "dict") && nonempty(updates), "services 按组件填写");
  record5(t, j, x);
  if (updates == null) {
    ensure(
      !(j.role === OPS && j.environmentMode === "exclusive" && x.completed),
      "实施岗更新或复用后请附 services 回执。若阻塞请按实际停止状态登记"
    );
    return null;
  }
  ensure(
    (ENGINEERS.has(j.role) || j.role === OPS) && (["build", "fix"].includes(t.stage) || t.stage === "test" && j.restartFor) && (j.environmentMode === "read" || j.environmentMode === "exclusive") && j.ref && x.completed && t.projectId,
    "仅本项目已绑定环境的开发或实施岗可登记已核实的本机运行版本"
  );
  const records = Object.fromEntries(Object.entries(updates).map(([k, r]) => [k, serviceRecord(t, j, k, r)]));
  Object.assign(t, { services: { ...t.services, ...records } });
  return null;
}
function services(t) {
  const out = {};
  for (const [key9, r] of Object.entries(t.services ?? {})) {
    let live = false;
    if (r.stamp && r.environment === t.environment && (!r.head || r.head === t.workspace?.head)) {
      try {
        live = !!r.pid && processStamp(r.pid) === r.stamp;
      } catch (error) {
        if (error instanceof Exit) throw error;
      }
    }
    const state = serviceState(r);
    const advice2 = live && state === "ready" ? "核对当前就绪及实际产物一致后复用" : "先核对版本、健康和影响范围，禁止直接重启";
    out[key9] = { ...r, state, advice: advice2 };
  }
  return out;
}
function gaps(t) {
  const report3 = t.caseReport;
  const ref = t.stage === "test" ? t.testRef : t.inlineProof?.ref;
  const results = ref && report3?.ref === ref && report3.version === t.version ? report3.results : {};
  const missing = {};
  for (const [key9, c] of Object.entries(t.cases ?? {})) {
    const row = results[key9];
    if (row?.status !== "PASS") missing[key9] = row?.status ?? "缺结果";
    else if (!row.via.split("+").includes(c.via)) missing[key9] = "需 " + c.via + "，实测 " + row.via;
  }
  return missing;
}

// scheduler/case_changes.ts
var import_node_crypto4 = require("node:crypto");
var invalidChannels = /* @__PURE__ */ new Set(["mock", "source"]);
function inspectCoverage(t) {
  const cases = Object.entries(t.cases || {});
  const covered = new Set(cases.map(([, v]) => v.ac));
  const missing = t.criteria.filter((ac) => !covered.has(ac));
  const obsolete = cases.filter(([, v]) => !t.criteria.includes(v.ac)).map(([k]) => k);
  const incompatible = cases.filter(([, v]) => invalidChannels.has(v.via)).map(([k]) => k);
  if (!missing.length && !obsolete.length && !incompatible.length) return null;
  const reason = [
    missing.length ? "缺少用例的验收项 " + missing.join("、") : "",
    obsolete.length ? "超出本轮范围 " + obsolete.join("、") : "",
    incompatible.length ? "独立黑盒不接受 source 或 mock 渠道 " + incompatible.join("、") : ""
  ].filter(Boolean).join("。");
  return { missing, obsolete, incompatible, reason };
}
function requireCoverage(t) {
  const issue2 = inspectCoverage(t);
  if (issue2)
    throw new DomainError(
      issue2.reason + "。按真实可观测方式更正 cases。仅有模拟证据时保留未验证，不得改标签充当实测。"
    );
}
function merged(t, p) {
  const affected = new Set(p.affected || []);
  const keep = Object.fromEntries(
    Object.entries(t.cases || {}).filter(([, c]) => p.criteria.includes(c.ac) && !affected.has(c.ac))
  );
  const candidate4 = { ...t, checks: { ...t.checks, ...p.checks }, criteria: p.criteria, cases: keep };
  if (p.cases !== void 0) {
    ensure(
      p.cases && typeof p.cases === "object" && !Array.isArray(p.cases) && nonempty(p.cases),
      "变更用例应按稳定编号提供"
    );
    for (const [k, c] of Object.entries(p.cases)) {
      const prior = t.cases?.[k];
      if (!prior) ensure(affected.has(c?.ac), k + " 新增用例不在变更范围");
      if (prior && !equal(prior, c))
        ensure(affected.has(prior.ac) && affected.has(c?.ac), k + " 不在本次变更范围");
    }
    define(candidate4, { cases: p.cases });
  }
  return candidate4;
}
function validate2(t, p) {
  const next2 = merged(t, p);
  if (p.cases && !t.verification && t.integration !== "source" && t.build?.validation !== "source")
    requireCoverage(next2);
}
function install2(t, p) {
  if (p.cases) define(t, { cases: p.cases });
}
function repairDefinition(t, history) {
  const change = t.changes?.at(-1);
  ensure(
    !t.candidate && !t.casePlan && !t.caseReport && !t.approval && !t.changeDraft && ["build", "fix"].includes(t.stage),
    "仅修复尚未提交候选的既有变更"
  );
  ensure(
    ![t.jobs, t.handoffs, t.checkStop, t.slotWait, t.accountWait, t.opsRunning, t.workspaceWait].some(
      nonempty
    ),
    "存在待核对任务，不写入"
  );
  ensure(
    change && change.version + 1 === t.version && equal(change.criteria, t.criteria) && equal(change.prior, t.criteria),
    "未找到对应版本的原始变更"
  );
  if (!change) throw new DomainError("未找到对应版本的原始变更");
  const matches2 = history.filter(
    (e) => e.op === "change" && e.item === t.item && e.version === change.version && e.reviewed === true && e.risk === "low" && !e.required && e.cases && ["origin", "criteria", "affected", "note", "impact"].every(
      (k) => equal(Reflect.get(e, k), Reflect.get(change, k))
    )
  );
  const last = matches2.at(-1);
  if (!last?.cases) throw new DomainError("变更未核实或同版本有冲突，不能自动恢复");
  ensure(
    matches2.every((e) => equal(e.cases, last.cases)),
    "变更未核实或同版本有冲突，不能自动恢复"
  );
  const prior = history.filter(
    (e) => e.item === t.item && e.version === change.version && e.cases && ["build", "candidate"].includes(e.op) && e.rev < last.rev
  ).at(-1);
  if (!prior?.cases) throw new DomainError("原用例集合不一致");
  ensure(equal(Object.keys(prior.cases).sort(), Object.keys(last.cases).sort()), "原用例集合不一致");
  const restored = [], cases = structuredClone(t.cases || {});
  for (const [id, c] of Object.entries(last.cases)) {
    if (cases[id]) {
      ensure(equal(cases[id], c) && equal(prior.cases[id], c), "现有定义不一致，停止修复");
      continue;
    }
    ensure(
      change.affected.includes(c.ac) && invalidChannels.has(prior.cases[id].via) && !invalidChannels.has(c.via) && equal({ ...prior.cases[id], via: c.via }, c),
      "仅允许恢复原变更已明确的渠道更正"
    );
    restored.push(id);
    cases[id] = c;
  }
  ensure(Object.keys(cases).length === Object.keys(last.cases).length, "范围已有新增内容");
  const updated = { ...t, cases };
  define(updated, { cases });
  requireCoverage(updated);
  return { updated, restored, origin: last.event };
}
function recoverCases(db, item, rev, apply3 = false) {
  const row = db.one("SELECT data FROM tickets WHERE id=?", item);
  if (!row) throw new DomainError("原事项不存在");
  const t = decodeLedger(row.data);
  if (t.caseRestoration?.version === t.version && !inspectCoverage(t))
    return { item, unchanged: true, rev: t.rev, cases: Object.keys(t.cases ?? {}).length };
  ensure(t.rev === rev, "事项版本变化，请重新读取");
  const events2 = db.all(
    "SELECT data FROM events WHERE item=? AND json_extract(data,'$.version')=? ORDER BY rowid",
    item,
    t.version - 1
  ).map((r) => decodeLedger(r.data));
  const { updated, restored, origin: origin2 } = repairDefinition(t, events2);
  ensure(restored.length, "没有需要修复的定义");
  const saved = t.smoke;
  const preserve = saved?.via === "ui" && restored.every((id) => updated.cases[id].via === "api") && saved.ref === t.lastSmoke?.ref && t.lastSmoke?.status === "PASS" && equal(saved.baseline, current2(t)) && saved.via === kind(updated) && saved.via === kind(t);
  const result3 = {
    item,
    version: t.version,
    rev: t.rev,
    restored,
    cases: Object.keys(updated.cases).length,
    keepSmoke: preserve
  };
  if (!apply3) return result3;
  const at2 = (/* @__PURE__ */ new Date()).toISOString(), token = (0, import_node_crypto4.randomUUID)(), audit = {
    op: "restore-case-definitions",
    event: token,
    item,
    rev: t.rev,
    version: t.version,
    restored,
    origin: origin2,
    smokeRef: preserve ? saved.ref : null
  };
  updated.caseRestoration = { ...audit, cases: structuredClone(updated.cases) };
  updated.rev++;
  updated.updated = at2;
  updated.next = "已按核实过的原始变更恢复用例，独立验收尚未执行。先核实原卡状态和运行基线。";
  ensure(
    db.run(
      "UPDATE tickets SET data=? WHERE id=? AND data=?",
      encodeLedger(updated, { escapeUnicode: false, sortKeys: true }),
      item,
      row.data
    ).changes === 1,
    "事项已变化"
  );
  db.run("INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)", token, item, at2, encodeLedger(audit));
  return { ...result3, rev: updated.rev };
}

// scheduler/ops_guard.ts
var import_node_util6 = require("node:util");
var OPS3 = ["ops-review", "ops-take", "ops-result", "ops-drop"];
var ACTS = {
  jenkins: { deploy: "构建并部署", rebuild: "重新构建并部署", configure: "修改流水线" },
  k8s: { restart: "重启", deploy: "更新镜像", rollback: "回滚", scale: "调整副本", configure: "修改配置" }
};
var FIELDS3 = ["targetEnv", "system", "component", "operation", "revision", "change", "impact"];
var BASE = /* @__PURE__ */ new Set(["event", "op", "rev", "item", "version"]);
var reserved = /* @__PURE__ */ new Set([
  "jenkins",
  "kubectl",
  "k8s",
  "kubernetes",
  "kubesphere",
  "deployment",
  "deploy",
  "ops",
  "rollout"
]);
function dispatch_guard(x) {
  if (x.op !== "reserve") return null;
  if (["jenkins", "k8s", "kubesphere", "kubernetes"].includes(
    String(x.system ?? "").trim().toLowerCase()
  ))
    ensure(x.environmentMode === "read" && x.dataMode !== "write", "岗位管理站点仅可只读核查");
  const labels = [String(x.buildTool ?? ""), String(x.environmentMode ?? "")];
  for (const resource of x.resources ?? []) {
    const raw = String(resource);
    const split = raw.indexOf(":");
    const kind2 = split === -1 ? raw : raw.slice(0, split);
    labels.push(kind2);
    if (["service", "builder"].includes(fold(kind2.trim())))
      labels.push(raw.slice(split + 1).split("/")[0]);
  }
  ensure(
    !labels.some((s) => reserved.has(fold(s.trim()))) && !["operation", "ops", "permit", "deploy", "opsApproval"].some((k) => Object.hasOwn(x, k)),
    "岗位只读核查 Jenkins/K8s。实际变更由本单负责人在原卡逐次询问用户，使用 ops-review，不通过 reserve 授权"
  );
  return null;
}
var onlyFields = (x, fields2) => Object.keys(x).every((k) => BASE.has(k) || fields2.includes(k));
function target(db, t, x) {
  ensure(onlyFields(x, x.op === "ops-take" ? [...FIELDS3, "request"] : FIELDS3), "变更申请仅允许登记指定字段");
  const system = safeText(x.system, 128);
  const operation = safeText(x.operation, 128);
  const component = safeText(x.component, 128);
  const targetEnv = safeText(x.targetEnv, 128);
  const revision = safeText(x.revision, 128);
  const change = safeText(x.change, 240);
  const impact = safeText(x.impact, 240);
  ensure(
    Object.hasOwn(ACTS, system) && Object.hasOwn(ACTS[system], operation),
    "未知系统或动作，请核对变更范围"
  );
  ensure(["backend", "frontend"].includes(component), "逐项确认目标组件");
  if (!t.projectId) throw new ValueError("实际环境变更需绑定项目");
  const projectId = t.projectId;
  const env = lookup(db, {
    projectId,
    environment: targetEnv,
    system
  });
  const site = env.systems[system];
  ensure(
    site?.access === "read-only" && site.mutation === "ask-each-time",
    "站点配置不允许按次确认，保持只读"
  );
  const base = {
    projectId,
    system,
    operation,
    component,
    targetEnv,
    revision,
    change,
    impact,
    site: site.entry,
    entry: env.entry
  };
  if (system === "jenkins") {
    const job = site.jobs?.[component];
    ensure(
      job && !job.split("/").some((k) => k === "." || k === "..") && /^(?:\/job\/[A-Za-z0-9_.-]+)+\/$/.test(job),
      "缺少已登记的 Jenkins 作业"
    );
    ensure(
      /^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(revision),
      "使用完整目标 Git 提交或配置摘要，不用浮动分支代替版本"
    );
    return {
      ...base,
      job,
      branchParameter: site.branchParameter ?? null,
      release: site.release?.[component] ?? null
    };
  }
  const deployment = site.workloads?.[component];
  const { cluster, namespace, workspace } = site;
  ensure(deployment && cluster && namespace && workspace, "此环境没有对应工作负载，禁止推测");
  ensure(
    /^(?:sha256:)?[0-9a-fA-F]{64}$/.test(revision),
    "使用完整目标镜像或配置摘要，重启、扩缩容用现有版本摘要"
  );
  return { ...base, cluster, namespace, workspace, deployment };
}
function ready2(t, data) {
  return !unmet(t, new Map(data.map((row) => [row.item, row]))).length;
}
function ask(db, t, x) {
  ensure(
    t.projectId && t.coordinatorChat && t.run && t.mode === "delivery" && ["plan", "build", "fix", "test"].includes(t.stage) && ![t.changeDraft, t.recoveryLimit, t.verification, pending(t)].some(nonempty) && ready2(t, readTasks(db)),
    "实际环境变更需绑定交付事项、项目和协调人，先处理依赖、待审事项及单岗验证"
  );
  ensure(!busy2(t), "已有本次授权或未核实的操作，先对账");
  const p = target(db, t, x);
  const dest = p.job || [p.workspace, p.cluster, p.namespace, p.deployment].join("/");
  const artifact = [p.projectId, p.targetEnv, p.entry, p.site, dest, p.revision].join(" · ");
  const note = [ACTS[p.system][p.operation], p.component, p.change].join(" · ") + "。影响为 " + p.impact + "。仅本次，重试需重问。";
  return start(t, { artifact, note }, "operations", {
    target: p,
    coordinator: t.coordinatorChat,
    run: t.run,
    candidate: t.candidate ?? ""
  });
}
function decided(t, a, choice2) {
  if (!a.coordinator || a.coordinator !== t.coordinatorChat || !a.run || a.run !== t.run)
    throw new ValueError("负责人或 Run 变化，重新确认");
  if (choice2 === "approve") {
    if (!a.target || a.candidate == null) throw new ValueError("目标、版本或执行现场变化，禁止沿用批准");
    t.opsGrant = {
      request: a.id,
      target: a.target,
      version: a.version,
      candidate: a.candidate,
      coordinator: a.coordinator,
      run: a.run,
      stage: a.prior,
      approvedAt: Date.now() / 1e3
    };
    t.next = "本次变更获准。核对现场后用 ops-take 一次，未执行不能报成功";
  } else t.next = "本次不更新环境，保留原需求。若需调整范围须重问";
  return null;
}
function busy2(t) {
  return nonempty(t.opsRunning) ? t.opsRunning : t.opsGrant;
}
function locks(db, p) {
  const cfg = select(db, p.projectId, p.targetEnv);
  return ["env/" + p.targetEnv, ...cfg.services].map((v) => key4("service:" + v));
}
function apply(db, t, x, data) {
  if (x.op === "ops-review") {
    if (!db) throw new ValueError("请先核实环境登记");
    return ask(db, t, x);
  }
  const request2 = val(x, "request");
  if (x.op === "ops-result") {
    const running = t.opsRunning;
    if (!onlyFields(x, ["request", "outcome", "note"]) || running?.request !== request2)
      throw new ValueError("仅本次已取用操作可核对结果");
    ensure(["succeeded", "failed", "not-started"].includes(x.outcome), "结果未知请先只读核对，禁止重发");
    t.next = safeText(x.note);
    t.lastOperation = { ...running, outcome: x.outcome, evidence: t.next };
    delete t.opsRunning;
    return null;
  }
  const grant = t.opsGrant;
  if (!grant || grant.request !== request2)
    throw new ValueError("未获本次明确确认、请求失效或已取用，请先核对原卡");
  if (x.op === "ops-drop") {
    ensure(onlyFields(x, ["request", "note"]), "仅记录放弃原因");
    t.next = safeText(x.note);
    delete t.opsGrant;
    return null;
  }
  if (!db) throw new ValueError("请先核实环境登记");
  const p = target(db, t, x);
  ensure(
    (0, import_node_util6.isDeepStrictEqual)(grant.target, p) && grant.version === t.version && grant.run === t.run && grant.stage === t.stage && grant.candidate === t.candidate && grant.coordinator === t.coordinatorChat && ![t.jobs, waits(t), t.checkStop].some(nonempty) && ready2(t, data),
    "目标、版本或执行现场变化，禁止沿用批准"
  );
  const age = Date.now() / 1e3 - grant.approvedAt;
  ensure(age >= 0 && age <= 900, "本次确认超过 15 分钟，放弃后重新询问");
  const services2 = locks(db, p);
  for (const other of data) {
    const active2 = [...Object.values(other.jobs ?? {}).map((j) => j.resources), ...fences([other])];
    if (other.opsRunning && nonempty(other.opsRunning)) active2.push(other.opsRunning.resources);
    ensure(
      active2.every((group) => group && !group.some((r) => services2.some((s) => overlap(s, r)))),
      "目标环境正在使用，先等待释放"
    );
  }
  t.opsRunning = { ...grant, resources: services2, takenAt: now() };
  delete t.opsGrant;
  t.next = "仅本单负责人可按已确认范围执行一次，结果未知先对账，不重发";
  return null;
}
function guard2(t, x) {
  dispatch_guard(x);
  if (busy2(t)) {
    const allowed4 = nonempty(t.opsRunning) ? ["sync", "note", "ops-result"] : ["sync", "note", "ops-drop", "ops-take", "cancel"];
    ensure(
      allowed4.includes(x.op),
      "当前有待取用授权或执行结果待核对。未执行用 ops-drop 放弃，已取用用 ops-result 登记事实"
    );
    if (x.op === "cancel") delete t.opsGrant;
  }
  return null;
}

// scheduler/routing-evidence.ts
function track_scope(t, j) {
  if (j.jointCheck || !t.smallBatch || !["build", "fix"].includes(t.stage) || !j.scope?.length) return null;
  const scope2 = j.scope;
  for (const resource of j.resources ?? []) {
    if (!resource.startsWith("file:")) continue;
    const impact = t.sourceImpact ??= {};
    const ids = impact[resource] ??= [];
    for (const id of scope2) if (!ids.includes(id)) ids.push(id);
  }
  return null;
}
function joint(t) {
  const groups = /* @__PURE__ */ new Map();
  const add2 = (key9, ids) => {
    const entries3 = groups.get(key9) ?? /* @__PURE__ */ new Set();
    for (const id of ids) entries3.add(id);
    groups.set(key9, entries3);
  };
  if (t.smallBatch) {
    for (const [ac, areas] of Object.entries(t.touches ?? {})) for (const area of areas) add2(area, [ac]);
    for (const [path2, ids] of Object.entries(t.sourceImpact ?? {}))
      if (ids.length > 1) add2("共同文件 · " + path2.split("/").at(-1), ids);
  }
  const shared2 = [...groups].filter(([, ids]) => ids.size > 1).map(([key9, ids]) => [key9, [...ids]]);
  return Object.fromEntries([...shared2, ...(t.jointReasons ?? []).map((k) => [k, [...t.criteria]])]);
}
var dimensions = /* @__PURE__ */ new Set(["logic", "layout", "flow", "result"]);
var dictionary2 = (v) => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Set) && !Buffer.isBuffer(v);
function assess(t, x) {
  const { result: result3, observations: observations2 = {}, jointEvidence = {}, passed = [], failed: failed2 = [] } = x;
  ensure(dictionary2(observations2) && dictionary2(jointEvidence), "按验收编号和关联点提供证据");
  const groups = joint(t);
  ensure(
    Object.keys(observations2).every((k) => t.criteria.includes(k)) && Object.keys(jointEvidence).every((k) => Object.hasOwn(groups, k)),
    "证据不属于本轮验收范围"
  );
  for (const entries3 of Object.values(observations2)) {
    ensure(
      dictionary2(entries3) && Object.keys(entries3).length > 0 && Object.keys(entries3).every((k) => dimensions.has(k)),
      "验收维度不正确"
    );
    for (const text5 of Object.values(entries3)) safeText(text5, 500);
  }
  for (const text5 of Object.values(jointEvidence)) safeText(text5, 500);
  if (result3 === "PASS") {
    const checks = Object.entries(t.checks ?? {});
    for (const [key9, required3] of checks) {
      const dimensions2 = [...new Set(required3)].filter((k) => k !== "result");
      const missing2 = dimensions2.filter((k) => !Object.hasOwn(observations2[key9] ?? {}, k));
      ensure(!missing2.length, key9 + " 尚缺 " + missing2.sort().join(","));
      if (checks.length > 1 && !dimensions2.length)
        ensure(Object.hasOwn(observations2, key9), key9 + " 缺可核实结果");
    }
    const missing = Object.keys(groups).filter((k) => !Object.hasOwn(jointEvidence, k));
    ensure(!missing.length, "待补本轮关联验证 · " + missing.join("、"));
  }
  ensure(
    Array.isArray(passed) && Array.isArray(failed2) && [...passed, ...failed2].every((k) => t.criteria.includes(k)),
    "核对本批验收编号"
  );
  ensure(!passed.some((k) => failed2.includes(k)), "同一项不能同时通过和失败");
  t.assessment = {
    result: result3,
    candidate: t.candidate,
    version: t.version,
    testRef: t.testRef ?? null,
    observations: observations2,
    jointEvidence,
    failed: failed2,
    passed
  };
  return null;
}
function compare2(x) {
  const { metrics, options: options5 } = x;
  if (!Array.isArray(metrics) || metrics.length < 1 || metrics.length > 6 || !Array.isArray(options5) || options5.length !== 2)
    throw new ValueError("小试只比较两个可行方案和 1 至 6 个可测维度");
  const names3 = /* @__PURE__ */ new Set();
  const weights = metrics.map((m) => {
    if (!dictionary2(m) || typeof m.weight !== "number" || !Number.isSafeInteger(m.weight) || m.weight < 1 || m.weight > 100)
      throw new ValueError("维度名称须唯一、权重为 1 至 100 整数");
    names3.add(safeText(m.name));
    return m.weight;
  });
  ensure(names3.size === metrics.length, "维度名称须唯一、权重为 1 至 100 整数");
  const scores = /* @__PURE__ */ new Map();
  for (const option of options5) {
    if (!dictionary2(option) || !Array.isArray(option.scores) || option.scores.length !== weights.length)
      throw new ValueError("按相同量表打分 1 至 5");
    const points = option.scores.reduce((total, score, i) => {
      if (typeof score !== "number" || !Number.isSafeInteger(score) || score < 1 || score > 5)
        throw new ValueError("按相同量表打分 1 至 5");
      return total + score * weights[i];
    }, 0);
    safeText(option.proof);
    scores.set(safeText(option.name, 64), points);
  }
  ensure(scores.size === 2, "请给两个不同的方案");
  const [a, b] = scores;
  return { scores: Object.fromEntries(scores), preferred: a[1] === b[1] ? null : a[1] > b[1] ? a[0] : b[0] };
}

// scheduler/routing-brief.ts
var VIEWS = {
  需求分析师: ["requirements", "prototype", "baseline"],
  前端工程师: ["requirements", "prototype", "contract", "plan", "baseline"],
  后端工程师: ["requirements", "sql", "contract", "plan", "baseline"],
  代码审查工程师: ["requirements", "contract", "sql", "architecture", "plan", "baseline"],
  测试工程师: ["requirements", "prototype", "sql", "contract", "baseline"],
  文档工程师: ["requirements", "prototype", "contract", "baseline"]
};
var OUTPUT = {
  前端工程师: "交互与布局、实际请求和可见结果",
  后端工程师: "契约、数据和必要边界的实测结果",
  需求分析师: "范围、可观察验收项和剩余问题",
  架构师: "依据、取舍、落点、验证与回退",
  文档工程师: "与已验版本一致的交付位置",
  代码审查工程师: "只读核实本轮代码差异、风险和修复证据，按稳定问题编号登记",
  测试工程师: "同版逐项预期与实际，合并所有已知阻塞点"
};
function scope(t, x, role2) {
  const { scope: ids = t.criteria } = x;
  ensure(
    Array.isArray(ids) && ids.length && ids.every((k) => t.criteria.includes(k)) && ids.length === new Set(ids).size,
    "派工范围超出本批验收项"
  );
  if (t.stage === "test" && role2 === t.tester || role2 === t.verification?.role)
    ensure(
      t.criteria.every((k) => ids.includes(k)),
      "实测和自测须覆盖当前完整验收范围"
    );
  return x.scope ? [...ids] : null;
}
function limit_worker(x, parent) {
  if (!parent) throw new ValueError("辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位");
  const ids = parent.scope;
  if (ids?.length) {
    if (!Object.hasOwn(x, "scope")) x.scope = ids;
    ensure(
      x.scope?.every((k) => ids.includes(k)),
      "辅助步骤超出主岗验收范围"
    );
  }
  const selected2 = parent.include ?? VIEWS[parent.role] ?? DOCUMENTS;
  ensure(
    (x.include ?? []).every((k) => selected2.includes(k)),
    "辅助步骤超出主岗材料范围"
  );
  return null;
}
function brief3(t, j) {
  const ids = j.scope?.length ? j.scope : t.criteria;
  const strategy = t.strategy ?? {};
  const { role: role2 } = j;
  const selected2 = j.include ?? (role2 === "Worker" ? [] : VIEWS[role2] ?? DOCUMENTS);
  const docs = Object.fromEntries(
    Object.entries(strategy.materials ?? {}).filter(([k]) => selected2.includes(k))
  );
  const result3 = {
    criteria: ids,
    materials: docs,
    goal: OUTPUT[role2] ?? "本次子步骤的事实与证据",
    engine: j.engine ?? {},
    stage: t.stage,
    operations: "Jenkins/K8s 只读。需更新先交本单负责人逐次询问用户。"
  };
  if (strategy.workType === "maintenance") {
    if (!t.maintenance) throw new ValueError("缺少字段 maintenance");
    result3.goal = "原生 Git 仅按授权维护，保留索引与本地修改，不改业务、不推送、不切分支。回传实际 HEAD、提交清单及一致性证据。";
    result3.maintenance = Object.fromEntries(Object.entries(t.maintenance).filter(([k]) => k !== "index"));
    return result3;
  }
  if (["前端工程师", "后端工程师"].includes(role2) && ["build", "fix"].includes(t.stage) && t.workspace?.mode === "write") {
    result3.commit = "有提交授权时由本岗在 release 前用 rd.cjs commit <ref> 按功能分批本地提交，限定本岗文件。单岗自测先完成前后观测。";
    result3.local = "本机项目更新无需另问。按派工独占环境后按需启停，回传版本、主路径实测和未验项。联调复用本单原岗。";
  }
  if (role2 === OPS) {
    result3.goal = j.restartFor ? "仅执行本机重启验证，按 localRestart 核实后重启同一产物，保留原始参数并反馈 services。" : "本机组件先核版本、进程、健康和现有回执，只更新有差异的组件。按 context-manager 回传 services。远程只读。";
    result3.materials = {};
  }
  if (nonempty(t.services)) result3.services = services(t);
  if (nonempty(t.cases) && role2 !== OPS)
    result3.cases = Object.fromEntries(Object.entries(t.cases ?? {}).filter(([, v]) => ids.includes(v.ac)));
  if (j.accountPool)
    result3.loginRule = "仅在内存使用本次已分配身份，禁止输出账号池、登录参数和表单值。无法安全填充则报告阻塞。";
  if (role2 === "测试工程师" && t.stage === "test") {
    const usage2 = Object.fromEntries(
      Object.entries(t.usage ?? {}).filter(([, v]) => v.ac.some((k) => ids.includes(k))).map(([k, v]) => [k, v.text])
    );
    if (nonempty(usage2)) result3.usage = usage2;
    else if (nonempty(t.caseSource?.usage)) result3.usage = t.caseSource?.usage;
    result3.goal = "按用例先走真实主路径，回传操作、预期、实际和证据。默认黑盒，阻塞先反馈，源码定位交开发岗。页面必验动作缺证不得报通过。";
  }
  if (["前端工程师", "测试工程师"].includes(role2))
    result3.browser = "涉及网页才用。遵守项目指定工具和账号池。普通页面优先 Orca 内置浏览器，固定 --page，按需独立 Profile，用完回收。不重建浏览器框架。";
  const review4 = t.review ?? {};
  const awaiting = review4.steps?.find((step2) => !Object.hasOwn(review4.accepted ?? {}, step2));
  const implicit = !review4.steps?.length && ["delivery", "amend"].includes(strategy.workType ?? "delivery") && (Object.hasOwn(docs, "prototype") || review4.hasUI);
  if (t.stage === "plan" && role2 === "前端工程师" && (awaiting === "prototype" || awaiting === "experience" || implicit)) {
    result3.prototype = {
      runner: "原型自检优先 Orca 原生命令，项目指定工具优先。",
      steps: "如需制作原型，实际点击主路径，核对关键结果、明显错位和控制台后直接交用户确认。按明确要求补查，不写测试套件、不派测试。",
      guide: "~/.agents/skills/prototype-design/SKILL.md"
    };
    if (!Object.hasOwn(j, "include") && strategy.materials && Object.hasOwn(strategy.materials, "architecture"))
      result3.materials.architecture = strategy.materials.architecture;
  }
  if (nonempty(t.checks)) result3.checks = Object.fromEntries(ids.map((k) => [k, t.checks?.[k] ?? ["result"]]));
  const groups = joint(t);
  if (["test", "fix", "diagnose"].includes(t.stage) && t.repair) {
    const failed2 = new Set(t.repair.failed);
    const related = Object.values(groups).filter((group) => group.some((k) => failed2.has(k)));
    result3.focus = ids.filter((k) => failed2.has(k) || related.some((g) => g.includes(k)));
  }
  if (["test", "fix"].includes(t.stage) || nonempty(t.verification)) {
    const selected3 = Object.entries(groups).filter(([, v]) => v.some((k) => ids.includes(k)));
    if (selected3.length) result3.joint = Object.fromEntries(selected3);
  }
  brief2(t, j, result3);
  return result3;
}
function compact(t, j, out) {
  const result3 = Object.assign(out, brief3(t, j));
  if (out.workspace)
    out.workspace = Object.fromEntries(
      Object.entries(out.workspace).filter(
        ([k]) => ["kind", "path", "mode", "branch", "head", "base"].includes(k)
      )
    );
  if (out.skillVersion)
    out.skillVersion = Object.fromEntries(Object.entries(out.skillVersion).filter(([k]) => k !== "files"));
  out.instruction = j.instruction || j.checkpoint?.next || "";
  return result3;
}

// scheduler/routing_policy.ts
function plan2(t, x) {
  configure2(t, x);
  define(t, x);
  reasons2(t, x);
  if (x.trial && nonempty(x.trial)) t.comparison = compare2(x.trial);
  return null;
}
function reasons2(t, x) {
  if (Object.hasOwn(x, "jointReasons")) {
    const reasons4 = x.jointReasons;
    if (!Array.isArray(reasons4) || !reasons4.length) throw new ValueError("关联验证填写实际影响点");
    t.jointReasons = [.../* @__PURE__ */ new Set([...t.jointReasons ?? [], ...reasons4.map((k) => safeText(k, 120))])].sort();
  }
  return null;
}
function defaults2(t, criteria) {
  if (t.checks) {
    for (const ac of criteria) if (!Object.hasOwn(t.checks, ac)) t.checks[ac] = ["result"];
  }
}
function configure2(t, x, criteria) {
  const ids = criteria?.length ? criteria : t.criteria ?? [];
  for (const key9 of ["checks", "touches"]) {
    const values2 = Object.hasOwn(x, key9) ? x[key9] : {};
    if (!dictionary2(values2) || !Object.keys(values2).every((ac) => ids.includes(ac)))
      throw new ValueError("按本次验收编号登记 " + key9);
    for (const [ac, list] of Object.entries(values2)) {
      ensure(
        Array.isArray(list) && list.length && list.every((i) => typeof i === "string"),
        "验收维度或影响点需要非空数组"
      );
      if (key9 === "checks")
        ensure(
          list.every((i) => dimensions.has(i)),
          "可用 logic、layout、flow 或 result"
        );
      const target2 = t[key9] ??= {};
      const current4 = Object.hasOwn(target2, ac) ? target2[ac] : [];
      const prior = key9 === "checks" && current4.length === 1 && current4[0] === "result" ? [] : current4;
      target2[ac] = [.../* @__PURE__ */ new Set([...prior, ...list.map((k) => safeText(k, 100))])];
    }
  }
  defaults2(t, ids);
  return null;
}
function begin(t, x) {
  t.strategy = route(x);
  ensure(!(x.smallBatch && t.strategy.exposure === "high"), "高风险事项不加入小改合批");
  if (x.intakeId || Object.hasOwn(x, "checks")) t.checks = {};
  configure2(t, x);
  return null;
}
function reset2(t, x, nextBatch = false) {
  for (const field3 of [
    "caseReport",
    "casePlan",
    "caseSource",
    "usage",
    "transfer",
    "integration",
    "sourceReason",
    "developers",
    "smoke",
    "caseRestoration",
    "lastSmoke",
    "regressions",
    "navigation",
    "assessment",
    "comparison"
  ])
    Reflect.deleteProperty(t, field3);
  if (nextBatch) {
    delete t.cases;
    delete t.sourceImpact;
    delete t.jointReasons;
    delete t.touches;
    delete t.checks;
    const follow = t.nextPolicy ?? {};
    delete t.nextPolicy;
    t.strategy = route(follow);
    if (Object.hasOwn(follow, "checks")) t.checks = {};
    configure2(t, follow, t.nextBatch);
  } else {
    const current4 = new Set(t.criteria);
    const affected = new Set(x.affected ?? []);
    if (t.cases)
      t.cases = Object.fromEntries(
        Object.entries(t.cases).filter(([, v]) => current4.has(v.ac) && !affected.has(v.ac))
      );
    if (t.sourceImpact)
      t.sourceImpact = Object.fromEntries(
        Object.entries(t.sourceImpact).map(([k, ids]) => [k, ids.filter((id) => current4.has(id))])
      );
    for (const key9 of ["touches", "checks"])
      if (t[key9]) t[key9] = Object.fromEntries(Object.entries(t[key9]).filter(([ac]) => current4.has(ac)));
    configure2(t, x);
  }
  return null;
}
function extend2(t, x, queued2) {
  const target2 = queued2 ? t.nextPolicy ??= t.intakeId ? { checks: {} } : {} : t;
  configure2(target2, x, x.criteria);
  defaults2(target2, queued2 ? t.nextBatch ?? [] : t.criteria);
  return null;
}

// scheduler/review-card.ts
function ask2(cli2, exe, n, a, version2) {
  ensure(Object.hasOwn(LABELS, a.step), "审批节点无效");
  const label2 = a.workflowSkip ? "跳过指定流程节点" : LABELS[a.step];
  const title2 = "#" + n + " · v" + a.version + " · " + label2;
  const cancel2 = a.workflowSkip ? "保留原流程" : a.step === "choice" ? "放弃本方案" : a.step === "change" ? "放弃本次变更" : a.step === "operations" ? "本次不更新" : "取消需求";
  const msg = [
    title2,
    a.summary,
    (a.step === "choice" ? "建议 · " : "材料 · ") + a.artifact,
    "审批编号 · " + a.id
  ].join("\n");
  cli2(
    exe,
    "bot",
    "item",
    "set",
    n,
    "--expected-version",
    version2,
    "--status",
    "needs-you",
    "--comment",
    msg,
    "--ask",
    "是否同意本次" + label2 + "?",
    "--option",
    "同意",
    "--option",
    "打回修改",
    "--option",
    "暂缓",
    "--option",
    cancel2
  );
  return null;
}
function update2(cli2, exe, card2, out) {
  const { board, scopeUpdate } = out;
  let msg = board.next;
  let opts = board.status === "canceled" ? ["--reason", msg] : [];
  if (scopeUpdate) {
    ensure(Object.hasOwn(card2, "doneMeans"), "请核实原卡验收条件");
    msg += "。本次影响 · " + scopeUpdate.impact;
    const goal = (card2.doneMeans || "").trimEnd() + "\n当前生效 v" + out.version + " · " + scopeUpdate.criteria.join("、");
    opts = ["--done-means", goal];
  }
  cli2(
    exe,
    "bot",
    "item",
    "set",
    out.item,
    "--expected-version",
    card2.version,
    ...opts,
    "--status",
    board.status,
    "--comment",
    msg
  );
  return null;
}

// scheduler/approval.ts
function intent(t) {
  const a = t.approval;
  if (a) return { awaiting: "user", reviewStep: a.step, request: a.id, artifact: a.artifact };
  if ([t.handoffs, t.recoveryLimit, t.slotWait, t.accountWait, t.jobs].some(nonempty)) return {};
  if (nonempty(t.changeDraft) && !HOLD.has(t.stage) && !CLOSED.has(t.stage))
    return { awaiting: "change-review" };
  const step2 = pending(t);
  if (t.stage === "plan" && step2 && !nonempty(t.workspaceWait))
    return { nextAction: "prepare-review", reviewStep: step2 };
  if (["plan", "build", "test", "fix"].includes(t.stage) && !step2 && !t.workspaceWait && !busy2(t) && workflowNext(t.workflow)?.reviewStep)
    return { nextAction: "prepare-review", reviewStep: "workflow" };
  return {};
}
function guard3(t, x) {
  const { op } = x;
  const step2 = pending(t);
  const prior = x.job ? waits(t)[x.job.trim()] : void 0;
  const writes = (v) => v?.buildTool || v?.dataMode === "write" || v?.dataMode === "create" || v?.resources?.some((k) => k.trim().toLowerCase().startsWith("file:"));
  const authors = revisionRoles(t.workflow);
  const revision = op === "reserve" && x.role && authors.includes(x.role);
  const commitRevision = op === "commit" && x.job && authors.includes(t.jobs[x.job]?.role);
  if (!revision && !commitRevision && workflowNext(t.workflow)?.reviewStep && (op === "reserve" && (writes(x) || writes(prior)) || ["build", "candidate", "commit", "integrate", "adopt", "reconcile-branch"].includes(op) || op === "verdict" && x.result === "PASS"))
    throw new ValueError("当前流程确认尚未完成，先提交本步材料并核实用户答复");
  if (nonempty(t.approval)) {
    ensure(
      ["answer", "sync", "note", "cancel", "guides", "authority"].includes(op),
      "等待本次明确答复，不能代批或直接恢复"
    );
    if (op === "cancel") ensure(x.wholeTask === true, "需明确取消整单，审批选项使用 answer");
  }
  if (nonempty(t.changeDraft)) {
    if ([
      "build",
      "commit",
      "candidate",
      "integrate",
      "verdict",
      "reserve",
      "append",
      "revise",
      "review",
      "ruling",
      "review-decision"
    ].includes(op) && !(op === "reserve" && x.role && Object.hasOwn(t.handoffs ?? {}, x.role)))
      throw new ValueError("先核对待处理的增量，保留原实现");
    if (op === "cancel")
      ensure(x.wholeTask === true, "如需取消整单请核实用户选择；仅放弃增量用 change 重新提交后答复");
  }
  if (step2 && ["build", "commit", "candidate", "integrate", "adopt", "reconcile-branch"].includes(op))
    throw new ValueError("先完成本单审批 · " + LABELS[step2]);
  if (op === "build" && ["L", "XL"].includes(t.review?.size ?? ""))
    ensure(
      x.verification === void 0 || x.verification === "independent" || x.verification === "design",
      "较大研发交付保留独立验收"
    );
  if (step2 && op === "reserve") {
    if (t.stage === "plan" && ["prototype", "experience"].includes(step2))
      ensure(x.role !== "测试工程师", "原型由前端自检后交负责人按授权核实，不派测试工程师");
    ensure(
      t.stage === "plan" && x.dataMode !== "write" && !x.buildTool && !(x.resources ?? []).some((k) => k.trim().toLowerCase().startsWith("file:")),
      "待审时只做分析、设计和独立原型，不写业务源码"
    );
  }
  if (op === "revise" && t.projectId)
    ensure(
      ["plan", "queued"].includes(t.stage) && !nonempty(t.review?.accepted),
      "已有审批或正在实施，请使用 change 增量变更"
    );
  if (op === "append" && t.review?.steps?.length)
    throw new ValueError("审批范围内的变更走 change，保留原有结论");
  return null;
}
function review(t, x) {
  const step2 = val(x, "step");
  if (step2 === "workflow") {
    const stage = workflowNext(t.workflow);
    ensure(
      stage?.reviewStep === "workflow" && !pending(t) && t.run && ["plan", "build", "test", "fix"].includes(t.stage),
      "核对当前流程的待确认步骤和原有审批"
    );
    return start(t, x, step2, { workflowIndex: stage?.index, workflowRevision: stage?.revision });
  }
  ensure(step2 === pending(t) && t.stage === "plan" && t.run, "审批阶段不符或已确认");
  return start(t, x, step2);
}
function delta(t, x) {
  ensure(
    t.projectId && ["build", "test", "fix", "plan", "diagnose", "escalate"].includes(t.stage) && ![t.recoveryLimit, t.integrationOwner, t.workspaceWait].some(nonempty),
    "当前不能应用新范围，先记录影响并核实执行现场"
  );
  const criteria = names(x, "criteria");
  ensure(!criteria.some((k) => t.nextBatch?.includes(k)), "下一批项目不能重复计入");
  const proposal = {
    criteria,
    impact: val(x, "impact", 500),
    note: val(x, "note", 600),
    affected: names(x, "affected"),
    origin: val(x, "origin", 240)
  };
  const original = new Set(t.criteria);
  const incoming = new Set(criteria);
  const affected = new Set(proposal.affected);
  ensure(
    proposal.affected.every((k) => original.has(k) || incoming.has(k)),
    "标明受影响的验收项"
  );
  ensure(
    [...original, ...incoming].every((k) => original.has(k) === incoming.has(k) || affected.has(k)),
    "新增、移除项必须纳入影响范围"
  );
  for (const k of ["touches", "checks"]) if (Object.hasOwn(x, k)) proposal[k] = x[k];
  const draft = t.changeDraft;
  if (Object.hasOwn(x, "cases")) proposal.cases = x.cases;
  else if (draft?.proposal.cases && ["criteria", "affected", "origin", "impact"].every(
    (k) => (0, import_node_util7.isDeepStrictEqual)(draft.proposal[k], proposal[k])
  ))
    proposal.cases = draft.proposal.cases;
  configure2({ criteria }, proposal);
  validate2(t, proposal);
  const needsReview = !(x.risk === "low" && x.reviewed === true && !x.required && !nonempty(t.review?.accepted) && t.criteria.every((k) => incoming.has(k)));
  if ([t.jobs, t.checkStop, waits(t), t.handoffs].some(nonempty)) {
    ensure(!nonempty(draft), "已有待决变更，核对后合并");
    t.changeDraft = { proposal, required: needsReview };
    t.next = "先完成不受影响的工作，核实受影响派工后处理增量";
    return null;
  }
  delete t.changeDraft;
  if (!needsReview && !draft?.required) return apply_delta(t, proposal);
  return start(t, x, "change", { proposal });
}
function apply_delta(t, p) {
  const changes = t.changes ??= [];
  changes.push({
    version: t.version,
    prior: t.criteria,
    candidate: t.candidate,
    evidence: t.evidence ?? "",
    testRef: t.testRef ?? null,
    stage: t.stage,
    ...p
  });
  t.version++;
  t.criteria = p.criteria;
  t.candidate = "";
  t.evidence = "";
  t.next = "沿用已有实现，仅补变更与相关回归";
  reset2(t, p);
  install2(t, p);
  delete t.build;
  delete t.lastStep;
  reset_check(t);
  if (["plan", "build", "test"].includes(t.stage)) {
    t.stage = t.stage === "plan" ? "plan" : "build";
    t.owner = "研发总负责人";
  } else if (t.repair) {
    delete t.repair.fixRef;
    delete t.repair.diagnoseRef;
    if (t.stage === "escalate") {
      t.stage = "diagnose";
      t.owner = "架构师";
      t.next = "保留缺陷次数，复核本次变更与未解决根因";
    }
  }
  if (t.repair && (t.repair.failed.some((k) => !t.criteria.includes(k)) || t.repair.owner === "测试工程师")) {
    t.stage = "build";
    t.owner = "研发总负责人";
    delete t.repair;
  }
  for (const d of Object.values(t.defects ?? {}))
    if (!t.criteria.includes(d.criterion) && d.state === "open") d.state = "scope-changed";
  return null;
}
function answer(t, x) {
  const a = t.approval;
  if (!a || x.request !== a.id || a.version !== t.version || t.stage !== "decision")
    throw new ValueError("找不到对应的待审版本，迟到答复不执行");
  const choice2 = val(x, "choice");
  ensure(["approve", "revise", "hold", "cancel"].includes(choice2), "答复无效");
  const replyRef = val(x, "replyRef", 240);
  const decisions = t.decisions ??= [];
  ensure(!decisions.some((d) => d.replyRef === replyRef), "答复已经处理");
  const note = val(x, "note", 600);
  decisions.push({ ...a, replyRef, choice: choice2, feedback: note, at: now() });
  if (choice2 === "hold") {
    t.next = "暂缓，保留当前审批与已完成工作";
    return null;
  }
  delete t.approval;
  const { step: step2 } = a;
  t.stage = a.prior;
  t.next = note;
  if (step2 === "operations") return decided(t, a, choice2);
  if (step2 === "choice") {
    t.next = (choice2 === "cancel" ? "放弃本方案，原需求保留" : choice2 === "revise" ? "按用户意见修订本方案" : "按已确认方案继续") + " · " + note;
    return null;
  }
  if (a.workflowSkip) {
    const flow = t.workflow;
    if (!flow || step2 !== "workflow" || a.workflowIndex !== flow.current || a.workflowRevision !== flow.revision)
      throw new ValueError("流程调整已过期");
    if (choice2 === "approve") omit2(flow, a.workflowSkip.role, a.workflowSkip.reason, a.id);
    else t.next = "保留原流程 · " + note;
    return null;
  }
  if (choice2 === "cancel") {
    if (step2 === "change") {
      delete t.changeDraft;
      t.next = "本次增量已取消，原计划继续";
    } else t.stage = "canceled";
    return null;
  }
  if (choice2 === "revise") {
    if (step2 === "workflow") recordStep(t.workflow, { op: "answer", choice: choice2 });
    if (t.review && !t.review.manual?.includes(step2)) (t.review.manual ??= []).push(step2);
    if (step2 === "repair" && t.authority) t.authority.repairUsed = t.version;
    t.next = "原岗位只修订本次材料 · " + note;
    if (step2 === "change") {
      if (!a.proposal) throw new ValueError("缺少字段 proposal");
      t.changeDraft = { proposal: a.proposal, required: true, feedback: note, artifact: a.artifact };
    }
    return null;
  }
  if (step2 === "workflow") {
    const flow = t.workflow;
    if (!flow || a.workflowIndex !== flow.current || a.workflowRevision !== flow.revision || workflowNext(flow)?.reviewStep !== "workflow")
      throw new ValueError("流程确认已过期");
    recordStep(flow, { op: x.op ?? "", choice: x.choice });
  } else if (step2 === "change") {
    if (!a.proposal) throw new ValueError("缺少字段 proposal");
    delete t.changeDraft;
    apply_delta(t, a.proposal);
  } else if (step2 === "repair") {
    const extensions = t.repairExtensions ??= [];
    extensions.push({ request: a.id, rounds: t.rounds, reason: note });
    t.stage = "escalate";
    t.extraRepair = true;
    t.owner = "研发总负责人";
    t.next = "已明确授权一次新方案，负责人核实后裁决";
    delete t.previous;
  } else {
    if (!t.review?.accepted) throw new ValueError("缺少字段 accepted");
    t.review.accepted[step2] = { artifact: a.artifact, request: a.id, version: a.version };
    const next2 = pending(t);
    t.next = next2 ? "准备 · " + LABELS[next2] : "已核实审批，按计划推进";
  }
  return null;
}
function track(t, _x, failed2) {
  const bugs = t.defects ??= {};
  return failed2.map((ac) => {
    let key9 = Object.keys(bugs).find((k) => bugs[k].criterion === ac && bugs[k].state !== "passed");
    if (!key9) {
      key9 = "BUG-" + String(Object.keys(bugs).length + 1).padStart(2, "0");
      bugs[key9] = { criterion: ac, attempts: 0, failures: 0, state: "open" };
    }
    const bug = bugs[key9];
    Object.assign(bug, {
      state: "open",
      candidate: t.candidate,
      version: t.version,
      failures: bug.failures + 1
    });
    return key9;
  });
}
function retry(t) {
  for (const key9 of t.repair?.defects ?? []) {
    const bug = t.defects?.[key9];
    if (!bug) throw new ValueError("缺少字段 " + key9);
    bug.attempts++;
  }
  return null;
}

// host/items.ts
var import_node_path9 = require("node:path");
var cardPath = (cache) => (0, import_node_path9.join)(cache, "bot-items.sqlite");
function nativeStates(cache, owner2) {
  return withDb(cardPath(cache), (db) => {
    const closed = db.columns("items").has("closed_at") ? "closed_at" : "NULL";
    return new Map(
      db.all(
        "SELECT number,status,version," + closed + " ended,updated_at FROM items WHERE owner_bot_id=?",
        owner2
      ).map((r) => [r.number, r])
    );
  });
}
function statusEvents(db, owner2, item) {
  return db.all(
    "SELECT i.status,i.version,i.updated_at updatedAt,i.title,i.chat_id chat,e.id event,e.created_at at, json_extract(e.actor,'$.kind') actor,json_extract(e.data,'$.to') target FROM items i JOIN item_events e ON e.id=(SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status') WHERE i.owner_bot_id=? AND i.number=?",
    owner2,
    item
  );
}

// engine/authority-store.ts
var key6 = "podweft:authority";
function published(db, team2) {
  return policyRow(db, key6, team2) ?? { revision: 0, roles: {} };
}
function snapshotAuthority(db, team2) {
  const current4 = published(db, team2);
  return { revision: 0, roles: current4.roles, ...current4.team ? { team: current4.team } : {} };
}

// scheduler/casebook-model.ts
function required2(t) {
  return !!t.build?.caseDesign && !nonempty(t.verification);
}
function valid3(t) {
  const plan5 = t.casePlan;
  return nonempty(plan5) && at(plan5, "version") === at(t, "version") && at(plan5, "candidate") === at(t, "candidate") && equal(new Set(Object.keys(at(plan5, "steps"))), new Set(Object.keys(at(t, "cases"))));
}
function disposition(t, rows) {
  const cases = at(t, "cases");
  ensure(equal(new Set(Object.keys(rows)), new Set(Object.keys(cases))), "结果缺项，请核对本次范围");
  const counts = {};
  const issues = {};
  for (const [id, row] of Object.entries(rows)) {
    const status4 = at(row, "status");
    ensure(
      status4 !== "PASS" || at(row, "via") === at(cases[id], "via"),
      "证据渠道不符，核实原回执后用 review，不自动结单"
    );
    counts[status4] = (counts[status4] ?? 0) + 1;
    if (status4 !== "PASS") issues[id] = status4;
  }
  for (const result3 of ["FAIL", "BLOCKED", "UNTESTED"]) {
    counts[result3] ??= 0;
    if (counts[result3]) return { result: result3, counts, issues };
  }
  return { result: "PASS", counts, issues };
}

// scheduler/casebook-report.ts
var import_node_crypto6 = require("node:crypto");

// scheduler/casebook-catalog.ts
var import_node_crypto5 = require("node:crypto");
var import_node_fs7 = require("node:fs");
function cell(text5) {
  return escapeHtml(str(text5)).replaceAll("|", "&#124;").replaceAll("\r", "").replaceAll("\n", "<br>");
}
function table(row) {
  return "| " + row.map(cell).join(" | ") + " |";
}
function slug(value) {
  const text5 = str(value);
  const label2 = text5.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 42) || "case";
  return label2 + "-" + (0, import_node_crypto5.createHash)("sha256").update(text5).digest("hex").slice(0, 10);
}
function directoryName(name) {
  if (typeof name !== "string" || !/^[\p{L}\p{N}_-]{1,64}$/u.test(name) || Path(name).isReserved()) {
    throw new ValueError("module 和 feature 用业务模块和功能名，如 catalog、filters");
  }
  return name;
}
function location(db, t, module2, feature) {
  directoryName(module2);
  directoryName(feature);
  const root = Path(at(bound(db, t), "root")).resolve({ strict: true });
  const rel = Path("docs/" + module2 + "/testing/" + feature);
  let folder = joinPath(root, rel);
  ensure(equal(folder.resolve(), folder), "文档路径有重定向，核实项目");
  const ignored = (part2) => gitWithStatus(root, ["check-ignore", "--", joinPath(rel, part2).toPosix()], [0, 1]);
  if (git(root, "ls-files", "--", rel.toPosix()) || !ignored("cases.md") || !ignored("runs/example.md")) {
    const base = joinPath(joinPath(home(db).resolve(), "projects"), at(t, "projectId"));
    folder = joinPath(base, rel);
  }
  ensure(equal(folder.resolve(), folder), "用例路径有重定向");
  return folder;
}
function save(path2, old, data) {
  ensure(equal(path2.resolve(), path2) && !path2.isSymlink(), "不写入重定向文档");
  if (old?.equals(data)) return null;
  path2.parent.mkdir();
  const tmp = joinPath(path2.parent, ".rd-" + (0, import_node_crypto5.randomUUID)() + ".tmp");
  const fd = (0, import_node_fs7.openSync)(String(tmp), "wx", 384);
  try {
    try {
      (0, import_node_fs7.writeFileSync)(fd, data);
    } finally {
      (0, import_node_fs7.closeSync)(fd);
    }
    if (old === null) {
      (0, import_node_fs7.linkSync)(String(tmp), String(path2));
    } else {
      ensure(path2.readBytes().equals(old), "文档已被其他操作更新，重新核对");
      (0, import_node_fs7.renameSync)(String(tmp), String(path2));
    }
  } finally {
    (0, import_node_fs7.rmSync)(String(tmp), { force: true });
  }
  return null;
}
function markers(id) {
  const slugged = slug(id);
  return ["<!-- case " + slugged + " -->", "<!-- /case " + slugged + " -->"];
}
function block(id, c, row) {
  const [start3, end] = markers(id);
  return [
    start3,
    "### " + cell(id) + " · " + cell(at(c, "action")),
    "",
    table(["优先级", "类型", "渠道", "操作与输入", "预期结果"]),
    "|---|---|---|---|---|",
    table([at(row, "priority"), at(row, "kind"), at(c, "via"), at(row, "input"), at(c, "expect")]),
    end
  ].join("\n");
}
function catalog2(path2, t, p) {
  ensure(equal(path2.resolve(), path2), "用例文件路径异常");
  const old = path2.exists() ? path2.readBytes() : null;
  let text5 = old === null ? "# " + at(p, "feature") + " · 可复用测试用例\n\n按功能维护。执行结果按事项和候选版本保存在 runs。\n" : old.toString("utf8").replace(/^\uFEFF/, "");
  const cases = at(t, "cases");
  for (const [id, c] of Object.entries(cases)) {
    const [start3, end] = markers(id);
    const section = block(id, c, at(p.steps, id));
    const left = text5.indexOf(start3), right = text5.indexOf(end);
    ensure(
      left === -1 && right === -1 || left >= 0 && right > left && text5.lastIndexOf(start3) === left && text5.lastIndexOf(end) === right,
      "保留已有内容，核实用例标记"
    );
    if (left < 0) {
      text5 += "\n" + section + "\n";
      continue;
    }
    const stop = right + end.length;
    if (text5.slice(left, stop).replaceAll("\r\n", "\n") === section) continue;
    ensure(
      p.changed.includes(id),
      "已有同号用例内容不同，复用原定义、换稳定编号或在 changed 明确列出需更新编号：" + id
    );
    text5 = text5.slice(0, left) + section + text5.slice(stop);
  }
  return save(path2, old, Buffer.from(text5));
}
function reuse_info(t, original, request2) {
  const sameEnv = original.environment === t.environment;
  const info = {};
  if (sameEnv) {
    const used = new Set(
      Object.keys(request2.select ?? {}).map((id) => at(at(original.cases, id), "ac"))
    );
    info.usage = Object.fromEntries(
      Object.entries(original.usage ?? {}).filter(([, row]) => row.ac.some((ac) => used.has(ac))).map(([role2, row]) => [role2, at(row, "text")])
    );
  }
  if (!Object.hasOwn(request2, "copyFrom")) return info;
  const name = safeText(request2.copyFrom, 180);
  ensure(
    sameEnv && original.stage === "done" && original.projectId === t.projectId && at(original, "item") !== at(t, "item") && original.caseReport?.candidate === original.candidate,
    "仅允许同项目同环境已结单且有对应记录的独立测试对象"
  );
  const report3 = at(original, "caseReport");
  const saved = report3.fixture;
  if (nonempty(saved)) {
    ensure(saved?.name === name && saved.retained === true, "该对象不在已确认保留清单中");
  } else {
    const match2 = /^QA(\d+)-V(\d+)-[0-9a-f]{12}-[\p{L}\p{N}_.-]+$/u.exec(name);
    const escaped = name.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
    const exact2 = new RegExp("(?<![\\p{L}\\p{N}_.-])" + escaped + "(?![\\p{L}\\p{N}_.-])", "u");
    ensure(
      match2 && Number(match2[1]) === original.item && Number(match2[2]) === at(original, "version") && Object.values(report3.results).some(
        (row) => at(row, "status") === "PASS" && exact2.test(at(row, "actual"))
      ),
      "原回执不能证明这是已创建的测试对象，请核对或选择新建"
    );
  }
  info.copyFrom = name;
  return info;
}
function selected(db, t, request2) {
  const { fromItem, select: select2 } = request2;
  if (fromItem === void 0 || !isKind(fromItem, "int") || !select2 || !isKind(select2, "dict") || !nonempty(select2)) {
    throw new ValueError("按 fromItem 和 select 指定用例编号到本次验收项的映射");
  }
  const row = db?.one(
    "SELECT data FROM tickets WHERE id=? AND json_extract(data,'$.projectId')=?",
    fromItem,
    at(t, "projectId")
  );
  if (!row) throw new ValueError("用例来源须为本项目已有事项");
  const original = parse2(row.data);
  ensure(valid3(original), "原事项没有已登记的用例，请按功能目录核实");
  const p = at(original, "casePlan");
  const path2 = joinPath(location(db, t, at(p, "module"), at(p, "feature")), "cases.md");
  ensure(equal(path2.resolve(), path2) && path2.isFile(), "原功能用例文档不存在");
  const text5 = path2.readText();
  const cases = {};
  const steps2 = {};
  for (const [id, ac] of Object.entries(select2)) {
    ensure(Object.hasOwn(p.steps, id) && t.criteria.includes(ac), "核对用例编号及本次验收项 " + id);
    const c = at(original.cases, id);
    const step2 = p.steps[id];
    ensure(text5.includes(block(id, c, step2)), "功能库中的 " + id + " 已变化，按新定义重新设计");
    cases[id] = { ...c, ac };
    steps2[id] = step2;
  }
  return {
    cases,
    source: { fromItem, module: p.module, feature: p.feature, steps: steps2, ...reuse_info(t, original, request2) }
  };
}

// scheduler/casebook-report.ts
function timings(db, t) {
  const events2 = db.all(
    "SELECT ts,json_extract(data,'$.op') op,json_extract(data,'$.point') point FROM events WHERE item=? AND json_extract(data,'$.ref')=? ORDER BY rowid",
    at(t, "item"),
    at(at(t, "caseReport"), "ref")
  );
  const times = /* @__PURE__ */ new Map();
  for (const { ts, op, point } of events2) {
    const time2 = Date.parse(ts);
    if (!Number.isFinite(time2)) throw new ValueError("日期格式不正确");
    times.set(op === "observe" ? point : op, time2);
  }
  times.set("report", Date.now());
  const parts = [];
  for (const [a, b, name] of [
    ["attach", "test-plan", "接单至用例登记"],
    ["test-plan", "before", "运行准备"],
    ["before", "after", "实测窗口"],
    ["after", "report", "整理回执至出报告"]
  ]) {
    const start3 = times.get(a), end = times.get(b);
    if (start3 !== void 0 && end !== void 0)
      parts.push(name + " " + Math.round((end - start3) / 1e3) + " 秒");
  }
  return parts.join(" · ");
}
function summary(cases, report3, gaps2) {
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0, untested: 0, incomplete: 0 };
  for (const id of Object.keys(cases)) {
    const status4 = Object.hasOwn(gaps2, id) ? gaps2[id] : "PASS";
    if (status4 === "PASS" || status4 === "FAIL" || status4 === "BLOCKED") counts[status4]++;
    else if (status4 === "UNTESTED" || status4 === "缺结果") counts.untested++;
    else counts.incomplete++;
  }
  const tested = counts.PASS + counts.FAIL + counts.incomplete;
  const reused = Object.values(report3.refs).filter((ref) => ref !== report3.ref).length;
  return { ...counts, tested, reused };
}
function reportText(db, t, plan5, report3) {
  const cases = at(t, "cases");
  const gaps2 = gaps(t);
  const counts = summary(cases, report3, gaps2);
  const { tested, reused } = counts;
  const source2 = t.caseSource;
  const fixture2 = report3.fixture;
  const lines = [
    "# " + cell(at(t, "title")) + " · 独立验收",
    "",
    nonempty(source2) ? "用例来源 · #" + at(source2, "fromItem") + "，仅复用步骤，结果按本轮证据判定。" : "",
    "",
    (nonempty(gaps2) ? "**本轮仍有未通过项**" : "**所选范围全部通过**") + " · 本轮实测 " + (tested - reused) + " · 同版沿用 " + reused,
    "",
    nonempty(fixture2) ? "测试对象 · " + cell(at(fixture2, "name")) + " · " + cell(at(fixture2, "method")) + " · " + cell(at(fixture2, "note")) : "",
    "",
    "事项 #" + t.item + " · 需求 v" + t.version + " · " + cell(t.candidate) + " · " + cell(at(t, "environment")) + " · " + cell(at(at(t, "build"), "head").slice(0, 12)),
    "",
    "登记时间 " + now() + " · [功能用例](../../../cases.md)",
    "",
    "执行范围 · " + at(plan5, "scope") + " · " + cell(at(plan5, "limits")),
    "",
    "前置与数据 · " + cell(at(plan5, "preconditions")),
    "",
    timings(db, t),
    ...report3.restart ? ["", "同一产物已按计划重启，验证用例 " + cell(report3.restart.case) + "。重启前后进程已分别核对。"] : [],
    "",
    "耗时按调度事件统计，包含操作和等待，不等于产品接口响应时间。",
    "",
    "通过 " + counts.PASS + " · 失败 " + counts.FAIL + " · 阻塞 " + counts.BLOCKED + " · 未测 " + counts.untested + " · 渠道不符 " + counts.incomplete,
    "",
    "已执行 " + tested + "/" + Object.keys(cases).length + " 项。" + (nonempty(gaps2) ? "存在未通过项，不能判定整体通过。" : "本次选中范围逐项通过。"),
    "## 逐项结果",
    "",
    "| 编号 | 优先级 | 渠道 | 结果 | 实际表现 | 证据 |",
    "|---|---|---|---|---|---|"
  ];
  const detail = [];
  for (const [id, c] of Object.entries(cases)) {
    const row = Object.hasOwn(report3.results, id) ? report3.results[id] : void 0;
    let state = nonempty(row) ? Object.hasOwn(gaps2, id) ? gaps2[id] : "PASS" : "UNTESTED";
    if (report3.retested && Object.hasOwn(report3.retested, id)) state += "（前次 " + report3.retested[id] + "）";
    if (nonempty(row) && at(report3.refs, id) !== report3.ref) state += "（同版沿用）";
    const step2 = plan5.steps[id];
    lines.push(
      table([
        id,
        at(step2, "priority"),
        row?.via ?? "—",
        state,
        row?.actual ?? "未回传",
        row?.evidence ?? "—"
      ])
    );
    detail.push(table([id, at(c, "ac"), at(c, "action"), at(step2, "input"), at(c, "expect")]));
  }
  if (nonempty(gaps2)) {
    lines.push("", "## 未完成项与复验范围", "");
    for (const [id, gap] of Object.entries(gaps2)) {
      lines.push("- " + cell(id) + " · " + cell(gap) + " · " + cell(at(cases[id], "expect")));
    }
  }
  lines.push(
    "",
    "## 本轮判定依据",
    "",
    "| 编号 | 验收项 | 操作 | 输入与条件 | 预期 |",
    "|---|---|---|---|---|",
    ...detail
  );
  return lines.join("\n") + "\n";
}
function publish(db, t, results = false) {
  const plan5 = at(t, "casePlan");
  const folder = location(db, t, at(plan5, "module"), at(plan5, "feature"));
  const path2 = joinPath(folder, "cases.md");
  if (!results) {
    catalog2(path2, t, plan5);
    return String(path2);
  }
  if (!db || !equal(path2, Path(at(plan5, "file")))) throw new ValueError("用例目录变化，核实原计划");
  const report3 = at(t, "caseReport");
  const run2 = joinPath(
    joinPath(joinPath(folder, "runs"), String(at(t, "item"))),
    "v" + at(t, "version") + "-" + slug(at(t, "candidate"))
  );
  const ref = (0, import_node_crypto6.createHash)("sha256").update(at(report3, "ref")).digest("hex").slice(0, 12);
  const file = joinPath(run2, "验收-" + ref + ".md");
  save(file, null, Buffer.from(reportText(db, t, plan5, report3)));
  return String(file);
}

// scheduler/casebook.ts
function isRecord2(input) {
  return isKind(input, "dict");
}
var priorities2 = ["P0", "P1", "P2", "P3"];
var kinds = ["主路径", "分支", "边界", "异常", "回归", "状态转换", "交接"];
var encoding = process.platform === "darwin" ? '在 zsh 中用 --file "$file" 提交 UTF-8 JSON。' : "Windows PowerShell 管道先设 $OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)。";
var stepHelp = "steps 按编号填 priority（" + priorities2.join("/") + "）、kind（" + kinds.join("、") + "）、input（脱敏操作输入）。" + encoding;
function validateSteps(ids, steps2) {
  if (!isRecord2(steps2)) throw new ValueError("steps 需要对象。" + stepHelp);
  const errors = /* @__PURE__ */ new Map();
  const add2 = (msg, key9) => {
    const list = errors.get(msg) ?? [];
    list.push(key9.slice(0, 24));
    errors.set(msg, list);
  };
  const allowed4 = new Set(ids);
  let lostEncoding = false;
  for (const key9 of ids) if (!Object.hasOwn(steps2, key9)) add2("缺少步骤", key9);
  for (const [key9, row] of Object.entries(steps2)) {
    if (!allowed4.has(key9)) {
      add2("多余步骤，请核对编号或 extra", key9);
      continue;
    }
    if (!isRecord2(row) || Object.keys(row).some((f) => !["priority", "kind", "input"].includes(f))) {
      add2("每项只能有 priority、kind、input 三个字段", key9);
      continue;
    }
    if (typeof row.priority !== "string" || !priorities2.includes(row.priority))
      add2("priority 可选 " + priorities2.join("/"), key9);
    if (typeof row.kind !== "string" || !kinds.includes(row.kind)) {
      if (typeof row.kind === "string" && /[?�]/.test(row.kind)) lostEncoding = true;
      add2("kind 可选 " + kinds.join("、"), key9);
    }
    try {
      safeText(row.input, 2e3);
    } catch {
      add2("input 需要 1 至 2000 字脱敏文本", key9);
    }
  }
  if (errors.size) {
    const summary3 = Array.from(
      errors,
      ([message3, keys]) => keys.slice(0, 5).join("、") + (keys.length > 5 ? " 等 " + keys.length + " 项" : "") + " 的" + message3
    );
    throw new ValueError((lostEncoding ? "中文传输可能丢失。" + encoding : "") + summary3.join("。"));
  }
}
function planSpec(t, input) {
  const message3 = "请传 module、feature、scope、preconditions、steps、limits，可附 extra 和 changed";
  if (!isRecord2(input)) throw new ValueError(message3);
  const spec = { ...input };
  const source2 = t.caseSource;
  if (source2 && nonempty(source2)) {
    ensure(
      (!Object.hasOwn(spec, "module") || spec.module === at(source2, "module")) && (!Object.hasOwn(spec, "feature") || spec.feature === at(source2, "feature")),
      "沿用原功能目录，不能把其他功能材料混入"
    );
    spec.module = at(source2, "module");
    spec.feature = at(source2, "feature");
    spec.steps = Object.assign({}, at(source2, "steps"), spec.steps);
  }
  const fields2 = ["module", "feature", "scope", "changed", "preconditions", "steps", "limits", "extra"];
  ensure(
    Object.keys(spec).every((key9) => fields2.includes(key9)),
    message3
  );
  if (Object.hasOwn(spec, "extra")) {
    const extra2 = spec.extra;
    ensure(
      isRecord2(extra2) && Object.values(expandCases(extra2)).every((c) => c.via !== "mock" && c.via !== "source"),
      "独立黑盒新增用例须按实际渠道验证"
    );
    define(t, { cases: extra2 });
  }
  return spec;
}
function validateCoverage(t, cases) {
  const definitions = Object.values(cases);
  ensure(
    definitions.every((c) => !["source", "mock"].includes(at(c, "via"))),
    "黑盒验收不接受源码或模拟结果作为实测"
  );
  ensure(
    equal(new Set(definitions.map((c) => at(c, "ac"))), new Set(at(t, "criteria"))),
    "用例未覆盖全部验收项"
  );
}
function validateScope(cases, steps2, scope2) {
  const seen = /* @__PURE__ */ new Set();
  const covered = /* @__PURE__ */ new Set();
  for (const [id, row] of Object.entries(steps2)) {
    const c = cases[id];
    const signature3 = JSON.stringify([at(c, "via"), at(c, "action"), at(c, "expect"), row.input.trim()]);
    ensure(!seen.has(signature3), "重复用例，请区分输入与预期");
    seen.add(signature3);
    covered.add(row.kind);
  }
  ensure(scope2 === "full" || scope2 === "impact" || scope2 === "retest", "scope 用 full、impact 或 retest");
  covered.delete("交接");
  if (scope2 === "full") {
    ensure(covered.has("主路径") && covered.size > 1, "全量验收须有主路径及分支、边界或回归");
  } else {
    ensure(covered.size > 0, "至少需要一项真实业务操作");
  }
}
function submit(db, t, x, actor) {
  const job = t.jobs[at(x, "job")];
  if (!required2(t) || at(t, "stage") !== "test" || !allowed(db, t) || job?.role !== QA || !actor || job.chat !== actor || job.ref !== at(x, "ref") || nonempty(job.before)) {
    throw new ValueError("仅已绑定的测试工程师在实测前登记用例");
  }
  ensure(!nonempty(t.casePlan), "本候选已有用例，请读 context.casePlan，不重复写入");
  verify(db, t, true);
  const spec = planSpec(t, at(x, "plan"));
  const cases = at(t, "cases");
  validateCoverage(t, cases);
  const { steps: steps2, scope: scope2 = "impact", changed: changed2 = [] } = spec;
  validateSteps(Object.keys(cases), steps2);
  validateScope(cases, steps2, scope2);
  if (!Array.isArray(changed2) || !changed2.every((id) => typeof id === "string" && Object.hasOwn(cases, id))) {
    throw new ValueError("changed 只能填写本次确认变更的用例编号");
  }
  const preconditions = safeText(spec.preconditions, 2e3), limits = safeText(spec.limits, 2e3);
  const plan5 = {
    module: directoryName(spec.module),
    feature: directoryName(spec.feature),
    scope: scope2,
    changed: changed2,
    preconditions,
    limits,
    steps: steps2,
    candidate: at(t, "candidate"),
    version: at(t, "version"),
    ref: at(job, "ref")
  };
  t.casePlan = plan5;
  plan5.file = publish(db, t);
  job.progressAt = now();
  job.checkpoint = {
    at: job.progressAt,
    done: "已登记 " + Object.keys(cases).length + " 项用例",
    next: "按用例实测",
    sideEffects: "仅更新测试用例文档"
  };
  return null;
}
function submit_results(t, x, actor) {
  const job = t.jobs[at(x, "job")];
  const isolated = isolatedReport(t);
  if (!isolated && (!required2(t) || !valid3(t) || !nonempty(job?.after) || !job || !validPair(job)) || at(t, "stage") !== "test" || job?.role !== QA || !actor || job.chat !== actor || job.ref !== at(x, "ref") || isolated && (t.chats?.[QA] !== actor || job.parentRef || job.restartFor || job.jointCheck || !t.run || !t.coordinatorChat)) {
    throw new ValueError(isolated ? "请核对本轮原测试岗、会话和派工引用" : "需原测试岗完成同版本前后观测");
  }
  const data = at(x, "receipt");
  if (!isRecord2(data) || !Object.keys(data).every(
    (k) => ["results", "accountStatus", "fixture"].includes(k) || isolated && k === "temporary"
  ) || !isRecord2(data.results))
    throw new ValueError("只传 results、账号退出状态和可选 fixture" + (isolated ? "、temporary" : ""));
  const receipt2 = data;
  if (job.account) {
    ensure(
      ["logged-out", "unused", "unknown"].includes(receipt2.accountStatus ?? ""),
      "请按实际状态填 accountStatus"
    );
  } else {
    ensure(!Object.hasOwn(data, "accountStatus"), "未分配账号，无须传退出状态");
  }
  validateResults(t, job, receipt2.results);
  const trial = structuredClone(t);
  record6(trial, job, { ...receipt2, completed: true });
  if (isolated) {
    trial.testRef = job.ref;
    const missing = gaps(trial);
    for (const [id, issue2] of Object.entries(missing))
      if (receipt2.results[id]?.status === "PASS")
        throw new ValueError(id + " 的 via 不符，" + issue2 + "。保留真实渠道，缺证填 UNTESTED");
  }
  ensure(!nonempty(job.receipt) || equal(job.receipt, data), "已提交，不能覆盖原回执");
  job.receipt = receipt2;
  job.progressAt = now();
  job.checkpoint = {
    at: job.progressAt,
    done: "逐项实测回执已登记",
    next: "负责人核实结论",
    sideEffects: "核对本次测试对象与退出状态"
  };
  return null;
}
function blocked_report(t) {
  const { assessment, caseReport: report3, runtimeProof: proof2 } = t;
  const ref = report3?.ref;
  ensure(t.strategy?.workType === "verify" || t.mode === "report", "研发交付的阻塞仍需复验，不能仅凭报告关闭");
  if (!required2(t) || !valid3(t) || assessment?.result !== "BLOCKED" || assessment.candidate !== t.candidate || report3?.candidate !== t.candidate || assessment.version !== report3.version || report3.version !== t.version || !ref || ref !== assessment.testRef || proof2?.ref !== ref || proof2.candidate !== t.candidate || !equal(new Set(Object.keys(report3.results ?? {})), new Set(Object.keys(at(t, "cases")))) || !Path(report3.file ?? "").isFile()) {
    throw new ValueError("仅核对有完整逐项结果、实测版本和报告的阻塞交付");
  }
  const issues = gaps({ ...t, stage: "test", testRef: ref });
  ensure(Object.values(issues).includes("BLOCKED"), "缺少与裁决一致的阻塞项");
  const affected = Object.keys(issues).map((id) => at(at(t.cases, id), "ac"));
  t.stage = "done";
  t.owner = "研发总负责人";
  t.reportedFailures = [...new Set(affected)].sort();
  t.next = "报告已交付，产品未全通过";
  t.testRef = ref;
  t.reportGaps = issues;
  delete t.previous;
  return null;
}
function reconcile3(db, t, x, ts) {
  const rec = native(db, at(t, "item"));
  const pending5 = [
    t.approval,
    t.handoffs,
    t.checkStop,
    t.repair,
    t.nextBatch,
    t.changeDraft,
    t.workspaceWait,
    t.verification
  ];
  ensure(
    at(t, "stage") === "blocked" && t.previous === "test" && t.coordinatorChat && !nonempty(at(t, "jobs")) && !nonempty(waits(t)) && !pending5.some(nonempty) && rec.status === "done" && rec.chat === t.coordinatorChat && rec.title === at(t, "title") && x.reviewed === true && x.candidate === at(t, "candidate") && x.reportOnly === true,
    "仅同步已确认报告交付且原生卡已经关闭的独立核查，不改产品裁决"
  );
  blocked_report(t);
  t.mode = "report";
  t.scopeReason = val(x, "note");
  t.synced = at(t, "rev") + 1;
  t.nativeVersion = at(rec, "nativeVersion");
  record(
    db,
    t,
    {
      version: at(t, "version"),
      result: "BLOCKED",
      candidate: at(t, "candidate"),
      evidence: at(t, "evidence")
    },
    ts
  );
  return null;
}

// scheduler/mutation-checks.ts
var needsActiveCard = /* @__PURE__ */ new Set([
  "phase-blocked",
  "request-decision",
  "resolve-decision",
  "graph",
  "ops-review",
  "ops-take",
  "review",
  "workflow-skip",
  "change",
  "repair-review",
  "code-review",
  "review-decision",
  "append",
  "phases",
  "handoff",
  "reserve",
  "candidate",
  "build",
  "workspace",
  "commit",
  "integrate",
  "observe",
  "adopt",
  "reconcile-branch",
  "ruling",
  "independent"
]);
function checkSource(t, x, actor, observedRef) {
  const { op } = x;
  if (OPS3.includes(op))
    ensure(t.coordinatorChat && actor === t.coordinatorChat, "只有本单负责人能处理更新");
  if (Object.hasOwn(x, "deliverySummary")) extra(x);
  if (op === "reserve") {
    if (t.stage === "test" && x.role === QA && required2(t)) requireCoverage(t);
    ensure(!Object.hasOwn(x, "receipt"), "测试结果由原岗在实测后登记");
    ensure(!["独立评审员", "技术裁决专家"].includes(x.role), "评审和裁决由本单负责人完成");
  }
  if (op === "commit" || op === "handoff") {
    const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : void 0;
    ensure(
      job && ENGINEERS.has(job.role) && job.ref && job.ref === x.ref && actor && actor === job.chat && actor !== t.coordinatorChat && !job.parentRef && t.chats?.[job.role] === actor,
      "仅限在途原开发岗按本次 ref 提交代码或登记交接"
    );
  } else if (op === "code-review") {
    ensure(t.coordinatorChat && actor && actor !== t.coordinatorChat, "代码审查须由原审查岗独立提交");
  } else if (op === "test-plan" || op === "test-results") {
    ensure(t.coordinatorChat && actor !== t.coordinatorChat, "请由原测试岗提交用例");
  } else if (t.coordinatorChat && op !== "checkpoint" && !((op === "resolve-decision" || op === "decision-result") && x.job && x.ref) && !(op === "observe" && observedRef && observedRef === x.ref)) {
    ensure(actor === t.coordinatorChat, "非本事项负责人聊天，禁止跨单写入");
  }
}
function checkAnswer(db, t, x) {
  const ref = val(x, "replyRef", 240);
  ensure(
    ref !== t.requestRef && !Object.values(t.jobs).some((j) => j.ref === ref),
    "派工或受理消息不能用作审批回复"
  );
  ensure(
    !db.one(
      "SELECT 1 FROM config WHERE name LIKE 'follow:%' AND json_extract(data,'$.sentRef')=? LIMIT 1",
      ref
    ),
    "续办派工仅说明任务范围，不能代替本人审批"
  );
  ensure(
    !db.one(
      "SELECT 1 FROM events WHERE json_extract(data,'$.op') IN ('answer','authority') AND json_extract(data,'$.replyRef')=? LIMIT 1",
      ref
    ),
    "同一审批答复不能跨单复用"
  );
  const original = native(db, t.item);
  ensure(
    !nonempty(original) || !CLOSED.has(original.status ?? "") && original.title === t.title && (original.chat ?? null) === (t.coordinatorChat ?? null),
    "原生卡已关闭或归属变化"
  );
}
function syncCard(db, t, version2) {
  const native2 = native(db, t.item);
  ensure(
    native2.nativeVersion != null && native2.nativeVersion === version2,
    "请刷新原生事项并提交核实过的 nativeVersion"
  );
  ensure(!t.coordinatorChat || t.coordinatorChat === native2.chat, "原生卡所属会话不符");
  t.nativeVersion = native2.nativeVersion;
  if (native2.status === "in-progress") {
    t.startedNative = true;
    delete t.waitingGrant;
  }
  if (native2.status === "planned") delete t.startedNative;
  ensure(native2.status === card(t).status && native2.title === t.title, "本地与原生事项状态或标题不一致");
}
function checkWorkspace(db, t, x, data) {
  const { op } = x;
  if (t.verification?.kind === "design") {
    ensure(
      !["commit", "integrate", "adopt", "observe", "workspace", "reconcile-branch"].includes(op),
      "设计复核不运行、提交或切换工作区"
    );
    if (op === "verdict" && x.result === "FAIL")
      ensure(x.reviewed === true && x.independent === false && val(x, "cause"), "请负责人写明本次设计差异");
  }
  if (["candidate", "integrate", "commit", "build"].includes(op))
    ensure(!nonempty(prerequisites(t, data)), "前置事项未完成或版本变化");
  if (t.projectId && ["reserve", "candidate", "build", "commit", "integrate"].includes(op)) {
    const p = bound(db, t);
    if (op === "build" && x.codeReviewRequired)
      requireReviewBinding(t.teamScope, p.codeReview, { codeReviewRequired: true });
    if (op !== "build" || t.smallBatch) ensure(t.workspace, "请先执行 workspace 绑定本单工作区");
    ensure(
      equal(guides(p.root), t.skillVersion),
      "团队或项目指南已变化，无在途且核实后用 act guides，传 reviewed=true 和 note"
    );
  }
  if (op === "cleanup") {
    const original = native(db, t.item);
    if (nonempty(original))
      ensure(
        (original.chat ?? null) === (t.coordinatorChat ?? null) && original.title === t.title && [t.stage, "in-progress", "waiting", "planned"].includes(original.status ?? ""),
        "原生卡归属、标题或状态变化，保留待核实"
      );
  }
}
function checkMutation(db, t, x, data, actor, observedRef) {
  const { op } = x;
  checkSource(t, x, actor, observedRef);
  if (op === "phase-blocked")
    ensure(!t.workflow && !t.changeDraft && !t.firstHandoff, "原流程待处理，不能跳过当前阶段");
  guard(t, x);
  guard3(t, x);
  guard2(t, x);
  if (op === "authority") {
    const native2 = native(db, t.item);
    ensure(
      !CLOSED.has(native2.status ?? "") && (!native2.chat || native2.chat === t.coordinatorChat),
      "原生事项已关闭或负责人已变更"
    );
  }
  if (op === "answer") checkAnswer(db, t, x);
  if (nonempty(t.workspaceWait))
    ensure(
      !["build", "reserve", "candidate", "commit", "integrate", "adopt"].includes(op),
      "主工作区排队中，收到就绪回执后先重试 workspace"
    );
  if (needsActiveCard.has(op) || op === "verdict" && x.result === "PASS") {
    const original = native(db, t.item);
    const resubmit = op === "repair-review" && original.status === "needs-you" && (original.chat ?? null) === (t.coordinatorChat ?? null) && original.title === t.title;
    ensure(resubmit || permits(t, original), "原生卡已暂停、变更、取消或改派，核实后再操作");
  }
  checkWorkspace(db, t, x, data);
  if (op === "sync") syncCard(db, t, x.nativeVersion);
  if (op === "attach")
    ensure(
      !db.one(
        "SELECT 1 FROM events WHERE json_extract(data,'$.op')='attach' AND json_extract(data,'$.ref')=? LIMIT 1",
        val(x, "ref")
      ),
      "此消息已登记，核实历史回执，不得再次认领"
    );
}

// scheduler/batches.ts
function append_small(t, x) {
  ensure(
    t.smallBatch && t.projectId === x.projectId && t.mode === "delivery" && x.risk === "low" && x.exposure !== "high" && !x.independentRequired && !HOLD.has(t.stage) && !CLOSED.has(t.stage) && !nonempty(t.checkStop) && !nonempty(t.recoveryLimit),
    "仅允许同项目、同授权、同验收边界的小项加入活动批次"
  );
  const added = names(x, "criteria");
  const prior = /* @__PURE__ */ new Set([
    ...(t.batches ?? []).flatMap((b) => b.criteria),
    ...t.criteria,
    ...t.nextBatch ?? []
  ]);
  ensure(!added.some((a) => prior.has(a)), "小项重复，请沿用原编号");
  const early = ["queued", "plan"].includes(t.stage) && !nonempty(t.jobs) && !nonempty(waits(t));
  const safe2 = t.stage === "build" && x.compatible === true && !nonempty(t.verification) && !t.candidate && !nonempty(t.handoffs) && !t.batchExtended && !nonempty(t.smoke) && !t.rounds && !Object.values(t.jobs).some((j) => j.jointCheck || nonempty(j.before) || nonempty(j.after)) && t.workspace?.head === (t.batchBase ?? t.workspace?.base);
  const deferred = !(early || safe2) || nonempty(t.nextBatch) || !!x.defer;
  if (deferred) (t.nextBatch ??= []).push(...added);
  else t.criteria.push(...added);
  extend2(t, x, deferred);
  if (!deferred && !early) t.batchExtended = true;
  val(x, "note");
  return null;
}
function advance_batch(t) {
  if (!t.smallBatch || t.stage !== "done") return null;
  const snapshot3 = { criteria: t.criteria };
  for (const k of [
    "version",
    "candidate",
    "codeReview",
    "testRef",
    "evidence",
    "build",
    "verification",
    "runtimeProof",
    "assessment",
    "checks",
    "touches"
  ]) {
    if (Object.hasOwn(t, k)) snapshot3[k] = Reflect.get(t, k);
  }
  ;
  (t.batches ??= []).push(snapshot3);
  if (!t.nextBatch?.length) return null;
  reset_check(t);
  for (const k of ["build", "batchExtended", "lastStep", "waitingGrant"]) Reflect.deleteProperty(t, k);
  if (t.workspace) t.batchBase = t.workspace.head;
  reset2(t, {}, true);
  delete t.codeReview;
  delete t.codeReviewRequired;
  delete t.reviewRisk;
  t.criteria = t.nextBatch;
  delete t.nextBatch;
  Object.assign(t, {
    stage: "plan",
    version: t.version + 1,
    rounds: 0,
    causes: {},
    candidate: "",
    evidence: "",
    next: "上一批已通过，在本卡继续下一批计划"
  });
  return null;
}

// scheduler/clear-wait.ts
function clear_wait2(t, job) {
  clear_wait(t, job);
  if (t.slotWait) delete t.slotWait[job];
  if (!nonempty(t.slotWait)) delete t.slotWait;
  return null;
}

// scheduler/delivery-resources.ts
function isolate_test_data(t, x, resources) {
  ensure(
    x.dataMode === "write" && x.environmentMode === "exclusive",
    "新建测试数据需要保留写入与环境独占条件"
  );
  let data = x.testData;
  if (!data || !nonempty(data)) {
    const prefix2 = "QA" + at(t, "item") + "-V" + at(t, "version") + "-" + uid().slice(0, 12);
    data = {
      prefix: prefix2,
      resource: key4("data:" + at(t, "environment") + "/" + at(t, "projectId") + "/qa/" + prefix2),
      scope: "仅本轮新建对象。名称使用此前缀加唯一后缀，按本轮实际创建的 ID 操作。接管先核对原记录，不重复创建或修改既有数据。"
    };
    const template = !x.jointCheck && t.caseSource?.copyFrom;
    if (template) {
      data.copyFrom = template;
      data.scope = "仅通过业务页面只读核对指定模板并复制，确认副本独立且标识与原件不同后才操作副本。副本用本次前缀加唯一后缀。不能复制则按原授权独立新建或报告阻塞。严禁改动、运行或发布原件。";
    }
    x.testData = data;
  }
  const allowed4 = /* @__PURE__ */ new Set([key4("data:" + at(t, "dataScope")), at(data, "resource")]);
  ensure(
    resources.every((k) => !k.startsWith("data:") || allowed4.has(k)),
    "create 不能同时指定已有数据。已有对象用 dataMode=write 和真实 data 资源"
  );
  resources.push(data.resource);
  return null;
}
function serviceAlias(resource, aliases) {
  const split = resource.indexOf(":");
  const kind2 = resource.slice(0, split);
  const part2 = resource.slice(split + 1);
  const slash = part2.indexOf("/");
  if (["service", "service-read"].includes(kind2) && slash >= 0 && aliases.includes(part2.slice(0, slash))) {
    return kind2 + ":localhost" + part2.slice(slash);
  }
  return resource;
}
function withEnvironment(resources, p, mode) {
  ensure(mode === "exclusive" || mode === "read", "环境模式无效");
  const prefix2 = mode === "exclusive" ? "service:" : "service-read:";
  const services2 = ["env/" + at(p, "environment"), ...p.runtime.services];
  const result3 = resources.concat(services2.map((service) => key4(prefix2 + service)));
  const gateway = p.runtime.nginx;
  if (gateway && !result3.includes(key4("service:nginx/" + gateway))) {
    result3.push(key4("service-read:nginx/" + gateway));
  }
  return result3;
}
function resource_keys(db, t, x, resources) {
  if (!t.projectId) return resources;
  const p = bound(db, t);
  const path2 = verify(db, t);
  const w = at(t, "workspace");
  const { jointCheck: joint3, dataMode, environmentMode: env, buildTool } = x;
  const schema = resources.some((k) => k.startsWith("schema:") || k.startsWith("contract:"));
  const builder = resources.some((k) => k.startsWith("builder:"));
  const files = resources.filter((k) => k.startsWith("file:"));
  if (joint3) {
    verify(db, t, true);
    ensure(!builder && !schema, "联调不写代码或构建");
  }
  if (nonempty(t.maintenance)) {
    ensure(w.mode === "write" && w.kind === "primary", "维护仅使用已绑定的本地主树");
    return [key4("file:" + path2)];
  }
  for (const file of files) {
    if (joint3) {
      ensure(file === key4("file:" + path2), "联调仅锁定本单工作区");
      continue;
    }
    ensure(Path(file.slice(5)).resolve().isWithin(path2), "不属于本单工作区");
    ensure(
      !Object.keys(w.preserved ?? {}).some((name) => overlap(file, key4("file:" + joinPath(path2, name)))),
      "保留已有改动，请缩小写范围或在规划时隔离重叠修改"
    );
  }
  const runtime = w.mode === "runtime";
  const implementation = t.stage === "build" || t.stage === "fix";
  const v = implementation ? t.verification : void 0;
  if (v?.kind === "design") {
    const doc = at(v, "document");
    const expected = doc ? [key4("file:" + joinPath(path2, doc))] : [];
    ensure(
      equal(files, expected) && resources.every((k) => k.startsWith("slot:") || k.startsWith("file:")) && !buildTool && !dataMode && !x.accountPool && !env,
      "只读调研用默认名额，写文档仅登记该文档，不申请业务资源"
    );
    return resources;
  }
  if (nonempty(v)) {
    ensure(!schema, "契约与结构变更需独立验收");
    ensure(at(v, "validation") === "source" || env === "exclusive", "一次完成运行实测须预留独占环境");
    if (runtime) ensure(dataMode === "write", "配置修改需声明 dataMode=write");
    else ensure(dataMode !== "write", "有业务数据写入风险请先改为独立验收");
  }
  if (runtime) {
    ensure(
      !buildTool && !files.length && !builder,
      "纯运行任务不可写项目文件或构建，请核实授权后再申请代码工作区"
    );
  } else if (!joint3 && ENGINEERS.has(at(x, "role")) && implementation) {
    ensure(w.mode === "write" && files.length, "工程师写入需声明本单 file 资源");
  }
  if (dataMode === "write" && (runtime || joint3 || t.stage === "test" && x.role === QA)) {
    ensure(env === "exclusive", "网页写入需要 environmentMode=exclusive");
    const scope2 = key4("data:" + at(t, "dataScope"));
    ensure(
      resources.some((k) => k.startsWith("data:") && !overlap(k, scope2)),
      "事项 dataScope 已自动登记，不能代替目标。独立验收仅新建用 dataMode=create，无需手填标识。修改已有对象用 write 并传 data:服务/真实对象ID"
    );
  }
  if (t.stage === "test" && at(at(t, "build"), "validation") === "runtime" && x.role === at(t, "tester")) {
    ensure(env === "exclusive", "运行验收请预留独占环境");
  }
  if (env) resources = withEnvironment(resources, p, env);
  if (dataMode === "write") resources.push("data:" + at(t, "dataScope"));
  if (buildTool === "maven") resources.push("builder:local/maven");
  if (env === "exclusive" && (joint3 || t.stage === "test" || x.role === OPS) && !runtime) {
    resources.push(key4("file:" + path2));
  }
  const aliases = policy2(db).localHosts ?? [];
  resources.forEach((resource, i) => {
    resources[i] = serviceAlias(resource, aliases);
  });
  return [...new Set(resources)];
}

// scheduler/recovery.ts
var import_node_util8 = require("node:util");

// scheduler/restart.ts
var qa2 = "测试工程师";
var maintainers = ["实施运维工程师", "前端工程师", "后端工程师"];
function markReady(t, j) {
  ensure(
    t.stage === "test" && j.role === qa2 && j.environmentMode === "exclusive" && j.restartCase && j.before?.digest && j.before?.stamp && j.chat && j.ref && !j.after && !j.receipt && !j.restartResult,
    "先在原测试派工记录本机产物与运行进程，只在准备好重启时交接"
  );
  j.restartReady = true;
}
function assertFree(t, job) {
  ensure(!linked(t, job), "原测试岗须等待重启执行人交付或核实停止，不能提前释放或登记后测");
}
function assign3(t, x) {
  const q = t.jobs[x.restartFor];
  ensure(
    t.stage === "test" && t.mode === "delivery" && t.build?.candidate === t.candidate && t.build.version === t.version && t.build.head === t.workspace?.head && t.build.environment === t.environment && t.coordinatorChat && q?.role === qa2 && q.restartReady && q.ref && q.chat && q.restartCase && q.before?.artifact && q.before.digest && q.before.pid && q.before.stamp && q.environmentMode === "exclusive" && !q.after && !q.receipt && !q.restartResult,
    "重启须关联同一事项下已就绪的测试 job 和已核实的运行基线"
  );
  ensure(
    maintainers.includes(x.role) && x.environmentMode === "exclusive" && !x.resources && !x.buildTool && !x.accountPool && !x.system && !x.dataMode && !x.testData && !x.parentRef && !x.jointCheck,
    "只允许负责人指定原开发岗或实施运维岗执行本机同产物重启，不得附加资源、远程操作或构建"
  );
  ensure(
    x.role === maintainers[0] || t.chats?.[x.role] && t.chats[x.role] === x.chat,
    "仅可交原开发岗或实施运维岗"
  );
  for (const bag of [t.jobs, t.slotWait, t.checkStop, t.handoffs]) {
    for (const [k, v] of Object.entries(bag || {})) {
      if (v.restartFor === x.restartFor)
        ensure(k === x.job && v.role === x.role && !t.jobs[k], "已有重启派工，先核实原回执");
    }
  }
  ensure(
    q.resources.some((k) => k.startsWith("service:")),
    "原验收没有服务独占权"
  );
  return q;
}
function currentTarget(t, j) {
  const q = j.restartFor ? t.jobs[j.restartFor] : void 0;
  ensure(
    q?.restartReady && q.before?.artifact && q.ref === j.restartRef && !q.after && !q.restartResult,
    "原测试任务已变化，请先核对"
  );
  if (!q?.before?.artifact) throw new DomainError("缺少重启前观测");
  return { ...q, before: q.before, source: q };
}
function pinned(t, j) {
  const q = currentTarget(t, j);
  const { artifact, digest: digest3, pid, stamp } = q.before;
  ensure(
    processStamp(pid) === stamp && fileDigest([Path(artifact)]) === digest3,
    "交接后进程或产物已变化，核对是否已重启，禁止再次执行"
  );
  return {
    case: q.restartCase,
    artifact,
    pid,
    only: "原进程相同启动参数的本机同产物重启，不改代码、配置或远端，不重打包。回传 services 并核实新进程与业务就绪状态。"
  };
}
function readyTarget(t) {
  for (const [job, q] of Object.entries(t.jobs || {})) {
    if (q.restartReady && q.role === qa2 && !q.after && !q.receipt && !linked(t, job)) {
      if (q.restartResult)
        return {
          job,
          ref: q.ref,
          chat: q.chat,
          action: "核实唤醒结果，原测试会话续验，不得重派或再次重启",
          result: q.restartResult
        };
      return {
        job,
        ref: q.ref,
        case: q.restartCase,
        action: "负责人选实施运维岗或原开发岗。用 dispatch 传 restartFor 等于本测试 job，environmentMode=exclusive。原测试岗继续持有环境和账号。"
      };
    }
  }
}
function complete2(t, j, x) {
  const parent = currentTarget(t, j);
  const rows = Object.values(x.services || {});
  ensure(rows.length === 1, "仅交本轮指定服务的重启结果");
  const row = rows[0];
  if (!x.completed || row.action === "failed") return;
  const started = t.services?.[Object.keys(x.services)[0]]?.stamp;
  ensure(
    row.action === "restarted" && row.pid && ["ready", "degraded"].includes(row.state) && started !== void 0 && started > parent.before.stamp && processStamp(row.pid) === started,
    "需要新的进程、实际健康状态和重启依据"
  );
  ensure(
    processStamp(parent.before.pid) !== parent.before.stamp && fileDigest([Path(parent.before.artifact)]) === parent.before.digest,
    "旧进程仍运行或产物已变化，不能通知继续实测"
  );
  parent.source.restartResult = { ref: j.ref, pid: row.pid, role: j.role, state: row.state };
}
function notify(t, job, ref, send2, marker = "") {
  const q = t.jobs?.[job];
  if (t.stage !== "test" || !ref || !q?.chat || !q.ref || q.after || q.role !== qa2 || q.restartResult?.ref !== ref || !t.run || q.chat !== t.chats?.[qa2])
    return;
  const subject = "#" + t.item + " · 原测试派工续验 · " + job;
  const body = "同一产物重启已回执，当前 PID " + q.restartResult.pid + "，状态 " + q.restartResult.state + "。核对进程与实际业务就绪后继续原 job " + job + "、ref " + q.ref + "，验证重启现象、observe after、清理、提交 test-results，终态回到原需求负责人。勿新建派工、重复重启。";
  try {
    const sent = send2(
      "orchestration",
      "send",
      "--run",
      t.run,
      "--type",
      "question",
      "--to",
      "bot:" + botName(t, qa2),
      "--chat",
      q.chat,
      "--subject",
      subject,
      "--body",
      body + marker
    );
    if (hasReference(sent?.messageId)) return { job, delivered: true, messageId: sent.messageId };
  } catch {
  }
  return {
    job,
    pending: true,
    subject,
    note: "重启回执已保存，核对原测试会话消息。仅补缺失通知，不重启不重派"
  };
}

// scheduler/recovery.ts
var MAX_RECOVERIES = 2;
var PLACEMENT_FIELDS = [
  "jointCheck",
  "accountCount",
  "restartCase",
  "restartFor",
  "fullRetest",
  "sharedLogic",
  "environmentMode",
  "dataMode",
  "testData",
  "buildTool",
  "scope",
  "include"
];
var REASONS = /* @__PURE__ */ new Set(["chat-unavailable", "process-exited", "context-full", "transport-restored"]);
var SENSITIVE2 = /(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?:\/\/[^/\s]*@)/i;
var checkpointFields = /* @__PURE__ */ new Set([
  "op",
  "event",
  "version",
  "rev",
  "item",
  "job",
  "ref",
  "done",
  "next",
  "sideEffects",
  "evidence",
  "restartReady"
]);
function checkpointText(value) {
  if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 400 || SENSITIVE2.test(value))
    throw new ValueError("检查点须为脱敏短文本，填写 done、next、sideEffects，可附 evidence");
  ensure(
    !/\?{3,}|\ufffd/.test(value),
    "检查点疑似编码丢失，按 context-manager 用 UTF-8 重记本条进度，不要重发业务请求"
  );
  return value.trim();
}
function progress(t, x, ts) {
  ensure(
    Object.keys(x).every((k) => checkpointFields.has(k)),
    "检查点仅接受简明进展字段"
  );
  const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : void 0;
  if (!job?.ref || job.ref !== x.ref) throw new ValueError("非在途派工，不能更新检查点");
  const entry = {
    done: checkpointText(x.done),
    next: checkpointText(x.next),
    sideEffects: checkpointText(x.sideEffects),
    ...Object.hasOwn(x, "evidence") ? { evidence: checkpointText(x.evidence) } : {},
    at: ts
  };
  if (x.restartReady === true) markReady(t, job);
  job.checkpoint = entry;
  job.progressAt = ts;
  delete job.attention;
  return null;
}
var stopFields = [
  "chat",
  "before",
  "restartRef",
  "flowStage",
  "flowRevision",
  "after",
  "smokeBaseline",
  "reviewReport",
  "accountPool",
  "accounts",
  "checkpoint",
  "account",
  "attempts",
  "taskId",
  "parentRef",
  ...PLACEMENT_FIELDS
];
function record_stop(t, key9, j) {
  const stop = { role: j.role, ref: j.ref, resources: j.resources };
  for (const field3 of stopFields) if (Object.hasOwn(j, field3)) Object.assign(stop, { [field3]: j[field3] });
  const stops = t.checkStop ??= {};
  Object.defineProperty(stops, key9, { value: stop, writable: true, enumerable: true, configurable: true });
  return null;
}
function recover(t, x, job, stop) {
  ensure(["plan", "build", "diagnose", "fix", "test"].includes(t.stage), "暂停期间不能自动接管");
  ensure(x.recover && REASONS.has(x.recover), "仅限已核实的技术中断，授权、安全限制或结果未知请单独处理");
  ensure(!x.completed, "已完成的任务不能另派接管");
  ensure(stop.resources?.length, "缺少原资源记录，先核对原派工");
  ensure(x.note?.trim(), "先核实实际落盘和副作用");
  const { role: role2, ref, attempts = 0 } = stop;
  if (attempts >= MAX_RECOVERIES) {
    const limits = t.recoveryLimit ??= {};
    limits[role2] = { job, ref };
    t.next = "连续技术接管已达上限，请负责人核实并报告，不再自动派工";
    if (!nonempty(t.jobs)) {
      t.previous = t.stage;
      t.stage = "decision";
    }
    return null;
  }
  const resources = stop.resources.filter((a) => a !== stop.account && !stop.accounts?.includes(a));
  const fields2 = ["checkpoint", "accountPool", "taskId", "parentRef", ...PLACEMENT_FIELDS];
  const carry2 = Object.fromEntries(fields2.filter((k) => Object.hasOwn(stop, k)).map((k) => [k, stop[k]]));
  const handoff = {
    ...carry2,
    job,
    role: role2,
    ref,
    resources,
    attempts: attempts + 1,
    reason: x.recover,
    chat: stop.chat ? "new" : null,
    verified: x.note
  };
  const handoffs = t.handoffs ??= {};
  Object.assign(handoffs, { [role2]: handoff });
  return null;
}
function resume_fields(t, x, role2, job) {
  const h = t.handoffs?.[role2];
  ensure(!Object.hasOwn(t.recoveryLimit ?? {}, role2), "技术接管达到上限，需要明确决定");
  ensure(!Object.entries(t.handoffs ?? {}).some(([r, v]) => v.job === job && r !== role2), "请按原岗位接管");
  if (!h) return x;
  ensure(h.job === job, "技术接管沿用原任务号");
  const result3 = { ...x };
  if (h.parentRef) {
    if (!Object.hasOwn(result3, "parentRef")) result3.parentRef = h.parentRef;
    ensure(result3.parentRef === h.parentRef, "辅助任务接管不得更换岗位派工");
  }
  if (h.chat) {
    ensure(!Object.hasOwn(result3, "chat") || result3.chat === "new", "技术接管请另开同岗位聊天");
    result3.chat = "new";
    result3.replacementReason = h.reason;
  } else ensure(!Object.hasOwn(result3, "chat"), "Worker 在原 Task 按 Orca 的重试规则续跑");
  for (const field3 of PLACEMENT_FIELDS) {
    if (!Object.hasOwn(h, field3)) continue;
    if (!Object.hasOwn(result3, field3)) Object.assign(result3, { [field3]: h[field3] });
    ensure((0, import_node_util8.isDeepStrictEqual)(result3[field3], h[field3]), "技术接管必须保留原环境、数据与构建条件");
  }
  if (h.accountPool && !Object.hasOwn(result3, "accountPool")) result3.accountPool = h.accountPool;
  ensure((h.accountPool ?? null) === (result3.accountPool ?? null), "不能更换原账号池");
  if (h.resources?.length && !Object.hasOwn(result3, "resources")) result3.resources = h.resources;
  return result3;
}
function attach(t, job) {
  const h = t.handoffs?.[job.role];
  if (h) {
    if (h.taskId) ensure(job.taskId === h.taskId && !job.chat, "Worker 接管须关联原 Task");
    job.attempts = h.attempts;
    job.previousRef = h.ref;
    if (h.checkpoint) job.checkpoint = h.checkpoint;
    delete t.handoffs?.[job.role];
  }
  if (!nonempty(t.handoffs)) delete t.handoffs;
  return null;
}
var handoverFields = [
  "item",
  "run",
  "project",
  "title",
  "version",
  "rev",
  "stage",
  "mode",
  "criteria",
  "candidate",
  "tester",
  "testRef",
  "owner",
  "rounds",
  "next",
  "jobs",
  "repair",
  "lastStep",
  "handoffs",
  "recoveryLimit",
  "checkStop",
  "accountWait",
  "slotWait",
  "coordinatorChat",
  "parentChat",
  "entryChat",
  "chats",
  "requestRef",
  "intakeId",
  "projectId",
  "environment",
  "workspace",
  "build",
  "verification",
  "inlineProof",
  "skillVersion",
  "dataScope",
  "dependsOn",
  "changes",
  "temporary",
  "coordinatorHistory",
  "smallBatch",
  "nextBatch",
  "batches",
  "workspaceWait",
  "batchExtended",
  "approval",
  "review",
  "decisions",
  "defects",
  "changeDraft",
  "rulings",
  "repairExtensions",
  "strategy",
  "assessment",
  "checks",
  "touches",
  "sourceImpact",
  "jointReasons",
  "nextPolicy",
  "comparison"
];
function handover(t) {
  return Object.fromEntries(
    handoverFields.filter((k) => Object.hasOwn(t, k)).map((k) => [k, Reflect.get(t, k)])
  );
}
function due(db, rows, now2, claim3 = false) {
  const ready3 = new Set(ready(db, rows));
  const out = [];
  function age(stamp) {
    const then = Date.parse(stamp ?? "");
    if (!Number.isFinite(then)) throw new ValueError("日期格式不正确");
    return Math.max(0, Math.trunc((now2.valueOf() - then) / 1e3));
  }
  for (const t of rows) {
    const { item, rev, stage, jobs } = t;
    if (["done", "canceled", "decision", "paused"].includes(stage) || nonempty(t.recoveryLimit) && !nonempty(jobs))
      continue;
    const slow = Object.entries(jobs).map(([key9, j]) => ({
      key: key9,
      ref: j.ref,
      at: j.progressAt ?? j.since,
      seconds: age(j.progressAt ?? j.since)
    })).filter((j) => j.seconds >= 300);
    let reason;
    if (slow.length) reason = slow.some((j) => j.seconds >= 900) ? "check-environment" : "check-running";
    else if (ready3.has(item)) reason = "recheck-queue";
    else if (nonempty(jobs) || age(t.updated) < 300) continue;
    else if (nonempty(t.checkStop)) reason = "verify-stop";
    else if (stage === "blocked") reason = "check-dependency";
    else if (nonempty(t.accountWait)) continue;
    else reason = "check-coordinator";
    const name = "patrol:" + item;
    const memo = get2(db, name);
    const markers2 = slow.map((j) => [j.key, j.ref, j.at]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    const signature3 = [t.version, stage, markers2.length ? markers2 : rev];
    const count2 = memo && (0, import_node_util8.isDeepStrictEqual)(memo.signature, signature3) ? memo.count : 0;
    if (count2 >= 2 || count2 && age(memo?.at) < 600) continue;
    if (claim3) put(db, name, { signature: signature3, count: count2 + 1, at: iso(now2.valueOf()) });
    out.push({ item, rev, reason, staleJobs: slow.map((j) => j.key), attempt: count2 + 1 });
  }
  return out;
}

// scheduler/transition-reserve.ts
function inherit(request2, key9, fallback) {
  if (!Object.hasOwn(request2, key9)) request2[key9] = fallback;
  return request2[key9];
}
function inheritRequest(request2, prior) {
  if (!prior) return;
  const options5 = ["accountCount", "restartCase", "restartFor", "fullRetest"];
  for (const field3 of options5) {
    if (Object.hasOwn(prior, field3)) {
      ensure(equal(inherit(request2, field3, prior[field3]), prior[field3]), "不能改动原排队任务的验收范围");
    }
  }
}
function requireTestOptions(t, request2, role2, db) {
  if (request2.accountCount !== void 0) {
    ensure(
      request2.accountPool && t.coordinatorChat && role2 === QA && t.stage === "test" && [1, 2].includes(request2.accountCount),
      "跨身份实测需按同一已登记账号池申请两份测试身份"
    );
  }
  if (request2.restartCase !== void 0) {
    ensure(
      role2 === QA && t.stage === "test" && t.build?.validation === "runtime" && t.workspace?.mode === "write" && t.mode === "delivery" && t.coordinatorChat && typeof request2.restartCase === "string" && Object.hasOwn(t.cases ?? {}, request2.restartCase) && request2.environmentMode === "exclusive" && nonempty(bound(db, t).runtime?.localAI),
      "仅已登记本机独占环境的测试岗可指定原用例验证同产物重启"
    );
  }
  if (request2.fullRetest !== void 0) {
    ensure(request2.fullRetest === true && role2 === QA && t.stage === "test", "仅测试岗可明确全量重测");
  }
}
function prepareRequest({ t, job, role: role2, db, queued: queued2, handoff }, request2) {
  const prior = queued2 ?? handoff;
  inheritRequest(request2, prior);
  requireTestOptions(t, request2, role2, db);
  if (prior && nonempty(prior)) {
    for (const field3 of ["jointCheck", "sharedLogic"]) {
      if (Object.hasOwn(prior, field3) || Object.hasOwn(request2, field3)) {
        const required3 = Object.hasOwn(prior, field3) ? prior[field3] : false;
        ensure(inherit(request2, field3, required3) === required3, "排队或接管不可改变派工类型");
      }
    }
  }
  prepare2(t, request2, prior ?? {});
  const creating = request2.dataMode === "create";
  if (creating) {
    ensure(
      t.projectId && (request2.jointCheck === true || role2 === QA && t.stage === "test" && t.tester === role2 && t.build?.validation === "runtime") && !request2.parentRef && !request2.system && (!Object.hasOwn(request2, "environmentMode") || request2.environmentMode === "exclusive"),
      "dataMode=create 仅用于原岗联调或测试工程师独立运行验收，须独占环境。已有对象用 write 加实际 data 资源"
    );
    request2 = { ...request2, dataMode: "write", environmentMode: "exclusive" };
  }
  const resolved = { ...resume_fields(t, request2, role2, job) };
  if (queued2) {
    for (const field3 of ["scope", "include"]) {
      if (Object.hasOwn(queued2, field3)) {
        ensure(equal(inherit(resolved, field3, queued2[field3]), queued2[field3]), "请沿用排队时的派工范围");
      }
    }
  }
  scope(t, resolved, role2);
  if (Object.hasOwn(resolved, "include")) {
    const allowed4 = new Set(DOCUMENTS);
    ensure(Array.isArray(resolved.include) && resolved.include.every((id) => allowed4.has(id)), "材料类型无效");
  }
  if (queued2) {
    for (const field3 of [
      "environmentMode",
      "dataMode",
      "buildTool",
      "chat",
      "replacementReason",
      "parentRef"
    ]) {
      if (Object.hasOwn(queued2, field3)) inherit(resolved, field3, queued2[field3]);
    }
  }
  return { resolved, creating };
}
function routeRequest({ t, role: role2, queued: queued2 }, request2) {
  if (t.coordinatorChat) {
    if (role2 === "Worker") {
      const parent = val(request2, "parentRef");
      const owner2 = Object.values(t.jobs).find((j) => j.chat && j.ref === parent);
      ensure(
        !Object.hasOwn(request2, "chat") && role2 !== assignment(t) && owner2,
        "辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位"
      );
      ensure(!nonempty(queued2) || queued2?.parentRef === parent, "排队期间不能更换主派工");
      ensure(owner2?.role !== REVIEWER, "代码审查由原岗只读执行，不派辅助任务");
      limit_worker(request2, owner2);
    } else {
      ensure(!Object.hasOwn(request2, "parentRef"), "主责岗位须使用独立 Bot 聊天");
      inherit(request2, "chat", t.chats?.[role2] ?? "new");
    }
  }
  if (request2.restartFor !== void 0) {
    const restartFor = request2.restartFor;
    ensure(
      typeof restartFor === "string" && restartFor.trim() === restartFor && !!restartFor,
      "须传原测试 job"
    );
    assign3(t, { ...request2, restartFor });
  }
  if (role2 === OPS) {
    ensure(
      t.projectId && (["build", "fix", "diagnose"].includes(t.stage) || request2.restartFor) && !nonempty(t.verification) && (request2.environmentMode === "read" || request2.environmentMode === "exclusive") && !request2.accountPool && !request2.dataMode && !nonempty(request2.resources) && !request2.system && (!request2.buildTool || request2.environmentMode === "exclusive"),
      "实施岗仅本机环境，使用 environmentMode=exclusive 或 read，不分配代码、账户、远程或数据写入"
    );
  }
}
function resourceKeys({ t, job, role: role2, db, queued: queued2, handoff }, request2, creating) {
  let resources;
  if (Object.hasOwn(request2, "resources")) {
    const requested = names(request2, "resources");
    resources = requested.map((id) => key4(id));
  } else {
    resources = queued2 ? [...queued2.resources] : ["slot:" + t.item + "/" + job];
  }
  const prior = queued2 ?? handoff;
  if (nonempty(prior)) {
    ensure(!creating || nonempty(prior?.testData), "接管或排队不能更换数据目标");
    if (nonempty(prior?.testData)) request2.testData = prior?.testData;
  }
  if (t.caseSource?.copyFrom && role2 === QA && t.stage === "test") {
    ensure(creating || nonempty(request2.testData), "复制只在 dataMode=create 的隔离测试中使用");
  }
  if (creating || nonempty(request2.testData)) isolate_test_data(t, request2, resources);
  if (request2.restartFor) {
    verify(db, t, true);
    ensure(
      resources.every((resource) => resource.startsWith("slot:")),
      "重启协作沿用原测试环境占用，不能添加写入范围"
    );
  } else {
    resources = resource_keys(db, t, request2, resources);
  }
  if (handoff && nonempty(handoff)) {
    ensure(equal(new Set(handoff.resources), new Set(resources)), "接管必须保留原资源边界");
  }
  return resources;
}
function requireAvailable({ t, job, role: role2 }, pending5, active2) {
  ensure(
    !Object.entries(t.checkStop ?? {}).some(([id, stop]) => id === job || stop.role === role2),
    "先核实上次派工结果，用 checked 记录恢复依据"
  );
  ensure(
    !active2.some((lease) => lease.item === t.item && lease.job.role === role2),
    "本需求该角色已有派工，请核对或等待释放"
  );
  ensure(
    !Object.entries(pending5).some(([id, wait2]) => id !== job && wait2.role === role2),
    "该角色正在排队，先核实原任务"
  );
}
function allocate2({ t, rows, db, job, role: role2 }, request2, resources, active2) {
  direct(db, resources);
  let selected2 = null;
  if (t.coordinatorChat) {
    const [granted, account] = request(
      db,
      rows,
      t,
      request2,
      job,
      role2,
      resources
    );
    if (!granted) return null;
    selected2 = account;
  } else if (Object.hasOwn(request2, "accountPool")) {
    val(request2, "note");
    ensure(!resources.some((id) => id.startsWith("account:")), "不能同时指定账号和账号池");
    const pool = val(request2, "accountPool", 350);
    const account = allocate(db, rows, pool);
    if (!account || active2.length >= policy2(db).maxExecutors) {
      wait(t, job, pool, role2, resources);
      const wait2 = at(t.accountWait, job);
      if (Object.hasOwn(request2, "scope")) wait2.scope = request2.scope;
      if (Object.hasOwn(request2, "include")) wait2.include = request2.include;
      return null;
    }
    selected2 = account;
  }
  const identities = Array.isArray(selected2) ? selected2 : selected2 ? [selected2] : [];
  resources.push(...identities);
  for (const lease of active2) {
    for (const resource of resources) {
      for (const other of lease.job.resources) {
        ensure(
          !overlap(resource, other),
          "资源 " + resource + " 与事项 #" + lease.item + " 的 " + other + " 冲突"
        );
      }
    }
  }
  ensure(
    slotCost(request2, t.jobs) === 0 || active2.length < policy2(db).maxExecutors,
    "执行名额已满，请排队"
  );
  if (!Object.hasOwn(request2, "accountPool")) return {};
  return {
    accountPool: request2.accountPool,
    account: identities[0],
    ...identities.length > 1 ? { accounts: identities } : {}
  };
}
function register({ t, rows, db, job, role: role2 }, request2, resources, allocation) {
  clear_wait2(t, job);
  const plan5 = preview2(t);
  const entry = {
    role: role2,
    resources,
    ref: "",
    since: (/* @__PURE__ */ new Date()).toISOString(),
    instruction: val(request2, "note"),
    engine: engine(t, role2, role2 === "Worker" ? config(db, "models") : {})
  };
  t.jobs[job] = entry;
  if (request2.restartFor) {
    entry.restartRef = t.jobs[request2.restartFor].ref;
    entry.restartFor = request2.restartFor;
  }
  if (role2 === "Worker" && t.coordinatorChat) entry.parentRef = val(request2, "parentRef");
  if (request2.jointCheck === true) {
    entry.smokeBaseline = current2(t);
  } else if (ENGINEERS.has(role2) && (t.stage === "build" || t.stage === "fix") && t.workspace?.mode === "write" && !nonempty(active(t))) {
    entry.development = true;
  }
  if (plan5.graph?.ready.includes(job)) entry.graphReady = true;
  const fields2 = PLACEMENT_FIELDS;
  for (const field3 of fields2) {
    if (Object.hasOwn(request2, field3)) Object.assign(entry, { [field3]: request2[field3] });
  }
  entry.checkpoint = {
    at: now(),
    done: "已登记，未确认执行",
    next: val(request2, "note"),
    sideEffects: "未核实"
  };
  Object.assign(entry, allocation);
  if (Object.hasOwn(request2, "chat")) {
    let route2 = val(request2, "chat");
    if (route2 !== "new") {
      route2 = check_chat(t, role2, route2, rows, entry);
      ensure(t.chats?.[role2] === route2, "未找到本需求的原聊天，请先核对路由");
    } else if (Object.hasOwn(t.chats ?? {}, role2)) {
      entry.replacementReason = val(request2, "replacementReason");
    }
    entry.target = route2;
    if (request2.event) entry.dispatchEvent = request2.event;
  }
  t.next = val(request2, "note");
}
function reserve(t, event2, rows, db) {
  if (t.stage === "test" && event2.role === QA && required2(t)) requireCoverage(t);
  ensure(
    ["plan", "build", "test", "fix", "diagnose"].includes(t.stage),
    "当前阶段不可派工，裁决由本单负责人处理"
  );
  if (Object.hasOwn(event2, "accountPool")) {
    event2 = { ...event2, accountPool: canonical2(val(event2, "accountPool", 350)) };
  }
  ensure(t.run, "请先绑定实际 Run");
  const job = val(event2, "job");
  ensure(!Object.hasOwn(t.jobs, job), "已占用任务编号");
  const role2 = val(event2, "role");
  if (!t.projectId && !t.sessionScope && ENGINEERS.has(role2) && t.stage === "build") {
    const inferred = inferScope(event2);
    if (inferred) t.sessionScope = inferred;
  }
  if (t.coordinatorChat) {
    if (customBinding(t, role2))
      ensure(
        (t.workflow?.business || t.firstHandoff) && !t.projectId && !event2.accountPool && !event2.environmentMode && !event2.buildTool && !event2.dataMode && !event2.resources && !event2.system && !event2.parentRef,
        "通用岗位仅执行本团队业务流程"
      );
    else
      ensure(SPECIALISTS.has(role2) || role2 === "Worker", "仅向团队在用岗位派工，评审及裁决由本单负责人完成");
  }
  const first = firstCheck(t);
  if (first && (role2 === QA || role2 === REVIEWER)) ensure(role2 === first, "当前流程须先派" + first);
  if (role2 !== REVIEWER && nonempty(t.verification) && ["build", "fix", "test"].includes(t.stage)) {
    ensure(
      role2 === assignment(t) && !nonempty(t.inlineProof) && t.stage !== "test",
      "单岗位任务复用原验收证据。范围扩大或需单独复验请先切回独立验收"
    );
  }
  ensure(!Object.hasOwn(event2, "testData"), "testData 由调度器分配，独立新建测试数据用 dataMode=create");
  const pending5 = waits(t);
  const queued2 = Object.hasOwn(pending5, job) ? pending5[job] : void 0;
  const handoff = t.handoffs && Object.hasOwn(t.handoffs, role2) ? t.handoffs[role2] : void 0;
  const reservation2 = { t, rows, db, job, role: role2, queued: queued2, handoff };
  const { resolved, creating } = prepareRequest(reservation2, event2);
  routeRequest(reservation2, resolved);
  let resources = resourceKeys(reservation2, resolved, creating);
  if (role2 === REVIEWER) reserveReview(t, resolved, resources);
  const active2 = rows.flatMap((row) => Object.values(row.jobs).map((job2) => ({ item: row.item, job: job2 })));
  requireAvailable(reservation2, pending5, active2);
  if (queued2) {
    if (!Object.hasOwn(resolved, "resources")) resources = [...queued2.resources];
    ensure(
      (queued2.pool ?? null) === (resolved.accountPool ?? null) && queued2.role === role2 && equal(new Set(queued2.resources), new Set(resources)),
      "原排队条件已变，先核实并撤销旧排队"
    );
  }
  const allocation = allocate2(reservation2, resolved, resources, active2);
  if (allocation) {
    register(reservation2, resolved, resources, allocation);
    if (ENGINEERS.has(role2) && ["build", "fix"].includes(t.stage) && resources.some((k) => /^(schema|contract|data):/.test(k)))
      t.reviewRisk = true;
  }
  return null;
}

// scheduler/delivery-evidence.ts
function plan_check(t, x) {
  const {
    verification: kind2 = "independent",
    validation = "runtime",
    role: role2 = kind2 === "runtime-edit" ? QA : void 0
  } = x;
  if (kind2 === "independent") return null;
  const w = t.workspace;
  if (kind2 === "design") {
    ensure(
      t.projectId && t.coordinatorChat && w?.kind === "primary" && ["read", "write"].includes(at(w, "mode")) && t.strategy?.workType === "research" && x.documentOnly === true && !t.independentRequired && !x.independentRequired && !t.integrationOwner && !nonempty(t.smallBatch) && !x.dataMode && (x.validation === void 0 || x.validation === "source"),
      "仅限纯调研或设计文档，实施、数据操作和指定独立验收不可简化"
    );
    const { document = "" } = x;
    if (w?.mode === "write") {
      ensure(
        typeof document === "string" && document.startsWith("docs/") && document.endsWith(".md") && !["..", ":", "\\"].some((part2) => document.includes(part2)) && Path(document).toPosix() === document,
        "只写项目 docs 内明确的一份 Markdown 设计文档"
      );
      ensure(!Object.hasOwn(w.preserved ?? {}, document), "已有未提交修改，请先核实");
      document_state(t, document, false);
    } else {
      ensure(!document && t.mode === "report", "只读调研采用 report 和只读工作区");
    }
    t.verification = { kind: kind2, role: "架构师", label: "设计复核", validation: "source", document };
    t.owner = "架构师";
    return null;
  }
  ensure(
    t.projectId && t.coordinatorChat && x.risk === "low" && !x.independentRequired && !t.integrationOwner,
    "只可在本单确认低风险、无需独立验收的范围内简化"
  );
  if (kind2 === "runtime-edit") {
    if (role2 !== QA || w?.mode !== "runtime" || validation !== "runtime") {
      throw new ValueError("网页修改实测须由测试工程师使用 runtime 工作区");
    }
  } else if (kind2 !== "self" || !role2 || !ENGINEERS.has(role2) || w?.mode !== "write" || !["source", "runtime"].includes(validation)) {
    throw new ValueError("代码自测须为单一实现岗位和已绑定代码工作区");
  }
  const label2 = kind2 === "runtime-edit" ? "测试工程师修改并实测" : "工程师自测";
  t.verification = { kind: kind2, label: label2, role: role2, validation, reason: val(x, "note") };
  t.owner = role2;
  return null;
}
function document_state(t, doc, require_output = true) {
  const path2 = Path(at(at(t, "workspace"), "path")).resolve();
  const file = joinPath(path2, doc);
  ensure(file.resolve().isWithin(path2) && !file.isSymlink(), "文档路径无效");
  if (require_output) ensure(file.isFile() && file.stat().size > 0, "缺少设计文档");
  return { file: doc, digest: file_states(path2, [doc])[doc] };
}
function check_design(t, path2) {
  if (t.verification?.kind !== "design") return null;
  const doc = at(t.verification, "document");
  const w = at(t, "workspace");
  const diff = taskChanges(path2, at(w, "head"), w);
  diff.delete(doc);
  ensure(!diff.size, "方案复核发现其他改动，请核实范围");
  if (doc) ensure(equal(document_state(t, doc), t.build?.document), "验收文档已变更，请重新复核");
  return null;
}
function inline_release(t, j, x) {
  const v = at(t, "verification");
  const original = j.chat && at(j, "role") === at(v, "role") && !j.parentRef;
  let observed;
  if (at(v, "kind") === "design") {
    ensure(original, "需要原架构师交付");
    const doc = at(v, "document");
    observed = doc ? { document: document_state(t, doc) } : {};
  } else {
    ensure(original && nonempty(j.after) && equal(j.after, j.before), "需原岗在本次实测前后记录同版证据");
    observed = at(j, "after");
  }
  t.inlineProof = {
    ref: at(j, "ref"),
    version: at(t, "version"),
    rounds: at(t, "rounds"),
    role: j.role,
    observed,
    evidence: val(x, "evidence", 500)
  };
  return null;
}
function use_proof(t, path2) {
  const v = at(t, "verification");
  const record8 = t.inlineProof;
  const build3 = t.build;
  if (!record8 || !nonempty(record8) || at(record8, "version") !== at(t, "version") || at(record8, "rounds") !== at(t, "rounds") || at(record8, "role") !== at(v, "role") || !build3 || at(build3, "validation") !== at(v, "validation")) {
    throw new ValueError("本次未完成同版本原岗实测，禁止沿用旧证据");
  }
  const observed = at(record8, "observed");
  if (at(v, "kind") === "design") {
    if (Object.hasOwn(observed, "document")) build3.document = observed.document;
    check_design(t, path2);
  } else if (v.kind === "self") {
    const code = at(observed, "code");
    const files = taskChanges(path2, at(code, "base"), at(t, "workspace"));
    ensure(
      equal(files, new Set(Object.keys(code.files))) && equal(file_states(path2, code.files), code.files),
      "实测后代码变化，请按本次提交复验"
    );
  } else {
    ensure(observed.runtimeDigest === at(build3, "runtimeDigest"), "实测对象与候选摘要不符");
  }
  t.testRef = at(record8, "ref");
  build3.evidence = at(record8, "evidence");
  if (v.validation === "runtime") {
    t.runtimeProof = { ref: record8.ref, observed, candidate: at(t, "candidate") };
  }
  delete t.inlineProof;
  return null;
}
function candidate2(db, t, x) {
  const p = bound(db, t);
  const w = at(t, "workspace");
  const { validation = "runtime" } = x;
  ensure(["source", "runtime"].includes(validation), "验收类型无效");
  const path2 = verify(db, t, true);
  if (w.mode === "runtime") {
    ensure(
      validation === "runtime" && /^[0-9a-f]{64}$/.test(String(x.runtimeDigest)),
      "纯运行环境验收需要实际被测内容的 SHA-256，不能证明源码已通过"
    );
  }
  const build3 = {
    head: at(w, "head"),
    version: at(t, "version"),
    path: String(path2),
    validation,
    environment: at(p, "environment"),
    candidate: at(x, "candidate"),
    skills: at(at(t, "skillVersion"), "team"),
    ...nonempty(w.preserved) && {
      localBaseline: digest(canonicalJson(w.preserved))
    },
    ...w.mode === "runtime" && { runtimeDigest: x.runtimeDigest }
  };
  t.build = build3;
  delete t.runtimeProof;
  if (nonempty(t.verification)) use_proof(t, path2);
  freezeReview(t, p.codeReview);
  return null;
}
function isComponent(input) {
  return isKind(input, "dict");
}
function componentProof(obj) {
  if (typeof obj.deployment !== "string" || !obj.deployment.trim()) throw new ValueError("缺运行版本核实依据");
  const record8 = { deployment: obj.deployment.slice(0, 240) };
  if (Object.hasOwn(obj, "pid")) {
    const pid = int(obj.pid);
    ensure(0 < pid && pid <= 4294967295, "无效 PID");
    const stamp = processStamp(pid);
    if (!stamp) throw new ValueError("运行进程不可用");
    record8.pid = pid;
    record8.stamp = stamp;
  }
  if (Object.hasOwn(obj, "artifact")) {
    const file = Path(obj.artifact);
    ensure(file.isAbsolute() && file.isFile(), "构建产物不存在");
    const resolved = file.resolve();
    record8.artifact = String(resolved);
    record8.digest = digest2([resolved]);
    if (record8.stamp) {
      ensure(
        file.stat().mtimeMs / 1e3 <= Number(record8.stamp) / 1e7 - 11644473600 + 2,
        "产物晚于进程，版本待核实"
      );
    }
  }
  if (Object.hasOwn(obj, "image")) {
    if (typeof obj.image !== "string") throw new ValueError("需要文本");
    ensure(/^sha256:[0-9a-f]{64}$/.test(obj.image), "使用实际运行镜像摘要");
    record8.image = obj.image;
  }
  ensure(record8.image || record8.pid, "缺少实际进程或运行镜像");
  return record8;
}
function proof(x) {
  const obj = at(x, "runtime");
  if (!isComponent(obj)) throw new ValueError("缺运行版本核实依据");
  if (Object.hasOwn(obj, "components")) {
    const parts = obj.components;
    if (!Array.isArray(parts) || !parts.length || !parts.every((part2) => isComponent(part2) && !Object.hasOwn(part2, "components"))) {
      throw new ValueError("多组件验收需分别核实实际进程或镜像");
    }
    return { components: parts.map(componentProof) };
  }
  return componentProof(obj);
}
function recordBefore(t, j, current4) {
  ensure(!Object.hasOwn(j, "before"), "已记录首次观测");
  if (j.restartCase) {
    ensure(
      current4.artifact && current4.digest && current4.stamp && current4.pid && !current4.components,
      "重启验收须在操作前记录实际本机 PID 和产物 artifact 的绝对路径"
    );
    const smoke = t.smoke?.observed;
    const parts = smoke?.components ?? [smoke];
    const prior = parts.find((c) => c?.pid === current4.pid && c?.stamp === current4.stamp);
    if (prior?.artifact) {
      ensure(
        current4.artifact === prior.artifact && current4.digest === prior.digest,
        "与已核实交付产物不同，停止重启验证"
      );
    }
  }
  if (!j.fullRetest && followup(t)?.passed) {
    ensure(
      inherits(t, { ...j, before: current4, after: current4 }),
      "前次运行基线不匹配，先核对实际进程及版本说明。已变更时由负责人明确安排重新全验。"
    );
  }
  j.before = current4;
}
function observe2(db, t, x) {
  if (at(t, "stage") === "test" && required2(t)) {
    ensure(valid3(t), "先由测试工程师执行 rd.cjs test-plan <本次消息ID>，登记全量用例再进行实测");
  }
  const id = x.job ?? "";
  const j = Object.hasOwn(t.jobs, id) ? t.jobs[id] : void 0;
  assertFree(t, id);
  ensure(!j?.restartFor, "执行人使用 services 回执，前后实测由原测试岗登记");
  const v = t.stage === "build" || t.stage === "fix" ? t.verification : void 0;
  if (!j || !nonempty(j) || !(nonempty(v) || t.stage === "test" || j.jointCheck) || !at(j, "ref") || j.ref !== x.ref) {
    throw new ValueError("请关联已派发的实测任务");
  }
  const path2 = verify(db, t, !nonempty(v));
  if (nonempty(v)) ensure(at(v, "role") === at(j, "role") && !j.parentRef, "原岗实测不能使用辅助回执");
  const source2 = nonempty(v) && at(v, "validation") === "source";
  ensure(source2 || j.environmentMode === "exclusive", "运行实测需要独占环境");
  const current4 = source2 ? {} : proof(x);
  if (v?.kind === "self") current4.code = capture_code(t, j, path2);
  if (t.workspace?.mode === "runtime") {
    const digest3 = isComponent(x.runtime) ? x.runtime.runtimeDigest : void 0;
    ensure(
      /^[0-9a-f]{64}$/.test(String(digest3)) && (nonempty(v) || digest3 === t.build?.runtimeDigest),
      "实际运行内容与候选摘要不符"
    );
    current4.runtimeDigest = digest3;
  }
  if (at(x, "point") === "before") {
    recordBefore(t, j, current4);
  } else {
    ensure(x.point === "after" && j.before && !j.after, "需要先登记 before，每轮只接受一次 after");
    if (j.restartResult) ensure(current4.pid === j.restartResult.pid, "复测进程与执行人回执不一致");
    verifyAfter(j, current4);
    j.after = current4;
  }
  return null;
}

// scheduler/transition-receipt.ts
function checked(t, event2) {
  const key9 = val(event2, "job");
  const stops = t.checkStop;
  ensure(stops && Object.hasOwn(stops, key9), "缺少对应中断记录");
  const job = at(stops, key9);
  ensure(job.ref === val(event2, "ref"), "原派工引用不符");
  t.next = val(event2, "note");
  if (job.reviewReport) ensure(event2.completed === true, "已登记的代码审查回执须核实后保留，不得丢弃或另派");
  if (Object.hasOwn(event2, "recover")) recover(t, event2, key9, job);
  if (event2.completed === true) {
    ensure(!HOLD.has(t.stage), "暂停或阻塞期间不得补记交付，恢复后重新核验");
    if (nonempty(t.verification) && (t.stage === "build" || t.stage === "fix")) {
      inline_release(t, job, event2);
    }
    if (job.role === REVIEWER) finishReview(t, job);
    acceptTransfer(t, job);
    record6(t, job, event2);
    if (job.restartFor) complete2(t, job, { completed: true, services: event2.services ?? {} });
    save_proof(t, job, true);
  }
  delete stops?.[key9];
  if (!nonempty(stops)) delete t.checkStop;
  return null;
}
var escalationFields = /* @__PURE__ */ new Set([
  "op",
  "event",
  "item",
  "version",
  "rev",
  "run",
  "job",
  "taskId",
  "ref",
  "stopReason"
]);
function escalation(t, event2) {
  ensure(
    Object.keys(event2).every((key10) => escalationFields.has(key10)),
    "异常事件只登记关联标识和原因，不收原始输出"
  );
  const key9 = val(event2, "job");
  const job = t.jobs[key9];
  ensure(
    Object.hasOwn(t.jobs, key9) && nonempty(job) && !Object.hasOwn(job, "chat") && job.ref === val(event2, "ref") && val(event2, "run") === t.run && val(event2, "taskId") === job.taskId,
    "非本次在途 Worker 事件，先核实原 Run、任务和派工"
  );
  const stopReason = val(event2, "stopReason", 64);
  ensure(/^[a-zA-Z0-9_-]+$/.test(stopReason) && /[a-zA-Z0-9]/.test(stopReason), "无效的停止原因");
  job.attention = { event: at(event2, "event"), stopReason, at: now() };
  return null;
}
function attachChat(t, event2, rows, job) {
  const chat = check_chat(t, job.role, val(event2, "chat"), rows, job);
  const routes2 = t.chats ??= {};
  ensure(
    !Object.hasOwn(job, "target") || job.target === "new" || job.target === chat,
    "回执目标与预留聊天不符"
  );
  if (job.target === "new") {
    ensure(!t.usedChats?.includes(chat), "新会话回执指向已用聊天，请核实真实收件人");
  }
  if (Object.hasOwn(routes2, job.role) && routes2[job.role] !== chat && !job.replacementReason) {
    val(event2, "replacementReason");
  }
  job.chat = chat;
  routes2[job.role] = chat;
  (t.chatScopes ??= {})[job.role] = { key: scopeKey(t), version: t.version };
  t.usedChats = [.../* @__PURE__ */ new Set([...t.usedChats ?? [], chat])].sort();
}
function attach2(t, event2, rows) {
  const key9 = val(event2, "job");
  ensure(Object.hasOwn(t.jobs, key9), "找不到该任务，核对旧回执");
  const job = t.jobs[key9];
  const ref = val(event2, "ref");
  ensure(
    !job.ref && !rows.some((row) => Object.values(row.jobs).some((other) => other.ref === ref)),
    "重复派工引用"
  );
  if (job.parentRef) {
    ensure(
      !Object.hasOwn(event2, "chat") && Object.hasOwn(event2, "taskId") && !ref.startsWith("msg_"),
      "辅助任务请关联真实 Task 和 Dispatch"
    );
  } else if (t.coordinatorChat && Object.hasOwn(job, "target")) {
    ensure(!ref.startsWith("ctx_") && !ref.startsWith("dispatch:"), "岗位派工必须关联原始 Bot 消息");
  }
  if (Object.hasOwn(event2, "chat") || Object.hasOwn(job, "target")) attachChat(t, event2, rows, job);
  if (Object.hasOwn(event2, "taskId")) {
    ensure(!Object.hasOwn(job, "chat"), "定向 Bot 关联原消息，Worker 关联 Task");
    job.taskId = val(event2, "taskId");
  }
  t.attemptCount = (t.attemptCount ?? 0) + 1;
  job.ref = ref;
  delete job.sendFailed;
  delete job.dispatchEvent;
  job.progressAt = now();
  track_scope(t, job);
  attach(t, job);
  if (!job.previousRef) {
    const checkpoint2 = at(job, "checkpoint");
    checkpoint2.at = now();
    checkpoint2.done = "已派工，等待执行证据";
  }
  return null;
}
function requireStopped(t, event2, key9, job) {
  ensure(
    typeof job.ref === "string" && job.ref === event2.ref && event2.confirmed === true,
    "核对派工引用及实际停止证据"
  );
  if (job.chat) {
    const pending5 = waits(t);
    const groups = [t.jobs, pending5, t.checkStop ?? {}, t.handoffs ?? {}];
    ensure(
      !groups.some(
        (group) => Object.values(group).some((child) => child.parentRef === job.ref)
      ),
      "先核实并结束关联辅助任务，再释放岗位派工"
    );
  }
  assertFree(t, key9);
  if (job.restartFor) currentTarget(t, job);
}
function recordCompleted(t, event2, job) {
  acceptTransfer(t, job, event2.transfer);
  const runtimeTest = t.build?.validation === "runtime" && t.stage === "test" && job.role === at(t, "tester");
  if (runtimeTest) ensure(validPair(job), "缺少本次运行验收的前后观测，未完成请如实停操");
  if (nonempty(t.verification) && (t.stage === "build" || t.stage === "fix")) {
    inline_release(t, job, event2);
  }
  if (job.receipt) {
    ensure(
      Object.entries(job.receipt).every(
        ([key9, value]) => equal(Object.hasOwn(event2, key9) ? Reflect.get(event2, key9) : null, value)
      ),
      "必须沿用原测试岗已登记的逐项回执"
    );
  }
  if (t.stage === "test" && job.role === QA && required2(t)) {
    ensure(valid3(t) && nonempty(event2.results), "需已冻结用例和逐项 results，未执行用 UNTESTED");
  }
  if (job.role === REVIEWER) finishReview(t, job);
  record6(t, job, event2);
  if (job.restartFor) complete2(t, job, { completed: true, services: event2.services ?? {} });
  if (runtimeTest && job.after) {
    t.runtimeProof = { ref: job.ref, observed: job.after, candidate: t.candidate };
  }
}
function release2(t, event2, db) {
  const key9 = val(event2, "job");
  ensure(Object.hasOwn(t.jobs, key9), "找不到该任务，核对旧回执");
  const job = t.jobs[key9];
  requireStopped(t, event2, key9, job);
  t.next = val(event2, "note");
  const completed = Object.hasOwn(event2, "completed") ? event2.completed : false;
  ensure(typeof completed === "boolean" && (!completed || job.ref), "交付必须有实际派工引用和布尔完成标记");
  if (job.receipt && t.stage === "test")
    ensure(completed, "已登记的实测结果须原样接收。未通过或未测按真实结果裁决，不可丢弃回执");
  if (completed) recordCompleted(t, event2, job);
  else record6(t, job, event2);
  release(db, t, job, event2);
  if (job.ref) {
    if (!completed && !(job.accountPool && event2.accountStatus === "online"))
      record_stop(t, key9, job);
    t.lastStep = {
      job: key9,
      role: job.role,
      ref: job.ref,
      stage: t.stage,
      candidate: t.candidate,
      checkpoint: job.checkpoint ?? null,
      completed: completed === true,
      note: t.next
    };
  }
  save_proof(t, job, completed);
  if (completed && t.stage === "test" && job.role === QA && required2(t)) {
    const report3 = at(t, "caseReport");
    report3.file = publish(db, t, true);
  }
  delete t.jobs[key9];
  return null;
}

// scheduler/failure.ts
function engineer(x, t) {
  const role2 = val(x, "owner");
  if (t.verification?.kind === "design") ensure(role2 === "架构师", "文档修订由原架构师处理");
  else if (t.verification?.kind === "runtime-edit")
    ensure(role2 === QA, "网页配置仅由原测试岗位在授权范围内调整");
  else ensure(ENGINEERS.has(role2), "主修人使用前端或后端岗位，全栈由其中一人兼任");
  return role2;
}
function route_failure(t, x) {
  const repair = t.repair;
  if (!repair) at(t, "repair");
  const cause = val(x, "cause"), owner2 = engineer(x, t);
  if (nonempty(t.verification) && t.verification?.role !== owner2) delete t.verification;
  Object.assign(repair, { owner: owner2, cause });
  t.causes[cause] = (t.causes[cause] ?? 0) + 1;
  if (t.rounds >= 3) {
    Object.assign(t, {
      stage: "decision",
      previous: "escalate",
      owner: "研发总负责人",
      next: "返工次数耗尽，等待用户决策"
    });
    if (delegatedStep(t, "repair")) t.next = "负责人核实一次替代修复方案";
  } else if (t.causes[cause] >= 2 || repair.defects?.some((key9) => at(at(t.defects, key9), "failures") >= 2)) {
    Object.assign(t, { stage: "escalate", owner: "研发总负责人", next: "本单负责人核对失败证据并裁决" });
  } else {
    retry(t);
    Object.assign(t, { stage: "fix", rounds: t.rounds + 1, owner: owner2, next: val(x, "note") });
  }
  return null;
}

// scheduler/transition-verdict.ts
function candidate3(t, event2) {
  ensure(t.stage === "build" || t.stage === "fix", "当前不能提交候选版本");
  if (t.stage === "fix" && nonempty(t.repair)) {
    ensure(t.repair?.fixRef, "缺少对应工程师的修复派工回执");
  }
  prepare3(t, event2);
  if (t.projectId && !nonempty(t.verification) && (event2.validation === void 0 || event2.validation === "runtime") && (nonempty(t.cases) || t.intakeId)) {
    requireCoverage(t);
  }
  candidate(t, event2);
  const id = val(event2, "candidate");
  ensure(!t.history?.includes(id), "使用新的唯一构建标识");
  const history = t.history ??= [];
  history.push(id);
  delete t.assessment;
  reasons2(t, event2);
  const inline = nonempty(t.verification);
  const tester = inline ? at(t.verification, "role") : QA;
  ensure(!Object.hasOwn(event2, "tester") || event2.tester === tester, "验收人不符，核实本轮验收方式");
  delete t.testRef;
  t.stage = "test";
  t.candidate = id;
  t.next = inline ? t.verification?.kind === "design" ? "负责人复核设计文档" : "负责人核验实测" : "独立验收";
  t.owner = inline ? "研发总负责人" : tester;
  t.tester = tester;
  t.evidence = "";
  return null;
}
function requirePassEvidence(t) {
  if (!nonempty(t.verification) && required2(t)) {
    ensure(valid3(t) && t.caseReport?.file, "缺少测试设计或结果文档");
  }
  if (nonempty(t.cases)) {
    const covered = new Set(Object.values(t.cases ?? {}).map((c) => c.ac));
    ensure(equal(covered, new Set(t.criteria)), "有验收项缺用例");
  }
  const gaps2 = gaps(t);
  ensure(!nonempty(gaps2), "必验场景缺证或验证方式不符 " + dump(gaps2));
}
function pass(t, event2) {
  const passed = names(event2, "passed");
  ensure(equal(new Set(passed), new Set(t.criteria)), "用例不全或未匹配");
  ensure(!nonempty(event2.failed) && !nonempty(event2.blocked), "仍有失败或阻塞");
  if (nonempty(t.verification)) {
    ensure(event2.independent === false && event2.reviewed === true, "原岗实测需负责人核验，不能标作独立测试");
  } else {
    ensure(event2.independent === true, "需要独立实测证据");
  }
  for (const defect of Object.values(t.defects ?? {})) {
    if (t.criteria.includes(defect.criterion)) defect.state = "passed";
  }
  delete t.repair;
  const phase = t.phaseQueue?.shift();
  if (phase) {
    reset_check(t);
    t.stage = "plan";
    t.version++;
    reopen(t, { criteria: phase.criteria });
    delete t.cases;
    delete t.sessionScope;
    delete t.testMode;
    delete t.blind;
    if (t.authority?.override) {
      delete t.authority.override;
      t.authority.revision++;
    }
    delete t.codeReview;
    delete t.reviewRisk;
    delete t.extraRepair;
    delete t.reportedFailures;
    delete t.reportGaps;
    t.rounds = 0;
    t.causes = {};
    reset2(t, { checks: {} });
    t.candidate = "";
    t.evidence = "";
    t.owner = "研发总负责人";
    t.next = (phase.label ? phase.label + " · " : "") + "上一阶段已通过，继续本事项";
    t.currentPhase = phase.label ?? phase.criteria.join("、");
    return null;
  }
  t.stage = "done";
  t.owner = "研发总负责人";
  t.next = t.phaseIssues?.length ? "本阶段通过，汇总时保留此前失败与阻塞" : "已验收";
  return null;
}
function block2(t, event2) {
  if (t.mode === "report" && required2(t) && t.testRef && equal(new Set(Object.keys(t.caseReport?.results ?? {})), new Set(Object.keys(at(t, "cases")))) && Object.values(gaps(t)).includes("BLOCKED")) {
    blocked_report(t);
    recordIssue(t, "BLOCKED");
    return null;
  }
  if (nonempty(t.verification)) {
    reset_check(t);
    t.owner = QA;
    t.tester = QA;
  }
  delete t.testRef;
  t.next = val(event2, "note");
  t.stage = "blocked";
  t.previous = "test";
  return null;
}
function fail(t, event2) {
  const failed2 = names(event2, "failed");
  ensure(
    failed2.every((ac) => t.criteria.includes(ac)),
    "未定义的失败项"
  );
  if (t.verification?.kind === "design") {
    event2 = { owner: "架构师", ...event2 };
  } else if (t.mode === "report") {
    recordIssue(t, "FAIL");
    t.stage = "done";
    t.owner = "研发总负责人";
    t.next = "仅报告完成，产品未通过";
    t.reportedFailures = failed2;
    return null;
  }
  t.repair = {
    tester: assignment(t) ?? QA,
    failed: failed2,
    baseline: t.candidate,
    defects: track(t, event2, failed2)
  };
  if (t.verification?.kind === "runtime-edit" && event2.cause) event2 = { owner: QA, ...event2 };
  if (t.rounds >= 3) {
    t.stage = "decision";
    t.previous = "escalate";
    t.owner = "研发总负责人";
    t.next = delegatedStep(t, "repair") ? "三轮返工已用完，负责人核实一次新方案" : "三轮返工已用完，待用户决策";
  } else if (!event2.owner || !event2.cause) {
    t.stage = "diagnose";
    t.owner = "架构师";
    t.next = "只读定位，确定根因和主修角色";
  } else {
    route_failure(t, event2);
  }
  return null;
}
function verdict(t, event2) {
  ensure(t.stage === "test" && val(event2, "candidate") === t.candidate, "非当前待验收版本");
  const result3 = event2.result;
  validateFailure(t, event2);
  ensure(["PASS", "FAIL", "BLOCKED"].includes(result3), "无效结论");
  t.evidence = val(event2, "evidence", 500);
  if (result3 !== "BLOCKED") ensure(t.testRef, "需要当前候选版本的交付或实测回执");
  if (Object.hasOwn(event2, "tester")) {
    ensure(val(event2, "tester") === assignment(t), "验收人与本轮派工不符");
  }
  if (result3 === "PASS") {
    requireReview(t);
    requireWorkflow(t, event2);
    requirePassEvidence(t);
  }
  assess(t, event2);
  if (result3 === "PASS") return pass(t, event2);
  if (result3 === "BLOCKED") return block2(t, event2);
  return fail(t, event2);
}

// scheduler/transition-stage.ts
function reopen2(t, event2) {
  ensure(event2.workType !== "maintenance", "Git 维护用独立关联单，无需重开研发任务");
  ensure(!nonempty(t.jobs) && !nonempty(t.checkStop) && !nonempty(waits(t)), "有在途或未核实的结果，先核对");
  ensure(!recordedPhaseBlock(t), blockHint);
  ensure(t.stage === "done", "只允许重新打开已验收的需求，取消后另建关联需求");
  const previousMode = Object.hasOwn(t, "mode") ? t.mode : "delivery";
  const mode = Object.hasOwn(event2, "mode") ? event2.mode : previousMode;
  ensure(mode === "delivery" || mode === "report", "核实本次授权范围");
  if (mode && mode !== previousMode) {
    if (t.projectId && mode === "delivery" && event2.workType !== "research") {
      ensure(
        Object.hasOwn(event2, "size") && Object.hasOwn(event2, "hasUI"),
        "由报告进入实施先按本次授权重新判定规模和审批"
      );
    }
    const scopeReason = val(event2, "scopeReason");
    t.mode = mode;
    t.scopeReason = scopeReason;
  }
  if (t.review?.steps?.length) {
    const prior = t.priorReviews ??= [];
    prior.push(at(t.review, "accepted"));
    t.review.accepted = {};
  }
  if (t.maintenance && nonempty(t.maintenance)) {
    const prior = t.priorMaintenance ??= [];
    prior.push(t.maintenance);
    delete t.maintenance;
    ensure(
      Object.hasOwn(event2, "criteria") && Object.hasOwn(event2, "size") && Object.hasOwn(event2, "hasUI"),
      "维护后恢复研发，请按实际研发范围重新标明本次需求及规模"
    );
  }
  reopen(t, event2);
  delete t.currentPhase;
  delete t.sessionScope;
  delete t.testMode;
  delete t.blind;
  if (t.phaseQueue?.length) {
    ensure(equal(t.criteria, t.phaseQueue[0].criteria), "上轮仍有排队阶段，请按原队首续办");
    const resumed = t.phaseQueue.shift();
    t.currentPhase = resumed.label ?? t.criteria.join("、");
  } else delete t.phaseIssues;
  if (event2.phaseQueue !== void 0) enqueue(t, event2.phaseQueue);
  if (t.authority?.override) {
    delete t.authority.override;
    t.authority.revision++;
  }
  reset2(t, event2);
  delete t.codeReview;
  delete t.codeReviewRequired;
  delete t.reviewRisk;
  delete t.reportedFailures;
  delete t.reportGaps;
  delete t.externalClosure;
  delete t.extraRepair;
  delete t.repair;
  reset_check(t);
  const next2 = val(event2, "note");
  t.stage = "plan";
  t.version++;
  t.candidate = "";
  t.evidence = "";
  t.rounds = 0;
  t.causes = {};
  t.owner = "研发总负责人";
  t.next = next2;
  return null;
}
function cancel(t, event2) {
  ensure(!nonempty(t.checkStop), "先核实副作用，不能通过取消提前释放资源");
  delete t.slotWait;
  delete t.handoffs;
  delete t.recoveryLimit;
  delete t.accountWait;
  delete t.checkStop;
  delete t.workspaceWait;
  delete t.approval;
  t.next = val(event2, "note");
  t.stage = "canceled";
  return null;
}
function resume(t, event2, db) {
  ensure(HOLD.has(t.stage), "当前状态无需恢复");
  if (nonempty(t.recoveryLimit)) {
    val(event2, "userDecision");
    delete t.recoveryLimit;
  }
  ensure(
    !(nonempty(t.repair) && t.rounds >= 3 && !t.extraRepair && t.previous === "escalate"),
    "返工已用完，请提交新方案由用户决定是否再试一次或取消"
  );
  ensure(!nonempty(t.checkStop), "请先逐项 checked 核实停止现场");
  if (db) reconcileRounds(t, db);
  const previous = at(t, "previous");
  delete t.previous;
  t.next = val(event2, "note");
  t.stage = previous;
  if (nonempty(t.pausedWorkspace)) {
    delete t.build;
    delete t.testRef;
    delete t.verification;
    t.candidate = "";
    t.next = "重新申请主工作区，按最新基线核实验收范围";
  }
  return null;
}
function reassign(t, event2) {
  ensure(t.stage === "fix" || t.stage === "test", "仅在主修或验收人员不可用时换岗");
  const old = assignment(t);
  let dest;
  if (t.stage === "test") {
    dest = val(event2, "tester");
    ensure(dest === QA, "独立验收由测试工程师完成");
    reset_check(t);
    t.tester = dest;
  } else {
    dest = engineer(event2, t);
    reset_check(t);
    ensure(dest !== old, "同岗位换聊天请用 replacementReason");
    const repair = at(t, "repair");
    delete repair.fixRef;
    repair.owner = dest;
  }
  t.next = val(event2, "note");
  t.owner = dest;
  return null;
}
function revise(t, event2) {
  ensure(
    !nonempty(t.repair) && !nonempty(t.recoveryLimit) && !nonempty(t.checkStop) && !nonempty(t.handoffs) && t.stage !== "decision",
    "变更不能清空未结缺陷、待决策或中断记录"
  );
  delete t.slotWait;
  if (nonempty(t.accountWait)) {
    t.scopeChange = val(event2, "scopeChange");
    ensure(!equal(new Set(names(event2, "criteria")), new Set(t.criteria)), "验收未变，不重置返工");
  }
  delete t.repair;
  delete t.testRef;
  delete t.previous;
  delete t.accountWait;
  delete t.recoveryLimit;
  delete t.handoffs;
  delete t.lastStep;
  reset_check(t);
  const criteria = names(event2, "criteria");
  const next2 = val(event2, "note");
  t.stage = "plan";
  t.version++;
  t.criteria = criteria;
  t.candidate = "";
  t.evidence = "";
  t.owner = "研发总负责人";
  t.next = next2;
  return null;
}
function build(t, event2, db) {
  ensure(t.stage === "plan", "请先定义方案及验收条件");
  const scope2 = event2.sessionScope !== void 0 ? scopeValue(event2.sessionScope) : !t.projectId || event2.repository ? inferScope(event2) : void 0;
  if (scope2) t.sessionScope = scope2;
  if (event2.blind !== void 0) {
    ensure(typeof event2.blind === "boolean", "blind 传布尔值");
    t.blind = event2.blind;
  }
  if (event2.testMode !== void 0) {
    ensure(
      ["business", "reproduction", "technical"].includes(event2.testMode),
      "testMode 取 business、reproduction 或 technical"
    );
    t.testMode = event2.testMode;
  }
  ensure(!Object.hasOwn(event2, "copyFrom") || Object.hasOwn(event2, "fromItem"), "复制来源须关联原测试事项");
  if (Object.hasOwn(event2, "fromItem")) {
    const prior = selected(db, t, event2);
    ensure(
      Object.entries(prior.cases).every(([id, value]) => equal(event2.cases?.[id], value)),
      "原定义已变化，重新确认本次范围"
    );
    t.caseSource = prior.source;
  }
  if (event2.verification === void 0 && event2.risk === "low" && t.strategy?.exposure === "low" && t.review?.size === "S" && t.workspace?.mode === "write" && event2.integration === "source" && !t.independentRequired && !t.workflow?.stages.some((group) => group.some((n) => n.kind === 2))) {
    event2 = { ...event2, verification: "self", validation: "source", role: event2.role ?? t.owner };
  }
  plan2(t, event2);
  if (t.projectId && (event2.verification ?? "independent") === "independent" && event2.integration !== "source" && nonempty(t.cases)) {
    requireCoverage(t);
  }
  if (event2.risk === "high" || event2.exposure === "high") {
    const strategy = t.strategy ??= {};
    strategy.exposure = "high";
  }
  const independent3 = !Object.hasOwn(event2, "verification") || event2.verification === "independent";
  if (t.workflow?.stages.some((group) => group.some((n) => n.kind === 2)))
    ensure(independent3, "当前流程要求独立验收");
  if (t.independentRequired) ensure(independent3, "本单已明确独立核验");
  if (t.strategy?.exposure === "high") ensure(independent3, "高风险保留独立验收");
  if (event2.codeReviewRequired !== void 0) {
    ensure(
      typeof event2.codeReviewRequired === "boolean" && t.projectId && t.workspace?.mode === "write" && t.mode === "delivery",
      "代码审查仅用于代码交付，传 codeReviewRequired 布尔值"
    );
    if (event2.codeReviewRequired) t.codeReviewRequired = true;
  }
  plan_check(t, event2);
  configure(t, event2);
  t.next = val(event2, "note");
  t.stage = "build";
  return null;
}
function independent2(t, event2) {
  ensure(nonempty(t.verification) && ["build", "fix", "test"].includes(t.stage), "原岗实测才需切换");
  if (t.stage === "fix") {
    const repair = at(t, "repair");
    if (t.verification?.kind === "design") repair.tester = QA;
    if (repair.owner === QA) {
      const owner2 = engineer(event2, {});
      repair.owner = owner2;
      delete repair.fixRef;
      t.owner = owner2;
    }
  }
  transfer_self(t);
  reset_check(t);
  delete t.caseReport;
  if (t.stage === "test") {
    t.owner = QA;
    t.tester = QA;
    if (nonempty(t.cases) && t.build?.validation === "runtime") t.build.caseDesign = true;
  } else if (t.stage === "build") {
    t.owner = "研发总负责人";
  }
  t.next = val(event2, "note");
  return null;
}
function ruling(t, event2) {
  ensure(t.stage === "escalate" && (t.rounds < 3 || t.extraRepair), "裁决不能绕过返工上限");
  ensure(
    event2.reviewed === true && (t.repair?.reviewRef || t.testRef) && t.evidence,
    "负责人须核对本轮失败回执与证据，再记录裁决依据"
  );
  const repair = at(t, "repair");
  const owner2 = engineer(event2, t);
  repair.owner = owner2;
  if (nonempty(t.verification) && t.verification?.role !== owner2) delete t.verification;
  const plan5 = val(event2, "note");
  const failed2 = repair.failed;
  ensure(
    !t.rulings?.some((r) => r.plan === plan5 && equal(new Set(r.failed), new Set(failed2))),
    "同一失败项需调整处理方案"
  );
  const rulings = t.rulings ??= [];
  rulings.push({ plan: plan5, failed: failed2 });
  retry(t);
  delete t.extraRepair;
  repair.ruling = repair.reviewRef ? { note: plan5, reviewRef: repair.reviewRef } : { note: plan5, testRef: at(t, "testRef") };
  t.stage = "fix";
  t.rounds++;
  t.owner = owner2;
  t.next = plan5;
  return null;
}
function unsupported(_event) {
  throw new ValueError("不支持的操作");
}
function advance(t, event2, db) {
  switch (event2.op) {
    case "cancel":
      return cancel(t, event2);
    case "resume":
      return resume(t, event2, db);
    case "blocked":
    case "paused":
    case "decision":
      if (t.stage === "test" && event2.op === "blocked") delete t.testRef;
      if (!HOLD.has(t.stage)) t.previous = t.stage;
      t.next = val(event2, "note");
      t.stage = event2.op;
      return null;
  }
  const previousBlock = recordedPhaseBlock(t);
  if (previousBlock && event2.op === "verdict" && event2.result === "BLOCKED") throw new ValueError(blockHint);
  const reconcileBlock = event2.op === "phase-blocked" && previousBlock;
  ensure(
    reconcileBlock || !HOLD.has(t.stage) || t.stage === "decision" && event2.op === "revise",
    "请先核实恢复条件"
  );
  ensure(!nonempty(t.handoffs) || event2.op === "revise", "有未接手的任务，先核实原派工");
  ensure(!nonempty(t.recoveryLimit) || event2.op === "revise", "接管次数已达上限，请转 decision");
  ensure(
    !nonempty(t.checkStop) || event2.op === "verdict" && event2.result === "BLOCKED",
    "先核实中断现场并逐项 checked"
  );
  ensure(!nonempty(waits(t)) || event2.op === "revise", "仍有资源排队项，先核实处理");
  switch (event2.op) {
    case "phase-blocked": {
      ensure(
        t.mode === "report" && !t.projectId && t.currentPhase && event2.reviewed === true && !t.verification && (reconcileBlock || ["plan", "build", "test"].includes(t.stage)) && !t.approval && !required2(t) && (reconcileBlock || !t.candidate || !!t.testRef),
        "仅限已核实且无在途的非项目分阶段报告。"
      );
      const missing = t.testRef ? gaps(t) : Object.fromEntries(t.criteria.map((k) => [k, "BLOCKED"]));
      if (t.testRef)
        ensure(
          t.stage === "test" && t.caseReport?.candidate === t.candidate && Object.keys(missing).length && Object.values(missing).every((v) => v === "BLOCKED"),
          "仅可登记本候选已确认的阻塞。失败和通过仍需按原回执裁定。"
        );
      t.evidence = safeText(event2.evidence, 500);
      t.next = val(event2, "note");
      t.reportGaps = missing;
      recordIssue(t, "BLOCKED");
      delete t.previous;
      t.stage = "done";
      t.owner = "研发总负责人";
      return null;
    }
    case "reassign":
      return reassign(t, event2);
    case "revise":
      return revise(t, event2);
    case "plan":
      ensure(t.stage === "queued", "已受理");
      plan2(t, event2);
      t.next = val(event2, "note");
      t.stage = "plan";
      return null;
    case "build":
      return build(t, event2, db);
    case "independent":
      return independent2(t, event2);
    case "candidate":
      return candidate3(t, event2);
    case "review-decision":
      return decideReview(t, event2);
    case "verdict":
      return verdict(t, event2);
    case "route":
      ensure(t.stage === "diagnose" && nonempty(t.repair?.diagnoseRef), "先核实定位回执");
      route_failure(t, event2);
      return null;
    case "ruling":
      return ruling(t, event2);
    default:
      return unsupported(event2);
  }
}

// scheduler/transition.ts
function apply2(task, event2, rows, db) {
  at(event2, "op");
  at(task, "stage");
  at(task, "jobs");
  if (event2.op === "candidate" || event2.op === "reserve") requireWorkflow(task, event2);
  switch (event2.op) {
    case "workflow-skip":
      return skipWorkflow(task, event2);
    case "sync":
      task.synced = at(task, "rev");
      return null;
    case "new":
      return null;
    case "answer":
      ensure(event2.verified === true, "核实用户本人明确回复和材料版本");
      return answer(task, event2);
    case "graph":
      return reset(task, event2.nodes ?? null);
    case "ops-review":
    case "ops-take":
    case "ops-result":
    case "ops-drop":
      return apply(db, task, event2, rows);
    case "review":
      return review(task, event2);
    case "change":
      return delta(task, event2);
    case "repair-review":
      ensure(
        task.stage === "decision" && nonempty(task.repair) && task.rounds >= 3 && task.previous === "escalate",
        "只有返工超限才提交新方案"
      );
      return start(task, event2, "repair");
    case "reopen":
      return reopen2(task, event2);
  }
  ensure(!CLOSED.has(task.stage), "已关闭");
  switch (event2.op) {
    case "phases":
      ensure(["queued", "plan", "build", "test", "fix"].includes(task.stage), "请在活动需求中追加阶段");
      return enqueue(task, event2.phaseQueue);
    case "append":
      return append_small(task, event2);
    case "priority":
      task.priority = val(event2, "priority");
      return null;
    case "bind": {
      const run2 = val(event2, "run");
      ensure(!task.run || task.run === run2, "已有 Run");
      ensure(!rows.some((row) => row.item !== task.item && row.run === run2), "Run 已绑定其他事项");
      task.run = run2;
      return null;
    }
    case "unqueue": {
      const job = val(event2, "job");
      ensure(
        Object.hasOwn(task.slotWait ?? {}, job) || Object.hasOwn(task.accountWait ?? {}, job),
        "没有对应排队项"
      );
      clear_wait2(task, job);
      task.next = val(event2, "note");
      return null;
    }
    case "checked":
      return checked(task, event2);
    case "depend":
      ensure(["queued", "plan", "build", "blocked"].includes(task.stage), "候选验收后先分析变更再调整依赖");
      depend(task, event2, rows);
      return null;
    case "reserve":
      return reserve(task, event2, rows, db);
    case "escalation":
      return escalation(task, event2);
    case "attach":
      return attach2(task, event2, rows);
    case "release":
      return release2(task, event2, db);
    case "note":
      task.next = val(event2, "note");
      if (Object.hasOwn(event2, "owner")) task.owner = val(event2, "owner");
      return null;
    case "revise":
      if (task.phaseQueue?.length) {
        const pending5 = new Set(task.phaseQueue.flatMap((p) => p.criteria));
        ensure(!names(event2, "criteria").some((id) => pending5.has(id)), "不得把后续阶段重复计入当前阶段");
      }
      if (task.nextBatch?.length) {
        const pending5 = new Set(task.nextBatch);
        const criteria = names(event2, "criteria");
        ensure(!criteria.some((id) => pending5.has(id)), "不得把已排入下一批的项重复计入本批");
      }
  }
  ensure(!nonempty(task.jobs), "仍有在途执行，请核实停止并释放后再切换阶段");
  return advance(task, event2, db);
}

// scheduler/delivery.ts
function merge2(root, head, target2, item) {
  if (git(root, "merge-base", head, target2) !== target2) {
    git(root, "merge-tree", "--write-tree", head, target2);
    ensure(git(root, "rev-parse", "HEAD") === head && clean(root), "主分支已更新");
    const additions = git(root, "diff", "--name-only", "--diff-filter=ACRT", "-z", head, target2);
    for (const rel of additions.split("\0")) {
      if (!rel) continue;
      const file = joinPath(root, rel);
      if (file.exists() || file.isSymlink()) {
        ensure(git(root, "ls-files", "--", ":(literal)" + rel), "目标与本地未跟踪或忽略的文件冲突");
      }
    }
    git(root, "merge", "--no-overwrite-ignore", "--no-edit", "-m", "集成需求 #" + item, target2);
  }
  const merged2 = git(root, "rev-parse", "HEAD");
  git(root, "merge-base", "--is-ancestor", target2, merged2);
  return merged2;
}
function integrate(db, t, data) {
  ensure(at(t, "stage") === "integrate" && !nonempty(t.checkStop) && !nonempty(waits(t)), "当前不可集成");
  ensure(
    available(db, data).some((r) => r.step === "integrate" && r.item === t.item),
    "主工作区另有持有者或前序集成需求"
  );
  const w = at(t, "workspace");
  verify(db, t, true);
  const p = bound(db, t);
  const [root, , head] = primary(p);
  ensure(clean(root) && !holders(t, data, root).length, "主工作区有其他需求或修改，留在集成队列");
  ensure(w.kind === "temporary" && at(at(t, "build"), "head") === w.head, "待集成版本不一致");
  const merged2 = merge2(root, head, w.head, t.item);
  Object.assign(t, { temporary: w });
  t.workspace = {
    kind: "primary",
    path: String(root),
    base: head,
    head: merged2,
    mode: "write",
    branch: p.personalBranch,
    generation: at(t, "version")
  };
  t.stage = "build";
  t.integrationOwner = true;
  t.preIntegration = { candidate: at(t, "candidate"), evidence: at(t, "evidence") };
  reset_check(t);
  const event2 = {
    op: "candidate",
    candidate: "integrated-" + t.item + "-" + merged2 + "-" + t.version,
    validation: at(t.build, "validation")
  };
  if (event2.validation === "runtime" && pending4(t)) {
    t.next = "集成后提交或工作区已变，原岗重验主路径再提交验收";
    t.candidate = "";
    t.evidence = "";
    return null;
  }
  apply2(t, event2, data, db);
  return candidate2(db, t, event2);
}
function cleanupTarget(t) {
  return nonempty(t.temporary) ? t.temporary : t.workspace;
}
function pending_tree(t) {
  const w = cleanupTarget(t);
  return ["done", "canceled"].includes(at(t, "stage")) && w?.kind === "temporary" && !w.removed;
}
function checkTreeUsage(db, t, path2) {
  ensure(
    !git(path2, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory"),
    "存在被忽略的内容，先核对是否为可回收的本次构建产物"
  );
  const index = git(path2, "ls-files", "--stage");
  ensure(!/^160000 /m.test(index), "含子模块，保留核实");
  ensure(!processUsing(path2), "临时树仍被进程引用或无法确认，保留待查");
  const tickets3 = tickets(db);
  for (const other of Object.values(tickets3)) {
    if (at(other, "item") === t.item) continue;
    for (const w of [other.workspace, other.temporary]) {
      ensure(!w?.path || w.removed || !equal(Path(w.path).resolve(), path2), "另一事项仍登记该目录");
    }
  }
  const entries3 = git(path2, "ls-files", "-v");
  ensure(
    !entries3 || entries3.split(/\r?\n/).every((line) => line.startsWith("H ")),
    "有特殊索引文件，保留核实"
  );
}
function cleanup(db, t, x) {
  const p = bound(db, t);
  const w = cleanupTarget(t);
  if (!w || !pending_tree(t) || x.confirmed !== true || p.autoCleanup !== true || nonempty(t.jobs) || nonempty(t.checkStop) || nonempty(t.handoffs)) {
    throw new ValueError("仅回收已结束且确认无占用的团队临时工作树");
  }
  ensure(["read", "write"].includes(at(w, "mode")) && !nonempty(w.preserved), "保留用户文件或异常工作区");
  if (t.stage === "canceled" || nonempty(t.reportedFailures)) {
    ensure(at(w, "head") === at(w, "base") && !nonempty(w.commits), "未验收的代码成果需保留，核实后处理");
  }
  const [root, , head] = primary(p);
  const path2 = verify(db, { ...t, workspace: w }, true);
  const branch2 = at(w, "branch");
  ensure(!equal(path2, root) && branch2 === temporaryBranch(p, t.item, at(w, "generation")), "非本单临时分支");
  checkTreeUsage(db, t, path2);
  ensure(git(root, "merge-base", w.head, head) === w.head, "存在尚未集成的提交，保留工作树");
  ensure(clean(path2) && git(path2, "rev-parse", "HEAD") === w.head, "回收前工作树已变化");
  git(root, "worktree", "remove", path2);
  ensure(git(root, "rev-parse", "refs/heads/" + branch2) === w.head, "分支已变化，保留分支");
  git(root, "branch", "-d", "--", branch2);
  w.removed = true;
  return null;
}
function adopt(db, t, x) {
  ensure(
    ["build", "fix", "plan"].includes(at(t, "stage")) && at(at(t, "workspace"), "mode") === "write" && x.reviewed === true,
    "须核实新提交和本单归属"
  );
  const w = at(t, "workspace");
  const p = bound(db, t);
  const path2 = Path(w.path);
  const head = verify_root(path2, at(w, "branch"), joinPath(Path(p.root), ".git").resolve());
  ensure(
    at(x, "previous") === at(w, "head") && at(x, "head") === head && clean(path2),
    "工作区未清理或提交变化"
  );
  git(path2, "merge-base", "--is-ancestor", w.head, head);
  if (p.protected?.length) {
    ensure(!git(path2, "diff", "--name-only", w.head, head, "--", ...p.protected), "存在受保护文件变更");
  }
  w.head = head;
  return null;
}
function handle(db, t, x, data) {
  at(x, "op");
  if (x.op === "observe") return observe2(db, t, x);
  if (x.op === "commit") return commit(db, t, x);
  ensure(!nonempty(at(t, "jobs")) && !nonempty(t.checkStop), "仍有在途任务或待核查写入");
  switch (x.op) {
    case "reconcile-branch":
      ensure(
        at(t, "stage") === "integrate" && at(at(t, "workspace"), "kind") === "temporary",
        "仅待集成的临时分支可处理冲突"
      );
      verify(db, t, true);
      t.stage = "build";
      t.candidate = "";
      t.evidence = "";
      t.next = "在当前临时分支合入个人分支最新提交并解决冲突，然后重新验收";
      delete t.testRef;
      delete t.runtimeProof;
      return null;
    case "adopt":
      return adopt(db, t, x);
    case "workspace":
      ensure(
        !nonempty(t.verification) || at(at(t, "workspace"), "mode") === at(x, "mode"),
        "范围变化先切回独立验收"
      );
      return assign2(db, t, x, data);
    case "integrate":
      return integrate(db, t, data);
    case "cleanup":
      return cleanup(db, t, x);
    default:
      throw new ValueError("未知工作区操作");
  }
}

// scheduler/next-step.ts
function next_step(t) {
  const step2 = t.stage;
  const closed = CLOSED.has(step2), held = HOLD.has(step2);
  if (nonempty(t.checkStop) && !held && !closed) return { awaiting: "check-stop" };
  if (nonempty(pending_tree(t))) return { nextAction: "cleanup" };
  if (closed) return {};
  const review4 = intent(t);
  if (nonempty(review4)) return review4;
  if (held && delegatedStep(t, "repair")) return { nextAction: "prepare-review", reviewStep: "repair" };
  if (recordedPhaseBlock(t)) return { nextAction: "phase-blocked" };
  if (held) return {};
  if (nonempty(t.workspaceWait)) return { awaiting: "workspace" };
  const attention = Object.keys(t.jobs).filter((k) => nonempty(t.jobs[k].attention));
  if (attention.length) return { awaiting: "inspect-worker", inspect: attention };
  if (nonempty(t.recoveryLimit)) return { awaiting: "decision" };
  const ops = nonempty(t.opsRunning) ? t.opsRunning : t.opsGrant;
  if (nonempty(ops))
    return { awaiting: nonempty(t.opsRunning) ? "ops-result" : "ops-take", request: at(ops, "request") };
  if (step2 === "escalate") return { awaiting: "ruling" };
  const queue = waits(t);
  for (const [role3, job] of Object.entries(t.handoffs ?? {})) {
    if (!Object.hasOwn(queue, at(job, "job")) && !Object.values(t.jobs).some((j) => j.role === role3))
      return { dispatch: { ...job, step: "recover" } };
  }
  const receipt2 = decision(t);
  if (receipt2 && isolatedReport(t))
    return {
      decision: {
        ...receipt2,
        action: "review",
        reason: "原测试结果已登记，确认停止后 review → decide，勿转录、降级或重复执行。"
      }
    };
  if (receipt2) return { decision: receipt2 };
  const reviewState = t.codeReview;
  if (step2 === "test" && reviewState?.required && reviewState.candidate === t.candidate) {
    const held2 = [...Object.values(t.jobs), ...Object.values(queue)];
    const first = firstCheck(t);
    const needsReview = reviewState.status === "pending" && (!first || first === REVIEWER);
    if (needsReview && !held2.some((j) => j.role === REVIEWER))
      return { dispatch: { role: REVIEWER, chat: t.chats?.[REVIEWER] ?? "new", step: "code-review" } };
    if (!held2.length && ["blocked", "decision"].includes(reviewState.status))
      return { awaiting: "review-decision" };
    if (!first && !t.testRef && t.tester && !held2.some((j) => j.role === t.tester) && held2.some((j) => j.role === REVIEWER))
      return { dispatch: { role: t.tester, chat: chatChoice(t, t.tester).chat, step: step2 } };
  }
  if (nonempty(t.jobs) || nonempty(queue)) return {};
  const check6 = suggest(t);
  if (check6) return { devCheck: check6 };
  const role2 = assignment(t);
  if (!role2) return {};
  const chat = chatChoice(t, role2).chat;
  if (step2 === "build" || step2 === "fix") {
    const failed2 = unfinished(t);
    if (failed2.length) return { dispatch: { role: role2, chat, failed: failed2, step: step2 } };
  }
  const proof2 = step2 === "test" ? t.testRef : step2 === "build" ? t.inlineProof : step2 === "fix" ? t.repair?.fixRef : t.repair?.diagnoseRef;
  if (nonempty(proof2))
    return { awaiting: step2 === "test" ? "verdict" : step2 === "diagnose" ? "route" : "candidate" };
  return { dispatch: { role: role2, chat, failed: t.repair?.failed ?? [], step: step2 } };
}

// scheduler/notices.ts
function inspectNotification(file, item, job, mail2) {
  return withDb(
    file,
    (db) => {
      const row = db.one("SELECT data FROM tickets WHERE id=?", item);
      if (!row) return false;
      const t = decodeLedger(row.data);
      const n = t.jobs?.[job]?.notice;
      if (!n || n.state === "delivered" || n.state === "pending") return false;
      const current4 = noticeTarget(t, job, n.kind, n.ref);
      if (!current4 || !matchesNotice(n, current4) || !permits(t, mirror(db, item))) return false;
      const answers = mail2.filter(
        (m) => m.id && m.run_id === n.run && m.delivered_at && m.from_handle === "orca_session_id:" + n.from && (n.messageId ? m.id === n.messageId : !!n.marker && typeof m.body === "string" && m.body.endsWith(n.marker)) && (n.kind === "restart" ? m.type === "question" && m.to_handle === "orca_session_id:" + n.to : matchesReply(m, mail2, n.run, n.replyTo ?? n.question, n.from, n.to))
      );
      if (answers.length !== 1) return false;
      n.state = "delivered";
      n.messageId = answers[0].id;
      db.run(
        "UPDATE tickets SET data=? WHERE id=?",
        encodeLedger(t, { escapeUnicode: false, sortKeys: true }),
        item
      );
      return true;
    },
    "write"
  );
}
function prepareNotice(t, job, kind2, ref) {
  const next2 = noticeTarget(t, job, kind2, ref);
  if (!next2) return;
  const j = t.jobs[job];
  if (j.notice?.ref === ref && j.notice.kind === kind2) return;
  if (kind2 === "results" && j.notice?.kind === "restart" && j.notice?.messageId && j.notice?.ref === j.restartResult?.ref && j.notice?.question === next2.question && j.notice.to === next2.from && j.notice.from === next2.to && j.notice.run === next2.run && j.notice.version === next2.version && j.notice.candidate === next2.candidate)
    next2.replyTo = j.notice.messageId;
  j.notice = { ...next2, marker: " [pw-" + uid() + "]" };
}
function deliverNotice(file, item, job, ref, kind2, actor, send2, readCard) {
  let live;
  function change(ack) {
    return withDb(
      file,
      (db) => {
        const row = db.one("SELECT data FROM tickets WHERE id=?", item);
        if (!row) return;
        const t = decodeLedger(row.data);
        const now2 = noticeTarget(t, job, kind2, ref);
        const n = t.jobs?.[job]?.notice;
        const card2 = mirror(db, item);
        if (!now2 || now2.from !== actor || !n || !matchesNotice(n, now2) || !permits(t, card2)) return;
        if (live && (live.number !== nativeNumber(t) || live.title !== t.title || live.chat?.id !== t.coordinatorChat || !Number.isSafeInteger(live.version) || live.version < Math.max(1, card2?.nativeVersion ?? 0, t.nativeVersion ?? 0) || itemStatus(live.status) !== "in-progress"))
          return;
        if (n.state !== (ack ? "unknown" : "pending")) return { state: n.state };
        n.state = ack ? "notified" : "unknown";
        if (ack) n.messageId = ack;
        db.run(
          "UPDATE tickets SET data=? WHERE id=?",
          encodeLedger(t, { escapeUnicode: false, sortKeys: true }),
          item
        );
        return { state: n.state, t };
      },
      "write"
    );
  }
  try {
    if (readCard) {
      const prior = withDb(file, (db) => db.one("SELECT data FROM tickets WHERE id=?", item));
      if (!prior) return { state: "stale" };
      try {
        live = readCard(decodeLedger(prior.data));
      } catch {
        return { state: "pending", note: "待核对原生事项，保留未发送通知。" };
      }
      if (!live) return { state: "pending" };
    }
    const claim3 = change();
    if (!claim3) return { state: "stale", note: "结果已保存，任务或会话已变化，核对原事项。" };
    if (!claim3.t) return { state: claim3.state };
    const t = claim3.t;
    const notice = t.jobs[job].notice;
    let id;
    if (kind2 === "results") {
      const c = summarize2(t.jobs[job]);
      const body = "#" + item + " 实测结果已登记。PASS " + c.passed + "，FAIL " + c.failed + "，BLOCKED " + c.blocked + "，UNTESTED " + c.untested + "。请用 next 核对原派工、逐项结果和退出状态，确认操作结束后按原流程处理。";
      id = send2(
        "orchestration",
        "reply",
        "--id",
        notice.replyTo ?? ref,
        "--run",
        t.run,
        "--body",
        body + (notice.marker ?? "")
      )?.messageId;
    } else {
      id = notify(t, job, ref, send2, notice.marker)?.messageId;
    }
    if (hasReference(id) && change(id)?.state === "notified") return { state: "notified" };
  } catch {
  }
  return { state: "unknown", note: "原结果已保存，请核对原会话收件记录，勿重复回复、重派或重启。" };
}

// scheduler/mutation.ts
var privateFields = /* @__PURE__ */ new Set([
  "username",
  "password",
  "passwd",
  "secret",
  "authorization",
  "cookie",
  "token",
  "apikey",
  "credential",
  "credentials",
  "storagestate"
]);
function mutate(db, x, actor = null, observedRef = null) {
  ensure(isKind(x, "dict"), "只接受单个事件对象");
  ensure(!Object.keys(x).some((k) => privateFields.has(fold(k))), "事件禁止携带登录资料");
  const token = val(x, "event"), { op, item } = x;
  ensure(val(x, "op") === op, "操作名称包含首尾空白");
  ensure(Number.isSafeInteger(item) && item > 0, "item 必须是本机正整数事项编号");
  const old = db.one("SELECT data FROM events WHERE token=?", token);
  if (old) {
    const previous = parse2(old.data);
    if (op === "escalation" && previous.op === op) previous.rev = x.rev;
    if (op === "request-decision" && previous.op === op) {
      Reflect.deleteProperty(previous, "artifact");
      Reflect.deleteProperty(previous, "note");
      delete previous.avoidable;
    }
    if (op === "authority" && previous.op === op) {
      Reflect.deleteProperty(previous, "source");
      if (x.scopes === void 0) delete previous.scopes;
    }
    if ((op === "resolve-decision" || op === "decision-result") && previous.op === op) {
      if (!x.role) delete previous.role;
      if (previous.op === "resolve-decision" && !("kind" in x)) delete previous.kind;
    }
    ensure(equal(previous, x), "事件号已被另一条操作使用", "event_conflict");
    return { duplicate: true, item };
  }
  const data = readTasks(db), ts = now();
  let t = data.find((row) => row.item === item);
  const recording = op === "resolve-decision" || op === "decision-result" || op === "authority";
  const changesQueue = !recording && !["checkpoint", "handoff", "sync", "attach", "note", "observe"].includes(op);
  const before = changesQueue ? available(db, data) : [];
  if (op === "new") {
    ensure(!nonempty(t), "已登记，禁止重复建单", "duplicate_request");
    t = fresh(x, ts);
    begin(t, x);
    const scope2 = resolveTeam(db, x.team);
    if (scope2) t.teamScope = scope2;
    if (["coordinatorChat", "requestRef", "parentChat", "intakeId"].some((k) => Object.hasOwn(x, k))) {
      register_route(t, x, data);
    }
    if (scope2?.general) {
      bindFirst(db, t);
      if (!t.firstHandoff) {
        ensure(
          !x.projectId && !x.smallBatch && !x.independentRequired && !x.phaseQueue && t.strategy?.exposure !== "high" && ["delivery", "research"].includes(t.strategy?.workType ?? "delivery"),
          "通用流程不接管研发项目"
        );
        bindWorkflow(db, t, x);
      }
    } else bindWorkflow(db, t, x);
    t.authority = snapshotAuthority(db, scope2?.team);
    assign(db, t, x, data);
    if (t.projectId)
      requireReviewBinding(t.teamScope, registry(db, t.projectId).codeReview, {
        mode: t.mode,
        workType: t.strategy?.workType
      });
    if (nonempty(active(t))) {
      ensure(nonempty(t.projectId) && nonempty(t.coordinatorChat), "维护需绑定项目和负责人");
    }
    link(db, t, x);
    if (!t.workflow?.business && (nonempty(t.projectId) || Object.hasOwn(x, "size"))) {
      t.review = policy(x);
    }
    if (nonempty(x.smallBatch)) {
      ensure(
        x.smallBatch === true && nonempty(t.projectId) && nonempty(t.coordinatorChat) && t.mode === "delivery",
        "小项需绑定项目、负责人及交付范围"
      );
      t.smallBatch = true;
    }
    if (x.phaseQueue !== void 0) {
      delete t.phaseQueue;
      enqueue(t, x.phaseQueue);
    }
  } else if (!t || at(t, "rev") !== x.rev || at(t, "version") !== x.version) {
    throw new ValueError("事项不存在或已变更，先重读 show，再判断回执归属", "stale_request");
  }
  if (op === "new" && !t.teamScope?.general) bindFirst(db, t);
  if (op === "release") checkBusinessResult(t.workflow, t.jobs[x.job.trim()], x);
  if (t.workflow?.business) {
    ensure(
      ![
        "build",
        "candidate",
        "verdict",
        "workspace",
        "commit",
        "integrate",
        "review-decision",
        "workflow-skip",
        "phase-blocked"
      ].includes(op),
      "按通用流程的当前节点交付和确认"
    );
    if (op === "release" && x.completed)
      ensure(x.reviewed === true && !!observedRef && x.receipt === observedRef, "须核实本次业务岗位回执");
  }
  checkFirstAction(t, x);
  checkMutation(db, t, x, data, actor, observedRef);
  let signal2 = null;
  const tracked = op === "checked" ? t.checkStop?.[val(x, "job")] : op === "release" ? t.jobs[val(x, "job")] : void 0;
  let observed;
  if ((op === "release" || op === "checkpoint") && x.job && Object.hasOwn(t.jobs, x.job) && equal(home(db).resolve(), joinPath(Path.home(), ".orca-rd").resolve())) {
    observed = t.jobs[x.job];
    if (observed.ref && observed.ref === x.ref) {
      signal2 = observe(observed);
      if (op === "checkpoint" && !signal2) signal2 = progress_hint(observed);
    }
  }
  let entry = x;
  if (op === "request-decision") entry = requestChoice(t, x, actor);
  else if (op === "authority") entry = grantRequest(db, t, x, actor);
  else if (recording) entry = recordDecision(db, t, x, actor);
  else if (op === "handoff") {
    saveTransfer(t, val(x, "job"), val(x, "ref"), actor, x.transfer);
  } else if (op === "code-review") {
    verify(db, t, true);
    submitReview(t, x, actor);
  } else if (op === "test-results") {
    ensure(nonempty(allowed(db, t)), "原卡已暂停，先核实");
    submit_results(t, x, actor);
    prepareNotice(t, val(x, "job"), "results", val(x, "ref"));
  } else if (op === "test-plan") {
    submit(db, t, x, actor);
  } else if (op === "reconcile-report") {
    reconcile3(db, t, x, ts);
  } else if (op === "reconcile-history") {
    reconcile2(db, t, x, data, ts);
  } else if (op === "checkpoint") {
    progress(t, x, ts);
  } else if (op === "guides") {
    ensure(
      !nonempty(at(t, "jobs")) && nonempty(t.projectId) && x.reviewed === true,
      "先核实本次技能和项目约束变化"
    );
    t.skillVersion = guides(at(bound(db, t), "root"));
    t.next = val(x, "note");
  } else if (op === "workspace" || op === "commit" || op === "integrate" || op === "observe" || op === "cleanup" || op === "adopt" || op === "reconcile-branch") {
    ensure(nonempty(t.projectId) && nonempty(t.run), "缺少项目绑定或 Run");
    handle(db, t, x, data);
    if (op === "reconcile-branch") {
      delete t.assessment;
      (t.jointReasons ??= []).push("分支冲突解决后回归");
    }
  } else {
    if (nonempty(t.projectId) && op === "verdict" && x.result === "PASS") {
      ensure(equal(t.build?.head, at(at(t, "workspace"), "head")), "候选版本变化");
      check_design(t, verify(db, t, true));
      if (at(at(t, "build"), "validation") === "runtime") {
        ensure(equal(t.runtimeProof?.ref, t.testRef) && nonempty(t.testRef), "缺少当前实际版本验收证据");
      }
    }
    if (["resume", "reopen"].includes(op) && ["canceled", "done", "needs-you", "paused", "planned"].includes(native(db, item).status ?? "")) {
      throw new ValueError("请按用户决定先核对并恢复原生卡状态");
    }
    if (op === "reopen" && nonempty(t.projectId)) {
      const w = nonempty(t.temporary) ? t.temporary : t.workspace;
      ensure(w?.kind !== "temporary" || w.removed, "先核实上轮待回收的工作树");
    }
    if (op === "revise" && nonempty(t.projectId)) {
      ;
      (t.changes ??= []).push({
        version: t.version,
        prior: t.criteria,
        impact: val(x, "impact", 500),
        candidate: t.candidate,
        testRef: t.testRef ?? null
      });
    }
    apply2(t, x, data, db);
    if (op === "release") completeFirst(t, x, observedRef);
    if ((op === "release" || op === "checked") && x.completed && tracked?.restartFor)
      prepareNotice(t, tracked.restartFor, "restart", x.ref);
    if (op === "release" && nonempty(x.completed) && nonempty(active(t))) {
      complete(db, t, x, ts);
    }
    if (op === "revise") {
      reset2(t, x);
    }
    if (t.projectId) {
      if (op === "candidate") {
        candidate2(db, t, x);
        delete t.casePlan;
        if (!nonempty(t.verification) && at(at(t, "build"), "validation") === "runtime" && (nonempty(t.cases) || nonempty(t.intakeId))) {
          ensure(
            nonempty(t.cases) && equal(new Set(Object.values(t.cases ?? {}).map((c) => c.ac)), new Set(t.criteria)),
            "独立运行验收须逐项提供 cases"
          );
          at(t, "build")["caseDesign"] = true;
        }
      }
      if (op === "verdict" && x.result === "PASS" && at(at(t, "workspace"), "kind") === "temporary" && !equal(at(at(t, "workspace"), "head"), at(at(t, "workspace"), "base"))) {
        Object.assign(t, { stage: "integrate", next: "进入个人分支集成队列，集成后独立回归" });
      }
      if (["verdict", "cancel"].includes(op) && CLOSED.has(t.stage)) {
        record(db, t, x, ts);
      }
      if (op === "verdict" && x.result === "PASS") {
        advance_batch(t);
      }
      if (op === "reopen" && Object.hasOwn(x, "environment")) {
        const p = registry(db, t.projectId);
        Object.assign(p, {
          environment: at(x, "environment"),
          runtime: select(db, t.projectId, at(x, "environment"))
        });
        Object.assign(t, { environment: at(x, "environment"), policyHash: fingerprint2(p) });
      }
      if (op === "reopen" && nonempty(t.workspace)) {
        delete t.workspace;
        delete t.temporary;
        delete t.integrationOwner;
      }
    }
  }
  if (t.workflow) {
    if (op === "reserve" && t.jobs[x.job.trim()]) pinStep(t.workflow, t.jobs[x.job.trim()]);
    if (tracked && (op === "release" || op === "checked")) {
      const result4 = tracked.role === REVIEWER ? { op, reviewStatus: x.completed ? t.codeReview?.status : void 0 } : x;
      if (!t.workflow.business || op === "release") completePinned(t.workflow, result4, tracked);
    }
    if (op === "review-decision" && t.codeReview) {
      const { status: status4, flowRevision, flowStage } = t.codeReview;
      completePinned(t.workflow, { op, reviewStatus: status4 }, { role: REVIEWER, flowStage, flowRevision });
    }
    if (op === "reopen" || op === "verdict" && x.result === "PASS" && t.stage === "plan")
      restartWorkflow(t.workflow);
    else if (op === "plan" || op === "verdict") recordStep(t.workflow, x);
  }
  if (t.workflow?.business && ["release", "answer"].includes(op) && t.workflow.current === t.workflow.stages.length && t.stage === "plan" && !t.approval && !nonempty(t.jobs) && !nonempty(t.checkStop) && !nonempty(t.handoffs) && !nonempty(t.slotWait) && !nonempty(t.accountWait)) {
    t.stage = "done";
    t.evidence = val(x, "note", 500);
    t.next = "业务流程已完成，请核实原卡并结单";
  }
  if (t.workflow?.failure && ["verdict", "answer", "review-decision", "release"].includes(op))
    applyFailurePolicy(t, x);
  record4(t, x, tracked);
  ensure(["P0", "P1", "P2", "P3"].includes(t.priority), "优先级要求 P0 至 P3");
  if (op === "candidate" && !nonempty(t.verification)) {
    delete t.caseReport;
  }
  if ((!recording || op === "resolve-decision" && x.step) && !["sync", "checkpoint", "handoff", "observe"].includes(op)) {
    t.rev++;
    t.updated = ts;
  }
  db.run("INSERT OR REPLACE INTO tickets VALUES(?,?)", item, dump(t));
  db.run("INSERT INTO events VALUES(?,?,?,?)", token, item, ts, dump(entry));
  const result3 = {
    item,
    version: t.version,
    rev: t.rev,
    board: card(t),
    pending: !equal(t.rev, t.synced),
    ...op === "resolve-decision" ? { decisionId: token } : {}
  };
  if ((op === "release" || op === "checked") && tracked?.restartFor && t.jobs[tracked.restartFor]?.notice?.ref === x.ref)
    result3.resumeJob = tracked.restartFor;
  if (op === "release" && nonempty(x.services)) {
    result3.services = services(t);
  }
  if (op === "reserve") {
    const job = t.jobs[x.job.trim()];
    if (!nonempty(job)) {
      result3.queued = true;
    } else {
      if (t.projectId) {
        result3.dataScope = at(t, "dataScope");
        if (nonempty(job.testData)) result3.testData = job.testData;
        result3.environment = at(t, "environment");
      }
      const brief4 = brief3(t, job);
      result3.brief = brief4;
      if (job.role !== QA) {
        const saved = carry(db, t);
        if (nonempty(saved)) {
          Object.assign(brief4, { priorDelivery: saved });
        }
      }
      if (nonempty(job.account)) {
        result3.account = job.account;
      }
      if (Object.hasOwn(job, "target")) {
        result3.route = {
          kind: "bot",
          to: "bot:" + botName(t, job.role),
          chat: at(job, "target"),
          type: "question"
        };
      } else if (nonempty(job.parentRef)) {
        result3.route = { kind: "worker", parentRef: at(job, "parentRef") };
      }
    }
  }
  if (nonempty(signal2) && op !== "release") {
    result3.executionSignal = signal2;
  }
  if (op === "release" && observed?.shellHealth?.level === "lead") {
    result3.reviewSignal = {
      ...observed.shellHealth,
      role: observed.role,
      advice: advice(observed.shellHealth)
    };
  }
  if (op === "release" && observed?.costHint) result3.reviewSignal ??= observed.costHint;
  if (op === "release" && observed?.performanceAdvice?.length)
    result3.performanceAdvice = observed.performanceAdvice;
  if (op === "answer" && t.projectId && !CLOSED.has(t.stage) && !nonempty(t.approval)) {
    const current4 = guides(at(registry(db, t.projectId), "root"));
    if (!equal(current4, t.skillVersion)) {
      result3.guideNotice = "指南已变化。先核对本次变更，再按 guides 记录，不重复发起已完成的审批。";
    }
  }
  if (["new", "plan", "bind", "build"].includes(op)) {
    result3.strategy = t.strategy ?? {};
  }
  if (["plan", "build"].includes(op) && Object.hasOwn(t, "comparison")) {
    result3.comparison = at(t, "comparison");
  }
  if (["plan", "build", "candidate", "append", "integrate", "verdict", "change", "answer"].includes(op) && nonempty(joint(t))) {
    result3.joint = joint(t);
  }
  if (changesQueue) {
    const ready3 = available(db, readTasks(db));
    result3.ready = [...new Set(ready3.map((a) => a.item))];
    result3.wake = notifications2(db, before, ready3, item);
  }
  if (nonempty(t.workspace)) {
    result3.workspace = at(t, "workspace");
  }
  if (t.stage === "integrate") {
    result3.nextAction = "integrate";
  }
  if (op === "workspace" && nonempty(t.workspaceWait)) {
    Object.assign(result3, { queued: true, workspaceWait: at(t, "workspaceWait") });
  }
  if (op === "append") {
    result3.placement = nonempty(t.nextBatch) ? "next" : "current";
  }
  if (nonempty(t.smallBatch) && ["new", "append", "verdict", "revise"].includes(op)) {
    result3.batch = {
      criteria: t.criteria,
      nextBatch: t.nextBatch ?? [],
      passed: t.batches?.length ?? 0
    };
    if (op === "verdict" && t.stage === "plan") {
      result3.nextAction = "plan";
    }
  }
  if (op === "verdict" && x.result === "PASS" && t.stage === "plan" && t.phaseQueue) {
    result3.phase = { criteria: [...t.criteria], next: t.next, passed: x.passed };
  }
  if (op === "ops-take") {
    result3.permit = {
      request: at(at(t, "opsRunning"), "request"),
      target: at(at(t, "opsRunning"), "target"),
      singleUse: true
    };
  }
  if (nonempty(t.approval) && [
    "request-decision",
    "review",
    "workflow-skip",
    "change",
    "repair-review",
    "ops-review",
    "answer"
  ].includes(op)) {
    result3.approval = { ...at(t, "approval") };
    if (op === "answer") {
      result3.approval.summary = "已暂缓，原请求保留。" + result3.approval.summary;
    }
  }
  if (op === "change" && nonempty("changeDraft" in t && t.changeDraft)) {
    result3.deferred = true;
  }
  if (["change", "answer"].includes(op) && !equal(t.version, x.version)) {
    const change = t.changes?.at(-1);
    if (!change || !("affected" in change)) throw new ValueError("缺少字段 affected");
    result3.scopeUpdate = { criteria: t.criteria, affected: change.affected, impact: change.impact };
  }
  if (nonempty(t.dependsOn)) {
    result3.waitingFor = prerequisites(t, data);
  }
  Object.assign(result3, next_step(t));
  if (t.workflow) result3.workflow = workflowNext(t.workflow);
  if (op !== "checkpoint") {
    Object.assign(result3, preview2(t));
  }
  return result3;
}

// scheduler/coord-intake.ts
function resolveNew(db, chat, x) {
  return resolve4(db, chat, { intent: "new", projectId: x.projectId ?? null });
}
function intake_options(x) {
  if (Object.hasOwn(x, "topic")) safeText(x.topic, 96);
  const fields2 = [
    "environment",
    "topic",
    "workflowKind",
    "workflowTag",
    "team",
    "relatedItem",
    "independentRequired",
    "mode",
    "scopeReason",
    "phaseQueue"
  ];
  return {
    ...Object.fromEntries(fields2.filter((k) => Object.hasOwn(x, k)).map((k) => [k, x[k]])),
    ...x.decisionGrant ? { decisionGrant: validateGrant(x.decisionGrant) } : {}
  };
}
function planning(x) {
  return { ...options2(x), ...options3(x), ...intake_options(x) };
}
function decision2(db, id, x, chat, live) {
  if (!x.nonProject && !hasProjects(db)) {
    ensure(x.relation !== "continue", "项目登记不可用，先核实原事项，不新建需求");
    return null;
  }
  const target2 = x.nonProject ? { projectId: null } : resolveNew(db, chat, x);
  const entry = resolveTeam(db, x.team)?.bots[LEAD]?.id;
  const checkOwner = (item) => {
    const prior2 = nativeOwner(address(db, item)) ?? legacyOwner(db);
    ensure(!prior2 || !entry || prior2 === entry, "请从原事项的入口 Bot 续办");
  };
  if ("clarify" in target2) return target2;
  route(x);
  if (x.environment && target2.projectId) select(db, target2.projectId, x.environment);
  const prior = get2(db, "follow:" + id);
  if (prior) {
    checkOwner(prior.continueItem);
    return { duplicate: true, check: prior };
  }
  if (get2(db, "intake:" + id)) return { duplicate: true, check: intake(db, id) };
  const follow = decide(db, target2.projectId, x, live, chat);
  if (!follow || !("continueItem" in follow) || follow.action === "here") return follow;
  checkOwner(follow.continueItem);
  if (!live?.has(follow.coordinatorChat)) return { checkRelated: [follow] };
  if (x.source === "user" && target2.projectId) focus(db, chat, follow.continueItem, "user");
  put(db, "follow:" + id, { ...follow, delivery: "verify" });
  return follow;
}
function checkBusinessReview(plan5) {
  ensure(
    !plan5.requiredSteps?.length && !plan5.reviewSteps?.length && !["staged", "specified"].includes(plan5.reviewMode ?? ""),
    "请在通用团队流程中设置人工确认节点，不能套用研发评审"
  );
}
function start2(exe, me, x, live = null) {
  const title2 = val(x, "title", 120), brief4 = val(x, "brief", 6e3), id = val(x, "intakeId", 120);
  checkEncoding("title", title2);
  checkEncoding("brief", brief4);
  ensure(!(x.nonProject && x.projectId), "非项目单不能同时指定 projectId");
  if (x.decisionGrant) validateGrant(x.decisionGrant);
  if (x.workType === "maintenance") ensure(!x.nonProject, "Git 维护须指定已登记项目");
  const selected2 = withLedger2((db) => {
    const existing = get2(db, "intake:" + id);
    if (existing?.nativeOwner)
      ensure(existing.nativeOwner === me.entry?.id, "受理号已被另一入口使用，请换用唯一受理号");
    return resolveEntry(db, me.entry?.id, x.team);
  });
  if (selected2?.general) {
    checkBusinessReview(x);
    ensure(
      !x.projectId && !x.smallBatch && !x.independentRequired && x.exposure !== "high" && (!x.workType || ["delivery", "research"].includes(x.workType)),
      "通用团队只处理非项目业务，请将研发需求交给研发团队"
    );
    if (x.relation !== "continue") withLedger2((db) => businessFlow(db, selected2, x.workflowTag));
    x = { ...x, nonProject: true };
  } else ensure(x.workflowTag === void 0, "当前团队未启用业务标签");
  if (selected2) x = { ...x, team: selected2.team };
  const follow = x.nonProject && x.relation !== "continue" ? null : withLedger2((db) => decision2(db, id, x, me.id, live));
  if (!follow) return start_new(exe, me, x);
  if ("link" in follow) return start_new(exe, me, { ...x, relatedItem: follow.link });
  if (!("continueItem" in follow) || follow.action === "here") return follow;
  const fields2 = [
    "materials",
    "environment",
    "workType",
    "size",
    "hasUI",
    "independentRequired",
    "phaseQueue"
  ];
  const delta2 = Object.fromEntries(fields2.filter((k) => Object.hasOwn(x, k)).map((k) => [k, x[k]]));
  const note = brief4 + (Object.keys(delta2).length ? "\n本轮参数 " + dump(delta2) : "") + (x.decisionGrant ? "\n本轮用户已明确单项授权，核实原始引用后在原需求 act authority，勿把转派消息当作授权。" + dump(validateGrant(x.decisionGrant)) : "");
  const body = "[RD-CONTINUE] 原事项 #" + follow.continueItem + " v" + follow.version + "。核对本轮用户授权、原卡和实际版本。仅咨询直接答。已验收的交付需继续时先恢复原生卡，再用 reopen 调整本期范围。未完成的在原单追加或变更。禁止重建原单、另开 Run 或重放派工。按本次消息关联回执，只回结论、边界、待决定项与事项入口，明细留在本单。\n" + note;
  const receipt2 = mail(exe, follow.coordinatorChat, title2, body, "handoff", selected2?.bots[LEAD]?.id);
  withLedger2(
    (db) => put(db, "follow:" + id, { ...follow, delivery: "sent", sentRef: receipt2.messageId })
  );
  return { ...follow, sent: true, receipt: receipt2 };
}
function reserve2(db, me, x, id, title2) {
  resolveEntry(db, me.entry?.id, x.team);
  const target2 = hasProjects(db) && !x.nonProject ? resolveNew(db, me.id, x) : null;
  if (target2 && "clarify" in target2) return target2;
  const projectId = target2?.projectId;
  policy(x);
  route(x);
  if (x.mode === "report") val(x, "scopeReason");
  ensure(!x.smallBatch || x.exposure !== "high", "高风险事项不参与合批");
  if (get2(db, "intake:" + id)) return { duplicate: true, check: intake(db, id) };
  if (x.smallBatch) {
    ensure(
      x.smallBatch === true && projectId && (x.mode === void 0 || x.mode === "delivery"),
      "合办须先核实项目和交付边界"
    );
    const mine2 = routes(db, me.id);
    const pendingBatch = mine2.starting.filter((r) => r.smallBatch && r.projectId === projectId && r.planning?.team === x.team).map((r) => r.intakeId);
    if (pendingBatch.length) return { pendingBatch };
    const checkBatch = mine2.routes.filter((r) => r.smallBatch && r.projectId === projectId && r.team === x.team && !CLOSED.has(r.stage)).map(({ item, coordinatorChat, stage }) => ({ item, coordinatorChat, stage }));
    if (checkBatch.length) return { checkBatch };
  }
  if (projectId)
    requireReviewBinding(resolveTeam(db, x.team), config(db).projects?.[projectId]?.codeReview, x);
  if (!claim(db, id, me.id, title2)) return { duplicate: true, check: intake(db, id) };
  const record8 = {
    ...intake(db, id),
    ...me.entry ? { nativeOwner: me.entry.id } : {},
    ...target2,
    delivery: "verify",
    nonProject: x.nonProject === true,
    smallBatch: x.smallBatch === true,
    planning: planning(x),
    ...resolveEntry(db, me.entry?.id, x.team)?.general ? { business: true } : {}
  };
  put(db, "intake:" + id, record8);
  if (projectId && x.source === "user") put(db, "focus:" + me.id, { projectId, intakeId: id });
  return { record: record8 };
}
function message2(record8, x, brief4) {
  let body = "[RD-COORD] 项目 " + (record8.projectId ?? "非项目") + "。 受理号 " + record8.intakeId + "。本聊天协调此单，不再分流。已给项目 ID 则按 references/actions.md 直接 coord.cjs init，非项目按 routing.md。维护原卡和 Run。用 rd.cjs act dispatch 派真实岗位子会话并保留可见结论，勿用 Worker 顶替。相邻步骤用 steps，核实回执，缺证回原岗，不重复跑命令。原卡已有阶段评论不重复写。按原消息回一次结论、边界和事项链接，必要决策或重大阻塞提前报。用户在此提问直接答。用户目标和边界如下。\n" + brief4;
  if (record8.business)
    body += "\n按已发布的团队默认流程或登记的 workflowTag 受理。非研发业务按原流程的 workflow.tasks 逐项派工，核对原回复和交付后 review 传原回复 receipt 和 reviewed=true。带 botAnswer 的 status 也可能是正式答复，普通进度不能代替回执。不要让岗位补发或改交 handoff。人工确认时等待用户。";
  else if (x.mode === "report" && !record8.projectId)
    body += "\n非项目隔离报告按实际渠道冻结用例，按授权的当前阶段执行。结构化回执用 review → decide，阶段统计用 rd.cjs summary。";
  else if (x.mode === "report" && x.workType === "verify")
    body += "\n本单为独立测试报告。直接用 actions.md 的选测快捷方式和 act report 收尾。已指定来源和编号则不要重新编写基础 cases 或重复派单。";
  if (record8.smallBatch) body += "\n同项目小项合办，统一计划、按岗分批提交和整批验收，保留逐项清单。";
  if (x.workType === "maintenance")
    body += "\n本地 Git 维护独立关联原卡。按 actions.md 维护示例 plan、workspace、dispatch、review、finish。不重开原需求，不改项目登记。";
  if (record8.planning && Object.keys(record8.planning).length) {
    body += "\n本单计划参数 " + dump(record8.planning);
    if (!record8.business && x.workType !== "maintenance") body += "。按 approval-manager 在原卡处理。";
  }
  return body;
}
function start_new(exe, me, x) {
  const id = val(x, "intakeId", 120), title2 = val(x, "title", 120), brief4 = val(x, "brief", 6e3);
  const result3 = withLedger2((db) => reserve2(db, me, x, id, title2));
  if (!("record" in result3) || !result3.record) return result3;
  const receipt2 = mail(exe, "new", title2, message2(result3.record, x, brief4), "handoff", me.entry?.id);
  withLedger2((db) => {
    const record8 = intake(db, id);
    record8.delivery = "sent";
    const refs = new Set(encodeLedger(receipt2).match(/\bmsg_[\p{L}\p{N}_-]+/gu));
    if (refs.size === 1) record8.sentRef = [...refs][0];
    update(db, record8);
  });
  return { intakeId: id, sent: true, receipt: receipt2 };
}
function plan3(db, me, x, criteria) {
  if (!x.requestRef && !x.projectId && !x.nonProject && resolveEntry(db, me.entry?.id, x.team)?.general)
    x = { ...x, nonProject: true };
  const record8 = prepare(db, me, x);
  if ("duplicate" in record8) return { record: record8, extra: {} };
  const configured = "planning" in record8 ? record8.planning ?? {} : {};
  const options5 = planning(x);
  if (x.requestRef && options5.decisionGrant)
    ensure(
      configured.decisionGrant && options5.decisionGrant.replyRef !== x.requestRef,
      "转派消息不是用户授权，核实入口原始授权"
    );
  for (const key9 of Object.keys(options5)) {
    ensure(
      !Object.hasOwn(configured, key9) || (0, import_node_util9.isDeepStrictEqual)(configured[key9], options5[key9]),
      "入口分级和审批范围有变化，先核实原始受理"
    );
  }
  if (configured.decisionGrant)
    ensure(configured.decisionGrant.replyRef !== x.requestRef, "派工消息不能用作用户授权");
  const extra2 = { ...configured, ...options5 };
  const scope2 = resolveEntry(db, me.entry?.id, extra2.team);
  const first = checkFirstInput(db, x, scope2);
  if (scope2?.general && !first) {
    checkBusinessReview(extra2);
    ensure(
      !record8.projectId && !x.projectId && !x.smallBatch && !extra2.independentRequired && extra2.exposure !== "high" && !x.phaseQueue && (!extra2.workType || ["delivery", "research"].includes(extra2.workType)),
      "通用团队仅处理非项目业务"
    );
    businessFlow(db, scope2, extra2.workflowTag);
  } else if (!scope2?.general) ensure(extra2.workflowTag === void 0, "当前团队未启用业务标签");
  if (scope2) extra2.team = scope2.team;
  if (extra2.decisionGrant) ensureGrantRef(db, extra2.decisionGrant.replyRef);
  if (extra2.mode === "report") val(extra2, "scopeReason");
  if ("projectId" in record8 && record8.projectId) {
    requireReviewBinding(scope2, config(db).projects?.[record8.projectId]?.codeReview, extra2);
    if (extra2.environment) select(db, record8.projectId, extra2.environment);
    if (extra2.relatedItem)
      ensure(tickets(db)[extra2.relatedItem]?.projectId === record8.projectId, "原单项目不符");
  }
  if (Object.hasOwn(x, "checks")) extra2.checks = x.checks;
  if (Object.hasOwn(x, "touches")) extra2.touches = x.touches;
  const smallBatch = "smallBatch" in record8 && record8.smallBatch || x.smallBatch;
  begin({ criteria }, { ...extra2, smallBatch });
  policy({ ...extra2, smallBatch });
  if (!("duplicate" in record8) && smallBatch)
    ensure(
      record8.projectId && !extra2.mode && (x.smallBatch === void 0 || x.smallBatch === true),
      "合办须先核实项目和交付边界"
    );
  return { record: record8, extra: extra2 };
}
function nativeItem(exe, record8, x, project3, done) {
  if (x.existing) return cli(exe, "bot", "item", "show", int(x.existing)).item;
  const destination = record8.requestRef ? "最初提出需求的聊天" : "当前聊天";
  const description = project3 + " · " + record8.title + "\n\n进度和验收结论见本事项评论。最终答复回到" + destination + "。";
  const result3 = cli(
    exe,
    "bot",
    "item",
    "add",
    "--title",
    record8.title,
    "--description",
    description,
    "--done-means",
    done,
    "--status",
    "planned"
  );
  return result3.item ?? result3;
}
function init(exe, me, x) {
  const criteria = names(x, "criteria"), project3 = val(x, "project"), done = val(x, "doneMeans", 3e3);
  const { priority = "P2", mode = "delivery" } = x;
  ensure(["P0", "P1", "P2", "P3"].includes(priority), "无效优先级");
  ensure(["delivery", "report"].includes(mode), "mode 仅支持 delivery 或 report");
  if (mode === "report") val(x, "scopeReason");
  const { record: record8, extra: extra2 } = withLedger2((db) => plan3(db, me, x, criteria));
  if ("duplicate" in record8) return record8;
  const card2 = nativeItem(exe, record8, x, project3, done);
  ensure(
    card2?.chat?.id === me.id && card2.title === record8.title && card2.status === "planned",
    "请核对原生卡归属和状态，勿重建，核实后用 existing"
  );
  const { title: title2, projectId, intakeId, parentChat, requestRef } = record8;
  const number3 = card2.number;
  const { decisionGrant, ...planningFields } = extra2;
  const event2 = {
    op: "new",
    event: "intake-" + intakeId,
    intakeId,
    coordinatorChat: me.id,
    project: project3,
    title: title2,
    priority,
    criteria,
    ...planningFields,
    ...projectId ? { projectId } : {},
    ...record8.smallBatch || x.smallBatch === true ? { smallBatch: true } : {},
    ...x.phaseQueue?.length ? { phaseQueue: x.phaseQueue } : {},
    ...requestRef ? { parentChat, requestRef } : {}
  };
  const created = withLedger2((db) => {
    const entry = resolveEntry(db, me.entry?.id, extra2.team)?.bots[LEAD];
    ensure(card2.owner?.botId && (!entry || entry.id === card2.owner.botId), "原生事项与团队入口不一致");
    const item2 = allocateItem(db, card2.owner.botId, number3);
    const out2 = mutate(db, { ...event2, item: item2 }, me.id);
    db.run(
      "UPDATE tickets SET data=json_set(data,'$.nativeOwner',?,'$.nativeNumber',?) WHERE id=?",
      card2.owner.botId,
      number3,
      item2
    );
    if (decisionGrant && "rev" in out2)
      mutate(
        db,
        { ...decisionGrant, op: "authority", item: item2, version: 1, rev: out2.rev, event: "grant-" + intakeId },
        me.id
      );
    if (projectId && !requestRef) focus(db, me.id, item2, "user");
    else if (projectId && get2(db, "focus:" + parentChat)?.intakeId === intakeId)
      focus(db, parentChat, item2, "user");
    return out2;
  });
  if (!("rev" in created)) return created;
  const { item } = created;
  const result3 = cli(exe, "orchestration", "run-create", "--objective", "#" + item + " " + title2);
  const run2 = result3.run ?? result3;
  const id = typeof run2 === "string" ? run2 : run2.runId || run2.id;
  if (typeof id !== "string" || !id.startsWith("run_")) return { ...created, bindManually: result3 };
  const out = withLedger2(
    (db) => mutate(db, { op: "bind", item, event: "bind-" + item, version: 1, rev: created.rev, run: id }, me.id)
  );
  const bound2 = {
    ...out,
    nativeNumber: number3,
    run: id,
    coordinatorChat: me.id,
    strategy: route(extra2)
  };
  if (!requestRef || x.existing || me.title !== title2) return bound2;
  const label2 = ("协作 #" + item + " · " + title2).slice(0, 80);
  try {
    cli(exe, "chat", "rename", "--session", me.id, "--name", label2);
    return { ...bound2, chatLabel: label2 };
  } catch (error) {
    if (error instanceof Exit) throw error;
    return { ...bound2, labelNotice: "协作标题未确认，事项已登记，无需重新建卡" };
  }
}

// scheduler/manual_state.ts
var import_node_util11 = require("node:util");

// engine/manual-policy.ts
var import_node_util10 = require("node:util");
var ownerOf = (db) => db.one("SELECT data FROM config WHERE name='bot'")?.data;
var populated = (v) => v && typeof v === "object" ? Object.keys(v).length > 0 : !!v;
function current3(db, owner2, t) {
  const found = statusEvents(db, owner2, nativeNumber(t));
  const r = found[0];
  if (found.length !== 1 || !r.chat || r.chat !== t.coordinatorChat || r.title !== t.title) return null;
  return {
    number: nativeNumber(t),
    title: t.title,
    chat: { id: r.chat },
    owner: { botId: owner2 },
    status: itemStatus(r.status),
    version: r.version,
    updatedAt: r.updatedAt,
    event: r.event,
    at: r.at,
    manual: r.actor === "owner" && itemStatus(r.status) === itemStatus(r.target)
  };
}
function idle(cache, t) {
  const chats2 = /* @__PURE__ */ new Set([...t.usedChats ?? [], ...Object.values(t.chats ?? {}), t.coordinatorChat]);
  try {
    return readSessions(cache, (db) => [...chats2].every((c) => !!c && db.lastTurn(c)?.state === "settled"));
  } catch {
    return false;
  }
}
function eligible3(t) {
  const w = t.workspace;
  return w?.kind === "primary" && (w.mode === "write" || w.mode === "read") && !w.removed && !!t.coordinatorChat && !CLOSED.has(t.stage) && !t.externalClosure;
}
function matchesOwner(t, card2, m) {
  return !!card2?.manual && ["done", "canceled", "planned", "paused"].includes(card2.status) && (CLOSED.has(card2.status) || t.stage !== "paused" && !!t.startedNative) && card2.version >= Math.max(t.nativeVersion ?? 0, m?.nativeVersion ?? 0) && m?.title === t.title && m.chat === t.coordinatorChat && card2.at >= Date.parse(t.created ?? "");
}
function candidates2(db, cache, tasks) {
  const fallback = ownerOf(db);
  return withDb(cardPath(cache), (cards) => {
    const result3 = [];
    for (const task of tasks) {
      const owner2 = nativeOwner(task) ?? fallback;
      if (!owner2 || !eligible3(task)) continue;
      const card2 = current3(cards, owner2, task);
      if (matchesOwner(task, card2, mirror(db, task.item))) result3.push({ owner: owner2, task, card: card2 });
    }
    return result3;
  });
}
function releasable(cache, t) {
  const blockers = [
    t.jobs,
    t.checkStop,
    t.handoffs,
    t.opsRunning,
    t.opsGrant,
    t.opsApproval,
    t.integrationOwner,
    t.temporary,
    t.recoveryLimit,
    t.approval,
    t.changeDraft
  ];
  return Number.isSafeInteger(t.rev) && !blockers.some(populated) && idle(cache, t);
}
function reconcile4(db, cache, expected, tasks, options5) {
  const fallback = ownerOf(db);
  const result3 = { released: [], held: [], wake: [] };
  const byId = new Map(tasks.map((t) => [t.item, t]));
  for (const old of expected) {
    const item = old.task.item;
    const t = byId.get(item);
    const owner2 = t && (nativeOwner(t) ?? fallback);
    if (!owner2 || owner2 !== old.owner || !t || !(0, import_node_util10.isDeepStrictEqual)(t, old.task)) continue;
    const lookup3 = () => withDb(cardPath(cache), (cards) => current3(cards, owner2, t));
    const card2 = lookup3();
    const m = mirror(db, item);
    if (!matchesOwner(t, card2, m) || !(0, import_node_util10.isDeepStrictEqual)(card2, old.card)) continue;
    const token = "manual-state-" + item + "-" + card2.event;
    if (db.one("SELECT 1 FROM events WHERE token=?", token)) continue;
    const allow = options5.safe(t);
    if (!(0, import_node_util10.isDeepStrictEqual)(lookup3(), card2)) continue;
    if (allow || card2.version > (m?.nativeVersion ?? 0)) options5.importCard(card2, item);
    if (!allow || t.rev == null) {
      result3.held.push(item);
      continue;
    }
    const status4 = card2.status;
    const pause = status4 === "planned" || status4 === "paused";
    const audit = {
      op: "manual-state",
      event: token,
      item,
      version: t.version,
      rev: t.rev,
      nativeVersion: card2.version,
      nativeEvent: card2.event,
      prior: t.stage,
      status: status4,
      source: "owner",
      head: t.workspace?.head,
      reviewed: options5.reviewed?.(t) ?? false,
      ...!pause && { externalClosure: status4 }
    };
    delete t.slotWait;
    delete t.accountWait;
    delete t.waitingGrant;
    delete t.workspaceWait;
    if (pause) {
      t.pausedWorkspace = t.workspace;
      delete t.workspace;
      Object.assign(t, {
        stage: "paused",
        previous: "plan",
        next: "用户已暂停，恢复后重新核对基线并申请工作区"
      });
    } else {
      Object.assign(t, {
        stage: status4,
        externalClosure: true,
        next: "原生事项由用户结束，保留代码与历史，未判验收通过"
      });
    }
    const rev = t.rev + 1;
    Object.assign(t, {
      updated: iso(Number(card2.updatedAt)),
      nativeVersion: card2.version,
      rev,
      synced: rev,
      owner: LEAD
    });
    db.run("UPDATE tickets SET data=? WHERE id=?", options5.encode(t), item);
    db.run(
      "INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)",
      token,
      item,
      options5.now(),
      options5.encode(audit)
    );
    result3.released.push(item);
  }
  return result3;
}

// scheduler/manual_state.ts
var source = () => Path(orcaProfile());
function baseline(db, t) {
  const w = t.workspace;
  const root = Path(bound(db, t).root).resolve({ strict: true });
  if (!w?.path || !w.branch || !(0, import_node_util11.isDeepStrictEqual)(Path(w.path).resolve({ strict: true }), root))
    throw new ValueError("workspace");
  const head = verify_root(root, w.branch, joinPath(root, ".git").resolve({ strict: true }));
  if (head !== w.head || git(root, "diff", "--cached", "--name-only"))
    throw new ValueError("head or index changed");
  const old = w.preserved ?? {};
  const files = changed_files(root, head);
  if (!(0, import_node_util11.isDeepStrictEqual)(files, new Set(Object.keys(old)))) throw new ValueError("unaccounted edits");
  const actual = file_states(root, files);
  return [(0, import_node_util11.isDeepStrictEqual)(actual, old), digest(canonicalJson([t.item, t.rev, head, actual]))];
}
function safe(db, t, root, review4) {
  if (!releasable(String(root), t)) return false;
  const [unchanged, stamp] = baseline(db, t);
  return unchanged || review4 === stamp;
}
function sync(home2, root = null, only = null, project3 = null, review4 = null, local = null) {
  const cache = String(root ?? source());
  const empty = { released: [], held: [], wake: [] };
  if (!Path(cardPath(cache)).isFile() || !joinPath(home2, "state.sqlite").isFile()) return empty;
  const expected = withLedger(home2, false, (db) => {
    const tasks = readTasks(db).filter((t) => (!only || only === t.item) && (!project3 || t.projectId === project3));
    return candidates2(db, cache, tasks);
  });
  if (!expected.length) return empty;
  return withLedger(home2, true, (db) => {
    const tasks = readTasks(db);
    const before = available(db, tasks);
    const result3 = reconcile4(db, cache, expected, tasks, {
      safe(t) {
        try {
          return safe(db, t, cache, only === t.item ? review4 : null);
        } catch (error) {
          if (error instanceof Exit) throw error;
          return false;
        }
      },
      reviewed: (t) => t.item === only && !!review4,
      importCard: (card2) => import_native(db, { botId: card2.owner.botId, items: [card2] }),
      encode: dump,
      now
    });
    if (result3.released.length) result3.wake = notifications2(db, before, available(db, readTasks(db)), local);
    return result3;
  });
}
function check3(...args) {
  try {
    return sync(...args);
  } catch (error) {
    if (error instanceof Exit) throw error;
    return { released: [], held: [], wake: [], unavailable: true };
  }
}

// scheduler/turn_cleanup.ts
var import_node_util12 = require("node:util");
var exclusiveFields = [
  "accountPool",
  "account",
  "parentRef",
  "taskId",
  "buildTool",
  "before",
  "after"
];
function readonly(t, j) {
  return t.workspace?.mode === "read" && !!j.resources?.length && j.resources.every((resource) => resource.startsWith("slot:") || resource.startsWith("service-read:")) && !exclusiveFields.some((field3) => nonempty(j[field3])) && (j.environmentMode == null || j.environmentMode === "read") && (j.dataMode == null || j.dataMode === "read");
}
function receipt(t, j, mail2) {
  if (!j.ref || !j.chat || !t.coordinatorChat || !t.run) return null;
  const source2 = "orca_session_id:" + t.coordinatorChat, dest = "orca_session_id:" + j.chat;
  const sent = mail2.filter(
    (m) => m.id === j.ref && m.run_id === t.run && m.type === "question" && m.from_handle === source2 && m.to_handle === dest
  );
  if (sent.length !== 1) return null;
  const replies = mail2.filter((m) => m.thread_id === j.ref && m.id !== j.ref);
  const name = botName(t, j.role);
  const markers2 = replies.filter((m) => noAnswerNotice(m, j.ref, name));
  if (markers2.length !== 1 || !markers2[0].id || !markers2[0].delivered_at || replies.some(
    (m) => m.run_id !== t.run || m.type !== "status" || m.from_handle !== dest || ![source2, "run:" + t.run].includes(m.to_handle) || m !== markers2[0] && nonempty(m.payload) || !Number.isSafeInteger(m.sequence) || !Number.isSafeInteger(sent[0].sequence) || !(m.sequence > sent[0].sequence && m.sequence <= markers2[0].sequence)
  ))
    return null;
  return markers2[0].id;
}
function probe2(exe, t, j) {
  if (!t.run || !j.ref) return null;
  const messages = readInbox(
    (...args) => cli(exe, ...args),
    t.run,
    (rows) => rows.some((m) => m.id === j.ref)
  );
  const reply = receipt(t, j, messages);
  if (!reply) return null;
  if (!readonly(t, j)) return { inspect: "有写入或身份等资源，保留占用" };
  const page = cli(
    exe,
    "bot",
    "chats",
    "--bot",
    botName(t, j.role),
    "--all"
  );
  if (page.bot !== botName(t, j.role) || page.truncated) return null;
  if (!Array.isArray(page.chats)) throw new ValueError("缺少字段 chats");
  if (page.chats.some((row) => row.id === j.chat && !row.closed))
    return { inspect: "聊天仍可用，核实后由原协调者处理" };
  try {
    cli(exe, "agent", "show", "orca_session_id:" + j.chat);
    return { inspect: "仍能定位会话，请核查执行状态" };
  } catch (error) {
    if (!(error instanceof CliError) || error.code !== "agent_unknown") throw error;
  }
  const card2 = manager_item(exe, t, true);
  return card2.title === t.title ? { card: card2, reply } : null;
}
function retire(db, expected, key9, proof2) {
  const t = tickets(db)[expected.item];
  if (!t || !(0, import_node_util12.isDeepStrictEqual)(t, expected) || CLOSED.has(t.stage) || HOLD.has(t.stage) || nonempty(t.approval))
    return false;
  const j = t.jobs[key9];
  if (!j || !readonly(t, j) || !j.chat || !j.ref) return false;
  const queued2 = waits(t);
  const groups = [t.jobs, queued2, t.handoffs ?? {}, t.checkStop ?? {}];
  if (groups.some(
    (group) => Object.values(group).some((child) => child.parentRef === j.ref)
  ))
    return false;
  const { card: card2, reply } = proof2;
  if (card2.version < (native(db, t.item).nativeVersion ?? 0)) return false;
  const closed = card2.status === "done" || card2.status === "canceled";
  if (closed && (Object.keys(t.jobs).length > 1 || [queued2, t.checkStop, t.handoffs].some(nonempty)))
    return false;
  const before = available(db, readTasks(db));
  import_native(db, { botId: card2.owner?.botId, items: [card2] });
  const note = "原岗位本轮无答复且会话已失效。只读名额已释放，未交付。";
  const ts = now();
  const event2 = {
    op: "release",
    job: key9,
    item: t.item,
    rev: t.rev,
    version: t.version,
    ref: j.ref,
    event: "orphan-" + reply,
    confirmed: true,
    completed: false,
    note,
    source: "scheduler",
    replyRef: reply
  };
  apply2(t, event2, readTasks(db), db);
  t.rev++;
  t.updated = ts;
  t.nativeVersion = card2.version;
  if (closed) {
    delete t.checkStop;
    t.stage = card2.status === "done" ? "done" : "canceled";
    t.synced = t.rev;
    t.owner = MANAGER;
    t.externalClosure = true;
    t.next = "原生事项已结束。本轮缺少交付证据，未判通过。";
    event2.externalClosure = card2.status;
  } else t.next = note + "原负责人核实检查点后按 checked 接续。";
  db.run("UPDATE tickets SET data=? WHERE id=?", dump(t), t.item);
  db.run("INSERT INTO events VALUES(?,?,?,?)", event2.event, t.item, ts, dump(event2));
  notifications2(db, before, available(db, readTasks(db)));
  return true;
}
function snapshot2(home2, pressure) {
  const db = new Connection(joinPath(home2, "state.sqlite"), { readOnly: true });
  try {
    const rows = Object.values(tickets(db));
    if (pressure && rows.reduce((n, t) => n + Object.keys(t.jobs).length, 0) < policy2(db).maxExecutors)
      return [];
    return rows;
  } finally {
    db.finish(false);
  }
}
function release3(home2, t, key9, proof2) {
  const db = transaction(home2);
  let success = false;
  try {
    const released = retire(db, t, key9, proof2);
    success = true;
    return released;
  } finally {
    db.finish(success);
  }
}
function inspect2(home2, exe = null, apply3 = false, only = null, pressure = false) {
  const out = [];
  for (const t of snapshot2(home2, pressure)) {
    if (only && only !== t.item || !t.coordinatorChat) continue;
    for (const [key9, j] of Object.entries(t.jobs)) {
      if (!j.ref || !j.chat) continue;
      const info = { item: t.item, job: key9 };
      try {
        if (pressure) {
          const start3 = Date.parse(j.progressAt || j.since || "");
          if (!Number.isFinite(start3)) throw new ValueError("日期格式不正确");
          if (Date.now() - start3 < 3e5) continue;
        }
        const proof2 = probe2(exe, t, j);
        if (!proof2) continue;
        if ("inspect" in proof2) info.inspect = proof2.inspect;
        else if (apply3) info.released = release3(home2, t, key9, proof2);
        else {
          info.eligible = true;
          info.native = proof2.card.status;
        }
      } catch (error) {
        if (error instanceof Exit) throw error;
        info.inspect = "证据不足，保留原占用";
      }
      out.push(info);
    }
  }
  return out;
}

// scheduler/inputs.ts
var text4 = string2().check(_minLength(1));
var bool = optional(boolean2());
var count = optional(literal([1, 2]));
var fields = { jointCheck: bool, fullRetest: bool, sharedLogic: bool, accountCount: count };
var outcome = literal(["PASS", "FAIL", "BLOCKED"]);
var choice = {
  category: literal(scopes),
  reason: text4,
  impact: text4,
  plan: text4,
  risk: literal(["low", "normal", "high"]),
  reversible: literal(true),
  evidence: optional(text4)
};
var verification = { decision: text4, outcome: literal(["pass", "fail", "rework"]), evidence: text4 };
var actions = {
  decision: strictObject({
    ...choice,
    reversible: boolean2(),
    human: bool,
    action: literal("decision"),
    rev: optional(int2())
  }),
  "resolve-decision": looseObject({ action: literal("resolve-decision"), ...choice }),
  "decision-result": looseObject({ action: literal("decision-result"), ...verification }),
  authority: looseObject({
    action: literal("authority"),
    level: literal([0, 1, 2]),
    verified: literal(true),
    replyRef: text4,
    note: text4
  }),
  "resume-notice": looseObject({ action: literal("resume-notice"), job: text4, ref: text4 }),
  dispatch: looseObject({ action: literal("dispatch"), role: text4, ...fields }),
  review: looseObject({
    action: literal("review"),
    job: text4,
    ref: text4,
    confirmed: boolean2(),
    completed: boolean2(),
    result: optional(literal(["PASS", "FAIL"]))
  }),
  decide: looseObject({
    action: literal("decide"),
    result: outcome,
    candidate: text4,
    reviewed: boolean2()
  }),
  "workflow-skip": looseObject({
    action: literal("workflow-skip"),
    workflowIndex: int2().check(_gte(0)),
    role: text4,
    note: text4
  }),
  approve: looseObject({ action: literal("approve"), step: text4, artifact: text4 })
};
var action = looseObject({ action: text4, rev: optional(int2()) });
var common = { item: int2().check(_positive()), event: text4 };
var event = looseObject({ ...common, op: text4 });
var events = {
  "resolve-decision": looseObject({ ...common, op: literal("resolve-decision"), ...choice }),
  "decision-result": looseObject({ ...common, op: literal("decision-result"), ...verification }),
  reserve: looseObject({ ...common, op: literal("reserve"), role: text4, job: text4, ...fields }),
  verdict: looseObject({ ...common, op: literal("verdict"), candidate: text4, result: outcome }),
  release: looseObject({
    ...common,
    op: literal("release"),
    job: text4,
    ref: string2(),
    confirmed: boolean2(),
    completed: bool,
    result: optional(literal(["PASS", "FAIL"]))
  })
};
var result2 = looseObject({
  status: literal(["PASS", "FAIL", "BLOCKED", "UNTESTED"]),
  via: text4,
  actual: text4,
  evidence: text4
});
var test = looseObject({
  results: record2(text4, result2),
  temporary: optional(literal(["removed", "retained", "pending"])),
  accountStatus: optional(literal(["logged-out", "unused", "unknown"]))
});
var InputError = class extends ValueError {
  constructor(issues) {
    super("输入格式不完整，请核对 " + issues.map((i) => i.field).join("、"));
    this.issues = issues;
  }
  issues;
};
function checked2(schema, value) {
  const parsed = safeParse(schema, value);
  if (!parsed.success)
    throw new InputError(
      parsed.error.issues.slice(0, 6).map((issue2) => ({
        field: issue2.path.map(
          (k) => String(k).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64)
        ).join(".") || "JSON",
        code: issue2.code
      }))
    );
  return parsed.data;
}
function actInput(raw) {
  const input = checked2(action, raw);
  if (Object.hasOwn(actions, input.action)) checked2(actions[input.action], raw);
  return input;
}
function eventInput(raw) {
  const input = checked2(event, raw);
  if (Object.hasOwn(events, input.op)) checked2(events[input.op], raw);
  return input;
}
var testInput = (raw) => checked2(test, raw);
function specialistDecision(op, value) {
  return op === "resolve-decision" ? { ...checked2(strictObject(choice), value), op } : { ...checked2(strictObject(verification), value), op };
}

// scheduler/failures.ts
var guidance = {
  verify: [
    "先核对原操作结果，不重复派工或写入。",
    "Check the original result. Do not repeat a dispatch or write."
  ],
  correct: ["核对输入字段和命令参数后再继续。", "Check the input fields and command arguments."],
  stop: [
    "停止本动作，反馈原错误。条件改变后传 correction。",
    "Stop and report the original failure. Supply correction only after conditions change."
  ],
  reload: [
    "先用 next 或 show 核对原事项和版本，只处理未完成项。",
    "Use next or show to verify the original request and revision. Continue only unfinished work."
  ],
  host: [
    "检查本机 Orca 和 CLI 版本及安装状态，先核对原操作，勿重发。",
    "Check the local Orca installation and CLI version. Check the original operation. Do not resend."
  ],
  ledger: [
    "保留原台账，打开 Podweft 安装检查核对台账状态。",
    "Preserve the ledger and check its status in Podweft setup."
  ],
  config: ["在资源中心核对项目和环境配置。", "Check project and environment settings in Resources."]
};
var reasons3 = {
  invalid_json: ["Invalid JSON.", "correct"],
  invalid_input: ["Check the listed fields.", "correct"],
  invalid_arguments: ["Invalid command or arguments.", "correct"],
  invalid_file: ["Check the input file path and UTF-8 encoding.", "correct"],
  invalid_item: ["Specify the original positive request number.", "correct"],
  missing_field: ["A required field is missing or invalid.", "correct"],
  invalid_text: ["Use short, redacted text or a local reference.", "correct"],
  action_stopped: ["The action stopped after two failures.", "stop"],
  stale_request: ["The request or revision changed.", "reload"],
  missing_request: ["Request not found. Check the original number.", "reload"],
  duplicate_request: ["The request is already registered.", "reload"],
  event_conflict: ["Another operation already used this event ID.", "reload"],
  partial_steps: ["Some steps were already applied. Do not replay the batch.", "reload"],
  assignment_missing: [
    "No unique active assignment. Use the original dispatch ID for context, not a follow-up message ID.",
    "verify"
  ],
  assignment_active: [
    "Role already active. Send additions to its assigned chat. Wait or choose another qualified role for independent work.",
    "reload"
  ],
  assignment_duplicate: [
    "This job was already sent. Check the original receipt. Use a new job only for a new verification round.",
    "reload"
  ],
  candidate_required: ["Verify the candidate before dispatching independent tests.", "reload"],
  role_invalid: ["Select an active specialist role.", "correct"],
  note_too_long: [
    "Keep dispatch notes to 1,000 characters or fewer. Omit details already available in context.",
    "correct"
  ],
  task_inactive: ["The request is paused or closed.", "reload"],
  wrong_chat: ["Use the original assigned chat for this action.", "verify"],
  binding_required: ["Bind the original card and run with coord.cjs init first.", "verify"],
  project_required: ["Specify an unambiguous registered project or full path.", "config"],
  project_changed: ["Project settings changed. Verify the workspace and branch policy.", "config"],
  environment_missing: ["The requested environment is missing or unavailable for this project.", "config"],
  config_invalid: ["Check the local resource configuration.", "config"],
  ledger_missing: ["Local scheduler ledger not found.", "ledger"],
  ledger_busy: ["The local ledger is busy.", "verify"],
  ledger_unavailable: ["The local ledger could not be accessed.", "ledger"],
  orca_unavailable: ["The configured Orca CLI is unavailable.", "host"],
  orca_incompatible: ["The Orca CLI returned an incompatible result.", "host"],
  orca_rejected: ["Orca rejected the request.", "verify"],
  orca_unconfirmed: ["The result of the Orca command is unknown. Do not resend it.", "verify"],
  operation_blocked: [
    "The scheduler blocked this operation. Check the current task and its prerequisites.",
    "verify"
  ],
  operation_failed: ["The operation did not complete.", "verify"]
};
function classify(e) {
  if (e instanceof InputError) return "invalid_input";
  if (e instanceof SyntaxError) return "invalid_json";
  if (e instanceof Invalid) return "config_invalid";
  if (e instanceof ValueError) return e.reason;
  if (e instanceof DomainError) return "operation_blocked";
  if (e instanceof Error && "code" in e && e.code === "ERR_SQLITE_ERROR")
    return "errcode" in e && (e.errcode === 5 || e.errcode === 6) ? "ledger_busy" : "ledger_unavailable";
  return "operation_failed";
}
function failure2(e, lang = "zh") {
  const code = classify(e);
  const [english, action2] = reasons3[code];
  const issues = e instanceof InputError || e instanceof TextInputError ? e.issues : void 0;
  const field3 = e instanceof CliShapeError ? e.issue : e instanceof ValueError && e.field && /^[a-zA-Z0-9_.-]{1,80}$/.test(e.field) ? e.field : void 0;
  const hostCode = e instanceof CliError && e.code && /^[a-z][a-z0-9_]{0,63}$/.test(e.code) ? e.code : void 0;
  const englishText = e instanceof Invalid ? configMessage(e.code, "en", e.item) : english;
  const detail = issues?.map((issue2) => issue2.field).join(", ") ?? field3;
  const en = e instanceof TextInputError ? e.english() : englishText + (detail ? " " + detail : "");
  const zh = code === "invalid_json" ? "输入不是有效 JSON" : code === "ledger_busy" ? "本机调度台账正忙，请稍后核对原操作。" : code === "ledger_unavailable" ? "本机调度台账无法访问。" : e instanceof DomainError || e instanceof Invalid ? e.message : "操作未完成";
  return {
    code,
    error: (lang === "en" ? en : zh).slice(0, 420),
    next: guidance[action2][lang === "en" ? 1 : 0],
    ...issues ? { issues } : {},
    ...e instanceof Invalid ? { configCode: e.code } : {},
    ...field3 ? { field: field3 } : {},
    ...hostCode ? { hostCode } : {},
    ...e instanceof ValueError && e.completed ? { completed: e.completed } : {}
  };
}

// scheduler/coord.ts
function registeredProjects() {
  const db = ledger(HOME);
  try {
    const configured = config(db).projects ?? {};
    return Object.keys(configured).map((id) => inspect(registry(db, id)));
  } finally {
    db.finish(false);
  }
}
function mine(db, me) {
  const chat = me.id;
  const context = contextAdvice(me.home ? "home" : "coordinator", contextLoad(chat), thresholds(db));
  const result3 = routes(db, chat);
  const cap = policy2(db).summaryLimit ?? 24;
  const limit = context && context.level !== "watch" ? Math.min(3, cap) : cap;
  const open2 = result3.routes.filter((r) => !CLOSED.has(r.stage));
  const closed = result3.routes.filter((r) => CLOSED.has(r.stage)).sort((a, b) => b.item - a.item);
  const general = me.entry ? publishedTeams(db).filter((t) => t.general && t.bots[MANAGER]?.id === me.entry?.id).map((t) => businessRoutes(db, t)) : [];
  return {
    ...result3,
    ...general.length ? { businessTeams: general } : {},
    ...context ? { context } : {},
    routes: [...open2, ...closed.slice(0, limit)],
    ...closed.length > limit ? { moreClosed: { count: closed.length - limit, full: "rd.cjs routes" } } : {},
    chat,
    home: me.home,
    projectId: get2(db, "entry:" + chat),
    focus: get2(db, "focus:" + chat)
  };
}
function reconcile5(exe, me, lang) {
  const endings = check3(HOME);
  const turns = inspect2(HOME, exe, true);
  const state = withLedger2((db) => {
    const wakes2 = reconcile(db);
    const data = readTasks(db);
    const unattached = data.flatMap(
      (t) => Object.entries(t.jobs).filter(([, job]) => !job.ref).map(([job]) => ({ item: t.item, job }))
    );
    const followup2 = data.filter((t) => t.coordinatorChat === me.id).map((t) => ({
      item: t.item,
      stage: t.stage,
      status: native(db, t.item).status ?? null,
      needsRun: !t.run,
      cleanup: pending_tree(t)
    }));
    return { wakes: wakes2, unattached, followup: followup2, starting: routes(db, me.id).starting };
  });
  const results = /* @__PURE__ */ new Map();
  for (const notice of state.wakes) {
    if (notice.status !== "pending" || notice.target.coordinatorChat === me.id) continue;
    try {
      results.set(notice.id, { delivery: deliver(HOME, exe, notice.target) });
    } catch (error) {
      if (error instanceof Exit) throw error;
      results.set(notice.id, failure2(error, lang));
    }
  }
  const wakes = results.size ? withLedger2((db) => pending3(db)).map((row) => ({ ...row, ...results.get(row.id) })) : state.wakes;
  return { ...state, wakes, turns, manualReleased: endings.released, manualHeld: endings.held };
}
function review2(db, me, live, x) {
  const key9 = "wake:" + val(x, "id");
  const record8 = get2(db, key9);
  const target2 = record8?.target.coordinatorChat;
  if (!record8 || record8.status !== "verify" || x.confirmedAbsent !== true || !target2 || !live.has(target2) || target2 === me.id)
    throw new ValueError("请先核实未送达及收件人");
  record8.status = "pending";
  put(db, key9, record8);
  return { pending: record8.id };
}
function open(exe, me, live, input, lang) {
  let requests = input;
  if (requests.length > 1) {
    requests = withLedger2((db) => {
      const batch = input.map((x) => {
        if (x.nonProject) return { ...x, source: "batch" };
        const target2 = resolveNew(db, me.id, x);
        return { ...x, source: "batch", ..."projectId" in target2 ? { projectId: target2.projectId } : {} };
      });
      put(db, "focus:" + me.id, null);
      return batch;
    });
  }
  return requests.map((x) => {
    try {
      return start2(exe, me, x, live);
    } catch (error) {
      if (error instanceof Exit) throw error;
      return failure2(error, lang);
    }
  });
}
function main({
  action: action2,
  orca: orca2,
  inputText,
  lang = "zh"
}) {
  if (action2 === "projects") return registeredProjects();
  const [me, live] = identity2(orca2);
  if (action2 === "overview") return overview(HOME, me);
  if (action2 === "here") return { chat: me.id, home: me.home };
  if (action2 === "mine") return withLedger2((db) => mine(db, me));
  if (action2 === "reconcile") return reconcile5(orca2, me, lang);
  const input = decodeLedger(inputText ?? stdin.read());
  if (action2 === "open") return open(orca2, me, live, Array.isArray(input) ? input : [input], lang);
  if (Array.isArray(input)) throw new ValueError("请传单个操作对象");
  switch (action2) {
    case "init":
      return init(orca2, me, input);
    case "project":
      return withLedger2((db) => {
        ensure(!me.home && Object.hasOwn(input, "projectId"), "Home 保持全局，解绑显式传 null");
        return bind(db, me.id, input.projectId);
      });
    case "focus":
      return withLedger2((db) => focus(db, me.id, input.item, input.source));
    case "review":
      return withLedger2((db) => review2(db, me, live, input));
    case "resolve":
      return withLedger2((db) => resolve4(db, me.id, input));
    case "recover": {
      const n = withLedger2((db) => nativeNumber(address(db, int(input.item))));
      const { item } = cli(orca2, "bot", "item", "show", n);
      return withLedger2((db) => transfer2(db, me, live, input, item));
    }
    default:
      throw new ValueError("请核对协调命令");
  }
}

// scheduler/command-source.ts
var submission = (op) => [
  "handoff",
  "resolve-decision",
  "decision-result",
  "commit",
  "observe",
  "test-plan",
  "test-results",
  "code-review"
].includes(op);
function preflightSubmission(db, opt, op) {
  const ref = val({ ref: opt.arg }, "ref");
  const input = parse2(opt.inputText ?? stdin.read());
  const keys = Object.keys(input ?? {});
  const matches2 = (a, b) => keys.length === 2 && keys.includes(a) && keys.includes(b);
  let fields2 = input;
  const recording = op === "resolve-decision" || op === "decision-result";
  if (recording)
    ensure(
      !opt.sandbox && input && typeof input === "object" && !Array.isArray(input) && !keys.some(
        (k) => ["event", "job", "ref", "item", "op", "version", "rev", "role", "kind", "step"].includes(k)
      ),
      "原岗位仅登记本次决策或验证结果"
    );
  else if (op === "handoff") {
    ensure(!opt.sandbox, "开发交接仅限在途原岗");
    fields2 = { transfer: input };
  } else if (op === "code-review") {
    ensure(!opt.sandbox, "代码审查仅由在途审查岗提交");
    fields2 = { report: input };
  } else if (op === "commit")
    ensure(!opt.sandbox && matches2("files", "message"), "开发岗提交仅传 files 和 message");
  else if (op === "observe") ensure(matches2("runtime", "point"), "只接受本轮 runtime 和 point");
  else {
    ensure(
      !opt.sandbox && input && typeof input === "object" && !Array.isArray(input),
      "测试用例须提交 JSON 对象"
    );
    fields2 = op === "test-plan" ? { plan: input } : { receipt: testInput(input) };
  }
  const [ticket2, job] = reference(db, ref, "请核实本次派工已绑定且仍在执行");
  const result3 = { ref, job, ticket: ticket2, op, fields: fields2, actor: null };
  if (opt.sandbox) return result3;
  if (op !== "observe") {
    const j = ticket2.jobs[job];
    ensure(
      (recording || (op === "commit" || op === "handoff" ? ENGINEERS.has(j.role) : j.role === (op === "code-review" ? REVIEWER : QA))) && j.chat,
      "仅对应的在途岗位可提交"
    );
    if (op === "code-review") {
      const bound2 = ticket2.teamScope?.bots[REVIEWER];
      const roster = cli(opt.orca, "bot", "list");
      ensure(
        bound2?.id && matchesBinding(roster.bots ?? [], bound2.name, bound2.id),
        "本轮独立审查岗绑定已变化，请核实原 Bot 身份"
      );
    }
    const active2 = cli(
      opt.orca,
      "bot",
      "chats",
      "--bot",
      botName(ticket2, j.role)
    );
    const mine2 = (active2.chats ?? []).filter((row) => row.self && !row.home && !row.closed);
    ensure(
      active2.bot === botName(ticket2, j.role) && mine2.length === 1 && mine2[0].id === j.chat,
      "提交人须为本次派工的原岗位子会话"
    );
    result3.actor = mine2[0].id;
  }
  result3.live = manager_item(opt.orca, ticket2);
  return result3;
}
var requiresCard = /* @__PURE__ */ new Set([
  "phase-blocked",
  "phases",
  "request-decision",
  "authority",
  "resolve-decision",
  "decision-result",
  "reconcile-report",
  "reconcile-history",
  "new",
  "graph",
  "ops-review",
  "ops-take",
  "ops-result",
  "ops-drop",
  "review",
  "workflow-skip",
  "change",
  "repair-review",
  "review-decision",
  "answer",
  "append",
  "reserve",
  "candidate",
  "workspace",
  "commit",
  "integrate",
  "observe",
  "build",
  "verdict",
  "sync",
  "cleanup",
  "adopt",
  "resume",
  "reopen",
  "reconcile-branch",
  "ruling",
  "independent"
]);
function preflightEvent(db, opt, home2) {
  const raw = opt.arg && opt.arg !== "-" ? opt.arg : opt.inputText ?? stdin.read();
  const ev = eventInput(parse2(raw.replace(/^\uFEFF/, "")));
  const { item, op } = ev;
  ensure(
    !["commit", "test-plan", "test-results", "code-review", "handoff"].includes(op),
    "请由原岗位使用 rd.cjs commit、handoff、code-review 或 test-plan/test-results <ref>"
  );
  const sender = { actor: null };
  if (op === "checkpoint" || !nonempty(ev.coordinatorChat) && !db.one(
    "SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.coordinatorChat') IS NOT NULL",
    item
  ))
    return { sender, ev };
  ensure(!opt.sandbox, "路由模拟使用离线测试，不访问 Orca");
  const ticket2 = address(db, item);
  const [me] = identity2(opt.orca, ticket2.teamScope?.bots[LEAD]);
  sender.actor = me.id;
  if (op === "reserve" || op === "attach") {
    ensure(!me.home, "主派工仅由本单协调子会话直达岗位子会话，Home 不派工");
    if (!db.one("SELECT 1 FROM events WHERE token=?", ev.event)) {
      const current4 = tickets(db)[item];
      ensure(current4?.coordinatorChat === me.id, "非本单协调会话");
      sender.tab = preflight(opt.orca, current4, ev);
    }
  }
  const first = op === "release" && ev.completed === true && db.one(
    "SELECT data FROM tickets WHERE id=? AND (json_extract(data,'$.firstHandoff') IS NOT NULL OR json_extract(data,'$.workflow.business')=1)",
    item
  );
  if (requiresCard.has(op) || first) {
    const native2 = at(cli(opt.orca, "bot", "item", "show", nativeNumber(ticket2)), "item");
    ensure(
      native2.chat?.id === me.id && native2.number === nativeNumber(ticket2) && (!nativeOwner(ticket2) || native2.owner?.botId === nativeOwner(ticket2)),
      "原生卡已切换归属"
    );
    if (first) {
      const t = parse2(first.data);
      ensure(me.id === t.coordinatorChat && !me.home && t.run, "首次协作仅由原负责人核实回执");
      ensure(
        itemStatus(native2.status) === "in-progress" && native2.title === t.title,
        "首次协作原卡已停止或变更，请先核实回执"
      );
      const id = val(ev, "receipt");
      const messages = readInbox(
        (...args) => cli(opt.orca, ...args),
        t.run,
        (rows) => rows.some((m) => m.id === id)
      );
      sender.firstReceipt = firstReceipt(t, ev, messages);
    }
    if (op === "new" && nonempty(config(db).projects))
      ensure(nonempty(ev.projectId) || ev.nonProject === true, "新项目须经 coord.cjs init 受理");
    sender.live = native2;
  }
  if (op === "reserve" && !sender.tab && sender.live)
    sender.turns = inspect2(home2, opt.orca, true, void 0, true);
  if (op === "workspace" && (ev.mode === "read" || ev.mode === "write")) {
    const t = tickets(db)[item];
    if (t?.projectId && me.id === t.coordinatorChat)
      check3(home2, void 0, void 0, t.projectId, void 0, item);
  }
  return { sender, ev };
}
function isRegistered(t, posted) {
  const { job, ref, actor, ticket: ticket2, fields: fields2 } = posted;
  const previous = t.jobs?.[job];
  return previous?.ref === ref && previous.chat === actor && previous.role === QA && t.stage === "test" && t.chats?.[QA] === actor && t.coordinatorChat === ticket2.coordinatorChat && previous.notice?.kind === "results" && previous.notice.ref === ref && previous.notice.version === t.version && previous.notice.candidate === t.candidate && previous.notice.run === t.run && equal(previous.receipt, fields2.receipt);
}

// engine/publication.ts
var import_node_child_process3 = require("node:child_process");
var import_node_fs8 = require("node:fs");
var import_node_path10 = require("node:path");
var role = "代码审查工程师";
function check4(ok, message3) {
  if (!ok) throw new DomainError(message3);
}
function git2(root, ...args) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const k of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"]) delete env[k];
  const proc = (0, import_node_child_process3.spawnSync)("git", ["-C", root, ...args], {
    timeout: 3e4,
    windowsHide: true,
    encoding: "utf8",
    env
  });
  check4(proc.status === 0, "Git 未确认完成。请先核实本地和远端状态，勿重复推送");
  return proc.stdout.trim();
}
function ticket(db, item) {
  const row = db.one("SELECT data FROM tickets WHERE id=?", item);
  check4(row, "事项不存在");
  return decodeLedger(row.data);
}
function destinationLabel(raw) {
  const clean3 = raw.split(/[?#]/, 1)[0];
  if (/^[a-z]+:\/\//i.test(clean3)) {
    const url = new URL(clean3);
    return url.host + url.pathname;
  }
  const scp = /^(?:[^@/]+@)?([^:/\\]+):([^/\\].*)$/.exec(clean3);
  if (scp) return scp[1] + "/" + scp[2];
  return clean3.replaceAll("\\", "/").split("/").slice(-2).join("/");
}
var key7 = (item) => "podweft:publication:" + item;
function prepare4(file, t) {
  const w = t.workspace, r = t.codeReview;
  const reviewer = t.teamScope?.bots[role], chat = t.chats?.[role];
  check4(
    t.stage === "done" && !t.externalClosure && !t.reportedFailures?.length && t.mode === "delivery" && t.projectId && w?.mode === "write" && t.testRef && r?.required && r.status === "passed" && r.ref && r.ref !== t.testRef && r.evidence && reviewer && chat && chat !== t.coordinatorChat,
    "仅限已验收且完成独立审查的交付"
  );
  check4(
    t.version === r.version && t.version === t.build?.version && t.candidate === r.candidate && r.candidate === t.build?.candidate && r.head === t.build?.head && w.head === r.head,
    "审批版本不匹配"
  );
  const projects = JSON.parse((0, import_node_fs8.readFileSync)((0, import_node_path10.join)((0, import_node_path10.dirname)(file), "projects.json"), "utf8")).projects;
  const p = projects[t.projectId];
  check4(
    p && Object.hasOwn(projects, t.projectId) && p.root && (0, import_node_path10.resolve)(p.root) === (0, import_node_path10.resolve)(w.path) && p.personalBranch === w.branch && p.integrationBranch !== w.branch,
    "仅支持登记的个人开发分支"
  );
  const { root, personalBranch: branch2, remote } = p;
  check4(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(remote) && branch2 && !branch2.startsWith("-"), "推送目标无效");
  git2(root, "check-ref-format", "refs/heads/" + branch2);
  check4(
    git2(root, "branch", "--show-current") === branch2 && git2(root, "rev-parse", "HEAD") === w.head,
    "本地分支或提交已变化"
  );
  const urls = git2(root, "remote", "get-url", "--push", "--all", remote).split(/\r?\n/);
  check4(
    urls.length === 1 && urls[0] === git2(root, "remote", "get-url", remote),
    "请先核对本机远程仓库的读写地址"
  );
  const base = git2(root, "rev-parse", "--verify", "refs/remotes/" + remote + "/" + branch2);
  const head = w.head;
  check4(base !== head && git2(root, "merge-base", base, head) === base, "没有可推送的快进提交");
  const commits = git2(root, "rev-list", "--reverse", base + ".." + head).split(/\r?\n/);
  check4(
    w.commits?.length && commits.every((c) => w.commits.includes(c)) && !git2(root, "rev-list", "--merges", base + ".." + head),
    "存在其他事项或未核实的提交，请逐笔核对"
  );
  const plan5 = {
    item: t.item,
    revision: t.rev,
    branch: branch2,
    remote,
    destination: destinationLabel(urls[0]),
    base,
    head,
    commits,
    project: String(t.projectId),
    version: t.version
  };
  const stamp = digest(JSON.stringify([plan5, t.rev, r.ref, t.testRef, chat, reviewer.id, urls[0], root]));
  return { plan: { ...plan5, digest: stamp }, root, chat, reviewer };
}
function previewPush(file, item) {
  const plan5 = prepare4(
    file,
    withDb(file, (db) => ticket(db, item))
  ).plan;
  const row = withDb(file, (db) => db.one("SELECT data FROM config WHERE name=?", key7(item)));
  const prior = row && JSON.parse(row.data);
  return { ...plan5, approved: prior?.state === "approved" && prior.digest === plan5.digest };
}
function publicationActor(file, item) {
  const { reviewer, chat } = prepare4(
    file,
    withDb(file, (db) => ticket(db, item))
  );
  return { reviewer, chat };
}
function executePush(file, item, actor) {
  const { plan: plan5, chat, root } = prepare4(
    file,
    withDb(file, (db) => ticket(db, item))
  );
  check4(chat === actor, "仅原审查会话可执行");
  const ref = "refs/heads/" + plan5.branch;
  function verify2(db) {
    const data = db.one("SELECT data FROM config WHERE name=?", key7(item))?.data;
    const permission = data && JSON.parse(data);
    check4(
      permission?.state === "approved" && permission.digest === plan5.digest,
      "未取得该版本的一次性推送授权"
    );
  }
  withDb(file, verify2);
  const target2 = () => git2(root, "ls-remote", "--refs", plan5.remote, ref).split(/\s+/)[0];
  check4(target2() === plan5.base, "远端基线已变化，重新核实提交清单");
  const latest = previewPush(file, item);
  check4(latest.digest === plan5.digest, "本地版本已变化");
  const record8 = (db, state) => db.put(key7(item), { digest: plan5.digest, head: plan5.head, state, at: iso() });
  withDb(
    file,
    (db) => {
      verify2(db);
      const current4 = ticket(db, item);
      check4(
        current4.stage === "done" && current4.rev === plan5.revision && current4.version === plan5.version && current4.build?.head === plan5.head,
        "验收状态已变化"
      );
      record8(db, "running");
    },
    "write"
  );
  try {
    git2(
      root,
      "-c",
      "push.followTags=false",
      "-c",
      "remote." + plan5.remote + ".mirror=false",
      "push",
      "--no-force",
      "--recurse-submodules=no",
      plan5.remote,
      plan5.head + ":" + ref
    );
    check4(target2() === plan5.head, "推送结果未知，请先核实远端");
  } catch {
    withDb(file, (db) => record8(db, "unknown"), "write");
    throw new DomainError("推送未确认，请核实远端，禁止直接重试");
  }
  withDb(file, (db) => record8(db, "pushed"), "write");
  return { state: "pushed", head: plan5.head };
}

// scheduler/action_errors.ts
var import_node_crypto7 = require("node:crypto");
var OPS4 = [
  "plan",
  "workspace",
  "reserve",
  "build",
  "candidate",
  "reopen",
  "revise",
  "review",
  "verdict",
  "change",
  "release"
];
var prefix = (t) => "action-errors:" + t.item + ":";
function key8(t, ev, actor) {
  if (!t || !actor || t.coordinatorChat !== actor || t.rev !== ev.rev || !ev.op || !OPS4.includes(ev.op))
    return null;
  return prefix(t) + ev.op;
}
function check5(db, t, ev, actor) {
  const name = key8(t, ev, actor);
  if (!name || !t) return null;
  const seen = get2(db, name);
  if (seen?.rev === t.rev && seen.count >= 2) {
    ensure(
      ev.correction,
      "连续两次失败，已停止该动作。向当前会话报告原因，不改全局配置、不代审批。仅在条件确已改变后传 correction 说明变化。",
      "action_stopped"
    );
    safeText(ev.correction, 240);
  }
  return name;
}
function record7(db, name, t, error) {
  if (!name) return null;
  const old = get2(db, name);
  const reason = (0, import_node_crypto7.createHash)("sha256").update(error instanceof Error ? error.message : String(error)).digest("hex");
  const count2 = old?.rev === t.rev && old.reason === reason ? old.count + 1 : 1;
  put(db, name, { reason, rev: t.rev, count: count2 });
  return count2 >= 2 ? "连续两次同类失败，停止重试并反馈负责人。不要读内部脚本、改项目配置或代审批。" : null;
}
function stopped(db, t) {
  return OPS4.filter((op) => {
    const row = get2(db, prefix(t) + op);
    return row?.rev === t.rev && row.count >= 2;
  });
}

// scheduler/actions-ledger.ts
var homePath = () => joinPath(Path.home(), ".orca-rd");
function readLedger(home2, read2) {
  const db = new Connection(joinPath(home2, "state.sqlite"), { readOnly: true });
  try {
    return read2(db);
  } finally {
    db.finish(false);
  }
}
function load2(home2, item) {
  return readLedger(home2, (db) => {
    const row = db.one("SELECT data FROM tickets WHERE id=?", item);
    if (!row) throw new ValueError("未登记事项，请先核对本单卡号", "missing_request");
    return decodeLedger(row.data);
  });
}

// scheduler/dispatch-context.ts
function close_tree(db, t) {
  const n = t.item, native2 = native(db, n);
  ensure(
    nonempty(pending_tree(t)) && t.synced === t.rev && native2.status === t.stage && native2.chat === t.coordinatorChat && native2.title === t.title && native2.nativeVersion === t.nativeVersion,
    "需核对原生结单记录，暂不回收"
  );
  handle(db, t, { op: "cleanup", confirmed: true }, readTasks(db));
  const evt = {
    op: "auto-cleanup",
    item: n,
    version: t.version,
    rev: t.rev,
    event: uid()
  };
  db.run("UPDATE tickets SET data=? WHERE id=?", dump(t), n);
  db.run("INSERT INTO events VALUES(?,?,?,?)", evt.event, n, now(), dump(evt));
  return true;
}
function dispatch_context(db, ref) {
  const project3 = (source2, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(source2, k)).map((k) => [k, Reflect.get(source2, k)]));
  const [t, id] = reference(
    db,
    ref,
    "未找到唯一有效派工。若为追加消息，请用本轮最初的派工 ID，勿重试追加消息 ID。若刚收到首派，等负责人 attach 后按原 ID 核实一次。仍无效回报负责人，不猜引用或重发。"
  );
  const j = t.jobs[id];
  ensure(
    nonempty(allowed(db, t)) && !CLOSED.has(t.stage) && !HOLD.has(t.stage),
    "任务暂停或已结束",
    "task_inactive"
  );
  if (nonempty(t.projectId)) {
    verify(db, t);
  }
  const out = project3(t, [
    "item",
    "version",
    "run",
    "projectId",
    "project",
    "workspace",
    "environment",
    "dataScope",
    "candidate",
    "skillVersion",
    "verification",
    "criteria"
  ]);
  if (t.projectId) {
    const { runtime } = bound(db, t);
    const info = project3(runtime, [
      "entry",
      "services",
      "nginx",
      "localAI",
      "fallback",
      "mode",
      "upstream",
      "note"
    ]);
    if (nonempty(runtime.systems)) info.systems = Object.keys(runtime.systems);
    const upstream = config(db, "environments").upstreams?.[at(t, "environment")];
    if (nonempty(upstream)) info.upstream = upstream;
    out.runtime = info;
  }
  if (t.teamScope) out.team = t.teamScope.team;
  out.role = j.role;
  out.authority = {
    ...effective(t.authority, j.role),
    escalateTo: "原需求负责人",
    command: "rd.cjs resolve-decision <ref>"
  };
  out.resources = at(j, "resources");
  if (nonempty(j.testData)) out.testData = j.testData;
  if (j.chat) out.chat = j.chat;
  compact(t, j, out);
  const testMode = t.testMode ?? (isolatedReport(t) && Object.values(t.cases ?? {}).some((c) => c.via === "source") ? "reproduction" : "business");
  if (j.role === QA && t.stage === "test") {
    out.testMode = testMode;
    out.testFocus = {
      business: "以用户操作及真实数据为准，优先主路径、关键分支与相邻回归。安装编译、源码调查和类型检查交原开发岗。",
      reproduction: "用独立输入复现基线，再对同一候选验证差异。复用已核实的命令和兼容缓存，避免重复安装或全仓检查。",
      technical: "只验证授权的专项指标、边界及回归。明确环境、输入、测量方法与未测范围。"
    }[testMode];
    if (t.blind) {
      out.blind = true;
      delete out.usage;
      delete out.navigation;
    }
  }
  if (t.setupHint && t.setupHint.version < t.version && t.setupHint.key === t.sessionScope && (ENGINEERS.has(j.role) && t.stage === "build" || j.role === QA && !t.blind && !Object.values(t.transfer ?? {}).some((v) => v.details.cache))) {
    out.cacheHint = {
      cache: t.setupHint.cache,
      check: "同事项同范围的工具缓存线索。先核对锁文件、工具版本和可用性，优先复用兼容的只读缓存。写目录、账号、数据与浏览器配置独立。"
    };
  }
  if (!t.projectId && !t.workspace && t.mode === "report" && t.build?.validation !== "runtime") {
    out.isolated = true;
    out.local = "本轮仅限指定隔离目录，不执行 rd.cjs observe、commit 或 workspace。按本次授权在本地保留差异、验证命令与证据。";
  }
  if (ENGINEERS.has(j.role) && ["build", "fix"].includes(t.stage) && !j.jointCheck && !j.parentRef)
    out.transferCommand = rdCommand + " handoff <本次原消息ID> --file <UTF-8 JSON 文件>。按需填 root、baseline、candidate、setup、command、entry、changed、limits、cache、evidence。一次提交完整交接，每项最多 500 字，去掉凭据和查询串。登记后仍须回复原消息。";
  if (t.transfer && ["test", "fix", "diagnose"].includes(t.stage) && [QA, "前端工程师", "后端工程师", "架构师"].includes(j.role)) {
    const current4 = Object.entries(t.transfer).filter(
      ([, v]) => v.version === t.version && v.scope.some((k) => (j.scope ?? t.criteria).includes(k))
    );
    if (current4.length)
      out.handoff = Object.fromEntries(
        current4.map(([role2, v]) => {
          if (j.role !== QA) return [role2, v.details];
          const visible = t.blind ? ["root", "candidate", "baseline"] : [
            "root",
            "candidate",
            "baseline",
            "cache",
            "entry",
            "setup",
            "command",
            "limits",
            ...testMode === "business" ? [] : ["changed"]
          ];
          return [role2, project3(v.details, visible)];
        })
      );
  }
  if (j.role === QA && isolatedReport(t)) {
    out.goal = (t.blind ? "按需求独立准备输入，不读取开发结论。" : "核对同版候选和兼容环境，优先复用已核实的产物与入口。同版全量回归已有证据时，独立实测验收路径与受影响回归，明确要求或证据不足才重跑全套。") + "独立验证主路径和边界。UI 须真实交互。";
    out.resultCommand = "按 context.cases 逐编号留证。独立渠道保留各自编号，同一用例额外实测渠道可如实填 via=ui+api 并分别写明证据。运行 " + rdCommand + " test-results <本次原消息ID> --file <UTF-8 JSON 文件>。自动关联通知，成功或投递未知均不另发消息。";
    out.cleanup = "有临时副本才传 temporary。仅回收本岗本轮创建、已确认可丢弃的临时副本，记录 removed。须留证或仍被使用填 retained。归属不明或清理受阻填 pending 并说明原因。不得删除原目录、已有副本或共享缓存。";
  }
  if (t.workflow && (t.workflow.business || j.flowStage === t.workflow.current && j.flowRevision === t.workflow.revision)) {
    const task = workflowTask(t.workflow, j.role);
    if (task)
      out.workflowTask = {
        label: task.label,
        work: task.work,
        ...t.workflow.business ? {
          skills: t.teamScope?.capabilities?.[j.role] ?? [],
          tags: t.workflow.tags,
          requiredSkill: task.skill
        } : {}
      };
  }
  if (j.role === REVIEWER && t.codeReview) {
    const { base, head, candidate: candidate4, recheck, reason } = t.codeReview;
    out.codeReview = {
      base,
      head,
      candidate: candidate4,
      recheck,
      reason,
      readOnly: true,
      command: "rd.cjs code-review <原消息ID>"
    };
    return out;
  }
  if (t.stage === "fix" && t.codeReview?.findings?.length) out.reviewFindings = t.codeReview.findings;
  if (j.restartFor) out.localRestart = pinned(t, j);
  if (t.stage === "test" && j.role === QA && nonempty(required2(t))) {
    if (!t.blind && nonempty(t.caseSource)) {
      out["caseSource"] = t.caseSource;
    }
    if (t.mode === "report") {
      out["resultCommand"] = "observe after 和退出清理后，按 ref 用 rd.cjs test-results <ref> --file <UTF-8 JSON 文件> 提交 results、账号状态和可选 fixture。命令按原消息通知负责人，见 continuation。已发送或结果未知均勿重复回复，勿自行结单。";
    }
    const pending5 = j.fullRetest ? void 0 : followup(t);
    if (pending5) out.followup = pending5;
    if (j.restartCase && pending5?.baseline?.pid) {
      const pinned2 = t.smoke?.observed?.components?.find(
        (c) => c.pid === pending5.baseline?.pid && c.stamp === t.caseReport?.observed?.stamp
      );
      if (pinned2?.artifact) out.restartArtifact = pinned2.artifact;
    }
    if (j.accountCount === 2) out.accountCount = 2;
    if (j.restartCase) out.restartCase = j.restartCase;
    out.casePlan = nonempty(t.casePlan) ? t.casePlan : {
      required: true,
      command: rdCommand + " test-plan <原消息ID>，先于 observe before。" + stepHelp
    };
  }
  if (nonempty(j.jointCheck) || t.stage === "test" && (t.build?.validation === "runtime" || !!t.projectId && t.build?.validation !== "source") && j.role === QA) {
    out["observe"] = "实际操作前后各用 rd.cjs observe <原消息ID>，用 --file 或标准输入提交 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。";
    if (!nonempty(j.jointCheck) && nonempty(t.build?.runtimeDigest)) {
      out["runtimeDigest"] = at(at(t, "build"), "runtimeDigest");
    }
  }
  if (j.role !== QA) {
    const baseline2 = carry(db, t);
    if (nonempty(baseline2)) out.priorDelivery = baseline2;
  }
  return out;
}

// scheduler/rd.ts
function startWrite(db, sender) {
  db.run("BEGIN IMMEDIATE");
  if (sender?.live) {
    const card2 = sender.live;
    import_native(db, { botId: card2.owner?.botId, items: [card2] });
    db.commit();
    db.run("BEGIN IMMEDIATE");
  }
}
function submit2(db, opt, home2, p) {
  const { ticket: ticket2, fields: fields2, op, ref, job, actor } = p;
  const t = tickets(db)[ticket2.item];
  ensure(t?.coordinatorChat && t.version === ticket2.version, "重新核实派工");
  if (op === "commit") ensure(t.coordinatorChat === ticket2.coordinatorChat, "负责人已变更，请重新核实");
  const origin2 = { item: t.item, event: uid(), job, ref, version: t.version, rev: t.rev };
  const e = op === "resolve-decision" || op === "decision-result" ? { ...origin2, ...specialistDecision(op, fields2) } : { ...fields2, op, ...origin2 };
  const result3 = op === "test-results" && isRegistered(t, p) ? t : mutate(db, e, actor, op === "observe" ? ref : null);
  if (!("rev" in result3)) throw new ValueError("先核对原回执版本");
  const rev = result3.rev, item = t.item;
  if (op === "resolve-decision" || op === "decision-result") {
    db.commit();
    return { item, rev, job, ...op === "resolve-decision" ? { decisionId: e.event } : { registered: true } };
  }
  if (op === "code-review" || op === "handoff") {
    db.commit();
    return { item, rev, job, registered: true };
  }
  if (op === "test-plan") {
    const recorded = tickets(db)[item];
    const out = { item, rev, file: at(recorded.casePlan, "file"), cases: Object.keys(at(recorded, "cases")) };
    db.commit();
    return out;
  }
  if (op === "commit") {
    const out = { item, job, head: at(at(result3, "workspace"), "head"), rev };
    db.commit();
    return out;
  }
  db.commit();
  if (op === "observe") return { item, job, point: fields2.point, rev, recorded: true };
  const continuation = actor ? deliverNotice(
    String(joinPath(home2, "state.sqlite")),
    item,
    job,
    ref,
    "results",
    actor,
    (...a) => cli(opt.orca, ...a)
  ) : void 0;
  return { item, rev, registered: true, ...continuation ? { continuation } : {} };
}
function wake(home2, opt, targets) {
  if (opt.sandbox) return;
  for (const dest of targets ?? []) {
    try {
      Object.assign(dest, { delivery: deliver(home2, opt.orca, dest) });
    } catch (error) {
      if (error instanceof Exit) throw error;
      Object.assign(dest, {
        delivery: "原操作已保存，通知结果待核实，勿重发原操作 " + str(error).slice(0, 350)
      });
    }
  }
}
function checkProgressTarget(home2, opt, actor, live, out) {
  const current4 = load2(home2, out.item);
  ensure(
    current4.rev === out.rev && current4.version === out.version && current4.coordinatorChat === actor,
    "本单协调会话或阶段已变更"
  );
  const card2 = manager_item(opt.orca, current4, true);
  ensure(
    card2.number === nativeNumber(current4) && card2.version === live.version && card2.title === current4.title && live.title === current4.title && card2.chat?.id === actor && card2.owner?.botId && card2.owner.botId === live.owner?.botId && itemStatus(card2.status) === "in-progress",
    "原生卡已变更或暂停，未写入进度评论"
  );
}
function afterApply(db, opt, home2, sender, ev, out) {
  const { actor, live, tab } = sender;
  if (actor && out.resumeJob) {
    out.continuation = deliverNotice(
      String(joinPath(home2, "state.sqlite")),
      out.item,
      out.resumeJob,
      val(ev, "ref"),
      "restart",
      actor,
      (...a) => cli(opt.orca, ...a),
      (current4) => manager_item(opt.orca, current4, true)
    );
    delete out.resumeJob;
  }
  if (live && ev.op === "sync" && out.nextAction === "cleanup") {
    try {
      db.run("BEGIN IMMEDIATE");
      const current4 = tickets(db)[ev.item];
      ensure(current4.coordinatorChat === actor && current4.rev === out.rev, "待回收任务已变更");
      close_tree(db, current4);
      db.commit();
      delete out.nextAction;
      out.cleaned = true;
      out.workspace = current4.workspace;
    } catch (error) {
      if (error instanceof Exit) throw error;
      db.rollback();
      out.cleanupNotice = "已结单，回收需核实。" + str(error).slice(0, 200);
    }
  }
  if (live && (out.approval || ev.op === "answer" || out.scopeUpdate)) {
    try {
      if (out.approval) {
        ask2(cli, opt.orca, live.number, out.approval, live.version);
        out.cardUpdate = "已提交原生待确认";
      } else if (ev.op === "answer" && ev.choice === "approve" && out.board.status === "done" && tickets(db)[ev.item]?.workflow?.business) {
        update2(cli, opt.orca, live, {
          ...out,
          item: live.number,
          board: { ...out.board, status: "in-progress" }
        });
        out.cardUpdate = "已记录审批结论";
      } else if ((ev.op !== "answer" || ev.choice !== "hold") && ["in-progress", "planned", "canceled"].includes(out.board.status)) {
        update2(cli, opt.orca, live, { ...out, item: live.number });
        out.cardUpdate = "已记录审批结论";
      }
    } catch (error) {
      if (error instanceof Exit) throw error;
      out.cardNotice = "本地已保存，核对原生卡后仅补缺，勿重复执行。" + str(error).slice(0, 160);
    }
  }
  if (live && out.phase) {
    try {
      checkProgressTarget(home2, opt, actor, live, out);
      out.cardUpdate = update_phase(opt.orca, { item: live.number, phase: out.phase });
    } catch (error) {
      if (error instanceof Exit) throw error;
      out.cardNotice = "本地已进入下一阶段，原生卡评论待核实，勿重复更新。" + str(error).slice(0, 160);
    }
  } else if (live && out.batch && (ev.op === "append" || out.nextAction === "plan")) {
    try {
      if (ev.op !== "append") checkProgressTarget(home2, opt, actor, live, out);
      out.cardUpdate = update_batch(opt.orca, live, { ...out, item: live.number, batch: out.batch }, ev);
    } catch (error) {
      if (error instanceof Exit) throw error;
      out.cardNotice = "本地已记录，核实原生卡后仅补缺，不重复追加。" + str(error).slice(0, 160);
    }
  }
  if (tab) out.tab = open_tab(opt.orca, tab[0], tab[1]);
  wake(home2, opt, out.wake);
}
function applyRequest(db, opt, home2) {
  const { sender, ev: input } = preflightEvent(db, opt, home2);
  const ev = input;
  startWrite(db, sender);
  const current4 = tickets(db)[ev.item];
  const counter = check5(db, current4, ev, sender.actor);
  let out;
  try {
    out = mutate(db, ev, sender.actor, sender.firstReceipt);
  } catch (error) {
    if (error instanceof Exit) throw error;
    db.rollback();
    if (counter) {
      db.run("BEGIN IMMEDIATE");
      const signal2 = record7(db, counter, current4, error);
      db.commit();
      if (signal2)
        throw new ValueError(
          signal2 + " " + (error instanceof ValueError ? error.message : "核实操作结果"),
          "action_stopped"
        );
    }
    throw error;
  }
  db.commit();
  if (sender.turns?.length) Object.assign(out, { turns: sender.turns });
  if (!opt.sandbox && "rev" in out) afterApply(db, opt, home2, sender, ev, out);
  return out;
}
function checkpoint(db, opt) {
  const ref = val({ ref: opt.arg }, "ref");
  const [t, job] = reference(db, ref, "仅允许当前在途派工更新自己的检查点");
  const fields2 = parse2(opt.inputText ?? stdin.read());
  ensure(
    fields2 && typeof fields2 === "object" && !Array.isArray(fields2) && Object.keys(fields2).every(
      (k) => ["done", "next", "sideEffects", "evidence", "restartReady"].includes(k)
    ),
    "检查点字段不符"
  );
  const result3 = mutate(db, {
    ...fields2,
    op: "checkpoint",
    item: t.item,
    ref,
    job,
    version: t.version,
    rev: t.rev,
    event: uid()
  });
  const signal2 = "executionSignal" in result3 ? result3.executionSignal : void 0;
  return { saved: true, item: t.item, job, ...nonempty(signal2) ? { executionSignal: signal2 } : {} };
}
function inspectLedger(db, opt, board) {
  switch (opt.action) {
    case "import-native":
      return import_native(db, parse2(opt.inputText ?? stdin.read()));
    case "accounts":
      return status2(db, readTasks(db));
    case "stats":
      return statistics(readTasks(db), opt.arg ? int(opt.arg) : null, now());
    case "checkpoint":
      return checkpoint(db, opt);
    case "patrol": {
      const ts = Date.now(), alerts = due(db, readTasks(db), ts, !!opt.precheck);
      if (!opt.precheck) return { due: alerts, lastWake: get2(db, "patrol-latest") };
      if (alerts.length)
        db.run("INSERT OR REPLACE INTO config VALUES('patrol-latest',?)", dump({ at: iso(ts), alerts }));
      db.commit();
      if (!alerts.length) throw new Exit(1);
      return { count: alerts.length };
    }
    case "routes":
      return routes(db);
    case "history":
      return db.all("SELECT ts,data FROM events WHERE item=? ORDER BY rowid", int(opt.arg)).map((row) => ({ time: row.ts, event: parse2(row.data) }));
    case "show":
    case "handover": {
      const row = db.one("SELECT data FROM tickets WHERE id=?", int(opt.arg));
      if (!row) throw new ValueError("事项未登记", "missing_request");
      const t = parse2(row.data);
      const prior = carry(db, t);
      const out = opt.action === "handover" ? handover(t) : { ...t };
      if (nonempty(prior)) out.priorDelivery = prior;
      Object.assign(out, next_step(t));
      if (nonempty(out.graph)) out.graphStatus = preview2(t).graph ?? null;
      const joint3 = joint(t);
      if (nonempty(joint3)) out.joint = joint3;
      return out;
    }
    case "pending": {
      const data = readTasks(db), other = native_view(db, data);
      return {
        pending: data.filter((t) => t.synced !== t.rev).map(card),
        nativeOnly: other.map((r) => r.item)
      };
    }
    case "list":
      return readTasks(db);
    default:
      return { board: String(board), count: readTasks(db).length };
  }
}
function execute(opt) {
  if (opt.action === "strategy" || opt.action === "compare") {
    const req = parse2(
      opt.inputText ?? stdin.read()
    );
    print(dump(opt.action === "strategy" ? preview(req) : compare2(req)));
    return null;
  }
  const home2 = opt.sandbox ?? joinPath(Path.home(), ".orca-rd");
  home2.mkdir();
  if (["context", "deliveries", "related", "environment", "efficiency"].includes(opt.action)) {
    print(dump(lookup2(opt, home2, dispatch_context)));
    return null;
  }
  const boardFile = joinPath(home2, "board-path.txt");
  let board = joinPath(home2, "rd-board.html");
  if (!opt.sandbox && boardFile.isFile()) {
    board = Path(boardFile.readText().trim());
    ensure(board.isAbsolute() && board.name === "rd-board.html", "看板目标无效");
  }
  const db = new Connection(joinPath(home2, "state.sqlite"), { timeout: 10 });
  try {
    createLedgerTables(db);
    if (opt.action === "apply") return applyRequest(db, opt, home2);
    if (submission(opt.action)) {
      const posted = preflightSubmission(db, opt, opt.action);
      startWrite(db, posted);
      return submit2(db, opt, home2, posted);
    }
    startWrite(db);
    if (opt.action === "account-clear") {
      const req = parse2(opt.inputText ?? stdin.read());
      ensure(req?.confirmedOffline === true, "请先核实专用测试账号确已离线");
      const data = readTasks(db), before = available(db, data);
      clear(db, val(req, "account"), val(req, "event"));
      const status4 = status2(db, data), ready3 = available(db, data);
      const notices = notifications2(db, before, ready3);
      db.commit();
      wake(home2, opt, notices);
      return { ...status4, ready: [...new Set(ready3.map((d) => d.item))], wake: notices };
    }
    if (opt.action === "board") {
      const data = readTasks(db), other = native_view(db, data);
      render(data, board, other);
      db.commit();
      return { board: String(board), count: data.length, nativeOnly: other.length };
    }
    const result3 = inspectLedger(db, opt, board);
    db.commit();
    return result3;
  } finally {
    db.finish(false);
  }
}

// scheduler/summary-report.ts
var import_node_path12 = require("node:path");
var import_node_os4 = require("node:os");

// engine/audit-summary.ts
function auditSummary(t, grant) {
  const r = t.codeReview;
  return {
    item: t.item,
    status: r.status,
    reason: text2(r.reason, 100),
    head: text2(r.head, 12),
    evidence: text2(r.evidence, 240),
    findings: (r.findings ?? []).map((f) => ({
      level: f.level,
      file: text2(f.file, 140),
      line: f.line,
      problem: text2(f.problem, 300),
      evidence: text2(f.evidence, 300),
      suggestion: text2(f.suggestion, 300)
    })),
    available: t.stage === "done" && !t.externalClosure && !!t.testRef && r.status === "passed" && r.head === t.workspace?.head && r.candidate === t.candidate && t.version === r.version,
    ...grant && (!grant.head || grant.head === r.head) ? { publication: grant.state, ...grant.state === "approved" ? { stamp: grant.digest } : {} } : {}
  };
}

// engine/phase-activity.ts
function batchName(e) {
  const heading = /^\s*([A-Z]\d*)\s*(?:阶段|·|Phase\b)/i.exec(e.note ?? "")?.[1];
  const scope2 = /(?:^|\s)([A-Z]\d*)\s*(?:评测阶段|阶段|phase\b)/i.exec(e.scopeReason ?? "")?.[1];
  const title2 = /^(?:\[[^\]]+\])*\[([A-Z]\d+)\]/.exec(e.title ?? "")?.[1];
  return heading || scope2 || title2;
}
function boundaries(db, t, events2) {
  const list = [];
  const turns = valid(t.coordinatorChat) ? db.turns(t.coordinatorChat) : [];
  let priorVerdict = 0;
  const queue = [];
  for (const [ts, e] of events2) {
    let time2 = Date.parse(ts);
    if (!Number.isFinite(time2)) continue;
    if (e.op === "phases") {
      queue.push(...e.phaseQueue ?? []);
      continue;
    }
    if (e.op === "phase-blocked") priorVerdict = time2;
    if (e.op === "verdict") {
      priorVerdict = time2;
      if (e.result !== "PASS" || !queue.length) continue;
      const phase = queue.shift();
      list.push({
        time: time2,
        version: e.version + 1,
        label: text2(phase.label || phase.criteria.join("、"), 60),
        group: list.at(-1)?.group ?? "v" + (e.version + 1)
      });
    }
    if (e.op !== "new" && e.op !== "reopen") continue;
    if (e.op === "reopen") {
      const turn = turns.find((r) => r.start <= time2 + 999 && r.finish >= time2 && r.start > priorVerdict);
      if (turn) time2 = turn.start;
    }
    const resume2 = e.op === "reopen" && queue.length && JSON.stringify(e.criteria) === JSON.stringify(queue[0].criteria);
    if (resume2) queue.shift();
    if (e.phaseQueue) queue.push(...e.phaseQueue);
    const version2 = e.op === "new" ? 1 : e.version + 1;
    list.push({
      time: time2,
      version: version2,
      group: resume2 && list.at(-1)?.group || batchName(e) || "v" + version2,
      label: text2(e.criteria?.join("、") ?? "", 60)
    });
  }
  return list;
}
function phaseActivity(p, t, events2, roles, links) {
  try {
    return readSessions(p.cache, (db) => {
      const assignments = /* @__PURE__ */ new Map();
      const extra2 = db.direct(t, links, assignments);
      for (const [, event2] of events2) if (event2.op === "attach") assignments.delete(event2.ref);
      const retained = new Set([...assignments.values()].map((a) => a.chat));
      for (const chat of extra2.keys()) if (!retained.has(chat)) extra2.delete(chat);
      const timeline = boundaries(db, t, events2);
      const buckets = timeline.map(() => /* @__PURE__ */ new Map());
      const phases = timeline.map(({ label: label2, version: version2 }) => ({ label: label2, version: version2, calls: {} }));
      const byVersion = new Map(phases.map((p2) => [p2.version, p2]));
      for (const [, e] of events2) {
        const row = byVersion.get(e.version);
        if (!row) continue;
        if (e.op === "candidate") {
          delete row.result;
          delete row.checks;
          delete row.channels;
        }
        if (e.op === "cancel") row.result = "CANCELED";
        if (e.op === "phase-blocked") row.result = "BLOCKED";
        if (e.op === "verdict" && ["PASS", "FAIL", "BLOCKED"].includes(e.result)) row.result = e.result;
        if (e.op === "release" && e.confirmed && e.completed && e.results) {
          if (["removed", "retained", "pending"].includes(e.temporary)) row.temporary = e.temporary;
          const counts = {};
          const observed = /* @__PURE__ */ new Set();
          for (const result3 of Object.values(e.results)) {
            const s = result3?.status;
            if (s && ["PASS", "FAIL", "BLOCKED", "UNTESTED"].includes(s)) counts[s] = (counts[s] ?? 0) + 1;
            if ((s === "PASS" || s === "FAIL") && typeof result3.via === "string") {
              for (const via of result3.via.split("+"))
                if (["source", "ui", "api", "data", "manual", "ops", "mock"].includes(via)) observed.add(via);
            }
          }
          if (Object.keys(counts).length) {
            row.checks = counts;
            row.channels = [...observed];
          }
        }
      }
      let partial2 = !db.features.activity;
      if (phases.length > 1)
        for (const [chat, role2] of [...roles, ...extra2]) {
          if ((links.get(chat)?.size ?? 1) !== 1) {
            partial2 = true;
            continue;
          }
          const rows = db.toolTimes(chat);
          if (!rows.length) partial2 = true;
          for (const { atMs } of rows) {
            if (!Number.isSafeInteger(atMs)) {
              partial2 = true;
              continue;
            }
            const idx = Math.max(
              0,
              timeline.findLastIndex((r) => r.time <= atMs)
            );
            const counts = phases[idx].calls;
            buckets[idx].set(chat, (buckets[idx].get(chat) ?? 0) + 1);
            counts[role2] = (counts[role2] ?? 0) + 1;
          }
        }
      return {
        extra: extra2,
        phases: phases.length > 1 ? phases : [],
        partial: partial2,
        timeline,
        buckets,
        assignments: [...assignments.values()]
      };
    });
  } catch {
    return void 0;
  }
}

// engine/efficiency-scope.ts
function efficiencyScope(card2, stats, detail, now2, span) {
  const phases = detail?.phases ?? [];
  const timeline = detail?.timeline ?? [];
  const groups = [];
  if (phases.length)
    timeline.forEach((point, i) => {
      if (groups.at(-1)?.label !== point.group)
        groups.push({ label: point.group, start: point.time, indexes: [] });
      groups.at(-1).indexes.push(i);
    });
  const sent = /* @__PURE__ */ new Map();
  const failures = [];
  card2.flow.forEach((e, i) => {
    if (e.kind === "send") sent.set(i, { chat: e.chat, role: e.role, start: Date.parse(e.ts) });
    if (e.kind === "verdict" && e.result === "FAIL") failures.push(Date.parse(e.ts));
    const a = sent.get(e.send);
    if (a && ["reply", "stopped"].includes(e.kind)) {
      a.end = Date.parse(e.ts);
      a.reply = e.kind === "reply";
    }
  });
  const all = [
    ...sent.values(),
    ...(detail?.assignments ?? []).map((a) => ({ ...a, start: a.start ?? NaN, direct: true }))
  ];
  const end = card2.closed ? card2.updated : now2;
  const live = !card2.closed && !["paused", "decision", "blocked"].includes(card2.stage);
  const windows2 = (chat) => stats.get(chat)?.execution?.windows ?? [];
  function summarize3(group, index = 0) {
    const start3 = group && index ? group.start : -Infinity;
    const ceiling = group ? groups[index + 1]?.start ?? Infinity : Infinity;
    const includes = (time2) => !group || time2 >= start3 && time2 < ceiling;
    const since = Number.isFinite(start3) ? new Date(start3).toISOString() : card2.created;
    const until = Number.isFinite(ceiling) ? new Date(ceiling).toISOString() : end;
    const active2 = live && ceiling === Infinity;
    const assignments = all.filter((a) => includes(a.start));
    const calls = /* @__PURE__ */ new Map();
    if (group && detail)
      for (const i of group.indexes)
        for (const [id, n] of detail.buckets[i]) calls.set(id, (calls.get(id) ?? 0) + n);
    const people = [];
    const byChat = /* @__PURE__ */ new Map();
    const key9 = (chat, role2) => chat ?? "role:" + role2;
    for (const a of assignments) {
      const k = key9(a.chat, a.role);
      const list = byChat.get(k) ?? [];
      list.push(a);
      byChat.set(k, list);
    }
    for (const r of card2.roles) {
      const id = r.chat;
      const own2 = byChat.get(key9(id, r.role)) ?? [];
      const turns = windows2(id);
      const count2 = turns.filter(([a]) => includes(a)).length;
      const coordinator = r.role === LEAD;
      if (group && !own2.length && !calls.has(id) && !count2 && !(coordinator && id === card2.coordinator))
        continue;
      const dedicated = !group || !!id && (count2 > 0 || own2.length > 0) && count2 === turns.length && !all.some((a) => a.chat === id && !includes(a.start)) && (calls.get(id) ?? 0) === (r.activity?.tools ?? 0);
      const measured = own2.filter((a) => a.end != null && Number.isFinite(a.start) && a.end >= a.start);
      const pending5 = own2.findLast((a) => a.end == null && !a.direct && r.current);
      const direct2 = own2.some((a) => a.direct);
      const coordination = coordinator && id ? span([id], stats, since, until, active2) : void 0;
      const runningSeconds = pending5 && active2 && Number.isFinite(pending5.start) ? secs(new Date(pending5.start).toISOString(), now2) : null;
      people.push({
        ...r,
        coordinator,
        ...coordination ? { coordination } : {},
        direct: direct2,
        attempts: own2.length,
        current: !!pending5,
        runningSeconds,
        measured: measured.length,
        seconds: measured.reduce((n, a) => n + Math.round((a.end - a.start) / 1e3), 0),
        ...!dedicated ? {
          sharedUsage: true,
          usage: null,
          activity: calls.has(id) || count2 ? { tools: calls.get(id) ?? 0, turns: count2 || null } : null
        } : {}
      });
    }
    const chats2 = people.flatMap((r) => r.chat ? [r.chat] : []);
    const used = people.filter((r) => r.usage);
    const elapsed = Date.parse(until) - (since ? Date.parse(since) : NaN);
    const wallSeconds = Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / 1e3) : null;
    const timing = span(chats2, stats, since, until, active2);
    return {
      roles: people,
      attempts: assignments.length,
      replies: assignments.filter((a) => a.reply).length,
      nativeReplies: assignments.filter((a) => a.direct && a.end != null).length,
      directCount: assignments.filter((a) => a.direct).length,
      known: chats2.length,
      unlinked: assignments.filter((a) => !a.chat).length,
      tokens: used.length ? used.reduce((n, r) => n + r.usage.total, 0) : null,
      partial: used.length < chats2.length || used.some((r) => r.usage.partial),
      timing,
      wallSeconds,
      // The gap also contains unobserved work and time between phases.
      otherSeconds: wallSeconds != null && timing.seconds != null ? Math.max(0, wallSeconds - timing.seconds) : null,
      fails: failures.filter(includes).length
    };
  }
  return {
    ...summarize3(),
    phaseGroups: groups.map((g, i) => ({ label: g.label, indexes: g.indexes, ...summarize3(g, i) }))
  };
}

// engine/decision-log.ts
var choices = /* @__PURE__ */ new Map([
  ["approve", "同意"],
  ["revise", "打回修改"],
  ["hold", "暂缓"],
  ["cancel", "取消"]
]);
var steps = /* @__PURE__ */ new Map([
  ["ops-review", "operations"],
  ["repair-review", "repair"],
  ["change", "change"],
  ["decision", ""],
  ["request-decision", "choice"]
]);
var field2 = (value) => typeof value === "string" ? value.trim() : "";
function sameVersion(a, b) {
  return a == null || b == null || a === b;
}
function matches(req, snapshot3) {
  return req.step === snapshot3.step && (!req.id || req.id === snapshot3.id) && sameVersion(req.entry.version, snapshot3.version) && (!req.artifact || !snapshot3.artifact || req.artifact === snapshot3.artifact) && (!req.summary || !snapshot3.summary || req.summary === snapshot3.summary);
}
function decisionReport(t, events2, now2) {
  const decisionLog = [];
  const stats = {
    autonomous: 0,
    human: 0,
    waitingSeconds: null,
    rework: 0,
    verified: 0,
    passed: 0,
    avoidable: null
  };
  const seen = /* @__PURE__ */ new Set(), closed = /* @__PURE__ */ new Set(), replies = /* @__PURE__ */ new Set();
  const bots = /* @__PURE__ */ new Map();
  const snapshots = /* @__PURE__ */ new Map();
  if (Array.isArray(t.decisions)) {
    for (const row of t.decisions) if (row?.replyRef) snapshots.set(row.replyRef, row);
  }
  let pending5;
  let invalidated = false;
  function wait2(req, end) {
    const ms = Date.parse(end) - Date.parse(req.entry.at);
    if (!req.held && ms >= 0) stats.waitingSeconds = (stats.waitingSeconds ?? 0) + Math.trunc(ms / 1e3);
  }
  for (const [ts, x] of events2) {
    const { op, event: event2 } = x;
    if (x.item != null && x.item !== t.item) continue;
    if (event2 && seen.has(event2)) continue;
    if (event2) seen.add(event2);
    const at2 = Number.isFinite(Date.parse(ts)) ? ts : "";
    const version2 = Number.isSafeInteger(x.version) && x.version > 0 ? x.version : void 0;
    const stamp = { at: at2, ...version2 ? { version: version2 } : {} };
    if (["cancel", "reopen", "revise", "paused", "blocked"].includes(op)) {
      if (pending5?.id) closed.add(pending5.id);
      invalidated = true;
      pending5 = void 0;
    }
    if (op === "authority") {
      const source2 = x.source === "default" ? "恢复默认授权" : x.source === "team" ? "恢复团队授权" : x.source === "user" ? "用户明确授权" : "设置需求授权";
      const level = [0, 1, 2].includes(x.level) ? " · " + levelLabel(x.level) : "";
      decisionLog.push({
        ...stamp,
        role: "用户",
        kind: "grant",
        title: source2 + level,
        ...Array.isArray(x.scopes) ? { scopes: scopes.filter((k) => x.scopes.includes(k)) } : {},
        reason: label(x.note, 320)
      });
    } else if (op === "resolve-decision") {
      const role2 = label(field2(x.role), 48);
      if (!field2(event2) || !role2 || !["auto", "lead"].includes(x.kind)) continue;
      const entry = {
        ...stamp,
        role: role2,
        kind: x.kind,
        title: x.step && Object.hasOwn(LABELS, x.step) ? LABELS[x.step] : scopes.includes(x.category) ? scopeLabel(x.category) : "自主决策",
        reason: label(x.reason, 320),
        impact: label(x.impact, 320),
        plan: label(x.plan, 320),
        evidence: label(x.evidence, 320),
        outcome: "pending"
      };
      bots.set(event2, entry);
      decisionLog.push(entry);
      stats.autonomous++;
    } else if (op === "decision-result") {
      const entry = bots.get(x.decision);
      if (!entry || entry.outcome !== "pending" || !sameVersion(version2, entry.version) || !["pass", "fail", "rework"].includes(x.outcome) || !field2(x.evidence))
        continue;
      entry.outcome = x.outcome;
      entry.evidence = [entry.evidence, label(x.evidence, 320)].filter(Boolean).join(" · ");
      stats.verified++;
      if (x.outcome === "pass") stats.passed++;
      if (x.outcome === "rework") stats.rework++;
    } else if (op === "ruling") {
      decisionLog.push({
        ...stamp,
        role: LEAD,
        kind: "lead",
        title: "修复方案裁定",
        plan: label(x.note, 320)
      });
      stats.autonomous++;
    } else if (op === "review" || steps.has(op)) {
      const step2 = op === "review" ? x.step : steps.get(op);
      const title2 = Object.hasOwn(LABELS, step2) ? LABELS[step2] : "请求用户决定";
      const entry = {
        ...stamp,
        kind: "request",
        role: label(x.role) || LEAD,
        title: title2,
        reason: label(x.note, 320),
        impact: label(x.impact),
        plan: label(x.change || x.artifact, 240)
      };
      const req = {
        entry,
        step: step2,
        id: field2(x.request),
        artifact: field2(x.artifact),
        summary: field2(x.note)
      };
      if (step2 === "change" && ![...snapshots.values(), t.approval].some((a) => a && matches(req, a)))
        continue;
      decisionLog.push(entry);
      pending5 = req;
      invalidated = false;
      if ((op === "decision" || op === "request-decision") && typeof x.avoidable === "boolean")
        stats.avoidable = (stats.avoidable ?? 0) + Number(x.avoidable);
    } else if (op === "answer") {
      const choice2 = choices.get(x.choice);
      const snapshot3 = snapshots.get(x.replyRef);
      if (!choice2 || !field2(x.request) || x.verified === false || closed.has(x.request) || replies.has(x.replyRef))
        continue;
      if (snapshot3 && (snapshot3.id !== x.request || snapshot3.choice && snapshot3.choice !== x.choice))
        continue;
      const req = pending5?.step ? pending5 : void 0;
      if (req && (req.id && req.id !== x.request || !sameVersion(req.entry.version, version2) || snapshot3 && !matches(req, snapshot3)))
        continue;
      if (!req && (invalidated || x.verified !== true && !snapshot3)) continue;
      if (x.replyRef) replies.add(x.replyRef);
      const held = x.choice === "hold";
      if (!held) {
        closed.add(x.request);
        stats.human++;
      }
      decisionLog.push({
        ...stamp,
        kind: "human",
        role: "用户",
        title: req ? choice2 + " · " + req.entry.title : choice2,
        reason: label(x.note, 320),
        ...x.choice === "revise" ? { outcome: "rework" } : {}
      });
      if (req) {
        wait2(req, at2);
        req.id = x.request;
        req.held = held;
        if (!held) pending5 = void 0;
      }
    } else if (op === "resume") {
      if (field2(x.userDecision)) {
        decisionLog.push({
          ...stamp,
          kind: "human",
          role: "用户",
          title: "确认恢复",
          reason: label(x.userDecision),
          plan: label(x.note)
        });
        stats.human++;
        if (pending5 && !pending5.step && sameVersion(pending5.entry.version, version2)) wait2(pending5, at2);
      }
      pending5 = void 0;
    }
  }
  if (pending5 && t.stage === "decision" && sameVersion(pending5.entry.version, t.version) && (t.approval ? matches(pending5, t.approval) : !pending5.step)) {
    pending5.entry.outcome = "pending";
    wait2(pending5, now2);
  }
  const time2 = (entry) => entry.at ? Date.parse(entry.at) : -Infinity;
  decisionLog.sort((a, b) => time2(a) - time2(b));
  return { decisionLog, decisionStats: stats };
}

// engine/recovery.ts
var qa3 = "测试工程师";
function recoveryTargets(t, card2, mirror2, now2 = Date.now()) {
  const rows = [];
  const native2 = typeof card2.native === "string" ? itemStatus(card2.native) : "";
  if (card2.closed || CLOSED.has(t.stage) || CLOSED.has(native2) || t.externalClosure) return rows;
  const owner2 = ownership(t);
  function linked2(chat, role2) {
    return valid(chat) && owner2.get(chat) === role2 && !t.coordinatorHistory?.includes(chat) ? chat : void 0;
  }
  const lead = linked2(t.coordinatorChat, LEAD);
  const key9 = (code, source2, notice) => digest(
    canonicalJson([t.item, t.version, t.rev, t.run, t.candidate, t.coordinatorChat, code, source2, notice])
  );
  function add2(code, source2 = "", role2 = LEAD, evidence, serviceIssue) {
    const view = { key: key9(code, source2), code, role: label(role2, 32) || LEAD };
    if (lead) view.action = "coordinator";
    if (evidence) view.evidence = label(evidence, 120);
    if (serviceIssue) view.serviceIssue = serviceIssue;
    rows.push({ view, chat: lead });
    return view;
  }
  if (native2 === "paused" || t.stage === "paused")
    add2("paused", "", LEAD, t.stage === "paused" ? t.next : void 0).nativeHold = native2 === "paused";
  else if (native2 === "planned" && t.startedNative && t.stage !== "queued") add2("planned");
  else if (any(t.approval) || native2 === "needs-you" || t.stage === "decision")
    add2(
      "approval",
      "",
      LEAD,
      t.approval?.summary || (t.stage === "decision" ? t.next : void 0)
    ).nativeHold = native2 === "needs-you";
  else if (t.stage === "escalate") add2("ruling", "", LEAD, t.evidence);
  else if (t.stage === "blocked" || native2 === "waiting" && ![t.workspaceWait, t.slotWait, t.accountWait, t.waitingGrant].some(any))
    add2("blocked", "", LEAD, t.stage === "blocked" ? t.next : void 0).nativeHold = native2 === "waiting";
  if (any(t.recoveryLimit)) for (const role2 of Object.keys(t.recoveryLimit)) add2("limit", role2, role2);
  for (const [id, j] of entries(t.checkStop)) add2("stopped", id, j.role, j.checkpoint?.done);
  if (rows.length) return rows;
  if (any(t.workspaceWait)) {
    const row = add2("workspace");
    if (Array.isArray(t.workspaceWait.owners))
      row.owners = t.workspaceWait.owners.filter((id) => Number.isSafeInteger(id) && id > 0);
  }
  for (const [role2, j] of entries(t.handoffs))
    add2("handoff", role2, j.role || role2, j.verified || j.checkpoint?.done);
  const active2 = card2.stage === "test" && (!native2 || native2 === "in-progress") && permits(t, mirror2);
  for (const [id, j] of Object.entries(t.jobs ?? {})) {
    const code = jobHealth(t, id, j, now2);
    if (!code || code === "registered" || code === "dispatching") continue;
    if (code === "sendFailed") {
      add2(code, id, j.role);
      continue;
    }
    if (code === "attention" || code === "unbound" || code === "restart") {
      add2(code, id, j.role, j.attention?.stopReason || j.checkpoint?.done);
      continue;
    }
    if (!active2) continue;
    const notice = currentNotice(t, id);
    if (!notice) {
      if (!j.notice && code === "unknown" && j.restartResult && j.chat === t.chats?.[qa3]) {
        const chat = linked2(j.chat, qa3);
        rows.push({ view: { key: key9(code, id), code, role: qa3, kind: "restart", inbox: !!chat }, chat });
      }
      continue;
    }
    const sender = notice.kind === "restart" ? LEAD : qa3;
    const recipient = sender === LEAD ? qa3 : LEAD;
    const view = { key: key9(code, id, notice), code, kind: notice.kind, role: recipient };
    if (notice.kind === "results") view.summary = summarize2(j);
    if (code === "pending") {
      view.role = sender;
      const chat = linked2(notice.from, sender);
      if (chat) view.action = "sender";
      rows.push({ view, chat });
    } else if (code === "delivered") {
      if (lead) view.action = "coordinator";
      rows.push({ view, chat: lead });
    } else if (code === "unknown" || code === "notified") {
      const chat = linked2(notice.to, recipient);
      view.inbox = !!chat;
      if (notice.messageId || notice.marker) view.action = "verify";
      rows.push({ view, chat, job: id, run: notice.run });
    }
  }
  for (const [component, r] of entries(t.services)) {
    if (!r) continue;
    const state = serviceState(r);
    const issue2 = r.environment && t.environment && r.environment !== t.environment ? "environment" : r.head && t.workspace?.head && r.head !== t.workspace.head ? "head" : state === "down" || state === "degraded" ? state : void 0;
    if (issue2) add2("service", component, "实施运维工程师", component, issue2);
  }
  return rows;
}

// engine/ledger.ts
var import_node_fs10 = require("node:fs");

// engine/trace.ts
function proofFor(t) {
  const p = t.assessment;
  return !["plan", "canceled"].includes(t.stage) && t.candidate && p?.candidate === t.candidate && p.version === t.version && (!t.testRef || p.testRef === t.testRef) && !t.externalClosure ? p : void 0;
}
function trace(t, records, now2, brief4 = false) {
  const describe2 = brief4 ? () => "" : label;
  const body = brief4 ? () => "" : deliveryText;
  const timeline = [], flow = [], runs = [];
  const slots = /* @__PURE__ */ new Map(), byRef = /* @__PURE__ */ new Map(), chats2 = ownership(t);
  let verdict2 = null, unfinished2 = 0, changes = 0, fails = 0, tester = "测试工程师", latest = null, stage = "plan";
  let repair = null;
  function add2(kind2, ts, body2) {
    return flow.push({ kind: kind2, ts, ...body2 }) - 1;
  }
  function attach3(ts, a, ref, id, partial2 = false) {
    const role2 = a.role, chat = valid(id) ? id : null;
    if (chat) chats2.set(chat, role2);
    const task = stage === "test" && role2 === tester ? repair ? "复验" : "测试" : stage === "fix" && repair?.owner === role2 ? "修复" : stage === "diagnose" ? "定位" : stage === "build" ? "实施" : "协作任务";
    const idx = add2("send", ts, {
      role: brief4 ? role2 : text2(role2, 26),
      chat,
      task,
      note: body(a.note),
      partial: partial2
    });
    if (repair && ["修复", "复验"].includes(task)) flow[idx].cause = repair.index;
    Object.assign(a, { ref, chat, sent: ts, idx });
    byRef.set(ref, a);
  }
  for (const [ts, x] of records) {
    const { op, job, ref } = x;
    let name = OPS2[op], role2 = "", note = "", info = "";
    const a = slots.get(job);
    if (op === "unqueue" && !a?.ref) slots.delete(job);
    if (op === "reserve") {
      role2 = x.role || "";
      if (a) {
        if (!a.ref && x.note) a.note = x.note;
        continue;
      }
      slots.set(job, { role: role2, at: ts, note: x.note });
      name = "申请派工";
    }
    if (op === "attach") {
      if (!a || a.ref || !ref || byRef.has(ref)) continue;
      role2 = a.role;
      attach3(ts, a, ref, x.chat);
      info = flow.at(-1).task;
    }
    if (op === "release") {
      if (!a || (a.ref || null) !== (ref || null) || x.confirmed === false || x.chat && a.chat !== x.chat)
        continue;
      slots.delete(job);
      role2 = a.role;
      info = "未派出";
      if (ref) {
        const complete3 = x.completed === true && x.confirmed === true, explicit = x.completed === false;
        const kind2 = complete3 ? "reply" : explicit ? "stopped" : "unknown";
        name = { reply: "收到回执", stopped: "未交付", unknown: "结束执行" }[kind2];
        info = complete3 || explicit ? "" : "未记录交付结论";
        add2(kind2, ts, { send: a.idx, note: body(x.note || x.evidence) });
        runs.push({
          role: role2,
          chat: a.chat,
          start: a.sent,
          end: ts,
          seconds: secs(a.sent, ts),
          delay: secs(a.at, a.sent),
          complete: complete3
        });
        if (!complete3) unfinished2++;
        if (!explicit && stage === "test" && role2 === tester) latest = a.idx;
      }
    }
    if (op === "escalation" || op === "checkpoint") {
      if (!a || ref && a.ref !== ref) continue;
      role2 = a.role;
      if (op === "escalation" && a.ref) add2("alert", ts, { send: a.idx, note: body(x.stopReason) });
      if (op === "checkpoint") {
        if (timeline.at(-1)?.op === op && timeline.at(-1)?.role === role2) timeline.pop();
        note = describe2(x.done, 100);
      }
    }
    if (["reopen", "revise", "candidate", "integrate", "reconcile-branch"].includes(op)) {
      verdict2 = null;
      latest = null;
      if (op !== "candidate") repair = null;
    }
    if (op === "candidate") {
      stage = "test";
      tester = x.tester || "测试工程师";
    } else if (["build", "plan", "reopen", "revise"].includes(op)) stage = op === "build" ? "build" : "plan";
    if (op === "route" && repair && x.owner) {
      repair.owner = x.owner;
      stage = "fix";
    }
    if (op === "verdict") {
      verdict2 = x.result ?? null;
      info = { PASS: "通过", FAIL: "不通过", BLOCKED: "受阻" }[x.result] || "待核实";
      const index = add2("verdict", ts, {
        send: latest,
        result: verdict2,
        note: body(x.evidence || x.note)
      });
      if (verdict2 === "FAIL") {
        fails++;
        repair = { index, owner: x.owner };
        stage = repair.owner ? "fix" : "diagnose";
      } else if (verdict2 === "PASS") repair = null;
      latest = null;
    }
    if (["change", "append", "revise"].includes(op)) changes++;
    if ([
      "candidate",
      "build",
      "review",
      "checked",
      "escalation",
      "ruling",
      "blocked",
      "decision",
      "answer",
      "release",
      "verdict"
    ].includes(op))
      note = describe2(x.stopReason || x.evidence || x.note, 115);
    if (name) timeline.push({ ts, op, role: text2(role2, 26), name, info, note });
  }
  for (const j of values(t.jobs)) {
    if (!j.ref) continue;
    const ts = j.since || t.updated || now2;
    if (!byRef.has(j.ref)) attach3(ts, { role: j.role, at: ts }, j.ref, j.chat, true);
    const send2 = byRef.get(j.ref).idx;
    if (j.attention && !flow.some((e) => e.kind === "alert" && e.send === send2))
      add2("alert", j.attention.at || t.updated || now2, { send: send2, note: body(j.attention.stopReason) });
  }
  const proof2 = proofFor(t);
  if (t.stage === "plan" || t.currentPhase && t.stage === "build" || any(t.assessment) && !proof2)
    verdict2 = null;
  if (any(t.reportedFailures)) verdict2 = "FAIL";
  if (["done", "canceled"].includes(t.stage)) {
    for (const a of slots.values())
      if (a.ref) add2("unknown", t.updated || now2, { send: a.idx, note: "事项已结束，缺少对应回执。" });
  }
  const batch = t.stage === "done" && Array.isArray(t.phaseIssues) && t.phaseIssues.length ? t.phaseIssues.some((i) => i.result === "FAIL") ? "FAIL" : "BLOCKED" : null;
  const outcome2 = t.externalClosure || t.stage === "canceled" ? null : batch ?? proof2?.result ?? verdict2;
  return { roles: chats2, timeline, runs, outcome: outcome2, unfinished: unfinished2, changes, fails, flow };
}
function project2(t, h, metrics, now2, native2 = {}, brief4 = false) {
  const { roles: links, runs, flow, timeline } = h, jobs = values(t.jobs), owners = ownership(t), people = [];
  const roles = /* @__PURE__ */ new Set([LEAD, ...links.values(), ...jobs.map((j) => j.role), ...runs.map((r) => r.role)]);
  let covered = 0, tokens = 0, cached2 = 0, partial2 = false;
  if (!brief4)
    for (const role2 of roles) {
      const chats2 = [...links].filter(([, r]) => r === role2).map(([c]) => c);
      if (role2 === LEAD && !chats2.length && !t.coordinatorChat) continue;
      for (const chat of chats2.length ? chats2 : [null]) {
        const m = chat && metrics.get(chat) || {}, u = m.usage;
        if (u) {
          covered++;
          tokens += u.total;
          cached2 = cached2 != null && u.cached != null ? cached2 + u.cached : null;
          partial2 ||= u.partial;
        }
        const running = jobs.filter((j) => j.role === role2 && (j.chat ?? null) === chat && j.ref);
        const completed = runs.filter((r) => r.role === role2 && r.chat === chat);
        people.push({
          role: text2(role2, 26),
          chat,
          openable: !!chat && (ROLES.has(role2) || customBinding(t, role2)) && owners.get(chat) === role2 && !t.coordinatorHistory?.includes(chat),
          state: running.some((j) => any(j.attention)) ? "待核实" : running.length ? "在途" : m.state || "历史派工",
          retired: !customBinding(t, role2) && !ROLES.has(role2) && role2 !== "Worker",
          usage: u ?? null,
          activity: m.activity ?? null,
          gap: u ? "" : m.gap || (chat ? "无法读取 Orca 会话记录" : "未关联会话"),
          attempts: completed.length + running.length,
          seconds: completed.reduce((s, r) => s + (r.seconds || 0), 0),
          current: !!running.length,
          at: running.find((j) => j.since)?.since ?? null
        });
      }
    }
  const closed = ["done", "canceled"].includes(t.stage), waits2 = [...values(t.slotWait), ...values(t.accountWait)];
  const proof2 = proofFor(t), issues = jobs.filter((j) => any(j.attention)).map((j) => text2(j.role) + " · " + text2(j.attention.stopReason || "执行异常"));
  for (const e of values(t.checkStop)) issues.push(text2(e.role) + " · 待核实中断现场");
  if (t.recoveryLimit) issues.push("已达接管上限，待负责人核实");
  if (any(t.handoffs)) issues.push("中断已核实，待接管");
  const cases = (brief4 ? [] : t.criteria || []).map((k) => ({
    title: label(k, 80),
    needs: t.checks?.[k] || [],
    observed: Object.fromEntries(entries(proof2?.observations?.[k]).map(([key9, v]) => [key9, label(v, 100)])),
    status: proof2?.failed?.includes(k) ? "FAIL" : proof2?.passed?.includes(k) ? "PASS" : ""
  }));
  const resources = {};
  for (const j of jobs)
    for (const r of j.resources || []) {
      const key9 = r.split(":")[0];
      if (["file", "service", "service-read", "account", "data", "build"].includes(key9))
        resources[key9] = (resources[key9] || 0) + 1;
    }
  const joint3 = /* @__PURE__ */ new Map();
  function area(k, v) {
    joint3.set(k, /* @__PURE__ */ new Set([...joint3.get(k) || [], ...v]));
  }
  if (t.smallBatch) {
    for (const [ac, areas] of entries(t.touches)) for (const k of areas) area(k, [ac]);
    for (const [path2, items] of entries(t.sourceImpact))
      if (items.length > 1) area("共同文件 · " + path2.split("/").at(-1), items);
  }
  const reasons4 = [...[...joint3].filter(([, v]) => v.size > 1).map(([k]) => k), ...t.jointReasons || []];
  const active2 = jobs.filter((j) => j.ref).length;
  return {
    item: t.item,
    title: title(t.title),
    project: label(t.project),
    stage: t.stage,
    externalClosure: !!t.externalClosure,
    created: t.created ?? null,
    flow,
    coordinator: t.coordinatorChat ?? null,
    phase: t.externalClosure ? "已结束·未验收" : STAGES[t.stage] || "原生事项",
    priority: t.priority || "",
    version: t.version ?? null,
    updated: [t.updated || "", timeline.at(-1)?.ts || ""].sort()[1],
    elapsed: secs(t.created, closed ? t.updated : now2),
    closed,
    mode: t.verification?.label || (t.mode === "report" ? "仅报告" : ""),
    route: t.strategy?.label ?? null,
    size: t.review?.size ?? null,
    resources,
    candidate: any(t.candidate),
    wait: waits2.length + Number(any(t.workspaceWait)),
    attention: !!issues.length,
    issues,
    approval: label(t.approval?.summary),
    next: label(t.next, 140),
    verdict: h.outcome,
    execution: issues.length ? "待核实" : active2 ? "在途" : jobs.length ? "待派工" : closed ? "已结束" : "无在途岗位",
    tickets: t.nextBatch?.length || 0,
    rounds: t.rounds || 0,
    batch: t.batches?.length || 0,
    attempts: flow.filter((e) => e.kind === "send").length,
    fails: h.fails,
    waitingRoles: waits2.map((w) => text2(w.role)),
    unfinished: h.unfinished,
    events: timeline.length,
    changes: h.changes,
    roles: people,
    history: timeline.slice(-75).reverse(),
    cases: cases.slice(0, 50),
    caseCount: cases.length,
    joint: Object.fromEntries([
      ...reasons4.map((k) => [label(k), ""]),
      ...entries(proof2?.jointEvidence).map(([k, v]) => [label(k), label(v)])
    ]),
    evidence: proof2 || !any(t.assessment) && h.outcome ? label(t.evidence, 170) : "",
    tokens: covered ? tokens : null,
    cached: covered ? cached2 : null,
    covered,
    partial: partial2,
    known: links.size,
    unlinked: runs.filter((r) => !r.chat).length,
    dispatchSeconds: runs.reduce((s, r) => s + (r.delay || 0), 0),
    active: active2,
    native: native2.status ?? null,
    synced: t.rev === t.synced
  };
}

// engine/usage.ts
var import_node_fs9 = require("node:fs");
var import_node_path11 = require("node:path");
var import_node_os3 = require("node:os");
var import_node_zlib = require("node:zlib");
function saveCache(path2, data) {
  try {
    (0, import_node_fs9.mkdirSync)((0, import_node_path11.dirname)(path2), { recursive: true });
    writeFileAtomic(path2, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
var number2 = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
function* reverseLines(path2) {
  const fd = (0, import_node_fs9.openSync)(path2, "r");
  try {
    let end = (0, import_node_fs9.statSync)(path2).size, tail = Buffer.alloc(0);
    while (end > 0) {
      const size = Math.min(end, 65536);
      end -= size;
      const chunk = Buffer.alloc(size);
      if ((0, import_node_fs9.readSync)(fd, chunk, 0, size, end) !== size) return;
      let finish2 = chunk.length;
      for (let i = chunk.length - 1; i >= 0; i--)
        if (chunk[i] === 10) {
          if (tail.length || chunk.subarray(i + 1, finish2).includes('"token_count"'))
            yield Buffer.concat([chunk.subarray(i + 1, finish2), tail]);
          finish2 = i;
          tail = Buffer.alloc(0);
        }
      tail = Buffer.concat([chunk.subarray(0, finish2), tail]);
    }
    yield tail;
  } finally {
    (0, import_node_fs9.closeSync)(fd);
  }
}
function breakdown(root, file, key9, folder) {
  if (!file) return {};
  try {
    const path2 = (0, import_node_fs9.realpathSync)(file.replace(/^\\\\\?\\/, ""));
    if (!(0, import_node_path11.basename)(path2).endsWith("-" + key9 + ".jsonl") || !["sessions", "archived_sessions"].some((d) => {
      const name = (0, import_node_path11.relative)((0, import_node_path11.join)((0, import_node_fs9.realpathSync)(root), d), path2);
      return !!name && !(0, import_node_path11.isAbsolute)(name) && !name.startsWith("..");
    }))
      return {};
    const st = (0, import_node_fs9.statSync)(path2, { bigint: true }), stamp = st.size + ":" + st.mtimeNs;
    const cache = (0, import_node_path11.join)(folder, "logs", digest(path2 + "\0" + key9) + ".json");
    const old = jsonFile(cache);
    if (old.stamp === stamp && old.counts) return old.counts;
    for (const line of reverseLines(path2)) {
      if (!line.includes('"token_count"')) continue;
      try {
        const { type, payload: payload2 } = JSON.parse(line.toString());
        if (type !== "event_msg" || payload2?.type !== "token_count") continue;
        const v = payload2.info.total_token_usage;
        const counts = {
          total: number2(v.total_tokens),
          inputs: number2(v.input_tokens),
          cached: number2(v.cached_input_tokens),
          outputs: number2(v.output_tokens),
          reasoning: number2(v.reasoning_output_tokens)
        };
        if (!counts.total) continue;
        saveCache(cache, { stamp, counts });
        return counts;
      } catch {
      }
    }
  } catch {
  }
  return {};
}
function provider(home2, keys, folder) {
  const result3 = /* @__PURE__ */ new Map();
  if (!keys.length) return result3;
  const roots = /* @__PURE__ */ new Set();
  try {
    for (const r of (0, import_node_fs9.readdirSync)(home2)) if (r.startsWith(".codex")) roots.add((0, import_node_path11.join)(home2, r));
  } catch {
  }
  const extras = jsonFile((0, import_node_path11.join)(home2, ".orca-rd", "podweft-usage.json")).roots;
  if (Array.isArray(extras)) {
    for (const p of extras) if (typeof p === "string" && (0, import_node_path11.isAbsolute)(p) && !/^[/\\]{2}/.test(p)) roots.add(p);
  }
  if (home2 === (0, import_node_os3.homedir)() && process.env.CODEX_HOME) roots.add(process.env.CODEX_HOME);
  for (const root of roots) {
    let names3;
    try {
      names3 = (0, import_node_fs9.readdirSync)(root).filter((n) => /^state_.*\.sqlite$/.test(n));
    } catch {
      continue;
    }
    for (const name of names3)
      try {
        const rows = withDb((0, import_node_path11.join)(root, name), (db) => {
          const column = db.columns("threads").has("rollout_path") ? "rollout_path" : "NULL";
          const rows2 = [];
          for (let i = 0; i < keys.length; i += 500) {
            const part2 = keys.slice(i, i + 500);
            rows2.push(
              ...db.all(
                "SELECT id,tokens_used," + column + " AS path FROM threads WHERE id IN (" + part2.map(() => "?").join(",") + ")",
                ...part2
              )
            );
          }
          return rows2;
        });
        for (const r of rows) {
          const total = number2(r.tokens_used) || 0;
          let row = breakdown(root, r.path, r.id, folder);
          if (total > (row.total || 0)) row = { total };
          if (!row.total) continue;
          row.source = total === row.total ? "Codex 索引" : "Codex 用量日志";
          const old = result3.get(r.id);
          if (!old || row.total > old.total || row.total === old.total && Object.keys(row).length > Object.keys(old).length)
            result3.set(r.id, row);
        }
      } catch {
      }
  }
  return result3;
}
function executionWindows(db, chat) {
  const rows = db.turns(chat);
  const windows2 = [];
  for (const [i, { start: start3, finish: finish2, state }] of rows.entries()) {
    if (!Number.isSafeInteger(start3) || start3 <= 0) continue;
    if (Number.isSafeInteger(finish2) && finish2 >= start3) windows2.push([start3, finish2]);
    else if (state === "running" && i === rows.length - 1) windows2.push([start3, null]);
  }
  return { windows: windows2, incomplete: windows2.length !== rows.length };
}
function activity(db, chat) {
  const signals = new CallSignals();
  const seen = /* @__PURE__ */ new Set();
  let failed2 = 0, reads = 0, repeat = 0;
  const stats = db.stats(chat);
  if (!stats?.n) return;
  for (const { name, state, code, raw, hash, bytes, ms } of db.tools(chat)) {
    if (state === "failed" || Number.isInteger(code) && code !== 0) failed2++;
    let command2 = typeof raw === "string" ? raw : "";
    try {
      command2 = JSON.parse(command2)?.command || "";
    } catch {
    }
    signals.record({
      name,
      command: command2,
      code: typeof code === "number" ? code : null,
      state: typeof state === "string" ? state : null,
      ms: typeof ms === "number" ? ms : null,
      bytes: typeof bytes === "number" ? bytes : null,
      digest: typeof hash === "string" ? hash : null
    });
    if (typeof raw !== "string") continue;
    if (name !== "read" && !(name === "shell" && typeof command2 === "string" && /(?:^|[\s;|"'])(Get-Content|cat|type|more|head|tail|sed\s+-n)\s/i.test(command2)))
      continue;
    reads++;
    const key9 = digest(raw);
    if (seen.has(key9)) repeat++;
    seen.add(key9);
  }
  return {
    tools: stats.tools,
    turns: stats.turns,
    peak: number2(stats.peak),
    failed: failed2,
    reads,
    repeat,
    signals: signals.counts()
  };
}
function add(m, k, v) {
  if (!m.has(k)) m.set(k, /* @__PURE__ */ new Set());
  m.get(k).add(v);
}
var stampPart = (v) => v == null ? "None" : "'" + v + "'";
function frozenKey(item, range, chat) {
  return digest("(" + item + ", (" + range.map(stampPart).join(", ") + "), '" + chat + "')");
}
function usage(p, links, closed, focus2) {
  const stats = /* @__PURE__ */ new Map(), ids = /* @__PURE__ */ new Map(), owners = /* @__PURE__ */ new Map();
  const folder = (0, import_node_path11.join)(p.base, "podweft-usage");
  const filtered = [...links].filter(([, items]) => focus2 === void 0 || items.has(focus2));
  if (!filtered.length) return { stats, at: null };
  try {
    readSessions(p.cache, (db) => {
      for (const { chat, k } of db.threads()) {
        if (!k) continue;
        add(owners, k, chat);
        if (links.has(chat)) add(ids, chat, k);
      }
      for (const [chat, items] of filtered) {
        const s = { gap: "该会话没有可读取的 Orca 运行记录" };
        if (items.size !== 1) s.gap = "同一会话关联多个需求，暂不归属";
        else {
          if (db.features.activity) {
            s.activity = activity(db, chat);
            if (focus2 !== void 0) s.execution = executionWindows(db, chat);
            if (s.activity) s.gap = "已有活动记录，缺少 Codex 线程关联";
          }
          if (ids.has(chat)) s.gap = "已关联线程，Orca 用量缓存不可用";
        }
        if (db.features.settlement) {
          const r = db.lastTurn(chat);
          if (r)
            s.state = { success: "上一轮已结束", failure: "上一轮失败", cancellation: "上一轮已取消" }[r.outcome] || (["running", "active"].includes(r.state) ? "执行中" : "已关联");
        }
        stats.set(chat, s);
      }
    });
  } catch {
    stats.clear();
    ids.clear();
    owners.clear();
  }
  const now2 = iso(), byHash = new Map([...owners].map(([k, v]) => [digest(k), v]));
  const wanted = /* @__PURE__ */ new Map(), frozen = /* @__PURE__ */ new Map(), paths = /* @__PURE__ */ new Map();
  for (const [chat, items] of filtered) {
    if (items.size !== 1) continue;
    const [item] = items, keys = [...ids.get(chat) || []];
    const range = closed.get(item);
    if (range) {
      const path2 = (0, import_node_path11.join)(folder, "closed", frozenKey(item, range, chat) + ".json");
      paths.set(chat, path2);
      const old = jsonFile(path2);
      if (old.version === 2 && old.usage && Array.isArray(old.keys) && old.keys.length && old.keys.every((h) => {
        const s = byHash.get(h);
        return !s || s.size === 1 && s.has(chat);
      })) {
        frozen.set(chat, old);
        if (!keys.length || keys.length === old.keys.length && keys.every((k) => old.keys.includes(digest(k))) && focus2 === void 0 && !old.usage.partial && old.usage.inputs != null)
          continue;
      }
    }
    if (keys.length) wanted.set(chat, keys);
  }
  const unique = new Set([...wanted.values()].flat().filter((k) => owners.get(k)?.size === 1));
  const indexed = provider(p.home, [...unique], folder), cache = /* @__PURE__ */ new Map();
  if (unique.size)
    try {
      const raw = (0, import_node_fs9.readFileSync)((0, import_node_path11.join)(p.cache, "orca-codex-usage.json"));
      for (const r of JSON.parse((raw[0] === 31 && raw[1] === 139 ? (0, import_node_zlib.gunzipSync)(raw) : raw).toString()).sessions)
        if (unique.has(r.sessionId)) cache.set(r.sessionId, r);
    } catch {
    }
  for (const [chat, keys] of wanted) {
    const rows = [], s = stats.get(chat);
    for (const key9 of keys) {
      if (!unique.has(key9)) continue;
      const v = cache.get(key9) || {};
      const fallback = {
        total: number2(v.totalTokens),
        cached: number2(v.totalCachedInputTokens),
        inputs: number2(v.totalInputTokens),
        outputs: number2(v.totalOutputTokens),
        reasoning: number2(v.totalReasoningOutputTokens),
        source: "Orca 缓存"
      };
      let row = indexed.get(key9) || fallback;
      if ((fallback.total || 0) > (row.total || 0)) row = fallback;
      if (!row.total) continue;
      if (row.total === fallback.total) for (const k in fallback) row[k] ??= fallback[k];
      rows.push(row);
    }
    if (!rows.length) {
      s.gap = keys.some((k) => !unique.has(k)) ? "线程跨会话复用，无法单独归属" : "已有线程关联，本地用量来源未收录这个线程";
      continue;
    }
    const u = {
      partial: rows.length !== keys.length,
      sources: [...new Set(rows.map((r) => r.source))].sort()
    };
    for (const k of ["total", "inputs", "outputs", "cached", "reasoning"])
      u[k] = rows.every((r) => r[k] != null) ? rows.reduce((n, r) => n + r[k], 0) : null;
    s.usage = u;
    const path2 = paths.get(chat);
    if (path2) {
      const old = frozen.get(chat);
      if (old && old.usage.total > u.total) continue;
      if (old && Object.keys(u).every((k) => JSON.stringify(old.usage[k]) === JSON.stringify(u[k])) && JSON.stringify(old.activity) === JSON.stringify(s.activity))
        continue;
      const record8 = {
        version: 2,
        keys: keys.map(digest).sort(),
        usage: u,
        activity: s.activity ?? null,
        at: now2
      };
      if (saveCache(path2, record8)) frozen.set(chat, record8);
      else frozen.delete(chat);
    }
  }
  for (const [chat, r] of frozen) {
    const live = stats.get(chat);
    const activity2 = live?.activity && (!r.activity || live.activity.tools >= r.activity.tools) ? live.activity : r.activity;
    stats.set(chat, { ...live, usage: { ...r.usage, snapshot: r.at }, activity: activity2 });
  }
  return { stats, at: [...stats.values()].some((s) => s.usage) ? now2 : null };
}

// engine/ledger.ts
function progression(tickets3, events2, summaries, n) {
  const current4 = tickets3.get(n), pid = current4.projectId;
  const team2 = new Map([...tickets3].filter(([k, t]) => t.projectId === pid && (pid || k === n)));
  const byNative = new Map(
    [...team2].map(([id, t]) => [JSON.stringify([nativeOwner(t), nativeNumber(t)]), id])
  );
  const versions2 = /* @__PURE__ */ new Map(), parents = /* @__PURE__ */ new Map(), children = /* @__PURE__ */ new Map();
  for (const id of team2.keys()) {
    versions2.set(id, /* @__PURE__ */ new Map());
    parents.set(id, /* @__PURE__ */ new Set());
    children.set(id, /* @__PURE__ */ new Set());
  }
  function connect(id, k) {
    if (team2.has(k) && k < id) {
      parents.get(id).add(k);
      children.get(k).add(id);
    }
  }
  for (const r of summaries) {
    if (!team2.has(r.item) || r.projectId !== pid) continue;
    versions2.get(r.item).set(r.version, r);
    for (const k of r.related || []) connect(r.item, k);
  }
  for (const [id, t] of team2) {
    if (t.relatedItem) connect(id, t.relatedItem);
    for (const s of [t.title, ...values(t.strategy?.materials)])
      for (const m of String(s).matchAll(/(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)/g)) {
        const original = byNative.get(JSON.stringify([nativeOwner(t), +m[1]]));
        if (original !== void 0) connect(id, original);
      }
    const rows = versions2.get(id);
    for (const [at2, x] of events2.get(id) || []) {
      const v = x.version || 1;
      if (rows.has(v)) continue;
      if (x.op === "verdict" && x.result === "PASS") rows.set(v, { result: "PASS", summary: x.evidence, at: at2 });
      else if (x.op === "cancel" || x.externalClosure)
        rows.set(v, { result: x.op === "cancel" ? "CANCELED" : "UNVERIFIED", summary: x.note, at: at2 });
    }
  }
  function info(id, relation) {
    const t = team2.get(id);
    return {
      item: id,
      relation,
      title: label(t.title, 115),
      versions: versions2.get(id).size,
      at: t.created || t.updated
    };
  }
  function walk(edges, kind2) {
    const found = /* @__PURE__ */ new Set(), stack = [n];
    while (stack.length)
      for (const k of edges.get(stack.pop()))
        if (!found.has(k)) {
          found.add(k);
          stack.push(k);
        }
    return [...found].sort((a, b) => a - b).map((k) => info(k, kind2));
  }
  const reasons4 = /* @__PURE__ */ new Map();
  for (const [, x] of events2.get(n) || [])
    if (["reopen", "revise", "change", "answer"].includes(x.op) && x.version)
      reasons4.set(x.version + 1, label(x.impact || x.note || x.summary, 180));
  const details = versions2.get(n), latest = current4.version || 1;
  const history = [.../* @__PURE__ */ new Set([...details.keys(), ...reasons4.keys(), latest])].filter((v) => v <= latest).sort((a, b) => b - a).map((version2) => {
    const d = details.get(version2) || {}, row = {
      version: version2,
      at: d.at ?? null,
      result: d.result ?? null,
      reason: reasons4.get(version2) ?? null,
      design: d.verification === "design",
      current: version2 === current4.version
    };
    for (const k of [
      "summary",
      "decisions",
      "implementation",
      "risks",
      "nextSteps",
      "module",
      "environment"
    ])
      if (d[k]) {
        let v = String(d[k]);
        if (d.candidate?.length >= 5) v = v.replaceAll(d.candidate, "");
        row[k] = label(v.replace(/（SHA256 [a-fA-F0-9…. ]+）|^候选\s*=\s*/g, ""), 470);
      }
    for (const k of ["files", "scope", "conditions"])
      row[k] = (d[k] || []).map((v) => label(v, 180)).filter(Boolean);
    return row;
  });
  return {
    links: [...walk(parents, "前序"), info(n, "本事项"), ...walk(children, "后续")],
    versions: history
  };
}
function activeSpan(chats2, stats, created, until, live) {
  const floor = created ? Date.parse(created) : NaN;
  const limit = Date.parse(until);
  const spans = [];
  let partial2 = false;
  for (const chat of chats2) {
    const data = stats.get(chat)?.execution;
    if (!data?.windows.length || data.incomplete) partial2 = true;
    for (const [a, b] of data?.windows ?? []) {
      if (b == null && !live) {
        partial2 = true;
        continue;
      }
      const start3 = Math.max(a, floor), end = Math.min(b ?? limit, limit);
      if (start3 < end) spans.push([start3, end]);
    }
  }
  let right = -Infinity, ms = 0;
  for (const [start3, end] of spans.sort((a, b) => a[0] - b[0])) {
    ms += Math.max(0, end - Math.max(start3, right));
    right = Math.max(right, end);
  }
  return { seconds: spans.length ? Math.round(ms / 1e3) : null, partial: partial2 };
}
function reflect(p, cards, owner2, versions2, tickets3) {
  if (!cards.length) return;
  try {
    const cache = /* @__PURE__ */ new Map();
    for (const c of cards) {
      const ticket2 = tickets3.get(c.item);
      const lead = nativeOwner(ticket2) ?? owner2;
      if (!lead || !versions2.has(c.item)) continue;
      if (!cache.has(lead)) cache.set(lead, nativeStates(p.cache, lead));
      const v = versions2.get(c.item), r = cache.get(lead)?.get(nativeNumber(ticket2));
      if (v == null || !r || r.version < v) continue;
      const status4 = itemStatus(String(r.status));
      const terminal = ["done", "canceled"].includes(status4);
      const reopen3 = r.version > v && c.closed && ["in-progress", "planned", "needs-you", "waiting"].includes(status4);
      c.native = status4;
      if (!c.closed && ["needs-you", "paused", "waiting"].includes(status4)) {
        c.stage = NATIVE[status4];
        c.phase = STAGES[c.stage];
        c.execution = c.phase;
        c.attention = true;
        if (!c.approval && status4 !== "waiting") c.next = "";
        continue;
      }
      if (!terminal && !reopen3) continue;
      const unrecorded = terminal && !["done", "canceled"].includes(c.stage);
      c.stage = terminal ? status4 : NATIVE[status4] || "native";
      if (status4 === "canceled" || reopen3 || unrecorded) c.verdict = null;
      if (unrecorded || reopen3) c.externalClosure = unrecorded;
      if (c.phase !== "已结束·未验收" || !terminal)
        c.phase = unrecorded ? "已结束·未验收" : STAGES[c.stage] || "进行中";
      c.closed = terminal;
      c.next = "";
      c.execution = c.phase;
      const stamp = terminal ? r.ended || r.updated_at : r.updated_at;
      if (typeof stamp === "number" && stamp > 0 && stamp < 2534023008e5) {
        c.updated = iso(stamp);
        c.elapsed = secs(c.created || void 0, terminal ? c.updated : iso());
      }
    }
  } catch {
  }
}
var listFields = "item title project stage phase active closed attention created updated attempts elapsed execution next verdict rounds wait approval externalClosure".split(
  " "
);
function readCards(p, op, item, capture, onDispatch) {
  if (!(0, import_node_fs10.existsSync)(p.db)) return op === "list" ? { cards: [], missing: true } : null;
  const readAt = Date.now(), now2 = iso(readAt), single = op === "run", brief4 = op === "list", tickets3 = /* @__PURE__ */ new Map(), versions2 = /* @__PURE__ */ new Map(), native2 = /* @__PURE__ */ new Map(), events2 = /* @__PURE__ */ new Map();
  const filter = single ? " WHERE id=?" : "", params = single ? [item] : [];
  const { owner: owner2, summaries } = withDb(p.db, (db) => {
    for (const r of db.all("SELECT id,data FROM tickets" + filter, ...params))
      tickets3.set(r.id, JSON.parse(r.data));
    const nativeTable = db.has("native");
    const column = nativeTable && db.all("PRAGMA table_info(native)").some((r) => r.name === "version") ? "version" : "NULL";
    if (nativeTable)
      for (const r of db.all("SELECT id,data," + column + " version FROM native" + filter, ...params)) {
        const d = JSON.parse(r.data);
        native2.set(r.id, d);
        versions2.set(r.id, r.version);
        if (!tickets3.has(r.id))
          tickets3.set(r.id, {
            item: r.id,
            nativeNumber: d.nativeNumber,
            nativeOwner: d.nativeOwner,
            stage: NATIVE[d.status] || "native",
            title: d.title,
            updated: d.updated,
            project: "仅原生记录"
          });
      }
    for (const r of db.all(
      "SELECT item,ts,data FROM events" + (single ? " WHERE item=?" : "") + " ORDER BY rowid",
      ...params
    )) {
      if (!tickets3.has(r.item)) continue;
      if (!events2.has(r.item)) events2.set(r.item, []);
      events2.get(r.item).push([r.ts, JSON.parse(r.data)]);
    }
    const hasConfig = db.has("config");
    return {
      owner: hasConfig && db.one("SELECT data FROM config WHERE name='bot'")?.data,
      summaries: op === "detail" && hasConfig ? db.all("SELECT data FROM config WHERE name LIKE 'delivery:%'").map((r) => JSON.parse(r.data)) : []
    };
  });
  const links = /* @__PURE__ */ new Map(), closed = /* @__PURE__ */ new Map(), traces = /* @__PURE__ */ new Map();
  for (const [id, t2] of tickets3) {
    const h = trace(t2, events2.get(id) || [], now2, brief4 || item != null && item !== id);
    traces.set(id, h);
    for (const c of h.roles.keys()) {
      if (!links.has(c)) links.set(c, /* @__PURE__ */ new Set());
      links.get(c).add(id);
    }
    if (t2.stage === "done" || t2.stage === "canceled") closed.set(id, [t2.created, t2.updated]);
  }
  const details = op === "detail" && item != null && tickets3.has(item) ? phaseActivity(p, tickets3.get(item), events2.get(item) ?? [], traces.get(item).roles, links) : void 0;
  if (details && item != null)
    for (const [chat, role2] of details.extra) {
      links.set(chat, /* @__PURE__ */ new Set([item]));
      traces.get(item).roles.set(chat, role2);
    }
  const { stats, at: at2 } = brief4 || single ? { stats: /* @__PURE__ */ new Map(), at: null } : usage(p, links, closed, item);
  if (op === "snapshot") return { covered: [...stats.values()].filter((s) => s.usage).length };
  const cards = [];
  for (const [id, t2] of tickets3)
    if (item == null || item === id)
      cards.push(project2(t2, traces.get(id), stats, now2, native2.get(id), brief4));
  reflect(p, cards, owner2, versions2, tickets3);
  if (onDispatch)
    for (const c of cards) {
      let next2;
      if (!c.closed)
        for (const job of Object.values(tickets3.get(c.item)?.jobs ?? {})) {
          const until = dispatchDeadline(job, readAt);
          if (until !== void 0 && (next2 === void 0 || until < next2)) next2 = until;
        }
      onDispatch(c.item, next2);
    }
  if (brief4) {
    cards.sort(
      (a, b) => Number(a.closed) - Number(b.closed) || String(b.updated || "").localeCompare(a.updated || "")
    );
    return {
      cards: cards.map((c) => {
        const raw = tickets3.get(c.item);
        return {
          ...Object.fromEntries(listFields.map((k) => [k, c[k]])),
          ...!c.closed && (recoveryTargets(raw, c, native2.get(c.item), readAt).length || ["blocked", "decision"].includes(raw.codeReview?.status)) ? { attention: true } : {},
          ...raw.nativeNumber ? { nativeNumber: raw.nativeNumber } : {},
          ...raw.teamScope ? { team: raw.teamScope.team, ...raw.teamScope.teamId ? { teamId: raw.teamScope.teamId } : {} } : {},
          authority: authorityView(raw.authority, !c.closed && !!raw.version),
          ...raw.version ? { version: raw.version } : {}
        };
      }),
      asOf: now2
    };
  }
  if (!cards.length) return null;
  const card2 = cards[0];
  const t = tickets3.get(card2.item);
  Object.assign(
    card2,
    {
      ...t.nativeNumber ? { nativeNumber: t.nativeNumber } : {},
      ...t.teamScope ? { team: t.teamScope.team, ...t.teamScope.teamId ? { teamId: t.teamScope.teamId } : {} } : {},
      authority: authorityView(t.authority, !card2.closed && !!t.version)
    },
    decisionReport(
      card2.closed && t.stage === "decision" ? { ...t, stage: card2.stage } : t,
      events2.get(card2.item) ?? [],
      now2
    )
  );
  const targets = recoveryTargets(t, card2, native2.get(card2.item), readAt);
  capture?.(targets);
  const recovery = targets.map((target2) => target2.view);
  if (recovery.length) Object.assign(card2, { recovery });
  const has = (code) => recovery.some((row) => row.code === code);
  const pending5 = has("pending") ? pendingNotice(t) : void 0;
  const held = recovery.some(
    (row) => ["paused", "planned", "approval", "ruling", "blocked", "limit", "stopped"].includes(row.code)
  );
  const status4 = card2.closed ? [] : health(t, readAt).filter(
    (row) => ["registered", "reviewed"].includes(row.code) || row.code === "dispatching" && !held || has(row.code)
  );
  if (status4.length) Object.assign(card2, { health: status4 });
  if (pending5) {
    const { action: action2, job, role: role2 } = pending5;
    Object.assign(card2, { pendingNotice: { action: action2, job, role: role2 } });
  }
  if (t.codeReview) {
    const grant = withDb(
      p.db,
      (db) => db.one("SELECT data FROM config WHERE name=?", "podweft:publication:" + t.item)?.data
    );
    Object.assign(card2, { audit: auditSummary(t, grant ? JSON.parse(grant) : void 0) });
  }
  const flow = workflowNext(t.workflow);
  if (flow)
    Object.assign(card2, {
      workflow: {
        mode: flow.mode,
        scope: flow.scope,
        skipped: flow.skipped,
        team: flow.team,
        name: flow.name,
        revision: flow.revision,
        step: flow.step,
        ...flow.failure ? { failure: flow.failure } : {}
      }
    });
  if (single) return card2;
  return {
    ...card2,
    ...efficiencyScope(card2, stats, details, now2, activeSpan),
    pendingCleanupVersions: Object.entries(t.qaCleanup ?? {}).filter(([, s]) => s === "pending").map(([v]) => Number(v)).filter(Number.isSafeInteger),
    usageAt: at2,
    evolution: progression(tickets3, events2, summaries, item),
    ...details ? { phaseActivity: details.phases, phasePartial: details.partial, directChats: details.extra.size } : {}
  };
}

// scheduler/summary-report.ts
function compact2(scope2) {
  const roles = /* @__PURE__ */ new Map();
  const linked2 = scope2.roles.filter((r) => typeof r.role === "string");
  for (const r of linked2) {
    const list = roles.get(r.role) ?? [];
    list.push(r);
    roles.set(r.role, list);
  }
  const sum = (rows, value) => {
    const known = rows.map(value).filter((n) => typeof n === "number" && Number.isFinite(n));
    return known.length ? known.reduce((s, n) => s + n, 0) : null;
  };
  const group = (rows) => ({
    calls: sum(rows, (r) => r.activity?.tools),
    nonzeroOrFailed: sum(rows, (r) => r.activity?.failed),
    tokens: sum(rows, (r) => r.usage?.total),
    cachedInput: sum(rows, (r) => r.usage?.cached),
    output: sum(rows, (r) => r.usage?.outputs),
    coverage: rows.filter((r) => r.usage).length,
    chats: rows.length
  });
  return {
    attempts: scope2.attempts,
    directCount: scope2.directCount,
    replies: scope2.replies,
    nativeReplies: scope2.nativeReplies,
    activeSeconds: scope2.timing?.seconds ?? null,
    wallSeconds: scope2.wallSeconds,
    otherSeconds: scope2.otherSeconds,
    partial: !!(scope2.partial || scope2.timing?.partial || scope2.unlinked),
    ...group(linked2),
    unlinked: scope2.unlinked,
    cost: null,
    roles: Object.fromEntries(
      [...roles].map(([role2, rows]) => [
        role2,
        {
          ...group(rows),
          signals: summarizeSignals(rows),
          ...role2 === LEAD ? { coordinationSeconds: sum(rows, (r) => r.coordination?.seconds) } : {
            assignments: sum(rows, (r) => r.attempts),
            finishedSeconds: sum(rows, (r) => r.measured ? r.seconds : null)
          }
        }
      ])
    )
  };
}
function readDetail(sandbox, item) {
  const paths = locations(sandbox ? (0, import_node_path12.dirname)(String(sandbox)) : (0, import_node_os4.homedir)());
  if (sandbox) {
    paths.base = String(sandbox);
    paths.db = (0, import_node_path12.join)(paths.base, "state.sqlite");
    paths.cache = (0, import_node_path12.join)(paths.home, "Orca");
  } else paths.cache = orcaProfile();
  const detail = readCards(paths, "detail", item);
  if (!detail || !("phaseGroups" in detail)) throw new ValueError("未找到原事项");
  return detail;
}
function finalMetrics(sandbox, item, version2) {
  try {
    const detail = readDetail(sandbox, item);
    const group = detail.phaseGroups.at(-1);
    const phases = detail.phaseActivity;
    if (!group || !phases || phases[group.indexes.at(-1) ?? -1]?.version !== version2) return;
    const data = compact2(group);
    return {
      scope: group.label,
      calls: data.calls,
      byRole: Object.fromEntries(Object.entries(data.roles).map(([role2, value]) => [role2, value.calls])),
      tokens: data.tokens,
      cachedInput: data.cachedInput,
      output: data.output,
      coverage: data.coverage,
      chats: data.chats,
      partial: data.partial || !!detail.phasePartial,
      activity: group.indexes.map((i) => ({ label: phases[i].label, calls: phases[i].calls }))
    };
  } catch {
    return;
  }
}
function summaryReport(sandbox, item, phase) {
  const detail = readDetail(sandbox, item);
  const matches2 = detail.phaseGroups.filter((g) => g.label === phase);
  if (phase) ensure(matches2.length === 1, "阶段不存在或有重名，请核实原事项阶段");
  const scope2 = matches2[0] ?? detail;
  const activity2 = matches2[0]?.indexes.map((i) => detail.phaseActivity?.[i]);
  return {
    item,
    scope: phase ?? "all",
    stage: detail.stage,
    totals: compact2(scope2),
    ...phase ? { activity: activity2 } : {
      verdict: detail.verdict,
      stages: detail.phaseGroups.map((g) => ({
        label: g.label,
        calls: compact2(g).calls,
        attempts: g.attempts,
        activeSeconds: g.timing.seconds,
        tokens: g.tokens,
        partial: g.partial
      }))
    },
    pendingCleanupVersions: detail.pendingCleanupVersions.filter(
      (v) => !activity2 || activity2.some((r) => r?.version === v)
    ),
    ...detail.phasePartial ? { phasePartial: true } : {},
    note: "耗时为秒。活跃时间合并并行区间，otherSeconds 含等待和未观测时段，派工耗时含等待。缺项为 null，跨阶段会话不分摊 Token 和诊断。checks 仅指最后一次逐项回执，裁决看 result。非零退出含预期失败，费用不估算。" + (scope2.directCount ? "原生直派回复不等于验收。" : "")
  };
}

// scheduler/actions.ts
var import_node_crypto8 = require("node:crypto");

// scheduler/actions-dispatch.ts
var import_node_fs11 = require("node:fs");
var import_node_path13 = require("node:path");
function checkDispatch(home2, t, x) {
  const { role: role2, job, note } = x;
  if (!role2 || !SPECIALISTS.has(role2) && !customBinding(t, role2))
    throw new ValueError("请用在用岗位", "role_invalid");
  ensure(
    !(role2 === QA && ["build", "fix"].includes(t.stage) && !t.verification),
    "独立测试先 verify 确定候选再 dispatch，未发送",
    "candidate_required"
  );
  ensure(
    typeof note !== "string" || [...note].length <= 1e3,
    "派工说明超过 1000 字，删去 context 已有的用例、环境和工具模板；只传目标与边界",
    "note_too_long"
  );
  const active2 = Object.entries(t.jobs).find(([, j]) => j.role === role2);
  if (active2)
    throw new ValueError(
      "岗位在途 · " + active2[0] + "。追加内容沿用原派工 ref 和聊天。独立任务等待释放或改派具备相应能力的空闲岗位。",
      "assignment_active"
    );
  checkDispatchNote(note);
  const prior = t.chats?.[role2];
  let contextAdvice2;
  if (prior && !x.restartFor && !t.handoffs?.[role2] && !Object.values(waits(t)).some((w) => w.role === role2) && (x.chat === void 0 || x.chat === prior || x.chat === "new" && !x.replacementReason)) {
    const scope2 = t.sessionScope ?? (!t.projectId && ENGINEERS.has(role2) && t.stage === "build" ? inferScope({ note }) : void 0);
    const choice2 = chatChoice(
      { ...t, sessionScope: scope2 },
      role2,
      contextLoad(prior),
      readLedger(home2, thresholds)
    );
    contextAdvice2 = choice2.contextAdvice ?? choice2.replacementReason;
    if (choice2.replacementReason)
      Object.assign(x, { chat: "new", replacementReason: choice2.replacementReason });
    else if (x.chat === "new" && !x.replacementReason) x.chat = choice2.chat;
  }
  ensure(
    !job || !Object.hasOwn(t.jobs, job) || !nonempty(t.jobs[job]),
    "岗位在途，核对 next 和原消息，不重发",
    "assignment_active"
  );
  const sent = readLedger(
    home2,
    (db) => db.one(
      "SELECT 1 FROM events WHERE item=? AND json_extract(data,'$.op')='attach' AND json_extract(data,'$.job')=? LIMIT 1",
      t.item,
      job ?? null
    )
  );
  ensure(
    !sent || t.handoffs?.[role2]?.job === job,
    "该 job 已派过，先核对原回执。仅新一轮复验或明确补验使用新 job。",
    "assignment_duplicate"
  );
  if (!Object.hasOwn(x, "environmentMode")) {
    if (x.restartFor) x.environmentMode = "exclusive";
    else if (role2 === OPS) x.environmentMode = "read";
  }
  if (role2 === OPS) {
    ensure(
      ["build", "fix", "diagnose"].includes(t.stage) || x.restartFor,
      "实施岗须先 build。已有运行信息只需复核，不必重派"
    );
    ensure(
      !nonempty(x.resources) && !x.dataMode,
      "实施岗自动关联本机资源，去掉 resources 和 dataMode，更新时指定 environmentMode=exclusive"
    );
  }
  return contextAdvice2;
}
function qa_note(t) {
  if (t.stage !== "test") {
    return "";
  }
  if (isolatedReport(t))
    return "按 context.testFocus 实测。每个编号分别填 via、status、actual、evidence，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，实测与证据各限 500 字。不改用例编号和实际渠道，缺证如实标注。按 context.cleanup 处理本轮临时副本。";
  let msg = "无需查调度脚本、数据库或全量历史。按 context.testFocus 验证，工具报错按提示修正一次仍阻塞就反馈。";
  if (required2(t)) {
    if (t.mode === "report" && t.strategy?.workType === "verify") {
      msg += "实测后先 observe after，注销并回收浏览器，再用 " + rdCommand + " test-results $ref --file <UTF-8 JSON 文件> 登记一次。传 results、登录过则附 accountStatus、保留测试对象时附 fixture={name,method:copy或new,retained:布尔,note}。test-results 已关联通知原负责人时不要再次回复，投递状态未知只核实原消息。";
    }
    msg += valid3(t) ? "同一候选补验复用 context.casePlan。" : "仅按本轮目标和 usage 设计用例。若有 context.caseSource，已选步骤可直接沿用，只补新增编号，见 quality-gate 的用例登记示例。传 module、feature、scope（默认 impact，明确全验 full，补验 retest）、preconditions、limits、steps 后执行 " + rdCommand + " test-plan <原消息ID>，成功再 observe before。原用例不可删减，独立分支使用 extra 分编号，逐项回传。" + stepHelp;
  }
  if (t.build?.validation === "runtime") {
    const digest3 = t.build?.runtimeDigest ? ";runtimeDigest=$actualDigest" : "";
    msg += "运行前后各登记一次，$ref 为本次原消息 ID，$rd 为上面的 rd.cjs 路径。实测服务 PID 与版本依据，前后保持同一描述。" + (digest3 ? "每次独立取实际被测内容 SHA256 小写，和 context.runtimeDigest 比对。" : "") + (process.platform === "darwin" ? '在 zsh 中将实测值写入本轮 UTF-8 JSON 文件，后测将 before 改为 after。字段示例 {"point":"before","runtime":{"pid":123,"deployment":"实测版本"' + (digest3 ? ',"runtimeDigest":"实测 SHA256"' : "") + "}}。\n" + rdCommand + ' observe "$ref" --file "$file"\n' : "PowerShell 示例，后测改为 after。使用本人临时文件。\n$file=New-TemporaryFile\ntry {\n@{point='before';runtime=@{pid=$servicePid;deployment=$checkedBuild" + digest3 + "}} | ConvertTo-Json -Depth 6 -Compress | Set-Content -LiteralPath $file.FullName -Encoding utf8\n" + rdCommand + " observe $ref --file $file.FullName\n} finally { Remove-Item -LiteralPath $file.FullName }\n");
  }
  return msg + '仅按本次原消息关联回复，无需读脚本或登记裁决。按 cases 编号和实际渠道逐项回传 results，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，actual 和 evidence 各限500字，脱敏且不带查询串。如 {"C1":{"via":"ui","status":"PASS","actual":"实际结果","evidence":"可复核证据"}}，按实测填写。';
}
function question(t, x, role2, out, subject) {
  let body = subject + "\n" + (x.note && x.note.length > 150 ? x.note.slice(0, 120) + "…（摘要）" : x.note) + "\n先用本条原消息 ID 执行 " + nodeCommand + ' "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs" context <原消息ID>，完整范围和限制见 instruction。未取得时先核实，不按摘要执行。交付只回原派工一次，自动通知后不另发。追加消息沿用本次派工 ID 查 context。另收到 question 时按其消息 ID 单独简答，不重复登记交付。勿查调度源码或用 next 传消息 ID。';
  if (customBinding(t, role2))
    return body + "按 context.workflowTask 和本次材料执行。指定 requiredSkill 时使用该 Skill，否则按需使用本岗已挂载的能力。仅在原问题中回复成果与证据。不得更改代码、部署、操作账号或代替用户确认。";
  if (role2 === REVIEWER)
    return body + "按 code-review 技能只读核对 context.codeReview 的差异。用 rd.cjs code-review <原消息ID> 提交本轮证据及问题。禁止改代码、提交、操作环境、代验或裁决。";
  body += !t.projectId && !t.workspace && t.mode === "report" && t.build?.validation !== "runtime" ? "隔离任务不执行 rd.cjs observe、commit 或 workspace。" : "服务有变更或复用时附 services，验收按 cases 回传 results。";
  if (active(t)) {
    body += "\n仅限本次授权的本地 Git 维护，按 context.maintenance 使用原生 Git。禁止改代码、推送和重启。保留本地修改，原回执列出新 HEAD、变更和核对结果。";
  }
  if (out.testData) {
    const data = out.testData;
    body += "\n本轮测试数据前缀 " + data.prefix + "。" + data.scope + " 回执列出实际创建的测试对象和保留状态。";
  }
  if (out.testData?.copyFrom) {
    body += "\n优先通过正常页面复制 " + out.testData.copyFrom + "。确认本轮副本 ID 和源不同。旧对象不可见或不适用才新建，禁止越权。";
  }
  if (out.brief?.jointCheck) {
    body += "\n本轮仅联调，复用服务，按 context.jointCheck 实测。登记 observe 前后观测，回传 smokeStatus、evidence，不交 results、不改代码或服务。";
  } else if (ENGINEERS.has(role2) && ["build", "fix"].includes(t.stage) && !active(t)) {
    if (out.brief?.regressionRequired) {
      body = body + "\n公共逻辑变更，回传 regression，覆盖新行为和既有调用。";
    }
    body += "\n有后续交接时，先按 context.transferCommand 登记可复用的环境和验证入口，再回复原消息。项目特有操作附 usage。";
  }
  if (x.accountPool || out.account) {
    body += "\n账号仅用当前派工已分配的身份。遵循 resource-manager 登录规范，禁止打印账号池、原始填充返回值或凭据。终态附 accountStatus，确认注销 logged-out、未登录 unused、未知 unknown、在线未执行 online。";
  }
  if (role2 === QA) {
    if (isolatedReport(t))
      body += "\n用 context.resultCommand 和 --file 登记逐项 results，由调度器回复原消息一次，勿另发。";
    body += "\n" + qa_note(t);
    const gaps2 = x.fullRetest ? void 0 : followup(t);
    if (gaps2)
      body += "\n本轮仅补验 " + gaps2.pending.join("、") + "。沿用已登记计划，不重复 test-plan。按 context.followup 核对运行版本，仅提交缺项 results，既有通过项由系统合并。";
    if (x.accountCount === 2)
      body += "\n仅使用本轮成对分配的两个专用测试身份，分别用独立浏览器正常登录，全部注销后才报 logged-out。";
    if (x.restartCase)
      body += "\n重启用例 " + x.restartCase + " 最后执行。before/after 均填同一 artifact、同一版本说明和各自真实 PID。准备好旧执行后先用原 ref 提交 checkpoint，含 restartReady=true，再向原负责人发阶段回执申请重启。暂停环境操作，负责人选岗，收到续验消息后在原派工继续。不得等外部会话。";
    if (t.stage === "test") {
      if (gaps2)
        body += "\n完成后先 observe after、注销清理，再用 " + rdCommand + " test-results $ref 登记缺项及 accountStatus。仍不可观测的项目写 BLOCKED，给出明确原因。";
      body += t.blind ? "\n独立盲验，只依据需求、验收口径与候选版本准备输入，不读取开发结论。" : "\n核对 context.handoff、usage 和 caseSource，仅复用兼容的环境和入口，独立验证结论。两次失败或五分钟无进展时报告具体障碍。";
    }
  }
  if (x.restartFor) {
    body += "\n使用 context.localRestart 复核被测本机进程和产物。仅重启该组件，保持启动参数，查业务就绪；不能重新构建、修改配置、操作账号或更新远端。回复原负责人并提交 services、action=restarted 及实际 pid、head、health、state。异常回报，不重复重启。";
  } else if (role2 === OPS) {
    body += '\n按组件回传 services，如 {"frontend":{"action":"observed","version":"实测版本","pid":1234,"state":"ready","health":"实际就绪依据"}}。只读不更新。健康异常写 degraded/down，未知写 unknown，不凭存活结论建议复用。';
  }
  if (t.authority)
    body += "\n按 context.authority 处理本岗位可委托决策，超出范围直接回原需求负责人，不扩大本轮操作或验收权限。";
  return body;
}
function newChat(exe, role2, subject, manager, t, ref) {
  const listing = cli(exe, "bot", "chats", "--bot", role2);
  const found = listing.chats?.filter((r) => !r.closed && !r.home && bareSubject(r.title || "", manager) === subject) ?? [];
  ensure(listing.bot === role2 && Array.isArray(listing.chats), "核对新会话归属");
  if (found.length === 1 && found[0].id) return found[0].id;
  const chat = questionChat(exe, t, ref, subject);
  ensure(
    chat && listing.chats.filter((r) => !r.closed && !r.home && r.id === chat).length === 1,
    "核对新会话标题"
  );
  return chat;
}
function rejected(t, job, event2) {
  withLedger(homePath(), true, (db) => {
    const row = db.one("SELECT data FROM tickets WHERE id=?", t.item);
    if (!row) return;
    const current4 = decodeLedger(row.data);
    const pending5 = current4.jobs[job];
    if (current4.version !== t.version || current4.run !== t.run || current4.coordinatorChat !== t.coordinatorChat || !pending5 || pending5.ref || pending5.dispatchEvent !== event2)
      return;
    pending5.sendFailed = true;
    db.run("UPDATE tickets SET data=? WHERE id=?", dump(current4), t.item);
  });
}
function dispatch(exe, t, x, out, apply3) {
  const { route: route2 } = out;
  if (route2?.kind !== "bot" || route2.type !== "question") throw new ValueError("只处理在用岗位 Bot");
  const { role: role2, job } = x;
  if (!role2 || !job) throw new ValueError("核实本次派工岗位和 job");
  const subject = ["#" + t.item, role2, x.event.slice(-10), (t.currentPhase || t.title).slice(0, 22)].join(
    " · "
  );
  const body = question(t, x, role2, out, subject);
  const folder = temporaryDirectory("rd-question-");
  let ref;
  try {
    const file = (0, import_node_path13.join)(folder.value, "body.txt");
    (0, import_node_fs11.writeFileSync)(file, body, { mode: 384 });
    ref = cli(
      exe,
      "orchestration",
      "send",
      "--run",
      t.run,
      "--type",
      "question",
      "--to",
      route2.to,
      "--chat",
      route2.chat,
      "--subject",
      subject,
      "--body-file",
      file
    ).messageId;
  } catch (error) {
    if (error instanceof CliError && ["orca_rejected", "orca_unavailable"].includes(error.reason)) {
      try {
        rejected(t, job, x.event);
      } catch {
      }
    }
    throw error;
  } finally {
    folder.finish();
  }
  if (!hasReference(ref)) return { pending: "核实原消息后 attach，勿重发", subject };
  try {
    const chat = route2.chat === "new" ? newChat(exe, botName(t, role2), subject, botName(t, LEAD), t, ref) : route2.chat;
    const latest = apply3("attach", { job, ref, chat }, out.rev);
    return { ref, chat, tab: latest.tab ?? null, attached: true };
  } catch (error) {
    if (error instanceof Exit) throw error;
    return { ref, subject, pending: "已送达，核对本单绑定。未绑定只补 attach，勿重发" };
  }
}

// scheduler/actions-report.ts
var allowed3 = /* @__PURE__ */ new Set([
  "fromItem",
  "copyFrom",
  "candidate",
  "runtimeDigest",
  "reviewed",
  "accountPool",
  "note",
  "dataMode",
  "job"
]);
function retestReport(t, x, run2) {
  const { fromItem, copyFrom, candidate: candidate4, runtimeDigest, job, dataMode, accountPool } = x;
  if (!fromItem || t.stage !== "queued" || t.mode !== "report" || t.strategy?.workType !== "verify" || nonempty(t.jobs) || t.smallBatch || t.review?.steps?.length || t.relatedItem !== fromItem || x.reviewed !== true)
    throw new ValueError("仅新受理的关联专项报告适用，请核实授权和版本。中途恢复用 next 补缺失动作");
  ensure(
    Object.keys(x).every((k) => allowed3.has(k)) && (dataMode === "create" || dataMode === "read" && !copyFrom),
    "只读选 read，获准新建或复制时选 create，其他范围走常规派工"
  );
  ensure(/^[a-f0-9]{64}$/.test(runtimeDigest ?? ""), "先核实实际运行摘要");
  ensure(candidate4 && job, "填本轮唯一候选及 job");
  const note = safeText(x.note, 1e3), home2 = homePath(), prior = load2(home2, fromItem);
  ensure(
    prior.stage === "done" && prior.environment === t.environment && prior.projectId === t.projectId,
    "请使用同项目同环境的已结单测试来源"
  );
  const select2 = Object.fromEntries(t.criteria.map((k) => [k, k]));
  readLedger(home2, (db) => selected(db, t, { ...x, select: select2 }));
  function step2(action2, payload2) {
    const result3 = run2({ action: action2, rev: t.rev, ...payload2 });
    t = load2(home2, t.item);
    ensure(t.rev === result3.rev, "状态有变，请核对 next");
    return result3;
  }
  step2("plan", { note });
  step2("workspace", { mode: "runtime" });
  step2("build", { fromItem, select: select2, note, ...copyFrom ? { copyFrom } : {} });
  step2("verify", { candidate: candidate4, validation: "runtime", runtimeDigest, note });
  return step2("dispatch", {
    role: QA,
    job,
    note,
    dataMode,
    environmentMode: "exclusive",
    ...accountPool ? { accountPool } : {}
  });
}
function closeReport(t, x, run2) {
  ensure(
    t.mode === "report" && valid3(t) && t.strategy?.workType === "verify" && !t.verification && !t.smallBatch && !nonempty(joint(t)) && ["test", "done"].includes(t.stage) && !nonempty(t.checkStop) && !t.approval && !nonempty(t.handoffs) && !nonempty(waits(t)),
    "仅独立专项报告使用 report，研发任务按原流程核验"
  );
  const { ref } = x;
  ensure(
    x.reviewed === true && x.candidate === t.candidate && x.confirmed === true && ref,
    "请核实原测评人已结束、原消息、候选和证据"
  );
  const note = safeText(x.note, 320);
  const jobs = Object.entries(t.jobs);
  let rows;
  if (jobs.length) {
    ensure(jobs.length === 1, "其他任务尚未结束");
    const [, job] = jobs[0];
    ensure(
      job.ref === ref && job.role === QA && nonempty(job.receipt),
      "等原测试岗用 test-results 登记完整实测回执"
    );
    rows = job.receipt?.results;
  } else {
    ensure(t.caseReport?.ref === ref && t.testRef === ref, "回执与交付版本不一致");
    rows = t.caseReport?.results;
  }
  if (!rows) throw new ValueError("缺少字段 results");
  const d = disposition(t, rows);
  const { result: result3, counts, issues } = d;
  ensure(
    x.result === result3 && result3 !== "UNTESTED",
    "核验本次真实结果，存在未测项时改走 review 并补验。" + dump(d)
  );
  ensure(!counts.UNTESTED, "存在未测项，请 review 后补验");
  ensure(!t.assessment || t.assessment.result === result3, "上轮裁决不一致");
  const summaryText = [
    result3,
    Object.entries(counts).map(([key9, count2]) => key9 + " " + count2).join(", "),
    note
  ].join(" · ");
  function step2(action2, fields2) {
    const out = run2({ action: action2, ...fields2, rev: t.rev });
    t = load2(homePath(), t.item);
    ensure(out.rev === t.rev, "进度变化，先核对 next");
  }
  if (jobs.length) step2("review", { job: jobs[0][0], ref, confirmed: true, completed: true, note });
  const reportFile = t.caseReport?.file;
  if (t.stage === "test") {
    const extra2 = {};
    if (result3 === "FAIL") {
      const cases = t.cases ?? {};
      const failed2 = Object.keys(issues).filter((k) => issues[k] === "FAIL").map((k) => cases[k].ac);
      extra2.failed = [...new Set(failed2)].sort();
    }
    step2("decide", { candidate: t.candidate, result: result3, reviewed: true, note, evidence: summaryText, ...extra2 });
  }
  if (t.stage === "plan" || t.phaseQueue?.length)
    return {
      item: t.item,
      stage: t.stage,
      rev: t.rev,
      reportFile,
      next: t.stage === "plan" ? "继续当前阶段" : "保留未通过记录，核对队首续办",
      ...d
    };
  if (t.stage === "done" && t.synced !== t.rev) step2("finish", { note: summaryText });
  if (!t.caseReport) throw new ValueError("缺少字段 caseReport");
  return {
    item: t.item,
    stage: t.stage,
    rev: t.rev,
    reportFile: t.caseReport.file,
    next: t.synced === t.rev ? "已结单，按原消息回复入口一次" : "核实 next",
    ...d
  };
}

// scheduler/actions-status.ts
var import_node_util13 = require("node:util");
function service_notice(records) {
  const bad = Object.entries(records).filter(([, r]) => r.state === "down" || r.state === "degraded").map(([name, r]) => name + "=" + r.state);
  return bad.length ? "交接时健康异常（" + bad.join(", ") + "），不可据此认定可用。单列实际影响，不推断需重启。" : "";
}
function summary2(t, value) {
  const notice = service_notice(services(t));
  if (!notice || typeof value !== "string" || value.startsWith(notice)) return value;
  const remaining2 = 500 - [...notice].length;
  ensure([...value].length <= remaining2, "有异常组件，请单列事实并精简摘要至 " + remaining2 + " 字");
  return notice + value;
}
function jobStatus(t) {
  return Object.fromEntries(
    Object.entries(t.jobs).map(([key9, j]) => {
      const fields2 = [
        "role",
        "ref",
        "checkpoint",
        "commits",
        "attention",
        "testData",
        "reviewReport"
      ];
      const state = {};
      for (const field3 of fields2) if (Object.hasOwn(j, field3)) Object.assign(state, { [field3]: j[field3] });
      if (nonempty(j.receipt)) state.receipt = j.receipt;
      if (j.transfer) Object.assign(state, { transferReady: Object.keys(j.transfer) });
      const progress2 = progress_hint(j);
      if (progress2) state.progressHint = progress2;
      return [key9, state];
    })
  );
}
function initialHint(t, n, current4) {
  const step2 = t.stage, jobs = Object.values(t.jobs);
  if (step2 === "done" && t.phaseQueue?.length)
    return "本阶段已记录，保留失败或阻塞结论。已获放行才用 act reopen，criteria 取 phase.next，附 note，不重复追加队列。下阶段明确要求人工审批时同时传 requiredSteps。";
  if (step2 === "done" && t.synced !== t.rev) return "finish";
  if (n.nextAction === "phase-blocked") return blockHint;
  if (t.workflow?.business && n.awaiting === "check-stop")
    return "派工中断，按原 job、ref 用 checked 核实停操。打回请在核实正式审核单时用 review 和 result=FAIL。";
  if (n.awaiting || n.nextAction) return n.awaiting || n.nextAction;
  if (jobs.length) {
    const pending5 = jobs.filter((j) => !j.ref);
    if (pending5.length) {
      if (pending5.some((j) => j.sendFailed)) return "派工发送失败，核对原消息，勿重发";
      if (pending5.every((j) => dispatchDeadline(j, Date.now()) !== void 0))
        return "正在派工，等待消息关联，勿重发";
      return "核实未绑定消息，勿重发";
    }
    if (jobs.length === 1 && t.stage === "build" && !t.projectId && !t.verification && t.mode === "report" && jobs[0].role !== QA)
      return "收到原岗终态后核对候选和证据，齐全时 steps 合并 review → verify → dispatch，勿重复运行开发验证";
    if (t.workflow?.business)
      return "核对原派工及 receipt 后 review。岗位已交付传 completed=true、confirmed=true、reviewed=true。当前执行节点打回须加 result=FAIL，写明原因；修订岗正常交付不改变原结论。";
    return "收到终态回执后 review";
  }
  if (nonempty(waits(t))) return "已有排队，待资源通知";
  if (step2 === "done") return "已结单";
  if (HOLD.has(step2) || CLOSED.has(step2)) return t.next ?? null;
  if (step2 === "build" && t.strategy?.workType === "verify" && !t.verification)
    return "核实运行对象后 verify，再 dispatch 验收";
  if (n.devCheck) return n.devCheck.action;
  if (n.dispatch) return "dispatch";
  if (eligible2(t) && current4) return "verify";
  if (step2 === "queued") return "plan";
  if (step2 === "plan" && t.firstHandoff)
    return t.attemptCount ? "核对原消息，勿重发" : "dispatch " + t.firstHandoff.role + "，仅限首次只读任务";
  if (step2 === "plan" && active(t)) return nonempty(t.workspace) ? "dispatch" : "workspace";
  if (step2 === "plan") return t.projectId && !nonempty(t.workspace) ? "workspace" : "build 或准备审批";
  return "dispatch 或核实交付后 verify";
}
function addContext(t, n, build3) {
  const current4 = !!(build3 && nonempty(t.smoke) && !nonempty(t.jobs) && !n.devCheck && fresh2(t, false));
  if (build3) {
    if (nonempty(t.lastSmoke)) n.lastSmoke = { ...t.lastSmoke, current: current4 };
    if (t.developers && nonempty(t.developers)) n.delivered = Object.keys(t.developers);
    const unfinished2 = unfinished(t);
    if (unfinished2.length) n.regressionGaps = unfinished2;
  }
  if (t.usage && nonempty(t.usage)) n.usageRoles = Object.keys(t.usage);
  const pending5 = followup(t);
  if (pending5) n.followup = pending5;
  if (t.repairAccounting?.version === t.version) n.repairRounds = t.rounds;
  if (t.caseReport?.ref && t.caseReport.ref === t.testRef) n.results = t.caseReport.results;
  if (active(t) || nonempty(t.maintenance)) {
    n.maintenance = Object.fromEntries(
      Object.entries(t.maintenance ?? t.strategy ?? {}).filter(([key9]) => key9 !== "index")
    );
  }
  if (nonempty(t.reportGaps)) n.reportGaps = t.reportGaps;
  if (t.stage === "test" && t.mode === "report") n.reportMode = true;
  if (t.caseSource && nonempty(t.caseSource)) {
    const { fromItem, steps: steps2, copyFrom } = t.caseSource;
    n.selection = { fromItem, cases: Object.keys(steps2), copyFrom: copyFrom ?? null };
  }
  if (t.casePlan && nonempty(t.casePlan)) n.caseFile = t.casePlan.file;
  if (t.caseReport?.file) n.reportFile = t.caseReport.file;
  if (nonempty(t.checks)) n.checks = t.checks;
  if (t.workspace && nonempty(t.workspace)) {
    const { mode, path: path2, branch: branch2 } = t.workspace;
    n.workspace = { mode: mode ?? null, path: path2 ?? null, branch: branch2 ?? null };
  }
  if (t.requestRef) n.replyTo = t.requestRef;
  if (t.repair && nonempty(t.repair)) {
    const { failed: failed2, owner: owner2, cause } = t.repair;
    n.repair = { failed: failed2, owner: owner2 ?? null, cause: cause ?? null };
  }
  if (t.approval) n.approval = t.approval.step;
  const combined = joint(t);
  if (nonempty(combined)) n.joint = combined;
  const queued2 = Object.keys(waits(t));
  if (queued2.length) n.queuedJobs = queued2;
  if (t.verification) n.verification = t.verification.kind;
  if (t.stage === "test" && !nonempty(t.jobs) && t.tester === QA && t.build?.validation === "runtime")
    n.dataHint = "只读不传 dataMode。独立新建传 dataMode=create，自动分配前缀。改已有对象用 write 和真实 data:服务/对象ID。登录另传 accountPool。";
  return current4;
}
function coverageHint(t, n, hint, gaps2) {
  const jobs = Object.values(t.jobs);
  if (jobs.length === 1 && nonempty(jobs[0].receipt) && t.mode === "report" && !isolatedReport(t))
    hint = "核对证据后 act report，传 ref、candidate、result、confirmed=true、reviewed=true、note";
  if (nonempty(gaps2))
    hint = Object.values(gaps2).includes("FAIL") ? "核对实际失败和缺证，仅确认的缺陷进入返工" : "缺少验证条件，补验或 decide BLOCKED，不计返工。条件具备后原单 resume。";
  else if (t.stage === "test" && t.testRef) hint = "decide";
  if (t.integration !== "source" && t.build?.validation !== "source" && t.projectId && ["build", "fix", "test"].includes(t.stage) && !t.verification && (nonempty(t.cases) || t.intakeId)) {
    const issue2 = inspectCoverage(t);
    if (issue2) {
      n.caseIssue = issue2;
      if (!jobs.length && !t.approval && !nonempty(t.changeDraft) && !n.queuedJobs)
        hint = "先修正用例定义，再联调或验收";
    }
  }
  return hint;
}
function assertStatusTicket(t) {
  for (const field3 of ["item", "stage", "version", "rev", "criteria", "jobs"])
    if (!Object.hasOwn(t, field3)) throw new ValueError("缺少字段 " + field3);
}
function status3(t) {
  assertStatusTicket(t);
  const n = next_step(t);
  const records = services(t);
  const notice = service_notice(records);
  if (notice) n.healthNotice = notice;
  const jobs = jobStatus(t);
  const current4 = addContext(t, n, t.stage === "build" || t.stage === "fix");
  const gaps2 = t.stage === "test" && t.testRef ? gaps(t) : {};
  let hint = coverageHint(t, n, initialHint(t, n, current4), gaps2);
  if (t.stage === "test" && t.codeReview?.required) {
    if (n.awaiting === "review-decision")
      hint = t.codeReview.status === "blocked" ? "阻断项须修复，用 act review-decision，传 decision=fix、owner、candidate、reviewed=true 和 note" : "P2 待负责人用 act review-decision，传 decision=accept 或 fix、candidate、reviewed=true 和理由 note";
    else if (n.dispatch && firstCheck(t)) hint = "按当前流程先 dispatch " + n.dispatch.role;
    else if (n.dispatch?.role === REVIEWER) hint = "dispatch 代码审查工程师，仅审查冻结差异，可与验收并行";
    else if (n.dispatch && Object.values(t.jobs).some((j) => j.role === REVIEWER))
      hint = "dispatch 独立业务验收，与代码审查并行";
    else if (Object.values(t.jobs).some((j) => j.role === REVIEWER))
      hint = "核实审查岗已登记证据且停止后用 act review 释放";
  }
  const workflow = workflowNext(t.workflow);
  if (workflow) {
    n.workflow = workflow;
    if (!n.nextAction && !n.awaiting && !n.dispatch && !n.devCheck && !n.queuedJobs && !nonempty(t.jobs) && t.stage === "build" && workflow.tasks.length) {
      const ready3 = workflow.tasks.some(isCheck) || workflow.tasks.length === 1 && workflow.tasks[0].role === LEAD;
      hint = ready3 ? "核实交付后用 verify 冻结候选版本" : "按当前流程派工 · " + workflow.step;
    }
    if (n.reviewStep === "workflow" && n.nextAction === "prepare-review")
      hint = (revisionRoles(t.workflow).length ? "按退回意见核实原岗修订 · " + revisionRoles(t.workflow).join("、") + "。" : "") + "准备流程确认 · " + workflow.step + "。用 approve 提交本步实际材料，等待用户答复。";
    if (!n.awaiting && !n.nextAction && !t.approval && !nonempty(t.jobs) && !n.queuedJobs && ["plan", "build", "test", "fix"].includes(t.stage) && !workflow.reviewStep && workflow.tasks.length && !n.dispatch && !n.devCheck)
      n.suggestedRoles = [
        ...new Set(
          workflow.tasks.filter((r) => r.kind !== 1 && r.role !== LEAD && (!isCheck(r) || t.stage === "test")).map((r) => r.role)
        )
      ];
  }
  if (!n.awaiting && !n.nextAction && !t.approval && n.decision?.action === "review") hint = n.decision.reason;
  const recovery = pendingNotice(t);
  if (recovery) n.pendingNotice = recovery;
  const healthRows = health(t).filter((row) => row.code !== "pending" || recovery);
  if (healthRows.length) n.health = healthRows;
  const assist = readyTarget(t);
  if (assist) {
    n.localRestart = assist;
    hint = assist.action;
  }
  const preview3 = preview2(t);
  const authority = authorityHint(t);
  if (authority.delegatedStep && (n.nextAction === "prepare-review" || authority.delegatedStep === "repair") && !n.awaiting && n.reviewStep !== "workflow") {
    hint = authority.delegatedStep === "repair" ? "核实新方案后 act repair-review，仅自主追加一次，不重置返工计数" : "授权内自主裁决。核对材料后 act approve，传 step、artifact、note；明确要求人工确认时加 human=true";
  }
  if (workflow?.failure && !t.workflow?.business && !nonempty(jobs) && !t.approval && !assist && !n.awaiting && !n.nextAction && !n.dispatch && !HOLD.has(t.stage) && !CLOSED.has(t.stage)) {
    const f = workflow.failure;
    hint = f.label + " · " + {
      return: "按失败证据退回原责任岗修正，保留已通过项",
      decide: "本单负责人评估失败影响并裁决，保留原证据",
      hold: "暂缓并保留已完成工作，核实恢复条件后再继续"
    }[f.action];
    if (f.action !== "return") delete n.suggestedRoles;
  }
  if (t.workflow?.business && t.stage === "plan" && !workflow?.failure && !n.awaiting && workflow?.tasks.length && !workflow.reviewStep && !nonempty(t.jobs))
    hint = "按 workflow.tasks 指定的 role 派工，核对原消息对应的 receipt 后 review，完成全部节点再 finish。";
  if (workflow?.failure && workflow.revisableRoles) {
    const roles = workflow.revisableRoles;
    const f = workflow.failure;
    const ready3 = t.stage === "plan" && !nonempty(t.jobs) && !n.awaiting && !t.approval && !n.queuedJobs && (!n.nextAction || n.nextAction === "prepare-review");
    if (ready3) {
      n.suggestedRoles = roles.length ? roles : workflow.tasks.filter((n2) => n2.kind === 0).map((n2) => n2.role);
      hint = (f.action === "decide" ? "负责人先核定修订范围。" : "") + (roles.length ? "可派原岗修订 · " + roles.join("、") + "。" : "无可派上游岗位，核实原材料。") + (workflow.reviewStep ? "修订后用 approve 再请用户确认。" : "修订后用新 job 重新派失败节点复审。");
    }
    hint = f.label + " 未通过 · " + hint;
  }
  return {
    ...t.teamScope ? { team: t.teamScope.team, roles: Object.keys(t.teamScope.bots) } : {},
    authority,
    item: t.item,
    ...t.nativeNumber && t.nativeNumber !== t.item ? { nativeNumber: t.nativeNumber } : {},
    version: t.version,
    rev: t.rev,
    stage: t.stage,
    criteria: t.criteria,
    ...t.currentPhase || t.phaseQueue?.length ? {
      phase: {
        current: t.currentPhase ?? t.criteria.join("、"),
        remaining: t.phaseQueue?.length ?? 0,
        next: t.phaseQueue?.[0]?.criteria
      }
    } : {},
    ...t.phaseIssues?.length ? { phaseIssues: t.phaseIssues } : {},
    ...t.qaCleanup?.[t.version] ? { qaCleanup: t.qaCleanup[t.version] } : {},
    ...t.transfer ? { handoffRoles: Object.keys(t.transfer) } : {},
    ...t.testMode ? { testMode: t.testMode } : {},
    ...t.blind ? { blind: true } : {},
    ...t.stage === "done" && !t.phaseQueue?.length ? {
      continueWith: "用户已放行续办时先确认原生卡为进行中，再 act reopen，传 note、criteria，有后续才加 phaseQueue。"
    } : {},
    ...!t.workflow?.business && t.stage === "plan" && (!t.projectId || t.workspace?.mode === "write") ? {
      buildHint: t.workspace?.mode === "write" ? "按验收风险选择自测或独立验收。可用 steps 合并 build/dispatch。" : '无写工作区不传 integration 或 verification=self。按验收条件冻结用例。单渠道填 via，须分别验页面、接口、数据时按需填 required=["ui","api","data"]，各自留证。可合并 build → dispatch。'
    } : {},
    jobs,
    candidate: t.candidate ?? null,
    ...t.codeReview ? { codeReview: t.codeReview } : {},
    head: t.workspace?.head ?? null,
    services: records,
    cases: t.cases ?? {},
    missing: gaps2,
    next: hint,
    ...n,
    ...preview3
  };
}
function next(home2, exe, t) {
  const pending5 = Object.keys(t.jobs ?? {}).filter(
    (k) => ["unknown", "notified"].includes(t.jobs[k].notice?.state ?? "")
  );
  if (pending5.length && t.run && t.stage === "test") {
    try {
      let unresolved = pending5;
      const run2 = t.run;
      for (const limit of inboxLimits) {
        const messages = inboxRows(cli(exe, ...inboxArgs(run2, limit)));
        unresolved = unresolved.filter(
          (job) => !inspectNotification(String(joinPath(home2, "state.sqlite")), t.item, job, messages)
        );
        t = load2(home2, t.item);
        if (!unresolved.length || messages.length < limit || t.run !== run2) break;
      }
    } catch {
    }
  }
  const context = t.coordinatorChat ? contextAdvice("coordinator", contextLoad(t.coordinatorChat), readLedger(home2, thresholds)) : void 0;
  const result3 = { ...status3(t), ...context ? { context } : {} };
  const { projectId } = t;
  if (!projectId || CLOSED.has(t.stage)) return result3;
  return readLedger(home2, (db) => {
    const stopped2 = stopped(db, t);
    const registered = registry(db, projectId);
    return {
      ...result3,
      ...nonempty(stopped2) ? { stopNotice: { operations: stopped2, next: "先反馈，条件改变后传 correction 简述变化" } } : {},
      ...!allowed(db, t) ? { cardNotice: "核实原卡状态与归属。已获恢复指令时先更新原卡进度，勿新开单。" } : {},
      ...!(0, import_node_util13.isDeepStrictEqual)(guides(registered.root), t.skillVersion ?? null) ? { guideNotice: "无在途且核实变化后 act guides，传 reviewed=true 与 note" } : {}
    };
  });
}

// scheduler/actions-validation.ts
var import_node_util14 = require("node:util");
function build2(home2, t, x) {
  if (!Object.hasOwn(x, "note")) {
    const label2 = t.currentPhase || t.criteria.join("、");
    x.note = "按本轮验收范围实施 · " + (textProblem(label2, 100) ? t.criteria.length + " 项" : label2);
  }
  if (Object.hasOwn(x, "cases")) x.cases = expandCases(x.cases);
  ensure(t.stage !== "build", "已进入 build，直接派工，不重复 build。");
  if (!t.projectId && (x.integration || x.verification === "self"))
    throw new ValueError(
      "非项目单无写工作区。去掉 integration、verification=self，以 cases.via=source 登记源码验收；页面或接口仍需实际验证。"
    );
  if (Object.hasOwn(x, "fromItem")) {
    if (!Object.hasOwn(x, "select")) x.select = Object.fromEntries(t.criteria.map((k) => [k, k]));
    if (Array.isArray(x.select)) x.select = Object.fromEntries(x.select.map((k) => [k, k]));
    const prior = readLedger(home2, (db) => selected(db, t, x));
    ensure(!Object.keys(prior.cases).some((k) => Object.hasOwn(x.cases ?? {}, k)), "新用例须用不同编号");
    x.cases = { ...prior.cases, ...x.cases };
  }
  if (active(t))
    throw new ValueError("维护不走 build 或验收，绑定 workspace 后直接 dispatch 给一名开发工程师");
  if (t.projectId && (x.verification === void 0 || x.verification === "independent") && x.integration !== "source")
    requireCoverage({ ...t, cases: { ...t.cases, ...x.cases } });
}
function review3(t, x) {
  const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : void 0;
  checkBusinessResult(t.workflow, job, x);
  if (job?.receipt && t.stage === "test")
    ensure(x.completed === true, "已登记回执，请按完成交付接收，验收结论另行裁决");
  if (job?.receipt && x.completed) {
    for (const [key9, value] of Object.entries(job.receipt)) {
      if (!Object.hasOwn(x, key9))
        Object.defineProperty(x, key9, { value, writable: true, configurable: true, enumerable: true });
      ensure((0, import_node_util14.isDeepStrictEqual)(x[key9], value), "原岗已登记回执，禁止重新转录或覆盖");
    }
  }
  if (Object.hasOwn(x, "usage")) usage_text(x.usage);
  if (job?.account && !Object.hasOwn(x, "accountStatus"))
    throw new ValueError(
      "请按原岗位回执填 accountStatus：确认注销 logged-out，未登录 unused，未知 unknown，账号在线且未执行 online。不要猜测或打印账号。"
    );
  ensure(
    job?.ref && job.ref === x.ref && x.confirmed === true && typeof x.completed === "boolean",
    "按原 job、ref 核实结束，传 confirmed=true 和 completed 布尔值"
  );
}
function observations(t) {
  const records = /* @__PURE__ */ Object.create(null);
  const report3 = t.caseReport;
  if (!report3) throw new ValueError("缺少字段 caseReport");
  for (const [key9, c] of Object.entries(t.cases ?? {})) {
    const row = report3.results[key9];
    const parts = records[c.ac] ??= {};
    for (const channel of row.via.split("+")) {
      const dim = channel === "ui" ? "flow" : channel === "api" || channel === "data" ? "logic" : "result";
      const text5 = [parts[dim] ?? "", key9, row.actual, row.evidence].join(" ").trim();
      parts[dim] = [...text5].length > 500 ? "详见本次逐项实测回执 " + report3.ref : text5;
    }
  }
  return records;
}
function decide2(t, x) {
  ensure(x.candidate && x.candidate === t.candidate, "按本轮实际 candidate 裁决");
  ensure(x.reviewed === true, "核实实际证据后传 reviewed=true");
  x.evidence = summary2(t, x.evidence ?? null);
  if (!Object.hasOwn(x, "independent")) x.independent = !t.verification;
  if (x.result !== "PASS") return;
  const missing = gaps(t);
  ensure(!nonempty(missing), "缺少用例证据 " + dump(missing));
  if (!nonempty(t.cases)) return;
  const coverage = new Set(Object.values(t.cases ?? {}).map((c) => c.ac));
  ensure((0, import_node_util14.isDeepStrictEqual)(coverage, new Set(t.criteria)), "仍有验收项未定义用例，核对本轮范围");
  if (!nonempty(x.observations)) x.observations = observations(t);
  if (!Object.hasOwn(x, "passed")) x.passed = t.criteria;
}
function show(exe, ticket2) {
  const item = nativeNumber(ticket2);
  const card2 = cli(exe, "bot", "item", "show", item).item;
  if (!card2) throw new ValueError("缺少字段 item");
  ensure(
    card2.number === item && (!nativeOwner(ticket2) || nativeOwner(ticket2) === card2.owner?.botId),
    "原生事项入口不符"
  );
  return card2;
}
function finish(home2, exe, t, x) {
  if (t.workflow && !(t.mode === "report" && (nonempty(t.reportedFailures) || nonempty(t.reportGaps))))
    ensure(t.workflow.current === t.workflow.stages.length, "流程未完成，不能按验收通过结单");
  ensure(
    t.stage === "done" && !t.phaseQueue?.length && !t.externalClosure && !nonempty(t.jobs) && !nonempty(waits(t)) && !nonempty(t.checkStop) && !nonempty(t.handoffs) && !nonempty(t.approval),
    "尚未完成裁决或仍有在途资源"
  );
  ensure(Object.keys(x).length === 1 && Object.hasOwn(x, "note"), "只传已核实的结单摘要 note");
  const note = safeText(summary2(t, x.note ?? null), 500);
  const [me] = identity2(exe, t.teamScope?.bots[LEAD]);
  ensure(me.id === t.coordinatorChat && !me.home, "仅原协调聊天可结单");
  let card2 = show(exe, t);
  ensure(card2.number === nativeNumber(t) && card2.chat?.id === me.id && card2.title === t.title, "原卡已变更");
  if (card2.status !== "done") {
    ensure(
      itemStatus(card2.status) === "in-progress" && load2(home2, t.item).rev === t.rev,
      "先核对原卡状态及版本"
    );
    cli(
      exe,
      "bot",
      "item",
      "set",
      nativeNumber(t),
      "--expected-version",
      card2.version,
      "--status",
      "done",
      "--comment",
      note
    );
    card2 = show(exe, t);
    ensure(card2.status === "done", "核对原生卡状态，勿重复写评论");
  }
  return { nativeVersion: card2.version };
}
function plan4(exe, t, x) {
  let card2 = show(exe, t);
  ensure(card2.chat?.id === t.coordinatorChat && card2.title === t.title, "已计划，核实原卡身份");
  if (card2.status === "planned" && !t.startedNative) {
    cli(
      exe,
      "bot",
      "item",
      "set",
      nativeNumber(t),
      "--expected-version",
      card2.version,
      "--status",
      "in-progress",
      "--comment",
      x.note
    );
    card2 = show(exe, t);
  }
  if (itemStatus(card2.status) === "in-progress") return { nativeVersion: card2.version };
}

// scheduler/actions.ts
var ACTIONS = {
  decision: "request-decision",
  "resolve-decision": "resolve-decision",
  "decision-result": "decision-result",
  authority: "authority",
  "repair-review": "repair-review",
  "reconcile-report": "reconcile-report",
  "reconcile-history": "reconcile-history",
  guides: "guides",
  resume: "resume",
  reopen: "reopen",
  phases: "phases",
  "phase-blocked": "phase-blocked",
  checked: "checked",
  plan: "plan",
  workspace: "workspace",
  build: "build",
  dispatch: "reserve",
  review: "release",
  "review-decision": "review-decision",
  verify: "candidate",
  decide: "verdict",
  approve: "review",
  "workflow-skip": "workflow-skip",
  change: "change",
  attach: "attach",
  finish: "sync"
};
var reserved2 = /* @__PURE__ */ new Set([
  "op",
  "item",
  "event",
  "version",
  "coordinatorChat",
  "run",
  "source",
  "target",
  "parentRef"
]);
function isAction(value) {
  return typeof value === "string" && Object.hasOwn(ACTIONS, value);
}
function resumeNotice(opt, t, x) {
  const job = val(x, "job"), ref = val(x, "ref");
  const notice = t.jobs?.[job]?.notice;
  if (!notice || notice.ref !== ref || notice.state !== "pending")
    throw new ValueError("仅允许继续本次未发送的通知");
  const exe = opt.orca ?? null;
  const chat = notice.kind === "restart" ? identity2(exe, t.teamScope?.bots[LEAD])[0] : cli(exe, "bot", "chats", "--bot", botName(t, QA)).chats?.find((c) => c.self);
  if (!chat || chat.home || chat.closed || chat.id !== notice.from)
    throw new ValueError("仅原会话可续发未发送的通知");
  return {
    item: t.item,
    continuation: deliverNotice(
      String(joinPath(homePath(), "state.sqlite")),
      t.item,
      job,
      ref,
      notice.kind,
      chat.id,
      (...args) => cli(exe, ...args),
      (current4) => manager_item(exe, current4, true)
    )
  };
}
function joint2(t, x) {
  if (nonempty(t.cases)) requireCoverage(t);
  const role2 = owner(t);
  if (!Object.hasOwn(x, "role")) x.role = role2;
  ensure(x.role === role2, "按页面或接口自动选择联调负责人");
  x.jointCheck = true;
  x.environmentMode = "exclusive";
  if (!Object.hasOwn(x, "note")) x.note = "原岗复用本机服务验证主路径，回传联调证据";
}
function isApplied(result3) {
  return !!result3 && typeof result3 === "object" && "rev" in result3 && typeof result3.rev === "number";
}
function perform(opt, t, action2, x, execute2) {
  let contextAdvice2;
  const home2 = homePath(), exe = opt.orca ?? null;
  switch (action2) {
    case "workspace":
      if (active(t)) {
        if (!Object.hasOwn(x, "branch")) x.branch = t.strategy?.branch;
        if (!Object.hasOwn(x, "mode")) x.mode = "write";
      }
      break;
    case "build":
      build2(home2, t, x);
      break;
    case "dispatch":
      contextAdvice2 = checkDispatch(home2, t, x);
      break;
    case "review":
      review3(t, x);
      break;
    case "decide":
      decide2(t, x);
      break;
    case "verify":
      if (t.workspace?.mode === "runtime" && !x.runtimeDigest)
        throw new ValueError("纯运行验收需要 runtimeDigest，按实际被测组件版本计算 SHA256 后传入");
      break;
    case "finish":
      x = finish(home2, exe, t, x);
      break;
  }
  const token = () => (0, import_node_crypto8.randomUUID)().replaceAll("-", "");
  function apply3(op, fields2, rev, event3 = token()) {
    const payload2 = { ...fields2, item: t.item, event: event3, op, version: t.version, rev };
    const result4 = execute2({ action: "apply", arg: dump(payload2), sandbox: null, orca: exe, precheck: false });
    if (!isApplied(result4)) throw new ValueError("请核对已登记的操作及版本，勿重复执行");
    return result4;
  }
  const event2 = token();
  const step2 = action2 === "approve" && typeof x.step === "string" ? x.step : action2 === "repair-review" ? "repair" : void 0;
  const delegated = step2 && x.human !== true && x.reversible !== false && x.required !== true ? delegatedStep(t, step2) : void 0;
  const directChoice = action2 === "decision" && x.human !== true && consult(t, x).route === "lead" && x.step === void 0;
  if (action2 === "decision" && x.human === false) delete x.human;
  const out = directChoice ? apply3("resolve-decision", x, t.rev, event2) : delegated ? apply3(
    "resolve-decision",
    {
      category: delegated,
      step: step2,
      artifact: x.artifact,
      reason: x.reason ?? x.note,
      impact: x.impact ?? "本单当前版本的" + step2 + "阶段，验收范围不变",
      plan: x.plan ?? x.note,
      risk: x.risk ?? "normal",
      reversible: x.reversible ?? true
    },
    t.rev,
    event2
  ) : apply3(ACTIONS[action2], x, t.rev, event2);
  const visible = [
    "decisionId",
    "queued",
    "wake",
    "ready",
    "cardNotice",
    "cardUpdate",
    "reviewSignal",
    "performanceAdvice",
    "guideNotice",
    "cleanupNotice",
    "cleaned",
    "tab"
  ];
  const result3 = {};
  for (const key9 of visible) if (Object.hasOwn(out, key9)) Object.assign(result3, { [key9]: out[key9] });
  if (action2 === "plan" && !out.approval) {
    const sync2 = plan4(exe, t, x);
    if (sync2) apply3("sync", sync2, out.rev);
  }
  if (action2 === "dispatch" && !out.queued) {
    try {
      result3.delivery = dispatch(exe, t, { ...x, event: event2 }, out, apply3);
    } catch (error) {
      if (error instanceof Exit) throw error;
      const reason = error && typeof error === "object" && "code" in error ? error.code : error instanceof Error ? error.name : typeof error;
      result3.delivery = { pending: "保留预留。先查原消息及收件人，禁止重发", reason, tag: event2.slice(-10) };
    }
  }
  const final = load2(home2, t.item);
  if (out.continuation) result3.continuation = out.continuation;
  if (action2 === "finish" && final.requestRef)
    result3.replyHint = "核实以原 requestRef 关联回复入口一次，勿重复发送";
  if (action2 === "finish" && final.mode === "report" && final.currentPhase) {
    const metrics = finalMetrics(null, final.item, final.version);
    if (metrics)
      Object.assign(result3, {
        metrics,
        metricsHint: "本阶段截至结单的实测值，逐项工具次数用 activity。Token 含缓存，partial 时仅报已覆盖会话合计，费用未知。"
      });
  }
  const context = final.coordinatorChat && ["decide", "phase-blocked", "reopen", "finish"].includes(action2) ? contextAdvice("coordinator", contextLoad(final.coordinatorChat), readLedger(home2, thresholds)) : void 0;
  return {
    ...status3(final),
    ...result3,
    ...context ? { context } : {},
    ...contextAdvice2 ? { contextAdvice: contextAdvice2 } : {},
    ...out.approval ? { approval: out.approval } : {}
  };
}
function step(opt, execute2) {
  return (request2) => {
    const t = load2(homePath(), int(opt.arg));
    const { action: action2, rev, ...fields2 } = request2;
    if (!isAction(action2)) throw new ValueError("请核对本次操作");
    ensure(t.rev === rev, "事项已变化，读 next 核对当前进度", "stale_request");
    ensure(t.coordinatorChat && t.run, "先用 coord.cjs init 绑定原卡及 Run", "binding_required");
    return perform(opt, t, action2, fields2, execute2);
  };
}
function retest(opt, t, x, execute2) {
  return retestReport(t, x, step(opt, execute2));
}
function close_report(opt, t, x, execute2) {
  return closeReport(t, x, step(opt, execute2));
}
function chain(opt, t, request2, execute2) {
  ensure(request2.rev === t.rev, "事项已变化，先读 next，禁止重放整组", "stale_request");
  const raw = request2.steps;
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 3)
    throw new ValueError("steps 需要两至三个相邻动作");
  const steps2 = raw.map((x) => actInput(x));
  const route2 = steps2.map((s) => s.action).join("/");
  ensure(
    [
      "build/dispatch",
      "review/verify",
      "review/verify/dispatch",
      "review/decide",
      "verify/dispatch"
    ].includes(route2),
    "仅支持 build/dispatch、review/verify[/dispatch]、verify/dispatch 或 review/decide"
  );
  ensure(
    steps2.every((s) => !Object.hasOwn(s, "rev") && !Object.keys(s).some((k) => reserved2.has(k))),
    "版本号只传在最外层"
  );
  if (steps2[0].action === "review")
    ensure(steps2[0].completed === true && steps2[0].confirmed === true, "先核对原回执");
  const runStep = step(opt, execute2);
  const completed = [];
  const observations2 = {};
  let rev = t.rev;
  for (const s of steps2) {
    try {
      const out = runStep({ ...s, rev });
      if (out.reviewSignal) observations2.reviewSignal = out.reviewSignal;
      if (out.performanceAdvice) observations2.performanceAdvice = out.performanceAdvice;
      if (s.action === "dispatch" && (out.queued || out.delivery && "pending" in out.delivery))
        return { ...out, ...observations2, completed };
      completed.push(s.action);
      if (s === steps2.at(-1) || out.queued || out.cardNotice || out.approval || out.continuation)
        return { ...out, ...observations2, completed };
      ensure(
        out.rev === rev + 1 && out.version === t.version,
        "其他操作已更新事项，请核实本次版本",
        "stale_request"
      );
      rev = out.rev;
    } catch (error) {
      if (error instanceof Exit || !completed.length) throw error;
      throw new ValueError(
        "已完成 " + completed.join("/") + "，停在 " + s.action + "。先读 next，只处理未完成项，勿重放。" + (error instanceof ValueError ? error.message : "核实操作结果"),
        "partial_steps",
        void 0,
        completed
      );
    }
  }
  throw new ValueError("缺少步骤");
}
function executeRequest(opt, request2, execute2) {
  ensure(!opt.sandbox, "现场操作由真实协调聊天执行，沙盒用离线模拟");
  const home2 = homePath();
  const t = load2(home2, int(opt.arg));
  if (opt.action === "next") return next(home2, opt.orca ?? null, t);
  ensure(request2 && typeof request2 === "object" && !Array.isArray(request2), "传一个 JSON 对象");
  const { action: requested, rev = t.rev, ...x } = request2;
  if (requested === "steps") return chain(opt, t, request2, execute2);
  if (requested === "consult") {
    ensure(t.rev === rev, "事项已变化，请核对本单进度", "stale_request");
    return consult(t, x);
  }
  if (requested === "resume-notice") return resumeNotice(opt, t, x);
  if (requested === "joint") joint2(t, x);
  const action2 = requested === "joint" ? "dispatch" : requested;
  if (!isAction(action2) && action2 !== "report" && action2 !== "retest")
    throw new ValueError("可用 steps, joint, retest, report, consult, " + Object.keys(ACTIONS).join(", "));
  ensure(!Object.keys(x).some((key9) => reserved2.has(key9)), "勿传底层事件字段");
  ensure(rev === t.rev, "事项已变化，读 next 核对当前进度", "stale_request");
  ensure(t.coordinatorChat && t.run, "先用 coord.cjs init 绑定原卡及 Run", "binding_required");
  if (action2 === "retest") return retest(opt, t, x, execute2);
  if (action2 === "report") return close_report(opt, t, x, execute2);
  return perform(opt, t, action2, x, execute2);
}
function run(opt, request2, execute2) {
  return executeRequest(opt, request2, execute2);
}

// scheduler/recover_all.ts
var import_node_util16 = require("node:util");
var import_node_fs12 = require("node:fs");
var import_node_os5 = require("node:os");
var import_node_path14 = require("node:path");

// scheduler/recovery-inspection.ts
var import_node_util15 = require("node:util");
var PREFIX = "recovery-notice:";
function inventory3(exe, name = MANAGER, expected) {
  const args = ["bot", "item", "list", "--bot", expected ?? name, "--all", "--limit", "100"];
  const cards = {};
  const seen = /* @__PURE__ */ new Set();
  let owner2, cursor;
  while (true) {
    const page = cli(exe, ...args, ...cursor ? ["--cursor", cursor] : []);
    if (page.botName !== name || expected && page.botId !== expected || !page.botId || owner2 && page.botId !== owner2)
      throw new ValueError("负责人身份发生变化");
    owner2 = page.botId;
    if (!Array.isArray(page.items)) throw new ValueError("未能核实原生事项列表");
    for (const card2 of page.items) {
      const n = card2.number;
      ensure(
        Number.isSafeInteger(n) && n > 0 && !Object.hasOwn(cards, n),
        "分页存在重复或无效事项，请重新只读核对"
      );
      cards[n] = card2;
    }
    cursor = page.nextCursor || page.cursor;
    if (!cursor) return [owner2, cards];
    ensure(!seen.has(cursor), "原生事项分页游标重复");
    seen.add(cursor);
  }
}
function check_owner(db, owner2) {
  const row = db.one("SELECT data FROM config WHERE name='bot'");
  ensure(
    !row || row.data === owner2 || publishedTeams(db).some((s) => s.bots[LEAD]?.id === owner2) || readTasks(db).some((t) => nativeOwner(t) === owner2),
    "台账属于其他负责人，请核对本机团队"
  );
}
function signature2(t) {
  return [t.coordinatorChat ?? null, t.run, t.version, t.rev];
}
function noticeFor(db, item) {
  const row = db.one("SELECT data FROM config WHERE name=?", PREFIX + item);
  return row && decodeLedger(row.data);
}
function disposition2(db, t, card2, owner2, live, data) {
  const { stage, coordinatorChat: chat } = t;
  if (CLOSED.has(stage)) return ["review", "本地已结，核对原生状态或待回收工作区"];
  if (HOLD.has(stage) || nonempty(t.recoveryLimit)) return ["hold", PHASES[stage] ?? stage];
  if (!Object.hasOwn(PHASES, stage)) return ["review", "阶段未知"];
  if (!card2 || card2.number !== nativeNumber(t) || nativeOwner(t) && nativeOwner(t) !== owner2)
    return ["review", "缺少对应原生卡"];
  if (card2.owner?.botId !== owner2 || card2.assignee?.botId !== owner2 || card2.assignee.kind !== "bot")
    return ["review", "卡片归属或指派不符"];
  if (!chat || !live.has(chat) || card2.chat?.id !== chat || card2.chat.gone)
    return ["review", "原协调会话未确认或已变更"];
  if (!t.run) return ["review", "未绑定 Run，先查已有记录"];
  if (card2.title !== t.title) return ["review", "原生标题变化"];
  if (card2.snoozedUntil && card2.snoozedUntil > Date.now()) return ["hold", "原生事项暂缓"];
  const status4 = itemStatus(card2.status ?? "");
  if (["needs-you", "canceled", "done"].includes(status4)) return ["hold", "原生 " + status4];
  if (status4 === "planned" && (stage !== "queued" || t.startedNative)) return ["hold", "原生计划中，核实暂停"];
  if (status4 === "waiting" && !nonempty(waits(t)) && !nonempty(t.workspaceWait))
    return ["hold", "等待外部条件"];
  if (!["in-progress", "planned", "waiting"].includes(status4)) return ["review", "原生状态未知"];
  if (!Number.isSafeInteger(card2.version) || card2.version < 1) return ["review", "原生版本未知"];
  const mirrored = native(db, t.item).nativeVersion;
  if ((t.nativeVersion ?? 0) > card2.version || (mirrored ?? 0) > card2.version)
    return ["review", "原生版本过旧"];
  if (t.nativeVersion != null && card2.version !== t.nativeVersion)
    return ["review", "原生卡有未核实的更新，先比对活动与原单"];
  if (status4 === "planned" && card2.version !== t.nativeVersion)
    return ["review", "原生计划状态未同步，先辨明是否主动暂停"];
  if (prerequisites(t, data).length && !nonempty(t.jobs) && !nonempty(t.checkStop))
    return ["hold", "等待前置事项或版本确认"];
  return ["inspect", "仅通知原协调者核对在途、检查点和实际结果"];
}
function classify2(db, t, card2, owner2, live, data) {
  const [status4, reason] = disposition2(db, t, card2, owner2, live, data);
  const jobs = Object.values(t.jobs);
  const result3 = {
    item: t.item,
    ...nativeNumber(t) !== t.item ? { nativeNumber: nativeNumber(t) } : {},
    stage: t.stage,
    rev: t.rev,
    status: status4,
    reason,
    jobs: jobs.length,
    unattached: jobs.filter((j) => !j.ref).length,
    checkStop: Object.keys(t.checkStop ?? {}).length
  };
  const handoffs = health(t);
  if (handoffs.length) result3.handoffs = handoffs;
  const next2 = decision(t);
  if (next2) result3.decision = next2;
  const rec = noticeFor(db, t.item);
  if (!rec || rec.status === "resolved") return result3;
  result3.notice = rec.notice;
  result3.noticeStatus = rec.status;
  if (rec.message) result3.message = rec.message;
  if (rec.outcome) result3.outcome = rec.outcome;
  if (status4 !== "inspect") return result3;
  if ((rec.status === "verify" || rec.status === "notified") && (!(0, import_node_util15.isDeepStrictEqual)(rec.signature, signature2(t)) || rec.nativeVersion !== card2?.version))
    return { ...result3, status: "review", reason: "原通知已过期，核实原消息后处理" };
  return { ...result3, status: rec.status, reason: "已有恢复记录，请核实原消息和回执" };
}
function discover(owner2, cards, live) {
  return withLedger(HOME, false, (db) => {
    check_owner(db, owner2);
    const data = readTasks(db);
    const legacy = legacyOwner(db);
    const teams = new Map(publishedTeams(db).map((s) => [s.team, s.bots[LEAD]?.id]));
    const mine2 = data.filter((t) => (nativeOwner(t) ?? legacy ?? owner2) === owner2);
    const known = new Set(mine2.map(nativeNumber));
    const bound2 = new Set(data.map((t) => t.intakeId));
    const starting = [];
    for (const row of db.all("SELECT data FROM config WHERE name LIKE 'intake:%'")) {
      const intake2 = decodeLedger(row.data);
      if (bound2.has(intake2.intakeId)) continue;
      if ((intake2.nativeOwner ?? teams.get(intake2.planning?.team ?? "") ?? legacy ?? owner2) !== owner2)
        continue;
      const entry = { intakeId: intake2.intakeId };
      for (const key9 of ["delivery", "coordinatorChat", "sentRef"])
        if (Object.hasOwn(intake2, key9)) entry[key9] = intake2[key9];
      starting.push(entry);
    }
    const items = [];
    let closed = 0;
    for (const t of mine2) {
      const card2 = cards[nativeNumber(t)];
      const workspace = nonempty(t.temporary) ? t.temporary : t.workspace;
      const cleanup2 = workspace?.kind === "temporary" && !workspace.removed;
      if (CLOSED.has(t.stage) && !cleanup2 && (!card2 || card2.status === t.stage)) {
        const rec = noticeFor(db, t.item);
        if (!rec || !["verify", "notified", "checking"].includes(rec.status)) {
          closed++;
          continue;
        }
      }
      items.push(classify2(db, t, card2, owner2, live, data));
    }
    for (const card2 of Object.values(cards)) {
      if (!known.has(card2.number) && !CLOSED.has(card2.status))
        items.push({ item: card2.number, status: "review", reason: "仅原生事项，核实原聊天，不重复建单" });
    }
    const pendingReports = db.all("SELECT data FROM config WHERE name LIKE ?", PREFIX + "%").map((r) => decodeLedger(r.data)).filter((r) => r.owner === owner2 && r.status === "reported" && !r.confirmed).map(({ item, notice, message: message3, outcome: outcome2, updated }) => ({ item, notice, message: message3, outcome: outcome2, updated }));
    return { items, starting, closed, pendingReports };
  });
}

// scheduler/recover_all.ts
var OUTCOMES = ["continued", "running", "waiting", "blocked", "done"];
function send(exe, n, record8, target2 = MANAGER) {
  const token = record8.notice;
  const text5 = "[RD-RECOVER] #" + n + " 恢复核对，notice=" + token + "。只处理本单，不分流。使用共享调度目录的 recover_all.cjs，在原协调会话执行 take <事项号> --notice <通知号> --message <本条原始消息ID>。仅领取成功后核实原 Run、在途、检查点及副作用，按原授权补缺。结果不明不重放。用 finish <事项号> --notice <通知号> --outcome <continued|running|waiting|blocked|done> 登记进展后，按本条消息关联回复一次真实结论。";
  const path2 = (0, import_node_path14.join)((0, import_node_os5.tmpdir)(), "rd-recover-" + token + ".txt");
  (0, import_node_fs12.writeFileSync)(path2, text5, { flag: "wx", mode: 384 });
  const receipt2 = cli(
    exe,
    "orchestration",
    "send",
    "--to",
    "bot:" + target2,
    "--chat",
    record8.signature[0],
    "--type",
    "question",
    "--subject",
    "核对 #" + n + " 中断现场",
    "--body-file",
    path2
  );
  const ids = new Set(dump(receipt2).match(/\bmsg_[\w-]+/g));
  ensure(ids.size === 1, "发送结果待核对");
  (0, import_node_fs12.unlinkSync)(path2);
  return [...ids][0];
}
function show2(exe, item) {
  const { item: card2 } = cli(exe, "bot", "item", "show", item);
  if (!card2) throw new ValueError("缺少对应原生卡");
  return card2;
}
function notify_one(exe, n, owner2, home2, listed, rev) {
  const [actor, live] = identity2(exe);
  ensure(actor.home && actor.id === home2 && (!actor.entry || actor.entry.id === owner2), "入口已变更");
  live.delete(home2);
  const card2 = show2(exe, listed.number);
  const key9 = PREFIX + n;
  const { row, rec } = withLedger(HOME, true, (db) => {
    check_owner(db, owner2);
    const data = readTasks(db);
    const t = data.find((t2) => t2.item === n);
    if (!t || t.rev !== rev) throw new ValueError("扫描后台账已变化");
    const row2 = classify2(db, t, card2, owner2, live, data);
    if (row2.status !== "inspect") return { row: row2 };
    ensure(card2.version === listed.version, "扫描后原生版本已变化");
    const rec2 = {
      item: n,
      status: "verify",
      notice: uid(),
      signature: signature2(t),
      owner: owner2,
      nativeVersion: card2.version,
      at: now()
    };
    put(db, key9, rec2);
    return { row: row2, rec: rec2 };
  });
  if (!rec) return row;
  let message3;
  try {
    message3 = send(exe, n, rec, actor.entry?.id);
  } catch (error) {
    if (error instanceof Exit) throw error;
    return { ...row, status: "verify", notice: rec.notice, reason: "投递结果未知，先核对原消息，禁止重发" };
  }
  return withLedger(HOME, true, (db) => {
    const current4 = noticeFor(db, n);
    if (!current4 || current4.notice !== rec.notice) throw new ValueError("恢复批次已变更");
    if (current4.status === "verify") {
      current4.status = "notified";
      current4.message = message3;
      put(db, key9, current4);
    }
    if (current4.outcome) row.outcome = current4.outcome;
    return { ...row, status: current4.status, notice: rec.notice, message: message3, reason: "原协调者回执为准" };
  });
}
function inspect_all(exe, notify2, item = null) {
  let live;
  let home2;
  let entry;
  const scoped = withLedger(HOME, false, (db) => publishedTeams(db).length > 0);
  const session = notify2 || scoped ? identity2(exe) : void 0;
  if (session) entry = session[0].entry;
  if (notify2 && session) {
    const [me, active2] = session;
    ensure(me.home, "仅原团队负责人 Home 可发起全局恢复");
    home2 = me.id;
    live = active2;
    live.delete(home2);
  } else {
    const { chats: chats2 } = cli(exe, "bot", "chats", "--bot", entry?.id ?? MANAGER);
    if (!Array.isArray(chats2)) throw new ValueError("未能核实岗位聊天");
    live = new Set(chats2.filter((c) => !c.closed && !c.home).map((c) => c.id));
  }
  const [owner2, cards] = inventory3(exe, entry?.name, entry?.id);
  const result3 = discover(owner2, cards, live);
  if (home2) {
    for (const [i, row] of result3.items.entries()) {
      if (row.status !== "inspect" || row.rev == null || item !== null && row.item !== item) continue;
      try {
        result3.items[i] = notify_one(exe, row.item, owner2, home2, cards[row.nativeNumber ?? row.item], row.rev);
      } catch (error) {
        if (error instanceof Exit) throw error;
        row.status = "review";
        row.reason = "核对失败或记录变化，先 scan 查明投递状态";
      }
    }
  }
  const counts = {};
  for (const row of result3.items) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return { ...result3, counts };
}
var proofStates = {
  absent: ["verify"],
  stopped: ["verify", "notified", "checking"],
  settled: ["reported"],
  stale: ["verify", "notified"]
};
function validMessage(id) {
  return !!id && /^msg_[\w-]+$/.test(id);
}
function transition(args) {
  const { item, action: action2, orca: orca2, proof: proof2, message: message3, outcome: outcome2 } = args;
  const [me, live] = identity2(orca2);
  const fromHome = action2 === "resolve" || action2 === "confirm";
  const prior = withLedger(HOME, false, (db) => {
    const rec = noticeFor(db, item);
    if (!rec || rec.notice !== args.notice) throw new ValueError("通知已失效或不存在");
    ensure(fromHome ? me.home : !me.home && me.id === rec.signature[0], "非本次恢复所属聊天");
    const ticket2 = address(db, item);
    ensure(
      (!me.entry || me.entry.id === rec.owner) && (!nativeOwner(ticket2) || nativeOwner(ticket2) === rec.owner),
      "仅原入口 Bot 可以核实这条恢复通知"
    );
    return { ...rec, number: nativeNumber(ticket2) };
  });
  const card2 = action2 === "take" || action2 === "resolve" && proof2 === "stale" ? show2(orca2, prior.number) : void 0;
  if (action2 === "take") {
    const run2 = prior.signature[1];
    const response = cli(orca2, "orchestration", "run-show", "--id", run2);
    const info = response.run ?? response;
    ensure((info.runId || info.id) === run2, "原 Run 不符");
  }
  return withLedger(HOME, true, (db) => {
    const rec = noticeFor(db, item);
    if (!rec || rec.notice !== args.notice) throw new ValueError("通知已更新");
    check_owner(db, rec.owner);
    const data = readTasks(db);
    const t = data.find((t2) => t2.item === item);
    if (!t) throw new ValueError("原单、Run 或版本已变化");
    const sig = signature2(t);
    const unchanged = (0, import_node_util16.isDeepStrictEqual)(sig, rec.signature);
    ensure(
      fromHome || (0, import_node_util16.isDeepStrictEqual)(sig.slice(0, 3), rec.signature.slice(0, 3)),
      "原单、Run 或版本已变化"
    );
    if (action2 === "take") {
      ensure(rec.status === "verify" || rec.status === "notified", "已领取或结案，不重复执行");
      if (!validMessage(message3) || rec.message != null && rec.message !== message3)
        throw new ValueError("需使用本次真实消息 ID");
      ensure(unchanged && card2?.version === rec.nativeVersion, "投递后状态变化，重新核对");
      const [state, reason] = disposition2(db, t, card2, rec.owner, live, data);
      ensure(state === "inspect", reason);
      rec.status = "checking";
      rec.message = message3;
    } else if (action2 === "finish") {
      ensure(rec.status === "checking", "未领取或已报告");
      ensure(OUTCOMES.includes(outcome2 ?? ""), "恢复结果无效");
      ensure(outcome2 !== "done" || t.stage === "done" && !t.externalClosure, "尚未完成验收");
      if (outcome2 === "running" || outcome2 === "continued") {
        ensure(!HOLD.has(t.stage) && !CLOSED.has(t.stage), "暂停或已结，不能报告续跑");
        const jobs = Object.values(t.jobs);
        if (outcome2 === "running")
          ensure(
            jobs.some((j) => j.ref),
            "缺少在途执行引用"
          );
        else
          ensure(
            !unchanged && !nonempty(t.checkStop) && jobs.every((j) => j.ref),
            "缺少续办进度或仍有待查派工"
          );
      }
      rec.status = "reported";
      rec.outcome = outcome2;
      rec.signature = sig;
    } else if (action2 === "confirm") {
      ensure(rec.status === "reported" && message3 === rec.message, "原恢复回执不匹配");
      rec.confirmed = true;
    } else {
      ensure(
        action2 === "resolve" && proof2 && Object.hasOwn(proofStates, proof2) && proofStates[proof2].includes(rec.status),
        "复核结论与原通知状态不符"
      );
      if (proof2 === "stopped" && rec.status === "verify") {
        if (!validMessage(message3)) throw new ValueError("需补充核实过的原消息 ID");
        rec.message = message3;
      }
      if (proof2 === "settled") ensure(rec.confirmed, "先核实并确认上轮报告");
      if (proof2 === "stale")
        ensure(
          !unchanged || card2?.number === prior.number && card2.owner?.botId === rec.owner && card2.version !== rec.nativeVersion,
          "通知未失效，请核实真实投递状态"
        );
      rec.status = "resolved";
      rec.proof = proof2;
    }
    rec.updated = now();
    put(db, PREFIX + item, rec);
    return {
      item,
      status: rec.status,
      ...rec.message && { message: rec.message },
      ...rec.outcome && { outcome: rec.outcome }
    };
  });
}

// scheduler/cli.ts
var import_node_path16 = require("node:path");
function options4(args) {
  const fields2 = {}, pos = [];
  for (let i = 0; i < args.length; i++) {
    const key9 = args[i];
    if (!key9.startsWith("--")) pos.push(key9);
    else if (key9 === "--precheck" || key9 === "--apply") fields2[key9.slice(2)] = true;
    else {
      ensure(
        [
          "--lang",
          "--phase",
          "--file",
          "--orca",
          "--sandbox",
          "--item",
          "--notice",
          "--message",
          "--outcome",
          "--proof",
          "--rev"
        ].includes(key9) && args[i + 1],
        "请检查命令参数",
        "invalid_arguments"
      );
      if (key9 === "--lang")
        ensure(
          !fields2.lang && ["zh", "en"].includes(args[i + 1]),
          "--lang 仅支持 zh 或 en",
          "invalid_arguments"
        );
      if (key9 === "--file") ensure(!fields2.file, "只允许一个 --file");
      fields2[key9.slice(2)] = args[++i];
    }
  }
  ensure(pos.length > 0 && pos.length <= 2, "请指定调度命令与事项或原消息编号", "invalid_arguments");
  return {
    ...fields2,
    action: pos[0],
    arg: pos[1] ?? null,
    orca: fields2.orca ? String(fields2.orca) : null,
    precheck: !!fields2.precheck,
    sandbox: fields2.sandbox ? Path(fields2.sandbox).resolve() : null
  };
}
function loadInput(name, opt) {
  if (!opt.file) return;
  const action2 = opt.action;
  const accepting = name === "coord" ? ["init", "open", "project", "focus", "resolve", "review", "recover"].includes(action2) : name === "rd" && (submission(action2) || [
    "act",
    "apply",
    "checkpoint",
    "strategy",
    "compare",
    "import-native",
    "account-clear",
    "related",
    "environment"
  ].includes(action2));
  ensure(accepting, "该命令不接收 --file");
  if (action2 === "apply") ensure(!opt.arg || opt.arg === "-", "请在 --file 和内联 JSON 中选择一种");
  try {
    opt.inputText = new TextDecoder("utf-8", { fatal: true }).decode((0, import_node_fs13.readFileSync)(opt.file));
  } catch {
    throw new ValueError("无法读取 --file，请检查文件路径及 UTF-8 编码", "invalid_file");
  }
  ensure(!opt.inputText.includes("\0"), "--file 需要 UTF-8 JSON 文件");
  parse2(opt.inputText);
}
function team(opt) {
  ensure(!opt.apply || opt.action === "restore-cases", "--apply 仅用于恢复定义");
  if (opt.action === "overview") return overview(opt.sandbox ?? HOME);
  if (opt.action === "summary") {
    ensure(
      /^[1-9]\d*$/.test(opt.arg ?? "") && Number.isSafeInteger(Number(opt.arg)),
      "需要原事项编号",
      "invalid_item"
    );
    return summaryReport(opt.sandbox, Number(opt.arg), opt.phase);
  }
  const valid4 = "overview summary publish act next resolve-decision decision-result commit code-review test-plan test-results strategy compare efficiency deliveries related environment apply routes list context stats show history board pending import-native refresh-native accounts account-clear observe checkpoint handoff handover patrol restore-cases".split(
    " "
  );
  ensure(valid4.includes(opt.action), "未知命令，可用 " + valid4.join(", "), "invalid_arguments");
  if (opt.action === "refresh-native") {
    ensure(
      !opt.sandbox && !opt.precheck && opt.arg?.trim(),
      "请在本机提供当前团队入口 Bot 的名称",
      "invalid_arguments"
    );
    const [botId, cards] = inventory3(opt.orca, opt.arg.trim());
    return execute({
      ...opt,
      action: "import-native",
      arg: null,
      inputText: dump({ botId, items: Object.values(cards) })
    });
  }
  if (opt.action === "publish") {
    ensure(!opt.sandbox && !opt.precheck && /^[1-9]\d*$/.test(opt.arg ?? ""), "仅限原审查会话按指定事项执行");
    const item = Number(opt.arg), file = (0, import_node_path15.join)(String(HOME), "state.sqlite");
    const { reviewer, chat } = publicationActor(file, item);
    const roster = cli(opt.orca, "bot", "list");
    ensure(matchesBinding(roster.bots, reviewer.name, reviewer.id), "核实独立审查岗位身份");
    const listing = cli(opt.orca, "bot", "chats", "--bot", reviewer.name);
    const active2 = listing.chats.filter(
      (c) => c.self && !c.home && !c.closed
    );
    ensure(
      listing.bot === reviewer.name && active2.length === 1 && active2[0].id === chat,
      "请回到本次审查原会话"
    );
    return executePush(file, item, active2[0].id);
  }
  if (opt.action === "restore-cases") {
    const id = Number(opt.arg), rev = Number(opt.rev);
    ensure(
      Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(rev) && rev >= 0,
      "需要原事项编号和 --rev"
    );
    const db = ledger(opt.sandbox || HOME, !!opt.apply);
    try {
      const result3 = recoverCases(db, id, rev, !!opt.apply);
      db.finish(true);
      return result3;
    } catch (e) {
      db.finish(false);
      throw e;
    }
  }
  if (["next", "act"].includes(opt.action)) {
    ensure(/^[1-9]\d*$/.test(opt.arg || ""), "需要原事项编号", "invalid_item");
    return run(
      opt,
      opt.action === "act" ? actInput(parse2(opt.inputText ?? stdin.read())) : {},
      execute
    );
  }
  return execute(opt);
}
function router(opt) {
  ensure(
    !opt.sandbox && "open init here mine overview project resolve focus recover reconcile projects review".split(" ").includes(opt.action),
    "请核对协调命令",
    "invalid_arguments"
  );
  return main(opt);
}
function recover2(opt) {
  ensure(
    !opt.sandbox && ["scan", "notify", "take", "finish", "confirm", "resolve"].includes(opt.action),
    "请核对恢复命令",
    "invalid_arguments"
  );
  if (opt.item !== void 0) ensure(opt.action === "notify" && /^[1-9]\d*$/.test(opt.item), "请核对通知范围");
  if (["scan", "notify"].includes(opt.action))
    return inspect_all(opt.orca, opt.action === "notify", opt.item ? Number(opt.item) : null);
  ensure(opt.notice && opt.arg && /^[1-9]\d*$/.test(opt.arg), "需要原事项和恢复通知编号");
  ensure(!["take", "confirm"].includes(opt.action) || opt.message, "请指定消息编号");
  ensure(opt.action !== "finish" || OUTCOMES.includes(opt.outcome ?? ""), "恢复结果无效");
  ensure(
    opt.action !== "resolve" || ["absent", "stopped", "settled", "stale"].includes(opt.proof ?? ""),
    "缺少复核结论"
  );
  return transition({ ...opt, item: Number(opt.arg), message: opt.message ?? null });
}
function main2(name = (0, import_node_path16.basename)(process.argv[1], ".cjs"), argv = process.argv.slice(2)) {
  const index = argv.indexOf("--lang");
  const lang = (index >= 0 ? argv[index + 1] : process.env.PODWEFT_LANG) === "en" ? "en" : "zh";
  try {
    const help = name === "rd" ? submissionHelp(argv, lang) : void 0;
    if (help) return console.log(dump(help));
    const opt = options4(argv);
    opt.lang = lang;
    if (opt.phase) ensure(name === "rd" && opt.action === "summary", "--phase 仅用于 summary");
    loadInput(name, opt);
    const out = name === "coord" ? router(opt) : name === "recover_all" ? recover2(opt) : team(opt);
    if (out != null) console.log(dump(out));
    if (name === "coord") {
      const rows = Array.isArray(out) ? out : out && typeof out === "object" && "wakes" in out && Array.isArray(out.wakes) ? out.wakes : [];
      if (rows.some((x) => x?.error)) process.exitCode = 2;
    }
  } catch (e) {
    if (e instanceof Exit) {
      process.exitCode = e.status;
      return;
    }
    console.log(dump(failure2(e, lang)));
    process.exitCode = 2;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  main
});
