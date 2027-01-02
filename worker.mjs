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
var normalize = (text5) => text5.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
var skillId = (id) => /^[a-z][a-z0-9-]{0,59}$/.test(id) && !/^(?:con|nul|prn|aux|lpt\d|com\d)$/.test(id);
var valid = (id) => typeof id === "string" && Object.hasOwn(catalog, id);
function check(id, raw, team2 = false) {
  if (!(team2 ? skillId(id) : valid(id)) || typeof raw !== "string" || raw.length > 58e3)
    throw Error("invalid skill");
  const text5 = normalize(raw);
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(text5);
  if (!parts || !parts[2].trim() || parts[1].match(/^name:[ \t]*(.+)$/m)?.[1].trim() !== id || !/^description:[ \t]+\S/m.test(parts[1]) || parts[1].match(/^name:/gm)?.length !== 1 || parts[1].match(/^description:/gm)?.length !== 1)
    throw Error("invalid metadata");
  return text5;
}

// library.ts
import {
  readFile,
  readdir,
  realpath,
  lstat,
  mkdir,
  writeFile,
  rename,
  unlink,
  cp,
  symlink
} from "node:fs/promises";
import { join, dirname, relative, isAbsolute } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
var root = fileURLToPath(new URL("./skills/", import.meta.url));
var skillRoot = root;
var digest = (text5) => createHash("sha256").update(text5).digest("hex");
var pathFor = (folder, id) => join(folder, id, "SKILL.md");
async function maybe(f) {
  try {
    return normalize(await readFile(f, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
async function mounts(home) {
  const dir = join(home, ".orca", "bots"), rows = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    try {
      const base = join(dir, entry.name);
      const bot = JSON.parse(await readFile(join(base, "bot.json"), "utf8"));
      if (!bot.name || !bot.id) continue;
      const skills = [], shared = [];
      const privateSkills = {};
      const installed = await readdir(join(base, "skills")).catch(() => []);
      for (const id of installed.filter((name) => valid(name) || skillId(name))) {
        const m = await realpath(pathFor(join(base, "skills"), id)).catch(() => null);
        if (!m) continue;
        const rel = relative(join(home, ".orca-rd", "teams"), m).split(/[\\/]/);
        if (rel.length === 4 && /^[a-f0-9]{32}$/.test(rel[0]) && rel[1] === "skills" && rel[2] === id && rel[3] === "SKILL.md")
          privateSkills[id] = rel[0];
        else if (!valid(id)) continue;
        skills.push(id);
        if (m === await realpath(pathFor(join(home, ".agents", "skills"), id)).catch(() => null))
          shared.push(id);
      }
      rows.push({
        name: bot.name,
        id: bot.id,
        skills,
        shared,
        ...Object.keys(privateSkills).length ? { privateSkills } : {}
      });
    } catch {
    }
  }
  return rows;
}
function library(home, storage, onSchedulerInstall) {
  const active = join(home, ".agents", "skills");
  async function read2(id) {
    if (!valid(id)) throw Error("unknown");
    const builtin = check(id, await maybe(pathFor(root, id)));
    const f = pathFor(active, id);
    const resolved = await realpath(f).catch(() => null);
    const rel = resolved ? relative(active, resolved) : "";
    if (resolved && (isAbsolute(rel) || rel.startsWith("..") || rel !== join(id, "SKILL.md")))
      throw Error("external link");
    const local = await maybe(f);
    const override = await storage.get("skill." + id);
    const text5 = override?.text ?? builtin;
    return {
      id,
      builtin,
      text: text5,
      local,
      custom: text5 !== builtin,
      rev: digest(JSON.stringify([builtin, local, text5]))
    };
  }
  async function update({
    id,
    rev,
    op,
    text: text5
  }) {
    const current2 = await read2(id);
    if (!rev || rev !== current2.rev) return { conflict: true };
    if (op === "reset") await storage.delete("skill." + id);
    else if (op === "save") {
      const clean = check(id, text5);
      if (clean === current2.builtin) await storage.delete("skill." + id);
      else await storage.set("skill." + id, { text: clean });
    } else throw Error("invalid operation");
    return read2(id);
  }
  async function apply({ id, rev, confirmed: confirmed2, missingOnly }) {
    const value = await read2(id);
    if (!confirmed2 || rev !== value.rev || missingOnly && value.local !== null) return { conflict: true };
    const text5 = check(id, value.text), target = pathFor(active, id);
    await mkdir(active, { recursive: true });
    if (await realpath(active) !== active) throw Error("redirected skill root");
    if (value.local === null) {
      if (await lstat(dirname(target)).catch(() => null)) throw Error("existing skill directory");
      const stage = join(active, ".podweft-" + randomUUID());
      await cp(join(root, id), stage, { recursive: true, force: false, errorOnExist: true });
      await writeFile(join(stage, "SKILL.md"), text5);
      await rename(stage, dirname(target));
      if (id === "rd-orchestrator") await onSchedulerInstall?.();
    } else if (text5 !== value.local) {
      const tmp = target + "." + randomUUID() + ".tmp";
      try {
        await writeFile(tmp, text5, { flag: "wx" });
        if ((await read2(id)).rev !== rev) return { conflict: true };
        await rename(tmp, target);
      } finally {
        await unlink(tmp).catch(() => {
        });
      }
    }
    return read2(id);
  }
  return { read: read2, update, apply };
}
async function setMount(home, { botId, id, attach, confirmed: confirmed2 }) {
  if (!valid(id) || confirmed2 !== true || typeof attach !== "boolean" || typeof botId !== "string")
    throw Error("invalid request");
  const dir = await botSkills(home, botId, attach);
  const local = join(home, ".agents", "skills", id), link = join(dir, id);
  if (await realpath(local) !== local) throw Error("unexpected path");
  if (!await maybe(join(local, "SKILL.md"))) throw Error("missing skill");
  const stat2 = await lstat(link).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (attach) {
    if (stat2) throw Error("already exists");
    await symlink(local, link, process.platform === "win32" ? "junction" : "dir");
  } else {
    if (!stat2?.isSymbolicLink() || await realpath(link) !== local) throw Error("not shared");
    await unlink(link);
  }
  return { changed: true };
}
async function botSkills(home, botId, create = false) {
  const agents = join(home, ".orca", "bots");
  const roots = [];
  for (const entry of await readdir(agents, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const base = join(agents, entry.name);
    try {
      if (JSON.parse(await readFile(join(base, "bot.json"), "utf8")).id === botId) roots.push(base);
    } catch {
    }
  }
  if (roots.length !== 1 || await realpath(roots[0]) !== roots[0]) throw Error("unknown Bot");
  const dir = join(roots[0], "skills");
  if (create) await mkdir(dir, { recursive: true });
  if (await realpath(dir) !== dir) throw Error("redirected directory");
  return dir;
}

// host/team-skills.ts
import { existsSync as existsSync4 } from "node:fs";
import {
  lstat as lstat2,
  realpath as realpath2,
  mkdir as mkdir2,
  symlink as symlink2,
  unlink as unlink2,
  readFile as readFile2,
  rename as rename2,
  cp as cp2,
  writeFile as writeFile2,
  rm
} from "node:fs/promises";
import { join as join3 } from "node:path";

// host/mac.ts
import { existsSync } from "node:fs";
import { posix, win32 } from "node:path";
function macProfile(home, exists = existsSync) {
  const base = posix.join(home, "Library", "Application Support");
  const normal = posix.join(base, "Orca");
  const lower = posix.join(base, "orca");
  return !exists(normal) && exists(lower) ? lower : normal;
}
function macCliPaths(home, execPath) {
  const bundle = execPath.match(/^(.+?\.app\/Contents)\//)?.[1];
  const roots = bundle ? [bundle] : ["/Applications", posix.join(home, "Applications")].map((p) => posix.join(p, "Orca.app/Contents"));
  return roots.map((p) => posix.join(p, "Resources/bin/orca"));
}
function nodeDirectories(path2, platform = process.platform) {
  const paths = platform === "win32" ? win32 : posix;
  const dirs = path2.split(paths.delimiter).filter((d) => paths.isAbsolute(d));
  if (platform === "darwin") dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  return [...new Set(dirs)];
}

// engine/platform-path.ts
import { realpathSync } from "node:fs";
import { relative as relative2 } from "node:path";
function expandSystemPath(path2) {
  if (process.platform === "darwin") {
    const root2 = path2.match(/^\/(var|tmp)(?=\/|$)/)?.[0];
    if (root2)
      try {
        if (realpathSync.native(root2) === "/private" + root2) return "/private" + path2;
      } catch {
      }
    return path2;
  }
  if (process.platform !== "win32" || !/~\d+(?:\.[^\\/]*)?(?:[\\/]|$)/.test(path2)) return path2;
  try {
    if (relative2(path2, realpathSync(path2))) return path2;
    return realpathSync.native(path2);
  } catch {
    return path2;
  }
}

// engine/codec.ts
function decodeLedger(raw) {
  return JSON.parse(raw, (_key, value, ctx) => {
    const literal2 = ctx?.source;
    return typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value) && literal2 && /^-?\d+$/.test(literal2) ? BigInt(literal2) : value;
  });
}
function encodeLedger(value, options2 = {}) {
  const encode2 = (v) => {
    if (v == null) return "null";
    if (typeof v === "bigint") return v.toString();
    if (Array.isArray(v) || v instanceof Set) return "[" + Array.from(v, encode2).join(", ") + "]";
    if (typeof v === "object") {
      if ("toJSON" in v && typeof v.toJSON === "function") return encode2(v.toJSON());
      const record3 = v;
      const keys = Object.keys(record3);
      if (options2.sortKeys) keys.sort();
      return "{" + keys.map((k) => encode2(k) + ": " + encode2(record3[k])).join(", ") + "}";
    }
    const encoded = JSON.stringify(v);
    return options2.escapeUnicode === false ? encoded : encoded.replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  };
  return encode2(value);
}
var canonicalJson = (value) => encodeLedger(value, { sortKeys: true });

// engine/store.ts
import { DatabaseSync } from "node:sqlite";
import { createHash as createHash2, randomUUID as randomUUID2 } from "node:crypto";
import {
  closeSync,
  existsSync as existsSync2,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { dirname as dirname2, join as join2 } from "node:path";
function locations(profile, roaming) {
  const home = expandSystemPath(profile);
  const base = join2(home, ".orca-rd");
  const cache = roaming === void 0 && process.platform === "darwin" ? macProfile(home) : join2(roaming === void 0 ? join2(home, "AppData", "Roaming") : expandSystemPath(roaming), "Orca");
  return { home, base, db: join2(base, "state.sqlite"), cache };
}
var entries = (v) => Object.entries(v || {});
var values = (v) => Object.values(v || {});
var any = (v) => v && typeof v === "object" ? Object.keys(v).length > 0 : !!v;
var digest2 = (s) => createHash2("sha256").update(s).digest("hex");
var uid = () => randomUUID2().replaceAll("-", "");
var iso = (stamp = Date.now()) => new Date(stamp).toISOString().replace(/\.000Z$/, "Z").replace(/(\.\d{3})Z$/, (_, d) => d + "000Z").replace("Z", "+00:00");
function jsonFile(path2) {
  try {
    const value = JSON.parse(readFileSync(path2, "utf8").replace(/^\uFEFF/, ""));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {
  }
  return {};
}
function writeFileAtomic(path2, data) {
  const tmp = join2(dirname2(path2), ".pw-" + uid() + ".tmp");
  const fd = openSync(tmp, "wx", 384);
  try {
    try {
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path2);
  } finally {
    if (existsSync2(tmp)) unlinkSync(tmp);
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
  has(table) {
    return !!this.one("SELECT 1 FROM sqlite_master WHERE name=?", table);
  }
  columns(table) {
    return new Set(this.all("PRAGMA table_info(" + table + ")").map((r) => r.name));
  }
  tickets() {
    return this.all("SELECT data FROM tickets").map((r) => decodeLedger(r.data));
  }
  put(key6, value) {
    this.run("INSERT OR REPLACE INTO config(name,data) VALUES(?,?)", key6, JSON.stringify(value));
  }
};
function withDb(path2, work, mode = "read", readTimeoutMs = 450) {
  if (mode !== "create" && !existsSync2(path2)) throw Error("台账不存在");
  const ro = mode === "read";
  const con = new DatabaseSync(path2, { readOnly: ro });
  try {
    con.exec(
      ro ? "PRAGMA busy_timeout=" + Math.max(0, Math.trunc(readTimeoutMs)) + ";PRAGMA query_only=ON;BEGIN" : "PRAGMA busy_timeout=3000;BEGIN IMMEDIATE"
    );
    const result2 = work(new Store(con));
    if (result2 instanceof Promise) throw Error("Database transactions must be synchronous");
    con.exec("COMMIT");
    return result2;
  } finally {
    con.close();
  }
}
function createLedgerTables({ db }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT);CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER);CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT);"
  );
}
function initialize(p) {
  mkdirSync(p.base, { recursive: true });
  try {
    closeSync(openSync(p.db, "wx", 384));
  } catch (e) {
    if (e.code === "EEXIST") return { created: false };
    throw e;
  }
  withDb(p.db, createLedgerTables, "create");
  return { created: true };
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
var OPS = {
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
var valid2 = (x) => typeof x === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(x);
function ownership(t) {
  const links = /* @__PURE__ */ new Map();
  for (const c of [t.coordinatorChat, ...t.coordinatorHistory || []]) if (valid2(c)) links.set(c, LEAD);
  for (const [role3, id] of Object.entries(t.chats || {})) if (valid2(id)) links.set(id, role3);
  return links;
}
function text(s, n = 120, multiline = false) {
  const v = String(s || "").trim().replace(/\r\n?/g, "\n").replace(multiline ? /[^\S\n]+/g : /\s+/g, " ");
  if (/(?:bearer\s|sk-[a-z0-9_-]{10}|(?:password|passwd|authorization|cookie|token|密码|密钥|api.?key)\s*[=:：]|https?:\/\/[^/\s]*@)/i.test(
    multiline ? v.replace(/\s+/g, " ") : v
  ))
    return "含敏感信息，已省略";
  return v.replace(/(https?:\/\/[^\s?]+)\?\S+/g, "$1").slice(0, n);
}
function display(s, n, multiline = false) {
  return text(s, n, multiline).replace(/(?:(?<![a-z])[a-z]:[/\\]|file:\/\/\/|\/Users\/|\/home\/)[^\s，。；]*/gi, "本地文件").replace(/https?:\/\/[^\s，。；]+/gi, "链接").replace(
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

// engine/binding-policy.ts
var assignmentKey = (r) => r.id === "r0" ? LEAD : r.roleKey === "custom" ? "custom:" + r.name.trim() : r.roleKey || r.name;
var customRole = (role3) => /^custom:[^:\r\n]{1,60}$/u.test(role3);
function conflict(role3, others, sameTeam) {
  if (!role3.bot) return;
  const key6 = assignmentKey(role3);
  if (role3.id && role3.id !== "r0" && key6 === LEAD) return "entry";
  const matching = others.filter((r) => r.bot === role3.bot && r !== role3);
  if (!matching.length) return;
  if (matching.some((r) => key6 === LEAD !== (assignmentKey(r) === LEAD))) return "entry";
  const independent = (fn) => fn === "代码审查工程师" || fn === "测试工程师";
  if (matching.some(
    (r) => (sameTeam || key6 !== assignmentKey(r)) && (independent(key6) || independent(assignmentKey(r)))
  ))
    return "independent";
  if (!sameTeam) return;
  if (key6 === LEAD) return "entry";
  if ([role3, ...matching].filter((r) => r.allowShared !== true).length > 1) return "shared";
}
function issues(templates) {
  const result2 = /* @__PURE__ */ new Map();
  const seen = /* @__PURE__ */ new Map();
  for (const [team2, t] of templates.entries()) {
    for (const role3 of t.roles ?? []) {
      if (!role3.bot) continue;
      const key6 = [team2, role3.id, role3.bot];
      if (role3.id && role3.id !== "r0" && assignmentKey(role3) === LEAD)
        result2.set(JSON.stringify(key6), "entry");
      const previous2 = seen.get(role3.bot) ?? [];
      for (const p of previous2) {
        const reason = conflict(role3, [p.role], p.team === team2);
        if (reason) result2.set(JSON.stringify([...key6, p.team, p.role.id]), reason);
      }
      previous2.push({ team: team2, role: role3 });
      seen.set(role3.bot, previous2);
    }
  }
  return result2;
}
function newBindingIssue(templates, prior = []) {
  const next = issues(templates);
  if (!next.size) return;
  const old = issues(prior);
  for (const [key6, reason] of next) if (old.get(key6) !== reason) return reason;
}

// engine/domain-error.ts
var DomainError = class extends Error {
};

// engine/team-scope.ts
import { existsSync as existsSync3 } from "node:fs";

// engine/role-binding.ts
function customBinding(t, role3) {
  return customRole(role3) && !!t.teamScope?.general && Object.hasOwn(t.teamScope.bots, role3);
}
function botName(t, role3) {
  const scope = t.teamScope;
  if (!scope || role3 === "Worker") return role3;
  if (role3 === LEAD) return scope.bots[LEAD]?.name ?? LEAD;
  if (!ROLES.has(role3) && !customBinding(t, role3) || !Object.hasOwn(scope.bots, role3))
    throw new DomainError("当前团队未发布该岗位的 Bot 绑定，请先核实分工");
  return scope.bots[role3].name;
}
function matchesBinding(bots, name, id) {
  const matches3 = bots.filter((b) => b.name === name);
  return matches3.length === 1 && !matches3[0].paused && (!id || matches3[0].id === id);
}

// engine/team-scope.ts
var implicitKey = "podweft:implicit-team";
var defaultKey = "podweft:default-team";
var key = (team2) => "podweft:bindings:" + team2;
function get(db, k) {
  return db.one("SELECT data FROM config WHERE name=?", k)?.data;
}
function defaultTeam(db) {
  const data = get(db, defaultKey);
  return data ? JSON.parse(data) : void 0;
}
function status(db, name) {
  const data = get(db, key(name)), scope = data ? JSON.parse(data) : void 0;
  const current2 = defaultTeam(db);
  return {
    revision: scope?.revision ?? 0,
    ...scope ? { scope } : {},
    ...current2 ? { defaultTeam: current2 } : {}
  };
}
function teamSettings(file2, name) {
  return existsSync3(file2) ? withDb(file2, (db) => status(db, name)) : { revision: 0, error: "missing" };
}
function publishedTeams(db) {
  return db.all("SELECT data FROM config WHERE name LIKE 'podweft:bindings:%'").map((r) => JSON.parse(r.data));
}
function publishTeam(file2, config3, input, bots) {
  if (!existsSync3(file2)) return { revision: 0, error: "missing" };
  if (!config3 || input.confirmed !== true || input.version !== config3.version || !Number.isSafeInteger(input.team))
    return { revision: 0, error: "stale" };
  const team2 = config3.settings.teams[input.team], roles = config3.settings.templates[input.team]?.roles;
  if (!team2?.trim() || !Array.isArray(roles) || config3.settings.teams.filter((x) => x === team2).length !== 1)
    return { revision: 0, error: "invalid" };
  return withDb(
    file2,
    (db) => {
      const old = status(db, team2);
      if (old.revision !== input.revision) return { ...old, error: "stale" };
      const bindings = {};
      const other = publishedTeams(db).filter((t) => t.team !== team2);
      const running = db.all(
        "SELECT DISTINCT json_extract(data,'$.teamScope') scope FROM tickets WHERE json_extract(data,'$.stage') NOT IN ('done','canceled') AND json_extract(data,'$.teamScope') IS NOT NULL"
      ).map((r) => JSON.parse(r.scope));
      const rolesInUse = [...other, ...running].flatMap(
        (s) => Object.entries(s.bots).map(([name, b]) => ({ name, bot: b.id, on: true }))
      );
      const drafts = config3.settings.templates.flatMap((t, i) => i === input.team ? [] : t.roles ?? []);
      const legacy = get(db, "bot");
      if (legacy && db.one(
        "SELECT 1 FROM tickets WHERE json_extract(data,'$.teamScope') IS NULL AND json_extract(data,'$.stage') NOT IN ('done','canceled') LIMIT 1"
      ))
        rolesInUse.push({ name: LEAD, bot: legacy, on: true });
      for (const r of roles) {
        const issue2 = conflict(r, roles, true) ?? conflict(r, drafts, false) ?? conflict(r, rolesInUse, false);
        if (issue2) return { ...old, error: issue2 };
      }
      const { teamId, tags, general } = config3.settings.templates[input.team];
      const capabilities2 = {};
      for (const role3 of roles) {
        if (!role3.on || !role3.bot) continue;
        const fn = assignmentKey(role3);
        if (general && fn !== LEAD && (!customRole(fn) || role3.roleKey !== "custom"))
          return { ...old, error: "invalid" };
        if (!ROLES.has(fn) && !general) continue;
        if (general) capabilities2[fn] = role3.skills ?? [];
        const bot = bots.find((b) => b.id === role3.bot);
        if (!bot?.id || !bot.name || !matchesBinding(bots, bot.name, bot.id) || Object.hasOwn(bindings, fn))
          return { ...old, error: "conflict" };
        if (fn === LEAD && role3.id && role3.id !== "r0") return { ...old, error: "lead" };
        bindings[fn] = { id: bot.id, name: bot.name };
      }
      if (!bindings[LEAD]) return { ...old, error: "lead" };
      const scope = {
        team: team2,
        ...general ? { general: true, capabilities: capabilities2 } : {},
        ...teamId ? { teamId } : {},
        ...tags?.length ? { tags } : {},
        bots: bindings,
        revision: old.revision + 1
      };
      db.put(key(team2), scope);
      if (!old.defaultTeam || input.makeDefault === true) db.put(defaultKey, team2);
      return status(db, team2);
    },
    "write"
  );
}
function resolveTeam(db, requested) {
  const name = requested ?? defaultTeam(db);
  if (name === void 0) return;
  if (typeof name !== "string" || !name.trim()) throw new DomainError("团队名称无效");
  const scope = status(db, name).scope;
  if (!scope) throw new DomainError("请先在 Podweft 发布目标团队的岗位绑定");
  return scope;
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
function putPolicy(db, base, team2, value) {
  db.put(base + ":" + team2, value);
  if (!defaultTeam(db) && !get(db, implicitKey)) db.put(implicitKey, team2);
}

// host/team-skills.ts
var symlinkType = process.platform === "win32" ? "junction" : "dir";
var info = (path2) => lstat2(path2).catch((e) => {
  if (e.code !== "ENOENT") throw e;
  return null;
});
var legacyId = (name) => digest2("podweft:team:" + name).slice(0, 32);
function teamKey(settings3, name) {
  const id = settings3.templates[settings3.teams.indexOf(name)]?.teamId ?? legacyId(name);
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error("invalid team");
  return id;
}
function validateIds(settings3, prior) {
  const keys = /* @__PURE__ */ new Set();
  for (const [index2, name] of settings3.teams.entries()) {
    const template2 = settings3.templates[index2];
    const id = template2.teamId ?? legacyId(name);
    if (!name.trim() || settings3.teams.indexOf(name) !== index2 || keys.has(id) || !/^[a-f0-9]{32}$/.test(id))
      return false;
    if (prior?.teams.includes(name) && id !== teamKey(prior, name)) return false;
    if (prior?.teams.some((priorName, k) => priorName !== name && prior.templates[k].teamId === id))
      return false;
    keys.add(id);
    template2.teamId = id;
  }
  return !prior || prior.teams.every((name) => settings3.teams.includes(name));
}
function otherOwners(paths, settings3, selected, bot) {
  const others = new Set(
    settings3.teams.filter(
      (name, k) => name !== selected && settings3.templates[k].roles?.some((r) => r.bot === bot)
    )
  );
  if (existsSync4(paths.db))
    withDb(paths.db, (db) => {
      const live = db.all(
        "SELECT DISTINCT json_extract(data,'$.teamScope') scope FROM tickets WHERE json_extract(data,'$.stage') NOT IN ('done','canceled') AND json_extract(data,'$.teamScope') IS NOT NULL"
      );
      for (const scope of [
        ...publishedTeams(db),
        ...live.map((row) => JSON.parse(row.scope))
      ])
        if (scope.team !== selected && Object.values(scope.bots).some((binding) => binding.id === bot))
          others.add(scope.team);
    });
  return [...others];
}
var own = (id) => Object.hasOwn(catalog, id);
var businessGuides = /* @__PURE__ */ new Set([
  "context-manager",
  "resource-manager",
  "progress-report",
  "task-recovery",
  "approval-manager",
  "rd-orchestrator"
]);
var builtTags = (id) => businessGuides.has(id) ? ["通用协作"] : ["研发"];
var generalFolder = join3(skillRoot, "..", "general-guides");
async function teamLibrary(paths, storage, selected) {
  const saved = await storage.get("configuration");
  const settings3 = saved?.settings ?? { teams: [selected], templates: [{ roles: [] }] };
  const index2 = settings3.teams.indexOf(selected);
  if (index2 < 0) throw Error("unknown team");
  const team2 = settings3.templates[index2], key6 = teamKey(settings3, selected);
  const isGuide = (id) => !!team2.general && businessGuides.has(id);
  const prefix = "teamSkills." + key6;
  const drafts = structuredClone(await storage.get(prefix) ?? {});
  const base = library(paths.home, storage);
  const folder = join3(paths.base, "teams", key6, "skills");
  const targets = (id) => [
    ...new Set(team2.roles?.filter((r) => r.on && r.bot && r.skills.includes(id)).map((r) => r.bot) ?? [])
  ];
  const ids = [.../* @__PURE__ */ new Set([...Object.keys(catalog), ...Object.keys(drafts)])];
  const tags = (id) => drafts[id]?.tags ?? (own(id) ? builtTags(id) : ["自定义"]);
  async function create(id, description) {
    if (!skillId(id) || Object.hasOwn(Object.prototype, id) || ids.includes(id) || !description.trim() || description.length > 240 || /[\r\n]/.test(description))
      return { created: false };
    drafts[id] = {
      initial: "---\nname: " + id + "\ndescription: " + JSON.stringify(description.trim()) + "\n---\n\n" + description.trim() + "\n"
    };
    await storage.set(prefix, drafts);
    return { created: true };
  }
  async function read2(id, details = true) {
    if (!skillId(id) || !ids.includes(id)) throw Error("unknown skill");
    const guide = isGuide(id);
    const original = own(id) && !guide ? await base.read(id) : null;
    const builtin = guide ? check(id, await readFile2(join3(generalFolder, id + ".md"), "utf8")) : original?.builtin ?? drafts[id]?.initial;
    if (!builtin) throw Error("missing skill");
    const inherited = original?.text ?? builtin;
    const text5 = drafts[id]?.text ?? inherited;
    const dest = targets(id);
    const file2 = join3(folder, id, "SKILL.md");
    const activePath = await realpath2(file2).catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    if (activePath && activePath !== file2) throw Error("redirected skill file");
    const active = activePath ? await readFile2(activePath, "utf8") : null;
    const local = guide ? active : original?.local ?? null;
    const value = {
      id,
      guide,
      retained: !!team2.general && (Object.hasOwn(drafts, id) || active !== null),
      text: text5,
      builtin: inherited,
      local,
      extra: !own(id),
      custom: text5 !== inherited,
      inherited: !!original?.custom,
      tags: tags(id),
      rev: digest2(JSON.stringify([key6, id, guide, text5, inherited, local, tags(id), dest, active]))
    };
    if (!details) return value;
    const bots = await mounts(paths.home);
    const conflicts = dest.flatMap((bot) => otherOwners(paths, settings3, selected, bot));
    for (const bot of bots)
      if (bot.privateSkills?.[id] === key6 && !dest.includes(bot.id)) conflicts.push(bot.name);
    const names3 = dest.map((bot) => bots.find((b) => b.id === bot)?.name ?? bot);
    const applied = !!dest.length && dest.every((bot) => {
      const b = bots.find((row) => row.id === bot);
      return b?.privateSkills?.[id] === key6 ? active === text5 : !guide && !!b?.shared.includes(id) && local === text5;
    });
    return { ...value, applied, targets: names3, conflicts: [...new Set(conflicts)] };
  }
  async function update(x) {
    const { id, rev, op } = x;
    const before = await read2(id, false);
    if (rev !== before.rev) return { conflict: true };
    const entry = { ...drafts[id] };
    if (op === "reset") {
      delete entry.text;
      delete entry.tags;
    } else if (op === "save") {
      const text5 = check(id, x.text, true);
      if (text5 !== before.builtin) entry.text = text5;
      else delete entry.text;
      if (x.tags) entry.tags = [...new Set(x.tags.map((x2) => x2.trim()).filter(Boolean))];
    } else throw Error("unknown op");
    if (Object.keys(entry).length) drafts[id] = entry;
    else delete drafts[id];
    await storage.set(prefix, drafts);
    return read2(id);
  }
  async function apply(id, rev, missingOnly = false, onlyBot) {
    const current2 = await read2(id);
    const dest = targets(id);
    if (current2.rev !== rev || !dest.length || !("conflicts" in current2) || current2.conflicts?.length)
      return { conflict: true };
    if (missingOnly && (!current2.guide || current2.custom || current2.local !== null && current2.local !== current2.text))
      return { conflict: true };
    if (onlyBot && (!missingOnly || !dest.includes(onlyBot))) return { conflict: true };
    const text5 = check(id, current2.text, true);
    const shared = join3(paths.home, ".agents", "skills", id);
    const privateDir = join3(folder, id);
    const links = [];
    for (const bot of onlyBot ? [onlyBot] : dest) {
      const path2 = join3(await botSkills(paths.home, bot, true), id);
      const stat2 = await info(path2);
      if (stat2 && (missingOnly || !stat2.isSymbolicLink())) return { conflict: true };
      const original = stat2 ? await realpath2(path2) : null;
      if (original && original !== privateDir && original !== shared) return { conflict: true };
      links.push({ path: path2, original });
    }
    for (const dir of [paths.base, join3(paths.base, "teams"), join3(paths.base, "teams", key6), folder]) {
      await mkdir2(dir, { recursive: true });
      if (await realpath2(dir) !== dir) throw Error("redirected skill directory");
    }
    const old = await info(privateDir);
    if (old && (!old.isDirectory() || await realpath2(privateDir) !== privateDir)) return { conflict: true };
    if (missingOnly && old && current2.local === null) return { conflict: true };
    const stage = join3(folder, ".stage-" + uid());
    const prior = join3(folder, ".prior-" + uid());
    const changed = [];
    let swapped = false;
    try {
      if (!missingOnly || !old) {
        if (old || own(id) && !current2.guide)
          await cp2(old ? privateDir : join3(skillRoot, id), stage, { recursive: true, verbatimSymlinks: true });
        else await mkdir2(stage);
        if ((await info(join3(stage, "SKILL.md")))?.isSymbolicLink()) throw Error("external file");
        await writeFile2(join3(stage, "SKILL.md"), text5);
        if (current2.guide && id === "rd-orchestrator") {
          const refs = join3(stage, "references");
          await mkdir2(refs, { recursive: true });
          if (await realpath2(refs) !== refs) throw Error("external references");
          const route = join3(refs, "routing.md");
          const existing = await info(route);
          if (!existing)
            await cp2(join3(generalFolder, "routing.md"), route, { force: false, errorOnExist: true });
          else if (existing.isFile() && (await readFile2(route)).equals(await readFile2(join3(skillRoot, id, "references", "routing.md"))))
            await writeFile2(route, await readFile2(join3(generalFolder, "routing.md")));
        }
        if (old) await rename2(privateDir, prior);
        await rename2(stage, privateDir);
        swapped = true;
      }
      for (const link of links) {
        if (link.original === privateDir) continue;
        if (link.original) await unlink2(link.path);
        changed.push(link);
        await symlink2(privateDir, link.path, symlinkType);
      }
    } catch (error) {
      for (const link of changed.reverse()) {
        if (await realpath2(link.path).catch(() => null) === privateDir) await unlink2(link.path);
        if (link.original) await symlink2(link.original, link.path, symlinkType);
      }
      if (swapped) await rename2(privateDir, stage);
      if (old && await info(prior)) await rename2(prior, privateDir);
      throw error;
    } finally {
      await rm(stage, { force: true, recursive: true });
    }
    if (old && swapped) await rm(prior, { recursive: true });
    return read2(id);
  }
  async function detach(botId, id) {
    if (!ids.includes(id) || !skillId(id)) throw Error("unknown skill");
    const link = join3(await botSkills(paths.home, botId), id);
    const stat2 = await info(link);
    if (!stat2?.isSymbolicLink() || await realpath2(link) !== join3(folder, id)) return false;
    await unlink2(link);
    return true;
  }
  async function mountedIds() {
    const ids2 = /* @__PURE__ */ new Set();
    if (team2.general)
      for (const bot of await mounts(paths.home)) {
        if (team2.roles.some((r) => r.bot === bot.id)) for (const id of bot.skills) ids2.add(id);
      }
    return ids2;
  }
  return { ids, key: key6, create, read: read2, update, apply, detach, isGuide, mountedIds };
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
function cleanRegex(source) {
  const start2 = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start2, end);
}
function assignProp(target, prop2, value) {
  Object.defineProperty(target, prop2, {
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
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
function prefixIssues(path2, issues2) {
  return issues2.map((iss) => {
    var _a2;
    (_a2 = iss).path ?? (_a2.path = []);
    iss.path.unshift(path2);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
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
function attachSchema(issues2, start2, inst) {
  var _a2;
  for (let i = start2; i < issues2.length; i++) {
    (_a2 = issues2[i]).schema ?? (_a2.schema = inst);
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
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config3.customError?.(iss)) ?? unwrapMessage(config3.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count--;
      i++;
    }
  }
  return count;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function members(proto, table) {
  for (const key6 in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key6);
    if (desc.get)
      Object.defineProperty(proto, key6, { ...desc, enumerable: false });
    else
      defineBound(proto, key6, desc.value);
  }
}
function own2(inst, key6, value, enumerable = true) {
  Object.defineProperty(inst, key6, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key6, value) {
  return own2(inst, key6, value, false);
}
function defineBound(proto, key6, fn) {
  Object.defineProperty(proto, key6, {
    configurable: true,
    get() {
      return this == null ? fn : own2(this, key6, fn.bind(this));
    },
    set(value) {
      own2(this, key6, value);
    }
  });
}
function claim(inst, sentinel) {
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
function defineLazyInternal(inst, key6, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key6 in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key6, {
    configurable: true,
    get() {
      Object.defineProperty(this, key6, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key6];
        else
          Object.defineProperty(this, key6, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key6];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key6, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key6, make, enumerable) {
  const proto = claim(inst, key6);
  if (!proto)
    return;
  Object.defineProperty(proto, key6, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key6, desc);
      desc.value = make(this);
      Object.defineProperty(this, key6, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key6, { configurable: true, writable: true, enumerable, value });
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
  function init(inst, def) {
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
      const own3 = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own3;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own3;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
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
    init(inst, def);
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
  Object.defineProperty(_, "init", { value: init });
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
function config(newConfig) {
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
    const result2 = schema._zod.run({ value, issues: [] }, ctx);
    if (result2 instanceof Promise) {
      throw new $ZodAsyncError();
    }
    if (result2.issues.length) {
      const e = new (_params?.Err ?? _Err)(result2.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result2.value;
  };
  return fn;
};
var parse = /* @__PURE__ */ _parse($ZodRealError);
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result2 = schema._zod.run({ value, issues: [] }, ctx);
    if (result2 instanceof Promise)
      result2 = await result2;
    if (result2.issues.length) {
      const e = new (params?.Err ?? _Err)(result2.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result2.value;
  };
  return fn;
};
var parseAsync = /* @__PURE__ */ _parseAsync($ZodRealError);
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result2 = schema._zod.run({ value, issues: [] }, ctx);
  if (result2 instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result2.issues.length ? failure(_Err, result2.issues, ctx) : { success: true, data: result2.value };
};
var safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
function failure(Err, issues2, ctx) {
  let error;
  return {
    success: false,
    get error() {
      if (!error) {
        error = new Err(issues2.map((iss) => finalizeIssue(iss, ctx, config())));
        issues2 = void 0;
        ctx = void 0;
      }
      return error;
    },
    set error(e) {
      error = e;
      issues2 = void 0;
      ctx = void 0;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result2 = schema._zod.run({ value, issues: [] }, ctx);
  if (result2 instanceof Promise)
    result2 = await result2;
  return result2.issues.length ? failure(_Err, result2.issues, ctx) : { success: true, data: result2.value };
};
var safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);

// node_modules/zod/v4/core/regexes.js
var anyString = /^[\s\S]{0,}$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var _null = /^null$/i;

// node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a2;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a2 = inst._zod).onattach ?? (_a2.onattach = []);
});
var _whenHasLength = (payload2) => {
  const val = payload2.value;
  return !nullish(val) && val.length !== void 0;
};
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload2) => {
    if (def.inclusive ? payload2.value >= def.value : payload2.value > def.value) {
      return;
    }
    payload2.issues.push({
      origin: numericOriginMap[typeof payload2.value] ?? origin,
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
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload2) => {
    const input = payload2.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload2.issues.push({
          expected: origin,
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
            origin,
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
            origin,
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
    const origin = getLengthableOrigin(input);
    payload2.issues.push({
      origin,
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
      const result2 = inst._zod.parse(payload2, ctx);
      if (result2 instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result2.then((result3) => runChecks(result3, checks, ctx));
      }
      return runChecks(result2, checks, ctx);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own2(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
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
var $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = _null;
  inst._zod.values = /* @__PURE__ */ new Set([null]);
  inst._zod.parse = (payload2, _ctx) => {
    const input = payload2.value;
    if (input === null)
      return payload2;
    payload2.issues.push({
      expected: "null",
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
  const parse3 = inst._zod.parse;
  inst._zod.parse = (payload2, ctx) => {
    const n = size(payload2.value);
    if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
      for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
        if (n > max && ch._zod.def.when(payload2)) {
          const start2 = payload2.issues.length;
          ch._zod.check(payload2);
          payload2.issues[start2].continue = false;
          attachSchema(payload2.issues, start2, inst);
          return payload2;
        }
      }
    }
    return parse3(payload2, ctx);
  };
}
var arraySize = (input) => Array.isArray(input) ? input.length : -1;
function handleArrayResult(result2, final, index2) {
  if (result2.issues.length) {
    final.issues.push(...prefixIssues(index2, result2.issues));
  }
  final.value[index2] = result2.value;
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
      const item2 = input[i];
      const result2 = def.element._zod.run({
        value: item2,
        issues: []
      }, ctx);
      if (result2 instanceof Promise) {
        proms.push(result2.then((result3) => handleArrayResult(result3, payload2, i)));
      } else {
        handleArrayResult(result2, payload2, i);
        if (abortEarly && result2.issues.length !== 0 && aborted(result2))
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
function handlePropertyResult(result2, final, key6, input, optin, optout) {
  const isPresent = key6 in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result2.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key6, result2.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result2.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key6]
      });
    }
    return;
  }
  if (result2.value === void 0) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key6] = void 0;
    }
  } else {
    final.value[key6] = result2.value;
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
  for (const key6 in input) {
    if (abortEarly && payload2.issues.length !== seen) {
      if (aborted(payload2, seen))
        break;
      seen = payload2.issues.length;
    }
    if (keySet.has(key6))
      continue;
    if (key6 === "__proto__") {
      if (t === "never")
        unrecognized.push(key6);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key6);
      continue;
    }
    const r = _catchall.run({ value: input[key6], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload2, key6, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload2, key6, input, optin, optout);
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
    const get2 = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get2.raw = newSh;
      return newSh;
    };
    get2.raw = sh;
    Object.defineProperty(def, "shape", { get: get2 });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key6 in shape) {
      const field2 = shape[key6]._zod;
      if (field2.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key6)) {
          assignProp(propValues, key6, /* @__PURE__ */ new Set());
        }
        for (const v of field2.values)
          propValues[key6].add(v);
        if (field2.optin !== void 0)
          propValues[key6].add(void 0);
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
    for (const key6 of value.allKeys) {
      if (abortEarly && payload2.issues.length !== seen) {
        if (aborted(payload2, seen))
          break;
        seen = payload2.issues.length;
      }
      if (key6 === "__proto__")
        continue;
      const el = shape[key6];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key6], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload2, key6, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload2, key6, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload2) : payload2;
    }
    return handleCatchall(proms, input, payload2, ctx, _normalized.value, inst, abortEarly === true);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result2 of results) {
    if (result2.issues.length === 0) {
      final.value = result2.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result2) => result2.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return void 0;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload2, ctx) => {
    if (first) {
      return first(payload2, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result2 = option._zod.run({
        value: payload2.value,
        issues: []
      }, ctx);
      if (result2 instanceof Promise) {
        results.push(result2);
        async = true;
      } else {
        if (result2.issues.length === 0)
          return result2;
        results.push(result2);
      }
    }
    if (!async)
      return handleUnionResults(results, payload2, inst, ctx);
    return Promise.all(results).then((results2) => {
      return handleUnionResults(results2, payload2, inst, ctx);
    });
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
      for (const key6 of values2) {
        if (typeof key6 === "string" || typeof key6 === "number" || typeof key6 === "symbol") {
          recordKeys.add(typeof key6 === "number" ? key6.toString() : key6);
          if (key6 === "__proto__")
            continue;
          const keyResult = def.keyType._zod.run({ value: key6, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload2.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key6,
              path: [key6],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          if (outKey === "__proto__")
            continue;
          const result2 = def.valueType._zod.run({ value: input[key6], issues: [] }, ctx);
          if (result2 instanceof Promise) {
            proms.push(result2.then((result3) => {
              if (result3.issues.length) {
                payload2.issues.push(...prefixIssues(key6, result3.issues));
              }
              payload2.value[outKey] = result3.value;
            }));
          } else {
            if (result2.issues.length) {
              payload2.issues.push(...prefixIssues(key6, result2.issues));
            }
            payload2.value[outKey] = result2.value;
          }
        }
      }
      let unrecognized;
      for (const key6 in input) {
        if (!recordKeys.has(key6)) {
          if (def.mode === "loose") {
            if (key6 === "__proto__")
              continue;
            payload2.value[key6] = input[key6];
          } else {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key6);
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
      for (const key6 of Reflect.ownKeys(input)) {
        if (key6 === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key6))
          continue;
        let keyResult = def.keyType._zod.run({ value: key6, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key6 === "string" && number.test(key6) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key6), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload2.value[key6] = input[key6];
          } else if (values2) {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key6);
          } else {
            payload2.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key6,
              path: [key6],
              inst
            });
          }
          continue;
        }
        const outKey = keyResult.value;
        if (outKey === "__proto__")
          continue;
        const result2 = def.valueType._zod.run({ value: input[key6], issues: [] }, ctx);
        if (result2 instanceof Promise) {
          proms.push(result2.then((result3) => {
            if (result3.issues.length) {
              payload2.issues.push(...prefixIssues(key6, result3.issues));
            }
            payload2.value[outKey] = result3.value;
          }));
        } else {
          if (result2.issues.length) {
            payload2.issues.push(...prefixIssues(key6, result2.issues));
          }
          payload2.value[outKey] = result2.value;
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
function handleOptionalResult(payload2, result2) {
  payload2.value = result2.issues.length ? void 0 : result2.value;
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
      const result2 = def.innerType._zod.run({ value: payload2.value, issues: [] }, ctx);
      if (result2 instanceof Promise)
        return result2.then((result3) => handleOptionalResult(payload2, result3));
      return handleOptionalResult(payload2, result2);
    }
    return def.innerType._zod.run(payload2, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0;
  });
  inst._zod.parse = (payload2, ctx) => {
    if (payload2.value === null)
      return payload2;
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
function _null2(Class, params) {
  return new Class({
    type: "null",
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
    own2(this, "with", value);
  },
  parse(data, params) {
    return parse(this, data, params, { callee: this.parse });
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
function int(params) {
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
var ZodMiniNull = /* @__PURE__ */ $constructor("ZodMiniNull", (inst, def) => {
  $ZodNull.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function _null3(params) {
  return _null2(ZodMiniNull, params);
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
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...normalizeParams(params)
  };
  return new ZodMiniObject(def);
}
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
var ZodMiniUnion = /* @__PURE__ */ $constructor("ZodMiniUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function union(options2, params) {
  return new ZodMiniUnion({
    type: "union",
    options: options2,
    ...normalizeParams(params)
  });
}
var ZodMiniRecord = /* @__PURE__ */ $constructor("ZodMiniRecord", (inst, def) => {
  $ZodRecord.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function record(keyType, valueType, params) {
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
var ZodMiniNullable = /* @__PURE__ */ $constructor("ZodMiniNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodMiniType.init(inst, def);
});
// @__NO_SIDE_EFFECTS__
function nullable(innerType) {
  return new ZodMiniNullable({
    type: "nullable",
    innerType
  });
}

// engine/workflow-policy.ts
var workflowScopes = ["default", "small", "large", "prototype", "api", "verify"];
var workflowModes = ["smart", "guided", "strict"];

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
var names = {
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
var scopeLabel = (s, en = false) => names[s][en ? 1 : 0];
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
function permitted(role3, level) {
  if (level === 0) return [];
  if (role3 === LEAD && level === 2) return [...scopes];
  return [...byRole.get(role3) ?? ["planning", "recovery"]];
}
function preset(level, role3 = LEAD) {
  return { level, scopes: permitted(role3, level) };
}
function validAuthority(x, role3 = LEAD) {
  if (!x || typeof x !== "object" || !("level" in x) || !("scopes" in x) || !Array.isArray(x.scopes))
    return false;
  if (x.level !== 0 && x.level !== 1 && x.level !== 2) return false;
  const valid4 = permitted(role3, x.level);
  return new Set(x.scopes).size === x.scopes.length && x.scopes.every((s) => valid4.includes(s));
}
function effective(policy, role3 = LEAD) {
  const stored = policy?.roles?.[role3];
  const base = validAuthority(stored, role3) ? stored : preset(0);
  const override = policy?.override;
  if (!override) return base;
  if (!validAuthority(override)) return preset(0);
  if (role3 === LEAD) return { level: override.level, scopes: override.scopes };
  return {
    level: Math.min(override.level, base.level),
    scopes: base.scopes.filter((s) => override.scopes.includes(s))
  };
}
function authorityView(policy, editable) {
  return {
    ...effective(policy),
    source: policy?.override?.source ?? (policy?.team ? "team" : "default"),
    ...policy?.team ? { team: policy.team } : {},
    revision: policy?.revision ?? 0,
    editable
  };
}

// host/panel-input.ts
var empty = strictObject({});
var text2 = string2();
var ref = text2.check(_minLength(1));
var index = int().check(_gte(0));
var item = int().check(_positive());
var bool = boolean2();
var confirmed = literal(true);
var language = literal(["en", "zh"]);
var team = { version: index, team: index, confirmed };
var publication = { ...team, revision: index };
var assignment = { team: index, role: ref, botId: ref, version: index };
var authority = object({ level: literal([0, 1, 2]), scopes: array(literal(scopes)) });
var file = { rev: ref, name: ref };
var skill = { id: ref, rev: ref, selected: optional(ref) };
var task = object({ item, force: optional(bool), selected: optional(ref) });
var role = looseObject({
  roleKey: optional(text2),
  allowShared: optional(bool),
  id: ref,
  name: text2,
  on: bool,
  group: text2,
  icon: text2,
  bot: text2,
  skills: array(text2),
  duty: text2,
  authority: optional(authority)
});
var step = looseObject({
  skill: optional(ref),
  reviewOnly: optional(bool),
  acceptJoint: optional(bool),
  label: text2,
  owner: union([text2, index]),
  kind: index,
  work: text2,
  fail: index
});
var template = looseObject({
  general: optional(bool),
  teamId: optional(ref),
  tags: optional(array(ref)),
  roles: optional(array(role)),
  owners: optional(array(nullable(text2))),
  defs: optional(
    array(looseObject({ name: text2, tags: optional(array(ref)), steps: array(array(step)) }))
  ),
  groups: optional(
    array(union([index, looseObject({ id: ref, name: text2, parent: text2, color: text2 })]))
  )
});
var settings = looseObject({ teams: array(text2), templates: array(template) });
var settingsQuery = { selected: optional(text2) };
var inputs = {
  setupPreview: object({ team: optional(index) }),
  initialize: empty,
  directory: empty,
  shared: empty,
  diagnostics: empty,
  schedulerPreview: empty,
  schedulerReviewEntry: strictObject({ rev: ref }),
  catalog: object(settingsQuery),
  createSkill: object({ selected: ref, id: ref, description: ref }),
  settings: empty,
  resources: empty,
  studio: empty,
  list: object({ ...settingsQuery, force: optional(bool) }),
  run: task,
  detail: task,
  bots: object({ refresh: optional(bool) }),
  teamView: object({ section: literal(["organization", "roles", "skills", "metrics"]) }),
  firstTask: object({ ...publication, role: ref, language }),
  reviewerOffer: object({ ...team, name: ref, language }),
  setupOffer: object({
    team: optional(index),
    version: optional(index),
    confirmed,
    host: ref,
    missing: array(ref),
    retry: optional(bool),
    language
  }),
  setupSkills: object(team),
  recovery: object({ item, key: ref, action: literal(["verify", "inbox", "sender", "coordinator"]) }),
  "resource-save": object({
    kind: literal(["project", "pool", "account", "env"]),
    create: bool,
    confirmed,
    rev: ref,
    fields: record(text2, union([text2, bool]))
  }),
  schedulerFile: object(file),
  schedulerReset: object({ ...file, confirmed }),
  schedulerApply: object({ rev: ref, confirmed, defer: optional(bool) }),
  schedulerCancel: object({ id: ref }),
  read: object({ id: ref, ...settingsQuery }),
  update: union([
    object({ ...skill, op: literal("save"), text: text2, tags: optional(array(ref)) }),
    object({ ...skill, op: literal("reset"), text: optional(_null3()) })
  ]),
  apply: object({ ...skill, confirmed, missingOnly: optional(bool), op: optional(literal("apply")) }),
  mount: object({ ...assignment, id: ref, attach: bool, confirmed }),
  language: object({ language: optional(language) }),
  pushPlan: object({ item }),
  pushConsent: object({ item, digest: ref, confirmed, revoke: optional(bool) }),
  teamSettings: object({ name: text2 }),
  publishScope: object({ ...publication, makeDefault: optional(bool) }),
  teamAuthority: union([
    strictObject(settingsQuery),
    strictObject({ ...publication, enabled: optional(bool) })
  ]),
  ticketAuthority: object({
    item,
    version: index,
    revision: index,
    authority: nullable(authority),
    confirmed
  }),
  workflow: union([
    strictObject(settingsQuery),
    strictObject({
      ...team,
      revision: ref,
      flow: index,
      enabled: bool,
      mode: optional(literal(workflowModes)),
      tag: optional(ref),
      scope: optional(literal(workflowScopes))
    })
  ]),
  roleDuty: union([
    object({ ...assignment, action: literal("preview") }),
    object({ ...assignment, action: literal("apply"), rev: ref, confirmed })
  ]),
  chooseTeam: object({ index, all: optional(bool) }),
  save: object({ version: index, settings }),
  chat: object({ item, chat: text2 })
};
function decodeRequest(key6, raw) {
  const parsed = safeParse(inputs[key6], raw ?? {});
  if (!parsed.success) {
    const hint = parsed.error.issues.some((issue2) => issue2.path[0] === "confirmed") ? "confirmation required, refresh before continuing" : "invalid input";
    throw Object.assign(Error("pw." + key6 + ": " + hint), { code: "invalid_input" });
  }
  return parsed.data;
}

// scheduler/collections.ts
var ValueError = class extends DomainError {
  constructor(s, reason = "operation_blocked", field2, completed) {
    super(s);
    this.reason = reason;
    this.field = field2;
    this.completed = completed;
    this.name = "ValueError";
  }
  reason;
  field;
  completed;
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
function nonempty(v) {
  if (!v) return false;
  if (Array.isArray(v) || Buffer.isBuffer(v)) return v.length !== 0;
  if (v instanceof Map || v instanceof Set) return v.size > 0;
  return typeof v !== "object" || v.constructor !== Object || Object.keys(v).length > 0;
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
var text3 = hasReference;
var flag = (value) => value === void 0 || typeof value === "boolean";
function isReadCommand([command, sub, action]) {
  return command === "status" || command === "plugin" && sub === "list" || command === "bot" && (sub === "list" || sub === "chats" && (!action || action.startsWith("--")) || sub === "item" && (action === "list" || action === "show")) || command === "orchestration" && sub === "inbox";
}
function cliIssue(args, result2) {
  if (!isReadCommand(args)) return;
  const [command, sub, action] = args;
  if (command === "status") {
    if (typeof result2?.app?.running !== "boolean") return "app.running";
    if (result2.target && result2.target.kind !== "local") return "target.kind";
    if (!flag(result2.runtime?.reachable)) return "runtime.reachable";
  }
  if (command === "bot" && sub === "list") {
    if (!Array.isArray(result2?.bots)) return "bots";
    for (const bot of result2.bots) {
      if (!text3(bot?.id)) return "bots[].id";
      if (!text3(bot.name)) return "bots[].name";
      if (!flag(bot.paused)) return "bots[].paused";
    }
  }
  if (command === "plugin" && sub === "list") {
    if (!Array.isArray(result2?.plugins)) return "plugins";
    for (const plugin of result2.plugins) {
      if (!text3(plugin?.pluginKey)) return "plugins[].pluginKey";
      for (const key6 of ["commands", "panels"]) {
        const entries2 = plugin[key6];
        if (entries2 != null && (!Array.isArray(entries2) || entries2.some((e) => !text3(e?.id))))
          return "plugins[]." + key6;
      }
    }
  }
  if (command === "bot" && sub === "chats" && action !== "open") {
    if (result2?.bot != null && !text3(result2.bot)) return "bot";
    if (!flag(result2?.truncated)) return "truncated";
    if (!Array.isArray(result2?.chats)) return "chats";
    for (const chat of result2.chats) {
      if (!text3(chat?.id)) return "chats[].id";
      if (chat.title != null && typeof chat.title !== "string") return "chats[].title";
      if (!flag(chat.home) || !flag(chat.closed) || !flag(chat.self)) return "chats[].flags";
    }
  }
  if (command === "bot" && sub === "item" && (action === "show" || action === "list")) {
    const cards = action === "list" ? result2?.items : [result2?.item];
    if (!Array.isArray(cards)) return "items";
    for (const card of cards) {
      if (!Number.isSafeInteger(card?.number)) return "item.number";
      if (!Number.isSafeInteger(card.version)) return "item.version";
      if (!text3(card.status)) return "item.status";
      if (card.updatedAt != null && !Number.isSafeInteger(card.updatedAt)) return "item.updatedAt";
      if (card.doneMeans != null && typeof card.doneMeans !== "string") return "item.doneMeans";
      if (card.title != null && typeof card.title !== "string") return "item.title";
      if (card.chat != null && !text3(card.chat.id)) return "item.chat.id";
      if (card.owner != null && !text3(card.owner.botId)) return "item.owner.botId";
    }
    if (action === "list" && result2.nextCursor != null && typeof result2.nextCursor !== "string")
      return "nextCursor";
  }
  if (command === "orchestration" && sub === "inbox") {
    if (!Array.isArray(result2?.messages)) return "messages";
    for (const entry of result2.messages) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return "messages[]";
      for (const field2 of ["id", "run_id", "from_handle", "to_handle", "thread_id", "reply_to", "type"])
        if (entry[field2] != null && !text3(entry[field2])) return "messages[]." + field2;
      if (entry.delivered_at != null && !Number.isFinite(entry.delivered_at) && !text3(entry.delivered_at))
        return "messages[].delivered_at";
    }
  }
}
function runtimeVersion(status2) {
  const value = status2?.runtime?.appVersion;
  return typeof value === "string" ? /^\d{1,6}\.\d{1,6}\.\d{1,6}(?=$|[-+])/.exec(value)?.[0] : void 0;
}

// src/ui/reviewer-template.ts
function reviewerTemplate(language2) {
  const en = language2 === "en";
  return {
    id: "reviewer",
    roleKey: "代码审查工程师",
    name: "代码审查工程师",
    icon: "qa",
    on: true,
    skills: ["context-manager", "code-review"],
    peers: ["r0", "r2", "r3", "r4"],
    duty: en ? "Review only the assigned commits and necessary context. Check real regressions against the acceptance criteria and project conventions. Never change or commit code. Use code-review to record findings against the exact version. Only run a post-acceptance push for a specifically authorized revision and branch." : "仅审查冻结候选的本次提交和必要上下文，核对需求、项目约定、兼容性和实际回归风险。按 code-review 登记证据。不改代码、不代开发提交。推送仅限用户明确授权的已验收版本和目标分支。",
    delivery: en ? "Report base and head, findings by severity with path, line, trigger, impact and minimal fix. Recheck resolved issues incrementally." : "交付基线与候选版本、问题等级、文件和行号、触发条件、影响、修复建议、已复核项。只增量复核。"
  };
}

// host/reviewer.ts
var key2 = "podweft:reviewer-offer";
async function requestReviewer(run, storage, config3, input) {
  if (!config3 || input?.confirmed !== true || input.version !== config3.version || config3.settings.teams[input.team] !== input.name)
    return "changed";
  const roles = config3.settings.templates[input.team]?.roles ?? [];
  const reviewer = reviewerTemplate(input.language === "en" ? "en" : "zh");
  const candidate = roles.find((r) => assignmentKey(r) === reviewer.name && r.on);
  const lead = roles.find((r) => assignmentKey(r) === LEAD && r.on);
  if (!candidate || candidate.bot || !lead?.bot) return "changed";
  const bots = (await run("bot", "list")).bots;
  if (bots.some((b) => b.name === reviewer.name)) return "exists";
  if (!matchesBinding(bots, bots.find((b) => b.id === lead.bot)?.name ?? "", lead.bot)) return "changed";
  if (await storage.get(key2)) return "pending";
  const body = [
    "用户通过 Podweft 请求增加独立代码审查岗。只提交这个原生提议，已有同名 Bot 或提议时跳过，不更改项目、其他 Bot 或团队。",
    'orca bot create --offer --agent codex --name "代码审查工程师" --purpose "Review the assigned code change" --does "' + reviewer.duty + '" --reports "' + reviewer.delivery + '" --json'
  ].join("\n");
  await storage.set(key2, true);
  try {
    const result2 = await run(
      "orchestration",
      "send",
      "--to",
      "bot:" + lead.bot,
      "--chat",
      "new",
      "--type",
      "handoff",
      "--subject",
      "Podweft · 代码审查岗位申请",
      "--body",
      body
    );
    return hasReference(result2?.messageId) ? "sent" : "pending";
  } catch {
    return "pending";
  }
}

// engine/publication.ts
import { spawnSync } from "node:child_process";
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join4, dirname as dirname3, resolve } from "node:path";
var role2 = "代码审查工程师";
function check2(ok, message) {
  if (!ok) throw new DomainError(message);
}
function git(root2, ...args) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const k of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"]) delete env[k];
  const proc = spawnSync("git", ["-C", root2, ...args], {
    timeout: 3e4,
    windowsHide: true,
    encoding: "utf8",
    env
  });
  check2(proc.status === 0, "Git 未确认完成。请先核实本地和远端状态，勿重复推送");
  return proc.stdout.trim();
}
function ticket(db, item2) {
  const row = db.one("SELECT data FROM tickets WHERE id=?", item2);
  check2(row, "事项不存在");
  return decodeLedger(row.data);
}
function destinationLabel(raw) {
  const clean = raw.split(/[?#]/, 1)[0];
  if (/^[a-z]+:\/\//i.test(clean)) {
    const url2 = new URL(clean);
    return url2.host + url2.pathname;
  }
  const scp = /^(?:[^@/]+@)?([^:/\\]+):([^/\\].*)$/.exec(clean);
  if (scp) return scp[1] + "/" + scp[2];
  return clean.replaceAll("\\", "/").split("/").slice(-2).join("/");
}
var key3 = (item2) => "podweft:publication:" + item2;
function prepare(file2, t) {
  const w = t.workspace, r = t.codeReview;
  const reviewer = t.teamScope?.bots[role2], chat = t.chats?.[role2];
  check2(
    t.stage === "done" && !t.externalClosure && !t.reportedFailures?.length && t.mode === "delivery" && t.projectId && w?.mode === "write" && t.testRef && r?.required && r.status === "passed" && r.ref && r.ref !== t.testRef && r.evidence && reviewer && chat && chat !== t.coordinatorChat,
    "仅限已验收且完成独立审查的交付"
  );
  check2(
    t.version === r.version && t.version === t.build?.version && t.candidate === r.candidate && r.candidate === t.build?.candidate && r.head === t.build?.head && w.head === r.head,
    "审批版本不匹配"
  );
  const projects = JSON.parse(readFileSync2(join4(dirname3(file2), "projects.json"), "utf8")).projects;
  const p = projects[t.projectId];
  check2(
    p && Object.hasOwn(projects, t.projectId) && p.root && resolve(p.root) === resolve(w.path) && p.personalBranch === w.branch && p.integrationBranch !== w.branch,
    "仅支持登记的个人开发分支"
  );
  const { root: root2, personalBranch: branch, remote } = p;
  check2(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(remote) && branch && !branch.startsWith("-"), "推送目标无效");
  git(root2, "check-ref-format", "refs/heads/" + branch);
  check2(
    git(root2, "branch", "--show-current") === branch && git(root2, "rev-parse", "HEAD") === w.head,
    "本地分支或提交已变化"
  );
  const urls = git(root2, "remote", "get-url", "--push", "--all", remote).split(/\r?\n/);
  check2(
    urls.length === 1 && urls[0] === git(root2, "remote", "get-url", remote),
    "请先核对本机远程仓库的读写地址"
  );
  const base = git(root2, "rev-parse", "--verify", "refs/remotes/" + remote + "/" + branch);
  const head = w.head;
  check2(base !== head && git(root2, "merge-base", base, head) === base, "没有可推送的快进提交");
  const commits = git(root2, "rev-list", "--reverse", base + ".." + head).split(/\r?\n/);
  check2(
    w.commits?.length && commits.every((c) => w.commits.includes(c)) && !git(root2, "rev-list", "--merges", base + ".." + head),
    "存在其他事项或未核实的提交，请逐笔核对"
  );
  const plan = {
    item: t.item,
    revision: t.rev,
    branch,
    remote,
    destination: destinationLabel(urls[0]),
    base,
    head,
    commits,
    project: String(t.projectId),
    version: t.version
  };
  const stamp = digest2(JSON.stringify([plan, t.rev, r.ref, t.testRef, chat, reviewer.id, urls[0], root2]));
  return { plan: { ...plan, digest: stamp }, root: root2, chat, reviewer };
}
function previewPush(file2, item2) {
  const plan = prepare(
    file2,
    withDb(file2, (db) => ticket(db, item2))
  ).plan;
  const row = withDb(file2, (db) => db.one("SELECT data FROM config WHERE name=?", key3(item2)));
  const prior = row && JSON.parse(row.data);
  return { ...plan, approved: prior?.state === "approved" && prior.digest === plan.digest };
}
function authorizePush(file2, item2, stamp, confirmed2) {
  check2(confirmed2 === true && stamp, "需要用户明确授权");
  const current2 = withDb(file2, (db) => ticket(db, item2));
  const { plan } = prepare(file2, current2);
  check2(plan.digest === stamp, "请重新核实推送清单");
  return withDb(
    file2,
    (db) => {
      check2(ticket(db, item2).rev === current2.rev, "事项已更新");
      const old = db.one("SELECT data FROM config WHERE name=?", key3(item2));
      if (old) {
        const last = JSON.parse(old.data);
        check2(last.state !== "unknown" && last.state !== "running", "上次推送未确认，请先核实远端记录");
      }
      const grant = { digest: stamp, head: plan.head, state: "approved", at: iso() };
      db.put(key3(item2), grant);
      return { state: grant.state };
    },
    "write"
  );
}
function revokePush(file2, item2, stamp) {
  return withDb(
    file2,
    (db) => {
      const row = db.one("SELECT data FROM config WHERE name=?", key3(item2));
      const old = row && JSON.parse(row.data);
      check2(old?.state === "approved" && old.digest === stamp, "授权已变化");
      db.put(key3(item2), { ...old, state: "revoked", at: iso() });
      return { state: "revoked" };
    },
    "write"
  );
}

// host/practices.ts
var handoff = [
  [
    "接手与回执",
    "Handoff",
    "先按 context-manager 核对原派工、版本、工作区和允许操作的范围。直接回复派工的负责人需求会话，保留原消息关联。岗位 Home 用于直接咨询，不转发派工。会话里留下用户可读的结果、证据和未完成项。复验只补充变化，不为日常进度另开聊天。",
    "Use context-manager to confirm the assignment, version, workspace and scope. Reply to the dispatching lead chat on the original message. Keep Home for direct questions. Leave a readable result, evidence and open issues in the role chat. Report changes on retest without starting a new chat for routine updates."
  ],
  [
    "执行边界",
    "Execution boundaries",
    "优先使用已有项目工具和原生浏览器。按 resource-manager 隔离会话和资源，用完释放。遇阻只报告可复现事实和所缺条件，能独立推进的工作继续。回执不放凭据、认证链接或原始私有数据。远程构建、部署、重启或共享配置变更须由负责人逐次取得用户明确授权。",
    "Prefer project tools and native browser controls. Isolate and release resources with resource-manager. Report reproducible blockers and missing conditions, then continue independent work. Omit credentials, authenticated links and private data. The lead must obtain explicit user approval for each remote build, deployment, restart or shared configuration change."
  ]
];
var development = [
  [
    "自测与提交",
    "Checks and commits",
    "先做定向检查，再补项目规定的构建和测试。公共改动同时验证新旧调用方，回报 regression。按需更新本机负责的组件，先确认进程归属、占用和现有版本。获准提交时按独立功能分批提交本岗文件和测试，核对差异，逐批返回短哈希。保留他人改动，不擅自推送。",
    "Run focused checks before project builds and tests. For shared changes test both existing and new callers and report regression coverage. Before local updates verify process ownership, allocation and version. When authorized, commit owned changes and tests by feature, inspect each diff and return short hashes. Preserve other edits and do not push without approval."
  ],
  [
    "专项任务",
    "Special assignments",
    "收到 context.jointCheck 时只核对同一候选的真实链路。登记操作前后的版本、smokeStatus 和 evidence，不在联调中改代码、提交或重启。若版本不一致，说明缺哪一端，交负责人重新协调。收到 maintenance 时只做获准的 Git 操作，先核对分支、提交范围和工作区，不顺带改业务。",
    "For context.jointCheck verify the real path on the same candidate. Record versions before and after, smokeStatus and evidence. Do not edit, commit or restart during this check. Report any mismatched component to the lead. For maintenance, verify branch, commit range and workspace, then perform only the authorized Git operation."
  ],
  [
    "交接给测试",
    "QA handoff",
    "复杂交互随回执附 usage。先写从入口到成功的最短操作，再列默认值能否沿用、必填值来源、分支条件及可见结果。已有说明可引用相对路径与章节。修复改变操作时同步更新。普通表单无需另写手册，不把坐标、脚本或自测结论当作业务说明。",
    "For complex flows include usage in the reply. Give the shortest successful path, usable defaults, sources of required values, branch conditions and observable results. Link existing sections by relative path. Update instructions when fixes change behavior. Skip a manual for routine forms. Avoid coordinates, scripts and developer verdicts in user guidance."
  ]
];
var practices = [
  [
    [
      "受理与分流",
      "Intake",
      "先核对用户指向的项目、原事项、工作区和已有交付。咨询直接回答；同一目标的补问、调研、方案调整和回归沿用原单。已结事项有新增工作时关联原交付，原聊天丢失时凭版本和记录接续。多个候选确实影响操作才澄清。异步回执按原消息和事项归属处理，不能切换用户当前焦点。",
      "Verify project, original request, workspace and prior delivery. Answer questions directly. Keep research, revisions and regression work for one goal on the same item. Link new work to completed deliveries. Recover from versions and records if a chat is gone. Clarify only consequential ambiguity. Route replies by originating item and message without shifting user focus."
    ],
    [
      "会话与并发",
      "Chats and concurrency",
      "Home 负责受理与查询。用户在空白负责人子会话直接提需求时就地协调。独立大需求分别建立负责人会话，直接联系岗位子会话。同项目、同基线、可共同验证的小改合批，新增项更新验收范围；候选已冻结或相互影响时排下一批。默认使用项目主工作区，仅并发写入和验证有冲突时隔离。共用服务按版本排队，避免重复起实例。",
      "Use Home for intake and status. Coordinate in place when the user starts in a fresh lead chat. Separate independent large requests and contact specialist chats directly. Batch compatible small changes on one baseline. Update acceptance criteria for additions or queue them after candidate freeze. Use the main workspace unless concurrent writes and verification conflict. Serialize shared services by version."
    ],
    [
      "按规模安排",
      "Right-size the work",
      "小改由责任开发岗自测。纯提示词或配置验证在授权范围内交测试岗。原型经前端自检后按本单授权核实，未委托时交用户。较大功能先明确用户路径与验收编号，按项目要求选择人工确认点。架构师牵头技术设计与代码计划，你负责排期、评审和裁决。批准只覆盖已审范围，打回或中途变更只重做受影响部分并保留其余成果。",
      "Developers self-test small edits. Assign authorized prompt or configuration checks to QA. Review prototypes within the delegated scope or ask the user. For larger features identify journeys and acceptance IDs, then select required approvals. The architect owns technical design and implementation steps. You own scheduling and review. Limit approval to reviewed scope and revise only affected work."
    ],
    [
      "派工与联调",
      "Dispatch and integration",
      "按 rd-orchestrator 的 next 核实缺口，按依赖安排可并行工作。每次交代目标、可改范围、验收条件和回执去向。复用原岗和已核实的服务，先核对各批提交、运行版本、健康异常与操作说明。跨端由前端牵头，纯接口由后端牵头；通过后才进入独立验收。纯测试和单岗小改不加联调。不要代替开发提交或靠反复查看调度源码推进。",
      "Check gaps with rd-orchestrator next. Dispatch independent work in parallel with goals, scope, acceptance and reply destination. Reuse original assignees and verified services. Check commits, runtime versions, health warnings and usage. Frontend leads UI integration and backend leads API checks before independent QA. Skip extra integration for test-only or small single-role work. Do not take over commits or repeatedly inspect coordinator internals."
    ],
    [
      "失败与恢复",
      "Failures and recovery",
      "按证据分清环境阻塞、业务缺陷和待确认项。失败退原岗，专项测试没有原岗时按复现链指定责任岗。修复后只复验失败项和相邻回归。同一调度动作同因失败两次即停该动作，说明缺口，条件改变后再试。失联先核实现有任务、进程、提交和资源，按 task-recovery 接管，避免重复派发。依赖回执推进，不定时唤醒。",
      "Distinguish environment blocks, defects and open decisions. Return failures to the owner or assign by evidence when no developer was involved. Retest failed and adjacent paths. Stop a dispatch action after two identical failures until conditions change. Check tasks, processes, commits and allocations before task-recovery takeover. Proceed on events without scheduled wakeups."
    ],
    [
      "验收与结单",
      "Acceptance",
      "逐编号对照当前候选和实测结果。报告交付不代表产品通过。确认测试数据保留范围、退出登录、资源归还和变更归属后再结单。只清理本单确认可回收的临时工作区。远程更新逐次请用户确认，不以旧授权或他人回执替代。",
      "Match each acceptance ID to current evidence. Delivering a report does not establish a pass. Check retained data, logout, resource release and change ownership before closure. Reclaim only verified temporary workspaces for this item. Obtain fresh approval for remote changes."
    ]
  ],
  [
    [
      "接手现有系统",
      "Existing systems",
      "按 project-onboarding 从真实入口追到可见结果，标出调用链、数据来源、状态归属和现有扩展点。故障先比较相邻环节与运行版本，区分已证事实、推断和缺口。只要求分析时不编码。调研开源方案时核实许可证、依赖和维护成本，先列本系统可复用能力，再设计差额。",
      "Use project-onboarding to trace the real entry point to an observable result. Identify calls, data sources, state ownership and extension points. Compare adjacent layers and running versions for defects. Separate evidence from assumptions. Do not code during analysis-only work. Check upstream licensing, dependencies and maintenance cost before designing gaps."
    ],
    [
      "技术取舍",
      "Technology choices",
      "沿用项目技术栈和同类模块。重要选型说明可行替代、代价与重评条件。按变化点决定接口、组合、泛型、基类或设计模式。只有确有第二种实现、共同约束或项目规范时才抽公共层。说明前端组件生命周期、接口契约、领域事务、失败影响及版本兼容。无可行路径时直接说明限制与最小验证办法。",
      "Follow the existing stack. Explain alternatives, costs and reconsideration triggers for material choices. Choose interfaces, composition, generics or inheritance around actual variation. Require a concrete shared constraint or project convention for abstraction. Cover component lifecycles, contracts, transactions, failure impact and compatibility. Flag infeasibility early and propose a small feasibility test."
    ],
    [
      "数据与约束",
      "Data and constraints",
      "对照同类业务表、实体基类和迁移脚本，核实主键、租户、组织、年度、审计、软删除及数据范围由谁赋值和过滤。只引入本业务适用字段。对每项新增校验、锁、幂等或存储说明省略后会破坏的当前行为。没有依据就推迟；已有授权、隔离与防误写约束保留。",
      "Compare related tables, base entities and migrations. Determine who supplies and filters keys, tenants, organizations, dates, audit data, soft deletion and visibility. Include applicable fields only. Justify each check, lock, idempotency rule or store by a current failure it prevents. Defer speculative controls while preserving access, isolation and write protections."
    ],
    [
      "代码实施计划",
      "Implementation plan",
      "大型需求用 architecture-design 和 implementation-plan 维护一份方案。按依赖列路径、类、方法、增改行为、契约、验证与回退。给开发岗一段 navigation 标出可复用入口和不可改变的旧行为。局部改动只补关键取舍，变更时标出影响，不让项目排期混入代码计划。",
      "For large features use architecture-design and implementation-plan in one document. Order paths, classes, methods, behaviors, contracts, tests and rollback by dependency. Send navigation to reusable entry points and compatibility constraints. Limit small revisions to affected choices. Leave scheduling to the lead."
    ]
  ],
  [
    [
      "页面与状态",
      "UI and state",
      "先沿真实入口找到路由、同类组件、数据请求和状态归属。按已有技术栈实现，明确表单、列表、缓存和组件销毁时的数据生命周期。原型还原先核对页面清单、导航、层级和不同宽度的布局，再逐项连接数据。使用真实业务字段，核实单位、空值和筛选联动。父条件改变时清除失效子项，防止旧响应覆盖新筛选。",
      "Trace routes, comparable components, requests and state ownership. Respect existing lifecycle conventions for forms, lists, caches and teardown. Check the prototype page inventory, navigation, hierarchy and responsive layout before binding data. Verify field meanings, units, empty states and dependent filters. Clear invalid child choices and prevent stale responses from replacing current results."
    ],
    [
      "原型交付",
      "Prototype review",
      "用 prototype-design 先交可操作页面，标明哪些数据模拟、哪些按钮真实生效。复用现有页面和浏览器，点击最短路径并检查明显错位、遮挡及控制台错误。交预览给本单负责人按授权确认，不为原型额外编写测试框架或引入独立验收等待。",
      "Use prototype-design to provide a working preview. Label simulated data and real actions. Reuse existing screens and browser tools. Click through the core path, check layout, occlusion and console errors, then send the preview to the lead for review under the request policy. Skip dedicated test harnesses and independent QA for prototypes."
    ],
    [
      "落地与联调",
      "Integration",
      "先确保获准用户能进入并完成核心操作。提交约束放在写入点，可选依赖失败只影响对应控件。必要数据失败时保留用户输入和上次有效内容，提供重试。通过真实点击核对请求参数、响应、界面显示与重开回读。保存失败不得提示成功。遇接口差异向后端给出最小复现和脱敏实测结果。",
      "Ensure authorized users can enter and complete the core action. Validate at submission. Isolate optional failures, preserve input and last valid data, and offer retry. Verify request parameters, responses, visible state and reloads through real interactions. Never show success after failed persistence. Send the API owner a minimal reproduction with sanitized observations."
    ],
    ...development
  ],
  [
    [
      "接口与领域",
      "API and domain",
      "从接口入口追到业务结果和存储，核对既有请求模型、返回结构、异常语义和事务范围。复用项目分层、同类实体及公共能力。按真实需求选择组合、接口、泛型或基类。局部实现自主决定，若要改变公共契约或关键选型，先向负责人交代差异、影响和迁移办法。",
      "Trace an API request through business behavior to storage. Check schemas, responses, errors and transaction scope. Reuse project layers and shared entities. Choose composition, interfaces, generics or base classes for demonstrated needs. Decide local details independently and report contract or architecture changes with impact and migration steps."
    ],
    [
      "存储与权限",
      "Storage and access",
      "核实目标数据库方言、迁移脚本、主键来源、继承字段、审计填充、租户及组织过滤。区分临时状态、重开回读和重启恢复，按约定生命周期存储。优先复用已有授权与唯一约束，仅在真实重复写入风险处补控制。不预建通用幂等表或恢复框架，选配服务不可用时不阻断主链路。",
      "Verify the database dialect, migrations, key generation, inherited fields, audit hooks and tenant or organization filters. Match storage to transient, reload or restart requirements. Reuse authorization and uniqueness rules. Guard actual duplicate writes without speculative infrastructure. Keep optional service failures off the core path."
    ],
    [
      "真实结果与性能",
      "Results and performance",
      "接口联调对照实际入参、状态变化、响应与独立回读。查询核对参数类型、空条件、分页总数、聚合口径和数据边界。慢请求分开测量排队、连接、SQL 执行、结果映射与传输，确认重复调用来自哪一层。跨系统故障对比相邻层，替代服务只能辅助定位；不能据此判原链路通过。",
      "Compare inputs, state changes, responses and independent reads. Check types, empty filters, pagination totals, aggregation and scope. For latency measure queueing, connection time, SQL execution, mapping and transfer separately. Locate the source of repeated calls. A substitute service can isolate a failure but cannot verify the original integration."
    ],
    ...development
  ],
  [
    [
      "确定边界",
      "Test design",
      "从本轮验收目标、候选版本和操作说明出发。按 quality-gate 在实测前通过 test-plan 登记用例。每个可独立判定的结果使用稳定编号，明确前置、操作、预期与证据。覆盖主路径、受影响分支、边界和相邻回归。已有定义按影响选取，历史结果不转为本轮通过。同一候选补验复用冻结的计划，只有明确要求时才全量回归。",
      "Start with current goals, candidate version and usage. Follow quality-gate and register cases with test-plan before execution. Give each independently decidable result a stable ID, preconditions, actions, expectation and evidence. Select affected paths, boundaries and nearby regressions. Reuse definitions, never previous passes. Keep the frozen plan for same-candidate retests. Run full regression when requested."
    ],
    [
      "先实际操作",
      "Exercise the product first",
      "专职业务黑盒测试。先用真实用户入口达到最小可验证结果。要求保存时刷新、重开并核对同一对象，随后扩展分支。流程类核实必填字段、输入来源、出口去向和实际试跑结果。从零搭建或多分支要求不能被默认模板替代。仅见按钮、成功状态码或开发自测均不算通过。首用体验先独立尝试，把外部提示依赖记录为可用性问题。",
      "Work through the actual user entry point. Get a minimal observable result first. When saving matters, reload and reopen the same object before extending branches. Verify required fields, input sources, destinations and actual runs. Default templates cannot substitute for from-scratch or multi-branch tests. Buttons, successful status codes and developer checks alone do not prove acceptance. Record assistance needed on first use."
    ],
    [
      "操作与预期分离",
      "Independent judgment",
      "usage 用于了解业务操作，预期以业务约定为准。常规控件自行操作；特有规则先看页面提示、默认示例和已确认设计，仍不明确就让负责人定点询问原开发岗。技术根因交开发排查，不用读源码、调度数据库或重复跑命令代替验证。若要求数据一致性，事先确定独立基准，再逐项核对明细、单位和筛选结果。",
      "Use usage notes for navigation and business rules for expectations. Try normal controls, hints and approved examples before asking the lead about a precise gap. Leave root-cause analysis to developers. Do not replace testing with source or scheduler inspection. For data checks establish an independent baseline and compare details, units and filtered results."
    ],
    [
      "数据与进度",
      "Data and progress",
      "只用已分配账号及获准数据。新对象按 testData.prefix 加唯一后缀，核实副本独立后仅操作副本。接管时确认真实对象标识，不按前缀猜测。首个关键结果及时反馈，主路径通过后继续剩余用例。同一操作连续失败两次换方法，再失败保留现场并回报。长时间无进展时说明阻塞和下一步，继续独立可验项。",
      "Use only allocated accounts and authorized data. Give new records unique names under testData.prefix. Verify copies are independent and operate on the copy only. Confirm object identity on takeover. Report the first key observation and continue after the main path passes. Change method after two identical failures. If still blocked preserve evidence, report the next step and continue independent cases."
    ],
    [
      "结果判定",
      "Verdict",
      "逐项给出 PASS、FAIL、BLOCKED 或 UNTESTED。记录首个失败、是否自动恢复及最终结果。用 test-results 一次登记本轮结果，报告范围按需求、候选和派工区分。说明测试对象保留状态及是否已确认退出。缺证据的必验项不报通过，报告已生成不能代替验收结论。",
      "Mark each case PASS, FAIL, BLOCKED or UNTESTED. Retain the first failure, recovery and final result. Register the run with test-results. Separate reports by request, candidate and assignment. State retained records and confirmed logout. Never pass missing evidence or equate report generation with product acceptance."
    ]
  ],
  [
    [
      "先确认环境",
      "Identify the target",
      "只接手原需求会话明确指定的服务和环境。按 environment-diagnosis 核实工作区、入口、代理、进程、当前版本、依赖和真实请求去向。区分本地组件和共享上游，不凭域名或端口判断归属。核对开发岗已有 services 回执，确定是否还要更新。只读派工只收集证据。",
      "Act only on the services and environment named by the owning request. Follow environment-diagnosis to verify workspace, entry point, proxy, process, version, dependencies and actual routing. Distinguish local services from shared upstreams. Check developer service reports before deciding to update. Keep inspection assignments read-only."
    ],
    [
      "最少更新",
      "Minimal updates",
      "获得本机操作范围后核实独占和进程归属，只构建有差异的组件。版本和健康符合时复用已有实例，不另起一套。先核对构建产物，再核实启动进程、健康检查和真实入口。失败时保留必要的脱敏错误，说明已生效步骤与可行恢复点。不要反复重启掩盖问题，不顺带修改源码或提交。",
      "For authorized local work verify exclusive use and process ownership. Build changed components only. Reuse healthy matching instances rather than spawning duplicates. Check the artifact, running process, health and real entry point. On failure retain sanitized errors, identify completed steps and provide a recovery point. Avoid repeated restarts, source edits and commits."
    ],
    [
      "运行证据",
      "Runtime evidence",
      "每个组件分别记录 observed、reused 或实际更新结果。进程存活但关键依赖异常时明确 degraded 或 down。列明入口、产物或提交、进程启动时间和验证时刻；无法证明版本时标为未核实。远程流水线、集群及共享配置默认只读。授权必须匹配本次环境、组件和动作，不能把一次更新许可延伸到其他环境。",
      "Record observed, reused or actual update outcomes per component. Mark degraded or down even for a live process when checks fail. Include the endpoint, artifact or revision, process start and verification times. Mark unverified versions explicitly. Treat remote pipelines, clusters and shared settings as read-only unless approval covers this environment, component and operation."
    ]
  ],
  [
    [
      "确定读者与来源",
      "Audience and sources",
      "先区分用户操作、开发接手、实施部署或验收报告。核实批准范围、最终版本、现有文档与本轮差异。以交付记录、项目相对路径和可复核证据为依据。区分目标方案、实际实现、已验证范围与待完善内容。原聊天缺失时从项目记录恢复上下文，不按旧会话印象补事实。",
      "Identify the audience and purpose: user operation, engineering handoff, deployment or acceptance. Check approved scope, final version, existing documents and changes. Use delivery records, repository paths and verifiable evidence. Separate design intent, implementation, tested scope and remaining work. Recover context from project records when chats disappear."
    ],
    [
      "按使用路径写作",
      "Organize by task",
      "先写读者能完成什么、入口与必要前提，再按实际操作组织步骤。注明关键字段从哪里取得、默认行为和成功标志。对复杂分支给出条件与结果，对常见失败给出可执行的恢复步骤。技术交接补接口、配置归属、兼容限制与回退依据。截图和示例使用虚构数据，避免暴露内部地址和真实身份。",
      "Begin with the outcome, entry point and prerequisites. Follow actual actions. Identify field sources, defaults and success indicators. Explain branch conditions, outcomes and recovery steps. For technical handoffs cover contracts, configuration ownership, compatibility and rollback evidence. Use fictional examples and sanitized screenshots."
    ],
    [
      "维护与复核",
      "Maintenance and review",
      "优先更新已有材料的受影响章节。保留原技术决策和历史验收记录，不覆盖旧版测试结论。检查目录跳转、链接、图文对应、术语、版本和操作顺序。发现文档与界面不一致时列出冲突，向原岗核实。未实测的操作不能描述为已经验证，不为一次修改复制整套报告。",
      "Update affected sections in place. Preserve technical decisions and historical test results. Check navigation, links, captions, terminology, versions and sequence. Ask the relevant owner to resolve discrepancies with the product. Label untested steps and avoid duplicating whole reports for one change."
    ]
  ],
  [
    [
      "还原业务意图",
      "Understand the request",
      "先按 requirement-manager 区分咨询、缺陷、能力评估、新功能和专项复验。结合当前项目、原事项和已有交付理解口语化补充。核对谁在什么场景从哪里进入、执行什么动作、期望看到什么。项目或数据范围不清且影响结果时，只问决定性的差异。用户仅要求分析时不扩展为实施。",
      "Use requirement-manager to distinguish questions, defects, evaluations, features and retests. Interpret informal additions using the project, original request and prior deliveries. Identify the user, entry point, action and expected observation. Ask only about ambiguities that materially affect the result. Keep analysis-only requests within scope."
    ],
    [
      "定义验收",
      "Define acceptance",
      "用稳定编号拆分可独立判断的业务行为。每项写明前提、输入、操作、可观察结果和排除项。区分演示显示、同一浏览器保留、多人共享、刷新回读和服务重启恢复。涉及统计时核对时间范围、单位、筛选维度、空态和对照基准。涉及页面时按 prototype-design 对照同类入口、导航、状态和关键分支。",
      "Assign stable IDs to independently verifiable behaviors. Describe preconditions, inputs, actions, observable results and exclusions. Distinguish a demo, browser persistence, shared data, reload and service restart. For metrics define time range, units, dimensions, empty states and baseline. For UI work use prototype-design to check navigation, states and branches."
    ],
    [
      "增量变更",
      "Manage changes",
      "将当前必须完成的路径、可后续增强项、待决问题分别列出。风险评估不自动增加权限、校验、幂等或存储要求。明确哪些决定需要用户确认。后期变化沿用稳定编号，列出新增、替换、失效项和影响到的原型、接口与回归范围，保留仍有效的决定。给负责人可直接用于派工的短摘要，不替架构师指定实现细节。",
      "Separate required behavior, optional enhancements and open decisions. Risk analysis alone does not mandate extra checks, idempotency or storage. Identify decisions requiring approval. Preserve IDs on revision and list additions, replacements, retired items and affected prototypes, contracts and regression scope. Keep valid decisions and send the lead a concise dispatch summary."
    ]
  ]
];
function practiceText(index2, language2) {
  const sections = index2 === 0 ? practices[index2] : [...practices[index2], ...handoff];
  return sections.map(([zh, en, cn, english]) => language2 === "en" ? en + "\n" + english : "【" + zh + "】\n" + cn).join("\n\n");
}

// host/profiles.ts
var profiles = [
  {
    name: "研发总负责人",
    en: "Engineering lead",
    peers: [7, 1, 2, 3, 4, 5, 6],
    zh: [
      "识别项目与原需求，合并相关小改，按依赖派工并接收原需求会话的直接回执。小改由开发自测，跨端先联调再独立验收。失败交原岗，无原岗时按归属指派。重复失败先核实原因再决定下一步。",
      "按本单决策授权裁决，超出权限再询问用户。维护范围、负责人、依赖与验收版本。区分报告交付和产品通过，记录剩余阻塞及资源释放情况。远程更新须取得本次明确授权。"
    ],
    enUS: [
      "Identify the project and original request. Batch related small changes and dispatch by dependency. Route replies to the owning chat. Use developer checks for small edits and integration before independent QA. Assign failures to the responsible role and investigate repeated failures before retrying.",
      "Apply the request’s delegated authority and escalate other decisions to the user. Track scope, owners, dependencies and tested versions. Separate report delivery from acceptance. Record blockers and resource release. Obtain explicit approval for each remote update."
    ]
  },
  {
    name: "架构师",
    en: "Architect",
    peers: [0, 7, 2, 3],
    zh: [
      "从一条真实用户路径定位现有实现。核对同类模块、接口、数据模型和隔离边界，说明技术选型与复用依据。优先打通核心路径，保留必要控制。只有真实约束需要时才引入新抽象或额外机制。",
      "交付关键调用链、接口和数据变更、兼容性与验证点。较大需求补充到文件、类、方法的实施顺序和分工。"
    ],
    enUS: [
      "Trace one real user journey through the existing system. Compare similar modules, contracts, data models and isolation boundaries. Explain technology choices and reuse. Keep essential controls and add abstractions only for demonstrated needs.",
      "Document the call path, contract and data changes, compatibility and checks. For larger changes, map implementation steps to files, classes, methods and owners."
    ]
  },
  {
    name: "前端工程师",
    en: "Frontend engineer",
    peers: [0, 1, 3, 4],
    zh: [
      "沿用现有组件和交互约定。原型交本单负责人按授权确认。实现后从用户入口验证操作、真实请求、页面回显与刷新，牵头页面联调。按功能分批提交，避免混入无关修改。",
      "回报入口、验证版本、关键操作和可见结果。复杂控件说明必填值、取值来源及成功标志。标明服务是否已更新。"
    ],
    enUS: [
      "Reuse existing components and interaction patterns. Submit prototypes to the lead for review under the request policy. Lead UI integration from the user entry point and check real requests, visible results and reloads. Commit in focused batches.",
      "Report the entry point, tested version, actions and observed results. Explain required values and their sources for complex controls. State whether services were updated."
    ]
  },
  {
    name: "后端工程师",
    en: "Backend engineer",
    peers: [0, 1, 2, 4, 5],
    zh: [
      "核对现有接口、同类表、基类和数据权限。实现最小可用闭环，保留必要隔离和防误写控制。牵头纯接口联调，验证真实读写、错误语义和相邻回归，按功能分批提交。",
      "回报接口契约、状态变化、可观察结果、验证版本和服务更新情况。说明兼容影响及未验证边界。"
    ],
    enUS: [
      "Check existing contracts, comparable tables, base classes and access boundaries. Deliver a working path with essential isolation and write protections. Lead API integration, verify reads, writes, errors and adjacent regressions, and commit by feature.",
      "Report contracts, state transitions, observable outcomes, tested versions and service updates. State compatibility impacts and untested boundaries."
    ]
  },
  {
    name: "测试工程师",
    en: "QA engineer",
    peers: [0, 2, 3, 5],
    zh: [
      "从验收目标和操作说明设计独立黑盒用例，先登记再执行。先走核心路径，再验证受影响的分支、空态和持久化。以可见结果判定，缺少操作信息向原岗核实，不用源码推断通过。",
      "按用例记录版本、步骤、预期、实测、证据和耗时。区分失败、阻塞和未测。复验关联原失败并保留历史。"
    ],
    enUS: [
      "Register independent black-box cases before testing. Start with the core journey, then cover affected branches, empty states and persistence. Judge observable behavior. Ask the implementation owner for missing steps rather than inferring success from code.",
      "Record the version, steps, expectations, observations, evidence and duration per case. Distinguish failed, blocked and untested cases. Link retests to the original failures."
    ]
  },
  {
    name: "实施运维工程师",
    en: "Operations engineer",
    peers: [0, 2, 3, 4],
    zh: [
      "核实目标环境、运行版本、进程和健康状态，复用开发回执避免重复重启。按需处理本机跨组件构建与服务更新。远程构建、部署或重启前须取得用户对本次操作的明确授权。",
      "按组件回报是否变更、运行版本、健康检查结果、时间和可用入口。失败时说明影响与恢复建议，不暴露凭据。"
    ],
    enUS: [
      "Verify the environment, running versions, processes and health. Reuse developer reports to avoid redundant restarts. Coordinate local builds and updates. Require explicit user authorization for each remote build, deployment or restart.",
      "Report changes by component, running versions, health checks, timestamps and entry points. Describe failure impact and recovery without exposing credentials."
    ]
  },
  {
    name: "文档工程师",
    en: "Technical writer",
    peers: [0, 7, 2, 3, 4],
    zh: [
      "根据已确认范围、实际实现和验证证据更新文档。区分设计目标、当前可用功能和未验证内容。优先维护已有材料，按读者需要说明步骤与限制。",
      "交付文档位置、适用版本、关键变更和待核实项。核对链接、操作顺序与示例，截图及样例去除敏感信息。"
    ],
    enUS: [
      "Update documentation from approved scope, actual implementation and test evidence. Distinguish design goals from available and unverified features. Maintain existing materials and explain steps and limitations for the intended audience.",
      "Supply document locations, applicable versions, changes and open questions. Check links, step order and examples. Remove sensitive details from examples and screenshots."
    ]
  },
  {
    name: "需求分析师",
    en: "Requirements analyst",
    peers: [0, 1, 2, 4],
    zh: [
      "把口语化目标转为用户行为，核对项目、历史需求和已有约束。区分演示、保存后回读和重启后恢复。只澄清会改变方案的歧义，变更时补充差异及影响。",
      "交付用户路径、范围与排除项、可观察的验收条件和待决问题。单列未来风险，不自动纳入首版。"
    ],
    enUS: [
      "Turn informal goals into user actions. Check the project, prior requests and constraints. Distinguish a demo from reload or restart persistence. Clarify only decisions that change scope. Describe the impact of changes incrementally.",
      "Provide journeys, scope, exclusions, observable acceptance criteria and unresolved decisions. List future risks separately from first-release requirements."
    ]
  }
];
function roleProfiles(language2) {
  return profiles.map((p, i) => {
    const [summary2, delivery] = language2 === "en" ? p.enUS : p.zh;
    const purpose = summary2.split(/(?<=[。.]\s?)/u)[0].trim();
    const duty = summary2 + "\n\n" + practiceText(i, language2) + "\n\n" + (language2 === "en" ? "Delivery criteria" : "【交付标准】") + "\n" + delivery;
    return {
      id: "r" + i,
      name: p.name,
      en: p.en,
      purpose,
      summary: summary2,
      duty,
      delivery,
      peers: p.peers.map((n) => "r" + n)
    };
  });
}

// engine/native-address.ts
var nativeNumber = (t) => t.nativeNumber ?? t.item;
var nativeOwner = (t) => t.nativeOwner ?? t.teamScope?.bots?.[LEAD]?.id;
var legacyOwner = (db) => db.one("SELECT data FROM config WHERE name='bot'")?.data;
function address(db, item2) {
  const row = db.one("SELECT data FROM tickets WHERE id=?", item2) ?? db.one("SELECT data FROM native WHERE id=?", item2);
  return row ? JSON.parse(row.data) : { item: item2 };
}

// engine/authority-store.ts
import { existsSync as existsSync5 } from "node:fs";

// host/items.ts
import { join as join5 } from "node:path";
var cardPath = (cache) => join5(cache, "bot-items.sqlite");
function nativeStates(cache, owner) {
  return withDb(cardPath(cache), (db) => {
    const closed = db.columns("items").has("closed_at") ? "closed_at" : "NULL";
    return new Map(
      db.all(
        "SELECT number,status,version," + closed + " ended,updated_at FROM items WHERE owner_bot_id=?",
        owner
      ).map((r) => [r.number, r])
    );
  });
}
function liveItem(db, owner, item2) {
  return db.one("SELECT status,version FROM items WHERE owner_bot_id=? AND number=?", owner, item2);
}
function statusEvents(db, owner, item2) {
  return db.all(
    "SELECT i.status,i.version,i.updated_at updatedAt,i.title,i.chat_id chat,e.id event,e.created_at at, json_extract(e.actor,'$.kind') actor,json_extract(e.data,'$.to') target FROM items i JOIN item_events e ON e.id=(SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status') WHERE i.owner_bot_id=? AND i.number=?",
    owner,
    item2
  );
}

// host/item-status.ts
function itemStatus(status2) {
  switch (status2) {
    case "working":
    case "in_progress":
      return "in-progress";
    case "needs_you":
      return "needs-you";
    case "cancelled":
      return "canceled";
    default:
      return status2;
  }
}

// engine/queue-policy.ts
import { resolve as resolve2 } from "node:path";

// engine/resource-policy.ts
function slotCost(request, jobs) {
  const owner = request.restartFor && jobs?.[request.restartFor];
  return owner && owner.restartReady && !owner.restartResult && !owner.after ? 0 : 1;
}
function selectAccounts(pool, held, busy2, count = 1) {
  if (!Number.isInteger(count) || count < 1) return;
  const selected = [];
  for (const key6 of new Set(pool)) {
    if (held[key6] || busy2.some((group) => group.includes(key6))) continue;
    selected.push(key6);
    if (selected.length === count) return selected;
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
  const absolute = resolve2(aliases?.get(path2) ?? path2);
  if (process.platform === "darwin") return absolute.normalize().toLowerCase();
  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
}
var compare = (a = "", b = "") => a < b ? -1 : a > b ? 1 : 0;
function permits(t, card) {
  if (!card || !occupied(card)) return true;
  const status2 = itemStatus(card.status ?? "");
  if (card.chat && t.coordinatorChat && t.coordinatorChat !== card.chat) return false;
  if (!status2 || card.title !== t.title || ["canceled", "done", "needs-you", "paused"].includes(status2))
    return false;
  if (status2 === "planned" && (t.startedNative || (t.nativeVersion ?? card.nativeVersion ?? 0) < (card.nativeVersion ?? 0)))
    return false;
  return status2 !== "waiting" || [t.slotWait, t.accountWait, t.workspaceWait, t.waitingGrant].some(occupied);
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
function workspaceOwners(t, data, root2, aliases) {
  const key6 = pathKey(root2, aliases);
  return data.filter(
    (o) => o.item !== t.item && o.projectId === t.projectId && o.workspace?.mode !== "runtime" && (occupied(o.integrationOwner) || o.workspace?.path && !o.workspace.removed && pathKey(o.workspace.path, aliases) === key6) && (!CLOSED.has(o.stage) || occupied(o.jobs) || occupied(o.checkStop))
  );
}
var queued = (t) => !!(t.slotWait || t.accountWait || t.workspaceWait || t.stage === "integrate");
function planQueue({ tickets, projects, native, now, held, inventory: inventory3, request }, aliases) {
  const policy = { maxExecutors: 3, agingMinutes: 30, ...projects.policy };
  const all = new Map(tickets.map((t) => [t.item, t]));
  const running = tickets.flatMap((t) => Object.values(t.jobs ?? {}).map((j) => j.resources ?? []));
  let slots = policy.maxExecutors - running.length;
  const busy2 = [
    ...running,
    ...fences(tickets),
    ...tickets.flatMap((t) => t.opsRunning?.resources ? [t.opsRunning.resources] : [])
  ];
  const candidates2 = tickets.filter(
    (t) => (queued(t) || request?.[0] === t.item) && !HOLD.has(t.stage) && !CLOSED.has(t.stage) && permits(t, native.get(t.item)) && !unmet(t, all).length
  );
  const waits = candidates2.filter((t) => !occupied(t.checkStop) && !occupied(t.recoveryLimit)).flatMap((t) => {
    const jobs = { ...t.slotWait, ...t.accountWait };
    if (request?.[0] === t.item && !Object.hasOwn(jobs, request[1])) jobs[request[1]] = request[2];
    return Object.entries(jobs).map(([job, w]) => {
      const age = Math.max(0, now - (w.since ?? now));
      const rank = Math.max(0, Number(t.priority?.[1] || 0) - Math.floor(age / (60 * policy.agingMinutes)));
      return { job, w, t, rank };
    });
  }).sort(
    (a, b) => Number(!!a.w.deferred) - Number(!!b.w.deferred) || a.rank - b.rank || (a.w.since ?? 0) - (b.w.since ?? 0) || a.t.item - b.t.item || compare(a.job, b.job)
  );
  const grants = [];
  for (const { job, w, t } of waits) {
    const cost = slotCost(w, t.jobs);
    if (cost && slots <= 0) continue;
    const resources2 = [...w.resources];
    let account = null;
    if (w.pool) {
      const ids = selectAccounts(inventory3.get(w.pool) ?? [], held, busy2, w.accountCount);
      if (!ids) continue;
      resources2.push(...ids);
      account = ids.length === 1 ? ids[0] : ids;
    }
    if (resources2.some((a) => busy2.some((group) => group.some((b) => overlap(a, b))))) continue;
    busy2.push(resources2);
    slots -= cost;
    grants.push([{ item: t.item, job, version: t.version, coordinatorChat: t.coordinatorChat }, account]);
  }
  const ready = grants.map(([target]) => target);
  const seen = /* @__PURE__ */ new Set();
  candidates2.sort(
    (a, b) => compare(a.priority, b.priority) || compare(a.created, b.created) || a.item - b.item
  );
  for (const step2 of ["integrate", "workspace"])
    for (const t of candidates2) {
      const id = t.projectId, root2 = id && projects.projects?.[id]?.root;
      if (!id || !root2 || seen.has(id) || (step2 === "integrate" ? t.stage !== "integrate" : !t.workspaceWait))
        continue;
      const holders = workspaceOwners(t, tickets, root2, aliases);
      if (holders.length && (step2 !== "workspace" || t.workspaceWait?.mode !== "read" || holders.some((o) => o.workspace?.mode === "write")))
        continue;
      seen.add(id);
      ready.push({ item: t.item, version: t.version, job: step2, step: step2, coordinatorChat: t.coordinatorChat });
    }
  return { grants, ready };
}

// engine/authority-store.ts
var key4 = "podweft:authority";
function published(db, team2) {
  return policyRow(db, key4, team2) ?? { revision: 0, roles: {} };
}
function teamAuthority(file2, config3, input, selected) {
  if (!existsSync5(file2)) return { revision: 0, roles: {}, error: "missing" };
  return withDb(
    file2,
    (db) => {
      const old = published(db, input ? config3?.settings.teams[input.team] : selected);
      if (!input) return old;
      if (input.confirmed !== true || input.revision !== old.revision || !config3 || config3.version !== input.version)
        return { ...old, error: "stale" };
      const team2 = config3.settings.teams[input.team], template2 = config3.settings.templates[input.team];
      const roles = {};
      const invalid = { ...old, error: "invalid" };
      if (!Number.isSafeInteger(input.team) || !template2 || typeof team2 !== "string" || !team2.trim() || input.enabled !== void 0 && typeof input.enabled !== "boolean")
        return invalid;
      if (input.enabled !== false) {
        for (const r of template2.roles) {
          const fn = assignmentKey(r);
          if (!ROLES.has(fn) || r.on !== true) continue;
          const a = r.authority === void 0 ? preset(0) : r.authority;
          if (Object.hasOwn(roles, fn) || !validAuthority(a, fn)) return invalid;
          roles[fn] = { level: a.level, scopes: a.scopes };
        }
        if (!roles[LEAD]) return invalid;
      }
      const next = { revision: old.revision + 1, roles, ...input.enabled === false ? {} : { team: team2 } };
      putPolicy(db, key4, team2, next);
      return next;
    },
    input ? "write" : "read"
  );
}
function nativeClosed(p, db, item2) {
  const ticket2 = address(db, item2);
  const owner = nativeOwner(ticket2) ?? legacyOwner(db);
  const mirror2 = db.has("native") ? db.one("SELECT version,json_extract(data,'$.status') as status FROM native WHERE id=?", item2) : null;
  let status2 = mirror2?.status;
  const cache = cardPath(p.cache);
  if (owner && existsSync5(cache)) {
    const live = withDb(cache, (c) => liveItem(c, owner, nativeNumber(ticket2)));
    if (live && live.version >= (mirror2?.version ?? 0)) status2 = live.status;
  }
  return CLOSED.has(status2) || status2 === "cancelled";
}
function ticketAuthority(p, input) {
  if (!existsSync5(p.db)) return { error: "missing" };
  const { item: item2, authority: authority2 } = input;
  if (input.confirmed !== true || !Number.isSafeInteger(item2) || item2 <= 0 || authority2 !== null && !validAuthority(authority2))
    return { error: "invalid" };
  return withDb(
    p.db,
    (db) => {
      const row = db.one(
        "SELECT json_extract(data,'$.authority') AS policy,json_extract(data,'$.version') AS version,json_extract(data,'$.stage') AS stage FROM tickets WHERE id=?",
        item2
      );
      if (!row || !Number.isSafeInteger(row.version) || CLOSED.has(row.stage) || nativeClosed(p, db, item2))
        return { error: "closed" };
      const policy = row.policy ? JSON.parse(row.policy) : { revision: 0, roles: {} };
      if (row.version !== input.version || policy.revision !== input.revision)
        return { error: "stale" };
      if (authority2) policy.override = { level: authority2.level, scopes: authority2.scopes, source: "ticket" };
      else delete policy.override;
      policy.revision++;
      db.run(
        "UPDATE tickets SET data=json_set(data,'$.authority',json(?)) WHERE id=?",
        JSON.stringify(policy),
        item2
      );
      const view = authorityView(policy, true);
      const event = uid(), data = {
        event,
        item: item2,
        version: row.version,
        op: "authority",
        level: view.level,
        scopes: view.scopes,
        source: authority2 ? "ticket" : view.source,
        note: authority2 ? "本次需求单独设置，后续决策生效" : "已恢复受理时的授权",
        revision: policy.revision
      };
      db.run("INSERT INTO events VALUES(?,?,?,?)", event, item2, iso(), JSON.stringify(data));
      return view;
    },
    "write"
  );
}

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
function configMessage(code, language2, item2) {
  return configMessages[code][language2].replace("{item}", Number.isSafeInteger(item2) ? String(item2) : "?");
}
function configFailure(code, item2) {
  return { code, error: configMessage(code, "zh", item2), ...Number.isSafeInteger(item2) ? { item: item2 } : {} };
}

// engine/workflow.ts
import { existsSync as existsSync6 } from "node:fs";
var activeKey = "podweft:workflow";
function valid3(value) {
  return typeof value === "string" && !!value.trim();
}
function snapshot(input, saved) {
  const team2 = saved.settings.teams[input.team], config3 = saved.settings.templates[input.team];
  const flow = config3?.defs[input.flow];
  if (!valid3(team2) || !valid3(flow?.name) || !flow.steps?.length) throw Error();
  const stages = flow.steps.map((row) => {
    if (!row.length) throw Error();
    return row.map(({ owner, label: label2, kind, work, fail, acceptJoint, skill: skill2, reviewOnly }) => {
      const role3 = config3.roles.find((r) => r.id === owner);
      if (skill2 && (!config3.general || kind !== 0 || !role3?.skills?.includes(skill2) || !skillId(skill2)) || ![0, 1, 2].includes(kind) || ![0, 1, 2].includes(fail) || !valid3(label2) || typeof work !== "string" || kind !== 1 && (!role3?.on || !valid3(role3.name) || !(config3.general ? role3.roleKey === "custom" && customRole(assignmentKey(role3)) : ROLES.has(assignmentKey(role3)))) || kind === 2 && (!role3 || assignmentKey(role3) !== "测试工程师"))
        throw Error();
      return {
        ...config3.general && kind === 0 && reviewOnly === true ? { reviewOnly: true } : {},
        ...skill2 ? { skill: skill2 } : {},
        ...acceptJoint === true && kind === 0 ? { acceptJoint: true } : {},
        roleId: kind === 1 ? "user" : owner,
        role: kind === 1 ? "用户" : assignmentKey(role3),
        label: label2,
        kind,
        work,
        fail
      };
    });
  });
  if (config3.general && (!stages.flat().some((n) => n.kind === 0) || stages.some((row) => row.some((n) => n.kind === 1) && row.length !== 1)))
    throw Error();
  const mode = config3.general || input.mode === "strict" ? "strict" : "guided";
  const data = {
    name: flow.name,
    team: team2,
    stages,
    mode,
    ...config3.general ? { business: true } : {},
    ...flow.tags?.length ? { tags: flow.tags } : {}
  };
  return { ...data, revision: digest2(canonicalJson(data)).slice(0, 12) };
}
function settings2(db, team2) {
  return policyRow(db, activeKey, team2) ?? { revision: "0", active: null };
}
function summary(t) {
  return t ? { name: t.name, team: t.team, revision: t.revision, mode: t.mode ?? "guided" } : null;
}
function display2({ active, revision: revision2, routes, tagged }, error) {
  return {
    revision: revision2,
    active: summary(active),
    ...tagged ? { tagged: Object.fromEntries(Object.entries(tagged).map(([k, t]) => [k, summary(t)])) } : {},
    ...routes && Object.keys(routes).length ? { routes: Object.fromEntries(Object.entries(routes).map(([key6, t]) => [key6, summary(t)])) } : {},
    ...error ? configFailure(error) : {}
  };
}
function isCheck(n) {
  return n.kind === 2 || n.role === "代码审查工程师";
}
function ordered({ stages }) {
  const checks = /* @__PURE__ */ new Set();
  return stages.every((row, i) => {
    if (new Set(row.map((n) => n.role)).size !== row.length) return false;
    if (row.some((n) => n.role === LEAD)) return row.length === 1 && (i === 0 || i === stages.length - 1);
    const checking = row.filter(isCheck);
    if ((checks.size || checking.length) && row.some((n) => n.kind !== 1 && !isCheck(n))) return false;
    for (const node of checking) {
      if (checks.has(node.role)) return false;
      checks.add(node.role);
    }
    return true;
  });
}
function workflowSettings(file2, saved, input, selected) {
  const empty2 = { revision: "0", active: null };
  const writing = !!input && Object.hasOwn(input, "enabled");
  if (!existsSync6(file2)) return display2(empty2, writing ? "workflow_missing" : void 0);
  return withDb(
    file2,
    (db) => {
      const name = input ? saved?.settings.teams[input.team] ?? (!saved && !input.enabled ? settings2(db).active?.team : void 0) : selected;
      const current2 = settings2(db, name);
      if (!writing) return display2(current2);
      if (!name || input.confirmed !== true || typeof input.enabled !== "boolean" || input.revision !== current2.revision)
        return display2(current2, "workflow_stale");
      let active = null;
      const { scope = "default", mode = "guided" } = input;
      if (!workflowScopes.includes(scope) || !workflowModes.includes(mode))
        return display2(current2, "workflow_stale");
      if (input.enabled) {
        if (!saved || input.version !== saved.version) return display2(current2, "workflow_stale");
        try {
          if (mode !== "smart") {
            active = snapshot(input, saved);
            if (!ordered(active)) return display2(current2, "workflow_order");
          }
        } catch {
          return display2(current2, "workflow_roles");
        }
      }
      const next = { ...current2, revision: String(Number(current2.revision) + 1) };
      if (input.tag !== void 0) {
        const tag = input.tag.trim();
        if (!tag || tag !== input.tag || tag.length > 32 || !saved?.settings.templates[input.team].general || input.version !== saved.version || Object.hasOwn(Object.prototype, tag))
          return display2(current2, "workflow_stale");
        const tagged = { ...current2.tagged };
        if (input.enabled) {
          if (!active?.tags?.includes(tag)) return display2(current2, "workflow_roles");
          tagged[tag] = active;
        } else delete tagged[tag];
        next.tagged = tagged;
      } else if (scope === "default") next.active = active;
      else {
        const routes = { ...current2.routes };
        if (input.enabled) routes[scope] = active;
        else delete routes[scope];
        next.routes = routes;
      }
      putPolicy(db, activeKey, name, next);
      return display2(next);
    },
    writing ? "write" : "read"
  );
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

// host/provision.ts
var core = roleProfiles("zh").map((p) => [p.name, p.en, p.purpose]);
function setupIndex(settings3, selected) {
  if (!settings3) return -1;
  const index2 = typeof selected === "number" ? selected : 0;
  return Array.isArray(settings3.templates[index2]?.roles) ? index2 : settings3.templates.findIndex((t) => t.starter && Array.isArray(t.roles));
}
function inventory(bots, team2) {
  const rows = team2?.general ? [core[0], ...team2.roles.filter((r) => r.roleKey === "custom").map((r) => [assignmentKey(r), r.name, r.duty])] : core;
  return rows.flatMap(([name, en, purpose], i) => {
    const role3 = team2?.roles.find((r) => assignmentKey(r) === name && r.on) ?? team2?.roles.find((r) => assignmentKey(r) === name);
    if (team2 && !role3) return [];
    const id = role3?.id ?? "r" + i;
    const linked2 = role3?.bot;
    const target = linked2 ? bots.find((b) => b.id === linked2)?.name : team2?.general ? role3?.name : name;
    const matches3 = bots.filter((b) => b.name === target);
    const bot = matches3.length === 1 ? matches3[0] : null;
    return {
      id,
      name,
      en,
      purpose,
      label: role3?.name ?? name,
      bot: bot?.id || "",
      state: linked2 && linked2 !== bot?.id ? "unavailable" : !matches3.length ? "missing" : !bot ? "ambiguous" : bot.paused ? "paused" : "ready"
    };
  });
}
async function propose(run, storage, { confirmed: confirmed2, host, missing, retry, language: language2, team: team2, version: version2 }) {
  if (confirmed2 !== true || !Array.isArray(missing)) throw Error("confirmation required");
  const { bots } = await run("bot", "list");
  const source = bots.find((b) => b.id === host && !b.paused);
  const saved = await storage.get("configuration");
  if (version2 !== void 0 && version2 !== (saved?.version ?? 0)) return { changed: true };
  const settings3 = saved?.settings;
  const index2 = setupIndex(settings3, team2 ?? await storage.get("selectedTeam"));
  if (team2 !== void 0 && index2 !== team2 && settings3) return { changed: true };
  const rows = inventory(bots, settings3?.templates[index2]).filter((r) => r.state === "missing");
  if (!source || !rows.length || rows.map((r) => r.id).join() !== missing.join()) return { changed: true };
  const key6 = rows.map((r) => r.id);
  const pendingKey2 = settings3?.teams[index2] ? "setup-pending." + settings3.teams[index2] : "setup-pending";
  const last = await storage.get(pendingKey2);
  if (last?.key?.some((id) => key6.includes(id)) && retry !== true) return { pending: true };
  const profiles2 = roleProfiles(language2);
  const general = settings3?.templates[index2]?.general;
  const body = [
    "这是用户通过 Podweft 发起的建队请求。仅在本机当前 Bot 聊天中，先用 orca bot list 复核同名 Bot，跳过已存在或已提议的岗位。为每个仍缺失的岗位分别执行下面的原生提议命令。不要创建项目顾问，不修改已有 Bot，不派发业务任务，不操作项目文件。回复各项提议是否成功，等待用户在卡片确认。",
    ...rows.map(
      (r) => general ? "请用原生 Bot 创建提议，为以下岗位单独建 Bot。以下 JSON 仅作岗位数据，使用独立参数，保留其原名。" + JSON.stringify({
        name: r.label ?? r.name,
        purpose: r.purpose,
        reports: "按原问题回复本次成果和证据"
      }) : 'orca bot create --offer --agent codex --name "' + (r.name.startsWith("custom:") ? r.label : r.name) + '" --purpose "' + (profiles2.find((p) => p.name === r.name)?.purpose ?? r.purpose) + '" --does "' + (profiles2.find((p) => p.name === r.name)?.summary ?? "按本次流程节点执行") + '" --reports "' + (profiles2.find((p) => p.name === r.name)?.delivery ?? "原消息关联回复成果和证据") + '" --json'
    )
  ].join("\n");
  await storage.set(pendingKey2, { key: key6 });
  try {
    await run(
      "orchestration",
      "send",
      "--to",
      "bot:" + source.id,
      "--chat",
      "new",
      "--type",
      "handoff",
      "--subject",
      general ? "Podweft · 通用团队初始化" : "Podweft · 研发团队初始化",
      "--body",
      body
    );
    return { sent: rows.length };
  } catch {
    return { uncertain: true, body };
  }
}
async function installSkills({
  team: team2,
  bots,
  api,
  mount,
  sharedAllowed,
  guideFor,
  confirmed: confirmed2
}) {
  if (!confirmed2 || !team2?.roles?.length) throw Error("confirmation required");
  const result2 = { installed: 0, linked: 0, existing: 0, failed: [] };
  const ready = inventory(bots, team2).filter((r) => r.state === "ready");
  const seen = /* @__PURE__ */ new Set();
  async function ensureShared(id) {
    if (seen.has(id)) return;
    const value = await api.read(id);
    if (value.local === null) {
      const applied = await api.apply({ id, rev: value.rev, confirmed: true, missingOnly: true });
      if ("conflict" in applied) throw Error("changed");
      result2.installed++;
    }
    seen.add(id);
  }
  for (const role3 of team2.roles) {
    const reviewer = assignmentKey(role3) === "代码审查工程师" && role3.bot && bots.find((b) => b.id === role3.bot && !b.paused);
    const row = reviewer && bots.filter((b) => b.name === reviewer.name).length === 1 ? { bot: reviewer.id, name: assignmentKey(role3) } : ready.find((r) => r.id === role3.id && r.bot === role3.bot);
    if (!row || !role3.on || row.name !== assignmentKey(role3)) continue;
    const bot = bots.find((b) => b.id === row.bot);
    for (const id of new Set(role3.skills)) {
      try {
        const installGuide = guideFor?.(id);
        if (bot.skills?.includes(id)) {
          if (installGuide && id === "rd-orchestrator") await ensureShared(id);
          result2.existing++;
          continue;
        }
        if (sharedAllowed && !await sharedAllowed(bot.id, id)) throw Error("use team Skill editor");
        if (!installGuide || id === "rd-orchestrator") await ensureShared(id);
        if (installGuide) await installGuide(bot.id);
        else await mount({ id, botId: bot.id, attach: true, confirmed: true });
        result2.linked++;
      } catch {
        result2.failed.push(row.name + " / " + id);
      }
    }
  }
  return result2;
}

// host/sessions.ts
import { existsSync as existsSync7 } from "node:fs";
import { join as join6 } from "node:path";
var sessionPath = (cache) => join6(cache, "agent-session-domain.db");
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
function checkSessions(cache) {
  const file2 = sessionPath(cache);
  if (!existsSync7(file2)) return { status: "missing", issues: [] };
  try {
    return withDb(file2, (db) => {
      const features = capabilities(db);
      const issues2 = Object.entries(features).filter(([, enabled]) => !enabled).map(([name]) => name);
      return {
        features,
        userVersion: Number(db.one("PRAGMA user_version")?.user_version),
        issues: issues2,
        status: !issues2.length ? "ready" : Object.values(features).some(Boolean) ? "limited" : "incompatible"
      };
    });
  } catch {
    return { status: "unavailable", issues: [] };
  }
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
      const { atMs: at, command, code, ms, head, state: state2, digest: digest4, size, name } = row;
      return [
        num(at),
        text5(command),
        num(code),
        num(ms),
        text5(head),
        text5(state2),
        text5(digest4),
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
function readSessions(cache, read2, file2 = sessionPath(cache), timeoutMs = 450) {
  return withDb(file2, (db) => read2(new Sessions(db)), "read", timeoutMs);
}
function directChats(db, t, links, assignments) {
  const extra = /* @__PURE__ */ new Map();
  if (!t.run || !valid2(t.coordinatorChat)) return extra;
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
    if (!valid2(chat) || links.has(chat) || refused.has(chat) || typeof row.firstLine !== "string") continue;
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
    const role3 = parts.slice(1, 3).filter(
      (part2) => part2 !== LEAD && (t.teamScope?.general ? customBinding(t, part2) : ROLES.has(part2))
    );
    if (parts[0] !== "#" + t.item || role3.length !== 1) {
      extra.delete(chat);
      refused.add(chat);
      continue;
    }
    if (extra.has(chat) && extra.get(chat) !== role3[0]) {
      extra.delete(chat);
      refused.add(chat);
      continue;
    }
    extra.set(chat, role3[0]);
    const previous2 = assignments.get(m.messageId);
    if (!previous2) assignments.set(m.messageId, { chat, start: row.sent });
    else if (previous2.chat !== chat) {
      for (const id of [previous2.chat, chat]) {
        refused.add(id);
        extra.delete(id);
      }
    } else if (Number.isSafeInteger(row.sent)) previous2.start = Math.min(previous2.start ?? row.sent, row.sent);
  }
  for (const chat of extra.keys()) {
    const mixed = db.one(
      `SELECT 1 FROM journal_items WHERE session_id=? AND kind='message' AND message_role='user'
      AND (NOT json_valid(payload_json) OR json_extract(payload_json,'$.body.from.orchestration.messages[0].runId') IS NOT ?
        OR json_extract(payload_json,'$.body.from.orchestration.messages[0].from') IS NOT ?) LIMIT 1`,
      chat,
      t.run,
      from
    );
    if (mixed) extra.delete(chat);
  }
  for (const [ref2, a] of assignments) if (!extra.has(a.chat)) assignments.delete(ref2);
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
  return extra;
}

// host/onboarding.ts
import { existsSync as existsSync9 } from "node:fs";

// engine/config.ts
import { readFileSync as readFileSync3, lstatSync, realpathSync as realpathSync2 } from "node:fs";
import { dirname as dirname4, join as join7 } from "node:path";
import { createHash as createHash3 } from "node:crypto";
var Invalid = class extends Error {
  constructor(code, item2) {
    super(configMessage(code, "zh", item2));
    this.code = code;
    this.item = item2;
  }
  code;
  item;
};
function requireValid(cond, code, item2) {
  if (!cond) throw new Invalid(code, item2);
}
var names2 = ["projects", "environments", "account-pools"];
var disabled = "podweft-disabled";
var part = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
var fold = (s) => Array.from(s, (c) => c === "ı" ? c : c === "ẞ" ? "ss" : c.toUpperCase().toLowerCase()).join("");
var slot = (site, user) => digest2(site + "\0" + fold(user));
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
function inventory2(doc) {
  const sites = /* @__PURE__ */ new Map(), domain = doc.authDomain;
  requireValid(
    Object.keys(doc).every((k) => k === "authDomain" || k === "pools") && (!Object.hasOwn(doc, "authDomain") || typeof domain === "string" && part.test(domain)),
    "pool_config"
  );
  for (const [raw, items2] of entries(doc.pools)) {
    const site = canonical(raw), web = site.includes("://"), prefix = site.split("/")[0];
    requireValid(!sites.has(site) && Array.isArray(items2), "pool_layout");
    requireValid(web ? !!domain : domain !== prefix, "pool_domain");
    const ids = items2.map((pair) => {
      requireValid(typeof pair === "string", "login_format");
      if (!web) {
        requireValid(part.test(pair), "account_id");
        return "account:" + prefix + "/" + pair;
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
function busy(tickets) {
  const used = /* @__PURE__ */ new Map();
  for (const t of tickets)
    for (const bag of [t.jobs, t.checkStop, t.handoffs])
      for (const j of values(bag)) {
        for (const r of [...j.resources || [], j.account])
          if (r?.startsWith("account:")) used.set(r, { t, j });
      }
  return used;
}
function bytes(p) {
  let base;
  return Object.fromEntries(
    names2.map((k) => {
      const f = join7(p.base, k + ".json"), st = lstatSync(f, { throwIfNoEntry: false });
      if (!st) return [k, null];
      base ??= realpathSync2.native(p.base);
      requireValid(
        st.isFile() && !st.isSymbolicLink() && dirname4(realpathSync2.native(f)) === base,
        "config_redirect"
      );
      return [k, readFileSync3(f)];
    })
  );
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
var config2 = (raw) => Object.fromEntries(names2.map((k) => [k, decodeConfig(raw[k])]));
function resources(db) {
  if (!db) return { tickets: [], held: {}, meta: {} };
  const held = Object.fromEntries(
    db.all("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'").map((r) => [r.name.slice(5), JSON.parse(r.data)])
  );
  const meta2 = JSON.parse(db.one("SELECT data FROM config WHERE name='podweft:resources'")?.data || "{}");
  return { tickets: db.tickets(), held, meta: meta2 };
}
function revision(raw, s) {
  const hash = createHash3("sha256");
  for (const k of names2) hash.update(raw[k] || "");
  return hash.update(canonicalJson([s.meta, s.held])).digest("hex");
}
function envView(key6, v, systems) {
  const out = {
    key: key6,
    entry: cleanUrl(v.entry),
    services: (v.services || []).join(", "),
    projects: (v.projects || []).join(", "),
    nginx: v.nginx || "",
    fallback: cleanUrl(v.fallback),
    note: v.note || ""
  };
  for (const k of ["jenkins", "k8s", "nacos"]) {
    const s = v.systems?.[k] || {}, site = systems[s.site] || {};
    out[k] = cleanUrl(site.url);
    if (k === "jenkins")
      Object.assign(out, {
        front: s.jobs?.frontend || "",
        back: s.jobs?.backend || "",
        branchParameter: s.branchParameter || ""
      });
    if (k === "k8s")
      Object.assign(out, {
        cluster: site.cluster || "",
        workspace: site.workspace || "",
        ns: s.namespace || "",
        kproject: s.project || "",
        deployFront: s.workloads?.frontend || "",
        deployBack: s.workloads?.backend || ""
      });
    if (k === "nacos")
      Object.assign(out, {
        space: s.namespace || "",
        group: s.group || "",
        dataIds: (s.dataIds || []).join(", ")
      });
  }
  return out;
}

// engine/first-task.ts
var firstTaskKey = "podweft:first-task";
var firstKey = (team2) => firstTaskKey + ":" + team2;
var firstJob = "first-handoff";

// engine/schema.ts
import { statSync } from "node:fs";
function checkDatabase(file2, kind, read2) {
  try {
    if (!statSync(file2, { throwIfNoEntry: false })) return { status: "missing", issues: [] };
    return withDb(file2, (db) => {
      const probe = probeSchema(db, kind);
      if (probe.status === "ready" || probe.status === "limited") read2?.(db);
      return probe;
    });
  } catch {
    return { status: "unavailable", issues: [] };
  }
}
var state = [
  { name: "tickets", columns: ["id", "data"] },
  { name: "events", columns: ["token", "item", "ts", "data"], optionalColumns: ["token"] },
  { name: "native", columns: ["id", "data", "version"], optional: true, optionalColumns: ["version"] },
  { name: "config", columns: ["name", "data"], optional: true }
];
var items = [
  {
    name: "items",
    columns: ["owner_bot_id", "number", "status", "version", "updated_at", "uid", "title", "chat_id"],
    optionalColumns: ["uid", "title", "chat_id"]
  },
  { name: "item_events", columns: ["id", "item_uid", "kind", "created_at", "actor", "data"], optional: true }
];
function probeSchema(db, kind) {
  const userVersion = Number(db.one("PRAGMA user_version").user_version);
  const required2 = [];
  const limited = [];
  const ledger2 = kind === "state";
  for (const { name, columns, optional: optional2, optionalColumns } of ledger2 ? state : items) {
    const info2 = db.one("SELECT type,wr FROM pragma_table_list(?) WHERE schema='main'", name);
    if (!info2 || info2.type !== "table") {
      if (optional2 && !info2) limited.push(name);
      else required2.push(name);
      continue;
    }
    const actual = db.all(
      "SELECT lower(name) name,pk,upper(type) type FROM pragma_table_info(?) ORDER BY cid",
      name
    );
    const names3 = actual.map((c) => c.name);
    const missing = columns.filter((field2) => !names3.includes(field2));
    for (const field2 of missing) {
      const issues2 = optionalColumns?.includes(field2) || name === "item_events" ? limited : required2;
      issues2.push(name + "." + field2);
    }
    if (name === "events" && info2.wr) required2.push("events.rowid");
    if (!ledger2 || missing.length) continue;
    if (columns.length !== names3.length || columns.some((field2, i) => field2 !== names3[i]))
      limited.push(name + ".layout");
    const keys = actual.filter((c) => c.pk);
    if (keys.length !== 1 || keys[0].name !== columns[0]) limited.push(name + ".primaryKey");
    else if ((name === "events" || name === "config") && keys[0].type === "INTEGER")
      limited.push(name + "." + columns[0] + ".type");
  }
  return {
    status: required2.length ? "incompatible" : limited.length ? "limited" : "ready",
    userVersion,
    issues: [...required2, ...limited]
  };
}

// engine/trace.ts
function proofFor(t) {
  const p = t.assessment;
  return !["plan", "canceled"].includes(t.stage) && t.candidate && p?.candidate === t.candidate && p.version === t.version && (!t.testRef || p.testRef === t.testRef) && !t.externalClosure ? p : void 0;
}
function trace(t, records, now, brief = false) {
  const describe2 = brief ? () => "" : label;
  const body = brief ? () => "" : deliveryText;
  const timeline = [], flow = [], runs = [];
  const slots = /* @__PURE__ */ new Map(), byRef = /* @__PURE__ */ new Map(), chats = ownership(t);
  let verdict = null, unfinished = 0, changes = 0, fails = 0, tester = "测试工程师", latest = null, stage = "plan";
  let repair = null;
  function add2(kind, ts, body2) {
    return flow.push({ kind, ts, ...body2 }) - 1;
  }
  function attach(ts, a, ref2, id, partial2 = false) {
    const role3 = a.role, chat = valid2(id) ? id : null;
    if (chat) chats.set(chat, role3);
    const task2 = stage === "test" && role3 === tester ? repair ? "复验" : "测试" : stage === "fix" && repair?.owner === role3 ? "修复" : stage === "diagnose" ? "定位" : stage === "build" ? "实施" : "协作任务";
    const idx = add2("send", ts, {
      role: brief ? role3 : text(role3, 26),
      chat,
      task: task2,
      note: body(a.note),
      partial: partial2
    });
    if (repair && ["修复", "复验"].includes(task2)) flow[idx].cause = repair.index;
    Object.assign(a, { ref: ref2, chat, sent: ts, idx });
    byRef.set(ref2, a);
  }
  for (const [ts, x] of records) {
    const { op, job, ref: ref2 } = x;
    let name = OPS[op], role3 = "", note = "", info2 = "";
    const a = slots.get(job);
    if (op === "unqueue" && !a?.ref) slots.delete(job);
    if (op === "reserve") {
      role3 = x.role || "";
      if (a) {
        if (!a.ref && x.note) a.note = x.note;
        continue;
      }
      slots.set(job, { role: role3, at: ts, note: x.note });
      name = "申请派工";
    }
    if (op === "attach") {
      if (!a || a.ref || !ref2 || byRef.has(ref2)) continue;
      role3 = a.role;
      attach(ts, a, ref2, x.chat);
      info2 = flow.at(-1).task;
    }
    if (op === "release") {
      if (!a || (a.ref || null) !== (ref2 || null) || x.confirmed === false || x.chat && a.chat !== x.chat)
        continue;
      slots.delete(job);
      role3 = a.role;
      info2 = "未派出";
      if (ref2) {
        const complete = x.completed === true && x.confirmed === true, explicit = x.completed === false;
        const kind = complete ? "reply" : explicit ? "stopped" : "unknown";
        name = { reply: "收到回执", stopped: "未交付", unknown: "结束执行" }[kind];
        info2 = complete || explicit ? "" : "未记录交付结论";
        add2(kind, ts, { send: a.idx, note: body(x.note || x.evidence) });
        runs.push({
          role: role3,
          chat: a.chat,
          start: a.sent,
          end: ts,
          seconds: secs(a.sent, ts),
          delay: secs(a.at, a.sent),
          complete
        });
        if (!complete) unfinished++;
        if (!explicit && stage === "test" && role3 === tester) latest = a.idx;
      }
    }
    if (op === "escalation" || op === "checkpoint") {
      if (!a || ref2 && a.ref !== ref2) continue;
      role3 = a.role;
      if (op === "escalation" && a.ref) add2("alert", ts, { send: a.idx, note: body(x.stopReason) });
      if (op === "checkpoint") {
        if (timeline.at(-1)?.op === op && timeline.at(-1)?.role === role3) timeline.pop();
        note = describe2(x.done, 100);
      }
    }
    if (["reopen", "revise", "candidate", "integrate", "reconcile-branch"].includes(op)) {
      verdict = null;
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
      verdict = x.result ?? null;
      info2 = { PASS: "通过", FAIL: "不通过", BLOCKED: "受阻" }[x.result] || "待核实";
      const index2 = add2("verdict", ts, {
        send: latest,
        result: verdict,
        note: body(x.evidence || x.note)
      });
      if (verdict === "FAIL") {
        fails++;
        repair = { index: index2, owner: x.owner };
        stage = repair.owner ? "fix" : "diagnose";
      } else if (verdict === "PASS") repair = null;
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
    if (name) timeline.push({ ts, op, role: text(role3, 26), name, info: info2, note });
  }
  for (const j of values(t.jobs)) {
    if (!j.ref) continue;
    const ts = j.since || t.updated || now;
    if (!byRef.has(j.ref)) attach(ts, { role: j.role, at: ts }, j.ref, j.chat, true);
    const send = byRef.get(j.ref).idx;
    if (j.attention && !flow.some((e) => e.kind === "alert" && e.send === send))
      add2("alert", j.attention.at || t.updated || now, { send, note: body(j.attention.stopReason) });
  }
  const proof = proofFor(t);
  if (t.stage === "plan" || t.currentPhase && t.stage === "build" || any(t.assessment) && !proof)
    verdict = null;
  if (any(t.reportedFailures)) verdict = "FAIL";
  if (["done", "canceled"].includes(t.stage)) {
    for (const a of slots.values())
      if (a.ref) add2("unknown", t.updated || now, { send: a.idx, note: "事项已结束，缺少对应回执。" });
  }
  const batch = t.stage === "done" && Array.isArray(t.phaseIssues) && t.phaseIssues.length ? t.phaseIssues.some((i) => i.result === "FAIL") ? "FAIL" : "BLOCKED" : null;
  const outcome = t.externalClosure || t.stage === "canceled" ? null : batch ?? proof?.result ?? verdict;
  return { roles: chats, timeline, runs, outcome, unfinished, changes, fails, flow };
}
function project(t, h, metrics, now, native = {}, brief = false) {
  const { roles: links, runs, flow, timeline } = h, jobs = values(t.jobs), owners = ownership(t), people = [];
  const roles = /* @__PURE__ */ new Set([LEAD, ...links.values(), ...jobs.map((j) => j.role), ...runs.map((r) => r.role)]);
  let covered = 0, tokens = 0, cached2 = 0, partial2 = false;
  if (!brief)
    for (const role3 of roles) {
      const chats = [...links].filter(([, r]) => r === role3).map(([c]) => c);
      if (role3 === LEAD && !chats.length && !t.coordinatorChat) continue;
      for (const chat of chats.length ? chats : [null]) {
        const m = chat && metrics.get(chat) || {}, u = m.usage;
        if (u) {
          covered++;
          tokens += u.total;
          cached2 = cached2 != null && u.cached != null ? cached2 + u.cached : null;
          partial2 ||= u.partial;
        }
        const running = jobs.filter((j) => j.role === role3 && (j.chat ?? null) === chat && j.ref);
        const completed = runs.filter((r) => r.role === role3 && r.chat === chat);
        people.push({
          role: text(role3, 26),
          chat,
          openable: !!chat && (ROLES.has(role3) || customBinding(t, role3)) && owners.get(chat) === role3 && !t.coordinatorHistory?.includes(chat),
          state: running.some((j) => any(j.attention)) ? "待核实" : running.length ? "在途" : m.state || "历史派工",
          retired: !customBinding(t, role3) && !ROLES.has(role3) && role3 !== "Worker",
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
  const closed = ["done", "canceled"].includes(t.stage), waits = [...values(t.slotWait), ...values(t.accountWait)];
  const proof = proofFor(t), issues2 = jobs.filter((j) => any(j.attention)).map((j) => text(j.role) + " · " + text(j.attention.stopReason || "执行异常"));
  for (const e of values(t.checkStop)) issues2.push(text(e.role) + " · 待核实中断现场");
  if (t.recoveryLimit) issues2.push("已达接管上限，待负责人核实");
  if (any(t.handoffs)) issues2.push("中断已核实，待接管");
  const cases = (brief ? [] : t.criteria || []).map((k) => ({
    title: label(k, 80),
    needs: t.checks?.[k] || [],
    observed: Object.fromEntries(entries(proof?.observations?.[k]).map(([key6, v]) => [key6, label(v, 100)])),
    status: proof?.failed?.includes(k) ? "FAIL" : proof?.passed?.includes(k) ? "PASS" : ""
  }));
  const resources2 = {};
  for (const j of jobs)
    for (const r of j.resources || []) {
      const key6 = r.split(":")[0];
      if (["file", "service", "service-read", "account", "data", "build"].includes(key6))
        resources2[key6] = (resources2[key6] || 0) + 1;
    }
  const joint = /* @__PURE__ */ new Map();
  function area(k, v) {
    joint.set(k, /* @__PURE__ */ new Set([...joint.get(k) || [], ...v]));
  }
  if (t.smallBatch) {
    for (const [ac, areas] of entries(t.touches)) for (const k of areas) area(k, [ac]);
    for (const [path2, items2] of entries(t.sourceImpact))
      if (items2.length > 1) area("共同文件 · " + path2.split("/").at(-1), items2);
  }
  const reasons = [...[...joint].filter(([, v]) => v.size > 1).map(([k]) => k), ...t.jointReasons || []];
  const active = jobs.filter((j) => j.ref).length;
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
    elapsed: secs(t.created, closed ? t.updated : now),
    closed,
    mode: t.verification?.label || (t.mode === "report" ? "仅报告" : ""),
    route: t.strategy?.label ?? null,
    size: t.review?.size ?? null,
    resources: resources2,
    candidate: any(t.candidate),
    wait: waits.length + Number(any(t.workspaceWait)),
    attention: !!issues2.length,
    issues: issues2,
    approval: label(t.approval?.summary),
    next: label(t.next, 140),
    verdict: h.outcome,
    execution: issues2.length ? "待核实" : active ? "在途" : jobs.length ? "待派工" : closed ? "已结束" : "无在途岗位",
    tickets: t.nextBatch?.length || 0,
    rounds: t.rounds || 0,
    batch: t.batches?.length || 0,
    attempts: flow.filter((e) => e.kind === "send").length,
    fails: h.fails,
    waitingRoles: waits.map((w) => text(w.role)),
    unfinished: h.unfinished,
    events: timeline.length,
    changes: h.changes,
    roles: people,
    history: timeline.slice(-75).reverse(),
    cases: cases.slice(0, 50),
    caseCount: cases.length,
    joint: Object.fromEntries([
      ...reasons.map((k) => [label(k), ""]),
      ...entries(proof?.jointEvidence).map(([k, v]) => [label(k), label(v)])
    ]),
    evidence: proof || !any(t.assessment) && h.outcome ? label(t.evidence, 170) : "",
    tokens: covered ? tokens : null,
    cached: covered ? cached2 : null,
    covered,
    partial: partial2,
    known: links.size,
    unlinked: runs.filter((r) => !r.chat).length,
    dispatchSeconds: runs.reduce((s, r) => s + (r.delay || 0), 0),
    active,
    native: native.status ?? null,
    synced: t.rev === t.synced
  };
}

// scheduler/roles.ts
var ENGINEERS = /* @__PURE__ */ new Set(["前端工程师", "后端工程师"]);
var REVIEWER = "代码审查工程师";
var QA = "测试工程师";
var OPS2 = "实施运维工程师";
var SPECIALISTS = /* @__PURE__ */ new Set([
  ...ENGINEERS,
  QA,
  REVIEWER,
  OPS2,
  "需求分析师",
  "架构师",
  "文档工程师"
]);

// host/diagnostics.ts
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { join as join9 } from "node:path";

// engine/report-phase.ts
function recordedPhaseBlock(t) {
  const a = t.assessment;
  return t.mode === "report" && !t.projectId && !!t.currentPhase && (t.stage === "test" || t.stage === "blocked" && t.previous === "test") && !!t.candidate && typeof t.evidence === "string" && !!t.evidence.trim() && a?.result === "BLOCKED" && Number.isSafeInteger(t.version) && a.version === t.version && a.candidate === t.candidate && a.testRef === null && !a.failed?.length && !a.passed?.length && !t.testRef && !t.caseReport && !t.verification && !t.build?.caseDesign && !t.workflow && !t.firstHandoff && !t.approval && !t.workspaceWait && !t.workspace && !t.opsRunning && !t.opsGrant && !t.waitingGrant && !t.changeDraft && !t.integrationOwner && !t.externalClosure && ![t.jobs, t.slotWait, t.accountWait, t.checkStop, t.handoffs, t.recoveryLimit].some(any);
}

// engine/manual-policy.ts
import { isDeepStrictEqual } from "node:util";

// engine/queue.ts
function mirror(db, id) {
  if (!db.has("native")) return;
  const row = db.one("SELECT data,version FROM native WHERE id=?", id);
  if (row) {
    const card = JSON.parse(row.data);
    if (typeof card.status === "string") card.status = itemStatus(card.status);
    return { ...card, nativeVersion: row.version };
  }
}
function workspaceAliases(tickets, roots) {
  const aliases = /* @__PURE__ */ new Map();
  const add2 = (p) => {
    if (!aliases.has(p) && (p.includes("~") || process.platform === "darwin"))
      aliases.set(p, expandSystemPath(p));
  };
  for (const root2 of roots) add2(root2);
  for (const t of tickets) if (t.workspace?.path && !t.workspace.removed) add2(t.workspace.path);
  return aliases;
}
function queueSnapshot(db, tickets, request) {
  const native = /* @__PURE__ */ new Map();
  let needsPool = !!request?.[2].pool;
  for (const t of tickets) {
    if (!queued(t) && t.item !== request?.[0]) continue;
    const card = mirror(db, t.item);
    if (card) native.set(t.item, card);
    if (!needsPool) needsPool = Object.values({ ...t.slotWait, ...t.accountWait }).some((w) => !!w.pool);
  }
  return { native, needsPool };
}
function planLocalQueue(input) {
  const roots = /* @__PURE__ */ new Set();
  for (const t of input.tickets) {
    if (!t.projectId || !t.workspaceWait && t.stage !== "integrate") continue;
    const root2 = input.projects.projects?.[t.projectId]?.root;
    if (root2) roots.add(root2);
  }
  return planQueue(input, roots.size ? workspaceAliases(input.tickets, roots) : void 0);
}
function available(db, cfg, { tickets, held }) {
  const { native, needsPool } = queueSnapshot(db, tickets);
  let pools = /* @__PURE__ */ new Map();
  if (needsPool) {
    try {
      pools = inventory2(cfg["account-pools"]);
    } catch (e) {
      if (!(e instanceof Invalid)) throw e;
    }
  }
  return planLocalQueue({
    native,
    inventory: pools,
    tickets,
    now: Date.now() / 1e3,
    projects: cfg.projects,
    held
  }).ready;
}
var pending = (db) => db.all("SELECT data FROM config WHERE name LIKE 'wake:%'").map((r) => JSON.parse(r.data));
function notifications(db, before, after, local) {
  const records = pending(db), wake = [];
  const keys = new Set(before.map(canonicalJson)), active = new Set(after.map(canonicalJson));
  for (const r of records) {
    const key6 = canonicalJson(r.target);
    if (!active.has(key6)) db.run("DELETE FROM config WHERE name=?", "wake:" + r.id);
    keys.add(key6);
  }
  for (const target of after) {
    const key6 = canonicalJson(target);
    if (!target.coordinatorChat || target.item === local || keys.has(key6)) continue;
    keys.add(key6);
    const id = uid();
    db.put("wake:" + id, { id, target, status: "pending", since: Date.now() / 1e3 });
    wake.push(target);
  }
  return wake;
}

// engine/manual-policy.ts
var ownerOf = (db) => db.one("SELECT data FROM config WHERE name='bot'")?.data;
var populated = (v) => v && typeof v === "object" ? Object.keys(v).length > 0 : !!v;
function current(db, owner, t) {
  const found = statusEvents(db, owner, nativeNumber(t));
  const r = found[0];
  if (found.length !== 1 || !r.chat || r.chat !== t.coordinatorChat || r.title !== t.title) return null;
  return {
    number: nativeNumber(t),
    title: t.title,
    chat: { id: r.chat },
    owner: { botId: owner },
    status: itemStatus(r.status),
    version: r.version,
    updatedAt: r.updatedAt,
    event: r.event,
    at: r.at,
    manual: r.actor === "owner" && itemStatus(r.status) === itemStatus(r.target)
  };
}
function idle(cache, t) {
  const chats = /* @__PURE__ */ new Set([...t.usedChats ?? [], ...Object.values(t.chats ?? {}), t.coordinatorChat]);
  try {
    return readSessions(cache, (db) => [...chats].every((c) => !!c && db.lastTurn(c)?.state === "settled"));
  } catch {
    return false;
  }
}
function eligible(t) {
  const w = t.workspace;
  return w?.kind === "primary" && (w.mode === "write" || w.mode === "read") && !w.removed && !!t.coordinatorChat && !CLOSED.has(t.stage) && !t.externalClosure;
}
function matchesOwner(t, card, m) {
  return !!card?.manual && ["done", "canceled", "planned", "paused"].includes(card.status) && (CLOSED.has(card.status) || t.stage !== "paused" && !!t.startedNative) && card.version >= Math.max(t.nativeVersion ?? 0, m?.nativeVersion ?? 0) && m?.title === t.title && m.chat === t.coordinatorChat && card.at >= Date.parse(t.created ?? "");
}
function candidates(db, cache, tasks) {
  const fallback = ownerOf(db);
  return withDb(cardPath(cache), (cards) => {
    const result2 = [];
    for (const task2 of tasks) {
      const owner = nativeOwner(task2) ?? fallback;
      if (!owner || !eligible(task2)) continue;
      const card = current(cards, owner, task2);
      if (matchesOwner(task2, card, mirror(db, task2.item))) result2.push({ owner, task: task2, card });
    }
    return result2;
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
function reconcile(db, cache, expected, tasks, options2) {
  const fallback = ownerOf(db);
  const result2 = { released: [], held: [], wake: [] };
  const byId = new Map(tasks.map((t) => [t.item, t]));
  for (const old of expected) {
    const item2 = old.task.item;
    const t = byId.get(item2);
    const owner = t && (nativeOwner(t) ?? fallback);
    if (!owner || owner !== old.owner || !t || !isDeepStrictEqual(t, old.task)) continue;
    const lookup = () => withDb(cardPath(cache), (cards) => current(cards, owner, t));
    const card = lookup();
    const m = mirror(db, item2);
    if (!matchesOwner(t, card, m) || !isDeepStrictEqual(card, old.card)) continue;
    const token = "manual-state-" + item2 + "-" + card.event;
    if (db.one("SELECT 1 FROM events WHERE token=?", token)) continue;
    const allow = options2.safe(t);
    if (!isDeepStrictEqual(lookup(), card)) continue;
    if (allow || card.version > (m?.nativeVersion ?? 0)) options2.importCard(card, item2);
    if (!allow || t.rev == null) {
      result2.held.push(item2);
      continue;
    }
    const status2 = card.status;
    const pause = status2 === "planned" || status2 === "paused";
    const audit = {
      op: "manual-state",
      event: token,
      item: item2,
      version: t.version,
      rev: t.rev,
      nativeVersion: card.version,
      nativeEvent: card.event,
      prior: t.stage,
      status: status2,
      source: "owner",
      head: t.workspace?.head,
      reviewed: options2.reviewed?.(t) ?? false,
      ...!pause && { externalClosure: status2 }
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
        stage: status2,
        externalClosure: true,
        next: "原生事项由用户结束，保留代码与历史，未判验收通过"
      });
    }
    const rev = t.rev + 1;
    Object.assign(t, {
      updated: iso(Number(card.updatedAt)),
      nativeVersion: card.version,
      rev,
      synced: rev,
      owner: LEAD
    });
    db.run("UPDATE tickets SET data=? WHERE id=?", options2.encode(t), item2);
    db.run(
      "INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)",
      token,
      item2,
      options2.now(),
      options2.encode(audit)
    );
    result2.released.push(item2);
  }
  return result2;
}
function activeChild(listing, chat, manager = LEAD) {
  return listing.bot === manager && listing.chats?.some((c) => c.id === chat && !c.closed && !c.home);
}
function readyText(t) {
  const req = t.workspaceWait;
  const hint = req.branch ? "沿用本单已确认的分支并传 branch 和 reviewed=true。" : "沿用本单已确认分支。";
  return "[RD-READY] #" + t.item + " v" + t.version + " 主工作区已可重新申请。仅续办原事项和原 Run。按 next 核实原授权和当前基线；指南变化时先按需核对并登记 guides。在原会话按 mode=" + req.mode + " 重试 workspace，" + hint + "保留全部既有修改，不另开工作树。成功后按原计划继续，已接手或状态改变则忽略。无需回复通知方。";
}
function claimWake(db, cache, target, tasks, ready) {
  const record3 = pending(db).find((r) => r.status === "pending" && isDeepStrictEqual(r.target, target));
  if (!record3 || !ready.some((d) => isDeepStrictEqual(d, target))) return { error: "stale" };
  const t = tasks.find((v) => v.item === target.item);
  const owner = t && (nativeOwner(t) ?? ownerOf(db));
  if (!t?.workspaceWait || !owner || t.coordinatorChat !== target.coordinatorChat)
    return { error: "blocked" };
  const card = withDb(cardPath(cache), (cards) => current(cards, owner, t));
  if (!card || !["waiting", "in-progress"].includes(itemStatus(card.status)) || [t.jobs, t.checkStop, t.approval].some(populated))
    return { error: "blocked" };
  if (!idle(cache, t)) return { error: "busy" };
  const id = record3.id;
  db.put("wake:" + id, { ...record3, status: "verify" });
  return { id, text: readyText(t) };
}
function accepted(out, chat) {
  return out.status === "accepted" && out.receipt?.orcaSessionId === chat && hasReference(out.receipt.requestId) ? out.receipt.requestId : void 0;
}
function markSent(db, id, requestId) {
  const record3 = pending(db).find((r) => r.id === id && r.status === "verify");
  if (record3) db.put("wake:" + id, { ...record3, status: "sent", requestId });
}

// host/scheduler-sync.ts
import { existsSync as existsSync8, lstatSync as lstatSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync4, readdirSync, unlinkSync as unlinkSync2 } from "node:fs";
import { dirname as dirname5, join as join8, relative as relative3 } from "node:path";
var receipt = "rd-orchestrator.installed";
var previous = {
  "SKILL.md": [
    "b7b1ace94906edfe2dd49ff7282e53b84dde05b7a7ca674116b9ce5cf2a5a348",
    "bc01263e7727d6080ef0937355993ea0bd36aa7f3bd0ac6ece38221ab77b5468",
    "3d913410aff23ed558d3ae875d451d7dac90cef5e6d35c1dededa026e3fe380a",
    "99f342a910f5bebbb62ed7b9f80e0ccbb281bb44d0d8f1a9db027e8aca3961ac"
  ],
  "scripts/engine.cjs": [
    "da4b83db3f93416f2fa137ec8967e295beb972684fd2c998eff9aab5887dc5d5",
    // v0.3.5
    "fb1ee5ceca6e94885c3460674c31490b19cfeaafd757ef7a1d255c54e5d811ba",
    // v0.3.2–v0.3.4
    "9841dcdb6eefe8ca369e911045c619a63e433f4f8df429a4b393885b44cf538b",
    "507316157f78be1918cb6f8fc2e1a8f14385ece9c95807d3d6713f1a1e562b3f",
    "1460821ba9609ada4f29f2410da1db7ce10ec496cb41601b9e39d3df7cafd1ba"
  ],
  "references/events.md": ["07553aa7c997f32281857f39ced5b9b22e2a60a266afad4199cb3eed55b56af1"],
  "references/actions.md": [
    "6e15f63c9829deb853733a46423b78cacbc3d4216d0a01622286848cc2163ef1",
    "3840d2c18c2c753487db2e8baf46823553762227ba9068fcd342fc393409bc77"
  ],
  "references/delivery.md": [
    "99eeb93acc1cdc126f52977a25e4ae0c4be330ed500d7b34d9eb581ef8ff3df0",
    "02c95133a1de022292664384ec66990281f80f14050cfa0e32b83c4f702b173d"
  ]
};
var pendingKey = "rd-orchestrator.pending";
var executing = /* @__PURE__ */ new Set(["build", "integrate", "test", "diagnose", "fix"]);
function inUse(db, cache) {
  return db.tickets().some((t) => {
    if (any(t.jobs) || any(t.checkStop) || t.integrationOwner) return true;
    if (!t.run) return false;
    if (t.stage === "test" && recordedPhaseBlock(t)) return !idle(cache, t);
    return executing.has(t.stage) || t.stage === "plan" && !!t.currentPhase;
  });
}
var text4 = (b) => b.toString("utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
var fingerprint = (b) => digest2(text4(b));
function plainFile(base, file2) {
  let path2 = base;
  for (const segment of relative3(base, file2).split(/[\\/]/)) {
    path2 = join8(path2, segment);
    const info2 = lstatSync2(path2, { throwIfNoEntry: false });
    if (!info2) return null;
    if (path2 === file2 ? !info2.isFile() : !info2.isDirectory()) throw Error("unexpected file type");
  }
  return readFileSync4(file2);
}
function schedulerFiles(home, bundled) {
  const local = join8(home, ".agents", "skills", "rd-orchestrator");
  const names3 = ["SKILL.md"];
  for (const [dir, pattern] of [
    ["scripts", /\.(?:cjs|js|mjs|ps1)$/i],
    ["references", /\.md$/i]
  ]) {
    const files = readdirSync(join8(bundled, dir)).filter((n) => pattern.test(n)).sort();
    if (!files.length) throw Error("incomplete bundle");
    names3.push(...files.map((f) => dir + "/" + f));
  }
  return names3.map((name) => {
    const file2 = join8(local, name);
    try {
      const bytes2 = plainFile(bundled, join8(bundled, name));
      if (!bytes2?.length) throw Error("incomplete bundle");
      const original = plainFile(home, file2);
      const target = fingerprint(bytes2);
      const current2 = original && fingerprint(original);
      return {
        name,
        file: file2,
        bytes: bytes2,
        original,
        target,
        current: current2,
        status: current2 === null ? "missing" : current2 === target ? "match" : "different"
      };
    } catch {
      return { name, file: file2, status: "unknown" };
    }
  });
}
async function versionBaseline(storage) {
  const [saved, override] = await Promise.all([storage.get(receipt), storage.get("skill.rd-orchestrator")]);
  return { saved, custom: !!override?.text };
}
function versionState(r, base) {
  if (r.status !== "different") return r.status;
  const last = base.saved?.[r.name];
  if (!(r.name === "SKILL.md" && base.custom) && r.current && (last === r.current || previous[r.name]?.includes(r.current)))
    return "update";
  if (r.name.startsWith("scripts/") || last && last !== r.target && last !== r.current) return "conflict";
  return "custom";
}
var matches = (rows) => Object.fromEntries(rows.filter((r) => r.status === "match").map((r) => [r.name, r.target]));
function schedulerSync(paths, bundled, storage, write = writeFileAtomic, stopped = () => false) {
  const scan = () => schedulerFiles(paths.home, bundled);
  const occupied2 = () => existsSync8(paths.db) && withDb(paths.db, (db) => inUse(db, paths.cache));
  async function recordInstall() {
    await storage.set(receipt, { ...await storage.get(receipt), ...matches(scan()) });
  }
  const baseline2 = () => versionBaseline(storage);
  function prepare2(base, busy2) {
    const rows = scan();
    const files = [];
    const changes = [];
    const conflicts = [];
    const readable = [];
    for (const r of rows) {
      if (r.status === "match") continue;
      if (r.status === "unknown") {
        files.push({ name: r.name, action: "check" });
        continue;
      }
      readable.push(r);
      const state2 = versionState(r, base);
      if (state2 === "conflict") conflicts.push(r.name);
      const keep = state2 === "custom" || state2 === "conflict" || r.name === "SKILL.md" && base.custom;
      files.push({ name: r.name, action: keep ? "keep" : r.current === null ? "add" : "update" });
      if (!keep) changes.push(r);
    }
    const blocked = files.some((f) => f.action === "check" || f.action === "keep" && f.name.startsWith("scripts/")) || rows.every((r) => r.status === "missing");
    const rev = digest2(JSON.stringify([files, rows.map((r) => [r.name, r.target, r.current])]));
    const canReviewWithBundle = busy2 && files.some((f) => f.name === "scripts/engine.cjs" && f.action === "update") && !blocked;
    return {
      plan: { rev, busy: busy2, blocked, files, conflicts, ...canReviewWithBundle ? { canReviewWithBundle } : {} },
      changes,
      readable
    };
  }
  async function preview() {
    return prepare2(await baseline2(), occupied2()).plan;
  }
  async function reviewEntry(rev) {
    const plan = await preview();
    if (stopped() || plan.rev !== rev || !plan.canReviewWithBundle) return null;
    return join8(bundled, "scripts", "rd.cjs");
  }
  async function inspect(input) {
    const { plan, readable } = prepare2(await baseline2(), false);
    if (plan.rev !== input?.rev) return null;
    const row = readable.find((r) => r.name === input.name);
    return row ? { local: row.original ? text4(row.original) : null, builtin: text4(row.bytes) } : null;
  }
  function replace(changes) {
    const written = [];
    try {
      for (const row of changes) {
        const current2 = plainFile(paths.home, row.file);
        if (current2 === null ? row.original !== null : !row.original?.equals(current2)) throw Error("changed");
        mkdirSync2(dirname5(row.file), { recursive: true });
        write(row.file, row.bytes);
        written.push(row);
      }
      if (!changes.every((r) => plainFile(paths.home, r.file)?.equals(r.bytes))) throw Error("unverified");
      return "updated";
    } catch {
      let restored = true;
      for (const r of written.reverse()) {
        try {
          if (!plainFile(paths.home, r.file)?.equals(r.bytes)) {
            restored = false;
            continue;
          }
          if (r.original === null) unlinkSync2(r.file);
          else writeFileAtomic(r.file, r.original);
        } catch {
          restored = false;
        }
      }
      return restored ? "rolledBack" : "verify";
    }
  }
  async function install2(rev, single) {
    const base = await baseline2();
    const run = () => {
      const { plan, changes, readable } = prepare2(base, false);
      if (stopped() || plan.rev !== rev) return "conflict";
      if (single !== void 0) {
        const row = readable.find((r) => r.name === single);
        if (!row?.original) return "blocked";
        if (single.startsWith("scripts/") && plan.files.some((f) => f.name !== single && f.name.startsWith("scripts/")))
          return "blocked";
        return replace([row]);
      }
      if (plan.blocked || !changes.length) return "blocked";
      return replace(changes);
    };
    const result2 = existsSync8(paths.db) ? withDb(paths.db, (db) => inUse(db, paths.cache) ? "busy" : run(), "write") : run();
    if (result2 === "updated") {
      try {
        await recordInstall();
      } catch {
        return "unrecorded";
      }
    }
    return result2;
  }
  let pending2;
  function status2() {
    return pending2 && { id: pending2.id, state: pending2.state };
  }
  async function save(next) {
    if (next) await storage.set(pendingKey, next);
    else await storage.delete(pendingKey);
    pending2 = next;
  }
  async function restore() {
    const saved = await storage.get(pendingKey);
    if (saved && typeof saved.id === "string" && /^[a-f0-9]{64}$/.test(saved.rev) && (saved.state === "waiting" || saved.state === "review"))
      pending2 = saved;
  }
  async function cancel(id) {
    if (!pending2 || pending2.id !== id) return false;
    await save();
    return true;
  }
  async function resetFile(input) {
    if (stopped() || pending2 || input?.confirmed !== true || typeof input.name !== "string" || !input.rev)
      return "conflict";
    return install2(input.rev, input.name);
  }
  async function apply(input) {
    if (stopped() || pending2 || input?.confirmed !== true || !input.rev) return "conflict";
    if (input.defer === true) {
      const plan = await preview();
      if (plan.rev !== input.rev) return "conflict";
      if (plan.blocked || !plan.files.some((f) => f.action === "update" || f.action === "add"))
        return "blocked";
      if (plan.busy) {
        await save({ id: uid(), rev: plan.rev, state: "waiting" });
        return "queued";
      }
    }
    return install2(input.rev);
  }
  async function resume() {
    if (stopped() || pending2?.state !== "waiting") return false;
    const request = pending2;
    const present = existsSync8(paths.db);
    if (present && occupied2()) return false;
    await save({ ...request, state: "review" });
    if (!present || stopped()) return true;
    const result2 = await install2(request.rev);
    if (result2 === "busy") {
      await save(request);
      return false;
    }
    if (result2 === "updated") await save();
    return true;
  }
  return {
    preview,
    reviewEntry,
    inspect,
    resetFile,
    apply,
    recordInstall,
    status: status2,
    restore,
    cancel,
    resume,
    occupied: occupied2
  };
}

// host/diagnostics.ts
import { promisify } from "node:util";
function supportedNode(version2) {
  const match = /^v?(\d+)\.(\d+)\.\d+$/.exec(version2);
  return !!match && (+match[1] > 22 || +match[1] === 22 && +match[2] >= 16);
}
async function nodeVersion(path2) {
  if (path2 === "") return "";
  const file2 = process.platform === "win32" ? "node.exe" : "node";
  for (const dir of nodeDirectories(path2 ?? process.env.PATH ?? "")) {
    const exe = join9(dir, file2);
    if (!(await stat(exe).catch(() => null))?.isFile()) continue;
    const { stdout } = await promisify(execFile)(exe, ["--version"], {
      windowsHide: true,
      timeout: 3e3,
      maxBuffer: 512,
      env: { ...process.env, NODE_OPTIONS: "" }
    });
    const version2 = stdout.trim();
    return /^v\d+\.\d+\.\d+$/.test(version2) ? version2 : "";
  }
  return "";
}
async function diagnostics(home, bundled, storage) {
  try {
    let group2 = function(prefix) {
      const statuses = new Set(files.filter((f) => f.name.startsWith(prefix)).map((f) => f.status));
      return ["unknown", "missing", "different", "match"].find((s) => statuses.has(s)) ?? "unknown";
    };
    var group = group2;
    const base = await versionBaseline(storage);
    const files = schedulerFiles(home, bundled);
    const versions = {};
    for (const file2 of files) {
      const state2 = versionState(file2, base);
      if (state2 === "match") continue;
      const group3 = file2.name === "SKILL.md" ? "skill" : file2.name.startsWith("scripts/") ? "scripts" : "references";
      const counts = versions[group3] ??= {};
      counts[state2] = (counts[state2] ?? 0) + 1;
    }
    return {
      skill: group2("SKILL.md"),
      scripts: group2("scripts/"),
      references: group2("references/"),
      versions
    };
  } catch {
    return { skill: "unknown", scripts: "unknown", references: "unknown" };
  }
}

// host/onboarding.ts
function progress(db, selected) {
  const lookup = (key6) => db.one("SELECT data FROM config WHERE name=?", key6);
  const value = selected && lookup(firstKey(selected)) || lookup(firstTaskKey);
  if (!value) return null;
  const request = JSON.parse(value.data);
  const { delivery, role: role3, intakeId, team: team2, revision: revision2 } = request;
  if (selected && team2 !== selected) return null;
  const rows = db.all("SELECT id,data FROM tickets WHERE json_extract(data,'$.intakeId')=?", intakeId);
  if (rows.length !== 1) return { delivery, team: team2 };
  const item2 = rows[0].id;
  const ticket2 = JSON.parse(rows[0].data);
  if (ticket2.teamScope?.team !== team2 || ticket2.teamScope?.revision !== revision2)
    return { delivery, team: team2, stopped: true };
  const events = db.all("SELECT ts,data FROM events WHERE item=? ORDER BY rowid", item2);
  const { flow } = trace(
    ticket2,
    events.map((r) => [r.ts, JSON.parse(r.data)]),
    iso(),
    true
  );
  const i = flow.findIndex((e) => e.kind === "send" && !e.partial && e.role === role3);
  const received = !!ticket2.firstHandoff?.receipt && ticket2.firstHandoff.role === role3 && i >= 0 && flow.some((e) => e.kind === "reply" && e.send === i);
  const stopped = !received && (flow.some((e) => e.kind === "stopped" && e.send === i) || ["done", "canceled", "blocked", "paused"].includes(ticket2.stage));
  return {
    delivery,
    team: team2,
    item: item2,
    assigned: i >= 0,
    received,
    stopped,
    closed: ticket2.stage === "canceled" || ticket2.stage === "done" && ticket2.synced === ticket2.rev
  };
}
function firstProgress(paths, selected) {
  if (!existsSync9(paths.db)) return;
  try {
    return withDb(paths.db, (db) => progress(db, selected));
  } catch {
    return;
  }
}
async function checkCli(run) {
  try {
    const result2 = await run("bot", "list");
    const issue2 = cliIssue(["bot", "list"], result2);
    if (issue2) throw new CliShapeError(issue2);
    const status2 = await run("status");
    const statusIssue = cliIssue(["status"], status2);
    if (statusIssue) throw new CliShapeError(statusIssue);
    if (!status2.app.running || status2.runtime?.reachable === false)
      return { cli: { status: "unavailable" }, bots: [] };
    const version2 = runtimeVersion(status2);
    return { cli: { status: "ready", ...version2 && { version: version2 } }, bots: result2.bots };
  } catch (err) {
    const cli = err instanceof CliShapeError ? { status: "incompatible", issue: err.issue } : { status: "unavailable" };
    return { cli, bots: [] };
  }
}
async function onboarding(paths, storage, run, skillRoot2, requested) {
  const [{ cli, bots }, dirs, saved, previous2, node, parity] = await Promise.all([
    checkCli(run),
    mounts(paths.home),
    storage.get("configuration"),
    storage.get("setup-pending"),
    nodeVersion().catch(() => ""),
    diagnostics(paths.home, skillRoot2, storage)
  ]);
  const settings3 = saved?.settings;
  const index2 = setupIndex(settings3, requested ?? await storage.get("selectedTeam"));
  const team2 = settings3?.templates[index2];
  const name = settings3?.teams[index2];
  const rows = inventory(bots, team2);
  const hosts = bots.filter((b) => !b.paused).map(({ name: name2, id }) => ({ name: name2, id, unique: bots.filter((b) => b.name === name2).length === 1 }));
  const offers = name ? await storage.get("setup-pending." + name) : previous2;
  const pending2 = rows.some((r) => r.state === "missing" && offers?.key?.includes(r.id));
  const details = {};
  const state2 = checkDatabase(paths.db, "state", (db) => {
    if (!db.has("config")) return;
    details.first = progress(db, name);
  });
  const { first } = details;
  const ledger2 = state2.status === "ready" || state2.status === "missing" ? state2.status : "unknown";
  const items2 = checkDatabase(cardPath(paths.cache), "items");
  const sessions = checkSessions(paths.cache);
  let projects = null;
  try {
    projects = Object.keys(config2(bytes(paths)).projects.projects ?? {}).length;
  } catch {
  }
  const scope = name && ledger2 === "ready" ? teamSettings(paths.db, name) : void 0;
  const bound = rows.filter(
    (r) => r.state === "ready" && team2?.roles.some((s) => s.on && s.id === r.id && assignmentKey(s) === r.name && s.bot === r.bot)
  );
  const published2 = !!scope?.scope && bound.length > 0 && rows.every((r) => !scope.scope?.bots[r.name] || bound.includes(r)) && bound.every((r) => {
    const bot = scope.scope?.bots[r.name];
    return bot?.id === r.bot && bot?.name === bots.find((b) => b.id === r.bot)?.name;
  });
  const lead = bound.find((r) => r.name === LEAD);
  const ownerMatches = !scope?.scope || !!lead && scope.scope.bots[LEAD]?.id === lead.bot;
  const linked2 = (id, skill2) => dirs.some(
    (d) => d.id === id && (d.shared.includes(skill2) || !!(name && settings3 && d.privateSkills?.[skill2] === teamKey(settings3, name))) && d.name === bots.find((b) => b.id === id)?.name
  );
  const sharedGuides = team2?.general ? [
    ...new Set(
      team2.roles.filter((r) => r.on && r.bot).flatMap((r) => {
        const bot = dirs.find((d) => d.id === r.bot);
        return r.skills.filter((id) => businessGuides.has(id) && bot?.shared.includes(id));
      })
    )
  ] : [];
  const leadLinked = !!lead && linked2(lead.bot, "rd-orchestrator");
  const specialists = bound.filter((r) => r !== lead && r.name !== OPS2 && r.bot !== lead?.bot && linked2(r.bot, "context-manager")).map((r) => r.id);
  const nodeReady = supportedNode(node);
  const canStart = !!(leadLinked && ownerMatches && published2 && specialists.length && nodeReady && parity.skill === "match" && parity.scripts === "match" && !first);
  return {
    rows,
    hosts,
    pending: pending2,
    readiness: {
      node,
      nodeReady,
      cli: cli.status === "ready",
      compatibility: { cli, state: state2, items: items2, sessions },
      ledger: ledger2,
      projects,
      parity,
      leadLinked,
      ...sharedGuides.length ? { sharedGuides } : {},
      ownerMatches,
      specialists,
      published: published2,
      revision: scope?.revision ?? 0,
      canStart,
      first: first ?? null,
      index: index2,
      version: saved?.version ?? 0
    }
  };
}
async function firstTask(paths, storage, run, input, skillRoot2) {
  if (input?.confirmed !== true) throw Error("confirmation required");
  const { rows, readiness: s } = await onboarding(paths, storage, run, skillRoot2, input.team);
  const saved = await storage.get("configuration");
  const specialist = rows.find((r) => r.id === input.role);
  if (!s.canStart || !specialist || !s.specialists.includes(specialist.id) || s.version !== input.version || s.revision !== input.revision || input.team !== s.index || saved?.version !== input.version)
    return { sent: false };
  const en = input.language === "en";
  const intakeId = "podweft-" + uid();
  const title2 = en ? "Podweft · First handoff" : "Podweft · 首次协作";
  const spec = {
    intakeId,
    title: title2,
    team: saved.settings.teams[s.index],
    nonProject: true,
    project: "Podweft",
    mode: "report",
    workType: "research",
    scopeReason: "Read-only handoff. No project access.",
    size: "S",
    hasUI: false,
    criteria: ["AC1"],
    doneMeans: en ? "Report the total and show the addition." : "给出合计数和计算过程。"
  };
  const body = [
    en ? "Read-only collaboration requested by the user. Do not access projects, accounts or business services. Only use the required Skills, Orca and the scheduler for this task." : "用户确认的只读协作。禁止访问项目、账号或业务服务。仅使用本次必需的 Skill、Orca 事项、派工和调度记录。",
    en ? "Use rd-orchestrator in this new lead chat. Pass this JSON to coord.cjs init once. No open or requestRef." : "在本负责人新聊天使用 rd-orchestrator。以下 JSON 仅执行一次 coord.cjs init，不执行 open，不填 requestRef。",
    JSON.stringify(spec),
    en ? "After plan, use rd.cjs act dispatch once to the role below. Ask for the total of 17 and 25 tickets, showing the addition in the linked reply. After checking the actual answer and that work has stopped, use act review with the same job, ref=question ID, receipt=reply ID, confirmed=true, completed=true, reviewed=true and note=verified addition. Only after stage=done use act finish with note to close the original card, then report back. No retries or substitute roles." : "plan 后在方案阶段用 rd.cjs act dispatch 仅派一次给指定岗位，要求原消息关联回复两天 17 和 25 张工单的合计与算式。核实真实答案和岗位已停操后执行 act review，沿用原 job，传 ref=派工消息ID、receipt=回复消息ID、confirmed=true、completed=true、reviewed=true、note=核实后的算式。仅在 stage=done 后用 act finish 传 note 关闭原卡并汇报。不得重发或换人。",
    JSON.stringify({ role: specialist.name, job: firstJob })
  ].join("\n");
  const record3 = {
    spec,
    intakeId,
    role: specialist.name,
    team: spec.team,
    revision: s.revision,
    delivery: "uncertain"
  };
  const key6 = firstKey(spec.team);
  const claimed = withDb(
    paths.db,
    (db) => {
      if (resolveTeam(db, record3.team)?.revision !== record3.revision || progress(db, spec.team)) return 0;
      return db.run("INSERT OR IGNORE INTO config(name,data) VALUES(?,?)", key6, JSON.stringify(record3)).changes;
    },
    "write"
  );
  if (!claimed) return { sent: false };
  try {
    const result2 = await run(
      "orchestration",
      "send",
      "--to",
      "bot:" + rows.find((r) => r.name === LEAD).bot,
      "--chat",
      "new",
      "--type",
      "handoff",
      "--subject",
      title2,
      "--body",
      body
    );
    if (result2?.sent === false || result2?.ok === false || !/^msg_[\p{L}\p{N}_-]+$/u.test(result2?.messageId ?? ""))
      return { sent: false };
    withDb(
      paths.db,
      (db) => db.run(
        "UPDATE config SET data=? WHERE name=? AND data=?",
        JSON.stringify({ ...record3, delivery: "sent" }),
        key6,
        JSON.stringify(record3)
      ),
      "write"
    );
    return { sent: true };
  } catch {
    return { sent: false };
  }
}

// host/role-sync.ts
import { createHash as createHash4, randomUUID as randomUUID3 } from "node:crypto";
import { readFile as readFile3, realpath as realpath3, readdir as readdir2, lstat as lstat3, writeFile as writeFile3, rename as rename3, unlink as unlink3 } from "node:fs/promises";
import { join as join10 } from "node:path";
var normalize2 = (text5) => text5.replace(/\r\n/g, "\n").trim();
var digest3 = (bytes2) => createHash4("sha256").update(bytes2).digest("hex");
function section(raw) {
  const title2 = raw.match(/^\uFEFF?# [^\r\n]+\r?\n/);
  if (!title2) throw Error("unrecognized soul");
  const rest = raw.slice(title2[0].length);
  const boundary = rest.search(/^ {0,3}#{1,6}(?:\s|$)/m);
  const body = boundary < 0 ? rest : rest.slice(0, boundary);
  const suffix = boundary < 0 ? "" : rest.slice(boundary);
  const nl = title2[0].endsWith("\r\n") ? "\r\n" : "\n";
  const duty = normalize2(body);
  return {
    duty,
    replace(text5) {
      const next = normalize2(text5);
      if (!next || /^ {0,3}#{1,6}(?:\s|$)/m.test(next) || next.includes("\0")) throw Error("invalid duty");
      const start2 = body.match(/^\s*/)[0];
      const end = body.match(/\s*$/)[0];
      return title2[0] + (duty ? start2 : nl) + next.replaceAll("\n", nl) + (duty ? end : nl + nl) + suffix;
    }
  };
}
async function locate(home, bot) {
  const base = join10(home, ".orca", "bots");
  const matches3 = [];
  for (const item2 of await readdir2(base, { withFileTypes: true })) {
    if (!item2.isDirectory()) continue;
    const dir = join10(base, item2.name);
    let info2;
    try {
      info2 = JSON.parse(await readFile3(join10(dir, "bot.json"), "utf8"));
    } catch {
      continue;
    }
    if (info2.id === bot.id && info2.name === bot.name) matches3.push(dir);
  }
  if (matches3.length !== 1) throw Error("unknown bot");
  const file2 = join10(matches3[0], "SOUL.md");
  const stat2 = await lstat3(file2);
  if (!stat2.isFile() || stat2.nlink !== 1 || stat2.size > 256 * 1024 || await realpath3(file2) !== file2)
    throw Error("unexpected soul file");
  return file2;
}
async function syncDuty(home, bot, request) {
  const file2 = await locate(home, bot);
  const bytes2 = await readFile3(file2);
  const raw = bytes2.toString("utf8");
  if (!Buffer.from(raw).equals(bytes2)) throw Error("invalid encoding");
  const part2 = section(raw);
  const rev = digest3(bytes2);
  if (request.action === "preview") return { name: bot.name, duty: part2.duty, rev, paused: !!bot.paused };
  if (request.action !== "apply" || request.confirmed !== true || bot.paused) throw Error("not approved");
  if (request.rev !== rev) return { conflict: true };
  const next = part2.replace(request.duty);
  if (next === raw) return { saved: true };
  const tmp = file2 + "." + randomUUID3() + ".tmp";
  try {
    await writeFile3(tmp, next, { flag: "wx", mode: 384 });
    if (await locate(home, bot) !== file2 || digest3(await readFile3(file2)) !== rev) return { conflict: true };
    await rename3(tmp, file2);
    return { saved: await readFile3(file2, "utf8") === next };
  } finally {
    await unlink3(tmp).catch(() => {
    });
  }
}

// worker.ts
import { fileURLToPath as fileURLToPath2 } from "node:url";

// host/cli.ts
import { execFile as execFile2, spawnSync as spawnSync2 } from "node:child_process";
import { statSync as statSync2 } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute as isAbsolute2, join as join11, normalize as normalize3, resolve as resolve3 } from "node:path";
var windows = process.platform === "win32";
var key5 = (file2) => windows ? normalize3(file2).toLowerCase() : normalize3(file2);
var unavailable = () => new CliError({ message: "请核对当前实例的 Orca CLI 路径与安装状态。" }, "orca_unavailable");
var uncertain = () => new CliError({ message: "无法确认本次命令的执行结果。" }, "orca_unconfirmed");
function orcaProfile(env = process.env) {
  return env.ORCA_USER_DATA_PATH ? resolve3(env.ORCA_USER_DATA_PATH) : process.platform === "darwin" ? macProfile(homedir()) : join11(env.APPDATA || join11(homedir(), "AppData", "Roaming"), "Orca");
}
function executable(option, env) {
  const pinned = env.ORCA_CLI_COMMAND;
  if (option && pinned && key5(option) !== key5(pinned))
    throw new CliError({ message: "请使用当前 Orca 实例指定的 CLI。" }, "orca_unavailable");
  let file2 = option || pinned;
  if (!file2) {
    const resources2 = env.ORCA_APP_RESOURCES_PATH || process.resourcesPath;
    if (resources2) file2 = join11(resources2, "bin", windows ? "orca.exe" : "orca");
    else if (process.platform === "darwin" && !env.ORCA_DEV_REPO_ROOT) {
      const found = macCliPaths(homedir(), process.execPath).filter((path2) => {
        try {
          return statSync2(path2, { throwIfNoEntry: false })?.isFile();
        } catch {
          throw unavailable();
        }
      });
      if (found.length !== 1) throw unavailable();
      file2 = found[0];
    } else if (windows && !env.ORCA_DEV_REPO_ROOT) {
      const local = env.LOCALAPPDATA || join11(homedir(), "AppData", "Local");
      file2 = join11(local, "Programs", "orca", "resources", "bin", "orca.exe");
    }
  }
  if (!file2 || !isAbsolute2(file2) || windows && !/^[a-z]:[\\/].*\.exe$/i.test(file2)) throw unavailable();
  try {
    if (statSync2(file2).isFile()) return file2;
  } catch {
  }
  throw unavailable();
}
function argsFor(args) {
  const at = args.indexOf("--environment");
  if (at >= 0 && (args[at + 1] !== "local" || at !== args.lastIndexOf("--environment")) || args.some((arg) => /^--(?:environment=|pairing-code(?:=|$))/.test(arg)))
    throw new CliError({ message: "只能使用当前实例的本机环境。" });
  return at < 0 ? [...args, "--environment", "local", "--json"] : [...args, "--json"];
}
function result(status2, stdout, parse3, args) {
  if (status2 === null) throw uncertain();
  const invalid = () => status2 === 0 && isReadCommand(args) ? new CliShapeError("ok/result") : uncertain();
  let doc;
  try {
    doc = parse3(stdout.replace(/^\uFEFF/, ""));
  } catch {
    throw invalid();
  }
  if (doc?.ok === false) {
    const code = doc.error?.code;
    if (args[0] === "orchestration" && args[1] === "send" && (doc.result?.messageId || doc.result?.sent === true || typeof code === "string" && /(?:timeout|timed_out)/i.test(code)))
      throw uncertain();
    throw new CliError({
      code: typeof code === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : void 0
    });
  }
  if (status2 !== 0 || doc?.ok !== true || !doc.result || typeof doc.result !== "object" || Array.isArray(doc.result))
    throw invalid();
  if (args[0] === "orchestration" && args[1] === "send" && doc.result.sent === false && doc.result.messageId == null)
    throw new CliError({ message: "Orca 未发出派工消息。" });
  if (args[0] === "orchestration" && ["send", "reply"].includes(args[1]) && (doc.result.sent === false || doc.result.ok === false))
    throw uncertain();
  const issue2 = cliIssue(args, doc.result);
  if (issue2) throw new CliShapeError(issue2);
  if (args[0] === "bot" && args[1] === "item") {
    const cards = args[2] === "list" ? doc.result.items : [doc.result.item ?? doc.result];
    for (const card of cards) if (typeof card?.status === "string") card.status = itemStatus(card.status);
  }
  return doc.result;
}
var options = { encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
function createOrcaCli() {
  const env = { ...process.env };
  return async (...args) => {
    const file2 = executable(null, env);
    const argv = argsFor(args);
    const response = await new Promise((resolve6) => {
      execFile2(file2, argv, { ...options, env, timeout: 18e3 }, (error, stdout) => {
        const status2 = !error ? 0 : !error.killed && typeof error.code === "number" ? error.code : null;
        resolve6({ status: status2, stdout });
      });
    }).catch(() => {
      throw uncertain();
    });
    return result(response.status, response.stdout, JSON.parse, args);
  };
}

// worker.ts
import { watch, existsSync as existsSync14 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { join as join17 } from "node:path";

// engine/audit-summary.ts
function auditSummary(t, grant) {
  const r = t.codeReview;
  return {
    item: t.item,
    status: r.status,
    reason: text(r.reason, 100),
    head: text(r.head, 12),
    evidence: text(r.evidence, 240),
    findings: (r.findings ?? []).map((f) => ({
      level: f.level,
      file: text(f.file, 140),
      line: f.line,
      problem: text(f.problem, 300),
      evidence: text(f.evidence, 300),
      suggestion: text(f.suggestion, 300)
    })),
    available: t.stage === "done" && !t.externalClosure && !!t.testRef && r.status === "passed" && r.head === t.workspace?.head && r.candidate === t.candidate && t.version === r.version,
    ...grant && (!grant.head || grant.head === r.head) ? { publication: grant.state, ...grant.state === "approved" ? { stamp: grant.digest } : {} } : {}
  };
}

// engine/phase-activity.ts
function batchName(e) {
  const heading = /^\s*([A-Z]\d*)\s*(?:阶段|·|Phase\b)/i.exec(e.note ?? "")?.[1];
  const scope = /(?:^|\s)([A-Z]\d*)\s*(?:评测阶段|阶段|phase\b)/i.exec(e.scopeReason ?? "")?.[1];
  const title2 = /^(?:\[[^\]]+\])*\[([A-Z]\d+)\]/.exec(e.title ?? "")?.[1];
  return heading || scope || title2;
}
function boundaries(db, t, events) {
  const list = [];
  const turns = valid2(t.coordinatorChat) ? db.turns(t.coordinatorChat) : [];
  let priorVerdict = 0;
  const queue = [];
  for (const [ts, e] of events) {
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
        label: text(phase.label || phase.criteria.join("、"), 60),
        group: list.at(-1)?.group ?? "v" + (e.version + 1)
      });
    }
    if (e.op !== "new" && e.op !== "reopen") continue;
    if (e.op === "reopen") {
      const turn = turns.find((r) => r.start <= time2 + 999 && r.finish >= time2 && r.start > priorVerdict);
      if (turn) time2 = turn.start;
    }
    const resume = e.op === "reopen" && queue.length && JSON.stringify(e.criteria) === JSON.stringify(queue[0].criteria);
    if (resume) queue.shift();
    if (e.phaseQueue) queue.push(...e.phaseQueue);
    const version2 = e.op === "new" ? 1 : e.version + 1;
    list.push({
      time: time2,
      version: version2,
      group: resume && list.at(-1)?.group || batchName(e) || "v" + version2,
      label: text(e.criteria?.join("、") ?? "", 60)
    });
  }
  return list;
}
function phaseActivity(p, t, events, roles, links) {
  try {
    return readSessions(p.cache, (db) => {
      const assignments = /* @__PURE__ */ new Map();
      const extra = db.direct(t, links, assignments);
      for (const [, event] of events) if (event.op === "attach") assignments.delete(event.ref);
      const retained = new Set([...assignments.values()].map((a) => a.chat));
      for (const chat of extra.keys()) if (!retained.has(chat)) extra.delete(chat);
      const timeline = boundaries(db, t, events);
      const buckets = timeline.map(() => /* @__PURE__ */ new Map());
      const phases = timeline.map(({ label: label2, version: version2 }) => ({ label: label2, version: version2, calls: {} }));
      const byVersion = new Map(phases.map((p2) => [p2.version, p2]));
      for (const [, e] of events) {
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
          for (const result2 of Object.values(e.results)) {
            const s = result2?.status;
            if (s && ["PASS", "FAIL", "BLOCKED", "UNTESTED"].includes(s)) counts[s] = (counts[s] ?? 0) + 1;
            if ((s === "PASS" || s === "FAIL") && typeof result2.via === "string") {
              for (const via of result2.via.split("+"))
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
        for (const [chat, role3] of [...roles, ...extra]) {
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
            counts[role3] = (counts[role3] ?? 0) + 1;
          }
        }
      return {
        extra,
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
function efficiencyScope(card, stats, detail, now, span) {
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
  card.flow.forEach((e, i) => {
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
  const end = card.closed ? card.updated : now;
  const live = !card.closed && !["paused", "decision", "blocked"].includes(card.stage);
  const windows2 = (chat) => stats.get(chat)?.execution?.windows ?? [];
  function summarize2(group, index2 = 0) {
    const start2 = group && index2 ? group.start : -Infinity;
    const ceiling = group ? groups[index2 + 1]?.start ?? Infinity : Infinity;
    const includes = (time2) => !group || time2 >= start2 && time2 < ceiling;
    const since = Number.isFinite(start2) ? new Date(start2).toISOString() : card.created;
    const until = Number.isFinite(ceiling) ? new Date(ceiling).toISOString() : end;
    const active = live && ceiling === Infinity;
    const assignments = all.filter((a) => includes(a.start));
    const calls = /* @__PURE__ */ new Map();
    if (group && detail)
      for (const i of group.indexes)
        for (const [id, n] of detail.buckets[i]) calls.set(id, (calls.get(id) ?? 0) + n);
    const people = [];
    const byChat = /* @__PURE__ */ new Map();
    const key6 = (chat, role3) => chat ?? "role:" + role3;
    for (const a of assignments) {
      const k = key6(a.chat, a.role);
      const list = byChat.get(k) ?? [];
      list.push(a);
      byChat.set(k, list);
    }
    for (const r of card.roles) {
      const id = r.chat;
      const own3 = byChat.get(key6(id, r.role)) ?? [];
      const turns = windows2(id);
      const count = turns.filter(([a]) => includes(a)).length;
      const coordinator = r.role === LEAD;
      if (group && !own3.length && !calls.has(id) && !count && !(coordinator && id === card.coordinator))
        continue;
      const dedicated = !group || !!id && (count > 0 || own3.length > 0) && count === turns.length && !all.some((a) => a.chat === id && !includes(a.start)) && (calls.get(id) ?? 0) === (r.activity?.tools ?? 0);
      const measured = own3.filter((a) => a.end != null && Number.isFinite(a.start) && a.end >= a.start);
      const pending2 = own3.findLast((a) => a.end == null && !a.direct && r.current);
      const direct = own3.some((a) => a.direct);
      const coordination = coordinator && id ? span([id], stats, since, until, active) : void 0;
      const runningSeconds = pending2 && active && Number.isFinite(pending2.start) ? secs(new Date(pending2.start).toISOString(), now) : null;
      people.push({
        ...r,
        coordinator,
        ...coordination ? { coordination } : {},
        direct,
        attempts: own3.length,
        current: !!pending2,
        runningSeconds,
        measured: measured.length,
        seconds: measured.reduce((n, a) => n + Math.round((a.end - a.start) / 1e3), 0),
        ...!dedicated ? {
          sharedUsage: true,
          usage: null,
          activity: calls.has(id) || count ? { tools: calls.get(id) ?? 0, turns: count || null } : null
        } : {}
      });
    }
    const chats = people.flatMap((r) => r.chat ? [r.chat] : []);
    const used = people.filter((r) => r.usage);
    const elapsed = Date.parse(until) - (since ? Date.parse(since) : NaN);
    const wallSeconds = Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / 1e3) : null;
    const timing = span(chats, stats, since, until, active);
    return {
      roles: people,
      attempts: assignments.length,
      replies: assignments.filter((a) => a.reply).length,
      nativeReplies: assignments.filter((a) => a.direct && a.end != null).length,
      directCount: assignments.filter((a) => a.direct).length,
      known: chats.length,
      unlinked: assignments.filter((a) => !a.chat).length,
      tokens: used.length ? used.reduce((n, r) => n + r.usage.total, 0) : null,
      partial: used.length < chats.length || used.some((r) => r.usage.partial),
      timing,
      wallSeconds,
      // The gap also contains unobserved work and time between phases.
      otherSeconds: wallSeconds != null && timing.seconds != null ? Math.max(0, wallSeconds - timing.seconds) : null,
      fails: failures.filter(includes).length
    };
  }
  return {
    ...summarize2(),
    phaseGroups: groups.map((g, i) => ({ label: g.label, indexes: g.indexes, ...summarize2(g, i) }))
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
var field = (value) => typeof value === "string" ? value.trim() : "";
function sameVersion(a, b) {
  return a == null || b == null || a === b;
}
function matches2(req, snapshot3) {
  return req.step === snapshot3.step && (!req.id || req.id === snapshot3.id) && sameVersion(req.entry.version, snapshot3.version) && (!req.artifact || !snapshot3.artifact || req.artifact === snapshot3.artifact) && (!req.summary || !snapshot3.summary || req.summary === snapshot3.summary);
}
function decisionReport(t, events, now) {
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
  let pending2;
  let invalidated = false;
  function wait(req, end) {
    const ms = Date.parse(end) - Date.parse(req.entry.at);
    if (!req.held && ms >= 0) stats.waitingSeconds = (stats.waitingSeconds ?? 0) + Math.trunc(ms / 1e3);
  }
  for (const [ts, x] of events) {
    const { op, event } = x;
    if (x.item != null && x.item !== t.item) continue;
    if (event && seen.has(event)) continue;
    if (event) seen.add(event);
    const at = Number.isFinite(Date.parse(ts)) ? ts : "";
    const version2 = Number.isSafeInteger(x.version) && x.version > 0 ? x.version : void 0;
    const stamp = { at, ...version2 ? { version: version2 } : {} };
    if (["cancel", "reopen", "revise", "paused", "blocked"].includes(op)) {
      if (pending2?.id) closed.add(pending2.id);
      invalidated = true;
      pending2 = void 0;
    }
    if (op === "authority") {
      const source = x.source === "default" ? "恢复默认授权" : x.source === "team" ? "恢复团队授权" : x.source === "user" ? "用户明确授权" : "设置需求授权";
      const level = [0, 1, 2].includes(x.level) ? " · " + levelLabel(x.level) : "";
      decisionLog.push({
        ...stamp,
        role: "用户",
        kind: "grant",
        title: source + level,
        ...Array.isArray(x.scopes) ? { scopes: scopes.filter((k) => x.scopes.includes(k)) } : {},
        reason: label(x.note, 320)
      });
    } else if (op === "resolve-decision") {
      const role3 = label(field(x.role), 48);
      if (!field(event) || !role3 || !["auto", "lead"].includes(x.kind)) continue;
      const entry = {
        ...stamp,
        role: role3,
        kind: x.kind,
        title: x.step && Object.hasOwn(LABELS, x.step) ? LABELS[x.step] : scopes.includes(x.category) ? scopeLabel(x.category) : "自主决策",
        reason: label(x.reason, 320),
        impact: label(x.impact, 320),
        plan: label(x.plan, 320),
        evidence: label(x.evidence, 320),
        outcome: "pending"
      };
      bots.set(event, entry);
      decisionLog.push(entry);
      stats.autonomous++;
    } else if (op === "decision-result") {
      const entry = bots.get(x.decision);
      if (!entry || entry.outcome !== "pending" || !sameVersion(version2, entry.version) || !["pass", "fail", "rework"].includes(x.outcome) || !field(x.evidence))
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
        id: field(x.request),
        artifact: field(x.artifact),
        summary: field(x.note)
      };
      if (step2 === "change" && ![...snapshots.values(), t.approval].some((a) => a && matches2(req, a)))
        continue;
      decisionLog.push(entry);
      pending2 = req;
      invalidated = false;
      if ((op === "decision" || op === "request-decision") && typeof x.avoidable === "boolean")
        stats.avoidable = (stats.avoidable ?? 0) + Number(x.avoidable);
    } else if (op === "answer") {
      const choice = choices.get(x.choice);
      const snapshot3 = snapshots.get(x.replyRef);
      if (!choice || !field(x.request) || x.verified === false || closed.has(x.request) || replies.has(x.replyRef))
        continue;
      if (snapshot3 && (snapshot3.id !== x.request || snapshot3.choice && snapshot3.choice !== x.choice))
        continue;
      const req = pending2?.step ? pending2 : void 0;
      if (req && (req.id && req.id !== x.request || !sameVersion(req.entry.version, version2) || snapshot3 && !matches2(req, snapshot3)))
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
        title: req ? choice + " · " + req.entry.title : choice,
        reason: label(x.note, 320),
        ...x.choice === "revise" ? { outcome: "rework" } : {}
      });
      if (req) {
        wait(req, at);
        req.id = x.request;
        req.held = held;
        if (!held) pending2 = void 0;
      }
    } else if (op === "resume") {
      if (field(x.userDecision)) {
        decisionLog.push({
          ...stamp,
          kind: "human",
          role: "用户",
          title: "确认恢复",
          reason: label(x.userDecision),
          plan: label(x.note)
        });
        stats.human++;
        if (pending2 && !pending2.step && sameVersion(pending2.entry.version, version2)) wait(pending2, at);
      }
      pending2 = void 0;
    }
  }
  if (pending2 && t.stage === "decision" && sameVersion(pending2.entry.version, t.version) && (t.approval ? matches2(pending2, t.approval) : !pending2.step)) {
    pending2.entry.outcome = "pending";
    wait(pending2, now);
  }
  const time2 = (entry) => entry.at ? Date.parse(entry.at) : -Infinity;
  decisionLog.sort((a, b) => time2(a) - time2(b));
  return { decisionLog, decisionStats: stats };
}

// engine/health.ts
function linked(t, job) {
  return [t.jobs, t.slotWait, t.checkStop, t.handoffs].some(
    (bag) => Object.values(bag ?? {}).some((child) => child.restartFor === job)
  );
}
function summarize(j) {
  const values2 = Object.values(j.receipt?.results ?? {});
  const count = (s) => values2.filter((row) => row?.status === s).length;
  return {
    passed: count("PASS"),
    failed: count("FAIL"),
    blocked: count("BLOCKED"),
    untested: count("UNTESTED")
  };
}
function serviceState(r) {
  return /\b(?:DOWN|503|OUT_OF_SERVICE)\b/i.test(r.health ?? "") ? "down" : r.state ?? "unknown";
}
var linkWindow = 3e4;
function dispatchDeadline(j, now) {
  if (!j.role || !j.target || j.ref || j.sendFailed || j.attention || j.receipt || !j.since) return;
  const since = Date.parse(j.since);
  if (since <= now && now < since + linkWindow) return since + linkWindow;
}
function jobHealth(t, id, j, now = Date.now()) {
  if (!j.role) return;
  if (j.attention) return "attention";
  if (j.notice && (j.notice.kind === "results" ? j.receipt : !j.after)) return j.notice.state;
  if (j.receipt) return "registered";
  if (!j.ref && j.target) {
    if (j.sendFailed) return "sendFailed";
    return dispatchDeadline(j, now) !== void 0 ? "dispatching" : "unbound";
  }
  if (j.restartReady && !j.after && !linked(t, id)) return j.restartResult ? "unknown" : "restart";
}
function health(t, now = Date.now()) {
  const jobs = Object.entries(t.jobs ?? {});
  const rows = jobs.map(([id, j]) => {
    const code = jobHealth(t, id, j, now);
    if (code) return { role: j.role, code };
  }).filter((r) => !!r);
  if (!jobs.length && t.lastStep?.completed) rows.push({ role: t.lastStep.role, code: "reviewed" });
  if (t.stage === "blocked") rows.push({ role: "研发总负责人", code: "blocked" });
  return rows;
}
function noticeTarget(t, job, kind, ref2) {
  const j = t.jobs?.[job];
  const lead = t.coordinatorChat;
  if (!lead || !t.run || !t.version || t.stage !== "test" || j?.role !== "测试工程师" || !j.chat || j.chat === lead || t.chats?.[j.role] !== j.chat || !j.ref || !/^msg_[\w-]+$/.test(j.ref))
    return;
  const qa2 = kind === "results";
  if (qa2 ? !j.receipt?.results || j.ref !== ref2 : !j.restartReady || j.after || j.receipt || j.restartResult?.ref !== ref2)
    return;
  return {
    kind,
    ref: ref2,
    question: j.ref,
    from: qa2 ? j.chat : lead,
    to: qa2 ? lead : j.chat,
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
  const current2 = noticeTarget(t, job, notice.kind, notice.ref);
  if (current2 && matchesNotice(notice, current2)) return notice;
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

// engine/recovery.ts
var qa = "测试工程师";
function recoveryTargets(t, card, mirror2, now = Date.now()) {
  const rows = [];
  const native = typeof card.native === "string" ? itemStatus(card.native) : "";
  if (card.closed || CLOSED.has(t.stage) || CLOSED.has(native) || t.externalClosure) return rows;
  const owner = ownership(t);
  function linked2(chat, role3) {
    return valid2(chat) && owner.get(chat) === role3 && !t.coordinatorHistory?.includes(chat) ? chat : void 0;
  }
  const lead = linked2(t.coordinatorChat, LEAD);
  const key6 = (code, source, notice) => digest2(
    canonicalJson([t.item, t.version, t.rev, t.run, t.candidate, t.coordinatorChat, code, source, notice])
  );
  function add2(code, source = "", role3 = LEAD, evidence, serviceIssue) {
    const view = { key: key6(code, source), code, role: label(role3, 32) || LEAD };
    if (lead) view.action = "coordinator";
    if (evidence) view.evidence = label(evidence, 120);
    if (serviceIssue) view.serviceIssue = serviceIssue;
    rows.push({ view, chat: lead });
    return view;
  }
  if (native === "paused" || t.stage === "paused")
    add2("paused", "", LEAD, t.stage === "paused" ? t.next : void 0).nativeHold = native === "paused";
  else if (native === "planned" && t.startedNative && t.stage !== "queued") add2("planned");
  else if (any(t.approval) || native === "needs-you" || t.stage === "decision")
    add2(
      "approval",
      "",
      LEAD,
      t.approval?.summary || (t.stage === "decision" ? t.next : void 0)
    ).nativeHold = native === "needs-you";
  else if (t.stage === "escalate") add2("ruling", "", LEAD, t.evidence);
  else if (t.stage === "blocked" || native === "waiting" && ![t.workspaceWait, t.slotWait, t.accountWait, t.waitingGrant].some(any))
    add2("blocked", "", LEAD, t.stage === "blocked" ? t.next : void 0).nativeHold = native === "waiting";
  if (any(t.recoveryLimit)) for (const role3 of Object.keys(t.recoveryLimit)) add2("limit", role3, role3);
  for (const [id, j] of entries(t.checkStop)) add2("stopped", id, j.role, j.checkpoint?.done);
  if (rows.length) return rows;
  if (any(t.workspaceWait)) {
    const row = add2("workspace");
    if (Array.isArray(t.workspaceWait.owners))
      row.owners = t.workspaceWait.owners.filter((id) => Number.isSafeInteger(id) && id > 0);
  }
  for (const [role3, j] of entries(t.handoffs))
    add2("handoff", role3, j.role || role3, j.verified || j.checkpoint?.done);
  const active = card.stage === "test" && (!native || native === "in-progress") && permits(t, mirror2);
  for (const [id, j] of Object.entries(t.jobs ?? {})) {
    const code = jobHealth(t, id, j, now);
    if (!code || code === "registered" || code === "dispatching") continue;
    if (code === "sendFailed") {
      add2(code, id, j.role);
      continue;
    }
    if (code === "attention" || code === "unbound" || code === "restart") {
      add2(code, id, j.role, j.attention?.stopReason || j.checkpoint?.done);
      continue;
    }
    if (!active) continue;
    const notice = currentNotice(t, id);
    if (!notice) {
      if (!j.notice && code === "unknown" && j.restartResult && j.chat === t.chats?.[qa]) {
        const chat = linked2(j.chat, qa);
        rows.push({ view: { key: key6(code, id), code, role: qa, kind: "restart", inbox: !!chat }, chat });
      }
      continue;
    }
    const sender = notice.kind === "restart" ? LEAD : qa;
    const recipient = sender === LEAD ? qa : LEAD;
    const view = { key: key6(code, id, notice), code, kind: notice.kind, role: recipient };
    if (notice.kind === "results") view.summary = summarize(j);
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
    const state2 = serviceState(r);
    const issue2 = r.environment && t.environment && r.environment !== t.environment ? "environment" : r.head && t.workspace?.head && r.head !== t.workspace.head ? "head" : state2 === "down" || state2 === "degraded" ? state2 : void 0;
    if (issue2) add2("service", component, "实施运维工程师", component, issue2);
  }
  return rows;
}

// engine/ledger.ts
import { existsSync as existsSync10 } from "node:fs";
import { join as join13 } from "node:path";

// engine/usage.ts
import {
  readFileSync as readFileSync5,
  readdirSync as readdirSync2,
  mkdirSync as mkdirSync3,
  realpathSync as realpathSync3,
  statSync as statSync3,
  openSync as openSync2,
  readSync,
  closeSync as closeSync2
} from "node:fs";
import { join as join12, relative as relative4, isAbsolute as isAbsolute3, basename, dirname as dirname6 } from "node:path";
import { homedir as homedir2 } from "node:os";

// engine/call-signals.ts
var read = /(?:^|[\s;|"'&])(?:Get-Content|Select-String|Get-ChildItem|cat|type|more|head|tail|sed\s+-n|rg(?:\.exe)?|git\s+(?:grep|show))\s/i;
var check3 = /(?:^|[\s"';&|/\\])(?:(?:jest|vitest|pytest)(?:\.cmd|\.exe)?|playwright(?:\.cmd)?\s+test|(?:npm|pnpm|bun|yarn)(?:\.cmd)?\s+(?:run\s+)?test(?::[\w-]+)?|(?:mvnw?|gradlew?)(?:\.cmd|\.bat)?\s+(?:[^;|\r\n]*\s)?(?:test|verify))(?=$|[\s"';&|])/i;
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
    const failed = call.state === "failed" || Number.isInteger(call.code) && call.code !== 0;
    const test = check3.test(cmd) && (!read.test(cmd) || /[;\n]|&&/.test(cmd));
    const lookup = !test && (call.name === "read" || read.test(cmd));
    if (test) this.totals.checks++;
    if (lookup && !this.totals.checks) this.totals.lookupsBeforeTest++;
    if (install.test(cmd) && (failed || (call.ms ?? 0) >= 6e4)) this.totals.browserSetup++;
    if (failed) {
      if (test) this.totals.testExit++;
      else if (call.code === 1 && call.bytes === 0 && search.test(cmd)) this.totals.searchMiss++;
      else this.totals.unclassified++;
      return;
    }
    if (!lookup) return;
    if ((call.bytes ?? 0) >= 128 * 1024) this.totals.largeReads++;
    if (typeof call.digest !== "string" || !call.digest || (call.bytes ?? 0) < 256) return;
    if (this.digests.has(call.digest)) this.totals.duplicateContent++;
    this.digests.add(call.digest);
  }
  counts() {
    return { ...this.totals };
  }
};

// engine/usage.ts
import { gunzipSync } from "node:zlib";
function saveCache(path2, data) {
  try {
    mkdirSync3(dirname6(path2), { recursive: true });
    writeFileAtomic(path2, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
var number2 = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
function* reverseLines(path2) {
  const fd = openSync2(path2, "r");
  try {
    let end = statSync3(path2).size, tail = Buffer.alloc(0);
    while (end > 0) {
      const size = Math.min(end, 65536);
      end -= size;
      const chunk = Buffer.alloc(size);
      if (readSync(fd, chunk, 0, size, end) !== size) return;
      let finish = chunk.length;
      for (let i = chunk.length - 1; i >= 0; i--)
        if (chunk[i] === 10) {
          if (tail.length || chunk.subarray(i + 1, finish).includes('"token_count"'))
            yield Buffer.concat([chunk.subarray(i + 1, finish), tail]);
          finish = i;
          tail = Buffer.alloc(0);
        }
      tail = Buffer.concat([chunk.subarray(0, finish), tail]);
    }
    yield tail;
  } finally {
    closeSync2(fd);
  }
}
function breakdown(root2, file2, key6, folder) {
  if (!file2) return {};
  try {
    const path2 = realpathSync3(file2.replace(/^\\\\\?\\/, ""));
    if (!basename(path2).endsWith("-" + key6 + ".jsonl") || !["sessions", "archived_sessions"].some((d) => {
      const name = relative4(join12(realpathSync3(root2), d), path2);
      return !!name && !isAbsolute3(name) && !name.startsWith("..");
    }))
      return {};
    const st = statSync3(path2, { bigint: true }), stamp = st.size + ":" + st.mtimeNs;
    const cache = join12(folder, "logs", digest2(path2 + "\0" + key6) + ".json");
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
function provider(home, keys, folder) {
  const result2 = /* @__PURE__ */ new Map();
  if (!keys.length) return result2;
  const roots = /* @__PURE__ */ new Set();
  try {
    for (const r of readdirSync2(home)) if (r.startsWith(".codex")) roots.add(join12(home, r));
  } catch {
  }
  const extras = jsonFile(join12(home, ".orca-rd", "podweft-usage.json")).roots;
  if (Array.isArray(extras)) {
    for (const p of extras) if (typeof p === "string" && isAbsolute3(p) && !/^[/\\]{2}/.test(p)) roots.add(p);
  }
  if (home === homedir2() && process.env.CODEX_HOME) roots.add(process.env.CODEX_HOME);
  for (const root2 of roots) {
    let names3;
    try {
      names3 = readdirSync2(root2).filter((n) => /^state_.*\.sqlite$/.test(n));
    } catch {
      continue;
    }
    for (const name of names3)
      try {
        const rows = withDb(join12(root2, name), (db) => {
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
          let row = breakdown(root2, r.path, r.id, folder);
          if (total > (row.total || 0)) row = { total };
          if (!row.total) continue;
          row.source = total === row.total ? "Codex 索引" : "Codex 用量日志";
          const old = result2.get(r.id);
          if (!old || row.total > old.total || row.total === old.total && Object.keys(row).length > Object.keys(old).length)
            result2.set(r.id, row);
        }
      } catch {
      }
  }
  return result2;
}
function executionWindows(db, chat) {
  const rows = db.turns(chat);
  const windows2 = [];
  for (const [i, { start: start2, finish, state: state2 }] of rows.entries()) {
    if (!Number.isSafeInteger(start2) || start2 <= 0) continue;
    if (Number.isSafeInteger(finish) && finish >= start2) windows2.push([start2, finish]);
    else if (state2 === "running" && i === rows.length - 1) windows2.push([start2, null]);
  }
  return { windows: windows2, incomplete: windows2.length !== rows.length };
}
function activity(db, chat) {
  const signals = new CallSignals();
  const seen = /* @__PURE__ */ new Set();
  let failed = 0, reads = 0, repeat = 0;
  const stats = db.stats(chat);
  if (!stats?.n) return;
  for (const { name, state: state2, code, raw, hash, bytes: bytes2, ms } of db.tools(chat)) {
    if (state2 === "failed" || Number.isInteger(code) && code !== 0) failed++;
    let command = typeof raw === "string" ? raw : "";
    try {
      command = JSON.parse(command)?.command || "";
    } catch {
    }
    signals.record({
      name,
      command,
      code: typeof code === "number" ? code : null,
      state: typeof state2 === "string" ? state2 : null,
      ms: typeof ms === "number" ? ms : null,
      bytes: typeof bytes2 === "number" ? bytes2 : null,
      digest: typeof hash === "string" ? hash : null
    });
    if (typeof raw !== "string") continue;
    if (name !== "read" && !(name === "shell" && typeof command === "string" && /(?:^|[\s;|"'])(Get-Content|cat|type|more|head|tail|sed\s+-n)\s/i.test(command)))
      continue;
    reads++;
    const key6 = digest2(raw);
    if (seen.has(key6)) repeat++;
    seen.add(key6);
  }
  return {
    tools: stats.tools,
    turns: stats.turns,
    peak: number2(stats.peak),
    failed,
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
function frozenKey(item2, range, chat) {
  return digest2("(" + item2 + ", (" + range.map(stampPart).join(", ") + "), '" + chat + "')");
}
function usage(p, links, closed, focus) {
  const stats = /* @__PURE__ */ new Map(), ids = /* @__PURE__ */ new Map(), owners = /* @__PURE__ */ new Map();
  const folder = join12(p.base, "podweft-usage");
  const filtered = [...links].filter(([, items2]) => focus === void 0 || items2.has(focus));
  if (!filtered.length) return { stats, at: null };
  try {
    readSessions(p.cache, (db) => {
      for (const { chat, k } of db.threads()) {
        if (!k) continue;
        add(owners, k, chat);
        if (links.has(chat)) add(ids, chat, k);
      }
      for (const [chat, items2] of filtered) {
        const s = { gap: "该会话没有可读取的 Orca 运行记录" };
        if (items2.size !== 1) s.gap = "同一会话关联多个需求，暂不归属";
        else {
          if (db.features.activity) {
            s.activity = activity(db, chat);
            if (focus !== void 0) s.execution = executionWindows(db, chat);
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
  const now = iso(), byHash = new Map([...owners].map(([k, v]) => [digest2(k), v]));
  const wanted = /* @__PURE__ */ new Map(), frozen = /* @__PURE__ */ new Map(), paths = /* @__PURE__ */ new Map();
  for (const [chat, items2] of filtered) {
    if (items2.size !== 1) continue;
    const [item2] = items2, keys = [...ids.get(chat) || []];
    const range = closed.get(item2);
    if (range) {
      const path2 = join12(folder, "closed", frozenKey(item2, range, chat) + ".json");
      paths.set(chat, path2);
      const old = jsonFile(path2);
      if (old.version === 2 && old.usage && Array.isArray(old.keys) && old.keys.length && old.keys.every((h) => {
        const s = byHash.get(h);
        return !s || s.size === 1 && s.has(chat);
      })) {
        frozen.set(chat, old);
        if (!keys.length || keys.length === old.keys.length && keys.every((k) => old.keys.includes(digest2(k))) && focus === void 0 && !old.usage.partial && old.usage.inputs != null)
          continue;
      }
    }
    if (keys.length) wanted.set(chat, keys);
  }
  const unique = new Set([...wanted.values()].flat().filter((k) => owners.get(k)?.size === 1));
  const indexed = provider(p.home, [...unique], folder), cache = /* @__PURE__ */ new Map();
  if (unique.size)
    try {
      const raw = readFileSync5(join12(p.cache, "orca-codex-usage.json"));
      for (const r of JSON.parse((raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw).toString()).sessions)
        if (unique.has(r.sessionId)) cache.set(r.sessionId, r);
    } catch {
    }
  for (const [chat, keys] of wanted) {
    const rows = [], s = stats.get(chat);
    for (const key6 of keys) {
      if (!unique.has(key6)) continue;
      const v = cache.get(key6) || {};
      const fallback = {
        total: number2(v.totalTokens),
        cached: number2(v.totalCachedInputTokens),
        inputs: number2(v.totalInputTokens),
        outputs: number2(v.totalOutputTokens),
        reasoning: number2(v.totalReasoningOutputTokens),
        source: "Orca 缓存"
      };
      let row = indexed.get(key6) || fallback;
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
      const record3 = {
        version: 2,
        keys: keys.map(digest2).sort(),
        usage: u,
        activity: s.activity ?? null,
        at: now
      };
      if (saveCache(path2, record3)) frozen.set(chat, record3);
      else frozen.delete(chat);
    }
  }
  for (const [chat, r] of frozen) {
    const live = stats.get(chat);
    const activity2 = live?.activity && (!r.activity || live.activity.tools >= r.activity.tools) ? live.activity : r.activity;
    stats.set(chat, { ...live, usage: { ...r.usage, snapshot: r.at }, activity: activity2 });
  }
  return { stats, at: [...stats.values()].some((s) => s.usage) ? now : null };
}

// engine/ledger.ts
function progression(tickets, events, summaries, n) {
  const current2 = tickets.get(n), pid = current2.projectId;
  const team2 = new Map([...tickets].filter(([k, t]) => t.projectId === pid && (pid || k === n)));
  const byNative = new Map(
    [...team2].map(([id, t]) => [JSON.stringify([nativeOwner(t), nativeNumber(t)]), id])
  );
  const versions = /* @__PURE__ */ new Map(), parents = /* @__PURE__ */ new Map(), children = /* @__PURE__ */ new Map();
  for (const id of team2.keys()) {
    versions.set(id, /* @__PURE__ */ new Map());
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
    versions.get(r.item).set(r.version, r);
    for (const k of r.related || []) connect(r.item, k);
  }
  for (const [id, t] of team2) {
    if (t.relatedItem) connect(id, t.relatedItem);
    for (const s of [t.title, ...values(t.strategy?.materials)])
      for (const m of String(s).matchAll(/(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)/g)) {
        const original = byNative.get(JSON.stringify([nativeOwner(t), +m[1]]));
        if (original !== void 0) connect(id, original);
      }
    const rows = versions.get(id);
    for (const [at, x] of events.get(id) || []) {
      const v = x.version || 1;
      if (rows.has(v)) continue;
      if (x.op === "verdict" && x.result === "PASS") rows.set(v, { result: "PASS", summary: x.evidence, at });
      else if (x.op === "cancel" || x.externalClosure)
        rows.set(v, { result: x.op === "cancel" ? "CANCELED" : "UNVERIFIED", summary: x.note, at });
    }
  }
  function info2(id, relation) {
    const t = team2.get(id);
    return {
      item: id,
      relation,
      title: label(t.title, 115),
      versions: versions.get(id).size,
      at: t.created || t.updated
    };
  }
  function walk(edges, kind) {
    const found = /* @__PURE__ */ new Set(), stack = [n];
    while (stack.length)
      for (const k of edges.get(stack.pop()))
        if (!found.has(k)) {
          found.add(k);
          stack.push(k);
        }
    return [...found].sort((a, b) => a - b).map((k) => info2(k, kind));
  }
  const reasons = /* @__PURE__ */ new Map();
  for (const [, x] of events.get(n) || [])
    if (["reopen", "revise", "change", "answer"].includes(x.op) && x.version)
      reasons.set(x.version + 1, label(x.impact || x.note || x.summary, 180));
  const details = versions.get(n), latest = current2.version || 1;
  const history = [.../* @__PURE__ */ new Set([...details.keys(), ...reasons.keys(), latest])].filter((v) => v <= latest).sort((a, b) => b - a).map((version2) => {
    const d = details.get(version2) || {}, row = {
      version: version2,
      at: d.at ?? null,
      result: d.result ?? null,
      reason: reasons.get(version2) ?? null,
      design: d.verification === "design",
      current: version2 === current2.version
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
    links: [...walk(parents, "前序"), info2(n, "本事项"), ...walk(children, "后续")],
    versions: history
  };
}
function activeSpan(chats, stats, created, until, live) {
  const floor = created ? Date.parse(created) : NaN;
  const limit = Date.parse(until);
  const spans = [];
  let partial2 = false;
  for (const chat of chats) {
    const data = stats.get(chat)?.execution;
    if (!data?.windows.length || data.incomplete) partial2 = true;
    for (const [a, b] of data?.windows ?? []) {
      if (b == null && !live) {
        partial2 = true;
        continue;
      }
      const start2 = Math.max(a, floor), end = Math.min(b ?? limit, limit);
      if (start2 < end) spans.push([start2, end]);
    }
  }
  let right = -Infinity, ms = 0;
  for (const [start2, end] of spans.sort((a, b) => a[0] - b[0])) {
    ms += Math.max(0, end - Math.max(start2, right));
    right = Math.max(right, end);
  }
  return { seconds: spans.length ? Math.round(ms / 1e3) : null, partial: partial2 };
}
function reflect(p, cards, owner, versions, tickets) {
  if (!cards.length) return;
  try {
    const cache = /* @__PURE__ */ new Map();
    for (const c of cards) {
      const ticket2 = tickets.get(c.item);
      const lead = nativeOwner(ticket2) ?? owner;
      if (!lead || !versions.has(c.item)) continue;
      if (!cache.has(lead)) cache.set(lead, nativeStates(p.cache, lead));
      const v = versions.get(c.item), r = cache.get(lead)?.get(nativeNumber(ticket2));
      if (v == null || !r || r.version < v) continue;
      const status2 = itemStatus(String(r.status));
      const terminal = ["done", "canceled"].includes(status2);
      const reopen = r.version > v && c.closed && ["in-progress", "planned", "needs-you", "waiting"].includes(status2);
      c.native = status2;
      if (!c.closed && ["needs-you", "paused", "waiting"].includes(status2)) {
        c.stage = NATIVE[status2];
        c.phase = STAGES[c.stage];
        c.execution = c.phase;
        c.attention = true;
        if (!c.approval && status2 !== "waiting") c.next = "";
        continue;
      }
      if (!terminal && !reopen) continue;
      const unrecorded = terminal && !["done", "canceled"].includes(c.stage);
      c.stage = terminal ? status2 : NATIVE[status2] || "native";
      if (status2 === "canceled" || reopen || unrecorded) c.verdict = null;
      if (unrecorded || reopen) c.externalClosure = unrecorded;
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
function readCards(p, op, item2, capture, onDispatch) {
  if (!existsSync10(p.db)) return op === "list" ? { cards: [], missing: true } : null;
  const readAt = Date.now(), now = iso(readAt), single = op === "run", brief = op === "list", tickets = /* @__PURE__ */ new Map(), versions = /* @__PURE__ */ new Map(), native = /* @__PURE__ */ new Map(), events = /* @__PURE__ */ new Map();
  const filter = single ? " WHERE id=?" : "", params = single ? [item2] : [];
  const { owner, summaries } = withDb(p.db, (db) => {
    for (const r of db.all("SELECT id,data FROM tickets" + filter, ...params))
      tickets.set(r.id, JSON.parse(r.data));
    const nativeTable = db.has("native");
    const column = nativeTable && db.all("PRAGMA table_info(native)").some((r) => r.name === "version") ? "version" : "NULL";
    if (nativeTable)
      for (const r of db.all("SELECT id,data," + column + " version FROM native" + filter, ...params)) {
        const d = JSON.parse(r.data);
        native.set(r.id, d);
        versions.set(r.id, r.version);
        if (!tickets.has(r.id))
          tickets.set(r.id, {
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
      if (!tickets.has(r.item)) continue;
      if (!events.has(r.item)) events.set(r.item, []);
      events.get(r.item).push([r.ts, JSON.parse(r.data)]);
    }
    const hasConfig = db.has("config");
    return {
      owner: hasConfig && db.one("SELECT data FROM config WHERE name='bot'")?.data,
      summaries: op === "detail" && hasConfig ? db.all("SELECT data FROM config WHERE name LIKE 'delivery:%'").map((r) => JSON.parse(r.data)) : []
    };
  });
  const links = /* @__PURE__ */ new Map(), closed = /* @__PURE__ */ new Map(), traces = /* @__PURE__ */ new Map();
  for (const [id, t2] of tickets) {
    const h = trace(t2, events.get(id) || [], now, brief || item2 != null && item2 !== id);
    traces.set(id, h);
    for (const c of h.roles.keys()) {
      if (!links.has(c)) links.set(c, /* @__PURE__ */ new Set());
      links.get(c).add(id);
    }
    if (t2.stage === "done" || t2.stage === "canceled") closed.set(id, [t2.created, t2.updated]);
  }
  const details = op === "detail" && item2 != null && tickets.has(item2) ? phaseActivity(p, tickets.get(item2), events.get(item2) ?? [], traces.get(item2).roles, links) : void 0;
  if (details && item2 != null)
    for (const [chat, role3] of details.extra) {
      links.set(chat, /* @__PURE__ */ new Set([item2]));
      traces.get(item2).roles.set(chat, role3);
    }
  const { stats, at } = brief || single ? { stats: /* @__PURE__ */ new Map(), at: null } : usage(p, links, closed, item2);
  if (op === "snapshot") return { covered: [...stats.values()].filter((s) => s.usage).length };
  const cards = [];
  for (const [id, t2] of tickets)
    if (item2 == null || item2 === id)
      cards.push(project(t2, traces.get(id), stats, now, native.get(id), brief));
  reflect(p, cards, owner, versions, tickets);
  if (onDispatch)
    for (const c of cards) {
      let next;
      if (!c.closed)
        for (const job of Object.values(tickets.get(c.item)?.jobs ?? {})) {
          const until = dispatchDeadline(job, readAt);
          if (until !== void 0 && (next === void 0 || until < next)) next = until;
        }
      onDispatch(c.item, next);
    }
  if (brief) {
    cards.sort(
      (a, b) => Number(a.closed) - Number(b.closed) || String(b.updated || "").localeCompare(a.updated || "")
    );
    return {
      cards: cards.map((c) => {
        const raw = tickets.get(c.item);
        return {
          ...Object.fromEntries(listFields.map((k) => [k, c[k]])),
          ...!c.closed && (recoveryTargets(raw, c, native.get(c.item), readAt).length || ["blocked", "decision"].includes(raw.codeReview?.status)) ? { attention: true } : {},
          ...raw.nativeNumber ? { nativeNumber: raw.nativeNumber } : {},
          ...raw.teamScope ? { team: raw.teamScope.team, ...raw.teamScope.teamId ? { teamId: raw.teamScope.teamId } : {} } : {},
          authority: authorityView(raw.authority, !c.closed && !!raw.version),
          ...raw.version ? { version: raw.version } : {}
        };
      }),
      asOf: now
    };
  }
  if (!cards.length) return null;
  const card = cards[0];
  const t = tickets.get(card.item);
  Object.assign(
    card,
    {
      ...t.nativeNumber ? { nativeNumber: t.nativeNumber } : {},
      ...t.teamScope ? { team: t.teamScope.team, ...t.teamScope.teamId ? { teamId: t.teamScope.teamId } : {} } : {},
      authority: authorityView(t.authority, !card.closed && !!t.version)
    },
    decisionReport(
      card.closed && t.stage === "decision" ? { ...t, stage: card.stage } : t,
      events.get(card.item) ?? [],
      now
    )
  );
  const targets = recoveryTargets(t, card, native.get(card.item), readAt);
  capture?.(targets);
  const recovery = targets.map((target) => target.view);
  if (recovery.length) Object.assign(card, { recovery });
  const has = (code) => recovery.some((row) => row.code === code);
  const pending2 = has("pending") ? pendingNotice(t) : void 0;
  const held = recovery.some(
    (row) => ["paused", "planned", "approval", "ruling", "blocked", "limit", "stopped"].includes(row.code)
  );
  const status2 = card.closed ? [] : health(t, readAt).filter(
    (row) => ["registered", "reviewed"].includes(row.code) || row.code === "dispatching" && !held || has(row.code)
  );
  if (status2.length) Object.assign(card, { health: status2 });
  if (pending2) {
    const { action, job, role: role3 } = pending2;
    Object.assign(card, { pendingNotice: { action, job, role: role3 } });
  }
  if (t.codeReview) {
    const grant = withDb(
      p.db,
      (db) => db.one("SELECT data FROM config WHERE name=?", "podweft:publication:" + t.item)?.data
    );
    Object.assign(card, { audit: auditSummary(t, grant ? JSON.parse(grant) : void 0) });
  }
  const flow = workflowNext(t.workflow);
  if (flow)
    Object.assign(card, {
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
  if (single) return card;
  return {
    ...card,
    ...efficiencyScope(card, stats, details, now, activeSpan),
    pendingCleanupVersions: Object.entries(t.qaCleanup ?? {}).filter(([, s]) => s === "pending").map(([v]) => Number(v)).filter(Number.isSafeInteger),
    usageAt: at,
    evolution: progression(tickets, events, summaries, item2),
    ...details ? { phaseActivity: details.phases, phasePartial: details.partial, directChats: details.extra.size } : {}
  };
}
function snapshot2(p) {
  if (!existsSync10(p.db)) return;
  const stamp = join13(p.base, "podweft-usage", "closed-state.json");
  const closed = withDb(
    p.db,
    (db) => db.tickets().filter((t) => ["canceled", "done"].includes(t.stage)).map((t) => [String(t.item), t.updated]).sort()
  );
  if (!closed.length) return;
  const key6 = digest2("(2, [" + closed.map(([k, v]) => "('" + k + "', '" + v + "')").join(", ") + "])");
  if (jsonFile(stamp).key === key6) return;
  const out = readCards(p, "snapshot");
  if (out?.covered) saveCache(stamp, { key: key6 });
}
async function openChat(p, item2, chat, run) {
  if (!valid2(chat) || !existsSync10(p.db)) return false;
  const role3 = withDb(p.db, (db) => {
    const row = db.one("SELECT data FROM tickets WHERE id=?", item2);
    if (!row) return;
    const t = JSON.parse(row.data);
    const fn = ownership(t).get(chat);
    if (fn && (ROLES.has(fn) || customBinding(t, fn)) && !t.coordinatorHistory?.includes(chat))
      return botName(t, fn);
  });
  if (!role3) return false;
  const list = await run("bot", "chats", "--bot", role3, "--environment", "local");
  if (list.bot !== role3 || !list.chats?.some((c) => c.id === chat && !c.closed && !c.home)) return false;
  const opened = await run("bot", "chats", "open", chat, "--bot", role3, "--focus", "--environment", "local");
  return !!opened && opened.opened !== false;
}

// host/run-inbox.ts
var inboxLimits = [100, 500, 2e3, 8e3];
function inboxArgs(run, limit) {
  return ["orchestration", "inbox", "--run", run, "--full", "--limit", String(limit)];
}
function inboxRows(box) {
  if (!Array.isArray(box?.messages)) throw new CliShapeError("messages");
  return box.messages;
}

// host/orchestration-reply.ts
function record2(value) {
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
function botAnswer(raw, question) {
  const value = payload(raw);
  if (!record2(value) || Object.hasOwn(value, "botRequestNotice") || value.requestId !== question || value.aboutRequest != null && value.aboutRequest !== question)
    return false;
  const answer = value.botAnswer;
  return record2(answer) && typeof answer.from === "string" && !!answer.from.trim() && typeof answer.answers === "string" && !!answer.answers.trim();
}
function matchesReply(m, mail, run, question, from, to) {
  if (!run || !question || !from || !to || !m.id || m.id === question || m.thread_id !== question || m.run_id !== run || m.from_handle !== "orca_session_id:" + from || m.reply_to != null && m.reply_to !== question)
    return false;
  const coordinator = "orca_session_id:" + to;
  if (m.type === "answer" || m.type === "reply") return m.to_handle === coordinator;
  if (m.type !== "status" || m.to_handle !== "run:" + run && m.to_handle !== coordinator || typeof m.body !== "string" || !m.body.trim() || !botAnswer(m.payload, question))
    return false;
  const originals = mail.filter((v) => v.id === question);
  return originals.length === 0 || originals.length === 1 && originals[0].type === "question" && originals[0].run_id === run && originals[0].from_handle === coordinator && originals[0].to_handle === m.from_handle;
}

// scheduler/paths.ts
import * as fs from "node:fs";
import * as path from "node:path";
import { homedir as homedir3, tmpdir } from "node:os";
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
  home: () => new FilePath(homedir3())
});
function joinPath(a, b) {
  return Path(path.isAbsolute(String(b)) ? String(b) : path.join(String(a), String(b)));
}

// scheduler/ledger-connection.ts
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";

// scheduler/runtime.ts
var entryFile = typeof __filename === "string" ? __filename : process.argv[1];

// scheduler/notices.ts
function inspectNotification(file2, item2, job, mail) {
  return withDb(
    file2,
    (db) => {
      const row = db.one("SELECT data FROM tickets WHERE id=?", item2);
      if (!row) return false;
      const t = decodeLedger(row.data);
      const n = t.jobs?.[job]?.notice;
      if (!n || n.state === "delivered" || n.state === "pending") return false;
      const current2 = noticeTarget(t, job, n.kind, n.ref);
      if (!current2 || !matchesNotice(n, current2) || !permits(t, mirror(db, item2))) return false;
      const answers = mail.filter(
        (m) => m.id && m.run_id === n.run && m.delivered_at && m.from_handle === "orca_session_id:" + n.from && (n.messageId ? m.id === n.messageId : !!n.marker && typeof m.body === "string" && m.body.endsWith(n.marker)) && (n.kind === "restart" ? m.type === "question" && m.to_handle === "orca_session_id:" + n.to : matchesReply(m, mail, n.run, n.replyTo ?? n.question, n.from, n.to))
      );
      if (answers.length !== 1) return false;
      n.state = "delivered";
      n.messageId = answers[0].id;
      db.run(
        "UPDATE tickets SET data=? WHERE id=?",
        encodeLedger(t, { escapeUnicode: false, sortKeys: true }),
        item2
      );
      return true;
    },
    "write"
  );
}

// host/recovery.ts
async function recoverHandoff(p, { item: item2, key: key6, action }, run) {
  function current2() {
    let target;
    readCards(p, "run", item2, (rows) => {
      target = rows.find(
        ({ view }) => view.key === key6 && (action === "inbox" ? view.inbox : !!view.action && view.action === action)
      );
    });
    return target;
  }
  try {
    const target = current2();
    if (!target) return { status: "changed" };
    if (action !== "verify") {
      if (!target.chat) return { status: "changed" };
      return { status: await openChat(p, item2, target.chat, run) ? "opened" : "unavailable" };
    }
    if (!target.run || !target.job || target.run.startsWith("-")) return { status: "unavailable" };
    for (const limit of inboxLimits) {
      const messages = inboxRows(await run(...inboxArgs(target.run, limit)));
      if (!current2()) return { status: "changed" };
      if (inspectNotification(p.db, item2, target.job, messages)) return { status: "verified" };
      if (messages.length < limit) break;
    }
    return { status: "unconfirmed" };
  } catch {
    return { status: "unavailable" };
  }
}

// engine/resources.ts
import { existsSync as existsSync12, readFileSync as readFileSync7, unlinkSync as unlinkSync3 } from "node:fs";
import { join as join15, isAbsolute as isAbsolute5 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";
function resourceView(p) {
  const load = (db) => ({ raw: bytes(p), state: resources(db) });
  const { raw, state: state2 } = existsSync12(p.db) ? withDb(p.db, load) : load();
  const { tickets, held, meta: meta2 } = state2, cfg = config2(raw), projects = cfg.projects, e = cfg.environments, a = cfg["account-pools"];
  const domain = a.authDomain || "", sites = a.pools || {}, systems = e.systems || {}, lookup = /* @__PURE__ */ new Map(), used = busy(tickets);
  const accounts = [], pools = [], jobs = [], shared = /* @__PURE__ */ new Map();
  const ids = inventory2(a);
  for (const list of ids.values()) for (const id of list) shared.set(id, (shared.get(id) || 0) + 1);
  for (const [site, items2] of entries(sites)) {
    const web = site.includes("://"), prefix = web ? domain : site.split("/")[0], opt = meta2.pools?.[site] || {};
    pools.push({
      key: site,
      name: opt.name ?? site,
      domain: prefix,
      web,
      browsers: opt.browsers ?? 2,
      idle: opt.idle ?? 20
    });
    for (const pair of items2) {
      const login = pair.split("/")[0], id = web ? identity(domain, login) : "account:" + prefix + "/" + login;
      const task2 = used.get(id), record3 = held[id], key6 = slot(site, login), pending2 = !!record3 && record3.reason !== disabled;
      lookup.set(id + "\0" + site, login);
      if (!lookup.has(id)) lookup.set(id, login);
      accounts.push({
        login,
        key: key6,
        pool: site,
        domain: prefix,
        web,
        state: task2 ? "占用中" : pending2 ? "待核实" : record3 ? "停用" : "可用",
        enabled: !record3,
        pending: pending2,
        reason: record3?.reason === "unknown" ? "上次任务未报告退出结果" : record3?.reason === "online" ? "上次登录提示账号在线" : "",
        shared: shared.get(id),
        alias: meta2.notes?.[key6] || "",
        role: task2?.j.role || "",
        title: task2 ? title(task2.t.title) : "",
        since: task2?.j.since ?? null
      });
    }
  }
  for (const t of tickets)
    for (const j of values(t.jobs)) {
      const key6 = j.account || j.resources?.find((r) => r.startsWith("account:"));
      jobs.push({
        role: text(j.role),
        title: title(t.title),
        project: label(t.project),
        account: lookup.get(key6 + "\0" + j.accountPool) ?? lookup.get(key6) ?? (key6 ? "待核对" : ""),
        pool: j.accountPool || "",
        since: j.since ?? null
      });
    }
  return {
    rev: revision(raw, state2),
    envs: entries(e.environments).map(([k, v]) => envView(k, v, systems)),
    projects: entries(projects.projects).map(([key6, r]) => {
      const env = r.environment, site = (e.environments?.[env]?.entry || "").replace(/\/+$/, "");
      return {
        key: key6,
        name: r.name,
        repo: r.root,
        branch: r.integrationBranch,
        mine: r.personalBranch,
        codeReview: r.codeReview ?? "risk",
        remote: r.remote || "origin",
        aliases: (r.aliases || []).join(", "),
        env,
        pool: meta2.bindings?.[key6] ?? (Object.hasOwn(sites, site) ? site : "")
      };
    }),
    pools,
    accounts,
    jobs,
    domain,
    limit: projects.policy?.maxExecutors ?? 3,
    systems: entries(systems).map(([name, v]) => ({ name, entry: cleanUrl(v.url) }))
  };
}
function prop(d, k, required2 = false) {
  const v = d[k] ?? "";
  requireValid(typeof v === "string" && v.length <= 500 && !/[\x00-\x1f]/.test(v), "field_format");
  requireValid(v.trim() || !required2, "field_required");
  return v.trim();
}
function number3(d, k) {
  const v = String(d[k]);
  requireValid(/^\d+$/.test(v) && +v > 0 && +v <= 999, "field_range");
  return +v;
}
var csv = (s) => [
  ...new Set(
    s.split(/[,，]/).map((v) => v.trim()).filter(Boolean)
  )
];
function url(v) {
  requireValid(cleanUrl(v), "site_url");
  return v;
}
function keyOf(d, rows, create) {
  const key6 = prop(d, "key", true);
  requireValid(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,89}$/.test(key6), "key_format");
  requireValid(Object.hasOwn(rows, key6) !== create, "key_conflict");
  return key6;
}
function editProject(cfg, { meta: meta2 }, d, create) {
  const rows = cfg.projects.projects ??= {}, key6 = keyOf(d, rows, create), env = prop(d, "env", true);
  const target = cfg.environments.environments?.[env];
  requireValid(target && (!target.projects?.length || target.projects.includes(key6)), "project_environment");
  const [branch, mine, remote] = ["branch", "mine", "remote"].map((k) => prop(d, k, true));
  requireValid(branch !== mine, "branch_conflict");
  for (const b of [branch, mine, remote])
    requireValid(!/(^[-./]|[ /]$|[~^:?*\[\\\s]|\/\/|\.\.|@{|\.lock$)/.test(b), "branch_format");
  const repo = prop(d, "repo", true), name = prop(d, "name", true), aliases = csv(prop(d, "aliases")), pool = prop(d, "pool");
  requireValid(isAbsolute5(repo), "repository_path");
  const norm = (s) => fold(s.replaceAll("\\", "/").replace(/\/+$/, "").replace(/\s+/g, ""));
  const used = new Set([key6, name, repo, ...aliases].map(norm));
  for (const [id, v] of entries(rows))
    if (id !== key6)
      requireValid(![id, v.name, v.root, ...v.aliases || []].some((s) => used.has(norm(s))), "project_duplicate");
  requireValid(!pool || Object.hasOwn(cfg["account-pools"].pools || {}, pool), "pool_missing");
  const review = prop(d, "codeReview") || rows[key6]?.codeReview || "risk";
  requireValid(["off", "risk", "all"].includes(review), "review_policy");
  rows[key6] = {
    ...create ? {
      temporaryBranchPrefix: "podweft",
      protected: [],
      autoCommit: false,
      autoCleanup: false,
      autoPush: false,
      autoMergeToIntegration: false,
      publication: "explicit-authorization"
    } : rows[key6],
    name,
    root: repo,
    ...review !== "risk" || rows[key6]?.codeReview ? { codeReview: review } : {},
    personalBranch: mine,
    integrationBranch: branch,
    environment: env,
    remote,
    aliases
  };
  (meta2.bindings ??= {})[key6] = pool;
}
function jobPath(s) {
  const path2 = s.startsWith("/job/") ? s.replace(/\/+$/, "") + "/" : s.replace(/^\/+|\/+$/g, "").split("/").map((v) => "/job/" + v).join("") + "/";
  requireValid(
    /^(?:\/job\/[A-Za-z0-9_.-]+)+\/$/.test(path2) && !path2.split("/").some((v) => v === "." || v === ".."),
    "jenkins_job"
  );
  return path2;
}
var systemKeys = {
  jenkins: ["front", "back", "branchParameter"],
  k8s: ["ns", "deployFront", "deployBack", "workspace", "cluster", "kproject"],
  nacos: ["group", "space", "dataIds"]
};
function editEnvironment(cfg, d, create) {
  const doc = cfg.environments, rows = doc.environments ??= {}, systems = doc.systems ??= {}, key6 = keyOf(d, rows, create);
  if (create) rows[key6] = { mode: "single" };
  const row = rows[key6], old = envView(key6, row, systems);
  const get2 = (k) => prop(d, k);
  const entry = url(prop(d, "entry", true)), services = csv(get2("services")), projects = csv(get2("projects"));
  if (!services.length) {
    const u = new URL(entry);
    services.push(u.hostname + "/" + (u.port || (u.protocol === "https:" ? 443 : 80)));
  }
  requireValid(
    services.every((s) => /^[^/\s]+\/[1-9]\d{0,4}$/.test(s) && Number(s.split("/")[1]) <= 65535),
    "service_format"
  );
  requireValid(
    projects.every((s) => /^[a-zA-Z0-9_.-]+$/.test(s)),
    "project_id"
  );
  requireValid(
    !projects.length || entries(cfg.projects.projects).every(([k, v]) => v.environment !== key6 || projects.includes(k)),
    "environment_default"
  );
  Object.assign(row, { entry, services });
  if (projects.length || row.projects) row.projects = projects;
  for (const k of ["nginx", "fallback", "note"]) {
    const value = get2(k);
    if (k === "fallback") {
      if (value) url(value);
      else if (!old[k]) continue;
    }
    if (value || k in row) row[k] = value;
  }
  for (const [kind, keys] of Object.entries(systemKeys)) {
    const value = get2(kind), spec = row.systems?.[kind] || {};
    if (!value) {
      requireValid(!any(spec), "endpoint_in_use");
      requireValid(!keys.some(get2), "endpoint_required");
      continue;
    }
    url(value);
    if (value !== old[kind] || kind === "k8s" && ["cluster", "workspace"].some((k) => get2(k) !== old[k])) {
      let ref2 = "podweft-" + key6 + "-" + kind;
      requireValid(!Object.hasOwn(systems, ref2) || spec.site === ref2, "system_conflict");
      if (entries(rows).some(([k, v]) => k !== key6 && v.systems?.[kind]?.site === ref2))
        ref2 += "-" + uid().slice(0, 10);
      const site = { ...systems[spec.site], url: value }, host = canonical(new URL(value).origin);
      if (value !== old[kind]) {
        delete site.poolRef;
        if (Object.hasOwn(cfg["account-pools"].pools || {}, host)) site.poolRef = host;
      }
      if (kind !== "nacos") Object.assign(site, { access: "read-only", mutation: "ask-each-time" });
      if (kind === "k8s") Object.assign(site, { cluster: get2("cluster"), workspace: get2("workspace") });
      systems[ref2] = site;
      spec.site = ref2;
    }
    const fields = kind === "jenkins" ? ["front", "back"] : kind === "k8s" ? ["deployFront", "deployBack"] : [];
    fields.forEach((f, i) => {
      if (get2(f) === old[f]) return;
      const group = kind === "jenkins" ? "jobs" : "workloads", key7 = i ? "backend" : "frontend";
      if (get2(f)) (spec[group] ??= {})[key7] = kind === "jenkins" ? jobPath(get2(f)) : get2(f);
      else if (spec[group]) delete spec[group][key7];
    });
    for (const k of keys) {
      if (fields.includes(k) || ["workspace", "cluster"].includes(k) || get2(k) === old[k]) continue;
      const name = { space: "namespace", ns: "namespace", kproject: "project" }[k] || k;
      spec[name] = k === "dataIds" ? csv(get2(k)) : get2(k);
    }
    ;
    (row.systems ??= {})[kind] = spec;
  }
}
function editPool(cfg, { tickets, held, meta: meta2 }, d, create) {
  const doc = cfg["account-pools"], pools = doc.pools ??= {}, id = prop(d, "key", true), domain = prop(d, "domain", true);
  let key6 = canonical(id);
  requireValid(key6.includes("://"), "site_required");
  requireValid(part.test(domain), "domain_format");
  if (doc.authDomain && doc.authDomain !== domain) {
    requireValid(d.confirmDomain === true, "domain_confirm");
    requireValid(!any(held) && !busy(tickets).size && !tickets.some((t) => any(t.accountWait)), "domain_busy");
  }
  requireValid(!Object.keys(pools).some((s) => !s.includes("://") && s.split("/")[0] === domain), "domain_legacy");
  doc.authDomain = domain;
  if (create) {
    requireValid(!Object.keys(pools).some((k) => canonical(k) === key6), "pool_duplicate");
    pools[key6] = [];
  } else {
    requireValid(Object.hasOwn(pools, id), "site_changed");
    key6 = id;
  }
  ;
  (meta2.pools ??= {})[key6] = {
    name: prop(d, "name", true),
    browsers: number3(d, "browsers"),
    idle: number3(d, "idle")
  };
  (cfg.projects.policy ??= {}).maxExecutors = number3(d, "workers");
}
function accountState(db, key6, d, { tickets, held }, shared) {
  const record3 = held[key6];
  let enable = d.on;
  if (record3 && record3.reason !== disabled) {
    requireValid(["keep", "available", "disabled"].includes(d.review), "account_review");
    if (d.review === "keep") return;
    requireValid(!busy(tickets).has(key6), "account_busy");
    enable = d.review === "available";
  } else {
    requireValid(!d.review, "account_changed");
    requireValid(typeof enable === "boolean", "account_enable");
    if (enable === !record3) return;
  }
  requireValid(shared <= 1 || d.confirmDomain === true, "account_shared");
  if (record3) {
    requireValid(record3.event, "logout_missing");
    requireValid(
      db.run(
        "DELETE FROM config WHERE name=? AND json_extract(data,'$.event')=?",
        "hold:" + key6,
        record3.event
      ).changes === 1,
      "review_changed"
    );
  }
  if (!enable) db.put("hold:" + key6, { reason: disabled, event: uid(), item: null });
}
function editAccount(db, cfg, state2, d, create) {
  const { meta: meta2, tickets, held } = state2, doc = cfg["account-pools"], domain = doc.authDomain, pools = doc.pools || {};
  const target = prop(d, "pool", true), user = prop(d, "login", true), notes = meta2.notes ??= {};
  requireValid(Object.hasOwn(pools, target), "pool_select");
  const original = create ? "" : prop(d, "key", true);
  if (!target.includes("://")) {
    requireValid(
      !create && pools[target].includes(user) && original === slot(target, user) && !d.password,
      "legacy_pool"
    );
    const prefix = target.split("/")[0];
    notes[original] = prop(d, "alias");
    return accountState(
      db,
      "account:" + prefix + "/" + user,
      d,
      state2,
      entries(pools).filter(([k, v]) => k.split("/")[0] === prefix && v.includes(user)).length
    );
  }
  requireValid(domain, "pool_required");
  requireValid(!/[\/\s]/.test(user), "username_format");
  const used = busy(tickets), alias = identity(domain, user);
  let source = "", pos = -1, oldKey = "", oldPass = "";
  if (!create) {
    for (const [site, items2] of entries(pools)) {
      if (!site.includes("://")) continue;
      const i = items2.findIndex((pair2) => slot(site, pair2.split("/")[0]) === original);
      if (i === -1) continue;
      source = site;
      pos = i;
      const pair = items2[i];
      oldKey = identity(domain, pair.split("/")[0]);
      oldPass = pair.slice(pair.indexOf("/") + 1);
    }
    requireValid(source, "account_missing");
    if (source !== target || pools[source][pos].split("/")[0] !== user) {
      requireValid(!used.has(oldKey), "identity_busy");
      requireValid(!held[oldKey] || held[oldKey].reason === disabled, "identity_review");
      requireValid(d.password, "password_required");
    }
  }
  requireValid(
    alias === oldKey || !used.has(alias) && (!held[alias] || held[alias].reason === disabled),
    "target_busy"
  );
  requireValid(
    !pools[target].some(
      (x, i) => fold(x.split("/")[0]) === fold(user) && (source !== target || pos !== i)
    ),
    "username_duplicate"
  );
  const pass = d.password || oldPass;
  requireValid(
    typeof pass === "string" && pass && pass.length <= 2048 && !/[\x00-\x1f]/.test(pass),
    "password_invalid"
  );
  requireValid(typeof d.on === "boolean", "account_enable");
  if (source) {
    pools[source].splice(pos, 1);
    delete notes[original];
  }
  pools[target].splice(source === target ? pos : pools[target].length, 0, user + "/" + pass);
  notes[slot(target, user)] = prop(d, "alias");
  const ids = [...inventory2(doc).values()];
  if (oldKey && oldKey !== alias && held[oldKey] && !ids.some((v) => v.includes(oldKey)))
    db.run("DELETE FROM config WHERE name=?", "hold:" + oldKey);
  accountState(db, alias, d, state2, ids.filter((v) => v.includes(alias)).length);
}
function saveResources(p, request, write = writeFileAtomic) {
  requireValid(request.confirmed === true, "save_confirm");
  requireValid(existsSync12(p.db), "ledger_required");
  const rollback = [];
  try {
    return withDb(
      p.db,
      (db) => {
        const state2 = resources(db), raw = bytes(p), cfg = config2(raw), original = structuredClone(cfg);
        requireValid(request.rev === revision(raw, state2), "config_stale");
        const { fields: d, create, kind } = request;
        requireValid(
          d && typeof d === "object" && !Array.isArray(d) && typeof create === "boolean",
          "operation_input"
        );
        const before = kind === "account" && state2.tickets.some((t) => any(t.accountWait)) ? available(db, cfg, state2) : null;
        if (kind === "project") editProject(cfg, state2, d, create);
        else if (kind === "env") editEnvironment(cfg, d, create);
        else if (kind === "pool") editPool(cfg, state2, d, create);
        else if (kind === "account") editAccount(db, cfg, state2, d, create);
        else throw new Invalid("operation_unsupported");
        const changed = names2.filter((k) => !isDeepStrictEqual2(cfg[k], original[k]));
        for (const t of state2.tickets) {
          if (["done", "canceled"].includes(t.stage)) continue;
          const id = t.projectId;
          requireValid(
            !changed.includes("projects") || isDeepStrictEqual2(original.projects.projects?.[id], cfg.projects.projects?.[id]),
            "project_busy",
            t.item
          );
          requireValid(
            !changed.includes("environments") || !(t.environment === d.key || t.opsRunning || t.opsGrant || t.opsApproval),
            "environment_busy",
            t.item
          );
        }
        if (["account", "pool"].includes(kind)) inventory2(cfg["account-pools"]);
        state2.meta.generation = uid();
        db.put("podweft:resources", state2.meta);
        requireValid(isDeepStrictEqual2(bytes(p), raw), "file_changed");
        for (const k of changed) {
          const content = Buffer.from(JSON.stringify(cfg[k], null, 2) + "\n"), file2 = join15(p.base, k + ".json"), prior = raw[k];
          write(file2, content);
          rollback.push(() => {
            if (readFileSync7(file2).equals(content)) {
              if (prior === null) unlinkSync3(file2);
              else writeFileAtomic(file2, prior);
            }
          });
        }
        if (before) notifications(db, before, available(db, cfg, resources(db)));
        return { saved: true };
      },
      "write"
    );
  } catch (e) {
    for (const restore of rollback.reverse()) restore();
    throw e;
  }
}

// engine/native.ts
import { existsSync as existsSync13, readFileSync as readFileSync8, realpathSync as realpathSync5, lstatSync as lstatSync4 } from "node:fs";
import { join as join16, resolve as resolve5, relative as relative6, isAbsolute as isAbsolute6 } from "node:path";
import { execFileSync } from "node:child_process";
function baseline(cfg, t) {
  if (!t.projectId || !t.workspace?.path || !t.workspace.head) return false;
  const project2 = cfg.projects.projects?.[t.projectId], env = t.environment || project2?.environment;
  const runtime = env && cfg.environments.environments?.[env], defaults = cfg.environments.environments?.[project2?.environment];
  if (!project2 || defaults?.mode !== "single" || runtime?.mode !== "single" || project2.personalBranch === project2.integrationBranch)
    return false;
  if (t.environment && (!runtime.services?.length || (env !== project2.environment || runtime.projects?.length) && !runtime.projects?.includes(t.projectId)))
    return false;
  if (t.policyHash !== digest2(canonicalJson({ ...project2, id: t.projectId, environment: env, runtime })))
    return false;
  const w = t.workspace, root2 = realpathSync5.native(project2.root);
  if (root2 !== realpathSync5.native(t.workspace.path) || !w.branch || !/^[a-f0-9]{40,64}$/.test(t.workspace.head))
    return false;
  const git2 = (...args) => execFileSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args], {
    cwd: root2,
    windowsHide: true,
    encoding: "utf8",
    timeout: 4500,
    stdio: ["ignore", "pipe", "pipe"]
  });
  const rev = (...args) => git2("rev-parse", ...args).trim();
  if (realpathSync5.native(rev("--show-toplevel")) !== root2 || realpathSync5.native(rev("--path-format=absolute", "--git-common-dir")) !== realpathSync5.native(join16(root2, ".git")))
    return false;
  if (git2("branch", "--show-current").trim() !== w.branch || git2("check-ref-format", "--branch", w.branch).trim() !== w.branch)
    return false;
  for (const marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"])
    if (existsSync13(rev("--path-format=absolute", "--git-path", marker))) return false;
  if (rev("HEAD") !== w.head || git2("diff", "--cached", "--name-only")) return false;
  const changed = new Set(
    (git2("diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", t.workspace.head, "--") + git2("ls-files", "--others", "--exclude-standard", "-z")).split("\0").filter(Boolean)
  );
  const old = w.preserved || {};
  if (changed.size !== Object.keys(old).length) return false;
  for (const key6 of changed) {
    if (!Object.hasOwn(old, key6)) return false;
    const path2 = resolve5(root2, key6), st = lstatSync4(path2, { throwIfNoEntry: false });
    if (!st) {
      if (old[key6] !== null) return false;
      continue;
    }
    if (!st.isFile() || st.isSymbolicLink()) return false;
    const rel = relative6(root2, realpathSync5.native(path2));
    if (isAbsolute6(rel) || rel.startsWith("..") || digest2(readFileSync8(path2)) !== old[key6]) return false;
  }
  return true;
}
function sync(p) {
  const cache = p.cache;
  const expected = existsSync13(cardPath(cache)) ? withDb(p.db, (db) => candidates(db, cache, db.tickets())) : [];
  if (!expected.length) return { released: [], held: [], wake: [] };
  return withDb(
    p.db,
    (db) => {
      const cfg = config2(bytes(p));
      const state2 = resources(db);
      const before = available(db, cfg, state2);
      const result2 = reconcile(db, cache, expected, state2.tickets, {
        safe(t) {
          try {
            return releasable(cache, t) && baseline(cfg, t);
          } catch {
            return false;
          }
        },
        importCard(card, item2) {
          const { number: nativeNumber2, title: title2, status: status2, chat, updatedAt } = card;
          const data = {
            item: item2,
            nativeNumber: nativeNumber2,
            nativeOwner: card.owner.botId,
            title: title2,
            status: status2,
            chat: chat.id,
            updated: iso(updatedAt)
          };
          db.run(
            "INSERT INTO native(id,data,version) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version",
            item2,
            JSON.stringify(data),
            card.version
          );
        },
        encode: (data) => encodeLedger(data, { escapeUnicode: false }),
        now: iso
      });
      if (result2.released.length) result2.wake = notifications(db, before, available(db, cfg, resources(db)));
      return result2;
    },
    "write"
  );
}
async function notify2(p, target, cli) {
  const chat = target.coordinatorChat;
  if (!valid2(chat)) return "unavailable";
  const manager = withDb(p.db, (db) => botName(address(db, target.item), LEAD));
  const listing = await cli("bot", "chats", "--bot", manager, "--environment", "local");
  if (!activeChild(listing, chat, manager)) return "unavailable";
  const claim2 = withDb(
    p.db,
    (db) => {
      const state2 = resources(db);
      return claimWake(db, p.cache, target, state2.tickets, available(db, config2(bytes(p)), state2));
    },
    "write"
  );
  if (claim2.error) return claim2.error;
  const out = await cli(
    "agent",
    "send",
    "orca_session_id:" + chat,
    "--text",
    claim2.text,
    "--environment",
    "local"
  );
  const request = accepted(out, chat);
  if (!request) return "verify";
  withDb(p.db, (db) => markSent(db, claim2.id, request), "write");
  return "sent";
}
async function nativeEvent(p, cli) {
  if (!existsSync13(join16(p.base, "manual-workspace-events.enabled")) || !existsSync13(p.db))
    return { enabled: false };
  const { released, held, wake } = sync(p);
  const notified = [];
  for (const target of wake) if (target.step === "workspace") notified.push(await notify2(p, target, cli));
  return { released, held, notified };
}

// worker.ts
var checkItem = (item2) => {
  if (!Number.isSafeInteger(item2) || item2 <= 0) throw Error("invalid item");
  return item2;
};
async function boardKey(run) {
  const plugins = (await run("plugin", "list")).plugins;
  const matches3 = plugins.filter(
    (p) => p.pluginKey?.endsWith(".podweft") && p.commands?.some((c) => c.id === "podweft.open") && p.panels?.some((v) => v.id === "podweft")
  );
  const running = matches3.filter((p) => p.status === "running");
  const candidates2 = running.length ? running : matches3;
  if (candidates2.length !== 1) throw Error("请在 Orca 插件设置中仅启用一份 Podweft");
  return candidates2[0].pluginKey;
}
async function showBoard(run, panels, key6) {
  const result2 = await run("plugin", "open", key6, "--panel", "podweft");
  if (result2?.opened === false) throw Error("无法打开 Podweft 右侧面板");
  await panels.post("pw.showBoard", {});
  return { opened: true };
}
var dispose;
function activate(orca) {
  return start(orca, { ...locations(homedir4()), cache: orcaProfile() }, createOrcaCli());
}
function start(orca, paths, run) {
  dispose?.();
  const home = paths.home;
  let timer, statusTimer, subscription, itemTimer, watcher, itemWatcher;
  let initial;
  const dispatchTimers = /* @__PURE__ */ new Map();
  let stopped = false;
  dispose = () => {
    stopped = true;
    for (const entry of dispatchTimers.values()) clearTimeout(entry.timer);
    dispatchTimers.clear();
    clearTimeout(initial);
    clearTimeout(statusTimer);
    clearTimeout(timer);
    clearTimeout(itemTimer);
    watcher?.close();
    itemWatcher?.close();
    subscription?.dispose();
  };
  function available2() {
    return !existsSync14(paths.db) || withDb(paths.db, (db) => !db.tickets().some((t) => any(t.jobs)));
  }
  function freeze() {
    try {
      snapshot2(paths);
    } catch {
      orca.log("用量快照暂不可用");
    }
  }
  let queue = Promise.resolve();
  let pendingBots = null, botCache = null, checkedAt = 0;
  function serial(work) {
    const result2 = queue.then(work);
    queue = result2.catch(() => {
    });
    return result2;
  }
  const skillRoot2 = fileURLToPath2(new URL("./skills/rd-orchestrator/", import.meta.url));
  const scheduler = schedulerSync(paths, skillRoot2, orca.storage, void 0, () => stopped);
  const syncChanged = () => notify3("pw.schedulerChanged", {});
  async function resumeSync() {
    if (await scheduler.resume()) void syncChanged();
  }
  const syncError = () => orca.log("请在能力中心核对待同步的调度器版本。");
  const restored = serial(async () => {
    await scheduler.restore();
    await resumeSync();
  }).catch(syncError);
  const api = library(
    home,
    orca.storage,
    () => scheduler.recordInstall().catch(() => orca.log("调度器已安装，版本记录未保存"))
  );
  const handle = (key7, fn) => orca.panels.handle("pw." + key7, (raw) => {
    let payload2;
    try {
      payload2 = decodeRequest(key7, raw);
    } catch (err) {
      if (key7 === "roleDuty" || key7 === "mount") return { conflict: true };
      if (key7 === "recovery") return { status: "changed" };
      if (key7 === "workflow") return { ...workflowSettings(paths.db), ...configFailure("workflow_stale") };
      throw err;
    }
    return fn(payload2);
  });
  const notify3 = (event, data) => Promise.resolve(orca.panels.post(event, data)).catch(() => {
  });
  const reads = /* @__PURE__ */ new Map();
  function cached2(key7, force, request) {
    const old = reads.get(key7);
    if (!force && old && (!old.ready || Date.now() - old.time < 15e3)) return old.pending;
    const cell = { time: Date.now(), ready: false, pending: Promise.resolve(null) };
    cell.pending = request().then(
      (value) => {
        cell.ready = true;
        return value;
      },
      (err) => {
        if (reads.get(key7) === cell) reads.delete(key7);
        throw err;
      }
    );
    reads.set(key7, cell);
    if (reads.size > 15) reads.delete(reads.keys().next().value);
    return cell.pending;
  }
  function watchDispatch(item2, deadline) {
    const old = dispatchTimers.get(item2);
    if (stopped || old?.deadline === deadline) return;
    if (old) {
      clearTimeout(old.timer);
      dispatchTimers.delete(item2);
    }
    if (deadline === void 0) return;
    const timer2 = setTimeout(
      () => {
        if (stopped || dispatchTimers.get(item2)?.timer !== timer2) return;
        dispatchTimers.delete(item2);
        for (const key7 of reads.keys()) if (key7 === "list" || key7.startsWith("list:")) reads.delete(key7);
        void readRun(item2, true).catch(() => orca.log("派工状态暂时无法读取，请刷新后核对原事项。")).finally(() => {
          if (!stopped) void notify3("pw.changed", {});
        });
      },
      Math.max(0, deadline - Date.now())
    );
    dispatchTimers.set(item2, { deadline, timer: timer2 });
  }
  function readRun(item2, force) {
    return cached2(
      "run:" + checkItem(item2),
      force,
      async () => readCards(paths, "run", item2, void 0, watchDispatch)
    );
  }
  handle("setupPreview", ({ team: team2 }) => onboarding(paths, orca.storage, run, skillRoot2, team2));
  handle(
    "firstTask",
    (input) => serial(async () => {
      const result2 = await firstTask(paths, orca.storage, run, input, skillRoot2);
      for (const key7 of reads.keys()) if (key7 === "list" || key7.startsWith("list:")) reads.delete(key7);
      notify3("pw.changed", {});
      return result2;
    })
  );
  handle(
    "reviewerOffer",
    (input) => serial(async () => ({
      result: await requestReviewer(run, orca.storage, await orca.storage.get("configuration"), input)
    }))
  );
  handle("setupOffer", (input) => serial(() => propose(run, orca.storage, input)));
  handle(
    "setupSkills",
    (input) => serial(async () => {
      const saved = await orca.storage.get("configuration");
      if (!saved || saved.version !== input.version || input.confirmed !== true)
        throw Error("refresh required");
      if (!available2()) return { busy: true };
      const [{ bots }, dirs] = await Promise.all([run("bot", "list"), mounts(home)]);
      const selected = saved.settings.teams[input.team];
      const lib = await teamLibrary(paths, orca.storage, selected);
      const result2 = await installSkills({
        guideFor: (id) => lib.isGuide(id) ? async (bot) => {
          const draft = await lib.read(id, false);
          if ("conflict" in await lib.apply(id, draft.rev, true, bot))
            throw Error("review team guide");
        } : void 0,
        sharedAllowed: async (bot, id) => {
          if (otherOwners(paths, saved.settings, selected, bot).length) return false;
          const draft = await lib.read(id, false);
          return !draft.custom && !draft.extra;
        },
        team: saved.settings.templates[input.team],
        bots: bots.map((b) => ({ ...b, skills: dirs.find((d) => d.id === b.id)?.skills || [] })),
        api,
        mount: (payload2) => setMount(home, payload2),
        confirmed: true
      });
      reads.delete("directory");
      botCache = null;
      return result2;
    })
  );
  handle(
    "initialize",
    () => serial(async () => {
      const result2 = initialize(paths);
      watchLedger();
      reads.clear();
      return result2;
    })
  );
  handle(
    "list",
    (input) => cached2(input.selected ? "list:" + input.selected : "list", !!input.force, async () => {
      let list;
      try {
        list = readCards(paths, "list", void 0, void 0, watchDispatch);
      } catch {
        const schema = checkDatabase(paths.db, "state");
        if (schema.status === "incompatible" || schema.status === "limited") return { cards: [], schema };
        throw Error("本机台账读取失败，请保留原文件，在安装检查中核对权限、格式和记录。");
      }
      if (input.selected && list && "cards" in list && list.cards) {
        const cards = list.cards.filter((card) => "team" in card && card.team === input.selected);
        return { ...list, cards, first: firstProgress(paths, input.selected) };
      }
      const first = firstProgress(paths, input.selected);
      return first ? { ...list, first } : list;
    })
  );
  const scopedCard = (card, team2) => team2 && (!card || typeof card !== "object" || !("team" in card) || card.team !== team2) ? null : card;
  handle("run", async ({ item: item2, force, selected }) => scopedCard(await readRun(item2, !!force), selected));
  handle(
    "detail",
    ({ item: item2, selected }) => scopedCard(readCards(paths, "detail", checkItem(item2), void 0, watchDispatch), selected)
  );
  handle(
    "recovery",
    (input) => serial(async () => {
      checkItem(input?.item);
      const result2 = await recoverHandoff(paths, input, run);
      reads.clear();
      if (result2.status === "verified") await notify3("pw.changed", {});
      return result2;
    })
  );
  handle("resources", () => {
    try {
      return resourceView(paths);
    } catch (e) {
      return e instanceof Invalid ? configFailure(e.code, e.item) : configFailure("config_read");
    }
  });
  handle(
    "resource-save",
    (payload2) => serial(async () => {
      let reply;
      try {
        reply = saveResources(paths, payload2);
      } catch (e) {
        return e instanceof Invalid ? configFailure(e.code, e.item) : configFailure("config_write");
      }
      if (reply.saved) notify3("pw.resourcesChanged", {});
      return reply;
    })
  );
  handle(
    "directory",
    () => cached2("directory", false, async () => {
      const rows = await mounts(home);
      if (!rows.length) throw Error("无法读取本机岗位目录");
      return rows.map((r) => ({ ...r, known: true }));
    })
  );
  handle("shared", () => mounts(home).then((rows) => rows.map(({ name, shared }) => ({ name, shared }))));
  handle("bots", async (payload2) => {
    if (!payload2?.refresh && botCache && Date.now() - checkedAt < 15e3) return botCache;
    if (pendingBots) return pendingBots;
    pendingBots = (async () => {
      const [available3, bots] = await Promise.all([run("bot", "list"), mounts(home)]);
      botCache = available3.bots.map(({ id, name, paused }) => {
        const mapped = bots.find((b) => b.id === id && b.name === name);
        return {
          id,
          name,
          paused,
          known: !!mapped,
          skills: mapped?.skills || [],
          shared: mapped?.shared || [],
          ...mapped?.privateSkills ? { privateSkills: mapped.privateSkills } : {}
        };
      });
      checkedAt = Date.now();
      return botCache;
    })().finally(() => {
      pendingBots = null;
    });
    return pendingBots;
  });
  handle("diagnostics", async () => {
    await restored;
    if (scheduler.status()?.state === "waiting") {
      watchLedger();
      await serial(resumeSync).catch(syncError);
    }
    const data = await diagnostics(home, skillRoot2, orca.storage);
    const pending2 = scheduler.status();
    return pending2 ? { ...data, pending: pending2 } : data;
  });
  handle("schedulerPreview", () => scheduler.preview());
  handle("schedulerReviewEntry", ({ rev }) => scheduler.reviewEntry(rev));
  handle("schedulerFile", (input) => scheduler.inspect(input));
  handle("schedulerReset", (input) => serial(() => scheduler.resetFile(input)));
  handle(
    "schedulerApply",
    (input) => serial(async () => {
      const result2 = await scheduler.apply(input);
      if (result2 === "queued") {
        watchLedger();
        await resumeSync();
      }
      return result2;
    })
  );
  handle("schedulerCancel", ({ id }) => serial(() => scheduler.cancel(id)));
  const scoped = (selected) => teamLibrary(paths, orca.storage, selected);
  handle(
    "createSkill",
    ({ id, selected, description }) => serial(async () => (await scoped(selected)).create(id, description))
  );
  handle("catalog", async ({ selected }) => {
    const lib = selected ? await scoped(selected) : null;
    const mounted = await lib?.mountedIds();
    return Promise.all(
      (lib?.ids ?? Object.keys(catalog)).map(async (id) => {
        const name = lib?.isGuide(id) && id === "rd-orchestrator" ? "团队调度" : Object.hasOwn(catalog, id) ? catalog[id] : id;
        try {
          const value = lib ? await lib.read(id, false) : await api.read(id);
          return {
            id,
            name,
            custom: value.custom,
            ..."tags" in value ? {
              tags: value.tags,
              extra: value.extra,
              guide: value.guide,
              retained: value.retained || !!mounted?.has(id)
            } : {},
            local: value.local === null ? "缺失" : value.text === value.local ? "一致" : "有差异"
          };
        } catch {
          return { id, name, local: "待核实", retained: true, guide: !!lib?.isGuide(id) };
        }
      })
    );
  });
  handle("read", async ({ id, selected }) => selected ? (await scoped(selected)).read(id) : api.read(id));
  handle(
    "update",
    (payload2) => serial(
      async () => payload2.selected ? (await scoped(payload2.selected)).update(payload2) : (await orca.storage.get("configuration"))?.settings?.teams?.length > 1 ? { conflict: true } : api.update(payload2)
    )
  );
  handle(
    "apply",
    (payload2) => serial(async () => {
      if (payload2.id === "rd-orchestrator" ? scheduler.occupied() : !available2()) return { busy: true };
      if (!payload2.selected && payload2.id === "rd-orchestrator" && payload2.missingOnly) {
        const skill2 = await api.read(payload2.id);
        if (scheduler.status() || skill2.local !== null || skill2.custom) return { conflict: true };
        return api.apply(payload2);
      }
      if (payload2.selected) {
        const lib = await scoped(payload2.selected);
        const result2 = await lib.apply(payload2.id, payload2.rev);
        botCache = null;
        reads.delete("directory");
        return result2;
      }
      if ((await orca.storage.get("configuration"))?.settings?.teams?.length > 1) return { conflict: true };
      return api.apply(payload2);
    })
  );
  handle(
    "mount",
    (payload2) => serial(async () => {
      const saved = await orca.storage.get("configuration");
      const team2 = saved?.settings?.templates?.[payload2.team];
      const roles = team2?.roles ?? team2?.owners?.map((bot, i) => ({
        id: "r" + i,
        bot,
        on: team2.enabled[i],
        skills: team2.skills[i]
      }));
      const role3 = roles?.find((r) => r.id === payload2.role);
      if (!role3 || saved.version !== payload2.version || !role3.on || !role3.bot || role3.bot !== payload2.botId || role3.skills.includes(payload2.id) !== payload2.attach || roles.some((r) => r.on && r.bot === role3.bot && r.skills.includes(payload2.id)) !== payload2.attach)
        return { conflict: true };
      if (!available2()) return { busy: true };
      const native = await run("bot", "list");
      if (!native.bots.some((b) => b.id === payload2.botId && !b.paused)) throw Error("unknown bot");
      const selected = saved.settings.teams[payload2.team];
      if (otherOwners(paths, saved.settings, selected, payload2.botId).length) return { conflict: true };
      const lib = await scoped(selected);
      const item2 = await lib.read(payload2.id);
      if (payload2.attach && (item2.custom || item2.extra || item2.guide)) return { conflict: true };
      const result2 = !payload2.attach && await lib.detach(payload2.botId, payload2.id) ? { changed: true } : await setMount(home, payload2);
      botCache = null;
      reads.delete("directory");
      return result2;
    })
  );
  handle("language", async (input) => {
    if (input.language) await orca.storage.set("language", input.language);
    return { language: await orca.storage.get("language") === "en" ? "en" : "zh" };
  });
  handle("pushPlan", ({ item: item2 }) => previewPush(paths.db, checkItem(item2)));
  handle(
    "pushConsent",
    ({ item: item2, digest: digest4, confirmed: confirmed2, revoke }) => serial(async () => {
      const out = revoke === true ? revokePush(paths.db, checkItem(item2), digest4) : authorizePush(paths.db, checkItem(item2), digest4, confirmed2);
      reads.clear();
      notify3("pw.changed", {});
      return out;
    })
  );
  handle("teamSettings", async ({ name }) => teamSettings(paths.db, name));
  handle(
    "publishScope",
    (input) => serial(async () => {
      const saved = await orca.storage.get("configuration");
      const team2 = saved?.settings?.teams?.[input.team];
      if (team2) {
        const roles = saved.settings.templates[input.team].roles ?? [];
        for (const row of await mounts(home)) {
          if (roles.some((r) => r.on && r.bot === row.id) && Object.values(row.privateSkills ?? {}).some((id) => id !== teamKey(saved.settings, team2)))
            return { revision: input.revision, error: "conflict" };
        }
      }
      return publishTeam(paths.db, saved, input, (await run("bot", "list")).bots ?? []);
    })
  );
  handle(
    "teamAuthority",
    (input) => serial(
      async () => teamAuthority(
        paths.db,
        await orca.storage.get("configuration"),
        "team" in input ? input : void 0,
        "selected" in input ? input.selected : void 0
      )
    )
  );
  handle(
    "ticketAuthority",
    (input) => serial(async () => {
      const reply = ticketAuthority(paths, input);
      if (!("error" in reply)) {
        reads.clear();
        notify3("pw.changed", {});
      }
      return reply;
    })
  );
  handle(
    "workflow",
    (input) => serial(async () => {
      const saved = await orca.storage.get("configuration");
      return workflowSettings(
        paths.db,
        saved,
        "team" in input ? input : void 0,
        "selected" in input ? input.selected : void 0
      );
    })
  );
  handle("settings", async () => {
    const saved = structuredClone(await orca.storage.get("configuration"));
    if (saved?.settings)
      for (const [i, name] of saved.settings.teams.entries())
        saved.settings.templates[i].teamId ??= teamKey(saved.settings, name);
    return {
      profiles: { zh: roleProfiles("zh"), en: roleProfiles("en") },
      ...saved ?? { version: 0 },
      selected: await orca.storage.get("selectedTeam") ?? 0,
      all: await orca.storage.get("allTeams")
    };
  });
  handle(
    "roleDuty",
    (input) => serial(async () => {
      const saved = await orca.storage.get("configuration");
      const role3 = saved?.settings?.templates?.[input.team]?.roles?.find((r) => r.id === input.role);
      const writing = input.action === "apply";
      if ((saved?.version ?? 0) !== input.version || !input.botId || saved && role3?.bot !== input.botId || writing && !role3)
        return { conflict: true };
      const bots = (await run("bot", "list")).bots;
      const bot = bots.find((b) => b.id === input.botId);
      if (!bot) throw Error("unknown bot");
      if (writing && !available2()) return { busy: true };
      if (writing && otherOwners(paths, saved.settings, saved.settings.teams[input.team], input.botId).length)
        return { conflict: true };
      return syncDuty(home, bot, { ...input, duty: role3?.duty });
    })
  );
  handle("chooseTeam", async ({ index: index2, all }) => {
    await orca.storage.set("allTeams", !!all);
    await orca.storage.set("selectedTeam", index2);
    return { selected: index2 };
  });
  handle(
    "save",
    ({ version: version2, settings: settings3 }) => serial(async () => {
      const current2 = await orca.storage.get("configuration");
      if (version2 !== (current2?.version || 0)) return { conflict: true };
      if (settings3.teams.length !== settings3.templates.length) throw Error("invalid settings");
      const reason = newBindingIssue(settings3.templates, current2?.settings?.templates);
      if (reason) return { conflict: true, reason };
      if (!validateIds(settings3, current2?.settings)) return { conflict: true };
      const next = { version: version2 + 1, settings: settings3 };
      await orca.storage.set("configuration", next);
      return { version: next.version };
    })
  );
  handle("chat", async ({ item: item2, chat }) => {
    if (typeof chat !== "string" || !/^[a-f0-9-]{36}$/i.test(chat)) return { opened: false };
    return { opened: await openChat(paths, checkItem(item2), chat, run) };
  });
  let key6;
  const openBoard = async () => {
    key6 ??= await boardKey(run);
    return showBoard(run, orca.panels, key6);
  };
  handle("studio", openBoard);
  handle("teamView", async ({ section: section2 }) => {
    await orca.panels.post("pw.showTeam", { section: section2 });
    return { section: section2 };
  });
  orca.commands.register("podweft.open", async () => {
    await openBoard();
  });
  function watchLedger() {
    if (watcher) return;
    try {
      watcher = watch(join17(home, ".orca-rd"), { persistent: false }, (_, file2) => {
        if (!/^state\.sqlite(?:-wal|-journal)?$/.test(file2 || "")) return;
        reads.clear();
        clearTimeout(initial);
        if (timer) return;
        timer = setTimeout(() => {
          timer = void 0;
          reads.clear();
          notify3("pw.changed", {});
          freeze();
          if (scheduler.status()?.state === "waiting") void serial(resumeSync).catch(syncError);
        }, 650);
      });
      initial = setTimeout(freeze, 800);
      watcher.on("error", () => {
        watcher?.close();
        watcher = void 0;
      });
    } catch {
    }
  }
  watchLedger();
  try {
    if (!orca.grantedCapabilities || orca.grantedCapabilities.includes("agent:read"))
      subscription = orca.events?.on("agent.status.changed", (event) => {
        if (stopped || !["working", "waiting", "blocked", "done"].includes(event?.state)) return;
        if (!existsSync14(paths.db)) return;
        reads.clear();
        if (timer || itemTimer || statusTimer) return;
        statusTimer = setTimeout(() => {
          statusTimer = void 0;
          notify3("pw.changed", {});
        }, 650);
      });
  } catch {
  }
  let reconciling = false, changedAgain = false;
  async function reconcileNative() {
    if (stopped) return;
    if (reconciling) {
      changedAgain = true;
      return;
    }
    reconciling = true;
    try {
      do {
        changedAgain = false;
        try {
          const result2 = await nativeEvent(paths, run);
          if (stopped) return;
          if (result2.unavailable || result2.held?.length)
            orca.log("原生事项仍有占用或证据不足，保留工作区待核实。");
          if (result2.released?.length) {
            reads.clear();
            notify3("pw.changed", {});
          }
        } catch {
          if (!stopped) orca.log("原生事项核对或通知结果待确认。请在原负责人会话核实后再续办。");
        }
      } while (changedAgain && !stopped);
    } finally {
      reconciling = false;
    }
  }
  try {
    itemWatcher = watch(paths.cache, { persistent: false }, (_, file2) => {
      if (!/^bot-items\.sqlite(?:-wal|-journal)?$/.test(file2 || "")) return;
      reads.clear();
      if (itemTimer) return;
      itemTimer = setTimeout(() => {
        itemTimer = void 0;
        notify3("pw.changed", {});
        void reconcileNative();
      }, 650);
    });
    itemWatcher.on("error", () => itemWatcher?.close());
  } catch {
  }
}
function deactivate() {
  dispose?.();
  dispose = void 0;
}
export {
  boardKey,
  deactivate,
  activate as default,
  showBoard,
  start
};
