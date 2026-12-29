"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target3, all2) => {
  for (var name in all2)
    __defProp(target3, name, { get: all2[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key5 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key5) && key5 !== except)
        __defProp(to, key5, { get: () => from[key5], enumerable: !(desc = __getOwnPropDesc(from, key5)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target3) => (target3 = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target3, "default", { value: mod, enumerable: true }) : target3,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// scheduler/cli.ts
var cli_exports = {};
__export(cli_exports, {
  main: () => main2
});
module.exports = __toCommonJS(cli_exports);

// engine/codec.ts
function decodeLedger(raw) {
  return JSON.parse(raw, (_key, value, ctx) => {
    const literal2 = ctx?.source;
    return typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value) && literal2 && /^-?\d+$/.test(literal2) ? BigInt(literal2) : value;
  });
}
function encodeLedger(value, options5 = {}) {
  const encode3 = (v) => {
    if (v == null) return "null";
    if (typeof v === "bigint") return v.toString();
    if (Array.isArray(v) || v instanceof Set) return "[" + Array.from(v, encode3).join(", ") + "]";
    if (typeof v === "object") {
      if ("toJSON" in v && typeof v.toJSON === "function") return encode3(v.toJSON());
      const record8 = v;
      const keys = Object.keys(record8);
      if (options5.sort_keys) keys.sort();
      return "{" + keys.map((k) => encode3(k) + ": " + encode3(record8[k])).join(", ") + "}";
    }
    const encoded = JSON.stringify(v);
    return options5.ensure_ascii === false ? encoded : encoded.replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  };
  return encode3(value);
}

// engine/health.ts
function linked(t, job) {
  return [t.jobs, t.slotWait, t.checkStop, t.handoffs].some(
    (bag) => Object.values(bag ?? {}).some((child) => child.restartFor === job)
  );
}
function summarize(j) {
  const values3 = Object.values(j.receipt?.results ?? {});
  const count3 = (s) => values3.filter((row) => row?.status === s).length;
  return {
    passed: count3("PASS"),
    failed: count3("FAIL"),
    blocked: count3("BLOCKED"),
    untested: count3("UNTESTED")
  };
}
function decision(t) {
  if (t.stage !== "test") return;
  const pair = Object.entries(t.jobs ?? {}).find(([, job2]) => job2.receipt?.results);
  if (!pair) return;
  const [job, j] = pair;
  return {
    action: t.mode === "report" && Object.keys(t.jobs ?? {}).length === 1 && !summarize(j).untested ? "report" : "review",
    job,
    role: j.role,
    reason: "实测已登记，先核实原岗位已停止操作，再复核原回执",
    summary: summarize(j)
  };
}
function health(t) {
  const jobs = Object.entries(t.jobs ?? {});
  const rows2 = jobs.map(([id, j]) => {
    const role = j.role;
    if (!role) return;
    if (j.attention) return { role, code: "attention" };
    if (j.notice && (j.notice.kind === "results" ? j.receipt : !j.after))
      return { role, code: j.notice.state };
    if (j.receipt) return { role, code: "registered" };
    if (!j.ref && j.target) return { role, code: "unbound" };
    if (j.restartReady && !j.after && !linked(t, id))
      return { role, code: j.restartResult ? "unknown" : "restart" };
  }).filter((r) => !!r);
  if (!jobs.length && t.lastStep?.completed) rows2.push({ role: t.lastStep.role, code: "reviewed" });
  if (t.stage === "blocked") rows2.push({ role: "研发总负责人", code: "blocked" });
  return rows2;
}

// engine/store.ts
var import_node_sqlite = require("node:sqlite");
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
var entries = (v) => Object.entries(v || {});
var digest = (s) => (0, import_node_crypto.createHash)("sha256").update(s).digest("hex");
var uid = () => (0, import_node_crypto.randomUUID)().replaceAll("-", "");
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
  put(key5, value) {
    this.run("INSERT OR REPLACE INTO config(name,data) VALUES(?,?)", key5, JSON.stringify(value));
  }
};
function withDb(path2, work, mode = "read") {
  if (mode !== "create" && !(0, import_node_fs.existsSync)(path2)) throw Error("台账不存在");
  const ro = mode === "read";
  const con = new import_node_sqlite.DatabaseSync(path2, { readOnly: ro });
  try {
    con.exec(
      ro ? "PRAGMA busy_timeout=450;PRAGMA query_only=ON;BEGIN" : "PRAGMA busy_timeout=3000;BEGIN IMMEDIATE"
    );
    const result3 = work(new Store(con));
    if (result3 instanceof Promise) throw Error("Database transactions must be synchronous");
    con.exec("COMMIT");
    return result3;
  } finally {
    con.close();
  }
}

// engine/config.ts
var Invalid = class extends Error {
};
function requireValid(cond, reason) {
  if (!cond) throw new Invalid(reason);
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
  requireValid(typeof name === "string", "账号池名称无效");
  if (!name.includes("://")) {
    const list2 = name.split("/");
    requireValid(list2.length === 5 && list2.every((v) => part.test(v)), "账号池代号无效");
    return name;
  }
  requireValid(
    cleanUrl(name) && /^https?:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(name),
    "站点应为 HTTP(S) 根地址，不含登录信息、路径或参数"
  );
  return new URL(name).origin;
}
function inventory(doc) {
  const sites = /* @__PURE__ */ new Map(), domain = doc.authDomain;
  requireValid(
    Object.keys(doc).every((k) => k === "authDomain" || k === "pools") && (!Object.hasOwn(doc, "authDomain") || typeof domain === "string" && part.test(domain)),
    "请检查 pools 或 authDomain 配置"
  );
  for (const [raw, items2] of entries(doc.pools)) {
    const site = canonical(raw), web = site.includes("://"), prefix = site.split("/")[0];
    requireValid(!sites.has(site) && Array.isArray(items2), "站点或分组重复，或账号池格式异常");
    requireValid(web ? !!domain : domain !== prefix, "请检查资源池的统一认证域");
    const ids = items2.map((pair) => {
      requireValid(typeof pair === "string", "登录资料格式异常，未保存");
      if (!web) {
        requireValid(part.test(pair), "账号代号无效");
        return "account:" + prefix + "/" + pair;
      }
      const i = pair.indexOf("/"), user = pair.slice(0, i);
      requireValid(
        i > 0 && i < pair.length - 1 && user.trim() === user && !/[\x00-\x1f]/.test(pair),
        "登录资料格式异常，未保存"
      );
      return identity(domain, user);
    });
    requireValid(new Set(ids).size === ids.length, "同一池中不能重复登记账号");
    sites.set(site, ids);
  }
  return sites;
}

// engine/queue-policy.ts
var import_node_path = require("node:path");

// engine/resource-policy.ts
function slotCost(request2, jobs) {
  const owner2 = request2.restartFor && jobs?.[request2.restartFor];
  return owner2 && owner2.restartReady && !owner2.restartResult && !owner2.after ? 0 : 1;
}
function selectAccounts(pool, held, busy3, count3 = 1) {
  if (!Number.isInteger(count3) || count3 < 1) return;
  const selected2 = [];
  for (const key5 of new Set(pool)) {
    if (held[key5] || busy3.some((group) => group.includes(key5))) continue;
    selected2.push(key5);
    if (selected2.length === count3) return selected2;
  }
}
function overlap(a, b) {
  if (a.startsWith("service-read:") && b.startsWith("service-read:")) return false;
  const first2 = a.replace(/^service-read:/, "service:"), second = b.replace(/^service-read:/, "service:");
  return first2 === second || first2.startsWith(second + "/") || second.startsWith(first2 + "/");
}

// engine/queue-policy.ts
var HOLD = /* @__PURE__ */ new Set(["blocked", "paused", "decision"]);
var CLOSED = /* @__PURE__ */ new Set(["done", "canceled"]);
var occupied = (v) => v && typeof v === "object" ? !!Object.keys(v).length : !!v;
var pathKey = (s) => process.platform === "win32" ? (0, import_node_path.resolve)(s).toLowerCase() : (0, import_node_path.resolve)(s);
var compare = (a = "", b = "") => a < b ? -1 : a > b ? 1 : 0;
function permits(t, card2) {
  if (!card2 || !occupied(card2)) return true;
  if (card2.chat && t.coordinatorChat && t.coordinatorChat !== card2.chat) return false;
  if (!card2.status || card2.title !== t.title || ["canceled", "done", "needs-you", "paused"].includes(card2.status ?? ""))
    return false;
  if (card2.status === "planned" && (t.startedNative || (t.nativeVersion ?? card2.nativeVersion ?? 0) < (card2.nativeVersion ?? 0)))
    return false;
  return card2.status !== "waiting" || [t.slotWait, t.accountWait, t.workspaceWait, t.waitingGrant].some(occupied);
}
function unmet(t, all2) {
  return (t.dependsOn ?? []).filter((id) => {
    const d = all2.get(id);
    return d?.stage !== "done" || d.version == null || occupied(d.reportedFailures) || !!d.externalClosure || t.dependencyVersions?.[id] !== d.version;
  });
}
function fences(data) {
  return data.flatMap(
    (t) => Object.values(t.checkStop ?? {}).map(
      (j) => (j.resources ?? []).filter((r) => !/^slot:|^account:/.test(r))
    )
  );
}
function workspaceOwners(t, data, root) {
  const key5 = pathKey(root);
  return data.filter(
    (o) => o.item !== t.item && o.projectId === t.projectId && o.workspace?.mode !== "runtime" && (occupied(o.integrationOwner) || o.workspace?.path && !o.workspace.removed && pathKey(o.workspace.path) === key5) && (!CLOSED.has(o.stage) || occupied(o.jobs) || occupied(o.checkStop))
  );
}
var queued = (t) => !!(t.slotWait || t.accountWait || t.workspaceWait || t.stage === "integrate");
function planQueue({ tickets: tickets2, projects, native: native2, now: now2, held, inventory: inventory4, request: request2 }) {
  const policy3 = { maxExecutors: 3, agingMinutes: 30, ...projects.policy };
  const all2 = new Map(tickets2.map((t) => [t.item, t]));
  const running = tickets2.flatMap((t) => Object.values(t.jobs ?? {}).map((j) => j.resources ?? []));
  let slots = policy3.maxExecutors - running.length;
  const busy3 = [
    ...running,
    ...fences(tickets2),
    ...tickets2.flatMap((t) => t.opsRunning?.resources ? [t.opsRunning.resources] : [])
  ];
  const candidates2 = tickets2.filter(
    (t) => (queued(t) || request2?.[0] === t.item) && !HOLD.has(t.stage) && !CLOSED.has(t.stage) && permits(t, native2.get(t.item)) && !unmet(t, all2).length
  );
  const waits2 = candidates2.filter((t) => !occupied(t.checkStop) && !occupied(t.recoveryLimit)).flatMap((t) => {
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
  const ready2 = grants.map(([target3]) => target3);
  const seen = /* @__PURE__ */ new Set();
  candidates2.sort(
    (a, b) => compare(a.priority, b.priority) || compare(a.created, b.created) || a.item - b.item
  );
  for (const step of ["integrate", "workspace"])
    for (const t of candidates2) {
      const id = t.projectId, root = id && projects.projects?.[id]?.root;
      if (!id || !root || seen.has(id) || (step === "integrate" ? t.stage !== "integrate" : !t.workspaceWait))
        continue;
      const holders2 = workspaceOwners(t, tickets2, root);
      if (holders2.length && (step !== "workspace" || t.workspaceWait?.mode !== "read" || holders2.some((o) => o.workspace?.mode === "write")))
        continue;
      seen.add(id);
      ready2.push({ item: t.item, version: t.version, job: step, step, coordinatorChat: t.coordinatorChat });
    }
  return { grants, ready: ready2 };
}

// engine/queue.ts
function mirror(db, id) {
  if (!db.has("native")) return;
  const row = db.one("SELECT data,version FROM native WHERE id=?", id);
  if (row) return { ...JSON.parse(row.data), nativeVersion: row.version };
}
function queueSnapshot(db, tickets2, request2) {
  const native2 = /* @__PURE__ */ new Map();
  let needsPool = !!request2?.[2].pool;
  for (const t of tickets2) {
    if (!queued(t) && t.item !== request2?.[0]) continue;
    const card2 = mirror(db, t.item);
    if (card2) native2.set(t.item, card2);
    if (!needsPool) needsPool = Object.values({ ...t.slotWait, ...t.accountWait }).some((w) => !!w.pool);
  }
  return { native: native2, needsPool };
}

// host/cli.ts
var import_node_child_process = require("node:child_process");
var import_node_fs2 = require("node:fs");
var import_node_os = require("node:os");
var import_node_path2 = require("node:path");

// scheduler/collections.ts
var import_node_util = require("node:util");
var ValueError = class extends Error {
  constructor(s) {
    super(s);
    this.name = "ValueError";
  }
};
var Exit = class extends Error {
  constructor(status3) {
    super("exit");
    this.status = status3;
  }
  status;
};
var CliError = class extends ValueError {
  code;
  constructor(err) {
    super(
      String(err?.code || "Orca CLI") + " " + String(err?.message || "请求失败").slice(0, 320) + " 请先核对实际结果，不要重复发送"
    );
    this.code = err?.code;
  }
};
function ensure(ok, why) {
  if (!nonempty(ok)) throw new ValueError(why);
}
function safeText(v, n = 300) {
  ensure(
    typeof v === "string" && !!v.trim() && [...v].length <= n && !/(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?:\/\/[^/\s]*@|[?&]\S+=|sk-[A-Za-z0-9_-]{12,})/i.test(
      v
    ),
    "请用脱敏短文本或本地材料位置"
  );
  return String(v).trim();
}
var errorName = (e) => e?.name || typeof e;
var isKind = (v, k) => k === "dict" ? !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Set) && !Buffer.isBuffer(v) : k === "int" ? Number.isSafeInteger(v) || typeof v === "bigint" : k === "bool" ? typeof v === "boolean" : k === "list" ? Array.isArray(v) : k === "str" ? typeof v === "string" : k === "ValueError" ? v instanceof ValueError : typeof v === k;
function nonempty(v) {
  if (!v) return false;
  if (Array.isArray(v) || Buffer.isBuffer(v)) return v.length !== 0;
  if (v instanceof Map || v instanceof Set) return v.size > 0;
  return typeof v !== "object" || v.constructor !== Object || Object.keys(v).length > 0;
}
var bool = nonempty;
var first = (...f) => {
  let result3;
  for (const x of f) {
    result3 = x();
    if (nonempty(result3)) break;
  }
  return result3;
};
var chain = (...f) => {
  let result3;
  for (const x of f) {
    result3 = x();
    if (!nonempty(result3)) break;
  }
  return result3;
};
var str = (v) => v instanceof Error ? v.message : v === null ? "None" : v === true ? "True" : v === false ? "False" : String(v);
var int = (n) => {
  if (typeof n === "string" && !/^[+-]?\d+$/.test(n.trim()) || n == null || !Number.isFinite(Number(n)))
    throw new ValueError("需要整数");
  return Math.trunc(Number(n));
};
var round = Math.round;
var len = (v) => typeof v === "string" ? [...v].length : v instanceof Set ? v.size : Array.isArray(v) || Buffer.isBuffer(v) ? v.length : Object.keys(v).length;
var equal = (a, b) => a === b || (0, import_node_util.isDeepStrictEqual)(a, b);
var has = (v, k) => typeof v === "string" ? v.includes(k) : Array.isArray(v) ? v.some((i) => equal(i, k)) : v instanceof Set ? v.has(k) || typeof k === "object" && [...v].some((x) => equal(x, k)) : Object.hasOwn(v, k);
var items = (v) => v != null && typeof v[Symbol.iterator] === "function" ? v : Object.keys(v);
var list = (v = []) => Array.from(items(v));
var set = (v = []) => new Set(items(v));
var entries2 = (v) => Object.entries(v);
var values2 = (v) => Object.values(v);
var record = (pairs) => Object.fromEntries(pairs);
var unique = (v) => Array.from(set(v));
var iter = items;
function next(v, def = null) {
  for (const x of items(v)) return x;
  return def;
}
function all(v) {
  for (const x of items(v)) if (!nonempty(x)) return false;
  return true;
}
function any(v) {
  for (const x of items(v)) if (nonempty(x)) return true;
  return false;
}
function sum(v) {
  let n = 0;
  for (const x of items(v)) n += Number(x);
  return n;
}
var map = (f, v) => list(v).map((x) => f(x));
var enumerate = (v) => list(v).map((x, i) => [i, x]);
var range = (n) => Array.from({ length: n }, (_, i) => i);
var zip = (a, b) => list(a).slice(0, len(b)).map((x, i) => [x, b[i]]);
var reversed = (v) => list(v).reverse();
var union = (a, b) => a instanceof Set ? /* @__PURE__ */ new Set([...a, ...items(b)]) : typeof a === "number" ? a | b : { ...a, ...b };
var intersect = (a, b) => new Set([...a].filter((k) => has(b, k)));
var intersection = intersect;
var difference = (a, b) => new Set([...a, ...b].filter((k) => a.has(k) !== b.has(k)));
var within = (a, b) => a instanceof Set ? [...a].every((k) => has(b, k)) : a <= b;
var plus = (a, b) => Array.isArray(a) ? a.concat(b) : a + b;
var subtract = (a, b) => a instanceof Set ? new Set([...a].filter((k) => !has(b, k))) : a - b;
var total_seconds = (n) => n / 1e3;
var clone = structuredClone;
var defaults = /* @__PURE__ */ new WeakMap();
function at(v, k) {
  if (Object.hasOwn(v, k)) return v[k];
  if (defaults.has(v)) {
    const value = defaults.get(v)();
    setdefault(v, k, value);
    return value;
  }
  throw new ValueError("缺少字段 " + String(k).slice(0, 80));
}
var get = (v, k, d = null) => Object.hasOwn(v, k) ? v[k] : d;
var getattr = get;
function setdefault(v, k, d = null) {
  if (!Object.hasOwn(v, k))
    Object.defineProperty(v, k, { value: d, enumerable: true, writable: true, configurable: true });
  return v[k];
}
function pop(v, k, d) {
  if (Array.isArray(v)) return v.pop();
  if (v instanceof Set) {
    const a2 = next(v);
    v.delete(a2);
    return a2;
  }
  if (!Object.hasOwn(v, k)) {
    if (d === void 0) throw new ValueError("缺少字段 " + k);
    return d;
  }
  const a = v[k];
  delete v[k];
  return a;
}
function Counter(v = []) {
  const dict = {};
  defaults.set(dict, () => 0);
  for (const x of items(v)) dict[x] = get(dict, x, 0) + 1;
  return dict;
}
function defaultdict(f) {
  const dict = {};
  defaults.set(dict, f);
  return dict;
}
function update(v, ...parts) {
  for (const p of parts) {
    if (v instanceof Set) {
      for (const k of items(p)) v.add(k);
    } else if (typeof v.update === "function") v.update(p);
    else
      for (const [k, x] of Object.entries(p))
        Object.defineProperty(v, k, { value: x, enumerable: true, configurable: true, writable: true });
  }
}
var add = (v, x) => v.add(x);
var discard = (v, x) => v.delete(x);
var extend = (v, x) => v.push(...items(x));
function clear(v) {
  for (const k of Object.keys(v)) delete v[k];
}
function order(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const delta2 = order(a[i], b[i]);
      if (delta2) return delta2;
    }
    return a.length - b.length;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}
function sort(v, opts = {}) {
  const score = opts.key || ((x) => x);
  return v.sort((a, b) => order(score(a), score(b)));
}
var sorted = ([v], opts = {}) => sort(list(v), opts);
function max(args, opts = {}) {
  const a = args.length === 1 ? items(args[0]) : args, key5 = opts.key || ((x) => x);
  let best;
  for (const v of a) if (best === void 0 || order(key5(v), key5(best)) > 0) best = v;
  return best === void 0 ? opts.default : best;
}
var min = (args, opts = {}) => sorted([args.length === 1 ? args[0] : args], opts)[0];
var index = (v, k) => v.indexOf(k);
var find = index;
var count = (v, k) => typeof v === "string" ? v.split(k).length - 1 : v.filter((i) => equal(i, k)).length;
function TopologicalSorter(graph) {
  return {
    static_order: () => {
      const pending4 = new Map(Object.entries(graph)), result3 = [];
      while (pending4.size) {
        const ready2 = [...pending4].filter(([, deps]) => deps.every((d) => !pending4.has(d)));
        if (!ready2.length) throw new ValueError("任务之间存在循环依赖");
        for (const [key5] of ready2) {
          pending4.delete(key5);
          result3.push(key5);
        }
      }
      return result3;
    }
  };
}

// host/cli.ts
var windows = process.platform === "win32";
var key = (file) => windows ? (0, import_node_path2.normalize)(file).toLowerCase() : (0, import_node_path2.normalize)(file);
var unavailable = () => new CliError({ message: "请核对当前实例的 Orca CLI 路径与安装状态。" });
var uncertain = () => new CliError({ message: "无法确认本次命令的执行结果。" });
function orcaProfile(env2 = process.env) {
  return env2.ORCA_USER_DATA_PATH ? (0, import_node_path2.resolve)(env2.ORCA_USER_DATA_PATH) : (0, import_node_path2.join)(env2.APPDATA || (0, import_node_path2.join)((0, import_node_os.homedir)(), "AppData", "Roaming"), "Orca");
}
function executable(option, env2) {
  const pinned2 = env2.ORCA_CLI_COMMAND;
  if (option && pinned2 && key(option) !== key(pinned2))
    throw new CliError({ message: "请使用当前 Orca 实例指定的 CLI。" });
  let file = option || pinned2;
  if (!file) {
    const resources = env2.ORCA_APP_RESOURCES_PATH || process.resourcesPath;
    if (resources) file = (0, import_node_path2.join)(resources, "bin", windows ? "orca.exe" : "orca");
    else if (windows && !env2.ORCA_DEV_REPO_ROOT) {
      const local = env2.LOCALAPPDATA || (0, import_node_path2.join)((0, import_node_os.homedir)(), "AppData", "Local");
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
function result(status3, stdout, parse4) {
  if (status3 === null) throw uncertain();
  let doc;
  try {
    doc = parse4(stdout.replace(/^\uFEFF/, ""));
  } catch {
    throw uncertain();
  }
  if (doc?.ok === false) {
    const code = doc.error?.code;
    throw new CliError({
      code: typeof code === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : void 0
    });
  }
  if (status3 !== 0 || doc?.ok !== true || !doc.result || typeof doc.result !== "object" || Array.isArray(doc.result))
    throw uncertain();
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
    throw uncertain();
  }
  if (response.error) throw uncertain();
  return result(response.status, response.stdout, parse4);
}

// scheduler/runtime.ts
var import_node_sqlite2 = require("node:sqlite");
var fs = __toESM(require("node:fs"), 1);
var path = __toESM(require("node:path"), 1);
var env = __toESM(require("node:os"), 1);
var import_node_crypto2 = require("node:crypto");
var import_node_url = require("node:url");
var import_node_child_process2 = require("node:child_process");

// scheduler/strings.ts
var chr = String.fromCodePoint;
var lower = (v) => v.toLowerCase();
var casefold = (v) => [...v].map((c) => c === "ı" ? c : c === "ẞ" ? "ss" : c.toUpperCase().toLowerCase()).join("");
var startswith = (v, p) => Array.isArray(p) ? p.some((x) => v.startsWith(x)) : v.startsWith(p);
var endswith = (v, p) => v.endsWith(p);
var removeprefix = (v, k) => v.startsWith(k) ? v.slice(k.length) : v;
var removesuffix = (v, k) => k && v.endsWith(k) ? v.slice(0, -k.length) : v;
var lstrip = (s, c) => {
  if (!c) return s.trimStart();
  let i = 0;
  while (i < s.length && c.includes(s[i])) i++;
  return s.slice(i);
};
var rstrip = (s, c) => {
  if (!c) return s.trimEnd();
  let i = s.length;
  while (i && c.includes(s[i - 1])) i--;
  return s.slice(0, i);
};
var strip = (s, c) => rstrip(lstrip(s, c), c);
var replace = (v, a, b) => v.replaceAll(a, () => b);
var join2 = (sep2, v) => Array.from(items(v), str).join(sep2);
var partition = (s, sep2) => {
  const i = s.indexOf(sep2);
  return i === -1 ? [s, "", ""] : [s.slice(0, i), sep2, s.slice(i + sep2.length)];
};
var split = (s, sep2, n) => {
  if (sep2 == null) return s.trim() ? s.trim().split(/\s+/) : [];
  const a = s.split(sep2);
  if (n == null || a.length <= n + 1) return a;
  return [...a.slice(0, n), a.slice(n).join(sep2)];
};
var rsplit = (s, sep2, n) => {
  const a = s.split(sep2);
  return a.length > n + 1 ? [a.slice(0, -n).join(sep2), ...a.slice(-n)] : a;
};
var splitlines = (s) => s ? s.replace(/\r?\n$/, "").split(/\r?\n/) : [];
var encode = (s, _encoding = "utf8") => Buffer.from(s, "utf8");
var decode = (s, _encoding = "utf8") => s.toString("utf8").replace(/^\uFEFF/, "");
var html = {
  escape: (s, _options) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
};
function urlsplit(raw) {
  const m = /^(https?):\/\/([^/?#]*)([^?#]*)/i.exec(raw);
  if (!m)
    return { scheme: "", hostname: "", path: "", netloc: "", port: null, username: null, password: null };
  const u = new URL(raw);
  return {
    scheme: m[1].toLowerCase(),
    hostname: u.hostname,
    netloc: m[2],
    path: m[3],
    port: u.port ? +u.port : null,
    username: m[2].includes("@") ? u.username : null,
    password: u.password || null
  };
}
function pattern(s, flags = 0, kind2 = "") {
  const inline = s.match(/^\(\?([isx]+)\)/)?.[1] || "";
  if (inline) s = s.slice(inline.length + 3);
  if (inline.includes("x")) s = s.replace(/\n\s*/g, "");
  s = s.replaceAll("(?P<", "(?<").replaceAll("\\w", "\\p{L}\\p{N}_");
  s = s.replace(/\\p\{L\}\\p\{N\}_(?![^\[\]]*\])/g, "[\\p{L}\\p{N}_]");
  return new RegExp(
    (kind2 ? "^(?:" : "") + s + (kind2 === "full" ? ")$" : kind2 ? ")" : ""),
    "u" + (flags & 1 || inline.includes("i") ? "i" : "") + (flags & 2 || inline.includes("s") ? "s" : "")
  );
}
function compile(s, flags = 0) {
  function search(v, kind2 = "") {
    if (typeof v !== "string") throw new ValueError("需要文本");
    return pattern(s, flags, kind2).exec(v);
  }
  function matches(v) {
    const p = pattern(s, flags);
    return Array.from(v.matchAll(new RegExp(p, p.flags + "g")));
  }
  return {
    search,
    match: (v) => search(v, "match"),
    fullmatch: (v) => search(v, "full"),
    finditer: (v) => matches(v).map((r) => ({ ...r.groups, start: () => r.index })),
    findall: (v) => matches(v).map((r) => r[1] ?? r[0]),
    sub: (b, v) => {
      const p = pattern(s, flags);
      return v.replace(new RegExp(p, p.flags + "g"), b.replace(/\\(\d)/g, "$$$1"));
    }
  };
}
var re = {
  I: 1,
  S: 2,
  compile,
  escape: (v) => v.replace(/[.*+?^$(){\}|[\]\\]/g, "\\$&"),
  fullmatch: (s, v, flags = 0) => compile(s, flags).fullmatch(v),
  search: (s, v, flags = 0) => compile(s, flags).search(v),
  match: (s, v, flags = 0) => compile(s, flags).match(v),
  findall: (s, v) => compile(s).findall(v),
  sub: (s, b, v) => compile(s).sub(b, v)
};

// scheduler/runtime.ts
var entryFile = typeof __filename === "string" ? __filename : process.argv[1];
var os = {
  name: process.platform === "win32" ? "nt" : "posix",
  environ: process.env,
  getenv: (key5, d) => process.env[key5] ?? d ?? null,
  path: { normcase: (v) => path.normalize(v).toLowerCase() },
  link: (a, b) => fs.linkSync(String(a), String(b)),
  replace: (a, b) => fs.renameSync(String(a), String(b))
};
var uuid4 = () => ({ hex: (0, import_node_crypto2.randomUUID)().replaceAll("-", "") });
var uuid = { uuid4 };
function UUID(v) {
  const hex = v.replaceAll("-", "").toLowerCase();
  ensure(/^[0-9a-f]{32}$/.test(hex), "无效的会话 ID");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, "$1-$2-$3-$4-$5");
}
var sys = {
  stdin: { read: () => fs.readFileSync(0, "utf8").replace(/^\uFEFF/, ""), bytes: () => fs.readFileSync(0) },
  exit: (code) => {
    throw new Exit(code);
  }
};
var print = (text2) => process.stdout.write(text2 + "\n");
var time = { time: () => Date.now() / 1e3 };
var Instant = class {
  constructor(ms) {
    this.ms = ms;
    ensure(Number.isFinite(ms), "日期格式不正确");
  }
  ms;
  timestamp() {
    return this.ms / 1e3;
  }
  valueOf() {
    return this.ms;
  }
  isoformat(opt) {
    return new Date(this.ms).toISOString().replace(
      /\.(\d{3})Z$/,
      (_, d) => opt?.timespec === "seconds" || d === "000" ? "+00:00" : "." + d + "000+00:00"
    );
  }
};
var dt = {
  timezone: { utc: 0 },
  datetime: {
    fromtimestamp: (n, _) => new Instant(n * 1e3),
    fromisoformat: (s) => new Instant(Date.parse(s)),
    now: (_) => new Instant(Date.now())
  }
};
var datetime = dt;
var hashlib = {
  sha256: (data) => ({ hexdigest: () => (0, import_node_crypto2.createHash)("sha256").update(data).digest("hex") }),
  file_digest: (file, _) => hashlib.sha256(fs.readFileSync(file.name))
};
function fileDigest(paths) {
  const hash = (0, import_node_crypto2.createHash)("sha256"), block3 = Buffer.alloc(524288);
  for (const file of paths) {
    const name = String(file);
    hash.update(name);
    const fd = fs.openSync(name, "r");
    try {
      let n;
      while (n = fs.readSync(fd, block3, 0, block3.length, null)) hash.update(block3.subarray(0, n));
    } finally {
      fs.closeSync(fd);
    }
  }
  return hash.digest("hex");
}
var parse2 = (raw) => decodeLedger(raw);
var json = { loads: parse2, dumps: encodeLedger, load: (stream2) => parse2(stream2.read()) };
function readUnique(raw) {
  const doc = parse2(raw), stack = [];
  for (const m of raw.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    const token = m[0];
    if (token === "{") stack.push(/* @__PURE__ */ new Set());
    else if (token === "}") stack.pop();
    else if (token.endsWith(":")) {
      const k = JSON.parse(token.slice(0, -1)), keys = stack.at(-1);
      ensure(!keys.has(k) && k !== "__proto__", "配置包含重复或无效分组");
      keys.add(k);
    }
  }
  return doc;
}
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
  get parents() {
    return [this.parent, this.parent.parent];
  }
  is_reserved() {
    return /^(?:CON|NUL|PRN|AUX|COM\d|LPT\d)(?:[.:]|$)/i.test(this.name);
  }
  resolve(opt = {}) {
    return Path(canonicalPath(this.value, !!opt.strict));
  }
  as_uri() {
    return (0, import_node_url.pathToFileURL)(this.value).href;
  }
  as_posix() {
    return this.value.replaceAll("\\", "/");
  }
  is_absolute() {
    return path.isAbsolute(this.value);
  }
  exists() {
    return fs.existsSync(this.value);
  }
  is_file() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isFile() || false;
  }
  is_dir() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isDirectory() || false;
  }
  is_symlink() {
    return fs.lstatSync(this.value, { throwIfNoEntry: false })?.isSymbolicLink() || false;
  }
  is_relative_to(base) {
    const rel = path.relative(String(base), this.value);
    return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep);
  }
  relative_to(base) {
    ensure(this.is_relative_to(base), "路径不属于当前目录");
    return Path(path.relative(String(base), this.value));
  }
  stat() {
    const s = fs.statSync(this.value);
    return { st_mtime: s.mtimeMs / 1e3, st_size: s.size };
  }
  mkdir(_opt) {
    fs.mkdirSync(this.value, { recursive: true });
  }
  unlink(opt) {
    if (opt?.missing_ok && !this.exists()) return;
    fs.unlinkSync(this.value);
  }
  read_text(_opt) {
    return fs.readFileSync(this.value, "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  }
  read_bytes() {
    return fs.readFileSync(this.value);
  }
  write_text(s, _opt) {
    fs.writeFileSync(this.value, s, { mode: 384 });
  }
  open(mode, _opt) {
    return stream(this.value, mode);
  }
  glob(pattern2) {
    return this.is_dir() ? fs.globSync(pattern2, { cwd: this.value }).map((s) => joinPath(this, s)) : [];
  }
  rglob(pattern2) {
    return this.glob("**/" + pattern2);
  }
};
var Path = Object.assign((p) => new FilePath(p), { home: () => new FilePath(env.homedir()) });
var PureWindowsPath = (p) => ({ name: path.win32.basename(p) });
function joinPath(a, b) {
  return Path(path.isAbsolute(String(b)) ? String(b) : path.join(String(a), String(b)));
}
function stream(name, mode) {
  const fd = fs.openSync(name, mode === "rb" ? "r" : "wx", 384);
  return {
    name,
    write: (data) => fs.writeFileSync(fd, data),
    finish: () => fs.closeSync(fd)
  };
}
var tempfile = {
  gettempdir: env.tmpdir,
  NamedTemporaryFile: (...args) => stream(path.join(String(args.at(-1).dir), ".rd-" + (0, import_node_crypto2.randomUUID)() + ".tmp"), "x"),
  TemporaryDirectory: ({ prefix }) => {
    const name = fs.mkdtempSync(path.join(env.tmpdir(), prefix));
    return { value: name, finish: () => fs.rmSync(name, { recursive: true, force: true }) };
  }
};
var scope = (val2) => ({ value: val2.value ?? val2, finish: (ok) => val2.finish(ok) });
var closing = (x) => x;
var contextlib = { closing };
var Connection = class {
  db;
  managed = false;
  constructor(file, opts = {}) {
    const url = opts.uri ? new URL(String(file)) : null;
    const filename = url ? (0, import_node_url.fileURLToPath)(url) : String(file);
    const mode = url?.searchParams.get("mode");
    if (mode === "rw" && !fs.existsSync(filename)) throw new ValueError("调度台账不存在");
    this.db = new import_node_sqlite2.DatabaseSync(filename, { readOnly: opts.readOnly || mode === "ro" });
    this.db.exec("PRAGMA busy_timeout=" + Math.trunc((opts.timeout ?? 5) * 1e3));
  }
  execute(sql, args = []) {
    const st = this.db.prepare(sql);
    const params = args.map((a) => typeof a === "boolean" ? Number(a) : a);
    if (!st.columns().length) {
      const { changes } = st.run(...params);
      return { rowcount: Number(changes) };
    }
    st.setReturnArrays(true);
    const rows2 = st.all(...params);
    return Object.assign(rows2, { fetchone: () => rows2[0] ?? null, fetchall: () => rows2 });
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
var sqlite3 = { connect: (file, opt) => new Connection(file, opt) };
function ledger(home2, write = false) {
  const f = joinPath(home2, "state.sqlite");
  ensure(f.is_file(), "找不到调度台账");
  const db = new Connection(f, { readOnly: !write, timeout: 10 });
  try {
    db.execute(write ? "BEGIN IMMEDIATE" : "BEGIN");
    db.managed = true;
    return db;
  } catch (e) {
    db.finish(false);
    throw e;
  }
}
var transaction = (home2) => ledger(home2, true);
function command(exe, args, timeout, environment = process.env) {
  const r = (0, import_node_child_process2.spawnSync)(exe, args, {
    encoding: "utf8",
    timeout,
    env: environment,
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
  if (process.platform !== "win32") return true;
  const cmd = "$ErrorActionPreference='Stop';$root=$env:RD_CHECK_TREE.Replace('/','\\');$busy=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Replace('/','\\').IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0} | Select-Object -First 1; if($busy){'busy'}else{'free'}";
  const r = command("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], 12e3, {
    ...process.env,
    RD_CHECK_TREE: String(dir)
  });
  return r.status !== 0 || r.stdout.trim() !== "free";
}
function processStamps(pids) {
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

// scheduler/restart.ts
var qa = "测试工程师";
var maintainers = ["实施运维工程师", "前端工程师", "后端工程师"];
function markReady(t, j) {
  ensure(
    t.stage === "test" && j.role === qa && j.environmentMode === "exclusive" && j.restartCase && j.before?.digest && j.before?.stamp && j.chat && j.ref && !j.after && !j.receipt && !j.restartResult,
    "先在原测试派工记录本机产物与运行进程，只在准备好重启时交接"
  );
  j.restartReady = true;
}
function assertFree(t, job) {
  ensure(!linked(t, job), "原测试岗须等待重启执行人交付或核实停止，不能提前释放或登记后测");
}
function assign(t, x) {
  const q = t.jobs[x.restartFor];
  ensure(
    t.stage === "test" && t.mode === "delivery" && t.build?.candidate === t.candidate && t.build.version === t.version && t.build.head === t.workspace?.head && t.build.environment === t.environment && t.coordinatorChat && q?.role === qa && q.restartReady && q.ref && q.chat && q.restartCase && q.before?.artifact && q.before.digest && q.before.pid && q.before.stamp && q.environmentMode === "exclusive" && !q.after && !q.receipt && !q.restartResult,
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
  if (!q?.before?.artifact) throw new Error("缺少重启前观测");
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
    if (q.restartReady && q.role === qa && !q.after && !q.receipt && !linked(t, job)) {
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
function complete(t, j, x) {
  const parent = currentTarget(t, j);
  const rows2 = Object.values(x.services || {});
  ensure(rows2.length === 1, "仅交本轮指定服务的重启结果");
  const row = rows2[0];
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
  if (t.stage !== "test" || !ref || !q?.chat || !q.ref || q.after || q.role !== qa || q.restartResult?.ref !== ref || !t.run || q.chat !== t.chats?.[qa])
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
      "bot:" + qa,
      "--chat",
      q.chat,
      "--subject",
      subject,
      "--body",
      body + marker
    );
    if (sent?.messageId) return { job, delivered: true, messageId: sent.messageId };
  } catch {
  }
  return {
    job,
    pending: true,
    subject,
    note: "重启回执已保存，核对原测试会话消息。仅补缺失通知，不重启不重派"
  };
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
      const current2 = target(t, job, n.kind, n.ref);
      if (!current2 || !match(n, current2) || !permits(t, mirror(db, item))) return false;
      const answers = mail2.filter(
        (m) => m.id && m.run_id === n.run && m.delivered_at && m.from_handle === "orca_session_id:" + n.from && m.to_handle === "orca_session_id:" + n.to && (n.messageId ? m.id === n.messageId : !!n.marker && typeof m.body === "string" && m.body.endsWith(n.marker)) && (n.kind === "restart" ? m.type === "question" : m.thread_id === (n.replyTo ?? n.question) && ["answer", "reply"].includes(m.type))
      );
      if (answers.length !== 1) return false;
      n.state = "delivered";
      n.messageId = answers[0].id;
      db.run(
        "UPDATE tickets SET data=? WHERE id=?",
        encodeLedger(t, { ensure_ascii: false, sort_keys: true }),
        item
      );
      return true;
    },
    "write"
  );
}
function target(t, job, kind2, ref) {
  const j = t.jobs?.[job];
  const lead = t.coordinatorChat;
  if (!lead || !t.run || !t.version || t.stage !== "test" || j?.role !== "测试工程师" || !j.chat || j.chat === lead || t.chats?.[j.role] !== j.chat || !j.ref || !/^msg_[\w-]+$/.test(j.ref))
    return;
  const qa3 = kind2 === "results";
  if (qa3 ? !j.receipt?.results || j.ref !== ref : !j.restartReady || j.after || j.receipt || j.restartResult?.ref !== ref)
    return;
  return {
    kind: kind2,
    ref,
    question: j.ref,
    from: qa3 ? j.chat : lead,
    to: qa3 ? lead : j.chat,
    version: t.version,
    run: t.run,
    candidate: t.candidate,
    state: "pending"
  };
}
function prepareNotice(t, job, kind2, ref) {
  const next2 = target(t, job, kind2, ref);
  if (!next2) return;
  const j = t.jobs[job];
  if (j.notice?.ref === ref && j.notice.kind === kind2) return;
  if (kind2 === "results" && j.notice?.kind === "restart" && j.notice?.messageId && j.notice?.ref === j.restartResult?.ref && j.notice?.question === next2.question && j.notice.to === next2.from && j.notice.from === next2.to && j.notice.run === next2.run && j.notice.version === next2.version && j.notice.candidate === next2.candidate)
    next2.replyTo = j.notice.messageId;
  j.notice = { ...next2, marker: " [pw-" + uid() + "]" };
}
function match(a, b) {
  return a.kind === b.kind && a.question === b.question && a.ref === b.ref && a.from === b.from && a.to === b.to && a.version === b.version && a.run === b.run && a.candidate === b.candidate;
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
        const now2 = target(t, job, kind2, ref);
        const n = t.jobs?.[job]?.notice;
        const card2 = mirror(db, item);
        if (!now2 || now2.from !== actor || !n || !match(n, now2) || !permits(t, card2)) return;
        if (live && (live.number !== t.item || live.title !== t.title || live.chat?.id !== t.coordinatorChat || !Number.isSafeInteger(live.version) || live.version < Math.max(1, card2?.nativeVersion ?? 0, t.nativeVersion ?? 0) || !["in-progress", "in_progress", "working"].includes(live.status)))
          return;
        if (n.state !== (ack ? "unknown" : "pending")) return { state: n.state };
        n.state = ack ? "notified" : "unknown";
        if (ack) n.messageId = ack;
        db.run(
          "UPDATE tickets SET data=? WHERE id=?",
          encodeLedger(t, { ensure_ascii: false, sort_keys: true }),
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
      const c = summarize(t.jobs[job]);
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
    if (typeof id === "string" && id && change(id)?.state === "notified") return { state: "notified" };
  } catch {
  }
  return { state: "unknown", note: "原结果已保存，请核对原会话收件记录，勿重复回复、重派或重启。" };
}

// scheduler/followup.ts
var import_node_crypto3 = require("node:crypto");
var qa2 = "测试工程师";
var signature = (t) => (0, import_node_crypto3.createHash)("sha256").update(
  json.dumps(
    {
      cases: t.cases,
      steps: t.casePlan?.steps,
      criteria: t.criteria,
      checks: t.checks,
      build: t.build,
      environment: t.environment,
      version: t.version,
      candidate: t.candidate
    },
    { sort_keys: true }
  )
).digest("hex");
function applicable(t) {
  const r = t.caseReport, plan3 = t.casePlan, b = t.build;
  if (!plan3 || !r?.ref || !r.file || !t.candidate || !b?.caseDesign || b.validation !== "runtime" || t.verification || !["test", "blocked"].includes(t.stage) || r.role !== qa2 || t.tester !== qa2 || ![r, plan3, b].every((v) => v?.candidate === t.candidate && v.version === t.version) || b.head !== t.workspace?.head || b.environment !== t.environment || !equal(Object.keys(plan3.steps || {}).sort(), Object.keys(t.cases || {}).sort()) || r.scopeHash && r.scopeHash !== signature(t))
    return false;
  if (t.testRef === r.ref) return true;
  return !t.testRef && t.assessment?.result === "BLOCKED" && t.assessment.testRef === r.ref && t.assessment.version === t.version && t.assessment.candidate === t.candidate && t.runtimeProof?.ref === r.ref && t.runtimeProof.candidate === t.candidate && equal(t.runtimeProof.observed, r.observed) && !!r.observed;
}
function followup(t) {
  if (!applicable(t) || !t.caseReport || !t.cases) return;
  const r = t.caseReport, cases = t.cases;
  const pending4 = Object.keys(cases).filter(
    (id) => r.results?.[id]?.status !== "PASS" || r.results[id].via !== cases[id].via || !r.refs?.[id]
  );
  if (!pending4.length) return;
  const observed = r.observed;
  return {
    pending: pending4,
    passed: Object.keys(t.cases).length - pending4.length,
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
  return !!j.restartCase && j.role === qa2 && j.environmentMode === "exclusive" && !!before?.artifact && !!before.digest && !!before.pid && !!before.stamp && !!after?.pid && !!after.stamp && before.stamp < after.stamp && equal({ ...before, pid: after.pid, stamp: after.stamp }, after);
}
function validPair(job) {
  return !!job.before && !!job.after && (equal(job.before, job.after) || job.restartObserved === true && canRestart(job, job.before, job.after));
}
function verifyAfter(job, after) {
  if (equal(job.before, after)) return;
  if (!job.before?.pid) throw new Error("缺少重启前进程");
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
  const plan3 = followup(t);
  ensure(plan3 && inherits(t, j), "缺少同候选同运行基线的旧回执，不得覆盖历史。请核实版本后补全逐项结果");
  const gaps2 = plan3.pending.filter((id) => missing.includes(id));
  ensure(!gaps2.length, "补验还缺 " + gaps2.join("、") + "，未执行填 UNTESTED，受阻填 BLOCKED");
}
function validateFailure(t, x) {
  if (!t.build?.caseDesign || t.verification || x.result !== "FAIL") return;
  const report2 = t.caseReport;
  if (!report2) throw new Error("缺少当前候选的测试回执");
  ensure(
    report2?.ref && t.testRef === report2.ref && report2.candidate === t.candidate && report2.version === t.version,
    "缺少当前候选的测试回执"
  );
  const confirmed = new Set(
    Object.entries(t.cases || {}).filter(([k, c]) => report2.results?.[k]?.status === "FAIL" && report2.results[k].via === c.via).map(([, c]) => c.ac)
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
  const events2 = db.execute("SELECT data FROM events WHERE item=? AND json_extract(data,'$.version')=? ORDER BY rowid", [
    t.item,
    t.version
  ]).map(([raw]) => json.loads(raw));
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

// engine/labels.ts
var LEAD = "研发总负责人";

// engine/workflow.ts
var activeKey = "podweft:workflow";
function settings(db) {
  const row = db.one("SELECT data FROM config WHERE name=?", activeKey);
  return row ? JSON.parse(row.data) : { revision: "0", active: null };
}
function bindWorkflow(db, t) {
  if (t.mode !== "delivery" || !["delivery", "amend"].includes(t.strategy?.workType ?? "delivery")) return;
  const { active: active2 } = settings(db);
  if (active2) t.workflow = { ...active2, current: 0, completed: [] };
}
function workflowNext(flow) {
  if (!flow || !Array.isArray(flow.stages) || !Array.isArray(flow.completed)) return;
  const group = flow.stages[flow.current] ?? [];
  const tasks = group.filter((_, idx) => !flow.completed.includes(idx));
  const human = tasks.some((n) => n.kind === 1) && tasks.every((n) => n.kind === 1);
  return {
    team: flow.team,
    name: flow.name,
    revision: flow.revision,
    index: flow.current,
    total: flow.stages.length,
    step: tasks.map((t) => t.label).join(" / "),
    tasks,
    ...human ? { reviewStep: "workflow" } : {}
  };
}
function pinStep(flow, job) {
  if (!flow || job.restartFor || job.parentRef || !workflowNext(flow)?.tasks.some((s) => s.kind !== 1 && s.role === job.role))
    return;
  job.flowStage = flow.current;
  job.flowRevision = flow.revision;
}
function completePinned(flow, event2, job) {
  if (!flow || job.flowStage !== flow.current || job.flowRevision !== flow.revision || job.restartFor || job.parentRef)
    return;
  recordStep(flow, event2, job.role);
}
function recordStep(flow, event2, role) {
  if (!flow) return;
  const group = flow.stages[flow.current];
  if (!group) return;
  const idx = group.findIndex((n, i) => {
    if (flow.completed.includes(i)) return false;
    if (n.kind === 1) return event2.op === "answer" && event2.choice === "approve";
    if (n.role === LEAD) return event2.op === "plan" || event2.op === "verdict" && event2.result === "PASS";
    if (event2.smokeStatus && event2.smokeStatus !== "PASS") return false;
    const outcomes = Object.values(event2.results ?? {});
    if (n.kind === 2 && !outcomes.length || outcomes.some((r) => r.status !== "PASS")) return false;
    return (event2.op === "release" || event2.op === "checked") && event2.completed === true && n.role === role;
  });
  if (idx === -1) return;
  flow.completed.push(idx);
  if (flow.completed.length === group.length) {
    flow.current++;
    flow.completed = [];
  }
}

// scheduler/task_graph.ts
function reset(t, nodes) {
  let after, changed2, graph, job, k, minutes, node, old, order2, prev;
  require2(
    at(t, "stage") === "build" && !nonempty(get(t, "verification")) && !nonempty(get(t, "smallBatch")) && !nonempty(at(t, "jobs")) && !nonempty(waits(t)) && !nonempty(get(t, "checkStop")) && !nonempty(get(t, "handoffs")) && !nonempty(get(t, "changeDraft")),
    "仅在常规实施阶段的安全点调整依赖，保留当前在途工作"
  );
  require2(isKind(nodes, "list"), "节点应为数组，空数组停用建议");
  if (!nonempty(nodes)) {
    pop(t, "graph", null);
    return null;
  }
  graph = {};
  for (node of items(nodes)) {
    require2(
      isKind(node, "dict") && within(set(node), /* @__PURE__ */ new Set(["job", "role", "artifact", "after", "minutes"])),
      "只接收产物依赖，不接收操作指令"
    );
    job = safe(get(node, "job"), 72);
    require2(!has(graph, job) && has(SPECIALISTS, get(node, "role")), "节点重复或岗位无效");
    after = nonempty(get(node, "after")) ? names(node, "after") : [];
    require2(isKind(get(node, "after", []), "list"), "前置任务使用数组");
    minutes = get(node, "minutes", 1);
    require2(isKind(minutes, "int") && minutes > 0, "耗时估计使用正整数");
    graph[job] = {
      role: at(node, "role"),
      after,
      artifact: safe(get(node, "artifact"), 140),
      minutes
    };
  }
  require2(
    all(
      (function* () {
        for (const n of items(values2(graph))) {
          for (const a of items(at(n, "after"))) {
            yield has(graph, a);
          }
        }
      })()
    ),
    "找不到前置任务"
  );
  try {
    order2 = list(
      TopologicalSorter(
        record(
          (function* () {
            for (const [k2, n] of items(entries2(graph))) {
              yield [k2, at(n, "after")];
            }
          })()
        )
      ).static_order()
    );
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    throw new ValueError("任务之间存在循环依赖");
  }
  old = get(t, "graph", {});
  changed2 = set();
  if (equal(get(old, "version"), at(t, "version"))) {
    for (k of items(order2)) {
      node = at(graph, k);
      prev = get(at(old, "nodes"), k, {});
      if (any(
        (function* () {
          for (const a of items(at(node, "after"))) {
            yield has(changed2, a);
          }
        })()
      ) || any(
        (function* () {
          for (const f of ["artifact", "after", "role"]) {
            yield !equal(get(prev, f), at(node, f));
          }
        })()
      )) {
        add(changed2, k);
      } else if (nonempty(get(prev, "proof"))) {
        node["proof"] = at(prev, "proof");
      }
    }
  }
  for (k of items(reversed(order2))) {
    at(graph, k)["remaining"] = plus(
      at(at(graph, k), "minutes"),
      max(
        [
          (function* () {
            for (const n of items(values2(graph))) {
              if (!has(at(n, "after"), k)) continue;
              yield at(n, "remaining");
            }
          })()
        ],
        { default: 0 }
      )
    );
  }
  t["graph"] = { nodes: graph, order: order2, version: at(t, "version") };
  return null;
}
function record2(t, x, active2) {
  let g, key5, node, nodes;
  g = get(t, "graph");
  if (!nonempty(g)) {
    return null;
  }
  if (!equal(at(g, "version"), at(t, "version")) || has(["done", "canceled", "test", "fix", "integrate"], at(t, "stage"))) {
    pop(t, "graph", null);
    return null;
  }
  if (at(t, "stage") !== "build" || !has(["release", "checked"], at(x, "op")) || !nonempty(active2)) {
    return null;
  }
  nodes = at(g, "nodes");
  key5 = strip(at(x, "job"));
  node = get(nodes, key5);
  if (!nonempty(node) || !equal(at(node, "role"), get(active2, "role")) || !nonempty(get(x, "completed"))) {
    return null;
  }
  if (nonempty(get(active2, "jointCheck")) && get(x, "smokeStatus") !== "PASS") {
    return null;
  }
  if (any(
    (function* () {
      for (const row of items(get(get(t, "regressions", {}), at(active2, "role"), []))) {
        yield at(row, "status") !== "PASS";
      }
    })()
  )) {
    return null;
  }
  if (!nonempty(get(active2, "graphReady")) || !all(
    (function* () {
      for (const k of items(at(node, "after"))) {
        yield get(at(nodes, k), "proof");
      }
    })()
  )) {
    return null;
  }
  if (isKind(get(x, "evidence"), "str") && nonempty(strip(at(x, "evidence")))) {
    node["proof"] = at(x, "event");
    pop(node, "needsProof", null);
  } else {
    node["needsProof"] = true;
  }
  return null;
}
function preview(t) {
  let blocked, done, g, held, k, missing, need2, node, nodes, ready2, role, roles, selected2, waiting;
  g = get(t, "graph");
  if (!nonempty(g) || !equal(at(g, "version"), at(t, "version")) || at(t, "stage") !== "build") {
    return {};
  }
  nodes = at(g, "nodes");
  held = union(waits(t), at(t, "jobs"));
  blocked = bool(
    first(
      () => get(t, "opsRunning"),
      () => get(t, "opsGrant"),
      () => get(t, "changeDraft"),
      () => get(t, "checkStop"),
      () => get(t, "recoveryLimit"),
      () => get(t, "handoffs"),
      () => get(t, "workspaceWait")
    )
  );
  [ready2, done, missing, waiting] = [[], [], [], {}];
  roles = set(
    (function* () {
      for (const v of items(values2(held))) {
        yield at(v, "role");
      }
    })()
  );
  for (k of items(at(g, "order"))) {
    node = at(nodes, k);
    if (nonempty(get(node, "proof"))) {
      done.push(k);
    } else if (nonempty(get(node, "needsProof"))) {
      missing.push(k);
    } else if (!has(held, k)) {
      need2 = Array.from(
        (function* () {
          for (const dep of items(at(node, "after"))) {
            if (!!nonempty(get(at(nodes, dep), "proof"))) continue;
            yield dep;
          }
        })()
      );
      if (nonempty(need2)) {
        waiting[k] = need2;
      } else if (!nonempty(blocked) && !has(roles, at(node, "role"))) {
        ready2.push(k);
      }
    }
  }
  sort(ready2, { key: (k2) => -at(at(nodes, k2), "remaining") });
  selected2 = [];
  for (k of items(ready2)) {
    role = at(at(nodes, k), "role");
    if (has(roles, role)) {
      continue;
    }
    add(roles, role);
    selected2.push(k);
  }
  return {
    graph: {
      advisory: true,
      ready: selected2,
      done,
      waiting,
      needsProof: missing,
      active: Array.from(
        (function* () {
          for (const k2 of items(held)) {
            if (!has(nodes, k2)) continue;
            yield k2;
          }
        })()
      )
    }
  };
}

// scheduler/devcheck.ts
var FRONT = "前端工程师";
var BACK = "后端工程师";
var ROLES2 = /* @__PURE__ */ new Set([FRONT, BACK]);
function eligible(t) {
  return chain(
    () => get(t, "mode") === "delivery",
    () => get(get(t, "workspace", {}), "mode") === "write",
    () => has(["build", "fix"], get(t, "stage")),
    () => !nonempty(get(t, "verification")),
    () => !has(["verify", "research", "maintenance"], get(get(t, "strategy", {}), "workType"))
  );
}
function configure(t, x) {
  let kind2;
  if (!has(x, "integration")) {
    return null;
  }
  kind2 = at(x, "integration");
  require2(
    has(["ui", "api", "source"], kind2) && get(get(t, "workspace", {}), "mode") === "write" && get(x, "verification", "independent") === "independent",
    "integration 仅用于独立验收前的代码任务，填 ui、api 或 source"
  );
  require2(
    kind2 !== "api" || !any(
      (function* () {
        for (const c of items(values2(get(t, "cases", {})))) {
          yield at(c, "via") === "ui";
        }
      })()
    ),
    "有页面用例时由前端牵头"
  );
  if (kind2 === "source") {
    t["sourceReason"] = safe(get(x, "sourceReason"));
    require2(
      !any(
        (function* () {
          for (const c of items(values2(get(t, "cases", {})))) {
            yield has(["ui", "api"], at(c, "via"));
          }
        })()
      ),
      "真实页面或接口用例不能降为纯源码验证"
    );
  }
  t["integration"] = kind2;
  return null;
}
function kind(t) {
  let via;
  via = new Set(
    (function* () {
      for (const c of items(values2(get(t, "cases", {})))) {
        yield at(c, "via");
      }
    })()
  );
  if (has(via, "ui")) {
    return "ui";
  }
  if (has(via, "api")) {
    return get(t, "integration") === "ui" ? "ui" : "api";
  }
  if (nonempty(get(t, "integration"))) {
    return at(t, "integration");
  }
  if (equal(via, /* @__PURE__ */ new Set(["source"]))) {
    return "source";
  }
  return has(get(t, "developers", {}), FRONT) ? "ui" : "api";
}
function owner(t) {
  return kind(t) === "ui" ? FRONT : BACK;
}
function current(t) {
  let w;
  w = at(t, "workspace");
  return {
    head: at(w, "head"),
    version: at(t, "version"),
    path: get(w, "path"),
    environment: at(t, "environment"),
    rounds: at(t, "rounds"),
    criteria: list(at(t, "criteria")),
    cases: sorted([get(t, "cases", {})], {})
  };
}
function fresh(t, check_artifacts = true) {
  let c, p, values3;
  p = get(t, "smoke", {});
  if (!nonempty(p) || !matchesSmoke(t) || !equal(at(p, "via"), kind(t))) {
    return false;
  }
  values3 = get(at(p, "observed"), "components", [at(p, "observed")]);
  try {
    const stamps = processStamps(values3.filter((v) => Object.hasOwn(v, "pid")).map((v) => v.pid));
    for (c of items(values3)) {
      if (has(c, "pid") && !equal(stamps.get(at(c, "pid")), get(c, "stamp"))) {
        return false;
      }
      if (nonempty(check_artifacts) && has(c, "artifact") && !equal(digest2([Path(at(c, "artifact"))]), at(c, "digest"))) {
        return false;
      }
    }
    return true;
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    return false;
  }
  return null;
}
function changed(t) {
  let w;
  w = get(t, "workspace", {});
  return bool(
    first(
      () => get(t, "developers"),
      () => chain(
        () => get(w, "base"),
        () => !equal(get(w, "head"), get(t, "batchBase", at(w, "base")))
      )
    )
  );
}
function transfer_self(t) {
  let code, o, path2, proof2, results, role, v, w;
  v = get(t, "verification", {});
  if (get(v, "kind") !== "self") {
    return null;
  }
  role = at(v, "role");
  proof2 = get(t, "inlineProof", {});
  if (!nonempty(proof2)) {
    return null;
  }
  setdefault(t, "developers", {})[role] = {
    ref: at(proof2, "ref"),
    scope: at(t, "criteria"),
    summary: at(proof2, "evidence")
  };
  o = at(proof2, "observed");
  if (at(v, "validation") !== "runtime" || !equal(role, owner(t)) || !equal(at(proof2, "rounds"), at(t, "rounds")) || !equal(at(proof2, "version"), at(t, "version")) || nonempty(unfinished(t))) {
    return null;
  }
  results = get(get(t, "caseReport", {}), "results", {});
  if (any(
    (function* () {
      for (const v2 of items(values2(results))) {
        yield at(v2, "status") !== "PASS";
      }
    })()
  )) {
    return null;
  }
  if (any(
    (function* () {
      for (const [k, _case] of items(entries2(get(t, "cases", {})))) {
        yield first(
          () => !has(results, k),
          () => at(at(results, k), "status") !== "PASS",
          () => !equal(at(at(results, k), "via"), at(_case, "via"))
        );
      }
    })()
  )) {
    return null;
  }
  w = at(t, "workspace");
  path2 = Path(at(w, "path"));
  code = at(o, "code");
  if (!equal(
    subtract(changed_files(path2, at(code, "base")), set(get(w, "preserved", {}))),
    set(at(code, "files"))
  ) || !equal(file_states(path2, at(code, "files")), at(code, "files"))) {
    return null;
  }
  t["smoke"] = {
    baseline: current(t),
    ref: at(proof2, "ref"),
    role,
    via: kind(t),
    observed: record(
      (function* () {
        for (const [k, v2] of items(entries2(o))) {
          if (!(k !== "code")) continue;
          yield [k, v2];
        }
      })()
    ),
    evidence: at(proof2, "evidence")
  };
  t["lastSmoke"] = {
    status: "同版自测",
    role,
    evidence: at(proof2, "evidence"),
    ref: at(proof2, "ref")
  };
  return null;
}
function pending(t) {
  return chain(
    () => eligible(t),
    () => changed(t),
    () => kind(t) !== "source",
    () => !nonempty(fresh(t))
  );
}
function suggest(t) {
  let gaps2, ready2, role;
  if (nonempty(at(t, "jobs")) || !nonempty(pending(t)) || nonempty(get(t, "checkStop")) || nonempty(get(t, "handoffs")) || nonempty(get(t, "slotWait")) || nonempty(get(t, "accountWait")) || nonempty(get(t, "workspaceWait")) || at(t, "stage") === "fix" && nonempty(get(t, "repair")) && !nonempty(get(at(t, "repair"), "fixRef"))) {
    return null;
  }
  role = owner(t);
  gaps2 = unfinished(t);
  if (nonempty(gaps2)) {
    return { action: "dispatch", gaps: gaps2, note: "交原岗修复或补证，同名场景回传更正结果" };
  }
  if (has(["FAIL", "BLOCKED"], get(get(t, "lastSmoke", {}), "status"))) {
    return {
      action: "先修复或恢复环境",
      role,
      note: "按失败层退原岗。条件变化后再 joint，附 correction。"
    };
  }
  if (nonempty(get(t, "graph"))) {
    ready2 = get(get(preview(t), "graph", {}), "ready", []);
    if (nonempty(ready2)) {
      return { action: "核对就绪产物，开发齐备后 joint", ready: ready2, role };
    }
  }
  return {
    role,
    chat: get(get(t, "chats", {}), role, "new"),
    via: kind(t),
    head: at(at(t, "workspace"), "head"),
    action: "joint",
    note: "确认本轮开发交付齐备、服务就绪，再由原岗联调。缺陷先退原岗，不能冒充独立验收。"
  };
}
function prepare(t, x, prior) {
  if (has(x, "sharedLogic")) {
    require2(
      has(ROLES2, at(x, "role")) && isKind(at(x, "sharedLogic"), "bool") && has(["build", "fix"], at(t, "stage")),
      "sharedLogic 仅用于前后端开发"
    );
  }
  if (!nonempty(get(x, "jointCheck"))) {
    return null;
  }
  require2(nonempty(changed(t)), "先核对本次开发交付，纯测试请按 verify 办理");
  require2(
    at(x, "jointCheck") === true && nonempty(eligible(t)) && nonempty(pending(t)) && equal(at(x, "role"), owner(t)) && nonempty(get(t, "coordinatorChat")) && !nonempty(at(t, "jobs")) && !nonempty(get(t, "checkStop")) && !nonempty(subtract(set(waits(t)), /* @__PURE__ */ new Set([at(x, "job")]))) && !nonempty(get(x, "parentRef")) && !nonempty(get(x, "system")) && !nonempty(get(x, "buildTool")) && !nonempty(get(x, "sharedLogic")),
    "联调须待开发交付后由对应原岗单独实测，不改代码或构建"
  );
  require2(
    !nonempty(get(t, "repair")) || at(t, "stage") !== "fix" || nonempty(get(at(t, "repair"), "fixRef")),
    "先取得本轮修复回执"
  );
  require2(!nonempty(unfinished(t)), "公共逻辑回归未通过，请先交原岗处理");
  if (has(["FAIL", "BLOCKED"], get(get(t, "lastSmoke", {}), "status")) && !nonempty(prior)) {
    require2(nonempty(get(x, "correction")), "上轮未通过，先说明修复或环境变化 correction");
    safe(at(x, "correction"));
  }
  require2(get(x, "environmentMode", "exclusive") === "exclusive", "联调需独占已就绪的本地环境");
  require2(has([null, "read", "write", "create"], get(x, "dataMode")), "核实联调数据范围");
  if (!nonempty(prior)) {
    require2(
      equal(
        get(x, "chat", get(get(t, "chats", {}), at(x, "role"), "new")),
        get(get(t, "chats", {}), at(x, "role"), "new")
      ),
      "联调复用原岗聊天，技术中断走接管"
    );
    require2(
      all(
        (function* () {
          for (const key5 of items(get(x, "resources", []))) {
            yield startswith(key2(key5), ["data:", "slot:", "account:"]);
          }
        })()
      ),
      "联调不分配文件、构建或契约写入"
    );
  }
  x["environmentMode"] = "exclusive";
  return null;
}
function record3(t, j, x) {
  let evidence, field, merged2, prev, r, role, rows2, status3;
  role = at(j, "role");
  if (get(x, "navigation") !== null) {
    require2(
      role === "架构师" && nonempty(get(j, "ref")) && nonempty(get(x, "completed")),
      "改动导航只接收架构师的交付"
    );
    t["navigation"] = safe(at(x, "navigation"), 3e3);
  }
  if (nonempty(get(x, "services")) && any(
    (function* () {
      for (const v of items(values2(at(x, "services")))) {
        if (!isKind(v, "dict")) continue;
        yield first(
          () => has(["started", "restarted", "hot", "failed", "stopped"], get(v, "action")),
          () => has(["down", "degraded"], get(v, "state"))
        );
      }
    })()
  )) {
    pop(t, "smoke", null);
  }
  if (!nonempty(get(x, "completed")) || !nonempty(get(j, "ref"))) {
    return null;
  }
  if (get(x, "smokeStatus") !== null) {
    require2(nonempty(get(j, "jointCheck")), "只接收本次联调派工的状态");
  }
  if (nonempty(get(j, "jointCheck"))) {
    require2(
      !any(
        (function* () {
          for (const k of ["usage", "regression", "results", "sharedLogic"]) {
            yield has(x, k);
          }
        })()
      ),
      "联调回执仅传 smokeStatus 和 evidence，不计独立结果"
    );
    require2(
      has(["PASS", "FAIL", "BLOCKED"], get(x, "smokeStatus")),
      "联调填 smokeStatus 和 evidence，未证实用 BLOCKED"
    );
    status3 = at(x, "smokeStatus");
    evidence = safe(get(x, "evidence"), 500);
    if (status3 === "PASS") {
      require2(
        !any(
          (function* () {
            for (const r2 of items(
              values2(
                first(
                  () => get(x, "services"),
                  () => ({})
                )
              )
            )) {
              yield first(
                () => !isKind(r2, "dict"),
                () => has(["down", "degraded"], get(r2, "state")),
                () => get(r2, "action") === "failed"
              );
            }
          })()
        ),
        "本轮所需服务不可用时请按实际情况填 BLOCKED 或 FAIL"
      );
      require2(
        nonempty(get(j, "after")) && equal(at(j, "after"), get(j, "before")) && equal(get(j, "smokeBaseline"), current(t)) && equal(role, owner(t)),
        "缺少同一提交、环境及进程的联调前后观测"
      );
      t["smoke"] = {
        baseline: current(t),
        ref: at(j, "ref"),
        role,
        via: kind(t),
        observed: at(j, "after"),
        evidence
      };
    } else {
      pop(t, "smoke", null);
    }
    t["lastSmoke"] = { status: status3, role, evidence, ref: at(j, "ref") };
    return null;
  }
  if (!has(ROLES2, role) || !has(["build", "fix"], at(t, "stage")) || get(get(t, "workspace", {}), "mode") !== "write") {
    return null;
  }
  if (nonempty(get(j, "sharedLogic")) || nonempty(get(x, "sharedLogic")) || has(x, "regression")) {
    rows2 = get(x, "regression");
    require2(
      isKind(rows2, "list") && len(rows2) >= 2,
      "公共逻辑需列本次行为和至少一种相邻调用或原有行为"
    );
    for (r of items(rows2)) {
      require2(
        isKind(r, "dict") && equal(set(r), /* @__PURE__ */ new Set(["scenario", "expect", "actual", "status"])) && has(["PASS", "FAIL", "BLOCKED"], at(r, "status")),
        "逐项填 scenario、expect、actual、status"
      );
      for (field of ["scenario", "expect", "actual"]) {
        safe(at(r, field), 400);
      }
    }
    require2(
      equal(
        len(
          new Set(
            (function* () {
              for (const r2 of items(rows2)) {
                yield strip(at(r2, "scenario"));
              }
            })()
          )
        ),
        len(rows2)
      ),
      "各行要代表不同业务意图"
    );
    prev = get(setdefault(t, "regressions", {}), role, []);
    merged2 = record(
      (function* () {
        for (const r2 of items(plus(prev, rows2))) {
          yield [strip(at(r2, "scenario")), r2];
        }
      })()
    );
    at(t, "regressions")[role] = list(values2(merged2));
  }
  if (nonempty(unfinished(t))) {
    pop(t, "inlineProof", null);
  }
  if (nonempty(eligible(t))) {
    pop(t, "smoke", null);
    pop(t, "lastSmoke", null);
    setdefault(t, "developers", {})[role] = {
      ref: at(j, "ref"),
      summary: safe(
        first(
          () => get(x, "evidence"),
          () => at(x, "note")
        ),
        1e3
      ),
      commits: get(j, "commits", []),
      scope: first(
        () => get(j, "scope"),
        () => at(t, "criteria")
      )
    };
  }
  return null;
}
function unfinished(t) {
  return Array.from(
    (function* () {
      for (const rows2 of items(values2(get(t, "regressions", {})))) {
        for (const r of items(rows2)) {
          if (!(at(r, "status") !== "PASS")) continue;
          yield at(r, "scenario");
        }
      }
    })()
  );
}
function candidate(t, x) {
  let explicit, planned, via;
  require2(!nonempty(unfinished(t)), "公共逻辑回归尚未通过：" + join2("、", unfinished(t)));
  explicit = has(["ui", "api"], get(t, "integration"));
  planned = chain(
    () => get(t, "intakeId"),
    () => any(
      (function* () {
        for (const c of items(values2(get(t, "cases", {})))) {
          yield has(["ui", "api"], at(c, "via"));
        }
      })()
    )
  );
  if (nonempty(eligible(t)) && (nonempty(explicit) || nonempty(planned))) {
    require2(nonempty(changed(t)), "先完成本次开发交付。纯验收请走 verify 任务");
  }
  if (nonempty(eligible(t)) && nonempty(changed(t))) {
    via = kind(t);
    if (via === "source") {
      require2(get(x, "validation", "runtime") === "source", "纯源码任务需明确 source");
    } else if (get(x, "validation", "runtime") === "runtime" || nonempty(get(t, "integration")) || any(
      (function* () {
        for (const c of items(values2(get(t, "cases", {})))) {
          yield has(["ui", "api"], at(c, "via"));
        }
      })()
    )) {
      require2(
        get(x, "validation", "runtime") === "runtime" && nonempty(fresh(t)),
        "先用 act joint 派" + owner(t) + "完成当前版本真实联调，再独立验收"
      );
    }
  }
  return null;
}
function brief(t, j, result3) {
  let failed, role;
  role = at(j, "role");
  if (role === "架构师") {
    result3["navigationHint"] = "跨端设计按需在原稿列入口、调用链、既有能力、责任边界、相邻回归、未决点，回执附 navigation。";
  }
  if (!has(ROLES2, role)) {
    return null;
  }
  if (nonempty(get(t, "navigation"))) {
    result3["navigation"] = at(t, "navigation");
  }
  if (nonempty(get(j, "jointCheck"))) {
    pop(result3, "commit", null);
    pop(result3, "local", null);
    result3["jointCheck"] = {
      via: kind(t),
      baseline: at(j, "smokeBaseline"),
      handoff: get(t, "developers", {}),
      usage: record(
        (function* () {
          for (const [k, v] of items(entries2(get(t, "usage", {})))) {
            yield [k, at(v, "text")];
          }
        })()
      )
    };
    result3["goal"] = "先核服务与提交一致，再实测最短主路径。使用本次 ref 登记 observe before/after，回传 smokeStatus 与 evidence。不得改代码、重启或替代 QA。";
  } else if (has(["build", "fix"], at(t, "stage"))) {
    result3["validationHint"] = "先定向验证，交付按项目门禁补齐。公共逻辑变更按业务意图列 regression，单个缺陷不能代替相邻回归。";
    failed = Array.from(
      (function* () {
        for (const r of items(get(get(t, "regressions", {}), role, []))) {
          if (!(at(r, "status") !== "PASS")) continue;
          yield at(r, "scenario");
        }
      })()
    );
    if (nonempty(failed)) {
      result3["regressionGaps"] = failed;
    }
    if (nonempty(get(j, "sharedLogic")) || nonempty(failed)) {
      result3["regressionRequired"] = true;
    }
  }
  return null;
}

// scheduler/routing_policy.ts
var FIELDS = ["materials", "workType", "exposure"];
var DOCUMENTS = [
  "requirements",
  "prototype",
  "sql",
  "contract",
  "architecture",
  "plan",
  "baseline"
];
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
var VIEWS = {
  需求分析师: ["requirements", "prototype", "baseline"],
  前端工程师: ["requirements", "prototype", "contract", "plan", "baseline"],
  后端工程师: ["requirements", "sql", "contract", "plan", "baseline"],
  测试工程师: ["requirements", "prototype", "sql", "contract", "baseline"],
  文档工程师: ["requirements", "prototype", "contract", "baseline"]
};
var OUTPUT = {
  前端工程师: "交互与布局、实际请求和可见结果",
  后端工程师: "契约、数据和必要边界的实测结果",
  需求分析师: "范围、可观察验收项和剩余问题",
  架构师: "依据、取舍、落点、验证与回退",
  文档工程师: "与已验版本一致的交付位置",
  测试工程师: "同版逐项预期与实际，合并所有已知阻塞点"
};
var safe = safeText;
function options2(x) {
  let fields2;
  fields2 = plus(FIELDS, get(x, "workType") === "maintenance" ? ["operation", "branch", "newBranch"] : []);
  return record(
    (function* () {
      for (const k of items(fields2)) {
        if (!has(x, k)) continue;
        yield [k, at(x, k)];
      }
    })()
  );
}
function route(x) {
  let docs, entry, kind2, result3, risk;
  docs = get(x, "materials", {});
  require2(isKind(docs, "dict") && within(set(docs), set(DOCUMENTS)), "材料类型不在支持范围");
  docs = record(
    (function* () {
      for (const [k, v] of items(entries2(docs))) {
        yield [k, safe(v, 480)];
      }
    })()
  );
  kind2 = get(x, "workType", "delivery");
  risk = get(x, "exposure", "normal");
  require2(
    has(["delivery", "diagnose", "measure", "verify", "research", "amend", "maintenance"], kind2) && has(["low", "normal", "high"], risk),
    "核实工作类型及影响范围"
  );
  if (kind2 === "maintenance") {
    require2(
      has(["history", "createBranch", "inspect"], get(x, "operation")) && !nonempty(get(x, "smallBatch")) && risk !== "high" && !nonempty(get(x, "independentRequired")),
      "维护仅支持本地历史整理、从当前 HEAD 新建分支或核查"
    );
    result3 = {
      workType: kind2,
      entry: kind2,
      label: at(ENTRIES, kind2),
      materials: {},
      exposure: risk,
      operation: at(x, "operation"),
      branch: safe(get(x, "branch"), 150)
    };
    if (at(x, "operation") === "createBranch") {
      result3["newBranch"] = safe(get(x, "newBranch"), 150);
    }
    return result3;
  }
  entry = kind2 !== "delivery" ? kind2 : next(
    (function* () {
      for (const [k, entry2] of [
        ["plan", "implement"],
        ["architecture", "plan"],
        ["contract", "mapping"],
        ["sql", "mapping"],
        ["prototype", "prototype"],
        ["requirements", "gap"]
      ]) {
        if (!has(docs, k)) continue;
        yield entry2;
      }
    })(),
    "scope"
  );
  return { workType: kind2, exposure: risk, materials: docs, entry, label: at(ENTRIES, entry) };
}
function preview2(x) {
  let design, gates, independent2, r, result3, size;
  r = route(x);
  gates = policy(x);
  size = at(gates, "size");
  design = chain(
    () => at(r, "workType") === "research",
    () => get(x, "documentOnly") === true,
    () => at(r, "exposure") !== "high",
    () => !nonempty(get(x, "independentRequired")),
    () => !nonempty(get(x, "smallBatch")),
    () => get(x, "risk") !== "high"
  );
  independent2 = chain(
    () => !nonempty(design),
    () => first(
      () => at(r, "exposure") === "high",
      () => has(["L", "XL"], size),
      () => bool(get(x, "independentRequired"))
    )
  );
  result3 = {
    ...r,
    size,
    steps: at(gates, "steps"),
    independent: independent2,
    reuse: list(at(r, "materials"))
  };
  if (nonempty(design)) {
    update(result3, { verification: "design", role: "架构师", validation: "source" });
  }
  return result3;
}
function plan(t, x) {
  configure2(t, x);
  define(t, x);
  reasons(t, x);
  if (nonempty(get(x, "trial"))) {
    t["comparison"] = compare2(at(x, "trial"));
  }
  return null;
}
function reasons(t, x) {
  let reasons2;
  if (has(x, "jointReasons")) {
    reasons2 = at(x, "jointReasons");
    require2(isKind(reasons2, "list") && nonempty(reasons2), "关联验证填写实际影响点");
    t["jointReasons"] = sorted(
      [
        union(
          set(get(t, "jointReasons", [])),
          new Set(
            (function* () {
              for (const k of items(reasons2)) {
                yield safe(k, 120);
              }
            })()
          )
        )
      ],
      {}
    );
  }
  return null;
}
function configure2(t, x, criteria = null) {
  let ac, current2, key5, lst, values3;
  criteria = first(
    () => criteria,
    () => at(t, "criteria")
  );
  for (key5 of ["checks", "touches"]) {
    values3 = get(x, key5, {});
    require2(
      isKind(values3, "dict") && within(set(values3), set(criteria)),
      "按本次验收编号登记 " + key5
    );
    for ([ac, lst] of items(entries2(values3))) {
      require2(
        isKind(lst, "list") && nonempty(lst) && all(
          (function* () {
            for (const i of items(lst)) {
              yield isKind(i, "str");
            }
          })()
        ),
        "验收维度或影响点需要非空数组"
      );
      if (key5 === "checks") {
        require2(
          within(set(lst), /* @__PURE__ */ new Set(["logic", "layout", "flow", "result"])),
          "可用 logic、layout、flow 或 result"
        );
      }
      current2 = get(setdefault(t, key5, {}), ac, []);
      if (key5 === "checks" && equal(current2, ["result"])) {
        current2 = [];
      }
      at(t, key5)[ac] = list(
        unique([
          ...items(current2),
          ...(function* () {
            for (const k of items(lst)) {
              yield safe(k, 100);
            }
          })()
        ])
      );
    }
  }
  if (has(t, "checks")) {
    for (ac of items(criteria)) {
      setdefault(at(t, "checks"), ac, ["result"]);
    }
  }
  return null;
}
function begin(t, x) {
  t["strategy"] = route(x);
  require2(
    !(nonempty(get(x, "smallBatch")) && at(at(t, "strategy"), "exposure") === "high"),
    "高风险事项不加入小改合批"
  );
  if (nonempty(get(x, "intakeId")) || has(x, "checks")) {
    t["checks"] = {};
  }
  configure2(t, x);
  return null;
}
function reset2(t, x, next_batch = false) {
  let field, follow, key5, name;
  pop(t, "caseReport", null);
  pop(t, "casePlan", null);
  pop(t, "caseSource", null);
  pop(t, "usage", null);
  for (field of [
    "integration",
    "sourceReason",
    "developers",
    "smoke",
    "caseRestoration",
    "lastSmoke",
    "regressions",
    "navigation"
  ]) {
    pop(t, field, null);
  }
  if (nonempty(next_batch)) {
    pop(t, "cases", null);
  } else if (has(t, "cases")) {
    t["cases"] = record(
      (function* () {
        for (const [k, v] of items(entries2(at(t, "cases")))) {
          if (!(has(at(t, "criteria"), at(v, "ac")) && !has(get(x, "affected", []), at(v, "ac"))))
            continue;
          yield [k, v];
        }
      })()
    );
  }
  for (name of items(
    nonempty(next_batch) ? ["assessment", "sourceImpact", "jointReasons", "comparison"] : ["assessment", "comparison"]
  )) {
    pop(t, name, null);
  }
  if (nonempty(next_batch)) {
    for (name of ["touches", "checks"]) {
      pop(t, name, null);
    }
    follow = pop(t, "nextPolicy", {});
    t["strategy"] = route(follow);
    if (has(follow, "checks")) {
      t["checks"] = {};
    }
    configure2(t, follow, at(t, "nextBatch"));
  } else {
    if (has(t, "sourceImpact")) {
      t["sourceImpact"] = record(
        (function* () {
          for (const [k, ids] of items(entries2(at(t, "sourceImpact")))) {
            yield [
              k,
              Array.from(
                (function* () {
                  for (const a of items(ids)) {
                    if (!has(at(t, "criteria"), a)) continue;
                    yield a;
                  }
                })()
              )
            ];
          }
        })()
      );
    }
    for (key5 of ["touches", "checks"]) {
      if (has(t, key5)) {
        t[key5] = record(
          (function* () {
            for (const [k, v] of items(entries2(at(t, key5)))) {
              if (!has(at(t, "criteria"), k)) continue;
              yield [k, v];
            }
          })()
        );
      }
    }
    configure2(t, x);
  }
  return null;
}
function extend2(t, x, queued2) {
  let ac, target3;
  target3 = nonempty(queued2) ? setdefault(t, "nextPolicy", nonempty(get(t, "intakeId")) ? { checks: {} } : {}) : t;
  configure2(target3, x, at(x, "criteria"));
  if (has(target3, "checks")) {
    for (ac of items(nonempty(queued2) ? at(t, "nextBatch") : at(t, "criteria"))) {
      setdefault(at(target3, "checks"), ac, ["result"]);
    }
  }
  return null;
}
function track_scope(t, j) {
  let f, ids;
  if (nonempty(get(j, "jointCheck")) || !nonempty(get(t, "smallBatch")) || !has(["build", "fix"], at(t, "stage")) || !nonempty(get(j, "scope"))) {
    return null;
  }
  for (f of items(at(j, "resources"))) {
    if (nonempty(startswith(f, "file:"))) {
      ids = setdefault(setdefault(t, "sourceImpact", {}), f, []);
      extend(
        ids,
        (function* () {
          for (const i of items(at(j, "scope"))) {
            if (!!has(ids, i)) continue;
            yield i;
          }
        })()
      );
    }
  }
  return null;
}
function joint(t) {
  let ac, area, areas, groups, ids, k, path2, result3;
  groups = {};
  if (nonempty(get(t, "smallBatch"))) {
    for ([ac, areas] of items(entries2(get(t, "touches", {})))) {
      for (area of items(areas)) {
        setdefault(groups, area, []).push(ac);
      }
    }
    for ([path2, ids] of items(entries2(get(t, "sourceImpact", {})))) {
      if (len(ids) > 1) {
        extend(setdefault(groups, "共同文件 · " + rsplit(path2, "/", 1).at(-1), []), ids);
      }
    }
  }
  result3 = record(
    (function* () {
      for (const [k2, v] of items(entries2(groups))) {
        if (!(len(set(v)) > 1)) continue;
        yield [k2, list(unique(v))];
      }
    })()
  );
  for (k of items(get(t, "jointReasons", []))) {
    result3[k] = list(at(t, "criteria"));
  }
  return result3;
}
function engine(t, role, config3) {
  let args, deep, model, size, tier;
  size = get(get(t, "review", {}), "size");
  deep = first(
    () => has(["diagnose", "escalate"], at(t, "stage")),
    () => get(t, "rounds", 0) >= 2,
    () => role === "架构师",
    () => get(get(t, "strategy", {}), "workType") === "diagnose",
    () => get(get(t, "strategy", {}), "exposure") === "high",
    () => chain(
      () => has(["L", "XL"], size),
      () => at(t, "stage") === "plan"
    )
  );
  tier = nonempty(deep) ? "deep" : size === "S" || role === "文档工程师" ? "light" : "standard";
  args = [];
  model = first(
    () => get(get(config3, "profiles", {}), tier),
    () => ({})
  );
  if (role === "Worker" && nonempty(get(model, "model"))) {
    require2(
      nonempty(re.fullmatch("[a-zA-Z0-9][\\w.:/-]{0,120}", at(model, "model"))),
      "核对模型配置"
    );
    args = ["--model", at(model, "model")];
    if (nonempty(get(model, "effort"))) {
      require2(
        nonempty(re.fullmatch("[a-zA-Z0-9_-]{1,30}", str(at(model, "effort")))),
        "核对推理级别"
      );
      args = plus(args, ["--effort", safe(at(model, "effort"), 32)]);
    }
  }
  return { tier, args, source: nonempty(args) ? "configured" : "inherit" };
}
function scope2(t, x, role) {
  let ids;
  ids = get(x, "scope", at(t, "criteria"));
  require2(
    isKind(ids, "list") && nonempty(ids) && all(
      (function* () {
        for (const k of items(ids)) {
          yield has(at(t, "criteria"), k);
        }
      })()
    ) && equal(len(ids), len(set(ids))),
    "派工范围超出本批验收项"
  );
  if (at(t, "stage") === "test" && equal(role, get(t, "tester")) || nonempty(get(t, "verification")) && equal(role, at(at(t, "verification"), "role"))) {
    require2(equal(set(ids), set(at(t, "criteria"))), "实测和自测须覆盖当前完整验收范围");
  }
  return nonempty(get(x, "scope")) ? list(ids) : null;
}
function limit_worker(x, parent) {
  let ids, selected2;
  ids = get(parent, "scope");
  if (nonempty(ids)) {
    require2(within(set(setdefault(x, "scope", ids)), set(ids)), "辅助步骤超出主岗验收范围");
  }
  selected2 = get(parent, "include", get(VIEWS, at(parent, "role"), DOCUMENTS));
  require2(within(set(get(x, "include", [])), set(selected2)), "辅助步骤超出主岗材料范围");
  return null;
}
function brief2(t, j) {
  let awaiting, docs, failed, groups, ids, result3, review2, role, selected2, strategy, usage;
  ids = first(
    () => get(j, "scope"),
    () => at(t, "criteria")
  );
  strategy = get(t, "strategy", {});
  role = at(j, "role");
  selected2 = get(j, "include", get(VIEWS, role, DOCUMENTS));
  if (role === "Worker" && !has(j, "include")) {
    selected2 = [];
  }
  docs = record(
    (function* () {
      for (const [k, v] of items(entries2(get(strategy, "materials", {})))) {
        if (!has(selected2, k)) continue;
        yield [k, v];
      }
    })()
  );
  result3 = {
    criteria: ids,
    materials: docs,
    goal: get(OUTPUT, role, "本次子步骤的事实与证据"),
    engine: get(j, "engine", {}),
    stage: at(t, "stage"),
    operations: "Jenkins/K8s 只读。需更新先交本单负责人逐次询问用户。"
  };
  if (get(strategy, "workType") === "maintenance") {
    update(result3, {
      goal: "原生 Git 仅按授权维护，保留索引与本地修改，不改业务、不推送、不切分支。回传实际 HEAD、提交清单及一致性证据。",
      maintenance: record(
        (function* () {
          for (const [k, v] of items(entries2(at(t, "maintenance")))) {
            if (!(k !== "index")) continue;
            yield [k, v];
          }
        })()
      )
    });
    return result3;
  }
  if (has(["前端工程师", "后端工程师"], role) && has(["build", "fix"], at(t, "stage")) && get(get(t, "workspace", {}), "mode") === "write") {
    result3["commit"] = "有提交授权时由本岗在 release 前用 rd.cjs commit <ref> 按功能分批本地提交，限定本岗文件。单岗自测先完成前后观测。";
    result3["local"] = "本机项目更新无需另问。按派工独占环境后按需启停，回传版本、主路径实测和未验项。联调复用本单原岗。";
  }
  if (equal(role, OPS)) {
    result3["goal"] = j.restartFor ? "仅执行本机重启验证，按 localRestart 核实后重启同一产物，保留原始参数并反馈 services。" : "本机组件先核版本、进程、健康和现有回执，只更新有差异的组件。按 context-manager 回传 services。远程只读。";
    result3["materials"] = {};
  }
  if (nonempty(get(t, "services"))) {
    result3["services"] = services(t);
  }
  if (nonempty(get(t, "cases")) && !equal(role, OPS)) {
    result3["cases"] = record(
      (function* () {
        for (const [k, v] of items(entries2(at(t, "cases")))) {
          if (!has(ids, at(v, "ac"))) continue;
          yield [k, v];
        }
      })()
    );
  }
  if (nonempty(get(j, "accountPool"))) {
    result3["loginRule"] = "仅在内存使用本次已分配身份，禁止输出账号池、登录参数和表单值。无法安全填充则报告阻塞。";
  }
  if (role === "测试工程师" && at(t, "stage") === "test") {
    usage = record(
      (function* () {
        for (const [k, v] of items(entries2(get(t, "usage", {})))) {
          if (!nonempty(intersection(set(ids), at(v, "ac")))) continue;
          yield [k, at(v, "text")];
        }
      })()
    );
    if (nonempty(usage)) {
      result3["usage"] = usage;
    } else if (nonempty(get(get(t, "caseSource", {}), "usage"))) {
      result3["usage"] = at(at(t, "caseSource"), "usage");
    }
    result3["goal"] = "按用例先走真实主路径，回传操作、预期、实际和证据。默认黑盒，阻塞先反馈，源码定位交开发岗。页面必验动作缺证不得报通过。";
  }
  if (has(["前端工程师", "测试工程师"], role)) {
    result3["browser"] = "涉及网页才用。遵守项目指定工具和账号池。普通页面优先 Orca 内置浏览器，固定 --page，按需独立 Profile，用完回收。不重建浏览器框架。";
  }
  review2 = get(t, "review", {});
  awaiting = next(
    (function* () {
      for (const s of items(get(review2, "steps", []))) {
        if (!!has(get(review2, "accepted", {}), s)) continue;
        yield s;
      }
    })(),
    null
  );
  if (at(t, "stage") === "plan" && role === "前端工程师" && (has(["prototype", "experience"], awaiting) || !nonempty(get(review2, "steps")) && has(["delivery", "amend"], get(strategy, "workType", "delivery")) && (has(docs, "prototype") || nonempty(get(review2, "hasUI"))))) {
    result3["prototype"] = {
      runner: "原型自检优先 Orca 原生命令，项目指定工具优先。",
      steps: "如需制作原型，实际点击主路径，核对关键结果、明显错位和控制台后直接交用户确认。按明确要求补查，不写测试套件、不派测试。",
      guide: "~/.agents/skills/prototype-design/SKILL.md"
    };
    if (!has(j, "include") && has(get(strategy, "materials", {}), "architecture")) {
      at(result3, "materials")["architecture"] = at(at(strategy, "materials"), "architecture");
    }
  }
  if (nonempty(get(t, "checks"))) {
    result3["checks"] = record(
      (function* () {
        for (const k of items(ids)) {
          yield [k, get(at(t, "checks"), k, ["result"])];
        }
      })()
    );
  }
  if (has(["test", "fix", "diagnose"], at(t, "stage")) && nonempty(get(t, "repair"))) {
    failed = at(at(t, "repair"), "failed");
    result3["focus"] = Array.from(
      (function* () {
        for (const k of items(ids)) {
          if (!(has(failed, k) || any(
            (function* () {
              for (const g of items(values2(joint(t)))) {
                yield chain(
                  () => has(g, k),
                  () => intersect(set(g), set(failed))
                );
              }
            })()
          )))
            continue;
          yield k;
        }
      })()
    );
  }
  if (has(["test", "fix"], at(t, "stage")) || nonempty(get(t, "verification"))) {
    groups = record(
      (function* () {
        for (const [k, v] of items(entries2(joint(t)))) {
          if (!nonempty(intersect(set(v), set(ids)))) continue;
          yield [k, v];
        }
      })()
    );
    if (nonempty(groups)) {
      result3["joint"] = groups;
    }
  }
  brief(t, j, result3);
  return result3;
}
function compact(t, j, out) {
  update(out, brief2(t, j));
  if (has(out, "workspace")) {
    out["workspace"] = record(
      (function* () {
        for (const [k, v] of items(entries2(at(out, "workspace")))) {
          if (!has(["kind", "path", "mode", "branch", "head", "base"], k)) continue;
          yield [k, v];
        }
      })()
    );
  }
  if (has(out, "skillVersion")) {
    out["skillVersion"] = record(
      (function* () {
        for (const [k, v] of items(entries2(at(out, "skillVersion")))) {
          if (!(k !== "files")) continue;
          yield [k, v];
        }
      })()
    );
  }
  out["instruction"] = first(
    () => get(j, "instruction"),
    () => get(get(j, "checkpoint", {}), "next", "")
  );
  return out;
}
function assess(t, x) {
  let actual, checks, entries3, failed, groups, key5, needed, outcome2, passed, required3, union2, v;
  outcome2 = at(x, "result");
  actual = get(x, "observations", {});
  union2 = get(x, "jointEvidence", {});
  require2(isKind(actual, "dict") && isKind(union2, "dict"), "按验收编号和关联点提供证据");
  needed = get(t, "checks", {});
  groups = joint(t);
  require2(
    within(set(actual), set(at(t, "criteria"))) && within(set(union2), set(groups)),
    "证据不属于本轮验收范围"
  );
  for ([key5, entries3] of items(entries2(actual))) {
    require2(
      isKind(entries3, "dict") && nonempty(entries3) && within(set(entries3), /* @__PURE__ */ new Set(["logic", "layout", "flow", "result"])),
      "验收维度不正确"
    );
    for (v of items(values2(entries3))) {
      safe(v, 500);
    }
  }
  for (v of items(values2(union2))) {
    safe(v, 500);
  }
  if (outcome2 === "PASS") {
    for ([key5, checks] of items(entries2(needed))) {
      required3 = subtract(set(checks), /* @__PURE__ */ new Set(["result"]));
      require2(
        within(required3, set(get(actual, key5, {}))),
        str(key5) + " 尚缺 " + join2(",", sorted([subtract(required3, set(get(actual, key5, {})))], {}))
      );
      if (len(needed) > 1 && !nonempty(required3)) {
        require2(has(actual, key5), str(key5) + " 缺可核实结果");
      }
    }
    require2(
      equal(set(groups), set(union2)),
      "待补本轮关联验证 · " + join2("、", subtract(set(groups), set(union2)))
    );
  }
  ;
  [passed, failed] = [get(x, "passed", []), get(x, "failed", [])];
  require2(
    isKind(passed, "list") && isKind(failed, "list") && within(set(plus(passed, failed)), set(at(t, "criteria"))),
    "核对本批验收编号"
  );
  require2(!nonempty(intersect(set(passed), set(failed))), "同一项不能同时通过和失败");
  t["assessment"] = {
    result: outcome2,
    candidate: at(t, "candidate"),
    version: at(t, "version"),
    testRef: get(t, "testRef"),
    observations: actual,
    jointEvidence: union2,
    failed: get(x, "failed", []),
    passed: get(x, "passed", [])
  };
  return null;
}
function compare2(x) {
  let metrics, option, opts, s, scores, weights;
  [metrics, opts] = [get(x, "metrics"), get(x, "options")];
  require2(
    isKind(metrics, "list") && 1 <= len(metrics) && len(metrics) <= 6 && isKind(opts, "list") && len(opts) === 2,
    "小试只比较两个可行方案和 1 至 6 个可测维度"
  );
  weights = Array.from(
    (function* () {
      for (const m of items(metrics)) {
        yield at(m, "weight");
      }
    })()
  );
  require2(
    all(
      (function* () {
        for (const w of items(weights)) {
          yield chain(
            () => isKind(w, "int"),
            () => 0 < w && w <= 100
          );
        }
      })()
    ) && equal(
      len(
        new Set(
          (function* () {
            for (const m of items(metrics)) {
              yield safe(at(m, "name"));
            }
          })()
        )
      ),
      len(metrics)
    ),
    "维度名称须唯一、权重为 1 至 100 整数"
  );
  scores = {};
  for (option of items(opts)) {
    s = at(option, "scores");
    require2(
      isKind(s, "list") && equal(len(s), len(weights)) && all(
        (function* () {
          for (const v of items(s)) {
            yield chain(
              () => isKind(v, "int"),
              () => 1 <= v && v <= 5
            );
          }
        })()
      ),
      "按相同量表打分 1 至 5"
    );
    safe(at(option, "proof"));
    scores[safe(at(option, "name"), 64)] = sum(
      (function* () {
        for (const [a, b] of items(zip(s, weights))) {
          yield a * b;
        }
      })()
    );
  }
  require2(len(scores) === 2, "请给两个不同的方案");
  return {
    scores,
    preferred: len(set(values2(scores))) > 1 ? max([scores], { key: (key5) => get(scores, key5) }) : null
  };
}

// scheduler/ops_guard.ts
var OPS2 = ["ops-review", "ops-take", "ops-result", "ops-drop"];
var ACTS = {
  jenkins: { deploy: "构建并部署", rebuild: "重新构建并部署", configure: "修改流水线" },
  k8s: { restart: "重启", deploy: "更新镜像", rollback: "回滚", scale: "调整副本", configure: "修改配置" }
};
var POLICY = "read-only / explicit-confirmation";
var FIELDS2 = ["targetEnv", "system", "component", "operation", "revision", "change", "impact"];
var BASE = /* @__PURE__ */ new Set(["event", "op", "rev", "item", "version"]);
function dispatch_guard(x) {
  let key5, kind2, labels, reserved, value;
  if (get(x, "op") !== "reserve") {
    return null;
  }
  if (has(["jenkins", "k8s", "kubesphere", "kubernetes"], lower(strip(str(get(x, "system", "")))))) {
    require2(
      get(x, "environmentMode") === "read" && get(x, "dataMode") !== "write",
      "岗位管理站点仅可只读核查"
    );
  }
  reserved = /* @__PURE__ */ new Set([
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
  labels = [str(get(x, "buildTool", "")), str(get(x, "environmentMode", ""))];
  for (key5 of items(
    first(
      () => get(x, "resources", []),
      () => []
    )
  )) {
    ;
    [kind2, , value] = partition(str(key5), ":");
    labels.push(kind2);
    if (has(["service", "builder"], casefold(strip(kind2)))) {
      labels.push(at(split(value, "/"), 0));
    }
  }
  require2(
    !any(
      (function* () {
        for (const a of items(labels)) {
          yield has(reserved, casefold(strip(a)));
        }
      })()
    ) && !nonempty(
      intersect(set(x), /* @__PURE__ */ new Set(["operation", "ops", "permit", "deploy", "opsApproval"]))
    ),
    "岗位只读核查 Jenkins/K8s。实际变更由本单负责人在原卡逐次询问用户，使用 ops-review，不通过 reserve 授权"
  );
  return null;
}
function target2(db, t, x) {
  let deployment, e, job, p, s, system;
  require2(
    within(
      set(x),
      union(
        union(BASE, set(FIELDS2)),
        at(x, "op") === "ops-take" ? /* @__PURE__ */ new Set(["request"]) : set()
      )
    ),
    "变更申请仅允许登记指定字段"
  );
  p = record(
    (function* () {
      for (const k of items(FIELDS2)) {
        yield [k, safe(get(x, k), has(["change", "impact"], k) ? 240 : 128)];
      }
    })()
  );
  system = at(p, "system");
  require2(
    has(ACTS, system) && has(at(ACTS, system), at(p, "operation")),
    "未知系统或动作，请核对变更范围"
  );
  require2(has(["backend", "frontend"], at(p, "component")), "逐项确认目标组件");
  e = lookup(db, {
    projectId: at(t, "projectId"),
    environment: at(p, "targetEnv"),
    system
  });
  s = at(at(e, "systems"), system);
  require2(
    at(s, "access") === "read-only" && at(s, "mutation") === "ask-each-time",
    "站点配置不允许按次确认，保持只读"
  );
  update(p, { projectId: at(t, "projectId"), site: at(s, "entry"), entry: at(e, "entry") });
  if (system === "jenkins") {
    job = get(get(s, "jobs", {}), at(p, "component"));
    require2(
      nonempty(job) && !nonempty(intersection(/* @__PURE__ */ new Set([".", ".."]), split(job, "/"))) && nonempty(re.fullmatch("(?:/job/[A-Za-z0-9_.-]+)+/", job)),
      "缺少已登记的 Jenkins 作业"
    );
    require2(
      nonempty(re.fullmatch("[a-fA-F0-9]{40}|[a-fA-F0-9]{64}", at(p, "revision"))),
      "使用完整目标 Git 提交或配置摘要，不用浮动分支代替版本"
    );
    update(p, {
      job,
      branchParameter: get(s, "branchParameter"),
      release: get(get(s, "release", {}), at(p, "component"))
    });
  } else {
    deployment = get(get(s, "workloads", {}), at(p, "component"));
    require2(
      nonempty(deployment) && all(
        (function* () {
          for (const k of ["cluster", "namespace", "workspace"]) {
            yield get(s, k);
          }
        })()
      ),
      "此环境没有对应工作负载，禁止推测"
    );
    require2(
      nonempty(re.fullmatch("(?:sha256:)?[0-9a-fA-F]{64}", at(p, "revision"))),
      "使用完整目标镜像或配置摘要，重启、扩缩容用现有版本摘要"
    );
    update(p, {
      cluster: at(s, "cluster"),
      namespace: at(s, "namespace"),
      workspace: at(s, "workspace"),
      deployment
    });
  }
  return p;
}
function ask(db, t, x) {
  let a, dest, p;
  require2(
    nonempty(get(t, "projectId")) && nonempty(get(t, "coordinatorChat")) && nonempty(get(t, "run")) && get(t, "mode") === "delivery" && has(["plan", "build", "fix", "test"], at(t, "stage")) && !nonempty(get(t, "changeDraft")) && !nonempty(get(t, "recoveryLimit")) && !nonempty(get(t, "verification")) && !nonempty(pending2(t)) && !nonempty(prerequisites(t, rows(db))),
    "实际环境变更需绑定交付事项、项目和协调人，先处理依赖、待审事项及单岗验证"
  );
  require2(
    !nonempty(get(t, "opsGrant")) && !nonempty(get(t, "opsRunning")),
    "已有本次授权或未核实的操作，先对账"
  );
  p = target2(db, t, x);
  dest = first(
    () => get(p, "job"),
    () => join2(
      "/",
      (function* () {
        for (const k of ["workspace", "cluster", "namespace", "deployment"]) {
          yield at(p, k);
        }
      })()
    )
  );
  a = {
    artifact: str(at(p, "projectId")) + " · " + str(at(p, "targetEnv")) + " · " + str(at(p, "entry")) + " · " + str(at(p, "site")) + " · " + str(dest) + " · " + str(at(p, "revision")),
    note: str(at(at(ACTS, at(p, "system")), at(p, "operation"))) + " · " + str(at(p, "component")) + " · " + str(at(p, "change")) + "。影响为 " + str(at(p, "impact")) + "。仅本次，重试需重问。"
  };
  start(t, a, "operations", {
    target: p,
    coordinator: at(t, "coordinatorChat"),
    run: at(t, "run"),
    candidate: get(t, "candidate", "")
  });
  return null;
}
function decided(t, a, choice) {
  require2(
    equal(at(t, "coordinatorChat"), at(a, "coordinator")) && equal(at(t, "run"), at(a, "run")),
    "负责人或 Run 变化，重新确认"
  );
  if (choice === "approve") {
    t["opsGrant"] = {
      request: at(a, "id"),
      target: at(a, "target"),
      version: at(a, "version"),
      candidate: at(a, "candidate"),
      coordinator: at(a, "coordinator"),
      run: at(a, "run"),
      stage: at(a, "prior"),
      approvedAt: time.time()
    };
    t["next"] = "本次变更获准。核对现场后用 ops-take 一次，未执行不能报成功";
  } else {
    t["next"] = "本次不更新环境，保留原需求。若需调整范围须重问";
  }
  return null;
}
function busy(t) {
  return first(
    () => get(t, "opsRunning"),
    () => get(t, "opsGrant")
  );
}
function apply(db, t, x, data) {
  let active2, grant, op, other, p, request2, services2;
  op = at(x, "op");
  if (op === "ops-review") {
    return ask(db, t, x);
  }
  request2 = val(x, "request");
  if (op === "ops-result") {
    require2(
      within(set(x), union(BASE, /* @__PURE__ */ new Set(["request", "outcome", "note"]))) && equal(get(get(t, "opsRunning", {}), "request"), request2),
      "仅本次已取用操作可核对结果"
    );
    require2(
      has(["succeeded", "failed", "not-started"], get(x, "outcome")),
      "结果未知请先只读核对，禁止重发"
    );
    t["next"] = safe(get(x, "note"));
    t["lastOperation"] = { ...pop(t, "opsRunning"), outcome: at(x, "outcome"), evidence: at(t, "next") };
    return null;
  }
  grant = get(t, "opsGrant");
  require2(
    nonempty(grant) && equal(at(grant, "request"), request2),
    "未获本次明确确认、请求失效或已取用，请先核对原卡"
  );
  if (op === "ops-drop") {
    require2(within(set(x), union(BASE, /* @__PURE__ */ new Set(["request", "note"]))), "仅记录放弃原因");
    t["next"] = safe(get(x, "note"));
    pop(t, "opsGrant");
    return null;
  }
  p = target2(db, t, x);
  require2(
    equal(at(grant, "target"), p) && all(
      (function* () {
        for (const k of ["version", "run", "stage", "candidate"]) {
          yield equal(at(grant, k), get(t, k));
        }
      })()
    ) && equal(at(grant, "coordinator"), at(t, "coordinatorChat")) && !nonempty(get(t, "jobs")) && !nonempty(waits(t)) && !nonempty(get(t, "checkStop")) && !nonempty(prerequisites(t, data)),
    "目标、版本或执行现场变化，禁止沿用批准"
  );
  require2(
    0 <= subtract(time.time(), at(grant, "approvedAt")) && subtract(time.time(), at(grant, "approvedAt")) <= 900,
    "本次确认超过 15 分钟，放弃后重新询问"
  );
  services2 = locks(db, p);
  for (other of items(data)) {
    active2 = plus(
      Array.from(
        (function* () {
          for (const j of items(values2(get(other, "jobs", {})))) {
            yield at(j, "resources");
          }
        })()
      ),
      fences([other])
    );
    if (nonempty(get(other, "opsRunning"))) {
      active2.push(at(at(other, "opsRunning"), "resources"));
    }
    require2(
      !any(
        (function* () {
          for (const a of items(services2)) {
            for (const group of items(active2)) {
              for (const b of items(group)) {
                yield overlap(a, b);
              }
            }
          }
        })()
      ),
      "目标环境正在使用，先等待释放"
    );
  }
  t["opsRunning"] = { ...pop(t, "opsGrant"), resources: services2, takenAt: now() };
  t["next"] = "仅本单负责人可按已确认范围执行一次，结果未知先对账，不重发";
  return null;
}
function locks(db, p) {
  let cfg;
  cfg = select(db, at(p, "projectId"), at(p, "targetEnv"));
  return Array.from(
    (function* () {
      for (const v of ["env/" + at(p, "targetEnv"), ...items(at(cfg, "services"))]) {
        yield key2("service:" + v);
      }
    })()
  );
}
function guard(t, x) {
  let ok;
  dispatch_guard(x);
  if (nonempty(busy(t))) {
    ok = nonempty(get(t, "opsRunning")) ? /* @__PURE__ */ new Set(["sync", "note", "ops-result"]) : /* @__PURE__ */ new Set(["sync", "note", "ops-drop", "ops-take", "cancel"]);
    require2(
      has(ok, at(x, "op")),
      "当前有待取用授权或执行结果待核对。未执行用 ops-drop 放弃，已取用用 ops-result 登记事实"
    );
    if (at(x, "op") === "cancel") {
      pop(t, "opsGrant", null);
    }
  }
  return null;
}

// scheduler/environments.ts
function origin(value) {
  let u;
  u = urlsplit(value);
  require2(
    has(["https", "http"], u.scheme) && nonempty(u.hostname) && u.username === null && u.password === null,
    "请输入明确的 HTTP(S) 站点"
  );
  return plus(u.scheme + "://", lower(u.netloc));
}
function select(db, pid, name = null) {
  let cfg, _default, e, rows2;
  _default = at(at(at(config(db), "projects"), pid), "environment");
  cfg = config(db, "environments");
  name = first(
    () => name,
    () => _default
  );
  rows2 = get(cfg, "environments", {});
  require2(
    has(rows2, name) && (!nonempty(get(at(rows2, name), "projects")) || has(at(at(rows2, name), "projects"), pid)) && (equal(name, _default) || has(get(at(rows2, name), "projects", []), pid)),
    "环境未登记或与项目不符"
  );
  e = at(rows2, name);
  require2(
    get(e, "mode") === "single" && nonempty(get(e, "services")),
    "环境必须有可协调的服务"
  );
  return e;
}
function lookup(db, x) {
  let base, cfg, _default, e, ids, item, k, key5, matches, name, pid, prop, result3, source2, system;
  pid = match2(db, at(x, "projectId"));
  cfg = config(db, "environments");
  _default = at(at(at(config(db), "projects"), pid), "environment");
  ids = Array.from(
    (function* () {
      for (const [k2, v] of items(entries2(at(cfg, "environments")))) {
        if (!(equal(k2, _default) || has(get(v, "projects", []), pid))) continue;
        yield k2;
      }
    })()
  );
  name = get(x, "environment");
  if (has(x, "entry")) {
    matches = Array.from(
      (function* () {
        for (const k2 of items(ids)) {
          if (!equal(origin(at(select(db, pid, k2), "entry")), origin(at(x, "entry")))) continue;
          yield k2;
        }
      })()
    );
    require2(
      len(matches) === 1 && (!nonempty(name) || equal(name, at(matches, 0))),
      "入口不唯一或与环境不符，先核对项目及实际运行站点"
    );
    name = at(matches, 0);
  }
  if (!nonempty(name)) {
    return {
      projectId: pid,
      default: _default,
      choices: Array.from(
        (function* () {
          for (const k2 of items(ids)) {
            yield { environment: k2, entry: origin(at(select(db, pid, k2), "entry")) };
          }
        })()
      )
    };
  }
  e = select(db, pid, name);
  result3 = {
    projectId: pid,
    environment: name,
    entry: origin(at(e, "entry")),
    services: at(e, "services")
  };
  if (has(get(cfg, "upstreams", {}), name)) {
    result3["upstream"] = at(at(cfg, "upstreams"), name);
  }
  for (k of ["localAI", "nginx", "fallback", "note"]) {
    if (has(e, k)) {
      result3[k] = at(e, k);
    }
  }
  for ([key5, source2] of items(entries2(get(e, "systems", {})))) {
    if (nonempty(get(x, "system")) && !equal(key5, at(x, "system"))) {
      continue;
    }
    system = at(at(cfg, "systems"), at(source2, "site"));
    base = origin(at(system, "url"));
    item = { entry: base };
    if (has(["jenkins", "k8s"], key5)) {
      item["policy"] = POLICY;
      item["access"] = get(system, "access", "read-only");
      item["mutation"] = get(system, "mutation", "ask-each-time");
      for (k of ["cluster", "workspace"]) {
        if (has(system, k)) {
          item[k] = at(system, k);
        }
      }
      if (key5 === "jenkins") {
        for (k of ["branchParameter", "release"]) {
          if (has(source2, k)) {
            item[k] = at(source2, k);
          }
        }
      }
    }
    if (nonempty(get(system, "poolRef"))) {
      item["accountPool"] = origin(at(system, "poolRef"));
    }
    for (prop of [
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
    ]) {
      if (has(source2, prop)) {
        item[prop] = at(source2, prop);
      }
    }
    setdefault(result3, "systems", {})[key5] = item;
  }
  if (nonempty(get(x, "system"))) {
    require2(nonempty(get(result3, "systems")), "此环境未登记该系统，核实后再查");
  }
  return result3;
}

// scheduler/projects.ts
var require2 = ensure;
function home(db) {
  return Path(at(db.execute("PRAGMA database_list").fetchone(), 2)).parent;
}
function config(db, file = "projects") {
  let path2;
  path2 = joinPath(home(db), file + ".json");
  return nonempty(path2.is_file()) ? json.loads(path2.read_text({ encoding: "utf-8-sig" })) : {};
}
function get2(db, key5, _default = null) {
  let r;
  r = db.execute("SELECT data FROM config WHERE name=?", [key5]).fetchone();
  return nonempty(r) ? json.loads(at(r, 0)) : _default;
}
function put(db, key5, value) {
  db.execute("INSERT OR REPLACE INTO config VALUES(?,?)", [key5, json.dumps(value, { ensure_ascii: false })]);
  return null;
}
function tickets(db) {
  return record(
    (function* () {
      for (const [n, v] of items(db.execute("SELECT id,data FROM tickets"))) {
        yield [n, json.loads(v)];
      }
    })()
  );
}
function match2(db, name) {
  let candidates2, ids;
  function norm(s) {
    return casefold(re.sub("\\s+", "", rstrip(replace(s, "\\", "/"), "/")));
  }
  candidates2 = get(config(db), "projects", {});
  if (has(candidates2, name)) {
    return name;
  }
  ids = Array.from(
    (function* () {
      for (const [k, p] of items(entries2(candidates2))) {
        if (!has(
          new Set(
            (function* () {
              for (const z of [at(p, "name"), at(p, "root"), ...items(get(p, "aliases", []))]) {
                yield norm(z);
              }
            })()
          ),
          norm(name)
        ))
          continue;
        yield k;
      }
    })()
  );
  ensure(len(ids) === 1, "请明确项目或使用登记的完整目录");
  return at(ids, 0);
}
function registry(db, pid) {
  let env2, p;
  p = at(at(config(db), "projects"), pid);
  env2 = get(get(config(db, "environments"), "environments", {}), at(p, "environment"));
  ensure(nonempty(env2) && get(env2, "mode") === "single", "未登记单实例环境");
  ensure(!equal(at(p, "personalBranch"), at(p, "integrationBranch")), "个人分支和公共分支必须分开");
  ensure(nonempty(re.fullmatch("[a-zA-Z0-9_.-]+", pid)) && !has([".", ".."], pid), "项目 ID 无效");
  return { ...p, id: pid, runtime: env2 };
}
function bind(db, chat, key5) {
  let pid;
  ensure(
    !any(
      (function* () {
        for (const t of items(values2(tickets(db)))) {
          yield equal(get(t, "coordinatorChat"), chat);
        }
      })()
    ),
    "需求协调会话不能改为项目入口"
  );
  ensure(
    !any(
      (function* () {
        for (const [v] of items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
          yield equal(get(json.loads(v), "coordinatorChat"), chat);
        }
      })()
    ),
    "此会话正在受理需求"
  );
  pid = nonempty(key5) ? match2(db, key5) : null;
  put(db, "entry:" + chat, pid);
  put(db, "focus:" + chat, null);
  return { projectId: pid };
}
function focus(db, chat, n, source2) {
  let t;
  ensure(source2 === "user", "只有用户明确指向的消息才改变焦点");
  t = at(tickets(db), int(n));
  ensure(nonempty(get(t, "projectId")), "未绑定项目的历史单须先核实");
  ensure(has([null, at(t, "projectId")], get2(db, "entry:" + chat)), "不能改变项目专属入口的归属");
  put(db, "focus:" + chat, {
    item: at(t, "item"),
    version: at(t, "version"),
    projectId: at(t, "projectId")
  });
  return { focus: n };
}
function resolve4(db, chat, x) {
  let candidates2, f, fixed, intent2, matches, n, options5, own2, pid, ref, t, ts;
  ts = tickets(db);
  own2 = next(
    (function* () {
      for (const t2 of items(values2(ts))) {
        if (!equal(get(t2, "coordinatorChat"), chat)) continue;
        yield t2;
      }
    })(),
    {}
  );
  fixed = get2(db, "entry:" + chat);
  f = first(
    () => get2(db, "focus:" + chat),
    () => ({})
  );
  options5 = {
    clarify: true,
    choices: Array.from(
      (function* () {
        for (const [n2, t2] of items(entries2(ts))) {
          if (!(nonempty(get(t2, "projectId")) && (!nonempty(fixed) || equal(get(t2, "projectId"), fixed)) && !has(["done", "canceled"], at(t2, "stage")) && (has([get(t2, "entryChat"), get(t2, "coordinatorChat"), get(t2, "parentChat")], chat) || equal(n2, get(f, "item")))))
            continue;
          yield { item: n2, projectId: get(t2, "projectId"), title: at(t2, "title") };
        }
      })()
    )
  };
  intent2 = get(x, "intent", "follow");
  ensure(has(["follow", "new", "event", "query"], intent2), "意图无效");
  try {
    pid = nonempty(get(x, "projectId")) ? match2(db, at(x, "projectId")) : null;
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    return options5;
  }
  if (nonempty(pid) && nonempty(fixed) && !equal(pid, fixed)) {
    return options5;
  }
  if (intent2 === "event") {
    ref = get(x, "ref");
    matches = Array.from(
      (function* () {
        for (const [n2, t2] of items(entries2(ts))) {
          if (!(nonempty(ref) && (equal(ref, get(t2, "requestRef")) || equal(ref, get(t2, "run")) || any(
            (function* () {
              for (const j of items(values2(at(t2, "jobs")))) {
                yield equal(ref, get(j, "ref"));
              }
            })()
          ))))
            continue;
          yield n2;
        }
      })()
    );
    if (len(matches) !== 1 || nonempty(get(x, "item")) && !equal(at(x, "item"), at(matches, 0))) {
      return { ignore: true };
    }
    t = at(ts, at(matches, 0));
    if (nonempty(pid) && !equal(pid, get(t, "projectId")) || nonempty(get(x, "version")) && !equal(at(x, "version"), at(t, "version"))) {
      return { ignore: true };
    }
    return {
      item: at(t, "item"),
      projectId: get(t, "projectId"),
      coordinatorChat: get(t, "coordinatorChat"),
      version: at(t, "version")
    };
  }
  if (intent2 === "new") {
    pid = first(
      () => pid,
      () => fixed,
      () => get(f, "projectId"),
      () => get(own2, "projectId")
    );
    return nonempty(pid) ? { projectId: pid } : options5;
  }
  n = first(
    () => get(x, "item"),
    () => get(f, "item"),
    () => get(own2, "item")
  );
  if (nonempty(pid) && !nonempty(get(x, "item")) && !equal(get(get(ts, n, {}), "projectId"), pid)) {
    n = equal(get(own2, "projectId"), pid) ? get(own2, "item") : null;
  }
  if (nonempty(get(f, "intakeId")) && !nonempty(get(x, "item")) && (!nonempty(pid) || equal(get(f, "projectId"), pid))) {
    return { pending: at(f, "intakeId"), projectId: at(f, "projectId") };
  }
  if (!nonempty(n)) {
    candidates2 = Array.from(
      (function* () {
        for (const a of items(at(options5, "choices"))) {
          if (!((!nonempty(pid) || equal(at(a, "projectId"), pid)) && has(
            [
              get(at(ts, at(a, "item")), "parentChat"),
              get(at(ts, at(a, "item")), "entryChat")
            ],
            chat
          )))
            continue;
          yield at(a, "item");
        }
      })()
    );
    if (len(candidates2) !== 1) {
      return options5;
    }
    n = at(candidates2, 0);
  }
  t = get(ts, n, {});
  if (get(t, "stage") === "canceled" && intent2 === "follow") {
    return options5;
  }
  if (!nonempty(get(t, "projectId")) || !has(
    [null, get(t, "projectId")],
    first(
      () => pid,
      () => fixed
    )
  )) {
    return options5;
  }
  if (!nonempty(get(x, "item")) && nonempty(f) && equal(n, get(f, "item")) && !equal(at(t, "version"), get(f, "version")) && !equal(get(own2, "item"), n)) {
    return options5;
  }
  return {
    item: n,
    projectId: at(t, "projectId"),
    stage: at(t, "stage"),
    version: at(t, "version"),
    coordinatorChat: at(t, "coordinatorChat")
  };
}
var digest2 = fileDigest;
function guides(root) {
  let files, folder, name, names2, scripts, team2;
  root = Path(root);
  scripts = at(Path(entryFile).resolve().parents, 1);
  names2 = [
    "rd-orchestrator",
    "requirement-manager",
    "quality-gate",
    "progress-report",
    "task-recovery",
    "context-manager",
    "resource-manager"
  ];
  team2 = Array.from(
    (function* () {
      for (const k of items(names2)) {
        yield joinPath(joinPath(scripts.parent, k), "SKILL.md");
      }
    })()
  );
  for (name of [
    "prototype-design",
    "architecture-design",
    "implementation-plan",
    "approval-manager",
    "opensource-integration",
    "environment-diagnosis",
    "fault-diagnosis",
    "project-onboarding"
  ]) {
    extend(team2, joinPath(scripts.parent, name).rglob("*.md"));
  }
  team2 = plus(
    team2,
    plus(
      list(joinPath(scripts, "references").glob("*.md")),
      list(joinPath(scripts, "scripts").glob("*.cjs"))
    )
  );
  files = [joinPath(root, "AGENTS.md"), joinPath(root, "wiki/index.md")];
  for (folder of [".agents/skills", ".zcode/skills"]) {
    extend(files, joinPath(root, folder).glob("*/SKILL.md"));
  }
  files = sorted(
    [
      (function* () {
        for (const p of items(files)) {
          if (!nonempty(p.is_file())) continue;
          yield p;
        }
      })()
    ],
    {}
  );
  return {
    team: digest2(
      sorted(
        [
          (function* () {
            for (const p of items(team2)) {
              if (!nonempty(p.is_file())) continue;
              yield p;
            }
          })()
        ],
        {}
      )
    ),
    project: digest2(files),
    files: list(map(str, files))
  };
}
function assign2(db, t, x, data) {
  let env2, p, parent, pid, runtime;
  if (nonempty(get(t, "parentChat"))) {
    parent = next(
      (function* () {
        for (const a of items(data)) {
          if (!equal(get(a, "coordinatorChat"), at(t, "parentChat"))) continue;
          yield a;
        }
      })(),
      {}
    );
    t["entryChat"] = get(parent, "entryChat", at(t, "parentChat"));
  } else if (nonempty(get(t, "coordinatorChat"))) {
    t["entryChat"] = at(t, "coordinatorChat");
  }
  if (!nonempty(get(x, "projectId"))) {
    return null;
  }
  pid = match2(db, at(x, "projectId"));
  ensure(equal(match2(db, at(x, "project")), pid), "项目与项目编号冲突");
  p = registry(db, pid);
  env2 = first(
    () => get(x, "environment"),
    () => at(p, "environment")
  );
  runtime = select(db, pid, env2);
  update(p, { environment: env2, runtime });
  update(t, {
    projectId: pid,
    environment: env2,
    project: at(p, "name"),
    policyHash: fingerprint(p),
    skillVersion: guides(at(p, "root")),
    dataScope: str(pid) + "/item-" + str(at(t, "item")),
    attemptCount: 0
  });
  return null;
}
function fingerprint(p) {
  return hashlib.sha256(encode(json.dumps(p, { sort_keys: true }))).hexdigest();
}
function bound(db, t) {
  let p;
  p = registry(db, at(t, "projectId"));
  if (nonempty(get(t, "environment"))) {
    update(p, {
      environment: at(t, "environment"),
      runtime: select(db, at(t, "projectId"), at(t, "environment"))
    });
  }
  ensure(equal(at(t, "policyHash"), fingerprint(p)), "项目配置变化，先核实原工作区和分支策略");
  return p;
}

// scheduler/evolution.ts
var COLUMNS = ["summary", "decisions", "implementation", "risks", "nextSteps", "module"];
var REF = re.compile("(?:事项|关联|续|源自|基于|前单)\\s*#\\s*(\\d+)");
var DOC = re.compile("[\\w.-]{4,}\\.(?:md|docx|pdf|html|xlsx)\\b", re.I);
var SENSITIVE = re.compile(
  "(?i)bearer\\s+|(?:密码|密钥|口令|password|passwd|cookie|token|authorization|secret|api[_-]?key)\\s*[:=：]|sk-[\\w-]{12}|://[^/\\s]*@|https?://\\S+\\?"
);
var IDENTITY = re.compile(
  "(?i)\\b(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:msg|run|ctx)_[\\w-]+)\\b"
);
function clean(s, size = 400) {
  s = join2(
    " ",
    split(
      str(
        first(
          () => s,
          () => ""
        )
      )
    )
  );
  if (nonempty(SENSITIVE.search(s))) {
    return "敏感字段已省略";
  }
  s = IDENTITY.sub("", s);
  return re.sub("(?i)[a-z]:[\\\\/](?:[^\\s,，;；]+[\\\\/])+([^\\\\/\\s,，;；]+)", "\\1", s).slice(0, size);
}
function extra(x) {
  let data, f, k, p, v;
  data = get(x, "deliverySummary", {});
  require2(
    isKind(data, "dict") && within(set(data), union(set(COLUMNS), /* @__PURE__ */ new Set(["files"]))),
    "交付摘要字段无效"
  );
  for ([k, v] of items(entries2(data))) {
    if (k === "files") {
      require2(isKind(v, "list") && len(v) <= 16, "只交关键文件");
      for (f of items(v)) {
        safe(f, 240);
        p = PureWindowsPath(f);
        require2(
          !nonempty(p.anchor) && !has(p.parts, "..") && !nonempty(SENSITIVE.search(f)),
          "交付文件请写仓库相对路径"
        );
      }
    } else {
      safe(v, 480);
      require2(
        !nonempty(SENSITIVE.search(v)) && !nonempty(IDENTITY.search(v)),
        "摘要不写登录信息或会话标识"
      );
    }
  }
  return data;
}
function references(t) {
  let parents, s;
  parents = nonempty(get(t, "relatedItem")) ? /* @__PURE__ */ new Set([at(t, "relatedItem")]) : set();
  for (s of [get(t, "title", ""), ...items(values2(get(get(t, "strategy", {}), "materials", {})))]) {
    update(
      parents,
      (function* () {
        for (const n of items(REF.findall(s))) {
          yield int(n);
        }
      })()
    );
  }
  return sorted(
    [
      (function* () {
        for (const n of items(parents)) {
          if (!(isKind(n, "int") && 0 < n && n < at(t, "item"))) continue;
          yield n;
        }
      })()
    ],
    {}
  );
}
function key3(n, v) {
  return "delivery:" + str(n) + ":" + str(v);
}
function record4(db, t, x, ts, legacy = false) {
  let build2, checks, current2, data, docs, files, k, lines, n, row, state, summary2, v;
  n = at(t, "item");
  v = first(
    () => get(x, "version"),
    () => at(t, "version")
  );
  if (!nonempty(get(t, "projectId")) || nonempty(get2(db, key3(n, v)))) {
    return null;
  }
  current2 = equal(get(t, "version"), v);
  build2 = nonempty(current2) ? get(t, "build", {}) : {};
  data = !nonempty(legacy) ? extra(x) : {};
  state = first(
    () => get(x, "result"),
    () => get(x, "op") === "cancel" ? "CANCELED" : "UNVERIFIED"
  );
  summary2 = clean(
    first(
      () => get(data, "summary"),
      () => get(x, "evidence"),
      () => get(x, "note")
    ),
    480
  );
  checks = get(x, "observations", {});
  lines = Array.from(
    (function* () {
      for (const [k2, rec] of items(entries2(checks))) {
        if (!isKind(rec, "dict")) continue;
        yield clean(
          str(k2) + " · " + str(
            join2(
              ", ",
              (function* () {
                for (const v2 of items(values2(rec))) {
                  yield str(v2);
                }
              })()
            )
          ),
          230
        );
      }
    })()
  );
  docs = list(unique(DOC.findall(summary2)));
  row = {
    item: n,
    version: v,
    projectId: at(t, "projectId"),
    title: clean(at(t, "title"), 150),
    at: ts,
    related: references(t),
    result: state,
    summary: summary2,
    conditions: lines,
    scope: Array.from(
      (function* () {
        for (const a of items(nonempty(current2) ? get(t, "criteria", []) : get(x, "passed", []))) {
          yield clean(a, 130);
        }
      })()
    ),
    mode: nonempty(current2) ? get(t, "mode") : null,
    verification: nonempty(current2) ? get(get(t, "verification", {}), "kind") : null,
    head: get(build2, "head"),
    environment: get(build2, "environment"),
    validation: get(build2, "validation"),
    candidate: clean(get(x, "candidate"), 96),
    module: clean(get(t, "topic"), 96),
    legacy
  };
  for (k of items(COLUMNS)) {
    if (has(data, k)) {
      row[k] = clean(at(data, k), 480);
    }
  }
  files = first(
    () => get(data, "files", []),
    () => has(build2, "document") ? [at(at(build2, "document"), "file")] : docs
  );
  row["files"] = Array.from(
    (function* () {
      for (const f of items(files)) {
        yield clean(f, 240);
      }
    })()
  );
  if (nonempty(get(build2, "document"))) {
    row["documentHash"] = at(at(build2, "document"), "digest");
  }
  if (nonempty(get(build2, "runtimeDigest"))) {
    row["runtimeDigest"] = at(build2, "runtimeDigest");
  }
  put(db, key3(n, v), row);
  return null;
}
function versions(db, n) {
  return sorted(
    [
      (function* () {
        for (const r of items(
          db.execute("SELECT data FROM config WHERE name LIKE ?", ["delivery:" + str(int(n)) + ":%"])
        )) {
          yield json.loads(at(r, 0));
        }
      })()
    ],
    { key: (a) => at(a, "version") }
  );
}
function brief3(db, n) {
  let a, v;
  v = versions(db, n);
  if (!nonempty(v)) {
    return {};
  }
  a = v.at(-1);
  return record(
    (function* () {
      for (const k of [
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
      ]) {
        if (!nonempty(get(a, k))) continue;
        yield [k, at(a, k)];
      }
    })()
  );
}
function terms(s) {
  let phrase, text2, words;
  text2 = casefold(str(s));
  words = set(re.findall("[a-z][a-z0-9_-]{2,}", text2));
  for (phrase of items(re.findall("[一-鿿]{2,}", text2))) {
    update(
      words,
      (function* () {
        for (const i of items(range(len(phrase) - 1))) {
          yield phrase.slice(i, i + 2);
        }
      })()
    );
  }
  return words;
}
function candidates(db, pid, x) {
  let cited, common2, files, linked2, n, needles, old, query, reason, results, t, title, topic;
  title = get(x, "title", "");
  query = join2(" ", [
    title,
    get(x, "topic", ""),
    ...items(values2(get(x, "materials", {}))),
    get(x, "brief", "")
  ]);
  files = new Set(
    (function* () {
      for (const f of items(DOC.findall(query))) {
        yield casefold(f);
      }
    })()
  );
  cited = set(
    (function* () {
      for (const n2 of items(REF.findall(query))) {
        yield int(n2);
      }
    })()
  );
  needles = terms(
    first(
      () => get(x, "topic"),
      () => title
    )
  );
  results = [];
  for (t of Object.values(tickets(db))) {
    n = t.item;
    if (!equal(get(t, "projectId"), pid)) {
      continue;
    }
    old = brief3(db, n);
    linked2 = any(
      (function* () {
        for (const k of items(get(old, "files", []))) {
          yield has(files, casefold(PureWindowsPath(k).name));
        }
      })()
    );
    common2 = intersect(
      terms(plus(plus(at(t, "title") + " ", get(t, "topic", "")) + " ", get(old, "module", ""))),
      needles
    );
    topic = bool(
      chain(
        () => get(x, "topic"),
        () => equal(at(x, "topic"), get(t, "topic"))
      )
    );
    if (!(nonempty(topic) || nonempty(linked2) || has(cited, n) || len(common2) >= 3 || any(
      (function* () {
        for (const s of items(common2)) {
          yield len(s) > 4;
        }
      })()
    ))) {
      continue;
    }
    reason = has(cited, n) ? "明确引用" : nonempty(linked2) ? "同一交付文件" : nonempty(topic) ? "同主题" : "内容相近";
    results.push({
      item: n,
      version: at(t, "version"),
      title: clean(at(t, "title"), 130),
      stage: at(t, "stage"),
      reason,
      score: plus(
        plus(plus(100 * Number(has(cited, n)), 90 * linked2), 70 * topic),
        min([len(common2), 40], {})
      )
    });
  }
  return sorted([results], { key: (a) => [-at(a, "score"), -at(a, "item")] });
}
function link(db, t, x) {
  let other;
  if (has(x, "topic")) {
    t["topic"] = safe(at(x, "topic"), 96);
  }
  if (nonempty(get(x, "relatedItem"))) {
    other = get(tickets(db), at(x, "relatedItem"));
    require2(
      nonempty(other) && equal(get(other, "projectId"), get(t, "projectId")) && at(other, "item") < at(t, "item"),
      "只关联本项目既有事项"
    );
    t["relatedItem"] = at(other, "item");
  }
  if (nonempty(get(x, "independentRequired"))) {
    t["independentRequired"] = true;
  }
  return null;
}
function carry(db, t) {
  let delivery, n, row;
  if (!nonempty(get(t, "projectId"))) {
    return {};
  }
  for (n of [at(t, "item"), ...items(reversed(references(t)))]) {
    if (!equal(n, at(t, "item"))) {
      row = db.execute("SELECT json_extract(data,'$.projectId') FROM tickets WHERE id=?", [n]).fetchone();
      if (!nonempty(row) || !equal(at(row, 0), at(t, "projectId"))) {
        continue;
      }
    }
    delivery = brief3(db, n);
    if (nonempty(delivery) && (!equal(n, at(t, "item")) || at(delivery, "version") < at(t, "version"))) {
      return delivery;
    }
  }
  return {};
}
function decide(db, pid, x, live, caller) {
  let choices, exact, n, t, target3;
  require2(
    has([null, "continue", "independent", "linked"], get(x, "relation")),
    "关系须为 continue、independent 或 linked"
  );
  if (get(x, "workType") === "maintenance") {
    n = get(x, "relatedItem");
    if (!nonempty(n)) {
      return null;
    }
    require2(
      equal(get(get(tickets(db), n, {}), "projectId"), pid) && nonempty(pid),
      "维护原事项项目不匹配"
    );
    return { link: n };
  }
  if (get(x, "relation") === "independent") {
    return null;
  }
  n = get(x, "relatedItem");
  if (n === null) {
    if (nonempty(get(x, "smallBatch")) && !nonempty(get(x, "relation"))) {
      return null;
    }
    choices = candidates(db, pid, x);
    exact = Array.from(
      (function* () {
        for (const a of items(choices)) {
          if (!has(["明确引用", "同一交付文件", "同主题"], at(a, "reason"))) continue;
          yield a;
        }
      })()
    );
    if (len(exact) === 1 && !has(["linked"], get(x, "relation")) && (get(x, "relation") === "continue" || has(["research", "amend"], get(x, "workType")) && at(at(exact, 0), "reason") !== "同主题")) {
      n = at(at(exact, 0), "item");
    } else if (nonempty(choices)) {
      return { checkRelated: choices };
    } else {
      require2(!nonempty(get(x, "relation")), "未定位原单，请先核实项目与事项");
      return null;
    }
  }
  t = get(tickets(db), n);
  require2(
    nonempty(t) && equal(get(t, "projectId"), pid) && nonempty(pid),
    "核实关联单及项目"
  );
  target3 = get(t, "coordinatorChat");
  if (get(x, "relation") === "linked" || at(t, "stage") === "canceled" || live !== null && !has(live, target3)) {
    if (!has(["done", "canceled"], at(t, "stage")) && get(x, "relation") !== "linked") {
      return { recover: n, stage: at(t, "stage") };
    }
    return { link: n };
  }
  if (get(x, "relation") === null && nonempty(get(x, "relatedItem")) && !has(["research", "amend"], get(x, "workType"))) {
    return { checkRelated: [{ item: n, stage: at(t, "stage"), title: at(t, "title") }] };
  }
  if (has(["paused", "blocked", "decision"], at(t, "stage")) || nonempty(get(t, "approval")) || nonempty(get(t, "checkStop")) || nonempty(get(t, "recoveryLimit"))) {
    return { hold: n, stage: at(t, "stage") };
  }
  if (!nonempty(target3)) {
    return { checkRelated: [{ item: n, stage: at(t, "stage") }] };
  }
  return {
    continueItem: n,
    coordinatorChat: target3,
    version: at(t, "version"),
    stage: at(t, "stage"),
    action: equal(caller, target3) ? "here" : at(t, "stage") === "done" ? "reopen" : "follow"
  };
}
function reopen(t, x) {
  let field, name, old, opts;
  if (has(x, "criteria")) {
    t["criteria"] = names(x, "criteria");
    for (name of ["touches", "checks", "sourceImpact", "jointReasons", "assessment", "comparison"]) {
      pop(t, name, null);
    }
    t["checks"] = {};
  }
  if (has(x, "workType") || has(x, "materials") || has(x, "exposure")) {
    t["strategy"] = route({
      ...options2(get(t, "strategy", {})),
      ...options2(x)
    });
  }
  if (nonempty(get(t, "projectId")) && (has(x, "size") || has(x, "reviewMode"))) {
    old = get(t, "review", {});
    opts = {
      ...x,
      size: get(x, "size", get(old, "size", "M")),
      hasUI: get(x, "hasUI", get(old, "hasUI", true)),
      requiredSteps: list(unique(plus(get(old, "required", []), get(x, "requiredSteps", []))))
    };
    t["review"] = policy(opts);
  }
  if (nonempty(get(x, "independentRequired"))) {
    t["independentRequired"] = true;
  }
  if (get(t, "mode") === "delivery" && !has(x, "workType") && get(get(t, "strategy", {}), "workType") === "research") {
    t["strategy"] = route({ ...at(t, "strategy"), workType: "delivery" });
  }
  for (field of ["externalClosure", "build", "lastStep", "waitingGrant"]) {
    pop(t, field, null);
  }
  return null;
}

// scheduler/casebook.ts
function required(t) {
  return bool(
    chain(
      () => get(get(t, "build", {}), "caseDesign"),
      () => !nonempty(get(t, "verification"))
    )
  );
}
function valid(t) {
  let plan3;
  plan3 = get(t, "casePlan", {});
  return bool(
    chain(
      () => plan3,
      () => equal(at(plan3, "version"), at(t, "version")),
      () => equal(at(plan3, "candidate"), at(t, "candidate")),
      () => equal(set(at(plan3, "steps")), set(at(t, "cases")))
    )
  );
}
function cell(text2) {
  return replace(
    replace(replace(html.escape(str(text2), { quote: false }), "|", "&#124;"), "\r", ""),
    "\n",
    "<br>"
  );
}
function slug(value) {
  let s;
  s = first(
    () => strip(re.sub("[^\\w-]+", "-", str(value)), "-").slice(0, 42),
    () => "case"
  );
  return plus(
    s + "-",
    hashlib.sha256(encode(str(value))).hexdigest().slice(0, 10)
  );
}
function location(db, t, module2, feature) {
  let folder, name, rel, root;
  for (name of [module2, feature]) {
    require2(
      isKind(name, "str") && nonempty(re.fullmatch("[\\w-]{1,64}", name)) && !nonempty(Path(name).is_reserved()),
      "module 和 feature 用业务模块和功能名，如 catalog、filters"
    );
  }
  root = Path(at(bound(db, t), "root")).resolve({ strict: true });
  rel = joinPath(joinPath(joinPath(Path("docs"), module2), "testing"), feature);
  folder = joinPath(root, rel);
  require2(equal(folder.resolve(), folder), "文档路径有重定向，核实项目");
  if (nonempty(git2(root, "ls-files", "--", rel.as_posix())) || !nonempty(
    gitWithStatus2(root, ["check-ignore", "--", joinPath(rel, "cases.md").as_posix()], [0, 1])
  ) || !nonempty(
    gitWithStatus2(
      root,
      ["check-ignore", "--", joinPath(rel, "runs/example.md").as_posix()],
      [0, 1]
    )
  )) {
    folder = joinPath(
      joinPath(joinPath(home(db).resolve(), "projects"), at(t, "projectId")),
      rel
    );
  }
  require2(equal(folder.resolve(), folder), "用例路径有重定向");
  return folder;
}
function save(path2, old, data) {
  let f, tmp;
  require2(equal(path2.resolve(), path2) && !nonempty(path2.is_symlink()), "不写入重定向文档");
  if (equal(data, old)) {
    return null;
  }
  path2.parent.mkdir({ parents: true, exist_ok: true });
  {
    const _scope = scope(tempfile.NamedTemporaryFile({ dir: path2.parent, delete: false }));
    f = _scope.value;
    let _success = true;
    try {
      tmp = Path(f.name);
      f.write(data);
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  try {
    if (old === null) {
      os.link(tmp, path2);
    } else {
      require2(equal(path2.read_bytes(), old), "文档已被其他操作更新，重新核对");
      os.replace(tmp, path2);
    }
  } finally {
    tmp.unlink({ missing_ok: true });
  }
  return null;
}
function table(row) {
  return "| " + join2(" | ", map(cell, row)) + " |";
}
function selected(db, t, request2) {
  let ac, _case, cases, k, mapping, original, p, path2, row, src, step, steps, text2;
  src = get(request2, "fromItem");
  mapping = get(request2, "select");
  require2(
    isKind(src, "int") && isKind(mapping, "dict") && nonempty(mapping),
    "按 fromItem 和 select 指定用例编号到本次验收项的映射"
  );
  row = db.execute("SELECT data FROM tickets WHERE id=? AND\n        json_extract(data,'$.projectId')=?", [
    src,
    at(t, "projectId")
  ]).fetchone();
  require2(nonempty(row), "用例来源须为本项目已有事项");
  original = json.loads(at(row, 0));
  require2(nonempty(valid(original)), "原事项没有已登记的用例，请按功能目录核实");
  p = at(original, "casePlan");
  path2 = joinPath(location(db, t, at(p, "module"), at(p, "feature")), "cases.md");
  require2(equal(path2.resolve(), path2) && nonempty(path2.is_file()), "原功能用例文档不存在");
  text2 = path2.read_text({ encoding: "utf8" });
  cases = {};
  steps = {};
  for ([k, ac] of items(entries2(mapping))) {
    require2(
      has(at(p, "steps"), k) && has(at(t, "criteria"), ac),
      "核对用例编号及本次验收项 " + k
    );
    _case = at(at(original, "cases"), k);
    step = at(at(p, "steps"), k);
    require2(has(text2, block(k, _case, step)), "功能库中的 " + k + " 已变化，按新定义重新设计");
    cases[k] = { ..._case, ac };
    steps[k] = step;
  }
  return {
    cases,
    source: {
      fromItem: src,
      module: at(p, "module"),
      feature: at(p, "feature"),
      steps,
      ...reuse_info(t, original, request2)
    }
  };
}
function reuse_info(t, original, request2) {
  let info, match3, name, report2, same_env, saved;
  same_env = equal(get(original, "environment"), get(t, "environment"));
  info = {};
  if (nonempty(same_env)) {
    info["usage"] = record(
      (function* () {
        for (const [role, row] of items(entries2(get(original, "usage", {})))) {
          if (!nonempty(
            intersect(
              set(at(row, "ac")),
              new Set(
                (function* () {
                  for (const k of items(at(request2, "select"))) {
                    yield at(at(at(original, "cases"), k), "ac");
                  }
                })()
              )
            )
          ))
            continue;
          yield [role, at(row, "text")];
        }
      })()
    );
  }
  if (!has(request2, "copyFrom")) {
    return info;
  }
  name = safe(at(request2, "copyFrom"), 180);
  require2(
    nonempty(same_env) && get(original, "stage") === "done" && equal(get(original, "projectId"), get(t, "projectId")) && !equal(at(original, "item"), at(t, "item")) && equal(get(get(original, "caseReport", {}), "candidate"), get(original, "candidate")),
    "仅允许同项目同环境已结单且有对应记录的独立测试对象"
  );
  report2 = at(original, "caseReport");
  saved = get(report2, "fixture", {});
  if (!nonempty(saved)) {
    match3 = re.fullmatch("QA(\\d+)-V(\\d+)-[0-9a-f]{12}-[\\w.-]+", name);
    require2(
      nonempty(match3) && equal(int(at(match3, 1)), at(original, "item")) && equal(int(at(match3, 2)), at(original, "version")) && any(
        (function* () {
          for (const r of items(values2(at(report2, "results")))) {
            yield chain(
              () => at(r, "status") === "PASS",
              () => re.search("(?<![\\w.-])" + re.escape(name) + "(?![\\w.-])", at(r, "actual"))
            );
          }
        })()
      ),
      "原回执不能证明这是已创建的测试对象，请核对或选择新建"
    );
  } else {
    require2(
      equal(get(saved, "name"), name) && get(saved, "retained") === true,
      "该对象不在已确认保留清单中"
    );
  }
  info["copyFrom"] = name;
  return info;
}
function submit_results(t, x, actor) {
  let data, j, probe3;
  j = get(at(t, "jobs"), at(x, "job"), {});
  require2(
    nonempty(required(t)) && nonempty(valid(t)) && at(t, "stage") === "test" && equal(get(j, "role"), QA) && nonempty(actor) && equal(get(j, "chat"), actor) && equal(get(j, "ref"), at(x, "ref")) && nonempty(get(j, "after")) && validPair(j),
    "需原测试岗完成同版本前后观测"
  );
  data = at(x, "receipt");
  require2(
    isKind(data, "dict") && within(set(data), /* @__PURE__ */ new Set(["results", "accountStatus", "fixture"])) && isKind(get(data, "results"), "dict"),
    "只传 results、账号退出状态和可选 fixture"
  );
  if (nonempty(get(j, "account"))) {
    require2(
      has(["logged-out", "unused", "unknown"], get(data, "accountStatus")),
      "请按实际状态填 accountStatus"
    );
  } else {
    require2(!has(data, "accountStatus"), "未分配账号，无须传退出状态");
  }
  validateResults(t, j, data.results);
  probe3 = clone(t);
  record5(probe3, j, { ...data, completed: true });
  require2(
    !nonempty(get(j, "receipt")) || equal(at(j, "receipt"), data),
    "已提交，不能覆盖原回执"
  );
  j["receipt"] = data;
  j["progressAt"] = now();
  j["checkpoint"] = {
    at: at(j, "progressAt"),
    done: "逐项实测回执已登记",
    next: "负责人核实结论",
    sideEffects: "核对本次测试对象与退出状态"
  };
  return null;
}
function disposition(t, rows2) {
  let counts, state;
  require2(equal(set(rows2), set(at(t, "cases"))), "结果缺项，请核对本次范围");
  counts = Counter(
    (function* () {
      for (const r of items(values2(rows2))) {
        yield at(r, "status");
      }
    })()
  );
  require2(
    !any(
      (function* () {
        for (const [k, r] of items(entries2(rows2))) {
          yield chain(
            () => at(r, "status") === "PASS",
            () => !equal(at(r, "via"), at(at(at(t, "cases"), k), "via"))
          );
        }
      })()
    ),
    "证据渠道不符，核实原回执后用 review，不自动结单"
  );
  state = nonempty(at(counts, "FAIL")) ? "FAIL" : nonempty(at(counts, "BLOCKED")) ? "BLOCKED" : nonempty(at(counts, "UNTESTED")) ? "UNTESTED" : "PASS";
  return {
    result: state,
    counts: { ...counts },
    issues: record(
      (function* () {
        for (const [k, r] of items(entries2(rows2))) {
          if (!(at(r, "status") !== "PASS")) continue;
          yield [k, at(r, "status")];
        }
      })()
    )
  };
}
function block(k, c, row) {
  let identity3;
  identity3 = slug(k);
  return join2("\n", [
    "<!-- case " + str(identity3) + " -->",
    "### " + str(cell(k)) + " · " + str(cell(at(c, "action"))),
    "",
    table(["优先级", "类型", "渠道", "操作与输入", "预期结果"]),
    "|---|---|---|---|---|",
    table([at(row, "priority"), at(row, "kind"), at(c, "via"), at(row, "input"), at(c, "expect")]),
    "<!-- /case " + str(identity3) + " -->"
  ]);
}
function timings(db, t) {
  let a, b, name, op, parts, point, ref, times, ts;
  ref = at(at(t, "caseReport"), "ref");
  times = {};
  for ([ts, op, point] of items(
    db.execute(
      "SELECT ts,json_extract(data,'$.op'),json_extract(data,'$.point')\n         FROM events WHERE item=? AND json_extract(data,'$.ref')=? ORDER BY rowid",
      [at(t, "item"), ref]
    )
  )) {
    times[op === "observe" ? point : op] = dt.datetime.fromisoformat(ts);
  }
  times["report"] = dt.datetime.now(dt.timezone.utc);
  parts = [];
  for ([a, b, name] of [
    ["attach", "test-plan", "接单至用例登记"],
    ["test-plan", "before", "运行准备"],
    ["before", "after", "实测窗口"],
    ["after", "report", "整理回执至出报告"]
  ]) {
    if (has(times, a) && has(times, b)) {
      parts.push(
        plus(name + " ", str(round(total_seconds(subtract(at(times, b), at(times, a)))))) + " 秒"
      );
    }
  }
  return join2(" · ", parts);
}
function catalog(path2, t, p) {
  let a, b, c, existing, i, identity3, j, k, old, row, section, text2, title;
  require2(equal(path2.resolve(), path2), "用例文件路径异常");
  old = nonempty(path2.exists()) ? path2.read_bytes() : null;
  title = "# " + str(at(p, "feature")) + " · 可复用测试用例";
  text2 = old !== null ? decode(old, "utf8") : title + "\n\n按功能维护。执行结果按事项和候选版本保存在 runs。\n";
  for ([k, c] of items(entries2(at(t, "cases")))) {
    row = at(at(p, "steps"), k);
    identity3 = slug(k);
    [a, b] = ["<!-- case " + str(identity3) + " -->", "<!-- /case " + str(identity3) + " -->"];
    section = block(k, c, row);
    require2(
      equal(count(text2, a), count(text2, b)) && count(text2, b) <= 1 && within(find(text2, a), find(text2, b)),
      "保留已有内容，核实用例标记"
    );
    if (has(text2, a)) {
      ;
      [i, j] = [index(text2, a), plus(index(text2, b), len(b))];
      existing = replace(text2.slice(i, j), "\r\n", "\n");
      if (equal(existing, section)) {
        continue;
      }
      require2(
        has(at(p, "changed"), k),
        "已有同号用例内容不同，复用原定义、换稳定编号或在 changed 明确列出需更新编号：" + k
      );
      text2 = plus(plus(text2.slice(0, i), section), text2.slice(j));
    } else {
      text2 = plus(text2, "\n" + section + "\n");
    }
  }
  save(path2, old, encode(text2, "utf8"));
  return null;
}
function publish(db, t, results = false) {
  let c, counts, detail, file, fixture, folder, gaps2, incomplete, k, lines, p, path2, report2, reused, row, run2, source2, state, step, tested, untested, v;
  p = at(t, "casePlan");
  folder = location(db, t, at(p, "module"), at(p, "feature"));
  path2 = joinPath(folder, "cases.md");
  if (!nonempty(results)) {
    catalog(path2, t, p);
    return str(path2);
  }
  require2(equal(path2, Path(at(p, "file"))), "用例目录变化，核实原计划");
  report2 = at(t, "caseReport");
  gaps2 = gaps(t);
  counts = record(
    (function* () {
      for (const s of ["PASS", "FAIL", "BLOCKED"]) {
        yield [
          s,
          sum(
            (function* () {
              for (const k2 of items(at(t, "cases"))) {
                yield equal(get(gaps2, k2, "PASS"), s);
              }
            })()
          )
        ];
      }
    })()
  );
  untested = sum(
    (function* () {
      for (const k2 of items(at(t, "cases"))) {
        yield has(["UNTESTED", "缺结果"], get(gaps2, k2));
      }
    })()
  );
  incomplete = subtract(subtract(len(at(t, "cases")), sum(values2(counts))), untested);
  tested = plus(plus(at(counts, "PASS"), at(counts, "FAIL")), incomplete);
  run2 = joinPath(
    joinPath(joinPath(folder, "runs"), str(at(t, "item"))),
    plus("v" + str(at(t, "version")) + "-", slug(at(t, "candidate")))
  );
  file = joinPath(
    run2,
    "验收-" + hashlib.sha256(encode(at(report2, "ref"))).hexdigest().slice(0, 12) + ".md"
  );
  fixture = get(report2, "fixture", {});
  reused = sum(
    (function* () {
      for (const ref of items(values2(at(report2, "refs")))) {
        if (!!equal(ref, at(report2, "ref"))) continue;
        yield 1;
      }
    })()
  );
  source2 = get(t, "caseSource", {});
  lines = [
    "# " + str(cell(at(t, "title"))) + " · 独立验收",
    "",
    nonempty(source2) ? "用例来源 · #" + str(at(source2, "fromItem")) + "，仅复用步骤，结果按本轮证据判定。" : "",
    "",
    (nonempty(gaps2) ? "**本轮仍有未通过项**" : "**所选范围全部通过**") + (" · 本轮实测 " + str(subtract(tested, reused)) + " · 同版沿用 " + str(reused)),
    "",
    nonempty(fixture) ? "测试对象 · " + str(cell(at(fixture, "name"))) + " · " + str(cell(at(fixture, "method"))) + " · " + str(cell(at(fixture, "note"))) : "",
    "",
    "事项 #" + str(at(t, "item")) + " · 需求 v" + str(at(t, "version")) + " · " + str(cell(at(t, "candidate"))) + " · " + str(cell(at(t, "environment"))) + " · " + str(cell(at(at(t, "build"), "head").slice(0, 12))),
    "",
    "登记时间 " + str(now()) + " · [功能用例](../../../cases.md)",
    "",
    "执行范围 · " + str(at(p, "scope")) + " · " + str(cell(at(p, "limits"))),
    "",
    "前置与数据 · " + str(cell(at(p, "preconditions"))),
    "",
    timings(db, t),
    ...report2.restart ? ["", "同一产物已按计划重启，验证用例 " + cell(report2.restart.case) + "。重启前后进程已分别核对。"] : [],
    "",
    "耗时按调度事件统计，包含操作和等待，不等于产品接口响应时间。",
    "",
    "通过 " + str(at(counts, "PASS")) + " · 失败 " + str(at(counts, "FAIL")) + " · 阻塞 " + str(at(counts, "BLOCKED")) + " · 未测 " + str(untested) + " · 渠道不符 " + str(incomplete),
    "",
    "已执行 " + str(tested) + "/" + str(len(at(t, "cases"))) + " 项。" + (nonempty(gaps2) ? "存在未通过项，不能判定整体通过。" : "本次选中范围逐项通过。"),
    "## 逐项结果",
    "",
    "| 编号 | 优先级 | 渠道 | 结果 | 实际表现 | 证据 |",
    "|---|---|---|---|---|---|"
  ];
  detail = [];
  for ([k, c] of items(entries2(at(t, "cases")))) {
    row = get(at(report2, "results"), k, {});
    state = nonempty(row) ? get(gaps2, k, "PASS") : "UNTESTED";
    if (has(get(report2, "retested", {}), k)) {
      state = plus(state, "（前次 " + at(at(report2, "retested"), k) + "）");
    }
    if (nonempty(row) && !equal(at(at(report2, "refs"), k), at(report2, "ref"))) {
      state = state + "（同版沿用）";
    }
    step = at(at(p, "steps"), k);
    lines.push(
      table([
        k,
        at(step, "priority"),
        get(row, "via", "—"),
        state,
        get(row, "actual", "未回传"),
        get(row, "evidence", "—")
      ])
    );
    detail.push(table([k, at(c, "ac"), at(c, "action"), at(step, "input"), at(c, "expect")]));
  }
  if (nonempty(gaps2)) {
    extend(lines, ["", "## 未完成项与复验范围", ""]);
    for ([k, v] of items(entries2(gaps2))) {
      lines.push(
        "- " + str(cell(k)) + " · " + str(cell(v)) + " · " + str(cell(at(at(at(t, "cases"), k), "expect")))
      );
    }
  }
  extend(lines, [
    "",
    "## 本轮判定依据",
    "",
    "| 编号 | 验收项 | 操作 | 输入与条件 | 预期 |",
    "|---|---|---|---|---|",
    ...items(detail)
  ]);
  save(file, null, encode(join2("\n", lines) + "\n", "utf8"));
  return str(file);
}
var priorities = ["P0", "P1", "P2", "P3"];
var kinds = ["主路径", "分支", "边界", "异常", "回归", "状态转换", "交接"];
var encoding = "Windows PowerShell 管道先设 $OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)。";
var stepHelp = "steps 按编号填 priority（" + priorities.join("/") + "）、kind（" + kinds.join("、") + "）、input（脱敏操作输入）。" + encoding;
function validateSteps(ids, steps) {
  if (!steps || typeof steps !== "object" || Array.isArray(steps))
    throw new ValueError("steps 需要对象。" + stepHelp);
  const errors = /* @__PURE__ */ new Map();
  const add2 = (msg, key5) => {
    const list2 = errors.get(msg) ?? [];
    list2.push(key5.slice(0, 24));
    errors.set(msg, list2);
  };
  const allowed2 = new Set(ids);
  let lostEncoding = false;
  for (const key5 of ids) if (!Object.hasOwn(steps, key5)) add2("缺少步骤", key5);
  for (const [key5, row] of Object.entries(steps)) {
    if (!allowed2.has(key5)) {
      add2("多余步骤，请核对编号或 extra", key5);
      continue;
    }
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).some((f) => !["priority", "kind", "input"].includes(f))) {
      add2("每项只能有 priority、kind、input 三个字段", key5);
      continue;
    }
    if (!priorities.includes(row.priority)) add2("priority 可选 " + priorities.join("/"), key5);
    if (!kinds.includes(row.kind)) {
      if (typeof row.kind === "string" && /[?�]/.test(row.kind)) lostEncoding = true;
      add2("kind 可选 " + kinds.join("、"), key5);
    }
    try {
      safe(row.input, 2e3);
    } catch {
      add2("input 需要 1 至 2000 字脱敏文本", key5);
    }
  }
  if (errors.size) {
    const summary2 = Array.from(
      errors,
      ([message, keys]) => keys.slice(0, 5).join("、") + (keys.length > 5 ? " 等 " + keys.length + " 项" : "") + " 的" + message
    );
    throw new ValueError((lostEncoding ? "中文传输可能丢失。" + encoding : "") + summary2.join("。"));
  }
}
function submit(db, t, x, actor) {
  let c, cases, changed2, j, key5, kinds2, p, row, scope3, seen, signature3, source2, spec, steps;
  j = get(at(t, "jobs"), at(x, "job"), {});
  require2(
    nonempty(required(t)) && at(t, "stage") === "test" && nonempty(allowed(db, t)) && equal(get(j, "role"), QA) && nonempty(actor) && equal(get(j, "chat"), actor) && equal(get(j, "ref"), at(x, "ref")) && !nonempty(get(j, "before")),
    "仅已绑定的测试工程师在实测前登记用例"
  );
  require2(!nonempty(get(t, "casePlan")), "本候选已有用例，请读 context.casePlan，不重复写入");
  verify(db, t, true);
  spec = at(x, "plan");
  source2 = get(t, "caseSource");
  if (nonempty(source2) && isKind(spec, "dict")) {
    require2(
      equal(get(spec, "module", at(source2, "module")), at(source2, "module")) && equal(get(spec, "feature", at(source2, "feature")), at(source2, "feature")),
      "沿用原功能目录，不能把其他功能材料混入"
    );
    spec = {
      ...spec,
      module: at(source2, "module"),
      feature: at(source2, "feature"),
      steps: { ...at(source2, "steps"), ...get(spec, "steps", {}) }
    };
  }
  require2(
    isKind(spec, "dict") && within(
      set(spec),
      /* @__PURE__ */ new Set(["module", "feature", "scope", "changed", "preconditions", "steps", "limits", "extra"])
    ),
    "请传 module、feature、scope、preconditions、steps、limits，可附 extra 和 changed"
  );
  if (has(spec, "extra")) {
    require2(
      isKind(at(spec, "extra"), "dict") && all(
        (function* () {
          for (const c2 of items(values2(at(spec, "extra")))) {
            yield chain(
              () => isKind(c2, "dict"),
              () => !has(["mock", "source"], get(c2, "via"))
            );
          }
        })()
      ),
      "独立黑盒新增用例须按实际渠道验证"
    );
    define(t, { cases: at(spec, "extra") });
  }
  cases = at(t, "cases");
  require2(
    all(
      (function* () {
        for (const c2 of items(values2(cases))) {
          yield !has(["source", "mock"], at(c2, "via"));
        }
      })()
    ),
    "黑盒验收不接受源码或模拟结果作为实测"
  );
  require2(
    equal(
      new Set(
        (function* () {
          for (const c2 of items(values2(cases))) {
            yield at(c2, "ac");
          }
        })()
      ),
      set(at(t, "criteria"))
    ),
    "用例未覆盖全部验收项"
  );
  steps = get(spec, "steps");
  validateSteps(Object.keys(cases), steps);
  seen = set();
  for ([key5, row] of items(entries2(steps))) {
    c = at(cases, key5);
    signature3 = [at(c, "action"), at(c, "expect"), strip(at(row, "input"))];
    require2(!has(seen, signature3), "重复用例，请区分输入与预期");
    add(seen, signature3);
  }
  kinds2 = new Set(
    (function* () {
      for (const r of items(values2(steps))) {
        yield at(r, "kind");
      }
    })()
  );
  scope3 = get(spec, "scope", "impact");
  require2(has(["full", "impact", "retest"], scope3), "scope 用 full、impact 或 retest");
  if (scope3 === "full") {
    require2(
      has(kinds2, "主路径") && nonempty(subtract(kinds2, /* @__PURE__ */ new Set(["主路径", "交接"]))),
      "全量验收须有主路径及分支、边界或回归"
    );
  } else {
    require2(nonempty(subtract(kinds2, /* @__PURE__ */ new Set(["交接"]))), "至少需要一项真实业务操作");
  }
  changed2 = get(spec, "changed", []);
  require2(
    isKind(changed2, "list") && within(set(changed2), set(cases)),
    "changed 只能填写本次确认变更的用例编号"
  );
  p = {
    module: get(spec, "module"),
    feature: get(spec, "feature"),
    scope: scope3,
    changed: changed2,
    preconditions: safe(get(spec, "preconditions"), 2e3),
    limits: safe(get(spec, "limits"), 2e3),
    steps,
    candidate: at(t, "candidate"),
    version: at(t, "version"),
    ref: at(j, "ref")
  };
  t["casePlan"] = p;
  p["file"] = publish(db, t);
  j["progressAt"] = now();
  j["checkpoint"] = {
    at: at(j, "progressAt"),
    done: "已登记 " + str(len(cases)) + " 项用例",
    next: "按用例实测",
    sideEffects: "仅更新测试用例文档"
  };
  return null;
}
function blocked_report(t) {
  let assessment, issues, ref, report2;
  assessment = get(t, "assessment", {});
  report2 = get(t, "caseReport", {});
  ref = get(report2, "ref");
  require2(
    get(get(t, "strategy", {}), "workType") === "verify" || get(t, "mode") === "report",
    "研发交付的阻塞仍需复验，不能仅凭报告关闭"
  );
  require2(
    nonempty(required(t)) && nonempty(valid(t)) && get(assessment, "result") === "BLOCKED" && equal(get(assessment, "candidate"), at(t, "candidate")) && equal(at(t, "candidate"), get(report2, "candidate")) && equal(get(assessment, "version"), get(report2, "version")) && equal(get(report2, "version"), at(t, "version")) && nonempty(ref) && equal(ref, get(assessment, "testRef")) && equal(get(assessment, "testRef"), get(get(t, "runtimeProof", {}), "ref")) && equal(get(get(t, "runtimeProof", {}), "candidate"), at(t, "candidate")) && equal(set(get(report2, "results", {})), set(at(t, "cases"))) && nonempty(Path(get(report2, "file", "")).is_file()),
    "仅核对有完整逐项结果、实测版本和报告的阻塞交付"
  );
  issues = gaps({ ...t, stage: "test", testRef: ref });
  require2(nonempty(issues) && has(values2(issues), "BLOCKED"), "缺少与裁决一致的阻塞项");
  update(t, {
    stage: "done",
    owner: "研发总负责人",
    reportedFailures: sorted(
      [
        new Set(
          (function* () {
            for (const k of items(issues)) {
              yield at(at(at(t, "cases"), k), "ac");
            }
          })()
        )
      ],
      {}
    ),
    next: "报告已交付，产品未全通过",
    testRef: ref,
    reportGaps: issues
  });
  pop(t, "previous", null);
  return null;
}
function reconcile(db, t, x, ts) {
  let rec;
  rec = native(db, at(t, "item"));
  require2(
    at(t, "stage") === "blocked" && get(t, "previous") === "test" && nonempty(get(t, "coordinatorChat")) && !nonempty(at(t, "jobs")) && !nonempty(waits(t)) && !any(
      (function* () {
        for (const k of [
          "approval",
          "handoffs",
          "checkStop",
          "repair",
          "nextBatch",
          "changeDraft",
          "workspaceWait",
          "verification"
        ]) {
          yield get(t, k);
        }
      })()
    ) && get(rec, "status") === "done" && equal(get(rec, "chat"), at(t, "coordinatorChat")) && equal(get(rec, "title"), at(t, "title")) && get(x, "reviewed") === true && equal(get(x, "candidate"), at(t, "candidate")) && get(x, "reportOnly") === true,
    "仅同步已确认报告交付且原生卡已经关闭的独立核查，不改产品裁决"
  );
  blocked_report(t);
  update(t, {
    mode: "report",
    scopeReason: val(x, "note"),
    synced: at(t, "rev") + 1,
    nativeVersion: at(rec, "nativeVersion")
  });
  record4(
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

// scheduler/git_maintenance.ts
function active(t) {
  return get(get(t, "strategy", {}), "workType") === "maintenance";
}
function branch(p, name) {
  require2(
    isKind(name, "str") && nonempty(name) && !nonempty(startswith(name, ["-", "refs/"])) && !equal(casefold(name), casefold(at(p, "integrationBranch"))),
    "仅限已明确指定的本地非公共分支"
  );
  return name;
}
function fingerprint2(path2) {
  return hashlib.sha256(encode(git2(path2, "ls-files", "--stage", "-z"))).hexdigest();
}
function oid(path2, value) {
  require2(
    isKind(value, "str") && nonempty(re.fullmatch("[0-9a-f]{7,64}", value)),
    "提供实际提交哈希"
  );
  return git2(path2, "rev-parse", "--verify", value + "^{commit}");
}
function setup(t, p, x) {
  let base, before, dest, first2, kind2, m, name, path2;
  if (!nonempty(active(t))) {
    return null;
  }
  require2(
    get(x, "mode") === "write" && !nonempty(get(x, "parallel")) && get(x, "reviewed") === true,
    "维护只在指定主工作区，核实本次授权后传 reviewed=true"
  );
  name = branch(p, get(x, "branch"));
  require2(equal(name, at(at(t, "strategy"), "branch")), "维护分支与入口授权不一致");
  require2(
    at(at(t, "strategy"), "operation") === "inspect" || nonempty(get(p, "autoCommit")),
    "项目不允许自动修改 Git 历史或分支"
  );
  if (nonempty(get(t, "workspace"))) {
    return null;
  }
  path2 = Path(at(p, "root")).resolve();
  before = verify_root(path2, name, joinPath(path2, ".git").resolve());
  kind2 = at(at(t, "strategy"), "operation");
  m = { operation: kind2, before, index: fingerprint2(path2) };
  if (kind2 === "history") {
    base = oid(path2, get(x, "base"));
    require2(
      !equal(base, before) && equal(git2(path2, "merge-base", base, before), base),
      "基线必须是调整范围之前的祖先提交"
    );
    require2(
      !nonempty(git2(path2, "rev-list", "--merges", plus(base + "..", before))),
      "含合并提交，单独核实范围"
    );
    first2 = at(splitlines(git2(path2, "rev-list", "--reverse", plus(base + "..", before))), 0);
    require2(
      !nonempty(git2(path2, "branch", "-r", "--contains", first2)),
      "范围包含已推送记录，停止重排"
    );
    m["base"] = base;
  } else if (kind2 === "createBranch") {
    dest = branch(p, at(at(t, "strategy"), "newBranch"));
    git2(path2, "check-ref-format", "--branch", dest);
    require2(!nonempty(git2(path2, "branch", "--list", dest)), "目标分支已存在");
    m["newBranch"] = dest;
  }
  t["maintenance"] = m;
  return null;
}
function guard2(t, x) {
  let op;
  if (!nonempty(active(t))) {
    return null;
  }
  op = at(x, "op");
  require2(
    has(
      [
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
      ],
      op
    ),
    "仅限本地 Git 维护，业务变更按原研发路径受理"
  );
  if (op === "reserve") {
    require2(
      nonempty(get(t, "maintenance")) && at(t, "stage") === "plan" && !nonempty(at(t, "jobs")) && !nonempty(subtract(set(waits(t)), /* @__PURE__ */ new Set([get(x, "job")]))) && has(ENGINEERS, get(x, "role")) && !any(
        (function* () {
          for (const k of [
            "resources",
            "buildTool",
            "environmentMode",
            "dataMode",
            "accountPool",
            "system",
            "parentRef"
          ]) {
            yield get(x, k);
          }
        })()
      ),
      "仅派一名开发工程师，不传额外资源，不构建或更新环境"
    );
  }
  if (op === "release" && nonempty(get(x, "completed"))) {
    require2(
      get(x, "confirmed") === true && nonempty(get(x, "ref")) && has(at(t, "jobs"), get(x, "job")) && nonempty(get(at(at(t, "jobs"), at(x, "job")), "chat")) && at(t, "stage") === "plan",
      "核实维护派工和原岗位终态"
    );
  }
  if (op === "checked") {
    require2(!nonempty(get(x, "completed")), "未核实的维护不能补记通过");
  }
  return null;
}
function verify_history(path2, before, after, base) {
  let ids, tree;
  require2(
    !equal(before, after) && equal(git2(path2, "merge-base", after, base), base) && !nonempty(git2(path2, "rev-list", "--merges", plus(base + "..", after))),
    "需同一基线的新线性提交链"
  );
  tree = git2(path2, "rev-parse", after + "^{tree}");
  require2(
    equal(tree, git2(path2, "rev-parse", before + "^{tree}")),
    "最终 Git tree 不一致，停止结单"
  );
  ids = splitlines(git2(path2, "rev-list", "--reverse", plus(base + "..", after)));
  require2(nonempty(ids), "缺少新提交");
  return { tree, commits: ids };
}
function complete2(db, t, x, ts) {
  let after, m, p, path2, w;
  require2(nonempty(allowed(db, t)), "原卡已暂停或变更，先核实");
  m = at(t, "maintenance");
  w = at(t, "workspace");
  p = bound(db, t);
  path2 = Path(at(p, "root")).resolve();
  after = verify_root(path2, at(w, "branch"), joinPath(path2, ".git").resolve());
  require2(
    get(x, "reviewed") === true && equal(after, oid(path2, get(x, "head"))) && nonempty(get(x, "receipt")),
    "按开发岗终态核实后传 reviewed=true、head、receipt（原回执消息 ID）"
  );
  require2(equal(fingerprint2(path2), at(m, "index")), "暂存内容改变，先核实");
  if (at(m, "operation") === "history") {
    update(m, verify_history(path2, at(m, "before"), after, at(m, "base")));
  } else {
    require2(equal(after, at(m, "before")), "原分支发生变化");
    if (nonempty(get(m, "newBranch"))) {
      require2(
        equal(git2(path2, "rev-parse", "--verify", "refs/heads/" + at(m, "newBranch")), after),
        "目标本地分支指向不符"
      );
    }
  }
  w["head"] = after;
  verify(db, t, true);
  require2(
    !any(
      (function* () {
        for (const d of (function* () {
          for (const o of items(values2(tickets(db)))) {
            yield get(o, "maintenance", {});
          }
        })()) {
          yield equal(get(d, "receipt"), at(x, "receipt"));
        }
      })()
    ),
    "此回执已记入另一维护事项"
  );
  require2(
    nonempty(re.fullmatch("msg_[\\w-]+", val(x, "receipt"))) && !equal(at(x, "ref"), at(x, "receipt")),
    "需要原岗位回复编号"
  );
  update(m, { after, ref: at(x, "ref"), receipt: at(x, "receipt") });
  update(t, {
    stage: "done",
    candidate: after,
    owner: "研发总负责人",
    next: "维护已核验，关闭原卡",
    evidence: val(x, "note", 500),
    build: { head: after, validation: "git" },
    verification: { kind: "maintenance", label: "Git 维护核验" }
  });
  record4(
    db,
    t,
    { version: at(t, "version"), result: "PASS", candidate: after, evidence: at(t, "evidence") },
    ts
  );
  return null;
}
function reconcile2(db, t, x, data, ts) {
  let bad, base, before, decisions, head, p, path2, proof2, rec;
  rec = native(db, at(t, "item"));
  require2(
    at(t, "stage") === "plan" && !nonempty(get(t, "workspace")) && !nonempty(at(t, "jobs")) && !nonempty(waits(t)) && !any(
      (function* () {
        for (const k of [
          "approval",
          "handoffs",
          "checkStop",
          "changeDraft",
          "repair",
          "workspaceWait",
          "nextBatch"
        ]) {
          yield get(t, k);
        }
      })()
    ) && get(rec, "status") === "done" && equal(get(rec, "chat"), at(t, "coordinatorChat")) && equal(at(rec, "title"), at(t, "title")) && get(x, "reviewed") === true,
    "仅核对原生已关闭、无在途操作的误重开维护事项"
  );
  p = bound(db, t);
  path2 = Path(at(p, "root")).resolve();
  require2(!nonempty(holders(t, data, path2)), "原项目仍有在途改动");
  head = verify_root(path2, branch(p, get(x, "branch")), joinPath(path2, ".git").resolve());
  before = oid(path2, get(x, "before"));
  base = oid(path2, get(x, "base"));
  require2(
    equal(head, oid(path2, get(x, "head"))) && !equal(base, before) && equal(git2(path2, "merge-base", base, before), base) && any(
      (function* () {
        for (const v of items(versions(db, at(t, "item")))) {
          yield chain(
            () => at(v, "result") === "PASS",
            () => equal(get(v, "head"), before),
            () => at(v, "version") < at(t, "version")
          );
        }
      })()
    ),
    "需核实原验收记录及同一分支的前后提交"
  );
  proof2 = verify_history(path2, before, head, base);
  require2(
    nonempty(re.fullmatch("msg_[\\w-]+", val(x, "receipt"))) && !equal(get(x, "ref"), at(x, "receipt")) && nonempty(re.fullmatch("msg_[\\w-]+", val(x, "ref"))),
    "需核实原岗位派工与回复"
  );
  require2(
    nonempty(get(get(t, "review", {}), "accepted")) && get(t, "version", 1) > 1 && !nonempty(get(t, "candidate")) && !nonempty(get(t, "independentRequired")) && !nonempty(get(get(t, "review", {}), "required")),
    "仅支持已核实误用审批的历史维护结单，不能为产品需求补记通过"
  );
  bad = val(x, "misappliedReply");
  decisions = Array.from(
    (function* () {
      for (const d of items(get(t, "decisions", []))) {
        if (!(equal(at(d, "version"), at(t, "version")) && equal(at(d, "replyRef"), bad))) continue;
        yield d;
      }
    })()
  );
  require2(
    len(decisions) === 1 && equal(set(at(at(t, "review"), "accepted")), /* @__PURE__ */ new Set([at(at(decisions, 0), "step")])) && equal(
      at(at(at(at(t, "review"), "accepted"), at(at(decisions, 0), "step")), "request"),
      at(at(decisions, 0), "id")
    ),
    "误用授权与历史决策不匹配"
  );
  at(decisions, 0)["superseded"] = "只授权 Git 历史整理，不构成设计审批";
  clear(at(at(t, "review"), "accepted"));
  update(t, {
    stage: "done",
    owner: "研发总负责人",
    next: "原生维护结单已核对，业务沿用原验收版本",
    maintenance: {
      ...proof2,
      before,
      after: head,
      base,
      ref: at(x, "ref"),
      receipt: at(x, "receipt"),
      operation: "history"
    },
    candidate: head,
    evidence: val(x, "note", 500),
    nativeVersion: at(rec, "nativeVersion"),
    synced: at(t, "rev") + 1,
    verification: { kind: "maintenance", label: "已核对本地 Git 维护" }
  });
  return null;
}

// scheduler/delivery.ts
var git2 = git;
var gitWithStatus2 = gitWithStatus;
function clean2(path2) {
  return !nonempty(git2(path2, "status", "--porcelain=v1", "--untracked-files=normal"));
}
function verify_root(root, branch2, common2) {
  let actual, marker;
  root = Path(root).resolve({ strict: true });
  require2(
    equal(Path(git2(root, "rev-parse", "--show-toplevel")).resolve(), root) && equal(Path(git2(root, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve(), common2),
    "Git 工作树或项目归属不符"
  );
  actual = git2(root, "branch", "--show-current");
  require2(
    equal(actual, branch2),
    "当前分支 " + str(actual) + " 与登记 " + str(branch2) + " 不符。用户已指定当前开发分支时，首次 workspace 传 branch 和 reviewed=true。不要修改项目登记或自动切换。"
  );
  git2(root, "check-ref-format", "--branch", branch2);
  for (marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]) {
    require2(
      !nonempty(Path(git2(root, "rev-parse", "--path-format=absolute", "--git-path", marker)).exists()),
      "先处理现有 Git 操作"
    );
  }
  return git2(root, "rev-parse", "HEAD");
}
function primary(p) {
  let common2, head, root;
  root = Path(at(p, "root")).resolve({ strict: true });
  common2 = joinPath(root, ".git").resolve({ strict: true });
  require2(nonempty(common2.is_dir()), "主工作区必须是本项目原始仓库");
  head = verify_root(root, at(p, "personalBranch"), common2);
  return [root, common2, head];
}
function inspect(p) {
  let actual, head, root;
  root = Path(at(p, "root")).resolve({ strict: true });
  actual = git2(root, "branch", "--show-current");
  head = verify_root(root, actual, joinPath(root, ".git").resolve());
  return {
    projectId: at(p, "id"),
    root: str(root),
    branch: actual,
    personalBranch: at(p, "personalBranch"),
    commit: head,
    integration: at(p, "integrationBranch"),
    clean: clean2(root),
    environment: at(p, "environment"),
    localTracking: git2(
      root,
      "rev-parse",
      "--verify",
      plus("refs/remotes/" + at(p, "remote") + "/", at(p, "integrationBranch"))
    )
  };
}
function verify(db, t, strict = false) {
  let head, old, p, path2, root, w;
  p = bound(db, t);
  w = get(t, "workspace");
  require2(nonempty(w) && !nonempty(get(w, "removed")), "需登记本版本工作区");
  path2 = Path(at(w, "path")).resolve({ strict: true });
  root = Path(at(p, "root")).resolve({ strict: true });
  require2(
    nonempty(
      at(w, "kind") === "primary" ? equal(path2, root) : equal(path2, private_path(db, t, at(w, "generation")))
    ),
    "工作区路径异常"
  );
  head = verify_root(path2, at(w, "branch"), joinPath(root, ".git").resolve());
  require2(equal(head, at(w, "head")), "提交基线已变化，先人工核实归属");
  if (at(w, "mode") === "runtime") {
    require2(at(w, "kind") === "primary", "网页操作仅绑定主目录作为项目入口");
  } else if (nonempty(strict) && get(get(t, "verification", {}), "kind") === "design") {
    old = get(w, "preserved", {});
    require2(equal(file_states(path2, old), old), "用户已有文件发生变化，先核实当前基线");
    require2(
      !nonempty(
        subtract(
          subtract(changed_files(path2, head), set(old)),
          /* @__PURE__ */ new Set([at(at(t, "verification"), "document")])
        )
      ),
      "纯设计任务不得修改业务代码"
    );
  } else if (nonempty(get(w, "preserved"))) {
    old = at(w, "preserved");
    require2(equal(file_states(path2, old), old), "用户已有文件发生变化，先核实当前基线");
    if (nonempty(strict) || at(w, "mode") === "read") {
      require2(equal(changed_files(path2, head), set(old)), "本单仍有未提交内容或基线变化");
    }
  } else if (nonempty(strict) || at(w, "mode") === "read") {
    require2(nonempty(clean2(path2)), "被测代码存在未提交变更，不能冻结版本");
  }
  return path2;
}
function private_path(db, t, v) {
  let base, path2;
  base = joinPath(joinPath(home(db).resolve(), "trees"), at(t, "projectId"));
  path2 = joinPath(base, str(at(t, "item")) + "-v" + str(v));
  require2(equal(path2.resolve(), path2), "团队工作树根路径含重定向");
  return path2;
}
function holders(t, data, root) {
  return workspaceOwners(t, data, String(root)).map((o) => o.item);
}
function assign3(db, t, x, data) {
  let branch2, common2, conflict, fork, head, kind2, large_writer, mode, old, owners, p, path2, root, writer;
  require2(has(["plan", "build", "fix", "diagnose"], at(t, "stage")), "当前阶段不能切换工作区");
  mode = get(x, "mode");
  require2(has(["read", "write", "runtime"], mode), "mode 为 read、write 或 runtime");
  p = bound(db, t);
  old = get(t, "workspace", {});
  if (get(x, "branch") !== null) {
    branch2 = branch(p, at(x, "branch"));
    require2(
      get(x, "reviewed") === true && !nonempty(get(x, "parallel")) && mode !== "runtime" && (!nonempty(old) || nonempty(get(old, "removed")) || equal(at(old, "branch"), branch2)),
      "指定分支须经本次授权，传 reviewed=true，主树分支必须一致"
    );
    p = { ...p, personalBranch: branch2 };
  } else if (nonempty(old) && get(old, "kind") === "primary" && get(old, "mode") === "read" && mode === "write") {
    require2(equal(at(old, "branch"), at(p, "personalBranch")), "本次写入需明确指定当前分支");
  }
  if (get(old, "mode") === "runtime" && !equal(get(old, "mode"), mode)) {
    require2(
      get(x, "reviewed") === true && nonempty(strip(get(x, "note", ""))),
      "范围变为代码任务，需核实新授权和说明原因"
    );
  }
  require2(
    !nonempty(get(x, "isolate")),
    "不再按 isolate 创建工作树。仅确需同时编码并分别验证的大需求使用 parallel=true 和 note"
  );
  if (mode === "runtime") {
    require2(
      !nonempty(old) || nonempty(get(old, "removed")) || get(old, "mode") === "runtime",
      "不得用运行环境模式覆盖代码工作区"
    );
  }
  if (nonempty(old) && !nonempty(get(old, "removed")) && (equal(at(old, "mode"), mode) || at(old, "mode") === "write")) {
    verify(db, t);
    pop(t, "workspaceWait", null);
    return null;
  }
  if (nonempty(old) && !nonempty(get(old, "removed")) && at(old, "mode") === "read") {
    verify(db, t, true);
  }
  if (get(old, "kind") === "temporary" && !nonempty(get(old, "removed")) && at(old, "mode") === "read" && mode === "write") {
    update(old, { mode: "write" });
    return null;
  }
  if (mode === "runtime") {
    root = Path(at(p, "root")).resolve({ strict: true });
    branch2 = git2(root, "branch", "--show-current");
    common2 = joinPath(root, ".git").resolve({ strict: true });
    require2(nonempty(branch2) && nonempty(common2.is_dir()), "核对本机项目入口和当前分支");
    head = verify_root(root, branch2, common2);
  } else {
    ;
    [root, common2, head] = primary(p);
    branch2 = at(p, "personalBranch");
  }
  path2 = root;
  kind2 = "primary";
  owners = holders(t, data, root);
  writer = any(
    (function* () {
      for (const o of items(data)) {
        yield chain(
          () => has(owners, at(o, "item")),
          () => get(get(o, "workspace", {}), "mode") === "write"
        );
      }
    })()
  );
  conflict = chain(
    () => mode !== "runtime",
    () => first(
      () => writer,
      () => chain(
        () => mode === "write",
        () => owners
      )
    )
  );
  fork = get(x, "parallel") === true;
  function eligible3(q) {
    let plan3;
    plan3 = get(q, "review", {});
    return chain(
      () => !nonempty(get(q, "smallBatch")),
      () => first(
        () => !nonempty(get(plan3, "classified")),
        () => has(["L", "XL"], at(plan3, "size"))
      )
    );
  }
  if (nonempty(fork)) {
    require2(nonempty(eligible3(t)), "明确判为微小或一般的需求共用主树，冲突时排队");
    require2(
      mode === "write" && !nonempty(get(t, "smallBatch")) && nonempty(
        strip(
          str(
            first(
              () => get(x, "note"),
              () => ""
            )
          )
        )
      ),
      "只有并行编码、独立验证的大需求可分叉，请说明必要性"
    );
  }
  large_writer = any(
    (function* () {
      for (const o of items(data)) {
        yield chain(
          () => has(owners, at(o, "item")),
          () => eligible3(o),
          () => get(get(o, "workspace", {}), "mode") === "write"
        );
      }
    })()
  );
  if (nonempty(conflict) && !(nonempty(fork) && nonempty(large_writer))) {
    if (get(old, "mode") === "read" && !nonempty(get(old, "removed"))) {
      require2(
        at(t, "stage") === "plan" && !nonempty(get(t, "candidate")),
        "已有候选，先核实原版本，重新规划后再升级"
      );
      pop(t, "workspace");
    }
    t["workspaceWait"] = { mode, owners };
    if (nonempty(get(x, "branch")) && get(x, "reviewed") === true) {
      at(t, "workspaceWait")["branch"] = branch2;
    }
    t["next"] = "等待主工作区释放，再按最新基线绑定";
    return null;
  }
  setup(t, p, x);
  if (nonempty(pop(t, "workspaceWait", null))) {
    t["waitingGrant"] = true;
  }
  if (nonempty(fork) && nonempty(large_writer)) {
    path2 = private_path(db, t, at(t, "version"));
    branch2 = str(at(p, "temporaryBranchPrefix")) + "/" + str(at(t, "item")) + "-v" + str(at(t, "version"));
    git2(root, "check-ref-format", "--branch", branch2);
    require2(
      !nonempty(path2.exists()) && !nonempty(path2.is_symlink()),
      "目标工作树已存在，先核实原操作"
    );
    path2.parent.mkdir({ parents: true, exist_ok: true });
    git2(root, "worktree", "add", "-b", branch2, path2, head);
    verify_root(path2, branch2, common2);
    kind2 = "temporary";
  }
  t["workspace"] = {
    path: str(path2),
    branch: branch2,
    kind: kind2,
    mode,
    base: head,
    head,
    generation: at(t, "version")
  };
  pop(t, "pausedWorkspace", null);
  if (kind2 === "primary" && mode !== "runtime" && !nonempty(clean2(path2))) {
    require2(
      nonempty(active(t)) || !nonempty(git2(path2, "diff", "--cached", "--name-only")),
      "已有暂存内容不能混入，需核实归属或显式隔离"
    );
    at(t, "workspace")["preserved"] = file_states(path2, changed_files(path2, head));
  }
  t["next"] = "按本单工作区和项目指南执行";
  return null;
}
function commit(db, t, x) {
  let f, files, item, j, leases, measured, message, p, path2, _protected, rel, resource, targets, w;
  require2(
    has(["build", "fix"], at(t, "stage")) && at(at(t, "workspace"), "mode") === "write",
    "仅开发和修复可提交"
  );
  p = bound(db, t);
  path2 = verify(db, t);
  j = at(at(t, "jobs"), at(x, "job"));
  require2(
    !nonempty(get(t, "checkStop")) && !nonempty(get(t, "handoffs")),
    "存在待核实的任务写入"
  );
  require2(!nonempty(get(j, "jointCheck")), "联调仅核验，禁止提交");
  leases = Array.from(
    (function* () {
      for (const k of items(at(j, "resources"))) {
        if (!nonempty(startswith(k, "file:"))) continue;
        yield k;
      }
    })()
  );
  measured = null;
  if (get(get(t, "verification", {}), "kind") === "self") {
    measured = get(get(j, "after", {}), "code");
    require2(
      nonempty(measured) && equal(at(j, "after"), get(j, "before")) && equal(file_states(path2, at(measured, "files")), at(measured, "files")),
      "先完成同版自测，修改后重新核验"
    );
  }
  files = names(x, "files");
  message = val(x, "message", 500);
  require2(
    nonempty(get(p, "autoCommit")) && nonempty(re.search("[一-鿿]", message)),
    "请核对本项目提交策略及中文说明"
  );
  require2(!nonempty(git2(path2, "diff", "--cached", "--name-only")), "已有暂存，请先核实归属");
  targets = [];
  for (f of items(files)) {
    item = joinPath(path2, f).resolve();
    require2(
      !nonempty(Path(f).is_absolute()) && nonempty(item.is_relative_to(path2)) && !nonempty(item.is_dir()) && !nonempty(joinPath(path2, f).is_symlink()) && !has(Path(f).parts, ".."),
      "只能按工作区相对文件路径提交"
    );
    rel = item.relative_to(path2).as_posix();
    _protected = [
      ...items(get(p, "protected", [])),
      ...items(get(at(t, "workspace"), "preserved", {}))
    ];
    require2(
      !has(
        Array.from(
          (function* () {
            for (const s of items(_protected)) {
              yield casefold(s);
            }
          })()
        ),
        casefold(rel)
      ) && !nonempty(startswith(rel, ".git/")) && !nonempty(startswith(rel, ".env")),
      "受保护文件不允许自动提交"
    );
    resource = key2("file:" + str(item));
    require2(
      any(
        (function* () {
          for (const k of items(leases)) {
            yield first(
              () => equal(resource, k),
              () => startswith(resource, k + "/")
            );
          }
        })()
      ),
      "文件不在本次开发岗位的写入范围"
    );
    require2(!nonempty(measured) || has(at(measured, "files"), rel), "文件不在本轮自测范围");
    targets.push(":(literal)" + rel);
  }
  git2(path2, "add", "--", ...items(targets));
  require2(nonempty(git2(path2, "diff", "--cached", "--name-only")), "没有可提交变更");
  git2(path2, "commit", "--only", "-m", message, "--", ...items(targets));
  w = at(t, "workspace");
  w["head"] = git2(path2, "rev-parse", "HEAD");
  setdefault(w, "commits", []).push(at(w, "head"));
  setdefault(j, "commits", []).push(at(w, "head"));
  return null;
}
function plan_check(t, x) {
  let doc, kind2, label, mode, role, w;
  kind2 = get(x, "verification", "independent");
  if (kind2 === "independent") {
    return null;
  }
  w = get(t, "workspace", {});
  mode = get(x, "validation", "runtime");
  role = get(x, "role", kind2 === "runtime-edit" ? QA : null);
  if (kind2 === "design") {
    require2(
      nonempty(get(t, "projectId")) && nonempty(get(t, "coordinatorChat")) && get(w, "kind") === "primary" && has(["read", "write"], at(w, "mode")) && get(get(t, "strategy", {}), "workType") === "research" && get(x, "documentOnly") === true && !nonempty(get(t, "independentRequired")) && !nonempty(get(x, "independentRequired")) && !nonempty(get(t, "integrationOwner")) && !nonempty(get(t, "smallBatch")) && !nonempty(get(x, "dataMode")) && get(x, "validation", "source") === "source",
      "仅限纯调研或设计文档，实施、数据操作和指定独立验收不可简化"
    );
    doc = get(x, "document", "");
    if (at(w, "mode") === "write") {
      require2(
        isKind(doc, "str") && nonempty(startswith(doc, "docs/")) && nonempty(endswith(doc, ".md")) && !any(
          (function* () {
            for (const a of ["..", ":", chr(92)]) {
              yield has(doc, a);
            }
          })()
        ) && equal(str(Path(doc).as_posix()), doc),
        "只写项目 docs 内明确的一份 Markdown 设计文档"
      );
      require2(!has(get(w, "preserved", {}), doc), "已有未提交修改，请先核实");
      document_state(t, doc, false);
    } else {
      require2(!nonempty(doc) && get(t, "mode") === "report", "只读调研采用 report 和只读工作区");
    }
    t["verification"] = {
      kind: "design",
      role: "架构师",
      label: "设计复核",
      validation: "source",
      document: doc
    };
    t["owner"] = "架构师";
    return null;
  }
  require2(
    nonempty(get(t, "projectId")) && nonempty(get(t, "coordinatorChat")) && get(x, "risk") === "low" && !nonempty(get(x, "independentRequired")) && !nonempty(get(t, "integrationOwner")),
    "只可在本单确认低风险、无需独立验收的范围内简化"
  );
  if (kind2 === "runtime-edit") {
    require2(
      equal(role, QA) && get(w, "mode") === "runtime" && mode === "runtime",
      "网页修改实测须由测试工程师使用 runtime 工作区"
    );
    label = "测试工程师修改并实测";
  } else {
    require2(
      kind2 === "self" && has(ENGINEERS, role) && get(w, "mode") === "write" && has(["source", "runtime"], mode),
      "代码自测须为单一实现岗位和已绑定代码工作区"
    );
    label = "工程师自测";
  }
  t["verification"] = { kind: kind2, label, role, validation: mode, reason: val(x, "note") };
  t["owner"] = role;
  return null;
}
function file_states(path2, files) {
  let f, file, name, out;
  out = {};
  for (name of items(sorted([files], {}))) {
    file = joinPath(path2, name);
    require2(
      !nonempty(file.is_symlink()) && nonempty(file.resolve().is_relative_to(path2)) && !nonempty(file.is_dir()),
      "自测仅对工作区内的普通文件生效"
    );
    if (!nonempty(file.exists())) {
      out[name] = null;
    } else {
      {
        const _scope = scope(file.open("rb"));
        f = _scope.value;
        let _success = true;
        try {
          out[name] = hashlib.file_digest(f, "sha256").hexdigest();
        } catch (error) {
          _success = false;
          throw error;
        } finally {
          _scope.finish(_success);
        }
      }
    }
  }
  return out;
}
function changed_files(path2, base) {
  let files;
  files = set(split(git2(path2, "diff", "--no-renames", "--name-only", "-z", base, "--"), "\0"));
  update(files, split(git2(path2, "ls-files", "--others", "--exclude-standard", "-z"), "\0"));
  return subtract(files, /* @__PURE__ */ new Set([""]));
}
function capture_code(t, j, path2) {
  let base, files, leases;
  base = at(at(t, "workspace"), "head");
  files = subtract(changed_files(path2, base), set(get(at(t, "workspace"), "preserved", {})));
  leases = Array.from(
    (function* () {
      for (const k of items(at(j, "resources"))) {
        if (!nonempty(startswith(k, "file:"))) continue;
        yield k;
      }
    })()
  );
  require2(
    nonempty(files) && all(
      (function* () {
        for (const f of items(files)) {
          yield any(
            (function* () {
              for (const k of items(leases)) {
                yield overlap(k, key2("file:" + str(joinPath(path2, f))));
              }
            })()
          );
        }
      })()
    ),
    "需核实实际变更仅落在已声明文件内，范围扩大改为独立测试"
  );
  return { base, files: file_states(path2, files) };
}
function document_state(t, doc, require_output = true) {
  let f, path2;
  path2 = Path(at(at(t, "workspace"), "path")).resolve();
  f = joinPath(path2, doc);
  require2(
    nonempty(f.resolve().is_relative_to(path2)) && !nonempty(f.is_symlink()),
    "文档路径无效"
  );
  if (nonempty(require_output)) {
    require2(nonempty(f.is_file()) && f.stat().st_size > 0, "缺少设计文档");
  }
  return { file: doc, digest: at(file_states(path2, [doc]), doc) };
}
function check_design(t, path2) {
  let diff, doc, v;
  v = get(t, "verification", {});
  if (get(v, "kind") !== "design") {
    return null;
  }
  doc = at(v, "document");
  diff = subtract(
    changed_files(path2, at(at(t, "workspace"), "head")),
    set(get(at(t, "workspace"), "preserved", {}))
  );
  require2(!nonempty(subtract(diff, /* @__PURE__ */ new Set([doc]))), "方案复核发现其他改动，请核实范围");
  if (nonempty(doc)) {
    require2(
      equal(document_state(t, doc), get(at(t, "build"), "document")),
      "验收文档已变更，请重新复核"
    );
  }
  return null;
}
function inline_release(t, j, x) {
  let proof2, v;
  v = at(t, "verification");
  if (at(v, "kind") === "design") {
    require2(
      nonempty(get(j, "chat")) && equal(at(j, "role"), at(v, "role")) && !nonempty(get(j, "parentRef")),
      "需要原架构师交付"
    );
    proof2 = {
      ref: at(j, "ref"),
      version: at(t, "version"),
      role: at(v, "role"),
      rounds: at(t, "rounds"),
      evidence: val(x, "evidence", 500),
      observed: {}
    };
    if (nonempty(at(v, "document"))) {
      at(proof2, "observed")["document"] = document_state(t, at(v, "document"));
    }
    t["inlineProof"] = proof2;
    return null;
  }
  require2(
    nonempty(get(j, "chat")) && equal(at(j, "role"), at(v, "role")) && !nonempty(get(j, "parentRef")) && nonempty(get(j, "after")) && equal(at(j, "after"), get(j, "before")),
    "需原岗在本次实测前后记录同版证据"
  );
  t["inlineProof"] = {
    ref: at(j, "ref"),
    version: at(t, "version"),
    rounds: at(t, "rounds"),
    role: at(j, "role"),
    observed: at(j, "after"),
    evidence: val(x, "evidence", 500)
  };
  return null;
}
function use_proof(t, path2) {
  let code, o, record8, v;
  v = at(t, "verification");
  record8 = get(t, "inlineProof", {});
  require2(
    nonempty(record8) && equal(at(record8, "version"), at(t, "version")) && equal(at(record8, "rounds"), at(t, "rounds")) && equal(at(record8, "role"), at(v, "role")) && equal(at(at(t, "build"), "validation"), at(v, "validation")),
    "本次未完成同版本原岗实测，禁止沿用旧证据"
  );
  o = at(record8, "observed");
  if (at(v, "kind") === "design") {
    if (has(o, "document")) {
      at(t, "build")["document"] = at(o, "document");
    }
    check_design(t, path2);
  } else if (at(v, "kind") === "self") {
    code = at(o, "code");
    require2(
      equal(
        subtract(
          changed_files(path2, at(code, "base")),
          set(get(at(t, "workspace"), "preserved", {}))
        ),
        set(at(code, "files"))
      ) && equal(file_states(path2, at(code, "files")), at(code, "files")),
      "实测后代码变化，请按本次提交复验"
    );
  } else {
    require2(
      equal(get(o, "runtimeDigest"), at(at(t, "build"), "runtimeDigest")),
      "实测对象与候选摘要不符"
    );
  }
  t["testRef"] = at(record8, "ref");
  at(t, "build")["evidence"] = at(record8, "evidence");
  if (at(v, "validation") === "runtime") {
    t["runtimeProof"] = { ref: at(t, "testRef"), observed: o, candidate: at(t, "candidate") };
  }
  pop(t, "inlineProof");
  return null;
}
function candidate2(db, t, x) {
  let mode, p, path2, w;
  p = bound(db, t);
  w = at(t, "workspace");
  mode = get(x, "validation", "runtime");
  require2(has(["source", "runtime"], mode), "验收类型无效");
  path2 = verify(db, t, true);
  if (at(w, "mode") === "runtime") {
    require2(
      mode === "runtime" && nonempty(re.fullmatch("[0-9a-f]{64}", str(get(x, "runtimeDigest", "")))),
      "纯运行环境验收需要实际被测内容的 SHA-256，不能证明源码已通过"
    );
  }
  t["build"] = {
    head: at(w, "head"),
    version: at(t, "version"),
    path: str(path2),
    validation: mode,
    environment: at(p, "environment"),
    candidate: at(x, "candidate"),
    skills: at(at(t, "skillVersion"), "team")
  };
  if (nonempty(get(w, "preserved"))) {
    at(t, "build")["localBaseline"] = hashlib.sha256(encode(json.dumps(at(w, "preserved"), { sort_keys: true }))).hexdigest();
  }
  if (at(w, "mode") === "runtime") {
    at(t, "build")["runtimeDigest"] = at(x, "runtimeDigest");
  }
  pop(t, "runtimeProof", null);
  if (nonempty(get(t, "verification"))) {
    use_proof(t, path2);
  }
  return null;
}
function integrate(db, t, data) {
  let additions, head, _new, p, rel, root, w, x;
  require2(
    at(t, "stage") === "integrate" && !nonempty(get(t, "checkStop")) && !nonempty(waits(t)),
    "当前不可集成"
  );
  require2(
    any(
      (function* () {
        for (const r of items(available(db, data))) {
          yield chain(
            () => get(r, "step") === "integrate",
            () => equal(at(r, "item"), at(t, "item"))
          );
        }
      })()
    ),
    "主工作区另有持有者或前序集成需求"
  );
  w = at(t, "workspace");
  verify(db, t, true);
  p = bound(db, t);
  [root, , head] = primary(p);
  require2(
    nonempty(clean2(root)) && !nonempty(holders(t, data, root)),
    "主工作区有其他需求或修改，留在集成队列"
  );
  require2(
    at(w, "kind") === "temporary" && equal(at(at(t, "build"), "head"), at(w, "head")),
    "待集成版本不一致"
  );
  if (!equal(git2(root, "merge-base", head, at(w, "head")), at(w, "head"))) {
    git2(root, "merge-tree", "--write-tree", head, at(w, "head"));
    require2(equal(git2(root, "rev-parse", "HEAD"), head) && nonempty(clean2(root)), "主分支已更新");
    additions = split(
      git2(root, "diff", "--name-only", "--diff-filter=ACRT", "-z", head, at(w, "head")),
      "\0"
    );
    for (rel of items(additions)) {
      if (nonempty(rel) && (nonempty(joinPath(root, rel).exists()) || nonempty(joinPath(root, rel).is_symlink()))) {
        require2(
          nonempty(git2(root, "ls-files", "--", ":(literal)" + rel)),
          "目标与本地未跟踪或忽略的文件冲突"
        );
      }
    }
    git2(
      root,
      "merge",
      "--no-overwrite-ignore",
      "--no-edit",
      "-m",
      "集成需求 #" + str(at(t, "item")),
      at(w, "head")
    );
  }
  _new = git2(root, "rev-parse", "HEAD");
  git2(root, "merge-base", "--is-ancestor", at(w, "head"), _new);
  t["temporary"] = w;
  t["workspace"] = {
    kind: "primary",
    path: str(root),
    base: head,
    head: _new,
    mode: "write",
    branch: at(p, "personalBranch"),
    generation: at(t, "version")
  };
  t["stage"] = "build";
  t["integrationOwner"] = true;
  t["preIntegration"] = { candidate: at(t, "candidate"), evidence: at(t, "evidence") };
  reset_check(t);
  x = {
    op: "candidate",
    candidate: "integrated-" + str(at(t, "item")) + "-" + str(_new) + "-" + str(at(t, "version")),
    validation: at(at(t, "build"), "validation")
  };
  if (at(x, "validation") === "runtime" && nonempty(pending(t))) {
    update(t, { next: "集成后提交或工作区已变，原岗重验主路径再提交验收", candidate: "", evidence: "" });
    return null;
  }
  apply2(t, x, data, db);
  candidate2(db, t, x);
  return null;
}
function pending_tree(t) {
  let w;
  w = first(
    () => get(t, "temporary"),
    () => get(t, "workspace"),
    () => ({})
  );
  return chain(
    () => has(["done", "canceled"], at(t, "stage")),
    () => get(w, "kind") === "temporary",
    () => !nonempty(get(w, "removed"))
  );
}
var process_using = processUsing;
function cleanup(db, t, x) {
  let field, head, o, other, p, path2, root, w;
  p = bound(db, t);
  w = first(
    () => get(t, "temporary"),
    () => get(t, "workspace")
  );
  require2(
    nonempty(pending_tree(t)) && get(x, "confirmed") === true && get(p, "autoCleanup") === true && !nonempty(get(t, "jobs")) && !nonempty(get(t, "checkStop")) && !nonempty(get(t, "handoffs")),
    "仅回收已结束且确认无占用的团队临时工作树"
  );
  require2(
    has(["read", "write"], at(w, "mode")) && !nonempty(get(w, "preserved")),
    "保留用户文件或异常工作区"
  );
  if (at(t, "stage") === "canceled" || nonempty(get(t, "reportedFailures"))) {
    require2(
      equal(at(w, "head"), at(w, "base")) && !nonempty(get(w, "commits")),
      "未验收的代码成果需保留，核实后处理"
    );
  }
  ;
  [root, , head] = primary(p);
  path2 = verify(db, { ...t, workspace: w }, true);
  require2(
    !equal(path2, root) && equal(
      at(w, "branch"),
      str(at(p, "temporaryBranchPrefix")) + "/" + str(at(t, "item")) + "-v" + str(at(w, "generation"))
    ),
    "非本单临时分支"
  );
  require2(
    !nonempty(git2(path2, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory")),
    "存在被忽略的内容，先核对是否为可回收的本次构建产物"
  );
  require2(
    !any(
      (function* () {
        for (const line of items(splitlines(git2(path2, "ls-files", "--stage")))) {
          yield startswith(line, "160000 ");
        }
      })()
    ),
    "含子模块，保留核实"
  );
  require2(!nonempty(process_using(path2)), "临时树仍被进程引用或无法确认，保留待查");
  for (other of items(values2(tickets(db)))) {
    if (equal(at(other, "item"), at(t, "item"))) {
      continue;
    }
    for (field of ["workspace", "temporary"]) {
      o = first(
        () => get(other, field),
        () => ({})
      );
      require2(
        !nonempty(get(o, "path")) || nonempty(get(o, "removed")) || !equal(Path(at(o, "path")).resolve(), path2),
        "另一事项仍登记该目录"
      );
    }
  }
  require2(
    all(
      (function* () {
        for (const s of items(splitlines(git2(path2, "ls-files", "-v")))) {
          yield startswith(s, "H ");
        }
      })()
    ),
    "有特殊索引文件，保留核实"
  );
  require2(
    equal(git2(root, "merge-base", at(w, "head"), head), at(w, "head")),
    "存在尚未集成的提交，保留工作树"
  );
  require2(
    nonempty(clean2(path2)) && equal(git2(path2, "rev-parse", "HEAD"), at(w, "head")),
    "回收前工作树已变化"
  );
  git2(root, "worktree", "remove", path2);
  require2(
    equal(git2(root, "rev-parse", "refs/heads/" + at(w, "branch")), at(w, "head")),
    "分支已变化，保留分支"
  );
  git2(root, "branch", "-d", "--", at(w, "branch"));
  w["removed"] = true;
  return null;
}
var process_stamp = processStamp;
function proof(x) {
  let obj, p, pid, record8, stamp;
  obj = at(x, "runtime");
  if (isKind(obj, "dict") && has(obj, "components")) {
    require2(
      isKind(at(obj, "components"), "list") && nonempty(at(obj, "components")) && all(
        (function* () {
          for (const c of items(at(obj, "components"))) {
            yield chain(
              () => isKind(c, "dict"),
              () => !has(c, "components")
            );
          }
        })()
      ),
      "多组件验收需分别核实实际进程或镜像"
    );
    return {
      components: Array.from(
        (function* () {
          for (const c of items(at(obj, "components"))) {
            yield proof({ runtime: c });
          }
        })()
      )
    };
  }
  require2(
    isKind(obj, "dict") && nonempty(strip(get(obj, "deployment", ""))),
    "缺运行版本核实依据"
  );
  record8 = { deployment: at(obj, "deployment").slice(0, 240) };
  if (has(obj, "pid")) {
    pid = int(at(obj, "pid"));
    require2(0 < pid && pid <= 4294967295, "无效 PID");
    stamp = process_stamp(pid);
    require2(pid > 0 && nonempty(stamp), "运行进程不可用");
    update(record8, { pid, stamp });
  }
  if (has(obj, "artifact")) {
    p = Path(at(obj, "artifact"));
    require2(nonempty(p.is_absolute()) && nonempty(p.is_file()), "构建产物不存在");
    update(record8, { artifact: str(p.resolve()), digest: digest2([p.resolve()]) });
    if (has(record8, "stamp")) {
      require2(
        within(p.stat().st_mtime, Number(at(record8, "stamp")) / 1e7 - 11644473600 + 2),
        "产物晚于进程，版本待核实"
      );
    }
  }
  if (has(obj, "image")) {
    require2(
      nonempty(re.fullmatch("sha256:[0-9a-f]{64}", at(obj, "image"))),
      "使用实际运行镜像摘要"
    );
    record8["image"] = at(obj, "image");
  }
  require2(has(record8, "image") || has(record8, "pid"), "缺少实际进程或运行镜像");
  return record8;
}
function observe(db, t, x) {
  let current2, digest3, j, path2, source2, v;
  if (at(t, "stage") === "test" && nonempty(required(t))) {
    require2(
      nonempty(valid(t)),
      "先由测试工程师执行 rd.cjs test-plan <本次消息ID>，登记全量用例再进行实测"
    );
  }
  j = get(at(t, "jobs"), get(x, "job"));
  assertFree(t, x.job);
  require2(!j?.restartFor, "执行人使用 services 回执，前后实测由原测试岗登记");
  v = has(["build", "fix"], at(t, "stage")) ? get(t, "verification") : null;
  require2(
    nonempty(j) && (nonempty(v) || at(t, "stage") === "test" || nonempty(get(j, "jointCheck"))) && nonempty(at(j, "ref")) && equal(at(j, "ref"), get(x, "ref")),
    "请关联已派发的实测任务"
  );
  path2 = verify(db, t, !nonempty(v));
  if (nonempty(v)) {
    require2(
      equal(at(v, "role"), at(j, "role")) && !nonempty(get(j, "parentRef")),
      "原岗实测不能使用辅助回执"
    );
  }
  source2 = chain(
    () => v,
    () => at(v, "validation") === "source"
  );
  require2(nonempty(source2) || get(j, "environmentMode") === "exclusive", "运行实测需要独占环境");
  current2 = nonempty(source2) ? {} : proof(x);
  if (nonempty(v) && at(v, "kind") === "self") {
    current2["code"] = capture_code(t, j, path2);
  }
  if (at(at(t, "workspace"), "mode") === "runtime") {
    digest3 = get(at(x, "runtime"), "runtimeDigest");
    require2(
      nonempty(re.fullmatch("[0-9a-f]{64}", str(digest3))) && (nonempty(v) || equal(digest3, get(at(t, "build"), "runtimeDigest"))),
      "实际运行内容与候选摘要不符"
    );
    current2["runtimeDigest"] = digest3;
  }
  if (at(x, "point") === "before") {
    require2(!has(j, "before"), "已记录首次观测");
    if (j.restartCase) {
      require2(
        current2.artifact && current2.digest && current2.stamp && current2.pid && !current2.components,
        "重启验收须在操作前记录实际本机 PID 和产物 artifact 的绝对路径"
      );
    }
    if (j.restartCase) {
      const parts = t.smoke?.observed?.components ?? [t.smoke?.observed];
      const prior = parts.find((c) => c?.pid === current2.pid && c?.stamp === current2.stamp);
      if (prior?.artifact)
        require2(
          current2.artifact === prior.artifact && current2.digest === prior.digest,
          "与已核实交付产物不同，停止重启验证"
        );
    }
    if (!j.fullRetest && followup(t)?.passed) {
      require2(
        inherits(t, { ...j, before: current2, after: current2 }),
        "前次运行基线不匹配，先核对实际进程及版本说明。已变更时由负责人明确安排重新全验。"
      );
    }
    j["before"] = current2;
  } else {
    require2(x.point === "after" && j.before && !j.after, "需要先登记 before，每轮只接受一次 after");
    if (j.restartResult) require2(current2.pid === j.restartResult.pid, "复测进程与执行人回执不一致");
    verifyAfter(j, current2);
    j.after = current2;
  }
  return null;
}
function isolate_test_data(t, x, resources) {
  let allowed2, data, prefix, template;
  require2(
    get(x, "dataMode") === "write" && get(x, "environmentMode") === "exclusive",
    "新建测试数据需要保留写入与环境独占条件"
  );
  data = get(x, "testData");
  if (!nonempty(data)) {
    prefix = "QA" + str(at(t, "item")) + "-V" + str(at(t, "version")) + "-" + str(uuid.uuid4().hex.slice(0, 12));
    data = {
      prefix,
      resource: key2(
        plus(plus("data:" + at(t, "environment") + "/", at(t, "projectId")) + "/qa/", prefix)
      ),
      scope: "仅本轮新建对象。名称使用此前缀加唯一后缀，按本轮实际创建的 ID 操作。接管先核对原记录，不重复创建或修改既有数据。"
    };
    template = nonempty(get(x, "jointCheck")) ? null : get(get(t, "caseSource", {}), "copyFrom");
    if (nonempty(template)) {
      data["copyFrom"] = template;
      data["scope"] = "仅通过业务页面只读核对指定模板并复制，确认副本独立且标识与原件不同后才操作副本。副本用本次前缀加唯一后缀。不能复制则按原授权独立新建或报告阻塞。严禁改动、运行或发布原件。";
    }
    x["testData"] = data;
  }
  allowed2 = /* @__PURE__ */ new Set([key2("data:" + at(t, "dataScope")), at(data, "resource")]);
  require2(
    all(
      (function* () {
        for (const k of items(resources)) {
          yield first(
            () => !nonempty(startswith(k, "data:")),
            () => has(allowed2, k)
          );
        }
      })()
    ),
    "create 不能同时指定已有数据。已有对象用 dataMode=write 和真实 data 资源"
  );
  resources.push(at(data, "resource"));
  return null;
}
function resource_keys(db, t, x, resources) {
  let a, aliases, env2, expected, files, gateway, host, i, joint2, k, kind2, p, part2, path2, port, prefix, runtime_only, scope3, sep2, target3, v;
  if (!nonempty(get(t, "projectId"))) {
    return resources;
  }
  p = bound(db, t);
  path2 = verify(db, t);
  joint2 = get(x, "jointCheck");
  if (nonempty(joint2)) {
    verify(db, t, true);
    require2(
      !any(
        (function* () {
          for (const k2 of items(resources)) {
            yield startswith(k2, ["builder:", "schema:", "contract:"]);
          }
        })()
      ),
      "联调不写代码或构建"
    );
  }
  if (nonempty(get(t, "maintenance"))) {
    require2(
      at(at(t, "workspace"), "mode") === "write" && at(at(t, "workspace"), "kind") === "primary",
      "维护仅使用已绑定的本地主树"
    );
    return [key2("file:" + str(path2))];
  }
  for (k of items(resources)) {
    if (nonempty(startswith(k, "file:"))) {
      if (nonempty(joint2)) {
        require2(equal(k, key2("file:" + str(path2))), "联调仅锁定本单工作区");
        continue;
      }
      require2(nonempty(Path(k.slice(5)).resolve().is_relative_to(path2)), "不属于本单工作区");
      require2(
        !any(
          (function* () {
            for (const f of items(get(at(t, "workspace"), "preserved", {}))) {
              yield overlap(k, key2("file:" + str(joinPath(path2, f))));
            }
          })()
        ),
        "保留已有改动，请缩小写范围或在规划时隔离重叠修改"
      );
    }
  }
  runtime_only = at(at(t, "workspace"), "mode") === "runtime";
  v = has(["build", "fix"], at(t, "stage")) ? get(t, "verification") : null;
  if (nonempty(v) && at(v, "kind") === "design") {
    files = Array.from(
      (function* () {
        for (const k2 of items(resources)) {
          if (!nonempty(startswith(k2, "file:"))) continue;
          yield k2;
        }
      })()
    );
    expected = nonempty(at(v, "document")) ? [key2("file:" + str(joinPath(path2, at(v, "document"))))] : [];
    require2(
      equal(files, expected) && all(
        (function* () {
          for (const k2 of items(resources)) {
            yield startswith(k2, ["slot:", "file:"]);
          }
        })()
      ) && !any(
        (function* () {
          for (const k2 of ["buildTool", "dataMode", "accountPool", "environmentMode"]) {
            yield get(x, k2);
          }
        })()
      ),
      "只读调研用默认名额，写文档仅登记该文档，不申请业务资源"
    );
    return resources;
  }
  if (nonempty(v)) {
    require2(
      !any(
        (function* () {
          for (const k2 of items(resources)) {
            yield startswith(k2, ["schema:", "contract:"]);
          }
        })()
      ),
      "契约与结构变更需独立验收"
    );
    require2(
      at(v, "validation") === "source" || get(x, "environmentMode") === "exclusive",
      "一次完成运行实测须预留独占环境"
    );
    if (nonempty(runtime_only)) {
      require2(get(x, "dataMode") === "write", "配置修改需声明 dataMode=write");
    } else {
      require2(get(x, "dataMode") !== "write", "有业务数据写入风险请先改为独立验收");
    }
  }
  if (nonempty(runtime_only)) {
    require2(
      !nonempty(get(x, "buildTool")) && !any(
        (function* () {
          for (const k2 of items(resources)) {
            yield startswith(k2, ["file:", "builder:"]);
          }
        })()
      ),
      "纯运行任务不可写项目文件或构建，请核实授权后再申请代码工作区"
    );
  } else if (!nonempty(joint2) && has(["前端工程师", "后端工程师"], at(x, "role")) && has(["build", "fix"], at(t, "stage"))) {
    require2(
      at(at(t, "workspace"), "mode") === "write" && any(
        (function* () {
          for (const k2 of items(resources)) {
            yield startswith(k2, "file:");
          }
        })()
      ),
      "工程师写入需声明本单 file 资源"
    );
  }
  if (get(x, "dataMode") === "write" && (nonempty(runtime_only) || nonempty(joint2) || at(t, "stage") === "test" && equal(at(x, "role"), QA))) {
    require2(get(x, "environmentMode") === "exclusive", "网页写入需要 environmentMode=exclusive");
    scope3 = key2("data:" + at(t, "dataScope"));
    require2(
      any(
        (function* () {
          for (const k2 of items(resources)) {
            yield chain(
              () => startswith(k2, "data:"),
              () => !nonempty(overlap(k2, scope3))
            );
          }
        })()
      ),
      "事项 dataScope 已自动登记，不能代替目标。独立验收仅新建用 dataMode=create，无需手填标识。修改已有对象用 write 并传 data:服务/真实对象ID"
    );
  }
  env2 = get(x, "environmentMode");
  if (at(t, "stage") === "test" && at(at(t, "build"), "validation") === "runtime" && equal(at(x, "role"), at(t, "tester"))) {
    require2(env2 === "exclusive", "运行验收请预留独占环境");
  }
  if (nonempty(env2)) {
    require2(has(["exclusive", "read"], env2), "环境模式无效");
    prefix = env2 === "exclusive" ? "service:" : "service-read:";
    resources = plus(
      resources,
      Array.from(
        (function* () {
          for (const v2 of [
            "env/" + at(p, "environment"),
            ...items(at(at(p, "runtime"), "services"))
          ]) {
            yield key2(plus(prefix, v2));
          }
        })()
      )
    );
    gateway = get(at(p, "runtime"), "nginx");
    if (nonempty(gateway)) {
      target3 = "nginx/" + gateway;
      if (!has(resources, key2("service:" + target3))) {
        resources.push(key2("service-read:" + target3));
      }
    }
  }
  if (get(x, "dataMode") === "write") {
    resources.push("data:" + at(t, "dataScope"));
  }
  if (get(x, "buildTool") === "maven") {
    resources.push("builder:local/maven");
  }
  if (env2 === "exclusive" && (nonempty(joint2) || at(t, "stage") === "test" || at(x, "role") === "实施运维工程师") && !nonempty(runtime_only)) {
    resources.push(key2("file:" + str(path2)));
  }
  aliases = get(policy2(db), "localHosts", []);
  for ([i, a] of items(enumerate(resources))) {
    ;
    [kind2, part2] = split(a, ":", 1);
    [host, sep2, port] = partition(part2, "/");
    if (has(["service", "service-read"], kind2) && has(aliases, host) && nonempty(sep2)) {
      resources[i] = plus(kind2 + ":localhost/", port);
    }
  }
  return list(unique(resources));
}
function handle(db, t, x, data) {
  let common2, head, op, p, path2, w;
  op = at(x, "op");
  if (op === "observe") {
    return observe(db, t, x);
  }
  if (op === "commit") {
    return commit(db, t, x);
  }
  require2(
    !nonempty(at(t, "jobs")) && !nonempty(get(t, "checkStop")),
    "仍有在途任务或待核查写入"
  );
  if (op === "reconcile-branch") {
    require2(
      at(t, "stage") === "integrate" && at(at(t, "workspace"), "kind") === "temporary",
      "仅待集成的临时分支可处理冲突"
    );
    verify(db, t, true);
    update(t, {
      stage: "build",
      candidate: "",
      evidence: "",
      next: "在当前临时分支合入个人分支最新提交并解决冲突，然后重新验收"
    });
    pop(t, "testRef", null);
    pop(t, "runtimeProof", null);
    return null;
  }
  if (op === "adopt") {
    require2(
      has(["build", "fix", "plan"], at(t, "stage")) && at(at(t, "workspace"), "mode") === "write" && get(x, "reviewed") === true,
      "须核实新提交和本单归属"
    );
    w = at(t, "workspace");
    p = bound(db, t);
    path2 = Path(at(w, "path"));
    common2 = joinPath(Path(at(p, "root")), ".git").resolve();
    head = verify_root(path2, at(w, "branch"), common2);
    require2(
      equal(at(x, "previous"), at(w, "head")) && equal(at(x, "head"), head) && nonempty(clean2(path2)),
      "工作区未清理或提交变化"
    );
    git2(path2, "merge-base", "--is-ancestor", at(w, "head"), head);
    require2(
      nonempty(
        nonempty(get(p, "protected")) ? !nonempty(
          git2(path2, "diff", "--name-only", at(w, "head"), head, "--", ...items(at(p, "protected")))
        ) : true
      ),
      "存在受保护文件变更"
    );
    update(w, { head });
    return null;
  }
  if (op === "workspace") {
    require2(
      !nonempty(get(t, "verification")) || equal(at(at(t, "workspace"), "mode"), at(x, "mode")),
      "范围变化先切回独立验收"
    );
    return assign3(db, t, x, data);
  }
  if (op === "integrate") {
    return integrate(db, t, data);
  }
  if (op === "cleanup") {
    return cleanup(db, t, x);
  }
  throw new ValueError("未知工作区操作");
}

// scheduler/handoff.ts
var OPS = "实施运维工程师";
var CHANNELS = /* @__PURE__ */ new Set(["ui", "api", "data", "manual", "source", "mock", "ops"]);
function define(t, x) {
  let ac, c, cases, checks, key5;
  if (!has(x, "cases")) {
    return null;
  }
  cases = at(x, "cases");
  require2(isKind(cases, "dict") && nonempty(cases), "用例按稳定编号提供");
  for ([key5, c] of items(entries2(cases))) {
    safe(key5, 64);
    require2(
      isKind(c, "dict") && equal(set(c), /* @__PURE__ */ new Set(["ac", "via", "action", "expect"])) && has(at(t, "criteria"), at(c, "ac")),
      "用例需要 ac、via、action、expect 并关联本批验收项"
    );
    require2(
      has(CHANNELS, at(c, "via")),
      plus(key5 + " 的 via 可选 ", join2(", ", sorted([CHANNELS], {})))
    );
    safe(at(c, "action"));
    safe(at(c, "expect"));
    if (has(get(t, "cases", {}), key5)) {
      require2(equal(at(at(t, "cases"), key5), c), "已冻结的用例变更走需求变更");
    }
  }
  update(setdefault(t, "cases", {}), cases);
  for ([ac, checks] of items(entries2(get(t, "checks", {})))) {
    if (has(checks, "flow") && nonempty(get(get(t, "review", {}), "hasUI")) && any(
      (function* () {
        for (const c2 of items(values2(at(t, "cases")))) {
          yield equal(at(c2, "ac"), ac);
        }
      })()
    )) {
      require2(
        any(
          (function* () {
            for (const c2 of items(values2(at(t, "cases")))) {
              yield chain(
                () => equal(at(c2, "ac"), ac),
                () => at(c2, "via") === "ui"
              );
            }
          })()
        ),
        ac + " 缺少页面操作用例"
      );
    }
  }
  return null;
}
function prepare2(t, x) {
  let c, key5, via;
  define(t, x);
  if (!has(x, "channels")) {
    return null;
  }
  require2(
    !nonempty(get(t, "history")) && !nonempty(get(t, "caseReport")) && !nonempty(get(t, "verification")) && at(t, "stage") === "build" && get(get(t, "strategy", {}), "workType") === "verify",
    "仅首次只读核查候选前可更正结果项渠道"
  );
  safe(get(x, "channelReason"));
  for ([key5, via] of items(entries2(at(x, "channels")))) {
    c = get(get(t, "cases", {}), key5);
    require2(
      nonempty(c) && equal(get(get(t, "checks", {}), at(c, "ac")), ["result"]) && has(["ops", "manual"], via),
      "仅更正运维或人工核查的结果项，不能替代页面、逻辑或布局实测"
    );
    c["via"] = via;
  }
  return null;
}
function usage_text(value) {
  require2(isKind(value, "str"), "usage 需要脱敏操作说明文本");
  return safe(value, len(value));
}
function record5(t, j, x) {
  let component, data, ended, key5, old, pid, prefix, prev, r, results, retried, row, stamp, state, updates;
  if (has(x, "usage")) {
    require2(
      has(ENGINEERS, at(j, "role")) && has(["build", "fix"], at(t, "stage")) && nonempty(get(j, "ref")) && nonempty(get(x, "completed")),
      "操作提示仅随已完成的开发回执传递"
    );
    setdefault(t, "usage", {})[at(j, "role")] = {
      text: usage_text(at(x, "usage")),
      ac: first(
        () => get(j, "scope"),
        () => at(t, "criteria")
      )
    };
  }
  results = get(x, "results");
  if (results !== null) {
    require2(
      equal(at(j, "role"), assignment(t)) && (at(t, "stage") === "test" || nonempty(get(t, "verification"))) && nonempty(get(x, "completed")) && nonempty(get(j, "ref")),
      "仅本轮实际验收回执可登记用例"
    );
    require2(
      isKind(results, "dict") && nonempty(results) && within(set(results), set(get(t, "cases", {}))),
      "用例编号不属于本轮"
    );
    for ([key5, row] of items(entries2(results))) {
      require2(
        isKind(row, "dict") && equal(set(row), /* @__PURE__ */ new Set(["via", "status", "actual", "evidence"])) && has(CHANNELS, at(row, "via")) && has(["PASS", "FAIL", "BLOCKED", "UNTESTED"], at(row, "status")),
        key5 + " 需带 via、status、actual、evidence"
      );
      safe(at(row, "actual"), 500);
      safe(at(row, "evidence"), 500);
    }
    old = get(t, "caseReport", {});
    prev = {};
    if (t.stage === "test" && t.build?.caseDesign && !t.verification) validateResults(t, j, results);
    if (inherits(t, j)) {
      prev = record(
        (function* () {
          for (const [k, v] of items(entries2(at(old, "results")))) {
            if (!(at(v, "status") === "PASS" && old.refs?.[k] && has(at(t, "cases"), k) && equal(at(v, "via"), at(at(at(t, "cases"), k), "via"))))
              continue;
            yield [k, v];
          }
        })()
      );
    }
    retried = {};
    if (equal(get(old, "candidate"), get(t, "candidate")) && equal(get(old, "version"), at(t, "version"))) {
      retried = {
        ...get(old, "retested", {}),
        ...record(
          (function* () {
            for (const k of items(results)) {
              if (!has(get(old, "results", {}), k)) continue;
              yield [k, at(at(at(old, "results"), k), "status")];
            }
          })()
        )
      };
    }
    t["caseReport"] = {
      retested: retried,
      scopeHash: signature(t),
      ...j.restartObserved ? { restart: { case: j.restartCase, from: j.before, to: j.after } } : {},
      ref: at(j, "ref"),
      version: at(t, "version"),
      candidate: get(t, "candidate"),
      role: at(j, "role"),
      observed: get(j, "after"),
      results: { ...prev, ...results },
      refs: record(
        (function* () {
          for (const k of items(union(set(prev), set(results)))) {
            yield [k, has(results, k) ? at(j, "ref") : at(at(old, "refs"), k)];
          }
        })()
      )
    };
  }
  if (has(x, "fixture")) {
    data = at(x, "fixture");
    prefix = get(get(j, "testData", {}), "prefix");
    require2(
      nonempty(results) && nonempty(prefix) && isKind(data, "dict") && equal(set(data), /* @__PURE__ */ new Set(["name", "method", "retained", "note"])) && has(["copy", "new"], at(data, "method")) && isKind(at(data, "retained"), "bool") && nonempty(startswith(safe(at(data, "name"), 180), prefix + "-")),
      "只登记本轮前缀的副本或独立新建对象，填写 name、method、retained 和 note"
    );
    safe(at(data, "note"), 400);
    require2(
      at(data, "method") !== "copy" || nonempty(get(at(j, "testData"), "copyFrom")),
      "未指定复制来源"
    );
    at(t, "caseReport")["fixture"] = data;
  }
  updates = get(x, "services");
  if (updates !== null) {
    require2(isKind(updates, "dict") && nonempty(updates), "services 按组件填写");
  }
  record3(t, j, x);
  if (updates === null) {
    require2(
      !(equal(get(j, "role"), OPS) && get(j, "environmentMode") === "exclusive" && nonempty(get(x, "completed"))),
      "实施岗更新或复用后请附 services 回执。若阻塞请按实际停止状态登记"
    );
    return null;
  }
  require2(
    has(union(ENGINEERS, /* @__PURE__ */ new Set([OPS])), at(j, "role")) && (has(["build", "fix"], at(t, "stage")) || t.stage === "test" && !!j.restartFor) && has(["read", "exclusive"], get(j, "environmentMode")) && nonempty(get(j, "ref")) && nonempty(get(x, "completed")) && nonempty(get(t, "projectId")),
    "仅本项目已绑定环境的开发或实施岗可登记已核实的本机运行版本"
  );
  for ([component, r] of items(entries2(updates))) {
    safe(component, 70);
    require2(
      isKind(r, "dict") && within(set(r), /* @__PURE__ */ new Set(["action", "head", "version", "pid", "health", "state"])) && has(["started", "restarted", "hot", "reused", "stopped", "failed", "observed"], get(r, "action")),
      component + " 需 action、pid、health、state 和实际 head 或独立 version"
    );
    if (at(j, "environmentMode") === "read" || nonempty(get(j, "jointCheck"))) {
      require2(has(["observed", "reused", "failed"], at(r, "action")), "只读诊断不能登记服务更新");
    }
    state = get(r, "state", "unknown");
    require2(
      has(["ready", "degraded", "down", "unknown"], state),
      component + " state 需 ready/degraded/down/unknown"
    );
    ended = has(["stopped", "failed"], at(r, "action"));
    if (nonempty(ended)) {
      require2(state !== "ready", "停止或失败不能标就绪");
    }
    if (has(r, "head")) {
      require2(
        equal(at(r, "head"), at(at(t, "workspace"), "head")),
        component + " 版本不符，记录实际 version 并报告差异"
      );
    }
    if (has(r, "version")) {
      safe(at(r, "version"), 180);
    }
    require2(
      nonempty(ended) || nonempty(get(r, "head")) || nonempty(get(r, "version")),
      component + " 需要实际版本依据"
    );
    safe(get(r, "health"), 500);
    pid = get(r, "pid");
    require2(
      nonempty(ended) && pid === null || isKind(pid, "int") && 0 < pid && pid < 2 ** 32,
      component + " 需要实际 pid"
    );
    stamp = nonempty(ended) ? null : process_stamp(pid);
    require2(nonempty(stamp) || nonempty(ended), "进程已退出，先核实运行结果");
    setdefault(t, "services", {})[component] = {
      ...r,
      state,
      stamp,
      ref: at(j, "ref"),
      environment: at(t, "environment"),
      at: now()
    };
  }
  return null;
}
function services(t) {
  let advice2, k, live, out, r, state;
  out = {};
  for ([k, r] of items(entries2(get(t, "services", {})))) {
    live = false;
    if (nonempty(at(r, "stamp")) && equal(at(r, "environment"), get(t, "environment")) && (!nonempty(get(r, "head")) || equal(at(r, "head"), get(get(t, "workspace", {}), "head")))) {
      try {
        live = equal(process_stamp(at(r, "pid")), at(r, "stamp"));
      } catch (_caught) {
        if (_caught instanceof Exit) throw _caught;
      }
    }
    state = get(r, "state", "unknown");
    if (nonempty(re.search("(?i)\\b(?:DOWN|503|OUT_OF_SERVICE)\\b", at(r, "health")))) {
      state = "down";
    }
    advice2 = "先核对版本、健康和影响范围，禁止直接重启";
    if (nonempty(live) && state === "ready") {
      advice2 = "核对当前就绪及实际产物一致后复用";
    }
    out[k] = { ...r, state, advice: advice2 };
  }
  return out;
}
function gaps(t) {
  let c, key5, missing, r, ref, report2, results;
  report2 = get(t, "caseReport", {});
  ref = at(t, "stage") === "test" ? get(t, "testRef") : get(get(t, "inlineProof", {}), "ref");
  results = nonempty(ref) && equal(get(report2, "ref"), ref) && equal(get(report2, "version"), at(t, "version")) ? get(report2, "results", {}) : {};
  missing = {};
  for ([key5, c] of items(entries2(get(t, "cases", {})))) {
    r = get(results, key5, {});
    if (get(r, "status") !== "PASS") {
      missing[key5] = get(r, "status", "缺结果");
    } else if (!equal(at(r, "via"), at(c, "via"))) {
      missing[key5] = plus("需 " + at(c, "via") + "，实测 ", at(r, "via"));
    }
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
    throw Error(issue2.reason + "。按真实可观测方式更正 cases。仅有模拟证据时保留未验证，不得改标签充当实测。");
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
function validate(t, p) {
  const next2 = merged(t, p);
  if (p.cases && !t.verification && t.integration !== "source" && t.build?.validation !== "source")
    requireCoverage(next2);
}
function install(t, p) {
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
  const matches = history.filter(
    (e) => e.op === "change" && e.item === t.item && e.version === change.version && e.reviewed === true && e.risk === "low" && !e.required && e.cases && ["origin", "criteria", "affected", "note", "impact"].every((k) => equal(e[k], change[k]))
  );
  const last = matches.at(-1);
  ensure(last && matches.every((e) => equal(e.cases, last.cases)), "变更未核实或同版本有冲突，不能自动恢复");
  const prior = history.filter(
    (e) => e.item === t.item && e.version === change.version && e.cases && ["build", "candidate"].includes(e.op) && e.rev < last.rev
  ).at(-1);
  ensure(prior && equal(Object.keys(prior.cases).sort(), Object.keys(last.cases).sort()), "原用例集合不一致");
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
function matchesSmoke(t) {
  const proof2 = t.smoke;
  if (!proof2) return false;
  const expected = current(t);
  if (equal(proof2.baseline, expected)) return true;
  const a = t.caseRestoration;
  if (proof2.via !== "ui" || !a?.smokeRef || !a.restored.every((id) => t.cases?.[id]?.via === "api") || proof2.ref !== a.smokeRef || kind(t) !== proof2.via || a.version !== t.version || !equal(a.cases, t.cases))
    return false;
  return equal(proof2.baseline, {
    ...expected,
    cases: expected.cases.filter((k) => !a.restored.includes(k))
  });
}
function recoverCases(db, item, rev, apply3 = false) {
  const row = db.execute("SELECT data FROM tickets WHERE id=?", [item]).fetchone();
  ensure(row, "原事项不存在");
  const t = json.loads(row[0]);
  if (t.caseRestoration?.version === t.version && !inspectCoverage(t))
    return { item, unchanged: true, rev: t.rev, cases: Object.keys(t.cases ?? {}).length };
  ensure(t.rev === rev, "事项版本变化，请重新读取");
  const events2 = db.execute("SELECT data FROM events WHERE item=? AND json_extract(data,'$.version')=? ORDER BY rowid", [
    item,
    t.version - 1
  ]).map((r) => json.loads(r[0]));
  const { updated, restored, origin: origin2 } = repairDefinition(t, events2);
  ensure(restored.length, "没有需要修复的定义");
  const saved = t.smoke;
  const preserve = saved?.via === "ui" && restored.every((id) => updated.cases[id].via === "api") && saved.ref === t.lastSmoke?.ref && t.lastSmoke?.status === "PASS" && equal(saved.baseline, current(t)) && saved.via === kind(updated) && saved.via === kind(t);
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
    db.execute("UPDATE tickets SET data=? WHERE id=? AND data=?", [
      json.dumps(updated, { ensure_ascii: false, sort_keys: true }),
      item,
      row[0]
    ]).rowcount === 1,
    "事项已变化"
  );
  db.execute("INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)", [token, item, at2, json.dumps(audit)]);
  return { ...result3, rev: updated.rev };
}

// scheduler/approval.ts
var LABELS = {
  requirements: "需求范围",
  prototype: "交互原型",
  experience: "需求与原型",
  architecture: "架构取舍",
  solution: "技术设计与代码实施计划",
  change: "增量变更",
  repair: "新修复方案",
  operations: "环境更新",
  workflow: "流程节点确认"
};
var FIELDS3 = ["size", "hasUI", "reviewMode", "reviewSteps", "requiredSteps", "reviewReason"];
function options3(x) {
  return record(
    (function* () {
      for (const k of items(FIELDS3)) {
        if (!has(x, k)) continue;
        yield [k, at(x, k)];
      }
    })()
  );
}
function policy(x) {
  let chosen, _default, forced, mode, normal, size, steps, ui;
  if (get(x, "workType") === "maintenance") {
    require2(
      !nonempty(get(x, "requiredSteps")) && !nonempty(get(x, "reviewSteps")) && get(x, "reviewMode", "smart") === "smart" && get(x, "size", "S") === "S" && !nonempty(get(x, "hasUI")),
      "维护不承接产品审批或功能改动，单独关联原事项"
    );
    x = { ...x, size: "S", hasUI: false };
  }
  size = get(x, "size", nonempty(get(x, "smallBatch")) ? "S" : "M");
  ui = get(x, "hasUI", true);
  mode = get(x, "reviewMode", "smart");
  require2(has(["S", "M", "L", "XL"], size) && isKind(ui, "bool"), "规模或界面标识无效");
  require2(
    !nonempty(get(x, "smallBatch")) || has(["S", "M"], size),
    "大需求不能借小项合办跳过评审"
  );
  require2(has(["smart", "staged", "specified", "auto"], mode), "审批模式无效");
  normal = plus(plus(["requirements"], nonempty(ui) ? ["prototype"] : []), ["solution"]);
  _default = at(
    { S: [], M: [], L: [nonempty(ui) ? "experience" : "requirements", "solution"], XL: normal },
    size
  );
  chosen = get(x, "reviewSteps", []);
  forced = get(x, "requiredSteps", []);
  for (steps of [chosen, forced]) {
    require2(
      isKind(steps, "list") && all(
        (function* () {
          for (const a of items(steps)) {
            yield chain(
              () => has(LABELS, a),
              () => !has(["change", "repair", "operations", "workflow"], a)
            );
          }
        })()
      ),
      "审批节点无效"
    );
  }
  require2(mode !== "specified" || nonempty(chosen), "按需审批需指定节点");
  if (has(["auto", "specified"], mode)) {
    require2(
      nonempty(
        strip(
          str(
            first(
              () => get(x, "reviewReason"),
              () => ""
            )
          )
        )
      ),
      "核实用户明确选择的审批方式"
    );
  }
  steps = plus(
    plus(at({ smart: _default, staged: normal, specified: [], auto: [] }, mode), chosen),
    forced
  );
  if (has(steps, "experience") && (has(steps, "requirements") || has(steps, "prototype"))) {
    steps = plus(
      Array.from(
        (function* () {
          for (const s of items(steps)) {
            if (!(s !== "experience")) continue;
            yield s;
          }
        })()
      ),
      normal.slice(0, -1)
    );
  }
  return {
    size,
    classified: has(x, "size"),
    hasUI: ui,
    mode,
    steps: Array.from(
      (function* () {
        for (const k of items(LABELS)) {
          if (!has(steps, k)) continue;
          yield k;
        }
      })()
    ),
    required: forced,
    reason: get(x, "reviewReason", ""),
    accepted: {}
  };
}
function pending2(t) {
  let p;
  p = get(t, "review", {});
  return next(
    (function* () {
      for (const s of items(get(p, "steps", []))) {
        if (!!has(get(p, "accepted", {}), s)) continue;
        yield s;
      }
    })(),
    null
  );
}
function intent(t) {
  let a;
  if (nonempty(get(t, "approval"))) {
    a = at(t, "approval");
    return {
      awaiting: "user",
      reviewStep: at(a, "step"),
      request: at(a, "id"),
      artifact: at(a, "artifact")
    };
  }
  if (nonempty(get(t, "handoffs")) || nonempty(get(t, "recoveryLimit")) || nonempty(get(t, "slotWait")) || nonempty(get(t, "accountWait"))) {
    return {};
  }
  if (nonempty(get(t, "changeDraft")) && !nonempty(at(t, "jobs")) && !has(["paused", "blocked", "decision", "canceled", "done"], at(t, "stage"))) {
    return { awaiting: "change-review" };
  }
  if (at(t, "stage") === "plan" && nonempty(pending2(t)) && !nonempty(at(t, "jobs")) && !nonempty(get(t, "workspaceWait"))) {
    return { nextAction: "prepare-review", reviewStep: pending2(t) };
  }
  if (["plan", "build", "test", "fix"].includes(t.stage) && !pending2(t) && !nonempty(t.jobs) && !t.workspaceWait && !busy(t) && workflowNext(t.workflow)?.reviewStep)
    return { nextAction: "prepare-review", reviewStep: "workflow" };
  return {};
}
function guard3(t, x) {
  let op;
  op = at(x, "op");
  if (workflowNext(t.workflow)?.reviewStep && (["build", "candidate", "commit", "integrate", "adopt"].includes(op) || op === "verdict" && x.result === "PASS"))
    throw new ValueError("当前流程确认尚未完成，先提交本步材料并核实用户答复");
  if (nonempty(get(t, "approval"))) {
    require2(
      has(["answer", "sync", "note", "cancel", "guides"], op),
      "等待本次明确答复，不能代批或直接恢复"
    );
  }
  if (nonempty(get(t, "changeDraft")) && has(
    [
      "build",
      "commit",
      "candidate",
      "integrate",
      "verdict",
      "reserve",
      "append",
      "revise",
      "review",
      "ruling"
    ],
    op
  ) && !(op === "reserve" && has(get(t, "handoffs", {}), get(x, "role")))) {
    throw new ValueError("先核对待处理的增量，保留原实现");
  }
  if (nonempty(get(t, "approval")) && op === "cancel") {
    require2(get(x, "wholeTask") === true, "需明确取消整单，审批选项使用 answer");
  }
  if (nonempty(pending2(t)) && has(["build", "commit", "candidate", "integrate", "adopt", "reconcile-branch"], op)) {
    throw new ValueError("先完成本单审批 · " + at(LABELS, pending2(t)));
  }
  if (nonempty(get(t, "changeDraft")) && op === "cancel") {
    require2(
      get(x, "wholeTask") === true,
      "如需取消整单请核实用户选择；仅放弃增量用 change 重新提交后答复"
    );
  }
  if (op === "build" && has(["L", "XL"], get(get(t, "review", {}), "size"))) {
    require2(
      has(["independent", "design"], get(x, "verification", "independent")),
      "较大研发交付保留独立验收"
    );
  }
  if (op === "reserve" && at(t, "stage") === "plan" && has(["prototype", "experience"], pending2(t))) {
    require2(get(x, "role") !== "测试工程师", "原型由前端自检后直接提交用户确认，不派测试工程师");
  }
  if (nonempty(pending2(t)) && op === "reserve") {
    require2(
      at(t, "stage") === "plan" && !(get(x, "dataMode") === "write") && !nonempty(get(x, "buildTool")) && !any(
        (function* () {
          for (const k of items(get(x, "resources", []))) {
            yield startswith(lower(strip(k)), "file:");
          }
        })()
      ),
      "待审时只做分析、设计和独立原型，不写业务源码"
    );
  }
  if (op === "revise" && nonempty(get(t, "projectId"))) {
    require2(
      has(["plan", "queued"], at(t, "stage")) && !nonempty(get(get(t, "review", {}), "accepted")),
      "已有审批或正在实施，请使用 change 增量变更"
    );
  }
  if (op === "append" && nonempty(get(get(t, "review", {}), "steps"))) {
    throw new ValueError("审批范围内的变更走 change，保留原有结论");
  }
  return null;
}
function start(t, x, step, extra2 = null) {
  let a;
  require2(
    !nonempty(get(t, "approval")) && !nonempty(at(t, "jobs")) && !nonempty(waits(t)) && !nonempty(get(t, "checkStop")) && !nonempty(get(t, "handoffs")) && !nonempty(get(t, "workspaceWait")),
    "请先核实实际执行与未决派工"
  );
  a = {
    id: uuid.uuid4().hex,
    step,
    version: at(t, "version"),
    prior: at(t, "stage"),
    artifact: val(x, "artifact", 600),
    summary: val(x, "note", 800)
  };
  if (nonempty(extra2)) {
    update(a, extra2);
  }
  update(t, { approval: a, stage: "decision", next: "待确认 · " + at(LABELS, step) });
  return null;
}
function review(t, x) {
  let step;
  step = val(x, "step");
  if (step === "workflow") {
    const stage = workflowNext(t.workflow);
    require2(
      stage?.reviewStep === "workflow" && !pending2(t) && t.run && ["plan", "build", "test", "fix"].includes(t.stage),
      "核对当前流程的待确认步骤和原有审批"
    );
    return start(t, x, step, { workflowIndex: stage?.index, workflowRevision: stage?.revision });
  }
  require2(
    equal(step, pending2(t)) && at(t, "stage") === "plan" && nonempty(get(t, "run")),
    "审批阶段不符或已确认"
  );
  start(t, x, step);
  return null;
}
function delta(t, x) {
  let criteria, draft, impact, k, needs_review, prior, proposal;
  require2(
    nonempty(get(t, "projectId")) && has(["build", "test", "fix", "plan", "diagnose", "escalate"], at(t, "stage")) && !nonempty(get(t, "recoveryLimit")) && !nonempty(get(t, "integrationOwner")) && !nonempty(get(t, "workspaceWait")),
    "当前不能应用新范围，先记录影响并核实执行现场"
  );
  criteria = names(x, "criteria");
  require2(
    !nonempty(intersect(set(criteria), set(get(t, "nextBatch", [])))),
    "下一批项目不能重复计入"
  );
  impact = val(x, "impact", 500);
  proposal = {
    criteria,
    impact,
    note: val(x, "note", 600),
    affected: names(x, "affected"),
    origin: val(x, "origin", 240)
  };
  require2(
    within(set(at(proposal, "affected")), union(set(at(t, "criteria")), set(criteria))),
    "标明受影响的验收项"
  );
  require2(
    within(difference(set(at(t, "criteria")), set(criteria)), set(at(proposal, "affected"))),
    "新增、移除项必须纳入影响范围"
  );
  for (k of ["touches", "checks"]) {
    if (has(x, k)) {
      proposal[k] = at(x, k);
    }
  }
  if (has(x, "cases")) {
    proposal["cases"] = at(x, "cases");
  } else if (nonempty(get(t, "changeDraft")) && all(
    (function* () {
      for (const k2 of ["criteria", "affected", "origin", "impact"]) {
        yield equal(get(at(at(t, "changeDraft"), "proposal"), k2), get(proposal, k2));
      }
    })()
  )) {
    prior = at(at(t, "changeDraft"), "proposal");
    if (has(prior, "cases")) {
      proposal["cases"] = at(prior, "cases");
    }
  }
  configure2({ criteria }, proposal);
  validate(t, proposal);
  needs_review = !(get(x, "risk") === "low" && get(x, "reviewed") === true && !nonempty(get(x, "required")) && !nonempty(get(get(t, "review", {}), "accepted")) && within(set(at(t, "criteria")), set(criteria)));
  if (nonempty(at(t, "jobs")) || nonempty(get(t, "checkStop")) || nonempty(waits(t)) || nonempty(get(t, "handoffs"))) {
    require2(!nonempty(get(t, "changeDraft")), "已有待决变更，核对后合并");
    update(t, {
      changeDraft: { proposal, required: needs_review },
      next: "先完成不受影响的工作，核实受影响派工后处理增量"
    });
    return null;
  }
  draft = pop(t, "changeDraft", {});
  if (!nonempty(needs_review) && !nonempty(get(draft, "required"))) {
    apply_delta(t, proposal);
  } else {
    start(t, x, "change", { proposal });
  }
  return null;
}
function apply_delta(t, p) {
  let d, k;
  setdefault(t, "changes", []).push({
    version: at(t, "version"),
    prior: at(t, "criteria"),
    candidate: at(t, "candidate"),
    evidence: get(t, "evidence", ""),
    testRef: get(t, "testRef"),
    stage: at(t, "stage"),
    ...p
  });
  update(t, {
    version: at(t, "version") + 1,
    criteria: at(p, "criteria"),
    candidate: "",
    evidence: "",
    next: "沿用已有实现，仅补变更与相关回归"
  });
  reset2(t, p);
  install(t, p);
  pop(t, "build", null);
  pop(t, "lastStep", null);
  reset_check(t);
  if (has(["plan", "build", "test"], at(t, "stage"))) {
    update(t, { stage: at(t, "stage") === "plan" ? "plan" : "build", owner: "研发总负责人" });
  } else if (nonempty(get(t, "repair"))) {
    for (k of ["fixRef", "diagnoseRef"]) {
      pop(at(t, "repair"), k, null);
    }
    if (at(t, "stage") === "escalate") {
      update(t, { stage: "diagnose", owner: "架构师", next: "保留缺陷次数，复核本次变更与未解决根因" });
    }
  }
  if (nonempty(get(t, "repair")) && (!within(set(at(at(t, "repair"), "failed")), set(at(t, "criteria"))) || get(get(t, "repair", {}), "owner") === "测试工程师")) {
    update(t, { stage: "build", owner: "研发总负责人" });
    pop(t, "repair", null);
  }
  for (d of items(values2(get(t, "defects", {})))) {
    if (!has(at(t, "criteria"), at(d, "criterion")) && at(d, "state") === "open") {
      d["state"] = "scope-changed";
    }
  }
  return null;
}
function answer(t, x) {
  let a, note, ref, response, step;
  a = get(t, "approval");
  require2(
    nonempty(a) && equal(get(x, "request"), at(a, "id")) && equal(at(a, "version"), at(t, "version")) && at(t, "stage") === "decision",
    "找不到对应的待审版本，迟到答复不执行"
  );
  response = val(x, "choice");
  require2(has(["approve", "revise", "hold", "cancel"], response), "答复无效");
  ref = val(x, "replyRef", 240);
  require2(
    all(
      (function* () {
        for (const o of items(get(t, "decisions", []))) {
          yield !equal(at(o, "replyRef"), ref);
        }
      })()
    ),
    "答复已经处理"
  );
  note = val(x, "note", 600);
  setdefault(t, "decisions", []).push({
    ...a,
    replyRef: ref,
    choice: response,
    feedback: note,
    at: now()
  });
  if (response === "hold") {
    t["next"] = "暂缓，保留当前审批与已完成工作";
    return null;
  }
  pop(t, "approval");
  step = at(a, "step");
  update(t, { stage: at(a, "prior"), next: note });
  if (step === "operations") {
    return decided(t, a, response);
  }
  if (response === "cancel") {
    if (step === "change") {
      pop(t, "changeDraft", null);
      update(t, { next: "本次增量已取消，原计划继续" });
    } else {
      update(t, { stage: "canceled", next: note });
    }
    return null;
  }
  if (response === "revise") {
    t["next"] = "原岗位只修订本次材料 · " + note;
    if (step === "change") {
      t["changeDraft"] = {
        proposal: at(a, "proposal"),
        required: true,
        feedback: note,
        artifact: at(a, "artifact")
      };
    }
    return null;
  }
  if (step === "workflow") {
    const flow = t.workflow;
    require2(
      flow && a.workflowIndex === flow.current && a.workflowRevision === flow.revision && workflowNext(flow)?.reviewStep === "workflow",
      "流程确认已过期"
    );
    recordStep(flow, x);
    return null;
  }
  if (step === "change") {
    pop(t, "changeDraft", null);
    apply_delta(t, at(a, "proposal"));
  } else if (step === "repair") {
    setdefault(t, "repairExtensions", []).push({
      request: at(a, "id"),
      rounds: at(t, "rounds"),
      reason: note
    });
    update(t, {
      stage: "escalate",
      extraRepair: true,
      owner: "研发总负责人",
      next: "已明确授权一次新方案，负责人核实后裁决"
    });
    pop(t, "previous", null);
  } else {
    at(at(t, "review"), "accepted")[step] = {
      artifact: at(a, "artifact"),
      request: at(a, "id"),
      version: at(a, "version")
    };
    if (nonempty(pending2(t))) {
      t["next"] = "准备 · " + at(LABELS, pending2(t));
    } else {
      t["next"] = "已核实审批，按计划推进";
    }
  }
  return null;
}
function track(t, x, failed) {
  let ac, bugs, d, key5, keys;
  bugs = setdefault(t, "defects", {});
  keys = [];
  for (ac of items(failed)) {
    key5 = next(
      (function* () {
        for (const [k, d2] of items(entries2(bugs))) {
          if (!(equal(at(d2, "criterion"), ac) && get(d2, "state") !== "passed")) continue;
          yield k;
        }
      })(),
      null
    );
    if (!nonempty(key5)) {
      key5 = "BUG-" + str(len(bugs) + 1).padStart(2, "0");
      bugs[key5] = { criterion: ac, attempts: 0, failures: 0 };
    }
    d = at(bugs, key5);
    update(d, {
      state: "open",
      candidate: at(t, "candidate"),
      version: at(t, "version"),
      failures: at(d, "failures") + 1
    });
    keys.push(key5);
  }
  return keys;
}
function retry(t) {
  let key5;
  for (key5 of items(get(get(t, "repair", {}), "defects", []))) {
    at(at(t, "defects"), key5)["attempts"] = at(at(at(t, "defects"), key5), "attempts") + 1;
  }
  return null;
}
function ask2(cli2, exe, n, a, version2) {
  let cancel2, label, msg, title;
  label = at(LABELS, at(a, "step"));
  title = "#" + str(n) + " · v" + str(at(a, "version")) + " · " + str(label);
  cancel2 = get({ change: "放弃本次变更", operations: "本次不更新" }, at(a, "step"), "取消需求");
  msg = str(title) + "\n" + str(at(a, "summary")) + "\n材料 · " + str(at(a, "artifact")) + "\n审批编号 · " + str(at(a, "id"));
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
    "是否同意本次" + str(label) + "?",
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
  let board, delta2, goal, msg, opts;
  board = at(out, "board");
  msg = at(board, "next");
  opts = [];
  if (at(board, "status") === "canceled") {
    opts = ["--reason", msg];
  }
  if (nonempty(get(out, "scopeUpdate"))) {
    delta2 = at(out, "scopeUpdate");
    require2(has(card2, "doneMeans"), "请核实原卡验收条件");
    msg = plus(msg, "。本次影响 · " + at(delta2, "impact"));
    goal = plus(
      plus(
        rstrip(
          first(
            () => at(card2, "doneMeans"),
            () => ""
          )
        ) + "\n当前生效 v",
        str(at(out, "version"))
      ) + " · ",
      join2("、", at(delta2, "criteria"))
    );
    opts = ["--done-means", goal];
  }
  cli2(
    exe,
    "bot",
    "item",
    "set",
    at(out, "item"),
    "--expected-version",
    at(card2, "version"),
    ...items(opts),
    "--status",
    at(board, "status"),
    "--comment",
    msg
  );
  return null;
}

// scheduler/ledger.ts
var transaction2 = transaction;

// scheduler/manual_state.ts
function source() {
  return Path(orcaProfile());
}
function reader(path2) {
  return sqlite3.connect(path2, { readOnly: true });
}
function get_card(db, owner2, t) {
  let actor, at2, chat, event2, row, status3, target3, title, updated, version2;
  row = db.execute(
    "SELECT i.status,i.version,i.updated_at,i.title,i.chat_id,e.id,e.created_at,\n                        json_extract(e.actor,'$.kind'),json_extract(e.data,'$.to')\n                 FROM items i JOIN item_events e ON e.id=(\n                     SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status')\n                 WHERE i.owner_bot_id=? AND i.number=?",
    [owner2, at(t, "item")]
  ).fetchall();
  if (len(row) !== 1) {
    return null;
  }
  ;
  [status3, version2, updated, title, chat, event2, at2, actor, target3] = at(row, 0);
  if (!nonempty(chat) || !equal(chat, get(t, "coordinatorChat")) || !equal(title, at(t, "title"))) {
    return null;
  }
  return {
    status: status3,
    version: version2,
    updatedAt: updated,
    title,
    chat: { id: chat },
    owner: { botId: owner2 },
    number: at(t, "item"),
    event: event2,
    at: at2,
    manual: chain(
      () => actor === "owner",
      () => equal(status3, target3)
    )
  };
}
function idle(root, t) {
  let chat, chats, row, sessions;
  chats = union(
    union(set(get(t, "usedChats", [])), set(values2(get(t, "chats", {})))),
    /* @__PURE__ */ new Set([at(t, "coordinatorChat")])
  );
  {
    const _scope = scope(reader(joinPath(root, "agent-session-domain.db")));
    sessions = _scope.value;
    let _success = true;
    try {
      for (chat of items(chats)) {
        row = sessions.execute(
          "SELECT json_extract(record_json,'$.lastTurn.state') FROM agent_session_records WHERE session_id=?",
          [chat]
        ).fetchone();
        if (!nonempty(row) || at(row, 0) !== "settled") {
          return false;
        }
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return true;
}
function baseline(db, t) {
  let actual, files, head, key5, old, root, w;
  w = at(t, "workspace");
  root = Path(at(bound(db, t), "root")).resolve({ strict: true });
  if (!equal(Path(at(w, "path")).resolve({ strict: true }), root)) {
    throw new ValueError("workspace");
  }
  head = verify_root(root, at(w, "branch"), joinPath(root, ".git").resolve({ strict: true }));
  if (!equal(head, at(w, "head")) || nonempty(git2(root, "diff", "--cached", "--name-only"))) {
    throw new ValueError("head or index changed");
  }
  old = get(w, "preserved", {});
  files = changed_files(root, head);
  if (!equal(files, set(old))) {
    throw new ValueError("unaccounted edits");
  }
  actual = file_states(root, files);
  key5 = hashlib.sha256(encode(json.dumps([at(t, "item"), at(t, "rev"), head, actual], { sort_keys: true }))).hexdigest();
  return [equal(actual, old), key5];
}
function metadata_ok(t, card2, mirror2) {
  if (!nonempty(card2) || !nonempty(at(card2, "manual")) || !has(["done", "canceled", "planned", "paused"], at(card2, "status"))) {
    return false;
  }
  if (has(["planned", "paused"], at(card2, "status")) && (at(t, "stage") === "paused" || !nonempty(get(t, "startedNative")))) {
    return false;
  }
  if (at(card2, "version") < max([get(t, "nativeVersion", 0), get(mirror2, "nativeVersion", 0)], {})) {
    return false;
  }
  return chain(
    () => equal(get(mirror2, "title"), at(t, "title")),
    () => equal(get(mirror2, "chat"), at(t, "coordinatorChat")),
    () => at(card2, "at") >= dt.datetime.fromisoformat(at(t, "created")).timestamp() * 1e3
  );
}
function eligible2(t) {
  let w;
  w = first(
    () => get(t, "workspace"),
    () => ({})
  );
  return chain(
    () => get(w, "kind") === "primary",
    () => has(["write", "read"], get(w, "mode")),
    () => !nonempty(get(w, "removed")),
    () => get(t, "coordinatorChat"),
    () => !has(["done", "canceled"], get(t, "stage")),
    () => !nonempty(get(t, "externalClosure"))
  );
}
function safe2(db, t, root, review2) {
  let stamp, unchanged;
  if (any(
    (function* () {
      for (const k of [
        "jobs",
        "checkStop",
        "handoffs",
        "opsRunning",
        "opsGrant",
        "opsApproval",
        "integrationOwner",
        "temporary",
        "recoveryLimit",
        "approval",
        "changeDraft"
      ]) {
        yield get(t, k);
      }
    })()
  )) {
    return false;
  }
  if (!nonempty(idle(root, t))) {
    return false;
  }
  ;
  [unchanged, stamp] = baseline(db, t);
  return first(
    () => unchanged,
    () => equal(review2, stamp)
  );
}
function sync(home2, root = null, only = null, project = null, review2 = null, local = null) {
  let after, allowed2, audit, before, candidates2, card2, cards, db, expected, key5, n, owner2, pause, record8, result3, status3, t, token;
  root = first(
    () => root,
    () => source()
  );
  result3 = { released: [], held: [], wake: [] };
  if (!nonempty(joinPath(root, "bot-items.sqlite").is_file()) || !nonempty(joinPath(home2, "state.sqlite").is_file())) {
    return result3;
  }
  {
    const _scope = scope(reader(joinPath(home2, "state.sqlite")));
    db = _scope.value;
    let _success = true;
    try {
      {
        const _scope2 = scope(reader(joinPath(root, "bot-items.sqlite")));
        cards = _scope2.value;
        let _success2 = true;
        try {
          owner2 = db.execute("SELECT data FROM config WHERE name='bot'").fetchone();
          if (!nonempty(owner2)) {
            return result3;
          }
          owner2 = at(owner2, 0);
          candidates2 = [];
          for (t of items(rows(db))) {
            if (!nonempty(eligible2(t)) || nonempty(only) && !equal(at(t, "item"), only) || nonempty(project) && !equal(get(t, "projectId"), project)) {
              continue;
            }
            card2 = get_card(cards, owner2, t);
            if (!nonempty(metadata_ok(t, card2, native(db, at(t, "item"))))) {
              continue;
            }
            candidates2.push([t, card2]);
          }
          if (!nonempty(candidates2)) {
            return result3;
          }
        } catch (error) {
          _success2 = false;
          throw error;
        } finally {
          _scope2.finish(_success2);
        }
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  {
    const _scope = scope(transaction2(home2));
    db = _scope.value;
    let _success = true;
    try {
      {
        const _scope2 = scope(reader(joinPath(root, "bot-items.sqlite")));
        cards = _scope2.value;
        let _success2 = true;
        try {
          if (!equal(at(db.execute("SELECT data FROM config WHERE name='bot'").fetchone(), 0), owner2)) {
            return result3;
          }
          before = available(db, rows(db));
          for ([expected, record8] of items(candidates2)) {
            n = at(expected, "item");
            t = get(tickets(db), n);
            if (!nonempty(t) || !equal(t, expected)) {
              continue;
            }
            card2 = get_card(cards, owner2, t);
            if (!equal(card2, record8) || !nonempty(metadata_ok(t, card2, native(db, n)))) {
              continue;
            }
            try {
              allowed2 = safe2(db, t, root, equal(only, n) ? review2 : null);
            } catch (_caught) {
              if (_caught instanceof Exit) throw _caught;
              allowed2 = false;
            }
            if (!nonempty(allowed2)) {
              at(result3, "held").push(n);
              if (get(native(db, n), "nativeVersion", 0) < at(card2, "version")) {
                import_native(db, { botId: owner2, items: [card2] });
              }
              continue;
            }
            if (!equal(get_card(cards, owner2, t), card2)) {
              continue;
            }
            status3 = at(card2, "status");
            pause = has(["planned", "paused"], status3);
            token = "manual-state-" + str(n) + "-" + str(at(card2, "event"));
            if (nonempty(db.execute("SELECT 1 FROM events WHERE token=?", [token]).fetchone())) {
              continue;
            }
            import_native(db, { botId: owner2, items: [card2] });
            audit = {
              op: "manual-state",
              event: token,
              item: n,
              version: at(t, "version"),
              rev: at(t, "rev"),
              nativeVersion: at(card2, "version"),
              nativeEvent: at(card2, "event"),
              prior: at(t, "stage"),
              status: status3,
              source: "owner",
              head: at(at(t, "workspace"), "head"),
              reviewed: bool(
                chain(
                  () => equal(only, n),
                  () => review2
                )
              )
            };
            for (key5 of ["slotWait", "accountWait", "waitingGrant", "workspaceWait"]) {
              pop(t, key5, null);
            }
            if (nonempty(pause)) {
              t["pausedWorkspace"] = pop(t, "workspace");
              update(t, {
                stage: "paused",
                previous: "plan",
                next: "用户已暂停，恢复后重新核对基线并申请工作区"
              });
            } else {
              update(t, {
                stage: status3,
                externalClosure: true,
                next: "原生事项由用户结束，保留代码与历史，未判验收通过"
              });
              audit["externalClosure"] = status3;
            }
            update(t, {
              updated: dt.datetime.fromtimestamp(Number(at(card2, "updatedAt")) / 1e3, dt.timezone.utc).isoformat(),
              nativeVersion: at(card2, "version"),
              rev: at(t, "rev") + 1,
              owner: "研发总负责人"
            });
            t["synced"] = at(t, "rev");
            db.execute("UPDATE tickets SET data=? WHERE id=?", [dump(t), n]);
            db.execute("INSERT INTO events VALUES(?,?,?,?)", [token, n, now(), dump(audit)]);
            at(result3, "released").push(n);
          }
          if (nonempty(at(result3, "released"))) {
            after = available(db, rows(db));
            result3["wake"] = notifications(db, before, after, local);
          }
        } catch (error) {
          _success2 = false;
          throw error;
        } finally {
          _scope2.finish(_success2);
        }
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return result3;
}
function check(home2, root = null, only = null, project = null, review2 = null, local = null) {
  try {
    return sync(home2, root, only, project, review2, local);
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    return { held: [], released: [], wake: [], unavailable: true };
  }
  return null;
}

// scheduler/turn_cleanup.ts
function readonly(t, j) {
  let resources;
  resources = get(j, "resources", []);
  return chain(
    () => get(get(t, "workspace", {}), "mode") === "read",
    () => resources,
    () => all(
      (function* () {
        for (const r of items(resources)) {
          yield startswith(r, ["slot:", "service-read:"]);
        }
      })()
    ),
    () => !any(
      (function* () {
        for (const k of ["accountPool", "account", "parentRef", "taskId", "buildTool", "before", "after"]) {
          yield get(j, k);
        }
      })()
    ),
    () => has([null, "read"], get(j, "environmentMode")),
    () => has([null, "read"], get(j, "dataMode"))
  );
}
function receipt(t, j, mail2) {
  if (!j.ref || !j.chat || !t.coordinatorChat || !t.run) return null;
  const source2 = "orca_session_id:" + t.coordinatorChat, dest = "orca_session_id:" + j.chat;
  const sent = mail2.filter(
    (m) => m.id === j.ref && m.run_id === t.run && m.type === "question" && m.from_handle === source2 && m.to_handle === dest
  );
  if (sent.length !== 1) return null;
  const replies = mail2.filter((m) => m.thread_id === j.ref && m.id !== j.ref);
  const text2 = j.role + " ended its turn without answering your question, so do it yourself or tell your owner that " + j.role + " couldn't take it.";
  const markers = replies.filter((m) => m.body === text2);
  if (markers.length !== 1 || !markers[0].delivered_at || replies.some(
    (m) => m.run_id !== t.run || m.type !== "status" || m.from_handle !== dest || ![source2, "run:" + t.run].includes(m.to_handle) || nonempty(m.payload) || !(m.sequence > sent[0].sequence && m.sequence <= markers[0].sequence)
  ))
    return null;
  return markers[0].id;
}
function probe(exe, t, j) {
  let box, call, card2, page, reply;
  call = (...a) => cli(exe, ...items(a));
  box = call("orchestration", "inbox", "--run", at(t, "run"), "--full", "--limit", 100);
  reply = receipt(t, j, at(box, "messages"));
  if (!nonempty(reply)) {
    return null;
  }
  if (!nonempty(readonly(t, j))) {
    return { inspect: "有写入或身份等资源，保留占用" };
  }
  page = call("bot", "chats", "--bot", at(j, "role"), "--all");
  if (!equal(get(page, "bot"), at(j, "role")) || nonempty(get(page, "truncated"))) {
    return null;
  }
  if (any(
    (function* () {
      for (const x of items(at(page, "chats"))) {
        yield chain(
          () => equal(at(x, "id"), at(j, "chat")),
          () => !nonempty(get(x, "closed"))
        );
      }
    })()
  )) {
    return { inspect: "聊天仍可用，核实后由原协调者处理" };
  }
  try {
    call("agent", "show", "orca_session_id:" + at(j, "chat"));
    return { inspect: "仍能定位会话，请核查执行状态" };
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    if (!(_caught instanceof CliError)) throw _caught;
    const e = _caught;
    if (e.code !== "agent_unknown") {
      throw _caught;
    }
  }
  card2 = manager_item(exe, t, true);
  if (equal(at(card2, "title"), at(t, "title"))) {
    return { card: card2, reply };
  }
  return null;
}
function retire(db, expected, key5, proof2) {
  let before, card2, closed, ev, j, note, t, ts;
  t = get(tickets(db), at(expected, "item"));
  if (!equal(t, expected) || has(union(CLOSED, HOLD), at(t, "stage")) || nonempty(get(t, "approval"))) {
    return false;
  }
  j = at(at(t, "jobs"), key5);
  if (!nonempty(readonly(t, j)) || !nonempty(get(j, "chat")) || !nonempty(get(j, "ref"))) {
    return false;
  }
  if (any(
    (function* () {
      for (const group of [
        at(t, "jobs"),
        waits(t),
        get(t, "handoffs", {}),
        get(t, "checkStop", {})
      ]) {
        for (const x of items(values2(group))) {
          yield equal(get(x, "parentRef"), at(j, "ref"));
        }
      }
    })()
  )) {
    return false;
  }
  card2 = at(proof2, "card");
  if (at(card2, "version") < get(native(db, at(t, "item")), "nativeVersion", 0)) {
    return false;
  }
  closed = has(CLOSED, at(card2, "status"));
  if (nonempty(closed) && (len(at(t, "jobs")) > 1 || nonempty(waits(t)) || nonempty(get(t, "checkStop")) || nonempty(get(t, "handoffs")))) {
    return false;
  }
  before = available(db, rows(db));
  import_native(db, { botId: at(at(card2, "owner"), "botId"), items: [card2] });
  note = "原岗位本轮无答复且会话已失效。只读名额已释放，未交付。";
  ts = now();
  ev = {
    op: "release",
    job: key5,
    item: at(t, "item"),
    rev: at(t, "rev"),
    version: at(t, "version"),
    ref: at(j, "ref"),
    event: "orphan-" + at(proof2, "reply"),
    confirmed: true,
    completed: false,
    note,
    source: "scheduler",
    replyRef: at(proof2, "reply")
  };
  apply2(t, ev, rows(db), db);
  t["rev"] = at(t, "rev") + 1;
  update(t, { updated: ts, nativeVersion: at(card2, "version") });
  if (nonempty(closed)) {
    pop(t, "checkStop", null);
    update(t, {
      stage: at(card2, "status"),
      synced: at(t, "rev"),
      owner: "研发总负责人",
      externalClosure: true,
      next: "原生事项已结束。本轮缺少交付证据，未判通过。"
    });
    ev["externalClosure"] = at(card2, "status");
  } else {
    t["next"] = note + "原负责人核实检查点后按 checked 接续。";
  }
  db.execute("UPDATE tickets SET data=? WHERE id=?", [dump(t), at(t, "item")]);
  db.execute("INSERT INTO events VALUES(?,?,?,?)", [at(ev, "event"), at(t, "item"), ts, dump(ev)]);
  notifications(db, before, available(db, rows(db)));
  return true;
}
function inspect2(home2, exe = null, apply3 = false, only = null, pressure = false) {
  let db, info, j, key5, out, proof2, rows2, t;
  out = [];
  {
    const _scope = scope(
      closing(sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true }))
    );
    db = _scope.value;
    let _success = true;
    try {
      rows2 = tickets(db);
      if (nonempty(pressure) && sum(
        (function* () {
          for (const t2 of items(values2(rows2))) {
            yield len(at(t2, "jobs"));
          }
        })()
      ) < at(policy2(db), "maxExecutors")) {
        return [];
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  for (t of items(values2(rows2))) {
    if (nonempty(only) && !equal(only, at(t, "item"))) {
      continue;
    }
    for ([key5, j] of items(entries2(at(t, "jobs")))) {
      if (!nonempty(get(j, "ref")) || !nonempty(get(j, "chat")) || !nonempty(get(t, "coordinatorChat"))) {
        continue;
      }
      info = { item: at(t, "item"), job: key5 };
      try {
        if (nonempty(pressure) && total_seconds(
          subtract(
            datetime.datetime.now(datetime.timezone.utc),
            datetime.datetime.fromisoformat(
              first(
                () => get(j, "progressAt"),
                () => at(j, "since")
              )
            )
          )
        ) < 300) {
          continue;
        }
        proof2 = probe(exe, t, j);
        if (!nonempty(proof2)) {
          continue;
        }
        if (nonempty(get(proof2, "inspect"))) {
          info["inspect"] = at(proof2, "inspect");
        } else if (nonempty(apply3)) {
          {
            const _scope = scope(transaction2(home2));
            db = _scope.value;
            let _success = true;
            try {
              info["released"] = retire(db, t, key5, proof2);
            } catch (error) {
              _success = false;
              throw error;
            } finally {
              _scope.finish(_success);
            }
          }
        } else {
          update(info, { eligible: true, native: at(at(proof2, "card"), "status") });
        }
      } catch (_caught) {
        if (_caught instanceof Exit) throw _caught;
        info["inspect"] = "证据不足，保留原占用";
      }
      out.push(info);
    }
  }
  return out;
}

// scheduler/coord.ts
var HOME = joinPath(Path.home(), ".orca-rd");
var MANAGER = "研发总负责人";
var cli = orca;
function verify_chat(exe, role, chat, item = null) {
  let found, label, matches, tag;
  found = cli(exe, "bot", "chats", "--bot", role);
  matches = Array.from(
    (function* () {
      for (const c of items(at(found, "chats"))) {
        if (!(equal(at(c, "id"), chat) && !nonempty(get(c, "home")) && !nonempty(get(c, "closed"))))
          continue;
        yield c;
      }
    })()
  );
  need(
    equal(get(found, "bot"), role) && len(matches) === 1,
    "未核实该岗位的独立在用聊天，保留原派工，禁止重复发送"
  );
  if (item !== null) {
    label = first(
      () => get(at(matches, 0), "title"),
      () => ""
    );
    label = re.sub("^" + re.escape(MANAGER) + "\\s*[:：]\\s*", "", label);
    tag = re.match("^(?:执行\\s*)?#(\\d+)\\b", label);
    need(
      nonempty(tag) && equal(int(at(tag, 1)), item),
      "首次派工须核实本单编号与岗位聊天标题，核对原消息，勿重发"
    );
  }
  return null;
}
function preflight(exe, t, ev) {
  let bots, chat, job, matches, retry2, role, target3;
  if (at(ev, "op") === "reserve") {
    role = val(ev, "role");
    if (role === "Worker") {
      return null;
    }
    need(has(SPECIALISTS, role), "仅向团队在用岗位派工，评审和裁决由本单负责人负责");
    bots = at(cli(exe, "bot", "list"), "bots");
    matches = Array.from(
      (function* () {
        for (const b of items(bots)) {
          if (!equal(at(b, "name"), role)) continue;
          yield b;
        }
      })()
    );
    need(
      !equal(role, MANAGER) && len(matches) === 1 && !nonempty(get(at(matches, 0), "paused")),
      "请先核实本机唯一可用的岗位 Bot"
    );
    retry2 = get(get(t, "handoffs", {}), role, {});
    target3 = first(
      () => get(ev, "chat"),
      () => get(retry2, "chat"),
      () => get(get(t, "chats", {}), role)
    );
    if (nonempty(target3) && target3 !== "new") {
      verify_chat(exe, role, str(UUID(removeprefix(target3, "orca_session_id:"))));
    }
  } else if (at(ev, "op") === "attach") {
    job = get(at(t, "jobs"), val(ev, "job"));
    need(nonempty(job) && !nonempty(get(job, "ref")), "请先核实派工预留和已登记的回执");
    if (has(job, "target")) {
      need(nonempty(re.fullmatch("msg_[\\w-]+", val(ev, "ref"))), "需要原始 Bot 派工消息 ID");
      chat = str(UUID(removeprefix(val(ev, "chat"), "orca_session_id:")));
      verify_chat(exe, at(job, "role"), chat, at(job, "target") === "new" ? at(t, "item") : null);
      return [at(job, "role"), chat];
    }
  }
  return null;
}
function open_tab(exe, role, chat) {
  let result3;
  result3 = { role, chat, opened: false };
  try {
    cli(exe, "bot", "chats", "open", chat, "--bot", role);
    result3["opened"] = true;
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    result3["notice"] = "派工已登记，标签显示待核实。仅用 bot chats open 恢复显示，禁止重发任务";
  }
  return result3;
}
function manager_item(exe, t, include_closed = false) {
  let args, cursor, matches, owner2, page, seen;
  args = ["bot", "item", "list", "--bot", MANAGER, "--chat", at(t, "coordinatorChat"), "--limit", 100];
  if (nonempty(include_closed)) {
    args.push("--all");
  }
  owner2 = cursor = null;
  seen = set();
  while (nonempty(true)) {
    page = cli(exe, ...items(args), ...items(nonempty(cursor) ? ["--cursor", cursor] : []));
    need(
      equal(get(page, "botName"), MANAGER) && nonempty(get(page, "botId")) && has([null, at(page, "botId")], owner2),
      "未能核实原生主卡负责人"
    );
    owner2 = at(page, "botId");
    matches = Array.from(
      (function* () {
        for (const c of items(at(page, "items"))) {
          if (!equal(at(c, "number"), at(t, "item"))) continue;
          yield c;
        }
      })()
    );
    if (nonempty(matches)) {
      need(
        len(matches) === 1 && equal(at(at(at(matches, 0), "owner"), "botId"), owner2) && equal(
          get(
            first(
              () => get(at(matches, 0), "chat"),
              () => ({})
            ),
            "id"
          ),
          at(t, "coordinatorChat")
        ),
        "原生主卡聊天或负责人不符"
      );
      return at(matches, 0);
    }
    cursor = first(
      () => get(page, "nextCursor"),
      () => get(page, "cursor")
    );
    need(
      nonempty(cursor) && !has(seen, cursor),
      "未找到协调聊天的在途主卡或游标重复，交由原协调者核实"
    );
    add(seen, cursor);
  }
  return null;
}
function identity2(exe) {
  let chats, me;
  chats = at(cli(exe, "bot", "chats", "--bot", MANAGER), "chats");
  me = Array.from(
    (function* () {
      for (const c of items(chats)) {
        if (!(nonempty(get(c, "self")) && !nonempty(get(c, "closed")))) continue;
        yield c;
      }
    })()
  );
  need(len(me) === 1, "需从本机研发总负责人自己的聊天使用，不能代入其他会话");
  return [
    at(me, 0),
    new Set(
      (function* () {
        for (const c of items(chats)) {
          if (!!nonempty(get(c, "closed"))) continue;
          yield at(c, "id");
        }
      })()
    )
  ];
}
function claim(db, k, parent, title) {
  need(bool(re.fullmatch("[\\w.-]{1,120}", k)), "受理号只含文字、数字、点、短横或下划线");
  return db.execute("INSERT OR IGNORE INTO config VALUES(?,?)", [
    "intake:" + k,
    dump({ intakeId: k, parentChat: parent, title, created: now() })
  ]).rowcount;
}
function intake(db, k) {
  let row;
  row = db.execute("SELECT data FROM config WHERE name=?", ["intake:" + k]).fetchone();
  need(nonempty(row), "未登记受理号");
  return json.loads(at(row, 0));
}
function update3(db, a) {
  db.execute("UPDATE config SET data=? WHERE name=?", [dump(a), "intake:" + at(a, "intakeId")]);
  return null;
}
function routes(db, entry = null) {
  let bound2, data, out, pending4;
  data = rows(db);
  out = Array.from(
    (function* () {
      for (const t of items(data)) {
        if (!nonempty(get(t, "coordinatorChat"))) continue;
        yield union(
          record(
            (function* () {
              for (const k of [
                "item",
                "title",
                "project",
                "projectId",
                "entryChat",
                "dependsOn",
                "stage",
                "priority",
                "version",
                "run",
                "coordinatorChat",
                "parentChat",
                "requestRef",
                "intakeId",
                "smallBatch",
                "workspaceWait"
              ]) {
                if (!has(t, k)) continue;
                yield [k, at(t, k)];
              }
            })()
          ),
          { active: len(at(t, "jobs")), waiting: list(waits(t)) }
        );
      }
    })()
  );
  bound2 = new Set(
    (function* () {
      for (const t of items(data)) {
        yield get(t, "intakeId");
      }
    })()
  );
  pending4 = Array.from(
    (function* () {
      for (const r of items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
        yield json.loads(at(r, 0));
      }
    })()
  );
  function visible(r) {
    return first(
      () => entry === null,
      () => has([get(r, "coordinatorChat"), get(r, "parentChat"), get(r, "entryChat")], entry)
    );
  }
  return {
    routes: Array.from(
      (function* () {
        for (const r of items(out)) {
          if (!nonempty(visible(r))) continue;
          yield r;
        }
      })()
    ),
    starting: Array.from(
      (function* () {
        for (const r of items(pending4)) {
          if (!(!has(bound2, at(r, "intakeId")) && nonempty(visible(r)))) continue;
          yield r;
        }
      })()
    ),
    ready: Array.from(
      (function* () {
        for (const r of items(available(db, data))) {
          if (!nonempty(visible(r))) continue;
          yield r;
        }
      })()
    ),
    occupied: sum(
      (function* () {
        for (const t of items(data)) {
          yield len(at(t, "jobs"));
        }
      })()
    )
  };
}
function mail(exe, chat, title, body, kind2 = "handoff") {
  let folder, path2;
  {
    const _scope = scope(tempfile.TemporaryDirectory({ prefix: "rd-message-" }));
    folder = _scope.value;
    let _success = true;
    try {
      path2 = joinPath(Path(folder), "body.txt");
      path2.write_text(body, { encoding: "utf8" });
      return cli(
        exe,
        "orchestration",
        "send",
        "--type",
        kind2,
        "--to",
        "bot:" + MANAGER,
        "--chat",
        chat,
        "--subject",
        title,
        "--body-file",
        path2
      );
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return null;
}
function start2(exe, me, x, live = null) {
  let body, chat, db, delta2, follow, k, link2, match3, note, old, pid, receipt2, title;
  link2 = {};
  follow = null;
  val(x, "title", 120);
  val(x, "brief", 6e3);
  chat = at(me, "id");
  k = val(x, "intakeId", 120);
  if (get(x, "workType") === "maintenance") {
    need(!nonempty(get(x, "nonProject")), "Git 维护须指定已登记项目");
  }
  if (!nonempty(get(x, "nonProject"))) {
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        if (nonempty(get(config(db), "projects"))) {
          match3 = resolve4(db, chat, { intent: "new", projectId: get(x, "projectId") });
          if (nonempty(get(match3, "clarify"))) {
            return match3;
          }
          pid = at(match3, "projectId");
          route(x);
          if (nonempty(get(x, "environment"))) {
            select(db, pid, at(x, "environment"));
          }
          old = get2(db, "follow:" + k);
          if (nonempty(old)) {
            return { duplicate: true, check: old };
          }
          if (nonempty(get2(db, "intake:" + k))) {
            return { duplicate: true, check: intake(db, k) };
          }
          follow = decide(db, pid, x, live, chat);
          if (nonempty(follow) && has(follow, "link")) {
            link2["relatedItem"] = at(follow, "link");
            follow = null;
          }
          if (nonempty(follow)) {
            if (!has(follow, "continueItem") || at(follow, "action") === "here") {
              return follow;
            }
            if (live === null || !has(live, at(follow, "coordinatorChat"))) {
              return { checkRelated: [follow] };
            }
            if (get(x, "source") === "user") {
              focus(db, chat, at(follow, "continueItem"), "user");
            }
            put(db, "follow:" + k, { ...follow, delivery: "verify" });
          }
        }
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
  }
  if (nonempty(follow)) {
    title = val(x, "title", 120);
    note = val(x, "brief", 6e3);
    delta2 = record(
      (function* () {
        for (const k2 of ["materials", "environment", "workType", "size", "hasUI", "independentRequired"]) {
          if (!has(x, k2)) continue;
          yield [k2, at(x, k2)];
        }
      })()
    );
    if (nonempty(delta2)) {
      note = plus(note, "\n本轮参数 " + dump(delta2));
    }
    body = "[RD-CONTINUE] 原事项 #" + str(at(follow, "continueItem")) + " v" + str(at(follow, "version")) + "。核对本轮用户授权、原卡和实际版本。仅咨询直接答。已验收的交付需继续时先恢复原生卡，再用 reopen 调整本期范围。未完成的在原单追加或变更。禁止重建原单、另开 Run 或重放派工。按本次消息关联回执。\n" + note;
    receipt2 = mail(exe, at(follow, "coordinatorChat"), title, body);
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        put(db, "follow:" + k, { ...follow, delivery: "sent", sentRef: get(receipt2, "messageId") });
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
    return { ...follow, sent: true, receipt: receipt2 };
  }
  return start_new(exe, me, { ...x, ...link2 });
}
function start_new(exe, me, x) {
  let a, binding, brief4, db, ids, k, mine, msg, pending4, pid, receipt2, record8, same, title;
  k = val(x, "intakeId", 120);
  title = val(x, "title", 120);
  brief4 = val(x, "brief", 6e3);
  {
    const _scope = scope(transaction2(HOME));
    db = _scope.value;
    let _success = true;
    try {
      binding = {};
      if (nonempty(get(config(db), "projects")) && !nonempty(get(x, "nonProject"))) {
        binding = resolve4(db, at(me, "id"), { intent: "new", projectId: get(x, "projectId") });
        if (nonempty(get(binding, "clarify"))) {
          return binding;
        }
      }
      policy(x);
      route(x);
      if (get(x, "mode") === "report") {
        val(x, "scopeReason");
      }
      need(
        !(nonempty(get(x, "smallBatch")) && get(x, "exposure") === "high"),
        "高风险事项不参与合批"
      );
      if (nonempty(get2(db, "intake:" + k))) {
        return { duplicate: true, check: intake(db, k) };
      }
      if (nonempty(get(x, "smallBatch"))) {
        need(
          at(x, "smallBatch") === true && nonempty(get(binding, "projectId")) && get(x, "mode", "delivery") === "delivery",
          "合办须先核实项目和交付边界"
        );
        mine = routes(db, at(me, "id"));
        pending4 = Array.from(
          (function* () {
            for (const a2 of items(at(mine, "starting"))) {
              if (!(nonempty(get(a2, "smallBatch")) && equal(get(a2, "projectId"), at(binding, "projectId"))))
                continue;
              yield at(a2, "intakeId");
            }
          })()
        );
        if (nonempty(pending4)) {
          return { pendingBatch: pending4 };
        }
        same = Array.from(
          (function* () {
            for (const a2 of items(at(mine, "routes"))) {
              if (!(nonempty(get(a2, "smallBatch")) && equal(get(a2, "projectId"), at(binding, "projectId")) && !has(CLOSED, at(a2, "stage"))))
                continue;
              yield a2;
            }
          })()
        );
        if (nonempty(same)) {
          return {
            checkBatch: Array.from(
              (function* () {
                for (const a2 of items(same)) {
                  yield {
                    item: at(a2, "item"),
                    coordinatorChat: at(a2, "coordinatorChat"),
                    stage: at(a2, "stage")
                  };
                }
              })()
            )
          };
        }
      }
      if (!nonempty(claim(db, k, at(me, "id"), title))) {
        return { duplicate: true, check: intake(db, k) };
      }
      record8 = intake(db, k);
      update(record8, binding, {
        delivery: "verify",
        nonProject: get(x, "nonProject") === true,
        smallBatch: get(x, "smallBatch") === true
      });
      record8["planning"] = union(union(options3(x), options2(x)), intake_options(x));
      put(db, "intake:" + k, record8);
      if (nonempty(get(binding, "projectId")) && get(x, "source") === "user") {
        put(db, "focus:" + at(me, "id"), { projectId: at(binding, "projectId"), intakeId: k });
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  pid = get(binding, "projectId", "非项目");
  msg = "[RD-COORD] 项目 " + str(pid) + "。 受理号 " + str(k) + "。你是同一研发总负责人的独立需求协调者。此消息已分流，不再转派给自己。已给项目 ID 时直接按 references/actions.md 的 coord.cjs init 示例登记，不重复 resolve、mine、projects。非项目按 routing.md。仅你维护本单主卡、Run、派工和复验。按 rd-orchestrator/references/actions.md 用 rd.cjs next 和 act dispatch 给真实岗位 Bot 的独立聊天发 question，要求岗位在本聊天用普通文字记录进展和结论，禁止用临时 Worker 顶替。在卡片评论写可见的阶段结论，首句给出实际答案和未完成项。无需向入口重复报接单。用户在此直接提问时正常回答。完成后按原消息 ID 回一条带原生事项链接和具体结果的摘要，重大异常、跨单冲突或必要决策可提前上报。用户目标和边界如下。\n" + brief4;
  if (get(x, "mode") === "report" && get(x, "workType") === "verify") {
    msg = msg + "\n本单为独立测试报告。直接用 actions.md 的选测快捷方式和 act report 收尾。已指定来源和编号则不要重新编写基础 cases 或重复派单。";
  }
  if (nonempty(get(record8, "smallBatch"))) {
    msg = msg + "\n同项目小项合办，统一计划、按岗分批提交和整批验收，保留逐项清单。";
  }
  if (get(x, "workType") === "maintenance") {
    msg = msg + "\n本地 Git 维护独立关联原卡。按 actions.md 维护示例 plan、workspace、dispatch、review、finish。不重开原需求，不改项目登记。";
  }
  if (nonempty(at(record8, "planning"))) {
    msg = plus(msg, "\n本单计划参数 " + dump(at(record8, "planning")));
    if (get(x, "workType") !== "maintenance") {
      msg = msg + "。按 approval-manager 在原卡处理。";
    }
  }
  receipt2 = mail(exe, "new", title, msg);
  {
    const _scope = scope(transaction2(HOME));
    db = _scope.value;
    let _success = true;
    try {
      a = intake(db, k);
      a["delivery"] = "sent";
      ids = set(re.findall("\\bmsg_[\\w-]+", json.dumps(receipt2)));
      if (len(ids) === 1) {
        a["sentRef"] = pop(ids);
      }
      update3(db, a);
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return { intakeId: k, sent: true, receipt: receipt2 };
}
function prepare3(db, me, x) {
  let a, chat, data, k, old, pid, raw, record8, ref, _require, title;
  chat = at(me, "id");
  need(!nonempty(at(me, "home")), "Home 只受理和汇总，请用 open 分流");
  k = val(x, "intakeId", 120);
  title = val(x, "title", 120);
  ref = get(x, "requestRef");
  data = rows(db);
  old = next(
    (function* () {
      for (const t of items(data)) {
        if (!(equal(get(t, "intakeId"), k) || equal(get(t, "coordinatorChat"), chat))) continue;
        yield t;
      }
    })(),
    null
  );
  if (nonempty(old)) {
    return { duplicate: true, item: at(old, "item"), coordinatorChat: at(old, "coordinatorChat") };
  }
  _require = need;
  _require(!nonempty(get2(db, "entry:" + chat)), "项目入口只用 open");
  if (!nonempty(ref)) {
    claim(db, k, chat, title);
  }
  a = intake(db, k);
  if (nonempty(get(a, "sentRef"))) {
    _require(equal(ref, at(a, "sentRef")), "原交接消息不符");
  }
  if (nonempty(get(config(db), "projects")) && !(nonempty(get(a, "nonProject")) || !nonempty(ref) && get(x, "nonProject") === true)) {
    pid = match2(
      db,
      first(
        () => get(x, "projectId"),
        () => get(a, "projectId"),
        () => at(x, "project")
      )
    );
    _require(!nonempty(get(a, "projectId")) || equal(at(a, "projectId"), pid), "上游项目与本次不一致");
    _require(equal(match2(db, at(x, "project")), pid), "项目名不一致");
    registry(db, pid);
    a["projectId"] = pid;
  }
  need(equal(at(a, "title"), title), "请沿用受理标题");
  if (nonempty(ref)) {
    need(
      nonempty(re.fullmatch("msg_[\\w-]+", ref)) && !equal(at(a, "parentChat"), chat),
      "需要原始协调消息 ID"
    );
    need(!nonempty(get(a, "requestRef")) || equal(ref, at(a, "requestRef")), "原消息不一致");
  } else {
    need(equal(at(a, "parentChat"), chat), "该需求应在单独的接收会话中受理");
  }
  for ([raw] of items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
    record8 = json.loads(raw);
    need(
      equal(at(record8, "intakeId"), k) || !equal(get(record8, "coordinatorChat"), chat) && (!nonempty(ref) || !equal(get(record8, "requestRef"), ref)),
      "另有受理记录，先查 routes"
    );
  }
  need(
    !nonempty(get(a, "coordinatorChat")) || equal(at(a, "coordinatorChat"), chat),
    "已由其他会话接手"
  );
  if (nonempty(get(a, "coordinatorChat")) && !nonempty(get(x, "existing"))) {
    return { duplicate: true, check: a };
  }
  a["coordinatorChat"] = chat;
  if (nonempty(ref)) {
    a["requestRef"] = ref;
  }
  update3(db, a);
  return a;
}
function intake_options(x) {
  if (has(x, "topic")) {
    safe(at(x, "topic"), 96);
  }
  return record(
    (function* () {
      for (const k of ["environment", "topic", "relatedItem", "independentRequired", "mode", "scopeReason"]) {
        if (!has(x, k)) continue;
        yield [k, at(x, k)];
      }
    })()
  );
}
function init(exe, me, x) {
  let a, configured, criteria, db, description, destination, done, e, extra2, field, item, label, n, opts, out, priority, project, r, related, result3, rid, run2;
  criteria = names(x, "criteria");
  project = val(x, "project");
  done = val(x, "doneMeans", 3e3);
  priority = get(x, "priority", "P2");
  need(has(["P0", "P1", "P2", "P3"], priority), "无效优先级");
  extra2 = {};
  need(has(["delivery", "report"], get(x, "mode", "delivery")), "mode 仅支持 delivery 或 report");
  if (get(x, "mode", "delivery") === "report") {
    extra2 = { mode: "report", scopeReason: val(x, "scopeReason") };
  }
  {
    const _scope = scope(transaction2(HOME));
    db = _scope.value;
    let _success = true;
    try {
      a = prepare3(db, me, x);
      configured = get(a, "planning", {});
      opts = union(union(options3(x), options2(x)), intake_options(x));
      need(
        all(
          (function* () {
            for (const [k, v] of items(entries2(opts))) {
              yield first(
                () => !has(configured, k),
                () => equal(v, at(configured, k))
              );
            }
          })()
        ),
        "入口分级和审批范围有变化，先核实原始受理"
      );
      update(extra2, union(configured, opts));
      if (get(extra2, "mode") === "report") {
        val(extra2, "scopeReason");
      }
      if (nonempty(get(a, "projectId")) && !nonempty(get(a, "duplicate"))) {
        if (nonempty(get(extra2, "environment"))) {
          select(db, at(a, "projectId"), at(extra2, "environment"));
        }
        if (nonempty(get(extra2, "relatedItem"))) {
          related = get(tickets(db), at(extra2, "relatedItem"));
          need(
            nonempty(related) && equal(get(related, "projectId"), at(a, "projectId")),
            "原单项目不符"
          );
        }
      }
      for (field of ["checks", "touches"]) {
        if (has(x, field)) {
          extra2[field] = at(x, field);
        }
      }
      begin(
        { criteria },
        {
          ...extra2,
          smallBatch: first(
            () => get(a, "smallBatch"),
            () => get(x, "smallBatch")
          )
        }
      );
      policy({
        ...extra2,
        smallBatch: first(
          () => get(a, "smallBatch"),
          () => get(x, "smallBatch")
        )
      });
      if (!nonempty(get(a, "duplicate")) && (nonempty(get(a, "smallBatch")) || nonempty(get(x, "smallBatch")))) {
        need(
          nonempty(get(a, "projectId")) && !nonempty(get(extra2, "mode")) && get(x, "smallBatch", true) === true,
          "合办须先核实项目和交付边界"
        );
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  if (nonempty(get(a, "duplicate"))) {
    return a;
  }
  if (nonempty(get(x, "existing"))) {
    item = at(cli(exe, "bot", "item", "show", int(at(x, "existing"))), "item");
  } else {
    destination = nonempty(get(a, "requestRef")) ? "最初提出需求的聊天" : "当前聊天";
    description = str(project) + " · " + str(at(a, "title")) + "\n\n进度和验收结论见本事项评论。最终答复回到" + str(destination) + "。";
    result3 = cli(
      exe,
      "bot",
      "item",
      "add",
      "--title",
      at(a, "title"),
      "--description",
      description,
      "--done-means",
      done,
      "--status",
      "planned"
    );
    item = get(result3, "item", result3);
  }
  need(
    equal(get(get(item, "chat", {}), "id"), at(me, "id")) && equal(get(item, "title"), at(a, "title")) && get(item, "status") === "planned",
    "请核对原生卡归属和状态，勿重建，核实后用 existing"
  );
  n = at(item, "number");
  e = {
    op: "new",
    item: n,
    event: "intake-" + at(a, "intakeId"),
    intakeId: at(a, "intakeId"),
    coordinatorChat: at(me, "id"),
    project,
    title: at(a, "title"),
    priority,
    criteria,
    ...extra2
  };
  if (nonempty(get(a, "projectId"))) {
    update(e, { projectId: at(a, "projectId") });
  }
  if (nonempty(get(a, "smallBatch")) || get(x, "smallBatch") === true) {
    update(e, { smallBatch: true });
  }
  if (nonempty(get(a, "requestRef"))) {
    update(e, { parentChat: at(a, "parentChat"), requestRef: at(a, "requestRef") });
  }
  {
    const _scope = scope(transaction2(HOME));
    db = _scope.value;
    let _success = true;
    try {
      out = mutate(db, e, at(me, "id"));
      if (nonempty(get(e, "projectId")) && !nonempty(get(e, "requestRef"))) {
        focus(db, at(me, "id"), n, "user");
      } else if (nonempty(get(e, "projectId")) && equal(
        get(
          first(
            () => get2(db, "focus:" + at(a, "parentChat")),
            () => ({})
          ),
          "intakeId"
        ),
        at(a, "intakeId")
      )) {
        focus(db, at(a, "parentChat"), n, "user");
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  run2 = cli(exe, "orchestration", "run-create", "--objective", "#" + str(n) + " " + at(a, "title"));
  r = get(run2, "run", run2);
  rid = isKind(r, "str") ? r : first(
    () => get(r, "runId"),
    () => get(r, "id")
  );
  if (!nonempty(rid) || !nonempty(startswith(str(rid), "run_"))) {
    return { ...out, bindManually: run2 };
  }
  {
    const _scope = scope(transaction2(HOME));
    db = _scope.value;
    let _success = true;
    try {
      out = mutate(
        db,
        { op: "bind", item: n, event: "bind-" + str(n), version: 1, rev: at(out, "rev"), run: rid },
        at(me, "id")
      );
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  result3 = { ...out, run: rid, coordinatorChat: at(me, "id"), strategy: route(extra2) };
  if (nonempty(get(a, "requestRef")) && !nonempty(get(x, "existing")) && equal(get(me, "title"), at(a, "title"))) {
    label = ("协作 #" + str(n) + " · " + str(at(a, "title"))).slice(0, 80);
    try {
      cli(exe, "chat", "rename", "--session", at(me, "id"), "--name", label);
      result3["chatLabel"] = label;
    } catch (_caught) {
      if (_caught instanceof Exit) throw _caught;
      result3["labelNotice"] = "协作标题未确认，事项已登记，无需重新建卡";
    }
  }
  return result3;
}
function update_batch(exe, card2, out, ev) {
  let batch, changed2, goal, label, msg, opts;
  batch = at(out, "batch");
  if (at(ev, "op") === "append") {
    label = at(out, "placement") === "current" ? "并入本批" : "排入下一批";
    changed2 = join2("、", names(ev, "criteria"));
    msg = str(label) + " · " + str(changed2) + "。" + str(at(ev, "note"));
    need(has(card2, "doneMeans"), "原生验收条件未读全，请核对原卡");
    goal = plus(
      rstrip(
        first(
          () => at(card2, "doneMeans"),
          () => ""
        )
      ) + "\n新增验收项 · ",
      changed2
    );
    opts = ["--done-means", goal];
  } else {
    msg = "上一批已通过，开始第 " + str(at(batch, "passed") + 1) + " 批。";
    opts = [];
  }
  msg = plus(msg, "\n本批 · " + join2("、", at(batch, "criteria")));
  if (nonempty(at(batch, "nextBatch"))) {
    msg = plus(msg, "\n下一批 · " + join2("、", at(batch, "nextBatch")));
  }
  cli(
    exe,
    "bot",
    "item",
    "set",
    at(out, "item"),
    "--expected-version",
    at(card2, "version"),
    ...items(opts),
    "--comment",
    msg
  );
  return "已更新原卡";
}
function signal(exe, w) {
  let chat, db, live, me, n;
  n = at(w, "item");
  chat = at(w, "coordinatorChat");
  [me, live] = identity2(exe);
  need(has(live, chat) && !equal(chat, at(me, "id")), "目标聊天不在线，先核实原事项");
  {
    const _scope = scope(transaction2(HOME));
    db = _scope.value;
    let _success = true;
    try {
      if (!has(available(db, rows(db)), w)) {
        return "已变化，无需唤醒";
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  if (get(w, "step") === "workspace") {
    mail(
      exe,
      chat,
      "#" + str(n) + " 主工作区可重查",
      "[RD-READY] #" + str(n) + " v" + str(at(w, "version")) + " 核实 workspaceWait 后按原 mode 重试 workspace，成功后继续，不另开树。"
    );
    return "已通知";
  }
  if (get(w, "step") === "integrate") {
    mail(
      exe,
      chat,
      "#" + str(n) + " 集成可重查",
      "[RD-READY] #" + str(n) + " v" + str(at(w, "version")) + " 核对本单集成队列，仍符合条件才执行 integrate 和回归。无需回复通知者。"
    );
    return "已通知";
  }
  mail(
    exe,
    chat,
    "#" + str(n) + " 等待资源可重查",
    "[RD-READY] #" + str(n) + " v" + str(at(w, "version")) + " 的 " + str(at(w, "job")) + " 可重查。仅按本会话原单 show 和 coord.cjs mine 核实等待项，按原资源重新 reserve，成功才派工。已在途、已结、暂停或版本变化则忽略。这是资源通知，不建单、不反馈给通知者。"
  );
  return "已通知";
}
function transfer(db, me, live, x, card2) {
  let n, _new, old, t;
  n = int(at(x, "item"));
  t = at(tickets(db), n);
  old = get(t, "coordinatorChat");
  _new = at(me, "id");
  need(
    equal(old, get(x, "previous")) && !has(live, old) && get(x, "stopped") === true && !nonempty(at(me, "home")),
    "原协调者仍可用或未确认停止，请恢复原聊天"
  );
  need(
    equal(at(card2, "number"), n) && equal(at(at(card2, "chat"), "id"), _new) && equal(at(card2, "title"), at(t, "title")) && has(["in_progress", "in-progress", "waiting", "planned"], at(card2, "status")) && equal(at(card2, "version"), at(x, "nativeVersion")),
    "原生卡归属未转移或版本不符，禁止新建替代卡或冒领"
  );
  need(
    equal(at(t, "rev"), at(x, "rev")) && equal(at(t, "run"), at(x, "run")) && get(x, "runVerified") === true && !has(CLOSED, at(t, "stage")) && !nonempty(get2(db, "entry:" + _new)),
    "Run、协调权或版本不符"
  );
  need(
    !any(
      (function* () {
        for (const r of items(rows(db))) {
          yield first(
            () => equal(_new, get(r, "coordinatorChat")),
            () => has(get(r, "usedChats", []), _new)
          );
        }
      })()
    ),
    "需空闲独立会话"
  );
  setdefault(t, "coordinatorHistory", []).push(old);
  if (equal(get(t, "entryChat"), old)) {
    t["entryChat"] = _new;
  }
  update(t, { coordinatorChat: _new, rev: at(t, "rev") + 1, updated: now() });
  db.execute("UPDATE tickets SET data=? WHERE id=?", [dump(t), n]);
  db.execute("INSERT INTO events VALUES(?,?,?,?)", [
    val(x, "event"),
    n,
    now(),
    dump({ op: "transfer", previous: old, chat: _new })
  ]);
  import_native(db, { botId: at(at(card2, "owner"), "botId"), items: [card2] });
  return { item: n, rev: at(t, "rev"), review: "核对原 Run、在途和检查点后继续" };
}
function main(args) {
  let a, b, card2, chat, closed, data, db, endings, followup2, inspected, key5, limit, live, me, missing, notice, out, own2, pending4, r, result3, starters, targets, x;
  if (args.action === "projects") {
    const db2 = ledger(HOME);
    try {
      const configured = config(db2).projects ?? {};
      return Object.keys(configured).map((id) => inspect(registry(db2, id)));
    } finally {
      db2.finish(false);
    }
  }
  ;
  [me, live] = identity2(args.orca);
  if (args.action === "here") {
    return { chat: at(me, "id"), home: at(me, "home") };
  }
  if (args.action === "mine") {
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        chat = at(me, "id");
        result3 = routes(db, chat);
        limit = get(policy2(db), "summaryLimit", 24);
        closed = Array.from(
          (function* () {
            for (const r2 of items(at(result3, "routes"))) {
              if (!has(CLOSED, at(r2, "stage"))) continue;
              yield r2;
            }
          })()
        );
        result3["routes"] = plus(
          Array.from(
            (function* () {
              for (const r2 of items(at(result3, "routes"))) {
                if (!!has(CLOSED, at(r2, "stage"))) continue;
                yield r2;
              }
            })()
          ),
          sorted([closed], { key: (r2) => -at(r2, "item") }).slice(0, limit)
        );
        if (len(closed) > limit) {
          result3["moreClosed"] = { count: subtract(len(closed), limit), full: "rd.cjs routes" };
        }
        return {
          ...result3,
          chat,
          home: at(me, "home"),
          projectId: get2(db, "entry:" + chat),
          focus: get2(db, "focus:" + chat)
        };
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
  }
  if (args.action === "reconcile") {
    endings = check(HOME);
    inspected = inspect2(HOME, args.orca, true);
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        pending4 = reconcile3(db);
        data = rows(db);
        missing = Array.from(
          (function* () {
            for (const t of items(data)) {
              for (const [j, v] of items(entries2(at(t, "jobs")))) {
                if (!!nonempty(at(v, "ref"))) continue;
                yield { item: at(t, "item"), job: j };
              }
            }
          })()
        );
        own2 = Array.from(
          (function* () {
            for (const t of items(data)) {
              if (!equal(get(t, "coordinatorChat"), at(me, "id"))) continue;
              yield t;
            }
          })()
        );
        followup2 = Array.from(
          (function* () {
            for (const t of items(own2)) {
              yield {
                item: at(t, "item"),
                stage: at(t, "stage"),
                status: get(native(db, at(t, "item")), "status"),
                needsRun: !nonempty(at(t, "run")),
                cleanup: pending_tree(t)
              };
            }
          })()
        );
        starters = at(routes(db, at(me, "id")), "starting");
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
    for (notice of items(pending4)) {
      if (at(notice, "status") === "pending" && !equal(at(at(notice, "target"), "coordinatorChat"), at(me, "id"))) {
        notice["delivery"] = deliver(HOME, args.orca, at(notice, "target"));
      }
    }
    return {
      wakes: pending4,
      unattached: missing,
      followup: followup2,
      starting: starters,
      turns: inspected,
      manualReleased: at(endings, "released"),
      manualHeld: at(endings, "held")
    };
  }
  x = json.loads(decode(sys.stdin.bytes(), "utf-8-sig"));
  if (args.action === "init") {
    return init(args.orca, me, x);
  }
  if (has(["project", "focus", "resolve", "review"], args.action)) {
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        if (args.action === "project") {
          need(!nonempty(at(me, "home")) && has(x, "projectId"), "Home 保持全局，解绑显式传 null");
          return bind(db, at(me, "id"), at(x, "projectId"));
        }
        if (args.action === "focus") {
          return focus(db, at(me, "id"), at(x, "item"), at(x, "source"));
        }
        if (args.action === "review") {
          key5 = "wake:" + val(x, "id");
          r = get2(db, key5);
          need(
            nonempty(r) && at(r, "status") === "verify" && get(x, "confirmedAbsent") === true && has(live, at(at(r, "target"), "coordinatorChat")) && !equal(at(at(r, "target"), "coordinatorChat"), at(me, "id")),
            "请先核实未送达及收件人"
          );
          r["status"] = "pending";
          put(db, key5, r);
          return { pending: at(r, "id") };
        }
        return resolve4(db, at(me, "id"), x);
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
  }
  if (args.action === "recover") {
    card2 = at(cli(args.orca, "bot", "item", "show", int(at(x, "item"))), "item");
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        return transfer(db, me, live, x, card2);
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
  }
  out = [];
  if (isKind(x, "list") && len(x) > 1) {
    x = Array.from(
      (function* () {
        for (const a2 of items(x)) {
          yield { ...a2, source: "batch" };
        }
      })()
    );
    {
      const _scope = scope(transaction2(HOME));
      db = _scope.value;
      let _success = true;
      try {
        targets = Array.from(
          (function* () {
            for (const a2 of items(x)) {
              yield resolve4(db, at(me, "id"), { intent: "new", projectId: get(a2, "projectId") });
            }
          })()
        );
        for ([a, b] of items(zip(x, targets))) {
          if (nonempty(get(b, "projectId"))) {
            a["projectId"] = at(b, "projectId");
          }
        }
        put(db, "focus:" + at(me, "id"), null);
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
  }
  for (a of items(isKind(x, "list") ? x : [x])) {
    try {
      out.push(start2(args.orca, me, a, live));
    } catch (_caught) {
      if (_caught instanceof Exit) throw _caught;
      const e = _caught;
      out.push({ error: str(e) });
    }
  }
  return out;
}

// scheduler/schedule.ts
var native = (db, n) => mirror(new Store(db.db), n) ?? {};
var allowed = (db, t) => permits(t, native(db, t.item));
var prerequisites = (t, data) => unmet(t, new Map(data.map((d) => [d.item, d])));
function depend(t, x, data) {
  let by_id, i, pending4, seen, targets;
  targets = at(x, "items");
  require2(
    isKind(targets, "list") && all(
      (function* () {
        for (const i2 of items(targets)) {
          yield isKind(i2, "int");
        }
      })()
    ) && !nonempty(at(t, "jobs")),
    "依赖使用事项编号数组，先结束在途工作"
  );
  by_id = record(
    (function* () {
      for (const o of items(data)) {
        yield [at(o, "item"), o];
      }
    })()
  );
  pending4 = list(targets);
  seen = set();
  while (nonempty(pending4)) {
    i = pop(pending4);
    require2(has(by_id, i) && !equal(i, at(t, "item")), "依赖不存在或形成循环");
    if (!has(seen, i)) {
      add(seen, i);
      extend(pending4, get(at(by_id, i), "dependsOn", []));
    }
  }
  t["dependsOn"] = sorted([set(targets)], {});
  t["dependencyVersions"] = record(
    (function* () {
      for (const i2 of items(targets)) {
        yield [str(i2), at(at(by_id, i2), "version")];
      }
    })()
  );
  return null;
}
function policy2(db) {
  return union(
    { maxExecutors: 3, offerSeconds: 180, agingMinutes: 30 },
    get(config(db), "policy", {})
  );
}
function snapshot(db, tickets2, request2) {
  const { native: native2, needsPool } = queueSnapshot(new Store(db.db), tickets2, request2);
  let inventory4 = /* @__PURE__ */ new Map();
  if (needsPool) {
    try {
      inventory4 = new Map(Object.entries(inventory2(db)));
    } catch (error) {
      if (!(error instanceof ValueError)) throw error;
    }
  }
  return planQueue({
    tickets: tickets2,
    native: native2,
    request: request2,
    inventory: inventory4,
    projects: config(db),
    held: holds(db),
    now: time.time()
  });
}
var plan2 = (db, tickets2, request2) => snapshot(db, tickets2, request2).grants;
var available2 = (db, tickets2) => snapshot(db, tickets2).ready;
function request(db, data, t, x, job, role, resources) {
  let a, choice, host, i, k, kind2, old, part2, sep2, tail, w;
  old = get(waits(t), job, {});
  for ([i, a] of items(enumerate(resources))) {
    ;
    [kind2, part2] = split(a, ":", 1);
    [host, sep2, tail] = partition(part2, "/");
    if (has(["service", "service-read"], kind2) && has(get(policy2(db), "localHosts", []), host) && nonempty(sep2)) {
      resources[i] = plus(kind2 + ":localhost/", tail);
    }
  }
  w = {
    role,
    resources: list(resources),
    note: val(x, "note"),
    since: get(old, "since", time.time())
  };
  for (k of [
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
  ]) {
    if (has(x, k)) {
      w[k] = at(x, k);
    }
  }
  if (has(x, "accountPool")) {
    w["pool"] = at(x, "accountPool");
    require2(
      !any(
        (function* () {
          for (const a2 of items(resources)) {
            yield startswith(a2, "account:");
          }
        })()
      ),
      "不能重复指定身份"
    );
    allocate(db, data, at(w, "pool"));
    if (w.accountCount === 2)
      require2(
        new Set(inventory2(db)[w.pool]).size >= 2,
        "该站点未登记足够的独立测试身份，请保留跨身份缺口，不轮换试用"
      );
  }
  choice = next(
    (function* () {
      for (const v of items(plan2(db, data, [at(t, "item"), job, w]))) {
        if (!(equal(at(at(v, 0), "item"), at(t, "item")) && equal(at(at(v, 0), "job"), job)))
          continue;
        yield v;
      }
    })(),
    null
  );
  if (!nonempty(choice)) {
    setdefault(t, has(w, "pool") ? "accountWait" : "slotWait", {})[job] = w;
    t["next"] = nonempty(prerequisites(t, data)) ? "等待前置事项 " + str(prerequisites(t, data)) : "等待执行名额或共享资源，释放后按原任务续派";
    return [false, null];
  }
  if (nonempty(old)) {
    t["waitingGrant"] = true;
  }
  return [true, at(choice, 1)];
}
function pending3(db) {
  return Array.from(
    (function* () {
      for (const row of items(db.execute("SELECT data FROM config WHERE name LIKE 'wake:%'"))) {
        yield json.loads(at(row, 0));
      }
    })()
  );
}
function notifications(db, before, after, local = null) {
  let dest, existing, record8, wake;
  wake = [];
  existing = pending3(db);
  for (record8 of items(existing)) {
    if (!has(after, at(record8, "target"))) {
      db.execute("DELETE FROM config WHERE name=?", ["wake:" + at(record8, "id")]);
    }
  }
  for (dest of items(after)) {
    if (has(before, dest) || !nonempty(at(dest, "coordinatorChat")) || equal(at(dest, "item"), local)) {
      continue;
    }
    if (any(
      (function* () {
        for (const r of items(existing)) {
          yield equal(at(r, "target"), dest);
        }
      })()
    )) {
      continue;
    }
    record8 = { id: uuid.uuid4().hex, target: dest, status: "pending", since: time.time() };
    put(db, "wake:" + at(record8, "id"), record8);
    wake.push(dest);
  }
  return wake;
}
function deliver(home2, exe, dest) {
  let answer2, db, key5, r;
  {
    const _scope = scope(transaction2(home2));
    db = _scope.value;
    let _success = true;
    try {
      r = next(
        (function* () {
          for (const r2 of items(pending3(db))) {
            if (!(equal(at(r2, "target"), dest) && at(r2, "status") === "pending")) continue;
            yield r2;
          }
        })(),
        null
      );
      if (!nonempty(r)) {
        return "已由其他事件处理";
      }
      r["status"] = "verify";
      key5 = "wake:" + at(r, "id");
      put(db, key5, r);
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  answer2 = signal(exe, dest);
  {
    const _scope = scope(transaction2(home2));
    db = _scope.value;
    let _success = true;
    try {
      if (nonempty(get2(db, key5))) {
        r["status"] = "sent";
        put(db, key5, r);
      }
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return answer2;
}
function reconcile3(db) {
  let before, data, dst, r, t, w;
  data = rows(db);
  before = available(db, data);
  for (r of items(pending3(db))) {
    if (at(r, "status") !== "sent" || subtract(time.time(), at(r, "since")) < at(policy2(db), "offerSeconds")) {
      continue;
    }
    dst = at(r, "target");
    t = next(
      (function* () {
        for (const t2 of items(data)) {
          if (!equal(at(t2, "item"), at(dst, "item"))) continue;
          yield t2;
        }
      })(),
      null
    );
    if (!nonempty(t)) {
      continue;
    }
    w = get(waits(t), at(dst, "job"));
    if (nonempty(w) && !nonempty(get(w, "deferred"))) {
      update(w, { since: time.time(), deferred: true });
      db.execute("UPDATE tickets SET data=? WHERE id=?", [dump(t), at(t, "item")]);
      r["status"] = "verify";
      put(db, "wake:" + at(r, "id"), r);
    }
  }
  notifications(db, before, available(db, data));
  return pending3(db);
}

// scheduler/account_pool.ts
function canonical2(name) {
  try {
    return canonical(name);
  } catch (e) {
    throw new ValueError(e instanceof Invalid ? e.message : "账号池名称无效");
  }
}
function load(db, requested) {
  const path2 = joinPath(
    Path(db.execute("PRAGMA database_list").fetchone()[2]).parent,
    "account-pools.json"
  );
  if (!path2.exists()) return [{}, null];
  try {
    const doc = readUnique(path2.read_text({ encoding: "utf-8-sig" }));
    if (!doc || !isKind(doc.pools, "dict")) throw new Invalid("请检查 pools 或 authDomain 配置");
    const sites = inventory(doc);
    let selected2 = null;
    if (requested) {
      const [site, alias] = requested;
      const index2 = sites.get(site)?.indexOf(alias) ?? -1;
      if (index2 !== -1 && site.includes("://")) {
        const key5 = Object.keys(doc.pools).find((k) => canonical(k) === site);
        const pair = doc.pools[key5][index2];
        const split2 = pair.indexOf("/");
        selected2 = { origin: site, user: pair.slice(0, split2), password: pair.slice(split2 + 1) };
      }
    }
    return [Object.fromEntries(sites), selected2];
  } catch (e) {
    throw new ValueError(e instanceof Invalid ? e.message : "请核对 account-pools.json 格式和可读性");
  }
}
var inventory2 = (db) => load(db)[0];
function holds(db) {
  return record(
    (function* () {
      for (const [k, v] of items(
        db.execute("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'")
      )) {
        yield [removeprefix(k, "hold:"), json.loads(v)];
      }
    })()
  );
}
function clear2(db, account, event2) {
  if (!nonempty(startswith(account, "account:"))) {
    throw new ValueError("需给出原账号资源键");
  }
  if (!nonempty(event2) || !equal(get(get(holds(db), account, {}), "event"), event2)) {
    throw new ValueError("待核实记录已变更，请重新核实");
  }
  db.execute("DELETE FROM config WHERE name=?", ["hold:" + account]);
  return null;
}
function busy2(data) {
  return record(
    (function* () {
      for (const t of items(data)) {
        for (const [k, j] of items(entries2(at(t, "jobs")))) {
          for (const a of items(at(j, "resources"))) {
            if (!nonempty(startswith(a, "account:"))) continue;
            yield [a, { item: at(t, "item"), job: k }];
          }
        }
      }
    })()
  );
}
function direct(db, resources) {
  let a, blocked, domains, keys, managed, pools;
  keys = Array.from(
    (function* () {
      for (const a2 of items(resources)) {
        if (!nonempty(startswith(a2, "account:"))) continue;
        yield a2;
      }
    })()
  );
  if (!nonempty(keys)) {
    return null;
  }
  blocked = holds(db);
  pools = inventory2(db);
  managed = new Set(
    (function* () {
      for (const ids of items(values2(pools))) {
        for (const a2 of items(ids)) {
          yield a2;
        }
      }
    })()
  );
  domains = new Set(
    (function* () {
      for (const [k, ids] of items(entries2(pools))) {
        if (!has(k, "://")) continue;
        for (const a2 of items(ids)) {
          yield at(split(a2, "/"), 0);
        }
      }
    })()
  );
  for (a of items(keys)) {
    if (has(blocked, a)) {
      throw new ValueError("账号待核实，不可直接使用");
    }
    if (has(managed, a) || has(domains, at(split(a, "/"), 0))) {
      throw new ValueError("池内身份请按权限范围使用 accountPool 申请");
    }
  }
  return null;
}
function allocate(db, data, name) {
  let pools, unavailable2;
  pools = inventory2(db);
  if (!nonempty(get(pools, name))) {
    throw new ValueError("没有该范围的专用账号，请核实配置与权限，不改用其他身份");
  }
  unavailable2 = union(set(busy2(data)), set(holds(db)));
  return next(
    (function* () {
      for (const a of items(at(pools, name))) {
        if (!!has(unavailable2, a)) continue;
        yield a;
      }
    })(),
    null
  );
}
function release(db, t, job, x) {
  let a, keys, status3;
  keys = Array.from(
    (function* () {
      for (const a2 of items(at(job, "resources"))) {
        if (!nonempty(startswith(a2, "account:"))) continue;
        yield a2;
      }
    })()
  );
  if (!nonempty(keys)) {
    return null;
  }
  status3 = get(x, "accountStatus", nonempty(at(job, "ref")) ? "unknown" : "unused");
  if (!has(["unused", "logged-out", "online", "unknown"], status3)) {
    throw new ValueError("需说明本次账号退出情况");
  }
  if (status3 === "online" && (nonempty(get(x, "completed")) || !nonempty(get(job, "ref")))) {
    throw new ValueError("登录冲突不能当成交付");
  }
  if (has(["unknown", "online"], status3)) {
    for (a of items(keys)) {
      db.execute("INSERT OR REPLACE INTO config VALUES(?,?)", [
        "hold:" + a,
        json.dumps({ event: at(x, "event"), item: at(t, "item"), reason: status3 })
      ]);
    }
  }
  if (status3 === "online" && nonempty(get(job, "accountPool"))) {
    wait(
      t,
      strip(at(x, "job")),
      at(job, "accountPool"),
      at(job, "role"),
      Array.from(
        (function* () {
          for (const a2 of items(at(job, "resources"))) {
            if (!!has(keys, a2)) continue;
            yield a2;
          }
        })()
      )
    );
  }
  return null;
}
function wait(t, job, pool, role, resources) {
  setdefault(t, "accountWait", {})[job] = { pool, role, resources };
  t["next"] = "等待匹配的测试账号，释放或核实后重查";
  return null;
}
function clear_wait(t, job) {
  pop(get(t, "accountWait", {}), job, null);
  if (!nonempty(get(t, "accountWait"))) {
    pop(t, "accountWait", null);
  }
  return null;
}
function ready(db, data) {
  if (!data.some((t) => t.accountWait && Object.keys(t.accountWait).length)) return [];
  const byId = new Map(data.map((t) => [t.item, t]));
  return [
    ...new Set(
      plan2(db, data).filter(([dest]) => byId.get(dest.item)?.accountWait?.[dest.job]).map(([dest]) => dest.item)
    )
  ];
}
function status(db, data) {
  let a, accounts, keys, pending4, pools, taken;
  pools = inventory2(db);
  pending4 = holds(db);
  taken = busy2(data);
  keys = union(
    union(set(pending4), set(taken)),
    new Set(
      (function* () {
        for (const ids of items(values2(pools))) {
          for (const a2 of items(ids)) {
            yield a2;
          }
        }
      })()
    )
  );
  accounts = {};
  for (a of items(sorted([keys], {}))) {
    accounts[a] = has(taken, a) ? { state: "busy", ...at(taken, a) } : has(pending4, a) ? { state: "verify", hold: at(pending4, a) } : { state: "free" };
  }
  return {
    pools,
    accounts,
    ready: ready(db, data),
    waiting: Array.from(
      (function* () {
        for (const t of items(data)) {
          if (!nonempty(get(t, "accountWait"))) continue;
          yield at(t, "item");
        }
      })()
    )
  };
}

// scheduler/action_errors.ts
var OPS3 = [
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
function key4(t, ev, actor) {
  if (!nonempty(t) || !nonempty(actor) || !equal(get(t, "coordinatorChat"), actor) || !equal(at(t, "rev"), get(ev, "rev"))) {
    return null;
  }
  if (!has(OPS3, get(ev, "op"))) {
    return null;
  }
  return plus("action-errors:" + str(at(t, "item")) + ":", at(ev, "op"));
}
function check2(db, t, ev, actor) {
  let name, seen;
  name = key4(t, ev, actor);
  if (!nonempty(name)) {
    return null;
  }
  seen = get2(db, name, {});
  if (equal(get(seen, "rev"), at(t, "rev")) && get(seen, "count", 0) >= 2) {
    require2(
      nonempty(get(ev, "correction")),
      "连续两次失败，已停止该动作。向当前会话报告原因，不改全局配置、不代审批。仅在条件确已改变后传 correction 说明变化。"
    );
    safe(at(ev, "correction"), 240);
  }
  return name;
}
function record6(db, name, t, error) {
  let count3, old, reason;
  if (!nonempty(name)) {
    return null;
  }
  old = get2(db, name, {});
  reason = hashlib.sha256(encode(str(error))).hexdigest();
  count3 = 1;
  if (equal(get(old, "rev"), at(t, "rev")) && equal(get(old, "reason"), reason)) {
    count3 = at(old, "count") + 1;
  }
  put(db, name, { reason, rev: at(t, "rev"), count: count3 });
  if (count3 >= 2) {
    return "连续两次同类失败，停止重试并反馈负责人。不要读内部脚本、改项目配置或代审批。";
  }
  return null;
}
function stopped(db, t) {
  let op, result3, row;
  result3 = [];
  for (op of items(OPS3)) {
    row = get2(db, plus("action-errors:" + str(at(t, "item")) + ":", op), {});
    if (equal(get(row, "rev"), at(t, "rev")) && get(row, "count", 0) >= 2) {
      result3.push(op);
    }
  }
  return result3;
}

// scheduler/efficiency.ts
var CMD = re.compile(
  '^\\s*"?(?:[a-z]:[\\\\/][^"]*?[\\\\/])?cmd(?:\\.exe)?"?\\s+(?:/[dsq]\\s+)*/c\\s+(.+)',
  union(re.I, re.S)
);
var PS = re.compile(
  "\\$(?:[a-z_]\\w*|\\{[^}]+\\})|\\b(?:Get-Content|Select-Object|ForEach-Object|Get-ChildItem|Select-String|Where-Object|Set-Location|Get-Item|Test-Path|ConvertFrom-Json)\\b",
  re.I
);
var BRIDGE = re.compile("(?i)\\b(?:powershell|pwsh)(?:\\.exe)?\\b");
var TIP = "同一轮出现 cmd 与 PowerShell 混用。由执行者选择合适的原生工具，禁止重复执行可能已写入的动作。";
var LEVELS = ["ok", "record", "hint", "lead"];
function mismatch(cmd, code) {
  let m;
  m = has([1, 255, 9009], code) && isKind(cmd, "str") ? CMD.match(cmd) : null;
  return bool(
    chain(
      () => m,
      () => !nonempty(BRIDGE.search(at(m, 1))),
      () => PS.search(at(m, 1))
    )
  );
}
function summarize2(samples) {
  let batches, first2, level, repeats, result3, when;
  batches = [];
  for (when of items(
    sorted(
      [
        (function* () {
          for (const t of items(samples)) {
            if (!isKind(t, "number")) continue;
            yield t;
          }
        })()
      ],
      {}
    )
  )) {
    if (!nonempty(batches) || subtract(when, batches.at(-1)) > 2e3) {
      batches.push(when);
    }
  }
  first2 = next(
    (function* () {
      for (const [i, v] of items(enumerate(batches))) {
        if (!(i >= 2 && subtract(v, at(batches, i - 2)) <= 3e5)) continue;
        yield v;
      }
    })(),
    null
  );
  repeats = any(
    (function* () {
      for (const [a, b] of items(zip(batches, batches.slice(1)))) {
        yield subtract(b, a) <= 3e5;
      }
    })()
  );
  level = first2 !== null ? "lead" : nonempty(repeats) ? "hint" : nonempty(batches) ? "record" : "ok";
  result3 = { level, batches: len(batches), errors: len(samples) };
  if (first2 !== null) {
    result3["firstAlert"] = dt.datetime.fromtimestamp(Number(first2) / 1e3, dt.timezone.utc).isoformat();
  }
  return result3;
}
function category(cmd, code, head) {
  let family, kind2, runner;
  if (nonempty(mismatch(cmd, code))) {
    return ["interpreter", "interpreter"];
  }
  if (code === 1 && nonempty(re.search("(?i)(?:^|\\W)(?:rg(?:\\.exe)?\\s|git\\s+(?:diff|grep)\\s)", cmd)) && !nonempty(strip(head))) {
    return [null, null];
  }
  runner = re.search(
    `(?i)(?:^|[\\s;&|\\"'])(?:node(?:\\.exe)?(?:\\s+|['"]\\s+)|(?:npx|pnpm|bun)\\s+(?:exec\\s+)?playwright\\s+test\\b)`,
    cmd
  );
  family = nonempty(runner) && !nonempty(re.search("(?i)regex parse error", head)) ? "test" : "shell";
  if (nonempty(re.search("(?i)timeout|timed out|超时", head))) {
    kind2 = "timeout";
  } else if (nonempty(re.search("(?i)AssertionError|ERR_ASSERTION|Scenario failed:\\s*assertion", head))) {
    kind2 = "assertion";
  } else if (nonempty(
    re.search(
      "(?i)SyntaxError|ReferenceError|TypeError|ParserError|script-error|regex parse error|parse error",
      head
    )
  )) {
    kind2 = "script";
  } else if (nonempty(re.search("(?i)strict mode violation|selector|not a valid selector", head))) {
    kind2 = "locator";
  } else if (nonempty(re.search("(?i)Cannot find module|browser executable|failed to launch", head))) {
    kind2 = "environment";
  } else {
    kind2 = "unclassified";
  }
  return [family === "test" ? family : kind2, kind2];
}
var BUILD = re.compile(
  `(?ix)(?:^|[\\s\\\\/'";&|])
    (?P<tool>mvnw?(?:\\.cmd)?|\\$(?:maven|mvn)|(?:pnpm|npm|bun|yarn)(?:\\.cmd)?|gradlew?(?:\\.bat)?|dotnet)
    [\\\\'"]*\\s+(?P<args>[^\\r\\n;|>]+)`
);
var GOAL = re.compile(
  "(?i)(?:^|\\s)(?:clean|test|verify|package|install|compile|build|typecheck)(?:\\s|$)"
);
function build_key(cmd) {
  let args, binding, match3, tool;
  if (!isKind(cmd, "str")) {
    return null;
  }
  for (match3 of items(BUILD.finditer(cmd))) {
    tool = removesuffix(removesuffix(lower(at(match3, "tool")), ".cmd"), ".bat");
    args = strip(strip(at(match3, "args")), `'"`);
    args = strip(re.sub("\\s+(?:\\d|\\*|&{1,2})$", "", args), `'" `);
    if (!nonempty(GOAL.search(args))) {
      continue;
    }
    if (nonempty(startswith(tool, "$"))) {
      binding = tool.slice(1);
      if (!nonempty(
        re.search(
          "(?i)\\$" + binding + "\\s*=[^;\\r\\n]*\\bmvnw?(?:\\.cmd)?\\b",
          cmd.slice(0, match3.start())
        )
      )) {
        continue;
      }
      tool = "mvn";
    }
    return [tool, args];
  }
  return null;
}
var COST_TIP = "同一耗时构建或测试在本次派工重复至少三次，合计至少两分钟。核对中间改动和新假设，优先定向检查。保留项目规定的完整验证。";
function aggregate(rows2) {
  let best, calls, cmd, costly, count3, duration2, failed, family, groups, head, key5, kind2, matches, ms, out, rc, samples, state, summaries, top, unknown2, when;
  groups = Counter();
  samples = defaultdict(list);
  failed = duration2 = unknown2 = calls = 0;
  costly = defaultdict(list);
  for ([when, cmd, rc, ms, head, state] of items(rows2)) {
    if (isKind(ms, "number") && ms >= 2e4 && !has(["running", "cancelled", "canceled"], state)) {
      key5 = build_key(cmd);
      if (nonempty(key5)) {
        at(costly, key5).push(ms);
      }
    }
    calls = calls + 1;
    if (has(["running", "cancelled", "canceled"], state) || has([0, null], rc) && state !== "failed") {
      continue;
    }
    failed = failed + 1;
    if (isKind(ms, "number") && ms > 0) {
      duration2 = plus(duration2, ms);
    } else {
      unknown2 = unknown2 + 1;
    }
    ;
    [family, kind2] = category(
      first(
        () => cmd,
        () => ""
      ),
      rc,
      first(
        () => head,
        () => ""
      )
    );
    if (!nonempty(family)) {
      continue;
    }
    groups[kind2] = at(groups, kind2) + 1;
    if (family !== "unclassified") {
      at(samples, family).push(when);
    }
  }
  summaries = record(
    (function* () {
      for (const [key6, values3] of items(entries2(samples))) {
        yield [key6, summarize2(values3)];
      }
    })()
  );
  best = max([summaries], {
    key: (k) => [index(LEVELS, at(at(summaries, k), "level")), at(at(summaries, k), "errors")],
    default: null
  });
  top = get(summaries, best, summarize2([]));
  out = {
    ...top,
    family: best,
    groups: { ...groups },
    calls,
    failedCalls: failed,
    knownFailedMs: duration2,
    unknownDuration: unknown2
  };
  matches = Array.from(
    (function* () {
      for (const v of items(values2(costly))) {
        if (!(len(v) >= 3 && sum(v) >= 12e4)) continue;
        yield [len(v), sum(v)];
      }
    })()
  );
  if (nonempty(matches)) {
    ;
    [count3, duration2] = max([matches], {});
    out["repeatedBuild"] = { count: count3, ms: duration2 };
  }
  return out;
}
function advice(stats) {
  if (get(stats, "family", "interpreter") === "interpreter") {
    return TIP;
  }
  if (get(stats, "family") === "test") {
    return "同一轮多批测试工具失败。先定位失败组、页面实际状态和首个异常。仅定向复测，保留原断言，最终同版回归。";
  }
  return "同类异常重复出现。核对首错和实际环境，先验证最小步骤，不重放不确定的写入。";
}
function probe2(chat, since, until = null, path2 = null) {
  let con, filename, hi, lo, rows2;
  if (!nonempty(chat) || !nonempty(since)) {
    return null;
  }
  chat = removeprefix(chat, "orca_session_id:");
  try {
    let ms2 = function(stamp) {
      return int(dt.datetime.fromisoformat(stamp).timestamp() * 1e3);
    };
    var ms = ms2;
    lo = ms2(since);
    hi = nonempty(until) ? ms2(until) + 999 : 2 ** 62;
    filename = first(
      () => path2,
      () => joinPath(Path(orcaProfile()), "agent-session-domain.db")
    );
    {
      const _scope = scope(
        contextlib.closing(
          sqlite3.connect(filename.resolve().as_uri() + "?mode=ro", { uri: true, timeout: 0.12 })
        )
      );
      con = _scope.value;
      let _success = true;
      try {
        con.execute("PRAGMA query_only=ON");
        rows2 = con.execute(
          "SELECT json_extract(payload_json,'$.observedAt'),\n                 CASE WHEN json_extract(payload_json,'$.body.exitCode')!=0 OR json_extract(payload_json,'$.body.state')='failed' OR json_extract(payload_json,'$.body.durationMs')>=20000\n                   THEN json_extract(payload_json,'$.body.input.command') END,\n                 json_extract(payload_json,'$.body.exitCode'),json_extract(payload_json,'$.body.durationMs'),\n                 substr(json_extract(payload_json,'$.body.output.head'),1,512),json_extract(payload_json,'$.body.state')\n                 FROM journal_items WHERE session_id=? AND kind='tool-call' AND hidden=0 AND json_valid(payload_json)\n                 AND json_extract(payload_json,'$.observedAt') BETWEEN ? AND ?",
          [chat, lo, hi]
        );
        return aggregate(rows2);
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    return null;
  }
  return null;
}
function progress_hint(job, now2 = null) {
  let elapsed;
  if (!nonempty(get(job, "ref")) || !nonempty(get(job, "progressAt"))) {
    return null;
  }
  elapsed = subtract(
    first(
      () => now2,
      () => dt.datetime.now(dt.timezone.utc)
    ),
    dt.datetime.fromisoformat(at(job, "progressAt"))
  );
  if (has(["前端工程师", "后端工程师"], get(job, "role")) && (nonempty(get(job, "jointCheck")) || nonempty(get(job, "development")))) {
    if (total_seconds(elapsed) >= 900) {
      return {
        minutes: int(Math.floor(total_seconds(elapsed) / 60)),
        advice: "开发或联调十五分钟未更新。核实已有差异、定向结果或具体阻塞，长构建按实际进度判断，无须重派。"
      };
    }
  }
  if (get(job, "role") === "测试工程师" && total_seconds(elapsed) >= 300) {
    return {
      minutes: int(Math.floor(total_seconds(elapsed) / 60)),
      advice: "超过五分钟没有新检查点。核实主路径进展和阻塞，不重复派工、不自动中断。"
    };
  }
  return null;
}
function observe2(job) {
  let cost, prev, stats;
  stats = probe2(get(job, "chat"), get(job, "since"));
  if (!nonempty(stats)) {
    return null;
  }
  cost = null;
  if (nonempty(get(stats, "repeatedBuild")) && nonempty(get(job, "development")) && !nonempty(get(job, "costHint"))) {
    cost = job["costHint"] = { role: at(job, "role"), advice: COST_TIP, ...at(stats, "repeatedBuild") };
  }
  if (!nonempty(at(stats, "errors"))) {
    return cost;
  }
  prev = get(get(job, "shellHealth", {}), "level", "ok");
  job["shellHealth"] = stats;
  if (has(["hint", "lead"], at(stats, "level")) && !equal(at(stats, "level"), prev)) {
    return { role: get(job, "role"), advice: advice(stats), ...stats };
  }
  return cost;
}
function report(db, t) {
  let chat, evt, job, pending4, raw, run2, runs, ts, x;
  pending4 = {};
  runs = [];
  for ([ts, raw] of items(
    db.execute(
      "SELECT ts,data FROM events WHERE item=? AND\n            json_extract(data,'$.op') in ('reserve','attach','release') ORDER BY rowid",
      [at(t, "item")]
    )
  )) {
    evt = json.loads(raw);
    job = at(evt, "job");
    if (at(evt, "op") === "reserve") {
      pending4[job] = { role: get(evt, "role"), since: ts };
    } else if (at(evt, "op") === "attach" && has(pending4, job)) {
      update(at(pending4, job), { chat: get(evt, "chat"), ref: get(evt, "ref") });
    } else if (at(evt, "op") === "release" && has(pending4, job)) {
      x = pop(pending4, job);
      if (nonempty(get(x, "ref")) && equal(get(x, "ref"), get(evt, "ref"))) {
        runs.push({ ...x, until: ts });
      }
    }
  }
  extend(
    runs,
    (function* () {
      for (const q of items(values2(pending4))) {
        if (!nonempty(get(q, "ref"))) continue;
        yield q;
      }
    })()
  );
  for (run2 of items(runs)) {
    chat = pop(run2, "chat", null);
    run2["signal"] = probe2(
      nonempty(chat) ? removeprefix(chat, "orca_session_id:") : null,
      at(run2, "since"),
      get(run2, "until")
    );
    pop(run2, "ref", null);
  }
  return {
    item: at(t, "item"),
    attempts: runs,
    coverage: sum(
      (function* () {
        for (const r of items(runs)) {
          yield at(r, "signal") !== null;
        }
      })()
    ),
    timing: "按派工统计各类失败。batches 与 errors 对应最高级别一组，knownFailedMs 是有记录的失败调用耗时总和，不是可节省的墙钟时间。"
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
var REASONS = /* @__PURE__ */ new Set([
  "chat-unavailable",
  "process-exited",
  "context-full",
  "transport-restored"
]);
var SENSITIVE2 = re.compile(
  "(?i)(?:bearer\\s+\\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\\s*[:=：]|https?://[^/\\s]*@)"
);
function check3(expr, err) {
  if (!nonempty(expr)) {
    throw new ValueError(err);
  }
  return null;
}
function progress(t, x, ts) {
  let a, entry, fields2, k, v;
  fields2 = /* @__PURE__ */ new Set([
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
  check3(!nonempty(subtract(set(x), fields2)), "检查点仅接受简明进展字段");
  a = get(at(t, "jobs"), get(x, "job"));
  check3(
    chain(
      () => a,
      () => at(a, "ref"),
      () => equal(at(a, "ref"), get(x, "ref"))
    ),
    "非在途派工，不能更新检查点"
  );
  entry = {};
  for (k of ["done", "next", "sideEffects", "evidence"]) {
    if (k === "evidence" && !has(x, k)) {
      continue;
    }
    v = get(x, k);
    check3(
      chain(
        () => isKind(v, "str"),
        () => 0 < len(strip(v)) && len(strip(v)) <= 400,
        () => !nonempty(SENSITIVE2.search(v))
      ),
      "检查点须为脱敏短文本，填写 done、next、sideEffects，可附 evidence"
    );
    check3(
      !nonempty(re.search("\\?{3,}|\\ufffd", v)),
      "检查点疑似编码丢失，按 context-manager 用 UTF-8 重记本条进度，不要重发业务请求"
    );
    entry[k] = strip(v);
  }
  if (x.restartReady === true) markReady(t, a);
  a["checkpoint"] = { ...entry, at: ts };
  a["progressAt"] = ts;
  pop(a, "attention", null);
  return null;
}
function record_stop(t, key5, j) {
  let fields2;
  fields2 = [
    "role",
    "ref",
    "chat",
    "before",
    "restartRef",
    "flowStage",
    "flowRevision",
    "after",
    "smokeBaseline",
    "resources",
    "accountPool",
    "accounts",
    "checkpoint",
    "account",
    "attempts",
    "taskId",
    "parentRef",
    ...items(PLACEMENT_FIELDS)
  ];
  setdefault(t, "checkStop", {})[key5] = record(
    (function* () {
      for (const k of items(fields2)) {
        if (!has(j, k)) continue;
        yield [k, at(j, k)];
      }
    })()
  );
  return null;
}
function recover(t, x, job, stop) {
  let carry2, resources, role;
  check3(
    has(/* @__PURE__ */ new Set(["plan", "build", "diagnose", "fix", "test"]), at(t, "stage")),
    "暂停期间不能自动接管"
  );
  check3(has(REASONS, at(x, "recover")), "仅限已核实的技术中断，授权、安全限制或结果未知请单独处理");
  check3(!nonempty(get(x, "completed")), "已完成的任务不能另派接管");
  check3(get(stop, "resources"), "缺少原资源记录，先核对原派工");
  check3(bool(strip(get(x, "note", ""))), "先核实实际落盘和副作用");
  role = at(stop, "role");
  if (get(stop, "attempts", 0) >= MAX_RECOVERIES) {
    setdefault(t, "recoveryLimit", {})[role] = { job, ref: at(stop, "ref") };
    update(t, { next: "连续技术接管已达上限，请负责人核实并报告，不再自动派工" });
    if (!nonempty(at(t, "jobs"))) {
      update(t, { previous: at(t, "stage"), stage: "decision" });
    }
    return null;
  }
  carry2 = record(
    (function* () {
      for (const k of [
        "ref",
        "checkpoint",
        "accountPool",
        "taskId",
        "parentRef",
        ...items(PLACEMENT_FIELDS)
      ]) {
        if (!has(stop, k)) continue;
        yield [k, at(stop, k)];
      }
    })()
  );
  resources = Array.from(
    (function* () {
      for (const a of items(at(stop, "resources"))) {
        if (a === stop.account || stop.accounts?.includes(a)) continue;
        yield a;
      }
    })()
  );
  setdefault(t, "handoffs", {})[role] = {
    ...carry2,
    job,
    role,
    resources,
    attempts: get(stop, "attempts", 0) + 1,
    reason: at(x, "recover"),
    chat: nonempty(get(stop, "chat")) ? "new" : null,
    verified: at(x, "note")
  };
  return null;
}
function resume_fields(t, x, role, job) {
  let field, h;
  h = get(get(t, "handoffs", {}), role);
  check3(!has(get(t, "recoveryLimit", {}), role), "技术接管达到上限，需要明确决定");
  check3(
    !any(
      (function* () {
        for (const [r, v] of items(entries2(get(t, "handoffs", {})))) {
          yield chain(
            () => equal(at(v, "job"), job),
            () => !equal(r, role)
          );
        }
      })()
    ),
    "请按原岗位接管"
  );
  if (!nonempty(h)) {
    return x;
  }
  check3(equal(at(h, "job"), job), "技术接管沿用原任务号");
  x = { ...x };
  if (nonempty(get(h, "parentRef"))) {
    check3(
      equal(setdefault(x, "parentRef", at(h, "parentRef")), at(h, "parentRef")),
      "辅助任务接管不得更换岗位派工"
    );
  }
  if (nonempty(at(h, "chat"))) {
    check3(get(x, "chat", "new") === "new", "技术接管请另开同岗位聊天");
    update(x, { chat: "new", replacementReason: at(h, "reason") });
  } else {
    check3(!has(x, "chat"), "Worker 在原 Task 按 Orca 的重试规则续跑");
  }
  for (field of items(PLACEMENT_FIELDS)) {
    if (has(h, field)) {
      check3(
        equal(setdefault(x, field, at(h, field)), at(h, field)),
        "技术接管必须保留原环境、数据与构建条件"
      );
    }
  }
  if (nonempty(get(h, "accountPool"))) {
    setdefault(x, "accountPool", at(h, "accountPool"));
  }
  check3(equal(get(h, "accountPool"), get(x, "accountPool")), "不能更换原账号池");
  if (nonempty(at(h, "resources"))) {
    setdefault(x, "resources", at(h, "resources"));
  }
  return x;
}
function attach(t, j) {
  let h;
  h = pop(get(t, "handoffs", {}), at(j, "role"), null);
  if (nonempty(h)) {
    if (nonempty(get(h, "taskId"))) {
      check3(
        chain(
          () => equal(get(j, "taskId"), at(h, "taskId")),
          () => !nonempty(get(j, "chat"))
        ),
        "Worker 接管须关联原 Task"
      );
    }
    j["attempts"] = at(h, "attempts");
    j["previousRef"] = at(h, "ref");
    if (nonempty(get(h, "checkpoint"))) {
      j["checkpoint"] = at(h, "checkpoint");
    }
  }
  if (!nonempty(get(t, "handoffs"))) {
    pop(t, "handoffs", null);
  }
  return null;
}
function handover(t) {
  return record(
    (function* () {
      for (const k of [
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
      ]) {
        if (!has(t, k)) continue;
        yield [k, at(t, k)];
      }
    })()
  );
}
function due(db, rows2, now2, claim3 = false) {
  let age, count3, job_age, jobs, key5, memo, out, ready2, reason, saved, signature3, slow, stage, state, t;
  ready2 = set(ready(db, rows2));
  out = [];
  for (t of items(rows2)) {
    stage = at(t, "stage");
    if (has(/* @__PURE__ */ new Set(["done", "canceled", "decision", "paused"]), stage)) {
      continue;
    }
    if (nonempty(get(t, "recoveryLimit")) && !nonempty(at(t, "jobs"))) {
      continue;
    }
    jobs = at(t, "jobs");
    age = (ts) => max([0, int(total_seconds(subtract(now2, dt.datetime.fromisoformat(ts))))], {});
    job_age = record(
      (function* () {
        for (const [k, v] of items(entries2(jobs))) {
          yield [k, age(get(v, "progressAt", at(v, "since")))];
        }
      })()
    );
    slow = Array.from(
      (function* () {
        for (const [k, v] of items(entries2(job_age))) {
          if (!(v >= 300)) continue;
          yield k;
        }
      })()
    );
    if (nonempty(slow)) {
      reason = max([values2(job_age)], {}) < 900 ? "check-running" : "check-environment";
    } else if (has(ready2, at(t, "item"))) {
      reason = "recheck-queue";
    } else if (nonempty(jobs) || age(at(t, "updated")) < 300) {
      continue;
    } else if (nonempty(get(t, "checkStop"))) {
      reason = "verify-stop";
    } else if (stage === "blocked") {
      reason = "check-dependency";
    } else if (nonempty(get(t, "accountWait"))) {
      continue;
    } else {
      reason = "check-coordinator";
    }
    key5 = "patrol:" + str(at(t, "item"));
    saved = db.execute("SELECT data FROM config WHERE name=?", [key5]).fetchone();
    memo = nonempty(saved) ? json.loads(at(saved, 0)) : {};
    signature3 = [
      at(t, "version"),
      stage,
      first(
        () => Array.from(
          (function* () {
            for (const k of items(sorted([slow], {}))) {
              yield [
                k,
                at(at(jobs, k), "ref"),
                get(at(jobs, k), "progressAt", at(at(jobs, k), "since"))
              ];
            }
          })()
        ),
        () => at(t, "rev")
      )
    ];
    if (!equal(get(memo, "signature"), signature3)) {
      memo = {};
    }
    count3 = get(memo, "count", 0);
    if (count3 >= 2 || nonempty(count3) && age(at(memo, "at")) < 600) {
      continue;
    }
    if (nonempty(claim3)) {
      state = { signature: signature3, count: count3 + 1, at: now2.isoformat() };
      db.execute("INSERT OR REPLACE INTO config VALUES(?,?)", [key5, json.dumps(state)]);
    }
    out.push({
      item: at(t, "item"),
      rev: at(t, "rev"),
      reason,
      staleJobs: slow,
      attempt: count3 + 1
    });
  }
  return out;
}

// scheduler/transition-reserve.ts
function inherit(request2, key5, fallback) {
  if (!Object.hasOwn(request2, key5)) request2[key5] = fallback;
  return request2[key5];
}
function inheritRequest(request2, prior) {
  if (!prior) return;
  const options5 = ["accountCount", "restartCase", "restartFor", "fullRetest"];
  for (const field of options5) {
    if (Object.hasOwn(prior, field)) {
      ensure(equal(inherit(request2, field, prior[field]), prior[field]), "不能改动原排队任务的验收范围");
    }
  }
}
function requireTestOptions(t, request2, role, db) {
  if (request2.accountCount !== void 0) {
    ensure(
      request2.accountPool && t.coordinatorChat && role === QA && t.stage === "test" && [1, 2].includes(request2.accountCount),
      "跨身份实测需按同一已登记账号池申请两份测试身份"
    );
  }
  if (request2.restartCase !== void 0) {
    ensure(
      role === QA && t.stage === "test" && t.build?.validation === "runtime" && t.workspace?.mode === "write" && t.mode === "delivery" && t.coordinatorChat && typeof request2.restartCase === "string" && Object.hasOwn(t.cases ?? {}, request2.restartCase) && request2.environmentMode === "exclusive" && nonempty(bound(db, t).runtime?.localAI),
      "仅已登记本机独占环境的测试岗可指定原用例验证同产物重启"
    );
  }
  if (request2.fullRetest !== void 0) {
    ensure(request2.fullRetest === true && role === QA && t.stage === "test", "仅测试岗可明确全量重测");
  }
}
function prepareRequest({ t, job, role, db, queued: queued2, handoff }, request2) {
  const prior = queued2 ?? handoff;
  inheritRequest(request2, prior);
  requireTestOptions(t, request2, role, db);
  if (prior && nonempty(prior)) {
    for (const field of ["jointCheck", "sharedLogic"]) {
      if (Object.hasOwn(prior, field) || Object.hasOwn(request2, field)) {
        const required3 = Object.hasOwn(prior, field) ? prior[field] : false;
        ensure(inherit(request2, field, required3) === required3, "排队或接管不可改变派工类型");
      }
    }
  }
  prepare(t, request2, prior ?? {});
  const creating = request2.dataMode === "create";
  if (creating) {
    ensure(
      t.projectId && (request2.jointCheck === true || role === QA && t.stage === "test" && t.tester === role && t.build?.validation === "runtime") && !request2.parentRef && !request2.system && (!Object.hasOwn(request2, "environmentMode") || request2.environmentMode === "exclusive"),
      "dataMode=create 仅用于原岗联调或测试工程师独立运行验收，须独占环境。已有对象用 write 加实际 data 资源"
    );
    request2 = { ...request2, dataMode: "write", environmentMode: "exclusive" };
  }
  const resolved = { ...resume_fields(t, request2, role, job) };
  if (queued2) {
    for (const field of ["scope", "include"]) {
      if (Object.hasOwn(queued2, field)) {
        ensure(equal(inherit(resolved, field, queued2[field]), queued2[field]), "请沿用排队时的派工范围");
      }
    }
  }
  scope2(t, resolved, role);
  if (Object.hasOwn(resolved, "include")) {
    const allowed2 = new Set(DOCUMENTS);
    ensure(Array.isArray(resolved.include) && resolved.include.every((id) => allowed2.has(id)), "材料类型无效");
  }
  if (queued2) {
    for (const field of [
      "environmentMode",
      "dataMode",
      "buildTool",
      "chat",
      "replacementReason",
      "parentRef"
    ]) {
      if (Object.hasOwn(queued2, field)) inherit(resolved, field, queued2[field]);
    }
  }
  return { resolved, creating };
}
function routeRequest({ t, role, queued: queued2 }, request2) {
  if (t.coordinatorChat) {
    if (role === "Worker") {
      const parent = val(request2, "parentRef");
      const owner2 = Object.values(t.jobs).find((j) => j.chat && j.ref === parent);
      ensure(
        !Object.hasOwn(request2, "chat") && role !== assignment(t) && owner2,
        "辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位"
      );
      ensure(!nonempty(queued2) || queued2?.parentRef === parent, "排队期间不能更换主派工");
      limit_worker(request2, owner2);
    } else {
      ensure(!Object.hasOwn(request2, "parentRef"), "主责岗位须使用独立 Bot 聊天");
      inherit(request2, "chat", t.chats?.[role] ?? "new");
    }
  }
  if (request2.restartFor !== void 0) {
    const restartFor = request2.restartFor;
    ensure(
      typeof restartFor === "string" && restartFor.trim() === restartFor && !!restartFor,
      "须传原测试 job"
    );
    assign(t, { ...request2, restartFor });
  }
  if (role === OPS) {
    ensure(
      t.projectId && (["build", "fix", "diagnose"].includes(t.stage) || request2.restartFor) && !nonempty(t.verification) && (request2.environmentMode === "read" || request2.environmentMode === "exclusive") && !request2.accountPool && !request2.dataMode && !nonempty(request2.resources) && !request2.system && (!request2.buildTool || request2.environmentMode === "exclusive"),
      "实施岗仅本机环境，使用 environmentMode=exclusive 或 read，不分配代码、账户、远程或数据写入"
    );
  }
}
function resourceKeys({ t, job, role, db, queued: queued2, handoff }, request2, creating) {
  let resources;
  if (Object.hasOwn(request2, "resources")) {
    const requested = names(request2, "resources");
    resources = requested.map((id) => key2(id));
  } else {
    resources = queued2 ? [...queued2.resources] : ["slot:" + t.item + "/" + job];
  }
  const prior = queued2 ?? handoff;
  if (nonempty(prior)) {
    ensure(!creating || nonempty(prior?.testData), "接管或排队不能更换数据目标");
    if (nonempty(prior?.testData)) request2.testData = prior?.testData;
  }
  if (t.caseSource?.copyFrom && role === QA && t.stage === "test") {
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
function requireAvailable({ t, job, role }, pending4, active2) {
  ensure(
    !Object.entries(t.checkStop ?? {}).some(([id, stop]) => id === job || stop.role === role),
    "先核实上次派工结果，用 checked 记录恢复依据"
  );
  ensure(
    !active2.some((lease) => lease.item === t.item && lease.job.role === role),
    "本需求该角色已有派工，请核对或等待释放"
  );
  ensure(
    !Object.entries(pending4).some(([id, wait2]) => id !== job && wait2.role === role),
    "该角色正在排队，先核实原任务"
  );
}
function allocate2({ t, rows: rows2, db, job, role }, request2, resources, active2) {
  direct(db, resources);
  let selected2 = null;
  if (t.coordinatorChat) {
    const [granted, account] = request(
      db,
      rows2,
      t,
      request2,
      job,
      role,
      resources
    );
    if (!granted) return null;
    selected2 = account;
  } else if (Object.hasOwn(request2, "accountPool")) {
    val(request2, "note");
    ensure(!resources.some((id) => id.startsWith("account:")), "不能同时指定账号和账号池");
    const pool = val(request2, "accountPool", 350);
    const account = allocate(db, rows2, pool);
    if (!account || active2.length >= policy2(db).maxExecutors) {
      wait(t, job, pool, role, resources);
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
function register({ t, rows: rows2, db, job, role }, request2, resources, allocation) {
  clear_wait2(t, job);
  const plan3 = preview(t);
  const entry = {
    role,
    resources,
    ref: "",
    since: now(),
    instruction: val(request2, "note"),
    engine: engine(t, role, role === "Worker" ? config(db, "models") : {})
  };
  t.jobs[job] = entry;
  if (request2.restartFor) {
    entry.restartRef = t.jobs[request2.restartFor].ref;
    entry.restartFor = request2.restartFor;
  }
  if (role === "Worker" && t.coordinatorChat) entry.parentRef = val(request2, "parentRef");
  if (request2.jointCheck === true) {
    entry.smokeBaseline = current(t);
  } else if (ENGINEERS.has(role) && (t.stage === "build" || t.stage === "fix") && t.workspace?.mode === "write" && !nonempty(active(t))) {
    entry.development = true;
  }
  if (plan3.graph?.ready.includes(job)) entry.graphReady = true;
  const fields2 = PLACEMENT_FIELDS;
  for (const field of fields2) {
    if (Object.hasOwn(request2, field)) Object.assign(entry, { [field]: request2[field] });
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
      route2 = check_chat(t, role, route2, rows2, entry);
      ensure(t.chats?.[role] === route2, "未找到本需求的原聊天，请先核对路由");
    } else if (Object.hasOwn(t.chats ?? {}, role)) {
      entry.replacementReason = val(request2, "replacementReason");
    }
    entry.target = route2;
  }
  t.next = val(request2, "note");
}
function reserve(t, event2, rows2, db) {
  if (t.stage === "test" && event2.role === QA && required(t)) requireCoverage(t);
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
  const role = val(event2, "role");
  if (t.coordinatorChat) {
    ensure(SPECIALISTS.has(role) || role === "Worker", "仅向团队在用岗位派工，评审及裁决由本单负责人完成");
  }
  if (nonempty(t.verification) && ["build", "fix", "test"].includes(t.stage)) {
    ensure(
      role === assignment(t) && !nonempty(t.inlineProof) && t.stage !== "test",
      "单岗位任务复用原验收证据。范围扩大或需单独复验请先切回独立验收"
    );
  }
  ensure(!Object.hasOwn(event2, "testData"), "testData 由调度器分配，独立新建测试数据用 dataMode=create");
  const pending4 = waits(t);
  const queued2 = Object.hasOwn(pending4, job) ? pending4[job] : void 0;
  const handoff = t.handoffs && Object.hasOwn(t.handoffs, role) ? t.handoffs[role] : void 0;
  const reservation = { t, rows: rows2, db, job, role, queued: queued2, handoff };
  const { resolved, creating } = prepareRequest(reservation, event2);
  routeRequest(reservation, resolved);
  let resources = resourceKeys(reservation, resolved, creating);
  const active2 = rows2.flatMap((row) => Object.values(row.jobs).map((job2) => ({ item: row.item, job: job2 })));
  requireAvailable(reservation, pending4, active2);
  if (queued2) {
    if (!Object.hasOwn(resolved, "resources")) resources = [...queued2.resources];
    ensure(
      (queued2.pool ?? null) === (resolved.accountPool ?? null) && queued2.role === role && equal(new Set(queued2.resources), new Set(resources)),
      "原排队条件已变，先核实并撤销旧排队"
    );
  }
  const allocation = allocate2(reservation, resolved, resources, active2);
  if (allocation) register(reservation, resolved, resources, allocation);
  return null;
}

// scheduler/transition-receipt.ts
function checked(t, event2) {
  const key5 = val(event2, "job");
  const stops = t.checkStop;
  ensure(stops && Object.hasOwn(stops, key5), "缺少对应中断记录");
  const job = at(stops, key5);
  ensure(job.ref === val(event2, "ref"), "原派工引用不符");
  t.next = val(event2, "note");
  if (Object.hasOwn(event2, "recover")) recover(t, event2, key5, job);
  if (event2.completed === true) {
    ensure(!HOLD.has(t.stage), "暂停或阻塞期间不得补记交付，恢复后重新核验");
    if (nonempty(t.verification) && (t.stage === "build" || t.stage === "fix")) {
      inline_release(t, job, event2);
    }
    record5(t, job, event2);
    if (job.restartFor) complete(t, job, { completed: true, services: event2.services ?? {} });
    save_proof(t, job, true);
  }
  delete stops?.[key5];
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
    Object.keys(event2).every((key6) => escalationFields.has(key6)),
    "异常事件只登记关联标识和原因，不收原始输出"
  );
  const key5 = val(event2, "job");
  const job = t.jobs[key5];
  ensure(
    Object.hasOwn(t.jobs, key5) && nonempty(job) && !Object.hasOwn(job, "chat") && job.ref === val(event2, "ref") && val(event2, "run") === t.run && val(event2, "taskId") === job.taskId,
    "非本次在途 Worker 事件，先核实原 Run、任务和派工"
  );
  const stopReason = val(event2, "stopReason", 64);
  ensure(/^[a-zA-Z0-9_-]+$/.test(stopReason) && /[a-zA-Z0-9]/.test(stopReason), "无效的停止原因");
  job.attention = { event: at(event2, "event"), stopReason, at: now() };
  return null;
}
function attachChat(t, event2, rows2, job) {
  const chat = check_chat(t, job.role, val(event2, "chat"), rows2, job);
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
  t.usedChats = [.../* @__PURE__ */ new Set([...t.usedChats ?? [], chat])].sort();
}
function attach2(t, event2, rows2) {
  const key5 = val(event2, "job");
  ensure(Object.hasOwn(t.jobs, key5), "找不到该任务，核对旧回执");
  const job = t.jobs[key5];
  const ref = val(event2, "ref");
  ensure(
    !job.ref && !rows2.some((row) => Object.values(row.jobs).some((other) => other.ref === ref)),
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
  if (Object.hasOwn(event2, "chat") || Object.hasOwn(job, "target")) attachChat(t, event2, rows2, job);
  if (Object.hasOwn(event2, "taskId")) {
    ensure(!Object.hasOwn(job, "chat"), "定向 Bot 关联原消息，Worker 关联 Task");
    job.taskId = val(event2, "taskId");
  }
  t.attemptCount = (t.attemptCount ?? 0) + 1;
  job.ref = ref;
  job.progressAt = now();
  track_scope(t, job);
  attach(t, job);
  if (!job.previousRef) {
    const checkpoint = at(job, "checkpoint");
    checkpoint.at = now();
    checkpoint.done = "已派工，等待执行证据";
  }
  return null;
}
function requireStopped(t, event2, key5, job) {
  ensure(
    typeof job.ref === "string" && job.ref === event2.ref && event2.confirmed === true,
    "核对派工引用及实际停止证据"
  );
  if (job.chat) {
    const pending4 = waits(t);
    const groups = [t.jobs, pending4, t.checkStop ?? {}, t.handoffs ?? {}];
    ensure(
      !groups.some(
        (group) => Object.values(group).some((child) => child.parentRef === job.ref)
      ),
      "先核实并结束关联辅助任务，再释放岗位派工"
    );
  }
  assertFree(t, key5);
  if (job.restartFor) currentTarget(t, job);
}
function recordCompleted(t, event2, job) {
  const runtimeTest = t.build?.validation === "runtime" && t.stage === "test" && job.role === at(t, "tester");
  if (runtimeTest) ensure(validPair(job), "缺少本次运行验收的前后观测，未完成请如实停操");
  if (nonempty(t.verification) && (t.stage === "build" || t.stage === "fix")) {
    inline_release(t, job, event2);
  }
  if (job.receipt) {
    ensure(
      Object.entries(job.receipt).every(([key5, value]) => equal(get(event2, key5), value)),
      "必须沿用原测试岗已登记的逐项回执"
    );
  }
  if (t.stage === "test" && job.role === QA && required(t)) {
    ensure(valid(t) && nonempty(event2.results), "需已冻结用例和逐项 results，未执行用 UNTESTED");
  }
  record5(t, job, event2);
  if (job.restartFor) complete(t, job, { completed: true, services: event2.services ?? {} });
  if (runtimeTest && job.after) {
    t.runtimeProof = { ref: job.ref, observed: job.after, candidate: t.candidate };
  }
}
function release2(t, event2, db) {
  const key5 = val(event2, "job");
  ensure(Object.hasOwn(t.jobs, key5), "找不到该任务，核对旧回执");
  const job = t.jobs[key5];
  requireStopped(t, event2, key5, job);
  t.next = val(event2, "note");
  const completed = Object.hasOwn(event2, "completed") ? event2.completed : false;
  ensure(typeof completed === "boolean" && (!completed || job.ref), "交付必须有实际派工引用和布尔完成标记");
  if (completed) recordCompleted(t, event2, job);
  else record5(t, job, event2);
  release(db, t, job, event2);
  if (job.ref) {
    if (!completed && !(job.accountPool && event2.accountStatus === "online"))
      record_stop(t, key5, job);
    t.lastStep = {
      job: key5,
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
  if (completed && t.stage === "test" && job.role === QA && required(t)) {
    const report2 = at(t, "caseReport");
    report2.file = publish(db, t, true);
  }
  delete t.jobs[key5];
  return null;
}

// scheduler/transition-verdict.ts
function candidate3(t, event2) {
  ensure(t.stage === "build" || t.stage === "fix", "当前不能提交候选版本");
  if (t.stage === "fix" && nonempty(t.repair)) {
    ensure(t.repair?.fixRef, "缺少对应工程师的修复派工回执");
  }
  prepare2(t, event2);
  if (t.projectId && !nonempty(t.verification) && (event2.validation === void 0 || event2.validation === "runtime") && (nonempty(t.cases) || t.intakeId)) {
    requireCoverage(t);
  }
  candidate(t, event2);
  const id = val(event2, "candidate");
  ensure(!t.history?.includes(id), "使用新的唯一构建标识");
  const history = t.history ??= [];
  history.push(id);
  delete t.assessment;
  reasons(t, event2);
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
  if (!nonempty(t.verification) && required(t)) {
    ensure(valid(t) && t.caseReport?.file, "缺少测试设计或结果文档");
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
  t.stage = "done";
  t.owner = "研发总负责人";
  t.next = "已验收";
  return null;
}
function block2(t, event2) {
  if (t.mode === "report" && required(t) && t.testRef && equal(new Set(Object.keys(t.caseReport?.results ?? {})), new Set(Object.keys(at(t, "cases")))) && Object.values(gaps(t)).includes("BLOCKED")) {
    return blocked_report(t);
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
  const failed = names(event2, "failed");
  ensure(
    failed.every((ac) => t.criteria.includes(ac)),
    "未定义的失败项"
  );
  if (t.verification?.kind === "design") {
    event2 = { owner: "架构师", ...event2 };
  } else if (t.mode === "report") {
    t.stage = "done";
    t.owner = "研发总负责人";
    t.next = "仅报告完成，产品未通过";
    t.reportedFailures = failed;
    return null;
  }
  t.repair = {
    tester: assignment(t),
    failed,
    baseline: t.candidate,
    defects: track(t, event2, failed)
  };
  if (t.verification?.kind === "runtime-edit" && event2.cause) event2 = { owner: QA, ...event2 };
  if (t.rounds >= 3) {
    t.stage = "decision";
    t.previous = "escalate";
    t.owner = "研发总负责人";
    t.next = "三轮返工已用完，待用户决策";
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
  if (result3 === "PASS") requirePassEvidence(t);
  assess(t, event2);
  if (result3 === "PASS") return pass(t, event2);
  if (result3 === "BLOCKED") return block2(t, event2);
  return fail(t, event2);
}

// scheduler/transition-stage.ts
function reopen2(t, event2) {
  ensure(event2.workType !== "maintenance", "Git 维护用独立关联单，无需重开研发任务");
  ensure(!nonempty(t.jobs) && !nonempty(t.checkStop) && !nonempty(waits(t)), "有在途或未核实的结果，先核对");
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
  reset2(t, event2);
  delete t.reportedFailures;
  delete t.reportGaps;
  delete t.externalClosure;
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
  const previous = pop(t, "previous");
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
  ensure(!Object.hasOwn(event2, "copyFrom") || Object.hasOwn(event2, "fromItem"), "复制来源须关联原测试事项");
  if (Object.hasOwn(event2, "fromItem")) {
    const prior = selected(db, t, event2);
    ensure(
      Object.entries(prior.cases).every(([id, value]) => equal(event2.cases?.[id], value)),
      "原定义已变化，重新确认本次范围"
    );
    t.caseSource = prior.source;
  }
  plan(t, event2);
  if (t.projectId && (event2.verification ?? "independent") === "independent" && event2.integration !== "source" && nonempty(t.cases)) {
    requireCoverage(t);
  }
  if (event2.risk === "high" || event2.exposure === "high") {
    const strategy = t.strategy ??= {};
    strategy.exposure = "high";
  }
  const independent2 = !Object.hasOwn(event2, "verification") || event2.verification === "independent";
  if (t.independentRequired) ensure(independent2, "本单已明确独立核验");
  if (t.strategy?.exposure === "high") ensure(independent2, "高风险保留独立验收");
  plan_check(t, event2);
  configure(t, event2);
  t.next = val(event2, "note");
  t.stage = "build";
  return null;
}
function independent(t, event2) {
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
  ensure(event2.reviewed === true && t.testRef && t.evidence, "负责人须核对本轮失败回执与证据，再记录裁决依据");
  const repair = at(t, "repair");
  const owner2 = engineer(event2, t);
  repair.owner = owner2;
  if (nonempty(t.verification) && t.verification?.role !== owner2) delete t.verification;
  const plan3 = val(event2, "note");
  const failed = repair.failed;
  ensure(
    !t.rulings?.some((r) => r.plan === plan3 && equal(new Set(r.failed), new Set(failed))),
    "同一失败项需调整处理方案"
  );
  const rulings = t.rulings ??= [];
  rulings.push({ plan: plan3, failed });
  retry(t);
  delete t.extraRepair;
  repair.ruling = { note: plan3, testRef: at(t, "testRef") };
  t.stage = "fix";
  t.rounds++;
  t.owner = owner2;
  t.next = plan3;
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
  ensure(!HOLD.has(t.stage) || t.stage === "decision" && event2.op === "revise", "请先核实恢复条件");
  ensure(!nonempty(t.handoffs) || event2.op === "revise", "有未接手的任务，先核实原派工");
  ensure(!nonempty(t.recoveryLimit) || event2.op === "revise", "接管次数已达上限，请转 decision");
  ensure(
    !nonempty(t.checkStop) || event2.op === "verdict" && event2.result === "BLOCKED",
    "先核实中断现场并逐项 checked"
  );
  ensure(!nonempty(waits(t)) || event2.op === "revise", "仍有资源排队项，先核实处理");
  switch (event2.op) {
    case "reassign":
      return reassign(t, event2);
    case "revise":
      return revise(t, event2);
    case "plan":
      ensure(t.stage === "queued", "已受理");
      plan(t, event2);
      t.next = val(event2, "note");
      t.stage = "plan";
      return null;
    case "build":
      return build(t, event2, db);
    case "independent":
      return independent(t, event2);
    case "candidate":
      return candidate3(t, event2);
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
function apply2(task, event2, rows2, db) {
  at(event2, "op");
  at(task, "stage");
  at(task, "jobs");
  switch (event2.op) {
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
      return apply(db, task, event2, rows2);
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
    case "append":
      return append_small(task, event2);
    case "priority":
      task.priority = val(event2, "priority");
      return null;
    case "bind": {
      const run2 = val(event2, "run");
      ensure(!task.run || task.run === run2, "已有 Run");
      ensure(!rows2.some((row) => row.item !== task.item && row.run === run2), "Run 已绑定其他事项");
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
      depend(task, event2, rows2);
      return null;
    case "reserve":
      return reserve(task, event2, rows2, db);
    case "escalation":
      return escalation(task, event2);
    case "attach":
      return attach2(task, event2, rows2);
    case "release":
      return release2(task, event2, db);
    case "note":
      task.next = val(event2, "note");
      if (Object.hasOwn(event2, "owner")) task.owner = val(event2, "owner");
      return null;
    case "revise":
      if (task.nextBatch?.length) {
        const pending4 = new Set(task.nextBatch);
        const criteria = names(event2, "criteria");
        ensure(!criteria.some((id) => pending4.has(id)), "不得把已排入下一批的项重复计入本批");
      }
  }
  ensure(!nonempty(task.jobs), "仍有在途执行，请核实停止并释放后再切换阶段");
  return advance(task, event2, db);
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
function assignProp(target3, prop, value) {
  Object.defineProperty(target3, prop, {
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
function clone2(inst, def, params) {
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
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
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
function codePointLength(str2) {
  const units = str2.length;
  if (!highSurrogate.test(str2))
    return units;
  let count3 = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str2.charCodeAt(i) & 64512) === 55296 && (str2.charCodeAt(i + 1) & 64512) === 56320) {
      count3--;
      i++;
    }
  }
  return count3;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function members(proto, table2) {
  for (const key5 in table2) {
    const desc = Object.getOwnPropertyDescriptor(table2, key5);
    if (desc.get)
      Object.defineProperty(proto, key5, { ...desc, enumerable: false });
    else
      defineBound(proto, key5, desc.value);
  }
}
function own(inst, key5, value, enumerable = true) {
  Object.defineProperty(inst, key5, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key5, value) {
  return own(inst, key5, value, false);
}
function defineBound(proto, key5, fn) {
  Object.defineProperty(proto, key5, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key5, fn.bind(this));
    },
    set(value) {
      own(this, key5, value);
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
function defineLazyInternal(inst, key5, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key5 in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key5, {
    configurable: true,
    get() {
      Object.defineProperty(this, key5, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key5];
        else
          Object.defineProperty(this, key5, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key5];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key5, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key5, make, enumerable) {
  const proto = claim2(inst, key5);
  if (!proto)
    return;
  Object.defineProperty(proto, key5, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key5, desc);
      desc.value = make(this);
      Object.defineProperty(this, key5, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key5, { configurable: true, writable: true, enumerable, value });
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
      const target3 = up ?? own2;
      if (!initialized.has(target3)) {
        initialized.add(target3);
        members(target3, protoMembers);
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
var _whenHasLength = (payload) => {
  const val2 = payload.value;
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
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin2,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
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
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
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
          payload.issues.push({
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
          payload.issues.push({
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
      payload.issues.push({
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
      payload.issues.push({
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
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin2 = getLengthableOrigin(input);
    payload.issues.push({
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
    const runChecks = (payload, checks2, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result3 = inst._zod.parse(payload, ctx);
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
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_2) {
      }
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
function handlePropertyResult(result3, final, key5, input, optin, optout) {
  const isPresent = key5 in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result3.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key5, result3.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result3.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key5]
      });
    }
    return;
  }
  if (result3.value === void 0) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key5] = void 0;
    }
  } else {
    final.value[key5] = result3.value;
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
function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key5 in input) {
    if (abortEarly && payload.issues.length !== seen) {
      if (aborted(payload, seen))
        break;
      seen = payload.issues.length;
    }
    if (keySet.has(key5))
      continue;
    if (key5 === "__proto__") {
      if (t === "never")
        unrecognized.push(key5);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key5);
      continue;
    }
    const r = _catchall.run({ value: input[key5], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload, key5, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key5, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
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
    for (const key5 in shape) {
      const field = shape[key5]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key5)) {
          assignProp(propValues, key5, /* @__PURE__ */ new Set());
        }
        for (const v of field.values)
          propValues[key5].add(v);
        if (field.optin !== void 0)
          propValues[key5].add(void 0);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload.issues.length;
    for (const key5 of value.allKeys) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (key5 === "__proto__")
        continue;
      const el = shape[key5];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key5], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key5, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key5, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
  };
});
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values3 = def.keyType._zod.values;
    if (values3 && !def.partial) {
      payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
      const recordKeys = /* @__PURE__ */ new Set();
      for (const key5 of values3) {
        if (typeof key5 === "string" || typeof key5 === "number" || typeof key5 === "symbol") {
          recordKeys.add(typeof key5 === "number" ? key5.toString() : key5);
          if (key5 === "__proto__")
            continue;
          const keyResult = def.keyType._zod.run({ value: key5, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config2())),
              input: key5,
              path: [key5],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          if (outKey === "__proto__")
            continue;
          const result3 = def.valueType._zod.run({ value: input[key5], issues: [] }, ctx);
          if (result3 instanceof Promise) {
            proms.push(result3.then((result4) => {
              if (result4.issues.length) {
                payload.issues.push(...prefixIssues(key5, result4.issues));
              }
              payload.value[outKey] = result4.value;
            }));
          } else {
            if (result3.issues.length) {
              payload.issues.push(...prefixIssues(key5, result3.issues));
            }
            payload.value[outKey] = result3.value;
          }
        }
      }
      let unrecognized;
      for (const key5 in input) {
        if (!recordKeys.has(key5)) {
          if (def.mode === "loose") {
            if (key5 === "__proto__")
              continue;
            payload.value[key5] = input[key5];
          } else {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key5);
          }
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    } else {
      payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
      let unrecognized;
      for (const key5 of Reflect.ownKeys(input)) {
        if (key5 === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key5))
          continue;
        let keyResult = def.keyType._zod.run({ value: key5, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key5 === "string" && number.test(key5) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key5), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key5] = input[key5];
          } else if (values3) {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key5);
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config2())),
              input: key5,
              path: [key5],
              inst
            });
          }
          continue;
        }
        const outKey = keyResult.value;
        if (outKey === "__proto__")
          continue;
        const result3 = def.valueType._zod.run({ value: input[key5], issues: [] }, ctx);
        if (result3 instanceof Promise) {
          proms.push(result3.then((result4) => {
            if (result4.issues.length) {
              payload.issues.push(...prefixIssues(key5, result4.issues));
            }
            payload.value[outKey] = result4.value;
          }));
        } else {
          if (result3.issues.length) {
            payload.issues.push(...prefixIssues(key5, result3.issues));
          }
          payload.value[outKey] = result3.value;
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values3 = new Set(def.values);
  inst._zod.values = values3;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values3.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
function handleOptionalResult(payload, result3) {
  payload.value = result3.issues.length ? void 0 : result3.value;
  return payload;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values3 = zod.def.innerType._zod.values;
    return values3 ? /* @__PURE__ */ new Set([...values3, void 0]) : void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern2 = zod.def.innerType._zod.pattern;
    return pattern2 ? new RegExp(`^(${cleanRegex(pattern2.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === void 0) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result3 = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result3 instanceof Promise)
        return result3.then((result4) => handleOptionalResult(payload, result4));
      return handleOptionalResult(payload, result3);
    }
    return def.innerType._zod.run(payload, ctx);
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
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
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
    return clone2(this, _def, params);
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
var ZodMiniObject = /* @__PURE__ */ $constructor("ZodMiniObject", (inst, def) => {
  $ZodObject.init(inst, def);
  ZodMiniType.init(inst, def);
  installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
});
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
function record7(keyType, valueType, params) {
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

// scheduler/inputs.ts
var text = string2().check(_minLength(1));
var bool2 = optional(boolean2());
var count2 = optional(literal([1, 2]));
var fields = { jointCheck: bool2, fullRetest: bool2, sharedLogic: bool2, accountCount: count2 };
var outcome = literal(["PASS", "FAIL", "BLOCKED"]);
var actions = {
  "resume-notice": looseObject({ action: literal("resume-notice"), job: text, ref: text }),
  dispatch: looseObject({ action: literal("dispatch"), role: text, ...fields }),
  review: looseObject({
    action: literal("review"),
    job: text,
    ref: text,
    confirmed: boolean2(),
    completed: boolean2()
  }),
  decide: looseObject({
    action: literal("decide"),
    result: outcome,
    candidate: text,
    reviewed: boolean2()
  }),
  approve: looseObject({ action: literal("approve"), step: text, artifact: text })
};
var action = looseObject({ action: text, rev: optional(int2()) });
var common = { item: int2().check(_positive()), event: text };
var event = looseObject({ ...common, op: text });
var events = {
  reserve: looseObject({ ...common, op: literal("reserve"), role: text, job: text, ...fields }),
  verdict: looseObject({ ...common, op: literal("verdict"), candidate: text, result: outcome }),
  release: looseObject({
    ...common,
    op: literal("release"),
    job: text,
    ref: string2(),
    confirmed: boolean2(),
    completed: bool2
  })
};
var result2 = looseObject({
  status: literal(["PASS", "FAIL", "BLOCKED", "UNTESTED"]),
  via: text,
  actual: text,
  evidence: text
});
var test = looseObject({
  results: record7(text, result2),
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

// scheduler/rd.ts
var ROOT = at(Path(entryFile).resolve().parents, 1);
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
var QA = "测试工程师";
var SPECIALISTS = union(
  ENGINEERS,
  /* @__PURE__ */ new Set([QA, OPS, "需求分析师", "架构师", "文档工程师"])
);
var need = ensure;
function val(x, k, n = 200) {
  let v;
  if (k === "note" && n === 200) {
    n = 1e3;
  }
  v = get(x, k);
  need(
    isKind(v, "str") && 0 < len(strip(v)) && within(len(strip(v)), n),
    str(k) + " 必填，最多 " + str(n) + " 字"
  );
  return strip(v);
}
function names(x, k) {
  let entries3, out;
  entries3 = get(x, k);
  need(
    isKind(entries3, "list") && nonempty(entries3) && all(
      (function* () {
        for (const a of items(entries3)) {
          yield chain(
            () => isKind(a, "str"),
            () => strip(a)
          );
        }
      })()
    ),
    str(k) + " 需要非空字符串数组"
  );
  out = Array.from(
    (function* () {
      for (const a of items(entries3)) {
        yield strip(a);
      }
    })()
  );
  need(equal(len(set(out)), len(out)), str(k) + " 存在重复项");
  return out;
}
function now() {
  return dt.datetime.now(dt.timezone.utc).isoformat({ timespec: "seconds" });
}
function dump(x) {
  return json.dumps(x, { ensure_ascii: false, sort_keys: true });
}
function key2(k) {
  let host, kind2, part2, path2, port, s;
  s = casefold(rstrip(replace(strip(k), "\\", "/"), "/"));
  need(
    has(s, ":") && !has(split(s, "/"), "..") && nonempty(strip(at(split(s, ":", 1), 1))),
    "资源须含类型和稳定标识"
  );
  if (nonempty(startswith(s, ["service:", "service-read:"]))) {
    ;
    [kind2, part2] = split(s, ":", 1);
    [host, , port] = partition(part2, "/");
    if (has(["localhost", "127.0.0.1", "[::1]", "::1"], host)) {
      s = plus(kind2 + ":localhost/", port);
    }
  }
  if (nonempty(startswith(s, "account:"))) {
    need(
      len(split(s.slice(8), "/")) === 2 && all(
        (function* () {
          for (const z of items(split(s.slice(8), "/"))) {
            yield strip(z);
          }
        })()
      ),
      "请使用认证域和稳定账号代号"
    );
  }
  if (nonempty(startswith(s, "file:"))) {
    path2 = Path(s.slice(5));
    need(nonempty(path2.is_absolute()), "file 资源请用实际绝对路径，不能用相对名称或临时别名");
    s = "file:" + casefold(rstrip(path2.resolve().as_posix(), "/"));
  }
  return s;
}
function check_chat(t, role, chat, allrows, current2) {
  chat = str(UUID(removeprefix(chat, "orca_session_id:")));
  need(
    !any(
      (function* () {
        for (const o of items(allrows)) {
          yield has([get(o, "coordinatorChat"), get(o, "parentChat"), get(o, "entryChat")], chat);
        }
      })()
    ),
    "负责人聊天不能用作专业执行聊天"
  );
  need(
    !any(
      (function* () {
        for (const o of items(allrows)) {
          if (!!equal(at(o, "item"), at(t, "item"))) continue;
          yield has(get(o, "usedChats", []), chat);
        }
      })()
    ),
    "其他需求已使用此聊天，核实收件人，禁止继续派发"
  );
  need(
    !any(
      (function* () {
        for (const o of items(allrows)) {
          for (const j of items(values2(at(o, "jobs")))) {
            if (!(j !== current2)) continue;
            yield first(
              () => equal(get(j, "chat"), chat),
              () => equal(get(j, "target"), chat)
            );
          }
        }
      })()
    ),
    "此聊天仍有在途派工"
  );
  need(
    !any(
      (function* () {
        for (const [k, v] of items(entries2(get(t, "chats", {})))) {
          yield chain(
            () => !equal(k, role),
            () => equal(v, chat)
          );
        }
      })()
    ),
    "不同角色不能共用聊天"
  );
  return chat;
}
function card(t) {
  let label, people, phase, state, status3;
  state = at(t, "stage");
  status3 = get(
    {
      queued: "planned",
      paused: "planned",
      blocked: "waiting",
      decision: "needs-you",
      done: "done",
      canceled: "canceled"
    },
    state,
    "in-progress"
  );
  people = first(
    () => join2(
      "、",
      (function* () {
        for (const j of items(values2(at(t, "jobs")))) {
          yield at(j, "role");
        }
      })()
    ),
    () => at(t, "owner")
  );
  phase = state === "done" && nonempty(get(t, "reportedFailures")) ? "报告完成，产品未通过" : at(PHASES, state);
  if (nonempty(active(t)) && state === "plan") {
    phase = "本地 Git 维护";
  }
  if (nonempty(get(t, "externalClosure"))) {
    phase = "原生结束 · 未判通过";
  }
  if (nonempty(get(t, "smallBatch"))) {
    phase = phase + (" · 本批 " + str(len(at(t, "criteria"))) + " 项 · 后续 " + str(len(get(t, "nextBatch", []))) + " 项");
  }
  if (has(["build", "fix", "test", "done"], state) && !nonempty(get(t, "externalClosure"))) {
    phase = plus(phase, " · " + get(get(t, "verification", {}), "label", "独立测试"));
  }
  if ((nonempty(waits(t)) || nonempty(get(t, "workspaceWait"))) && !nonempty(at(t, "jobs")) && !has(HOLD, state)) {
    status3 = "waiting";
  }
  label = str(at(t, "priority")) + " · " + str(phase) + " · " + str(people) + " · 需求 v" + str(at(t, "version")) + " · 返工 " + str(at(t, "rounds"));
  return {
    status: status3,
    summary: label,
    title: at(t, "title"),
    next: at(t, "next"),
    item: at(t, "item")
  };
}
function fresh2(x, ts) {
  let criteria, mode, reason;
  criteria = names(x, "criteria");
  mode = get(x, "mode", "delivery");
  need(has(/* @__PURE__ */ new Set(["delivery", "report"]), mode), "mode 为 delivery 或 report");
  reason = mode === "report" ? val(x, "scopeReason") : "";
  return {
    item: at(x, "item"),
    title: val(x, "title", 120),
    project: val(x, "project"),
    priority: get(x, "priority", "P2"),
    mode,
    scopeReason: reason,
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
    synced: 0
  };
}
function assignment(t) {
  let r, step;
  step = at(t, "stage");
  r = get(t, "repair", {});
  if (step === "test") {
    return get(t, "tester", get(r, "tester", "测试工程师"));
  }
  if (step === "fix") {
    return get(r, "owner");
  }
  if (step === "diagnose") {
    return "架构师";
  }
  if (step === "build") {
    return get(get(t, "verification", {}), "role");
  }
  return null;
}
function next_step(t) {
  let attention, check4, h, name, proof2, r, review2, role, step;
  step = at(t, "stage");
  r = get(t, "repair", {});
  role = assignment(t);
  if (nonempty(get(t, "checkStop")) && !has(union(HOLD, CLOSED), step)) {
    return { awaiting: "check-stop" };
  }
  if (nonempty(pending_tree(t))) {
    return { nextAction: "cleanup" };
  }
  if (!has(CLOSED, step)) {
    review2 = intent(t);
    if (nonempty(review2)) {
      return review2;
    }
  }
  if (has(union(HOLD, CLOSED), step)) {
    return {};
  }
  if (nonempty(get(t, "workspaceWait"))) {
    return { awaiting: "workspace" };
  }
  attention = Array.from(
    (function* () {
      for (const [k, j] of items(entries2(at(t, "jobs")))) {
        if (!nonempty(get(j, "attention"))) continue;
        yield k;
      }
    })()
  );
  if (nonempty(attention)) {
    return { awaiting: "inspect-worker", inspect: attention };
  }
  if (nonempty(get(t, "recoveryLimit"))) {
    return { awaiting: "decision" };
  }
  if (nonempty(busy(t))) {
    return {
      awaiting: nonempty(get(t, "opsRunning")) ? "ops-result" : "ops-take",
      request: at(busy(t), "request")
    };
  }
  if (step === "escalate") {
    return { awaiting: "ruling" };
  }
  for ([name, h] of items(entries2(get(t, "handoffs", {})))) {
    if (!has(waits(t), at(h, "job")) && !any(
      (function* () {
        for (const j of items(values2(at(t, "jobs")))) {
          yield equal(at(j, "role"), name);
        }
      })()
    )) {
      return { dispatch: { ...h, step: "recover" } };
    }
  }
  if (nonempty(at(t, "jobs")) || nonempty(waits(t))) {
    return {};
  }
  check4 = suggest(t);
  if (nonempty(check4)) {
    return { devCheck: check4 };
  }
  if (!nonempty(role)) {
    return {};
  }
  if (has(["build", "fix"], step) && nonempty(unfinished(t))) {
    return {
      dispatch: {
        role,
        chat: get(get(t, "chats", {}), role, "new"),
        failed: unfinished(t),
        step
      }
    };
  }
  proof2 = step === "test" ? get(t, "testRef") : step === "build" ? get(t, "inlineProof") : get(r, step + "Ref");
  if (nonempty(proof2)) {
    return {
      awaiting: at({ test: "verdict", fix: "candidate", diagnose: "route", build: "candidate" }, step)
    };
  }
  return {
    dispatch: {
      role,
      chat: get(get(t, "chats", {}), role, "new"),
      failed: get(r, "failed", []),
      step
    }
  };
}
function save_proof(t, job, completed) {
  let stage, target3;
  if (nonempty(get(job, "jointCheck")) || nonempty(get(job, "parentRef")) || !equal(at(job, "role"), assignment(t)) || at(t, "stage") === "build") {
    return null;
  }
  stage = at(t, "stage");
  target3 = stage === "test" ? t : at(t, "repair");
  pop(target3, stage + "Ref", null);
  if (nonempty(completed)) {
    target3[stage + "Ref"] = at(job, "ref");
  }
  return null;
}
function reset_check(t) {
  let k;
  for (k of ["verification", "inlineProof", "testRef", "runtimeProof", "tester"]) {
    pop(t, k, null);
  }
  return null;
}
function engineer(x, t) {
  let role;
  role = val(x, "owner");
  if (get(get(t, "verification", {}), "kind") === "design") {
    need(role === "架构师", "文档修订由原架构师处理");
  } else if (get(get(t, "verification", {}), "kind") === "runtime-edit") {
    need(equal(role, QA), "网页配置仅由原测试岗位在授权范围内调整");
  } else {
    need(has(ENGINEERS, role), "主修人使用前端或后端岗位，全栈由其中一人兼任");
  }
  return role;
}
function route_failure(t, x) {
  let cause, owner2, r;
  r = at(t, "repair");
  cause = val(x, "cause");
  owner2 = engineer(x, t);
  if (nonempty(get(t, "verification")) && !equal(at(at(t, "verification"), "role"), owner2)) {
    pop(t, "verification");
  }
  update(r, { owner: owner2, cause });
  at(t, "causes")[cause] = get(at(t, "causes"), cause, 0) + 1;
  if (at(t, "rounds") >= 3) {
    update(t, {
      stage: "decision",
      previous: "escalate",
      owner: "研发总负责人",
      next: "返工次数耗尽，等待用户决策"
    });
  } else if (at(at(t, "causes"), cause) >= 2 || any(
    (function* () {
      for (const k of items(get(r, "defects", []))) {
        yield at(at(at(t, "defects"), k), "failures") >= 2;
      }
    })()
  )) {
    update(t, { stage: "escalate", owner: "研发总负责人", next: "本单负责人核对失败证据并裁决" });
  } else {
    retry(t);
    update(t, { stage: "fix", rounds: at(t, "rounds") + 1, owner: owner2, next: val(x, "note") });
  }
  return null;
}
function waits(t) {
  return { ...get(t, "slotWait", {}), ...get(t, "accountWait", {}) };
}
function clear_wait2(t, job) {
  clear_wait(t, job);
  pop(get(t, "slotWait", {}), job, null);
  if (!nonempty(get(t, "slotWait"))) {
    pop(t, "slotWait", null);
  }
  return null;
}
function available(db, data) {
  return available2(db, data);
}
function append_small(t, x) {
  let added, early, prior, safe3;
  need(
    nonempty(get(t, "smallBatch")) && equal(get(t, "projectId"), get(x, "projectId")) && at(t, "mode") === "delivery" && get(x, "risk") === "low" && get(x, "exposure") !== "high" && !nonempty(get(x, "independentRequired")) && !has(union(HOLD, CLOSED), at(t, "stage")) && !nonempty(get(t, "checkStop")) && !nonempty(get(t, "recoveryLimit")),
    "仅允许同项目、同授权、同验收边界的小项加入活动批次"
  );
  added = names(x, "criteria");
  prior = new Set(
    (function* () {
      for (const b of items(get(t, "batches", []))) {
        for (const a of items(at(b, "criteria"))) {
          yield a;
        }
      }
    })()
  );
  need(
    !nonempty(
      intersect(
        set(added),
        union(union(prior, set(at(t, "criteria"))), set(get(t, "nextBatch", [])))
      )
    ),
    "小项重复，请沿用原编号"
  );
  early = chain(
    () => has(["queued", "plan"], at(t, "stage")),
    () => !nonempty(at(t, "jobs")),
    () => !nonempty(waits(t))
  );
  safe3 = chain(
    () => at(t, "stage") === "build",
    () => get(x, "compatible") === true,
    () => !nonempty(get(t, "verification")),
    () => !nonempty(get(t, "candidate")),
    () => !nonempty(get(t, "handoffs")),
    () => !nonempty(get(t, "batchExtended")),
    () => !nonempty(get(t, "smoke")),
    () => !any(
      (function* () {
        for (const j of items(values2(at(t, "jobs")))) {
          yield first(
            () => get(j, "jointCheck"),
            () => get(j, "before"),
            () => get(j, "after")
          );
        }
      })()
    ),
    () => !nonempty(get(t, "rounds")),
    () => equal(
      get(get(t, "workspace", {}), "head"),
      get(t, "batchBase", get(get(t, "workspace", {}), "base"))
    )
  );
  if ((nonempty(early) || nonempty(safe3)) && !nonempty(get(t, "nextBatch")) && !nonempty(get(x, "defer"))) {
    extend(at(t, "criteria"), added);
    extend2(t, x, false);
    if (!nonempty(early)) {
      t["batchExtended"] = true;
    }
  } else {
    extend(setdefault(t, "nextBatch", []), added);
    extend2(t, x, true);
  }
  val(x, "note");
  return null;
}
function advance_batch(t) {
  let k;
  if (!nonempty(get(t, "smallBatch")) || at(t, "stage") !== "done") {
    return null;
  }
  setdefault(t, "batches", []).push(
    record(
      (function* () {
        for (const k2 of [
          "version",
          "criteria",
          "candidate",
          "testRef",
          "evidence",
          "build",
          "verification",
          "runtimeProof",
          "assessment",
          "checks",
          "touches"
        ]) {
          if (!has(t, k2)) continue;
          yield [k2, at(t, k2)];
        }
      })()
    )
  );
  if (!nonempty(get(t, "nextBatch"))) {
    return null;
  }
  reset_check(t);
  for (k of ["build", "batchExtended", "lastStep", "waitingGrant"]) {
    pop(t, k, null);
  }
  if (nonempty(get(t, "workspace"))) {
    t["batchBase"] = at(at(t, "workspace"), "head");
  }
  reset2(t, {}, true);
  update(t, {
    criteria: pop(t, "nextBatch"),
    stage: "plan",
    version: at(t, "version") + 1,
    rounds: 0,
    causes: {},
    candidate: "",
    evidence: "",
    next: "上一批已通过，在本卡继续下一批计划"
  });
  return null;
}
function rows(db) {
  return sorted(
    [
      (function* () {
        for (const r of items(db.execute("SELECT data FROM tickets"))) {
          yield json.loads(at(r, 0));
        }
      })()
    ],
    { key: (t) => [at(t, "priority"), at(t, "created"), at(t, "item")] }
  );
}
function register_route(t, x, data) {
  let chat, k, parent, ref;
  chat = str(UUID(val(x, "coordinatorChat")));
  need(
    !any(
      (function* () {
        for (const o of items(data)) {
          yield first(
            () => equal(get(o, "coordinatorChat"), chat),
            () => has(get(o, "usedChats", []), chat)
          );
        }
      })()
    ),
    "协调聊天已用于其他需求或专业派工"
  );
  t["coordinatorChat"] = chat;
  if (has(x, "parentChat") || has(x, "requestRef")) {
    parent = str(UUID(val(x, "parentChat")));
    ref = val(x, "requestRef");
    need(
      !equal(parent, chat) && !any(
        (function* () {
          for (const o of items(data)) {
            yield has(get(o, "usedChats", []), parent);
          }
        })()
      ),
      "无效入口聊天"
    );
    need(
      !any(
        (function* () {
          for (const o of items(data)) {
            yield equal(get(o, "requestRef"), ref);
          }
        })()
      ),
      "原消息已有归属，不可重复受理"
    );
    update(t, { parentChat: parent, requestRef: ref });
  }
  if (has(x, "intakeId")) {
    k = val(x, "intakeId");
    need(
      !any(
        (function* () {
          for (const o of items(data)) {
            yield equal(get(o, "intakeId"), k);
          }
        })()
      ),
      "受理号已经关联其他事项"
    );
    t["intakeId"] = k;
  }
  return null;
}
function mutate(db, x, actor = null, observed_ref = null) {
  let actual, before, changes_queue, current2, data, item, j, job, observed, old, op, p, previous, ready2, rec, record8, ref, resubmit, result3, saved, signal2, t, token, tracked, ts, v, w;
  need(isKind(x, "dict"), "只接受单个事件对象");
  need(
    all(
      (function* () {
        for (const k of items(x)) {
          yield chain(
            () => isKind(k, "str"),
            () => !has(
              /* @__PURE__ */ new Set([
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
              ]),
              casefold(k)
            )
          );
        }
      })()
    ),
    "事件禁止携带登录资料"
  );
  token = val(x, "event");
  op = val(x, "op");
  item = get(x, "item");
  need(isKind(item, "int") && item > 0, "item 必须是本机正整数事项编号");
  old = db.execute("SELECT data FROM events WHERE token=?", [token]).fetchone();
  if (nonempty(old)) {
    previous = json.loads(at(old, 0));
    if (op === "escalation" && equal(get(previous, "op"), op)) {
      previous["rev"] = get(x, "rev");
    }
    need(equal(previous, x), "事件号已被另一条操作使用");
    return { duplicate: true, item };
  }
  data = rows(db);
  t = next(
    (function* () {
      for (const r of items(data)) {
        if (!equal(at(r, "item"), item)) continue;
        yield r;
      }
    })(),
    null
  );
  ts = now();
  changes_queue = !has(/* @__PURE__ */ new Set(["checkpoint", "sync", "attach", "note", "observe"]), op);
  before = nonempty(changes_queue) ? available(db, data) : [];
  if (op === "new") {
    need(!nonempty(t), "已登记，禁止重复建单");
    t = fresh2(x, ts);
    begin(t, x);
    bindWorkflow(new Store(db.db), t);
    if (nonempty(
      intersect(set(x), /* @__PURE__ */ new Set(["coordinatorChat", "requestRef", "parentChat", "intakeId"]))
    )) {
      register_route(t, x, data);
    }
    assign2(db, t, x, data);
    if (nonempty(active(t))) {
      need(
        nonempty(get(t, "projectId")) && nonempty(get(t, "coordinatorChat")),
        "维护需绑定项目和负责人"
      );
    }
    link(db, t, x);
    if (nonempty(get(t, "projectId")) || has(x, "size")) {
      t["review"] = policy(x);
    }
    if (nonempty(get(x, "smallBatch"))) {
      need(
        at(x, "smallBatch") === true && nonempty(get(t, "projectId")) && nonempty(get(t, "coordinatorChat")) && at(t, "mode") === "delivery",
        "小项需绑定项目、负责人及交付范围"
      );
      t["smallBatch"] = true;
    }
  } else {
    need(
      nonempty(t) && equal(at(t, "rev"), get(x, "rev")) && equal(at(t, "version"), get(x, "version")),
      "事项不存在或已变更，先重读 show，再判断回执归属"
    );
  }
  if (has(OPS2, op)) {
    need(
      nonempty(get(t, "coordinatorChat")) && equal(actor, at(t, "coordinatorChat")),
      "只有本单负责人能处理更新"
    );
  }
  if (has(x, "deliverySummary")) {
    extra(x);
  }
  if (op === "reserve" && get(t, "stage") === "test" && equal(get(x, "role"), QA) && nonempty(required(t))) {
    requireCoverage(t);
  }
  if (op === "reserve") {
    need(!has(x, "receipt"), "测试结果由原岗在实测后登记");
    need(!has(/* @__PURE__ */ new Set(["独立评审员", "技术裁决专家"]), get(x, "role")), "评审和裁决由本单负责人完成");
  }
  if (op === "commit") {
    j = get(at(t, "jobs"), get(x, "job"));
    need(
      nonempty(j) && has(ENGINEERS, at(j, "role")) && nonempty(get(j, "ref")) && equal(at(j, "ref"), get(x, "ref")) && nonempty(actor) && equal(actor, get(j, "chat")) && !equal(actor, get(t, "coordinatorChat")) && !nonempty(get(j, "parentRef")) && equal(get(get(t, "chats", {}), at(j, "role")), actor),
      "仅限在途原开发岗按本次 ref 分批提交"
    );
  } else if (has(["test-plan", "test-results"], op)) {
    need(
      nonempty(get(t, "coordinatorChat")) && !equal(actor, at(t, "coordinatorChat")),
      "请由原测试岗提交用例"
    );
  } else if (nonempty(get(t, "coordinatorChat")) && op !== "checkpoint" && !(op === "observe" && nonempty(observed_ref) && equal(observed_ref, get(x, "ref")))) {
    need(equal(actor, at(t, "coordinatorChat")), "非本事项负责人聊天，禁止跨单写入");
  }
  guard2(t, x);
  guard3(t, x);
  guard(t, x);
  if (op === "answer") {
    need(
      !has(
        /* @__PURE__ */ new Set([
          get(t, "requestRef"),
          ...(function* () {
            for (const j2 of items(values2(at(t, "jobs")))) {
              yield get(j2, "ref");
            }
          })()
        ]),
        get(x, "replyRef")
      ),
      "派工或受理消息不能用作审批回复"
    );
    need(
      !nonempty(
        db.execute(
          "SELECT 1 FROM config WHERE name LIKE 'follow:%' AND json_extract(data,'$.sentRef')=? LIMIT 1",
          [get(x, "replyRef")]
        ).fetchone()
      ),
      "续办派工仅说明任务范围，不能代替本人审批"
    );
    need(
      !nonempty(
        db.execute(
          "SELECT 1 FROM events WHERE json_extract(data,'$.op')='answer' AND json_extract(data,'$.replyRef')=? LIMIT 1",
          [val(x, "replyRef", 240)]
        ).fetchone()
      ),
      "同一审批答复不能跨单复用"
    );
    rec = native(db, item);
    need(
      !nonempty(rec) || !has(CLOSED, get(rec, "status")) && equal(get(rec, "title"), at(t, "title")) && equal(get(rec, "chat"), get(t, "coordinatorChat")),
      "原生卡已关闭或归属变化"
    );
  }
  if (nonempty(get(t, "workspaceWait"))) {
    need(
      !has(["build", "reserve", "candidate", "commit", "integrate", "adopt"], op),
      "主工作区排队中，收到就绪回执后先重试 workspace"
    );
  }
  if (has(
    /* @__PURE__ */ new Set([
      "graph",
      "ops-review",
      "ops-take",
      "review",
      "change",
      "repair-review",
      "append",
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
    ]),
    op
  ) || op === "verdict" && get(x, "result") === "PASS") {
    rec = native(db, item);
    resubmit = chain(
      () => op === "repair-review",
      () => get(rec, "status") === "needs-you",
      () => equal(get(rec, "chat"), get(t, "coordinatorChat")),
      () => equal(get(rec, "title"), at(t, "title"))
    );
    need(
      nonempty(resubmit) || nonempty(allowed(db, t)),
      "原生卡已暂停、变更、取消或改派，核实后再操作"
    );
  }
  if (get(get(t, "verification", {}), "kind") === "design") {
    need(
      !has(["commit", "integrate", "adopt", "observe", "workspace", "reconcile-branch"], op),
      "设计复核不运行、提交或切换工作区"
    );
    if (op === "verdict" && get(x, "result") === "FAIL") {
      need(
        get(x, "reviewed") === true && get(x, "independent") === false && nonempty(val(x, "cause")),
        "请负责人写明本次设计差异"
      );
    }
  }
  if (has(/* @__PURE__ */ new Set(["candidate", "integrate", "commit", "build"]), op)) {
    need(!nonempty(prerequisites(t, data)), "前置事项未完成或版本变化");
  }
  if (nonempty(get(t, "projectId")) && has(["reserve", "candidate", "build", "commit", "integrate"], op)) {
    p = bound(db, t);
    if (op !== "build" || nonempty(get(t, "smallBatch"))) {
      need(nonempty(get(t, "workspace")), "请先执行 workspace 绑定本单工作区");
    }
    v = guides(at(p, "root"));
    need(
      equal(v, at(t, "skillVersion")),
      "团队或项目指南已变化，无在途且核实后用 act guides，传 reviewed=true 和 note"
    );
  }
  if (op === "cleanup") {
    record8 = native(db, item);
    if (nonempty(record8)) {
      need(
        equal(get(record8, "chat"), get(t, "coordinatorChat")) && equal(get(record8, "title"), at(t, "title")) && has([at(t, "stage"), "in-progress", "waiting", "planned"], get(record8, "status")),
        "原生卡归属、标题或状态变化，保留待核实"
      );
    }
  }
  if (op === "sync") {
    actual = db.execute("SELECT data,version FROM native WHERE id=?", [item]).fetchone();
    need(
      nonempty(actual) && equal(at(actual, 1), get(x, "nativeVersion")),
      "请刷新原生事项并提交核实过的 nativeVersion"
    );
    record8 = json.loads(at(actual, 0));
    need(
      !nonempty(get(t, "coordinatorChat")) || equal(at(t, "coordinatorChat"), get(record8, "chat")),
      "原生卡所属会话不符"
    );
    t["nativeVersion"] = at(actual, 1);
    if (at(record8, "status") === "in-progress") {
      t["startedNative"] = true;
      pop(t, "waitingGrant", null);
    }
    if (at(record8, "status") === "planned") {
      pop(t, "startedNative", null);
    }
    need(
      equal(at(record8, "status"), at(card(t), "status")) && equal(at(record8, "title"), at(t, "title")),
      "本地与原生事项状态或标题不一致"
    );
  }
  if (op === "attach") {
    ref = val(x, "ref");
    need(
      !nonempty(
        db.execute(
          "SELECT 1 FROM events WHERE json_extract(data,'$.op')='attach' AND json_extract(data,'$.ref')=? LIMIT 1",
          [ref]
        ).fetchone()
      ),
      "此消息已登记，核实历史回执，不得再次认领"
    );
  }
  signal2 = null;
  tracked = has(["checked", "release"], op) ? get(op === "checked" ? get(t, "checkStop", {}) : at(t, "jobs"), get(x, "job")) : null;
  observed = null;
  if (has(["release", "checkpoint"], op) && equal(home(db).resolve(), joinPath(Path.home(), ".orca-rd").resolve())) {
    observed = get(get(t, "jobs", {}), get(x, "job"));
    if (nonempty(observed) && nonempty(get(observed, "ref")) && equal(at(observed, "ref"), get(x, "ref"))) {
      signal2 = observe2(observed);
      if (op === "checkpoint" && !nonempty(signal2)) {
        signal2 = progress_hint(observed);
      }
    }
  }
  if (op === "test-results") {
    need(nonempty(allowed(db, t)), "原卡已暂停，先核实");
    submit_results(t, x, actor);
    prepareNotice(t, x.job, "results", x.ref);
  } else if (op === "test-plan") {
    submit(db, t, x, actor);
  } else if (op === "reconcile-report") {
    reconcile(db, t, x, ts);
  } else if (op === "reconcile-history") {
    reconcile2(db, t, x, data, ts);
  } else if (op === "checkpoint") {
    progress(t, x, ts);
  } else if (op === "guides") {
    need(
      !nonempty(at(t, "jobs")) && nonempty(get(t, "projectId")) && get(x, "reviewed") === true,
      "先核实本次技能和项目约束变化"
    );
    t["skillVersion"] = guides(at(bound(db, t), "root"));
    t["next"] = val(x, "note");
  } else if (has(["workspace", "commit", "integrate", "observe", "cleanup", "adopt", "reconcile-branch"], op)) {
    need(nonempty(get(t, "projectId")) && nonempty(get(t, "run")), "缺少项目绑定或 Run");
    handle(db, t, x, data);
    if (op === "reconcile-branch") {
      pop(t, "assessment", null);
      setdefault(t, "jointReasons", []).push("分支冲突解决后回归");
    }
  } else {
    if (nonempty(get(t, "projectId")) && op === "verdict" && get(x, "result") === "PASS") {
      need(equal(get(get(t, "build", {}), "head"), at(at(t, "workspace"), "head")), "候选版本变化");
      check_design(t, verify(db, t, true));
      if (at(at(t, "build"), "validation") === "runtime") {
        need(
          equal(get(get(t, "runtimeProof", {}), "ref"), get(t, "testRef")) && nonempty(get(t, "testRef")),
          "缺少当前实际版本验收证据"
        );
      }
    }
    if (has(["resume", "reopen"], op) && has(
      ["canceled", "done", "needs-you", "paused", "planned"],
      get(native(db, item), "status")
    )) {
      need(nonempty(false), "请按用户决定先核对并恢复原生卡状态");
    }
    if (op === "reopen" && nonempty(get(t, "projectId"))) {
      w = first(
        () => get(t, "temporary"),
        () => get(t, "workspace", {})
      );
      need(get(w, "kind") !== "temporary" || nonempty(get(w, "removed")), "先核实上轮待回收的工作树");
    }
    if (op === "revise" && nonempty(get(t, "projectId"))) {
      setdefault(t, "changes", []).push({
        version: at(t, "version"),
        prior: at(t, "criteria"),
        impact: val(x, "impact", 500),
        candidate: at(t, "candidate"),
        testRef: get(t, "testRef")
      });
    }
    apply2(t, x, data, db);
    if ((op === "release" || op === "checked") && x.completed && tracked?.restartFor)
      prepareNotice(t, tracked.restartFor, "restart", x.ref);
    if (op === "release" && nonempty(get(x, "completed")) && nonempty(active(t))) {
      complete2(db, t, x, ts);
    }
    if (op === "revise") {
      reset2(t, x);
    }
    if (nonempty(get(t, "projectId"))) {
      if (op === "candidate") {
        candidate2(db, t, x);
        pop(t, "casePlan", null);
        if (!nonempty(get(t, "verification")) && at(at(t, "build"), "validation") === "runtime" && (nonempty(get(t, "cases")) || nonempty(get(t, "intakeId")))) {
          need(
            nonempty(get(t, "cases")) && equal(
              new Set(
                (function* () {
                  for (const c of items(values2(at(t, "cases")))) {
                    yield at(c, "ac");
                  }
                })()
              ),
              set(at(t, "criteria"))
            ),
            "独立运行验收须逐项提供 cases"
          );
          at(t, "build")["caseDesign"] = true;
        }
      }
      if (op === "verdict" && get(x, "result") === "PASS" && at(at(t, "workspace"), "kind") === "temporary" && !equal(at(at(t, "workspace"), "head"), at(at(t, "workspace"), "base"))) {
        update(t, { stage: "integrate", next: "进入个人分支集成队列，集成后独立回归" });
      }
      if (has(["verdict", "cancel"], op) && has(CLOSED, at(t, "stage"))) {
        record4(db, t, x, ts);
      }
      if (op === "verdict" && get(x, "result") === "PASS") {
        advance_batch(t);
      }
      if (op === "reopen" && nonempty(get(t, "projectId")) && has(x, "environment")) {
        p = registry(db, at(t, "projectId"));
        update(p, {
          environment: at(x, "environment"),
          runtime: select(db, at(t, "projectId"), at(x, "environment"))
        });
        update(t, { environment: at(x, "environment"), policyHash: fingerprint(p) });
      }
      if (op === "reopen" && nonempty(get(t, "workspace"))) {
        pop(t, "workspace", null);
        pop(t, "temporary", null);
        pop(t, "integrationOwner", null);
      }
    }
  }
  if (t.workflow) {
    if (op === "reserve" && t.jobs[x.job.trim()]) pinStep(t.workflow, t.jobs[x.job.trim()]);
    if (tracked) completePinned(t.workflow, x, tracked);
    if (op === "plan" || op === "verdict") recordStep(t.workflow, x);
  }
  record2(t, x, tracked);
  need(has(["P0", "P1", "P2", "P3"], at(t, "priority")), "优先级要求 P0 至 P3");
  if (op === "candidate" && !nonempty(get(t, "verification"))) {
    pop(t, "caseReport", null);
  }
  if (!has(/* @__PURE__ */ new Set(["sync", "checkpoint", "observe"]), op)) {
    t["rev"] = at(t, "rev") + 1;
    t["updated"] = ts;
  }
  db.execute("INSERT OR REPLACE INTO tickets VALUES(?,?)", [item, dump(t)]);
  db.execute("INSERT INTO events VALUES(?,?,?,?)", [token, item, ts, dump(x)]);
  result3 = {
    item,
    version: at(t, "version"),
    rev: at(t, "rev"),
    board: card(t),
    pending: !equal(at(t, "rev"), at(t, "synced"))
  };
  if ((op === "release" || op === "checked") && tracked?.restartFor && t.jobs[tracked.restartFor]?.notice?.ref === x.ref)
    result3.resumeJob = tracked.restartFor;
  if (op === "release" && nonempty(get(x, "services"))) {
    result3["services"] = services(t);
  }
  if (op === "reserve") {
    job = get(at(t, "jobs"), strip(at(x, "job")));
    if (!nonempty(job)) {
      result3["queued"] = true;
    } else {
      result3["brief"] = brief2(t, job);
      if (!equal(at(job, "role"), QA)) {
        saved = carry(db, t);
        if (nonempty(saved)) {
          at(result3, "brief")["priorDelivery"] = saved;
        }
      }
      if (nonempty(get(job, "account"))) {
        result3["account"] = at(job, "account");
      }
      if (has(job, "target")) {
        result3["route"] = {
          kind: "bot",
          to: "bot:" + at(job, "role"),
          chat: at(job, "target"),
          type: "question"
        };
      } else if (nonempty(get(job, "parentRef"))) {
        result3["route"] = { kind: "worker", parentRef: at(job, "parentRef") };
      }
    }
  }
  if (nonempty(signal2) && op !== "release") {
    result3["executionSignal"] = signal2;
  }
  if (op === "release" && nonempty(observed) && get(get(observed, "shellHealth", {}), "level") === "lead") {
    result3["reviewSignal"] = {
      ...at(observed, "shellHealth"),
      role: at(observed, "role"),
      advice: advice(at(observed, "shellHealth"))
    };
  }
  if (op === "release" && nonempty(observed) && nonempty(get(observed, "costHint"))) {
    setdefault(result3, "reviewSignal", at(observed, "costHint"));
  }
  if (op === "answer" && nonempty(get(t, "projectId")) && !has(CLOSED, at(t, "stage")) && !nonempty(get(t, "approval"))) {
    current2 = guides(at(registry(db, at(t, "projectId")), "root"));
    if (!equal(current2, get(t, "skillVersion"))) {
      result3["guideNotice"] = "指南已变化。先核对本次变更，再按 guides 记录，不重复发起已完成的审批。";
    }
  }
  if (has(["new", "plan", "bind", "build"], op)) {
    result3["strategy"] = get(t, "strategy", {});
  }
  if (has(["plan", "build"], op) && has(t, "comparison")) {
    result3["comparison"] = at(t, "comparison");
  }
  if (has(["plan", "build", "candidate", "append", "integrate", "verdict", "change", "answer"], op) && nonempty(joint(t))) {
    result3["joint"] = joint(t);
  }
  if (nonempty(changes_queue)) {
    ready2 = available(db, rows(db));
    result3["ready"] = list(
      unique(
        (function* () {
          for (const a of items(ready2)) {
            yield at(a, "item");
          }
        })()
      )
    );
    result3["wake"] = notifications(db, before, ready2, item);
  }
  if (nonempty(get(t, "workspace"))) {
    result3["workspace"] = at(t, "workspace");
  }
  if (get(t, "stage") === "integrate") {
    result3["nextAction"] = "integrate";
  }
  if (op === "workspace" && nonempty(get(t, "workspaceWait"))) {
    update(result3, { queued: true, workspaceWait: at(t, "workspaceWait") });
  }
  if (op === "append") {
    result3["placement"] = nonempty(get(t, "nextBatch")) ? "next" : "current";
  }
  if (nonempty(get(t, "smallBatch")) && has(["new", "append", "verdict", "revise"], op)) {
    result3["batch"] = {
      criteria: at(t, "criteria"),
      nextBatch: get(t, "nextBatch", []),
      passed: len(get(t, "batches", []))
    };
    if (op === "verdict" && at(t, "stage") === "plan") {
      result3["nextAction"] = "plan";
    }
  }
  if (nonempty(get(t, "projectId")) && op === "reserve" && !nonempty(get(result3, "queued"))) {
    result3["dataScope"] = at(t, "dataScope");
    if (nonempty(get(job, "testData"))) {
      result3["testData"] = at(job, "testData");
    }
    result3["environment"] = at(t, "environment");
  }
  if (op === "ops-take") {
    result3["permit"] = {
      request: at(at(t, "opsRunning"), "request"),
      target: at(at(t, "opsRunning"), "target"),
      singleUse: true
    };
  }
  if (nonempty(get(t, "approval")) && has(["review", "change", "repair-review", "ops-review", "answer"], op)) {
    result3["approval"] = { ...at(t, "approval") };
    if (op === "answer") {
      at(result3, "approval")["summary"] = "已暂缓，原请求保留。" + at(at(result3, "approval"), "summary");
    }
  }
  if (op === "change" && nonempty(get(t, "changeDraft"))) {
    result3["deferred"] = true;
  }
  if (has(["change", "answer"], op) && !equal(at(t, "version"), get(x, "version"))) {
    result3["scopeUpdate"] = {
      criteria: at(t, "criteria"),
      affected: at(at(t, "changes").at(-1), "affected"),
      impact: at(at(t, "changes").at(-1), "impact")
    };
  }
  if (nonempty(get(t, "dependsOn"))) {
    result3["waitingFor"] = prerequisites(t, data);
  }
  update(result3, next_step(t));
  if (t.workflow) result3.workflow = workflowNext(t.workflow);
  if (op !== "checkpoint") {
    update(result3, preview(t));
  }
  return result3;
}
function native_view(db, data) {
  let display, mirrored, r, record8, stage, status3, t;
  mirrored = record(
    (function* () {
      for (const [n, v] of items(db.execute("SELECT id,data FROM native"))) {
        yield [n, json.loads(v)];
      }
    })()
  );
  for (t of items(data)) {
    record8 = pop(mirrored, at(t, "item"), null);
    if (nonempty(record8) && (!equal(at(record8, "status"), at(card(t), "status")) || !equal(at(record8, "title"), at(t, "title")))) {
      t["synced"] = 0;
    }
  }
  display = [];
  for (r of items(values2(mirrored))) {
    status3 = at(r, "status");
    stage = get(
      {
        planned: "queued",
        "in-progress": "build",
        "needs-you": "decision",
        waiting: "blocked",
        done: "done",
        canceled: "canceled"
      },
      status3,
      "decision"
    );
    display.push({
      item: at(r, "item"),
      title: at(r, "title"),
      project: "原生事项",
      stage,
      priority: "",
      status: status3,
      summary: "仅原生记录 · " + status3,
      next: "未关联研发验收记录",
      candidate: "",
      resources: [],
      updated: at(r, "updated"),
      pending: false
    });
  }
  return display;
}
function import_native(db, x) {
  let n, old, owner2, r, value;
  need(isKind(x, "dict") && isKind(get(x, "items"), "list"), "请传原生事项列表");
  owner2 = val(x, "botId");
  old = db.execute("SELECT data FROM config WHERE name='bot'").fetchone();
  need(!nonempty(old) || equal(at(old, 0), owner2), "负责人不匹配，请核实本机团队");
  db.execute("INSERT OR IGNORE INTO config VALUES('bot',?)", [owner2]);
  for (r of items(at(x, "items"))) {
    n = at(r, "number");
    need(isKind(n, "int") && n > 0 && equal(at(at(r, "owner"), "botId"), owner2), "事项归属不匹配");
    value = {
      item: n,
      title: val(r, "title", 500),
      status: replace(val(r, "status"), "_", "-"),
      chat: get(
        first(
          () => get(r, "chat"),
          () => ({})
        ),
        "id"
      ),
      updated: dt.datetime.fromtimestamp(Number(at(r, "updatedAt")) / 1e3, dt.timezone.utc).isoformat()
    };
    db.execute(
      "INSERT INTO native VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version",
      [n, dump(value), int(at(r, "version"))]
    );
  }
  return { read: len(at(x, "items")) };
}
function render(data, path2, other = []) {
  let content, f, payload, _public, template;
  template = joinPath(joinPath(ROOT, "assets"), "board.html").read_text({ encoding: "utf-8" });
  _public = Array.from(
    (function* () {
      for (const t of items(data)) {
        yield {
          ...card(t),
          stage: at(t, "stage"),
          priority: at(t, "priority"),
          project: at(t, "project"),
          updated: at(t, "updated"),
          candidate: at(t, "candidate"),
          resources: Array.from(
            (function* () {
              for (const j of items(values2(at(t, "jobs")))) {
                for (const a of items(at(j, "resources"))) {
                  yield a;
                }
              }
            })()
          ),
          pending: !equal(at(t, "rev"), at(t, "synced"))
        };
      }
    })()
  );
  payload = replace(
    replace(replace(dump(plus(_public, list(other))), "<", "\\u003c"), ">", "\\u003e"),
    "&",
    "\\u0026"
  );
  content = replace(template, "__SNAPSHOT__", payload);
  path2.parent.mkdir({ parents: true, exist_ok: true });
  {
    const _scope = scope(
      tempfile.NamedTemporaryFile("w", { dir: path2.parent, encoding: "utf-8", delete: false })
    );
    f = _scope.value;
    let _success = true;
    try {
      f.write(content);
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  try {
    os.replace(f.name, path2);
  } finally {
    Path(f.name).unlink({ missing_ok: true });
  }
  return null;
}
function close_tree(db, t) {
  let evt, n, native2;
  n = at(t, "item");
  native2 = native(db, n);
  need(
    nonempty(pending_tree(t)) && equal(get(t, "synced"), at(t, "rev")) && equal(get(native2, "status"), at(t, "stage")) && equal(get(native2, "chat"), get(t, "coordinatorChat")) && equal(get(native2, "title"), at(t, "title")) && equal(get(t, "nativeVersion"), get(native2, "nativeVersion")),
    "需核对原生结单记录，暂不回收"
  );
  handle(db, t, { op: "cleanup", confirmed: true }, rows(db));
  evt = {
    op: "auto-cleanup",
    item: n,
    version: at(t, "version"),
    rev: at(t, "rev"),
    event: uuid4().hex
  };
  db.execute("UPDATE tickets SET data=? WHERE id=?", [dump(t), n]);
  db.execute("INSERT INTO events VALUES(?,?,?,?)", [at(evt, "event"), n, now(), dump(evt)]);
  return true;
}
function dispatch_context(db, ref) {
  let baseline2, hits, j, out, runtime, t, upstream;
  hits = Array.from(
    (function* () {
      for (const [t2, j2] of items(
        db.execute(
          "SELECT t.data,j.value FROM tickets AS t, json_each(t.data,'$.jobs') AS j\n           WHERE json_extract(j.value,'$.ref')=? LIMIT 2",
          [ref]
        )
      )) {
        yield [json.loads(t2), json.loads(j2)];
      }
    })()
  );
  need(
    len(hits) === 1,
    "未找到唯一有效派工。若刚收件，负责人可能尚未 attach。先读已授权材料，再按原消息 ID 核实一次。仍无效回报负责人，不猜引用或重发。"
  );
  [t, j] = at(hits, 0);
  need(
    nonempty(allowed(db, t)) && !has(union(CLOSED, HOLD), at(t, "stage")),
    "任务暂停或已结束"
  );
  if (nonempty(get(t, "projectId"))) {
    verify(db, t);
  }
  out = record(
    (function* () {
      for (const k of [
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
      ]) {
        if (!has(t, k)) continue;
        yield [k, at(t, k)];
      }
    })()
  );
  if (nonempty(get(t, "projectId"))) {
    runtime = at(bound(db, t), "runtime");
    out["runtime"] = record(
      (function* () {
        for (const k of ["entry", "services", "nginx", "localAI", "fallback", "mode", "upstream", "note"]) {
          if (!has(runtime, k)) continue;
          yield [k, at(runtime, k)];
        }
      })()
    );
    if (nonempty(get(runtime, "systems"))) {
      at(out, "runtime")["systems"] = list(at(runtime, "systems"));
    }
    upstream = get(get(config(db, "environments"), "upstreams", {}), at(t, "environment"));
    if (nonempty(upstream)) {
      at(out, "runtime")["upstream"] = upstream;
    }
  }
  update(out, { role: at(j, "role"), resources: at(j, "resources") });
  if (nonempty(get(j, "testData"))) {
    out["testData"] = at(j, "testData");
  }
  if (nonempty(get(j, "chat"))) {
    out["chat"] = at(j, "chat");
  }
  compact(t, j, out);
  if (t.workflow && j.flowStage === t.workflow.current && j.flowRevision === t.workflow.revision) {
    const task = workflowNext(t.workflow)?.tasks.find((n) => n.role === j.role);
    if (task) out.workflowTask = { label: task.label, work: task.work };
  }
  if (j.restartFor) out.localRestart = pinned(t, j);
  if (at(t, "stage") === "test" && equal(at(j, "role"), QA) && nonempty(required(t))) {
    if (nonempty(get(t, "caseSource"))) {
      out["caseSource"] = at(t, "caseSource");
    }
    if (get(t, "mode") === "report") {
      out["resultCommand"] = "observe after 和退出清理后，按 ref 用 rd.cjs test-results 提交 results、账号状态和可选 fixture。命令按原消息通知负责人，见 continuation。已发送或结果未知均勿重复回复，勿自行结单。";
    }
    const pending4 = j.fullRetest ? void 0 : followup(t);
    if (pending4) out.followup = pending4;
    if (j.restartCase && pending4?.baseline?.pid) {
      const pinned2 = t.smoke?.observed?.components?.find(
        (c) => c.pid === pending4.baseline?.pid && c.stamp === t.caseReport?.observed?.stamp
      );
      if (pinned2?.artifact) out.restartArtifact = pinned2.artifact;
    }
    if (j.accountCount === 2) out.accountCount = 2;
    if (j.restartCase) out.restartCase = j.restartCase;
    out["casePlan"] = first(
      () => get(t, "casePlan"),
      () => ({
        required: true,
        command: "node $rd test-plan <原消息ID>，先于 observe before。" + stepHelp
      })
    );
  }
  if (nonempty(get(j, "jointCheck")) || at(t, "stage") === "test" && get(get(t, "build", {}), "validation") !== "source" && equal(at(j, "role"), QA)) {
    out["observe"] = "实际操作前后各用 rd.cjs observe <原消息ID>，标准输入 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。";
    if (!nonempty(get(j, "jointCheck")) && nonempty(get(get(t, "build", {}), "runtimeDigest"))) {
      out["runtimeDigest"] = at(at(t, "build"), "runtimeDigest");
    }
  }
  baseline2 = carry(db, t);
  if (nonempty(baseline2) && !equal(at(j, "role"), QA)) {
    out["priorDelivery"] = baseline2;
  }
  return out;
}
function execute(opt) {
  let active2, actor, alerts, before, board, counter, current2, data, db, e, ev, event2, event_result, fields2, hits, home2, j, job, k, latest, live_card, match3, matches, me, mine, other, out, prior, query, raw, ready2, reclaimed, recorded, ref, req, roles, signal2, t, tab, ticket, ts, w;
  if (has(["strategy", "compare"], opt.action)) {
    req = json.loads(lstrip(sys.stdin.read(), "\uFEFF"));
    print(dump(opt.action === "strategy" ? preview2(req) : compare2(req)));
    return null;
  }
  home2 = first(
    () => opt.sandbox,
    () => joinPath(Path.home(), ".orca-rd")
  );
  home2.mkdir({ parents: true, exist_ok: true });
  if (opt.action === "context") {
    {
      const _scope = scope(
        contextlib.closing(
          sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
        )
      );
      db = _scope.value;
      let _success = true;
      try {
        db.execute("BEGIN");
        print(dump(dispatch_context(db, val({ ref: opt.arg }, "ref"))));
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
    return null;
  }
  if (has(["deliveries", "related", "environment", "efficiency"], opt.action)) {
    {
      const _scope = scope(
        contextlib.closing(
          sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
        )
      );
      db = _scope.value;
      let _success = true;
      try {
        if (opt.action === "efficiency") {
          need(!nonempty(opt.sandbox), "真实用量诊断不读模拟会话");
          t = get(tickets(db), int(opt.arg));
          need(nonempty(t), "找不到该事项");
          out = report(db, t);
        } else if (opt.action === "deliveries") {
          out = versions(db, int(opt.arg));
        } else if (opt.action === "related") {
          query = json.loads(lstrip(sys.stdin.read(), "\uFEFF"));
          out = candidates(db, match2(db, at(query, "projectId")), query);
        } else {
          out = lookup(db, json.loads(lstrip(sys.stdin.read(), "\uFEFF")));
        }
        print(dump(out));
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
    return null;
  }
  board = joinPath(home2, "rd-board.html");
  if (!nonempty(opt.sandbox) && nonempty(joinPath(home2, "board-path.txt").is_file())) {
    board = Path(strip(joinPath(home2, "board-path.txt").read_text({ encoding: "utf-8-sig" })));
    need(nonempty(board.is_absolute()) && board.name === "rd-board.html", "看板目标无效");
  }
  {
    const _scope = scope(
      contextlib.closing(sqlite3.connect(joinPath(home2, "state.sqlite"), { timeout: 10 }))
    );
    db = _scope.value;
    let _success = true;
    try {
      db.execute("CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL)");
      db.execute("CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT)");
      db.execute("CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER)");
      db.execute("CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT)");
      actor = null;
      tab = null;
      live_card = null;
      if (has(["observe", "commit", "test-plan", "test-results"], opt.action)) {
        ref = val({ ref: opt.arg }, "ref");
        event2 = json.loads(lstrip(sys.stdin.read(), "\uFEFF"));
        if (opt.action === "commit") {
          need(
            !nonempty(opt.sandbox) && isKind(event2, "dict") && equal(set(event2), /* @__PURE__ */ new Set(["files", "message"])),
            "开发岗提交仅传 files 和 message"
          );
        } else if (has(["test-plan", "test-results"], opt.action)) {
          need(!nonempty(opt.sandbox) && isKind(event2, "dict"), "测试用例须提交 JSON 对象");
          event2 = opt.action === "test-plan" ? { plan: event2 } : { receipt: testInput(event2) };
        } else {
          need(equal(set(event2), /* @__PURE__ */ new Set(["runtime", "point"])), "只接受本轮 runtime 和 point");
        }
        hits = Array.from(
          (function* () {
            for (const t2 of items(rows(db))) {
              for (const [k2, j2] of items(entries2(at(t2, "jobs")))) {
                if (!equal(at(j2, "ref"), ref)) continue;
                yield [t2, k2];
              }
            }
          })()
        );
        need(len(hits) === 1, "请核实本次派工已绑定且仍在执行");
        [ticket, job] = at(hits, 0);
        if (!nonempty(opt.sandbox)) {
          if (has(["commit", "test-plan", "test-results"], opt.action)) {
            j = at(at(ticket, "jobs"), job);
            roles = opt.action === "commit" ? ENGINEERS : /* @__PURE__ */ new Set([QA]);
            need(has(roles, at(j, "role")) && nonempty(get(j, "chat")), "仅对应的在途岗位可提交");
            active2 = cli(opt.orca, "bot", "chats", "--bot", at(j, "role"));
            mine = Array.from(
              (function* () {
                for (const row of items(at(active2, "chats"))) {
                  if (!(nonempty(get(row, "self")) && !nonempty(get(row, "home")) && !nonempty(get(row, "closed"))))
                    continue;
                  yield row;
                }
              })()
            );
            need(
              equal(get(active2, "bot"), at(j, "role")) && len(mine) === 1 && equal(at(at(mine, 0), "id"), at(j, "chat")),
              "提交人须为本次派工的原岗位子会话"
            );
            actor = at(at(mine, 0), "id");
          }
          live_card = manager_item(opt.orca, ticket);
        }
      }
      reclaimed = [];
      if (opt.action === "apply") {
        raw = nonempty(opt.arg) && opt.arg !== "-" ? opt.arg : sys.stdin.read();
        ev = eventInput(json.loads(lstrip(raw, "\uFEFF")));
        need(
          !isKind(ev, "dict") || !has(["commit", "test-plan", "test-results"], get(ev, "op")),
          "请由原岗位使用 rd.cjs commit 或 test-plan <ref>"
        );
        if (isKind(ev, "dict") && get(ev, "op") !== "checkpoint" && (nonempty(get(ev, "coordinatorChat")) || nonempty(
          db.execute(
            "SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.coordinatorChat') IS NOT NULL",
            [get(ev, "item")]
          ).fetchone()
        ))) {
          need(!nonempty(opt.sandbox), "路由模拟使用离线测试，不访问 Orca");
          me = at(identity2(opt.orca), 0);
          actor = at(me, "id");
          if (has(["reserve", "attach"], at(ev, "op"))) {
            need(!nonempty(get(me, "home")), "主派工仅由本单协调子会话直达岗位子会话，Home 不派工");
          }
          if (has(["reserve", "attach"], at(ev, "op")) && !nonempty(db.execute("SELECT 1 FROM events WHERE token=?", [get(ev, "event")]).fetchone())) {
            current2 = at(tickets(db), at(ev, "item"));
            need(equal(at(current2, "coordinatorChat"), actor), "非本单协调会话");
            tab = preflight(opt.orca, current2, ev);
          }
          if (has(
            [
              "reconcile-report",
              "reconcile-history",
              "new",
              "graph",
              "ops-review",
              "ops-take",
              "ops-result",
              "ops-drop",
              "review",
              "change",
              "repair-review",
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
            ],
            at(ev, "op")
          )) {
            live_card = at(cli(opt.orca, "bot", "item", "show", at(ev, "item")), "item");
            need(
              equal(at(at(live_card, "chat"), "id"), actor) && equal(at(live_card, "number"), at(ev, "item")),
              "原生卡已切换归属"
            );
            if (at(ev, "op") === "new" && nonempty(get(config(db), "projects"))) {
              need(
                nonempty(get(ev, "projectId")) || get(ev, "nonProject") === true,
                "新项目须经 coord.cjs init 受理"
              );
            }
          }
          if (at(ev, "op") === "reserve" && tab === null && nonempty(live_card) && equal(actor, at(at(live_card, "chat"), "id"))) {
            reclaimed = inspect2(home2, opt.orca, true, void 0, true);
          }
          if (at(ev, "op") === "workspace" && has(["read", "write"], get(ev, "mode"))) {
            current2 = get(tickets(db), at(ev, "item"), {});
            if (nonempty(get(current2, "projectId")) && equal(actor, get(current2, "coordinatorChat"))) {
              check(
                home2,
                void 0,
                void 0,
                at(current2, "projectId"),
                void 0,
                at(ev, "item")
              );
            }
          }
        }
      }
      db.execute("BEGIN IMMEDIATE");
      if (nonempty(live_card)) {
        import_native(db, { botId: at(at(live_card, "owner"), "botId"), items: [live_card] });
        db.commit();
        db.execute("BEGIN IMMEDIATE");
      }
      if (opt.action === "import-native") {
        out = import_native(db, json.load(sys.stdin));
      } else if (has(["accounts", "account-clear"], opt.action)) {
        if (opt.action === "account-clear") {
          req = json.load(sys.stdin);
          need(
            isKind(req, "dict") && get(req, "confirmedOffline") === true,
            "请先核实专用测试账号确已离线"
          );
          before = available(db, rows(db));
          clear2(db, val(req, "account"), val(req, "event"));
        }
        out = status(db, rows(db));
        if (opt.action === "account-clear") {
          ready2 = available(db, rows(db));
          out["ready"] = list(
            unique(
              (function* () {
                for (const a of items(ready2)) {
                  yield at(a, "item");
                }
              })()
            )
          );
          out["wake"] = notifications(db, before, ready2);
        }
      } else if (has(["observe", "commit", "test-plan", "test-results"], opt.action)) {
        t = at(tickets(db), at(ticket, "item"));
        need(
          nonempty(get(t, "coordinatorChat")) && equal(at(t, "version"), at(ticket, "version")),
          "重新核实派工"
        );
        e = {
          ...event2,
          op: opt.action,
          item: at(t, "item"),
          event: uuid4().hex,
          job,
          ref,
          version: at(t, "version"),
          rev: at(t, "rev")
        };
        if (opt.action === "test-results") {
          out = mutate(db, e, actor);
          out = { item: at(t, "item"), rev: at(out, "rev"), registered: true };
        } else if (opt.action === "test-plan") {
          out = mutate(db, e, actor);
          recorded = at(tickets(db), at(t, "item"));
          out = {
            item: at(t, "item"),
            rev: at(out, "rev"),
            file: at(at(recorded, "casePlan"), "file"),
            cases: list(at(recorded, "cases"))
          };
        } else if (opt.action === "commit") {
          need(
            equal(at(t, "coordinatorChat"), at(ticket, "coordinatorChat")),
            "负责人已变更，请重新核实"
          );
          out = mutate(db, e, actor);
          out = {
            item: at(t, "item"),
            job,
            head: at(at(out, "workspace"), "head"),
            rev: at(out, "rev")
          };
        } else {
          out = mutate(db, e, void 0, ref);
          out = {
            item: at(t, "item"),
            job,
            point: at(e, "point"),
            rev: at(out, "rev"),
            recorded: true
          };
        }
      } else if (opt.action === "stats") {
        out = [];
        for (t of items(rows(db))) {
          if (nonempty(opt.arg) && !equal(int(opt.arg), at(t, "item"))) {
            continue;
          }
          out.push({
            item: at(t, "item"),
            projectId: get(t, "projectId"),
            stage: at(t, "stage"),
            attempts: get(t, "attemptCount", 0),
            rounds: at(t, "rounds"),
            waiting: list(waits(t)),
            waitingFor: prerequisites(t, rows(db)),
            elapsedSeconds: int(
              total_seconds(
                subtract(
                  dt.datetime.fromisoformat(has(CLOSED, at(t, "stage")) ? at(t, "updated") : now()),
                  dt.datetime.fromisoformat(at(t, "created"))
                )
              )
            )
          });
        }
      } else if (opt.action === "checkpoint") {
        ref = val({ ref: opt.arg }, "ref");
        matches = Array.from(
          (function* () {
            for (const t2 of items(rows(db))) {
              for (const [k2, j2] of items(entries2(at(t2, "jobs")))) {
                if (!equal(at(j2, "ref"), ref)) continue;
                yield [t2, k2];
              }
            }
          })()
        );
        need(len(matches) === 1, "仅允许当前在途派工更新自己的检查点");
        [t, k] = at(matches, 0);
        fields2 = json.loads(lstrip(sys.stdin.read(), "\uFEFF"));
        need(
          isKind(fields2, "dict") && within(
            set(fields2),
            /* @__PURE__ */ new Set(["done", "next", "sideEffects", "evidence", "restartReady"])
          ),
          "检查点字段不符"
        );
        event_result = mutate(db, {
          ...fields2,
          op: "checkpoint",
          item: at(t, "item"),
          job: k,
          ref,
          version: at(t, "version"),
          rev: at(t, "rev"),
          event: uuid4().hex
        });
        out = { saved: true, item: at(t, "item"), job: k };
        if (nonempty(get(event_result, "executionSignal"))) {
          out["executionSignal"] = at(event_result, "executionSignal");
        }
      } else if (opt.action === "patrol") {
        data = rows(db);
        ts = dt.datetime.now(dt.timezone.utc);
        if (nonempty(opt.precheck)) {
          alerts = due(db, data, ts, true);
          if (nonempty(alerts)) {
            db.execute("INSERT OR REPLACE INTO config VALUES('patrol-latest',?)", [
              dump({ at: ts.isoformat(), alerts })
            ]);
          }
          db.commit();
          if (!nonempty(alerts)) {
            sys.exit(1);
          }
          out = { count: len(alerts) };
        } else {
          latest = db.execute("SELECT data FROM config WHERE name='patrol-latest'").fetchone();
          out = {
            due: due(db, data, ts),
            lastWake: nonempty(latest) ? json.loads(at(latest, 0)) : null
          };
        }
      } else if (opt.action === "apply") {
        current2 = get(tickets(db), get(ev, "item"));
        counter = check2(db, current2, ev, actor);
        try {
          out = mutate(db, ev, actor);
        } catch (_caught) {
          if (_caught instanceof Exit) throw _caught;
          const err = _caught;
          db.rollback();
          if (nonempty(counter)) {
            db.execute("BEGIN IMMEDIATE");
            signal2 = record6(db, counter, current2, err);
            db.commit();
            if (nonempty(signal2)) {
              throw new ValueError(plus(signal2 + " ", str(err)));
            }
          }
          throw _caught;
        }
        if (nonempty(reclaimed)) {
          out["turns"] = reclaimed;
        }
      } else if (opt.action === "routes") {
        out = routes(db);
      } else if (opt.action === "history") {
        out = Array.from(
          (function* () {
            for (const [a, b] of items(
              db.execute("SELECT ts,data FROM events WHERE item=? ORDER BY rowid", [int(opt.arg)])
            )) {
              yield { time: a, event: json.loads(b) };
            }
          })()
        );
      } else if (has(["show", "handover"], opt.action)) {
        match3 = db.execute("SELECT data FROM tickets WHERE id=?", [int(opt.arg)]).fetchone();
        need(nonempty(match3), "事项未登记");
        out = json.loads(at(match3, 0));
        prior = carry(db, out);
        if (opt.action === "handover") {
          out = handover(out);
        }
        if (nonempty(prior)) {
          out["priorDelivery"] = prior;
        }
        update(out, next_step(out));
        if (nonempty(get(out, "graph"))) {
          out["graphStatus"] = get(preview(out), "graph");
        }
        if (nonempty(joint(out))) {
          out["joint"] = joint(out);
        }
      } else if (opt.action === "pending") {
        data = rows(db);
        other = native_view(db, data);
        out = {
          pending: Array.from(
            (function* () {
              for (const t2 of items(data)) {
                if (!!equal(at(t2, "synced"), at(t2, "rev"))) continue;
                yield card(t2);
              }
            })()
          ),
          nativeOnly: Array.from(
            (function* () {
              for (const r of items(other)) {
                yield at(r, "item");
              }
            })()
          )
        };
      } else if (opt.action === "list") {
        out = rows(db);
      } else {
        out = { board: str(board), count: len(rows(db)) };
      }
      db.commit();
      if (!opt.sandbox && actor && (opt.action === "test-results" || opt.action === "apply" && out?.resumeJob)) {
        const qa3 = opt.action === "test-results";
        out.continuation = deliverNotice(
          String(joinPath(home2, "state.sqlite")),
          out.item,
          qa3 ? job : out.resumeJob,
          qa3 ? ref : ev.ref,
          qa3 ? "results" : "restart",
          actor,
          (...args) => cli(opt.orca, ...args),
          qa3 ? void 0 : (current3) => manager_item(opt.orca, current3, true)
        );
        delete out.resumeJob;
      }
      if (opt.action === "apply" && !nonempty(get(out, "duplicate")) && !nonempty(opt.sandbox)) {
        if (at(ev, "op") === "sync" && get(out, "nextAction") === "cleanup" && nonempty(live_card)) {
          try {
            db.execute("BEGIN IMMEDIATE");
            current2 = at(tickets(db), at(ev, "item"));
            need(
              equal(at(current2, "coordinatorChat"), actor) && equal(at(current2, "rev"), at(out, "rev")),
              "待回收任务已变更"
            );
            close_tree(db, current2);
            db.commit();
            pop(out, "nextAction");
            update(out, { cleaned: true, workspace: at(current2, "workspace") });
          } catch (_caught) {
            if (_caught instanceof Exit) throw _caught;
            const err = _caught;
            db.rollback();
            out["cleanupNotice"] = "已结单，回收需核实。" + str(err).slice(0, 200);
          }
        }
        if (nonempty(live_card) && (nonempty(get(out, "approval")) || at(ev, "op") === "answer" || nonempty(get(out, "scopeUpdate")))) {
          try {
            if (nonempty(get(out, "approval"))) {
              ask2(
                cli,
                opt.orca,
                at(ev, "item"),
                at(out, "approval"),
                at(live_card, "version")
              );
              out["cardUpdate"] = "已提交原生待确认";
            } else if (get(ev, "choice") !== "hold" && has(["in-progress", "planned", "canceled"], at(at(out, "board"), "status"))) {
              update2(cli, opt.orca, live_card, out);
              out["cardUpdate"] = "已记录审批结论";
            }
          } catch (_caught) {
            if (_caught instanceof Exit) throw _caught;
            const err = _caught;
            out["cardNotice"] = "本地已保存，核对原生卡后仅补缺，勿重复执行。" + str(err).slice(0, 160);
          }
        }
        if (nonempty(live_card) && nonempty(get(out, "batch")) && (at(ev, "op") === "append" || get(out, "nextAction") === "plan")) {
          try {
            out["cardUpdate"] = update_batch(opt.orca, live_card, out, ev);
          } catch (_caught) {
            if (_caught instanceof Exit) throw _caught;
            const err = _caught;
            out["cardNotice"] = "本地已记录，核实原生卡后仅补缺，不重复追加。" + str(err).slice(0, 160);
          }
        }
      }
      if (nonempty(tab) && !nonempty(get(out, "duplicate"))) {
        out["tab"] = open_tab(opt.orca, tab[0], tab[1]);
      }
      if (has(["apply", "account-clear"], opt.action) && !nonempty(opt.sandbox) && nonempty(get(out, "wake"))) {
        for (w of items(at(out, "wake"))) {
          try {
            w["delivery"] = deliver(home2, opt.orca, w);
          } catch (_caught) {
            if (_caught instanceof Exit) throw _caught;
            const err = _caught;
            w["delivery"] = "原操作已保存，通知结果待核实，勿重发原操作 " + str(err).slice(0, 350);
          }
        }
      }
      if (opt.action === "board") {
        db.execute("BEGIN IMMEDIATE");
        data = rows(db);
        other = native_view(db, data);
        render(data, board, other);
        out["nativeOnly"] = len(other);
        db.commit();
      }
      return out;
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return null;
}

// scheduler/actions.ts
var ACTIONS = {
  "reconcile-report": "reconcile-report",
  "reconcile-history": "reconcile-history",
  guides: "guides",
  resume: "resume",
  checked: "checked",
  plan: "plan",
  workspace: "workspace",
  build: "build",
  dispatch: "reserve",
  review: "release",
  verify: "candidate",
  decide: "verdict",
  approve: "review",
  change: "change",
  attach: "attach",
  finish: "sync"
};
function load2(home2, item) {
  let db, row;
  {
    const _scope = scope(
      contextlib.closing(
        sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
      )
    );
    db = _scope.value;
    let _success = true;
    try {
      row = db.execute("SELECT data FROM tickets WHERE id=?", [item]).fetchone();
      require2(nonempty(row), "未登记事项，请先核对本单卡号");
      return json.loads(at(row, 0));
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return null;
}
function service_notice(records) {
  let bad;
  bad = Array.from(
    (function* () {
      for (const [k, r] of items(entries2(records))) {
        if (!has(["down", "degraded"], at(r, "state"))) continue;
        yield plus(k + "=", at(r, "state"));
      }
    })()
  );
  if (nonempty(bad)) {
    return "交接时健康异常（" + join2(", ", bad) + "），不可据此认定可用。单列实际影响，不推断需重启。";
  }
  return "";
}
function summary(t, value) {
  let notice;
  notice = service_notice(services(t));
  if (!nonempty(notice) || !isKind(value, "str") || nonempty(startswith(value, notice))) {
    return value;
  }
  require2(
    plus(len(value), len(notice)) <= 500,
    "有异常组件，请单列事实并精简摘要至 " + str(subtract(500, len(notice))) + " 字"
  );
  return plus(notice, value);
}
function status2(t) {
  let current2, gaps2, hint, hint_progress, issue2, job, jobs, key5, n, records, step;
  n = next_step(t);
  step = at(t, "stage");
  records = services(t);
  if (nonempty(service_notice(records))) {
    n["healthNotice"] = service_notice(records);
  }
  jobs = record(
    (function* () {
      for (const [k, j] of items(entries2(at(t, "jobs")))) {
        yield [
          k,
          record(
            (function* () {
              for (const f of ["role", "ref", "checkpoint", "commits", "attention", "testData"]) {
                if (!has(j, f)) continue;
                yield [f, at(j, f)];
              }
            })()
          )
        ];
      }
    })()
  );
  for ([key5, job] of items(entries2(at(t, "jobs")))) {
    if (nonempty(get(job, "receipt"))) {
      at(jobs, key5)["receipt"] = at(job, "receipt");
    }
    hint_progress = progress_hint(job);
    if (nonempty(hint_progress)) {
      at(jobs, key5)["progressHint"] = hint_progress;
    }
  }
  current2 = bool(
    chain(
      () => has(["build", "fix"], step),
      () => get(t, "smoke"),
      () => !nonempty(jobs),
      () => !nonempty(get(n, "devCheck")),
      () => fresh(t, false)
    )
  );
  if (has(["build", "fix"], step)) {
    if (nonempty(get(t, "lastSmoke"))) {
      n["lastSmoke"] = { ...at(t, "lastSmoke"), current: current2 };
    }
    if (nonempty(get(t, "developers"))) {
      n["delivered"] = list(at(t, "developers"));
    }
    if (nonempty(unfinished(t))) {
      n["regressionGaps"] = unfinished(t);
    }
  }
  if (nonempty(get(t, "usage"))) {
    n["usageRoles"] = list(at(t, "usage"));
  }
  gaps2 = step === "test" && nonempty(get(t, "testRef")) ? gaps(t) : {};
  if (step === "done" && !equal(get(t, "synced"), at(t, "rev"))) {
    hint = "finish";
  } else if (nonempty(get(n, "awaiting")) || nonempty(get(n, "nextAction"))) {
    hint = first(
      () => get(n, "awaiting"),
      () => at(n, "nextAction")
    );
  } else if (nonempty(jobs)) {
    hint = any(
      (function* () {
        for (const j of items(values2(jobs))) {
          yield !nonempty(get(j, "ref"));
        }
      })()
    ) ? "核实未绑定消息，勿重发" : "收到终态回执后 review";
  } else if (nonempty(waits(t))) {
    hint = "已有排队，待资源通知";
  } else if (step === "done") {
    hint = !equal(get(t, "synced"), at(t, "rev")) ? "finish" : "已结单";
  } else if (has(union(HOLD, CLOSED), step)) {
    hint = get(t, "next");
  } else if (step === "build" && get(get(t, "strategy", {}), "workType") === "verify" && !nonempty(get(t, "verification"))) {
    hint = "核实运行对象后 verify，再 dispatch 验收";
  } else if (nonempty(get(n, "devCheck"))) {
    hint = at(at(n, "devCheck"), "action");
  } else if (nonempty(get(n, "dispatch"))) {
    hint = "dispatch";
  } else if (nonempty(eligible(t)) && nonempty(current2)) {
    hint = "verify";
  } else if (step === "queued") {
    hint = "plan";
  } else if (step === "plan" && nonempty(active(t))) {
    hint = nonempty(get(t, "workspace")) ? "dispatch" : "workspace";
  } else if (step === "plan") {
    hint = nonempty(get(t, "projectId")) && !nonempty(get(t, "workspace")) ? "workspace" : "build 或准备审批";
  } else {
    hint = "dispatch 或核实交付后 verify";
  }
  if (len(jobs) === 1 && nonempty(get(next(iter(values2(jobs))), "receipt")) && get(t, "mode") === "report") {
    hint = "核对证据后 act report，传 ref、candidate、result、confirmed=true、reviewed=true、note";
  }
  const pending4 = followup(t);
  if (pending4) n.followup = pending4;
  if (t.repairAccounting?.version === t.version) n.repairRounds = t.rounds;
  if (nonempty(gaps2)) {
    hint = Object.values(gaps2).includes("FAIL") ? "核对实际失败和缺证，仅确认的缺陷进入返工" : "缺少验证条件，补验或 decide BLOCKED，不计返工。条件具备后原单 resume。";
  }
  if (nonempty(get(get(t, "caseReport", {}), "ref")) && equal(at(at(t, "caseReport"), "ref"), get(t, "testRef"))) {
    n["results"] = at(at(t, "caseReport"), "results");
  }
  if (nonempty(active(t)) || nonempty(get(t, "maintenance"))) {
    n["maintenance"] = record(
      (function* () {
        for (const [k, v] of items(entries2(get(t, "maintenance", get(t, "strategy", {}))))) {
          if (!(k !== "index")) continue;
          yield [k, v];
        }
      })()
    );
  }
  if (nonempty(get(t, "reportGaps"))) {
    n["reportGaps"] = at(t, "reportGaps");
  }
  if (at(t, "stage") === "test" && get(t, "mode") === "report") {
    n["reportMode"] = true;
  }
  if (nonempty(get(t, "caseSource"))) {
    n["selection"] = {
      fromItem: at(at(t, "caseSource"), "fromItem"),
      cases: list(at(at(t, "caseSource"), "steps")),
      copyFrom: get(at(t, "caseSource"), "copyFrom")
    };
  }
  if (nonempty(get(t, "casePlan"))) {
    n["caseFile"] = at(at(t, "casePlan"), "file");
  }
  if (nonempty(get(get(t, "caseReport", {}), "file"))) {
    n["reportFile"] = at(at(t, "caseReport"), "file");
  }
  if (nonempty(get(t, "checks"))) {
    n["checks"] = at(t, "checks");
  }
  if (nonempty(get(t, "workspace"))) {
    n["workspace"] = record(
      (function* () {
        for (const k of ["mode", "path", "branch"]) {
          yield [k, get(at(t, "workspace"), k)];
        }
      })()
    );
  }
  if (nonempty(get(t, "requestRef"))) {
    n["replyTo"] = at(t, "requestRef");
  }
  if (nonempty(get(t, "repair"))) {
    n["repair"] = record(
      (function* () {
        for (const k of ["failed", "owner", "cause"]) {
          yield [k, get(at(t, "repair"), k)];
        }
      })()
    );
  }
  if (nonempty(get(t, "approval"))) {
    n["approval"] = get(at(t, "approval"), "step");
  }
  if (nonempty(joint(t))) {
    n["joint"] = joint(t);
  }
  if (nonempty(waits(t))) {
    n["queuedJobs"] = list(waits(t));
  }
  if (nonempty(get(t, "verification"))) {
    n["verification"] = at(at(t, "verification"), "kind");
  }
  if (step === "test" && nonempty(get(t, "testRef")) && !nonempty(gaps2)) {
    hint = "decide";
  }
  if (step === "test" && !nonempty(jobs) && equal(get(t, "tester"), QA) && get(get(t, "build", {}), "validation") === "runtime") {
    n["dataHint"] = "只读不传 dataMode。独立新建传 dataMode=create，自动分配前缀。改已有对象用 write 和真实 data:服务/对象ID。登录另传 accountPool。";
  }
  if (t.integration !== "source" && t.build?.validation !== "source" && nonempty(get(t, "projectId")) && has(["build", "fix", "test"], step) && !nonempty(get(t, "verification")) && (nonempty(get(t, "cases")) || nonempty(get(t, "intakeId")))) {
    issue2 = inspectCoverage(t);
    if (nonempty(issue2)) {
      n["caseIssue"] = issue2;
      if (!nonempty(jobs) && !nonempty(get(t, "approval")) && !nonempty(get(t, "changeDraft")) && !nonempty(waits(t))) {
        hint = "先修正用例定义，再联调或验收";
      }
    }
  }
  const receiptDecision = decision(t);
  const workflow = workflowNext(t.workflow);
  if (workflow) {
    n.workflow = workflow;
    if (n.reviewStep === "workflow" && n.nextAction === "prepare-review")
      hint = "准备流程确认 · " + workflow.step + "。用 approve 提交本步实际材料，等待用户答复。";
    if (!n.awaiting && !n.nextAction && !t.approval && !Object.keys(t.jobs).length && !Object.keys(waits(t)).length && ["plan", "build", "test", "fix"].includes(step)) {
      if (!workflow.reviewStep && workflow.tasks.length && !n.dispatch && !n.devCheck) {
        n.suggestedRoles = [
          ...new Set(workflow.tasks.filter((r) => r.kind !== 1 && r.roleId !== "r0").map((r) => r.role))
        ];
      }
    }
  }
  if (receiptDecision) {
    n.decision = receiptDecision;
    if (!n.awaiting && !n.nextAction && !t.approval && receiptDecision.action === "review")
      hint = receiptDecision.reason;
  }
  const pendingNotice = Object.entries(t.jobs).find(
    ([, job2]) => job2.notice?.state === "pending"
  );
  if (pendingNotice && t.stage === "test") {
    const [job2, j] = pendingNotice;
    n.pendingNotice = {
      action: "resume-notice",
      job: job2,
      ref: j.notice.ref,
      role: j.notice.kind === "restart" ? "研发总负责人" : "测试工程师"
    };
  }
  const healthRows = health(t);
  if (healthRows.length) n.health = healthRows;
  const assist = readyTarget(t);
  if (assist) {
    n.localRestart = assist;
    hint = assist.action;
  }
  return {
    item: at(t, "item"),
    version: at(t, "version"),
    rev: at(t, "rev"),
    stage: step,
    criteria: at(t, "criteria"),
    jobs,
    candidate: get(t, "candidate"),
    head: get(get(t, "workspace", {}), "head"),
    services: records,
    cases: get(t, "cases", {}),
    missing: gaps2,
    next: hint,
    ...n,
    ...preview(t)
  };
}
function qa_note(t) {
  let digest3, msg;
  if (at(t, "stage") !== "test") {
    return "";
  }
  msg = "无需查调度脚本、数据库或全量历史。先验业务主路径，工具报错按提示修正一次仍阻塞就反馈。";
  if (nonempty(required(t))) {
    if (get(t, "mode") === "report" && get(get(t, "strategy", {}), "workType") === "verify") {
      msg = msg + "实测后先 observe after，注销并回收浏览器，再用 $receipt | ConvertTo-Json -Depth 10 -Compress | node $rd test-results $ref 登记一次。receipt 传 results、登录过则附 accountStatus、保留测试对象时附 fixture={name,method:copy或new,retained:布尔,note}。test-results 已关联通知原负责人时不要再次回复，投递状态未知只核实原消息。";
    }
    msg = plus(
      msg,
      nonempty(valid(t)) ? "同一候选补验复用 context.casePlan。" : "仅按本轮目标和 usage 设计用例。若有 context.caseSource，已选步骤可直接沿用，只补新增编号，见 quality-gate 的用例登记示例。传 module、feature、scope（默认 impact，明确全验 full，补验 retest）、preconditions、limits、steps 后执行 node $rd test-plan <原消息ID>，成功再 observe before。原用例不可删减，独立分支使用 extra 分编号，逐项回传。" + stepHelp
    );
  }
  if (get(get(t, "build", {}), "validation") === "runtime") {
    digest3 = nonempty(get(get(t, "build", {}), "runtimeDigest")) ? ";runtimeDigest=$actualDigest" : "";
    msg = plus(
      msg,
      plus(
        "运行前后各登记一次，$ref 为本次原消息 ID，$rd 为上面的 rd.cjs 路径。实测服务 PID 与版本依据，前后保持同一描述。" + (nonempty(digest3) ? "每次独立取实际被测内容 SHA256 小写，和 context.runtimeDigest 比对。" : "") + "PowerShell 示例，后测改为 after。\n@{point='before';runtime=@{pid=$servicePid;deployment=$checkedBuild",
        digest3
      ) + "}} | ConvertTo-Json -Depth 6 -Compress | node $rd observe $ref\n"
    );
  }
  return msg + '仅按本次原消息关联回复，无需读脚本或登记裁决。按 cases 编号和实际渠道逐项回传 results，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，actual 和 evidence 各限500字，脱敏且不带查询串。如 {"C1":{"via":"ui","status":"PASS","actual":"实际结果","evidence":"可复核证据"}}，按实测填写。';
}
function dispatch(exe, t, x, out, apply3) {
  let body, chat, data, f, found, latest, listing, ref, result3, role, route2, subject, tag, tmp;
  route2 = at(out, "route");
  require2(at(route2, "kind") === "bot" && at(route2, "type") === "question", "只处理在用岗位 Bot");
  role = at(x, "role");
  tag = at(x, "event").slice(-10);
  subject = "#" + str(at(t, "item")) + " · " + str(role) + " · " + str(tag) + " · " + str(at(t, "title").slice(0, 22));
  body = str(subject) + "\n" + str(at(x, "note")) + '\n只执行本次范围。先用本条原消息 ID 读取 node "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs" context <原消息ID>，核对版本及资源。终态按 context-manager 关联回复并在岗位聊天写结果。服务有变更或复用时附 services，验收按 cases 回传 results。';
  if (nonempty(active(t))) {
    body = body + "\n仅限本次授权的本地 Git 维护，按 context.maintenance 使用原生 Git。禁止改代码、推送和重启。保留本地修改，原回执列出新 HEAD、变更和核对结果。";
  }
  if (nonempty(get(out, "testData"))) {
    data = at(out, "testData");
    body = plus(
      body,
      plus("\n本轮测试数据前缀 " + at(data, "prefix") + "。", at(data, "scope")) + " 回执列出实际创建的测试对象和保留状态。"
    );
  }
  if (nonempty(get(get(out, "testData", {}), "copyFrom"))) {
    body = plus(
      body,
      "\n优先通过正常页面复制 " + at(at(out, "testData"), "copyFrom") + "。确认本轮副本 ID 和源不同。旧对象不可见或不适用才新建，禁止越权。"
    );
  }
  if (nonempty(get(get(out, "brief", {}), "jointCheck"))) {
    body = body + "\n本轮仅联调，复用服务，按 context.jointCheck 实测。登记 observe 前后观测，回传 smokeStatus、evidence，不交 results、不改代码或服务。";
  } else if (has(ENGINEERS, role) && has(["build", "fix"], at(t, "stage")) && !nonempty(active(t))) {
    if (nonempty(get(get(out, "brief", {}), "regressionRequired"))) {
      body = body + "\n公共逻辑变更，回传 regression，覆盖新行为和既有调用。";
    }
    body = body + "\n若有项目特有操作，终态附 usage 操作说明（按业务需要展开，长内容按场景分段）：入口、前置条件、最小配置、节点出口或交互要点。省略常规控件，不给测试结论。";
  }
  if (nonempty(get(x, "accountPool")) || nonempty(get(out, "account"))) {
    body = body + "\n账号仅用当前派工已分配的身份。遵循 resource-manager 登录规范，禁止打印账号池、原始填充返回值或凭据。终态附 accountStatus，确认注销 logged-out、未登录 unused、未知 unknown、在线未执行 online。";
  }
  if (equal(role, QA)) {
    body = plus(body, "\n" + qa_note(t));
    const gaps2 = x.fullRetest ? void 0 : followup(t);
    if (gaps2)
      body += "\n本轮仅补验 " + gaps2.pending.join("、") + "。沿用已登记计划，不重复 test-plan。按 context.followup 核对运行版本，仅提交缺项 results，既有通过项由系统合并。";
    if (x.accountCount === 2)
      body += "\n仅使用本轮成对分配的两个专用测试身份，分别用独立浏览器正常登录，全部注销后才报 logged-out。";
    if (x.restartCase)
      body += "\n重启用例 " + x.restartCase + " 最后执行。before/after 均填同一 artifact、同一版本说明和各自真实 PID。准备好旧执行后先用原 ref 提交 checkpoint，含 restartReady=true，再向原负责人发阶段回执申请重启。暂停环境操作，负责人选岗，收到续验消息后在原派工继续。不得等外部会话。";
    if (at(t, "stage") === "test") {
      if (gaps2)
        body += "\n完成后先 observe after、注销清理，再用 node $rd test-results $ref 登记缺项及 accountStatus。仍不可观测的项目写 BLOCKED，给出明确原因。";
      body = body + "\n先看 context.usage 和 caseSource。先跑最短可观察路径；副本就绪、首条结果、卡住时用原 ref 记 checkpoint。两次失败换方式仍受阻或五分钟无进展时报告具体障碍，保留现场，继续其他可验项。";
    }
  }
  if (x.restartFor) {
    body += "\n使用 context.localRestart 复核被测本机进程和产物。仅重启该组件，保持启动参数，查业务就绪；不能重新构建、修改配置、操作账号或更新远端。回复原负责人并提交 services、action=restarted 及实际 pid、head、health、state。异常回报，不重复重启。";
  } else if (equal(role, OPS)) {
    body = body + '\n按组件回传 services，如 {"frontend":{"action":"observed","version":"实测版本","pid":1234,"state":"ready","health":"实际就绪依据"}}。只读不更新。健康异常写 degraded/down，未知写 unknown，不凭存活结论建议复用。';
  }
  {
    const _scope = scope(tempfile.TemporaryDirectory({ prefix: "rd-question-" }));
    tmp = _scope.value;
    let _success = true;
    try {
      f = joinPath(Path(tmp), "body.txt");
      f.write_text(body, { encoding: "utf8" });
      result3 = cli(
        exe,
        "orchestration",
        "send",
        "--run",
        at(t, "run"),
        "--type",
        "question",
        "--to",
        at(route2, "to"),
        "--chat",
        at(route2, "chat"),
        "--subject",
        subject,
        "--body-file",
        f
      );
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  ref = get(result3, "messageId");
  if (!nonempty(ref)) {
    return { pending: "核实原消息后 attach，勿重发", subject };
  }
  chat = at(route2, "chat");
  try {
    if (chat === "new") {
      listing = cli(exe, "bot", "chats", "--bot", role);
      found = Array.from(
        (function* () {
          for (const r of items(at(listing, "chats"))) {
            if (!(!nonempty(get(r, "closed")) && !nonempty(get(r, "home")) && equal(
              re.sub(
                "^" + re.escape(MANAGER) + "\\s*[:：]\\s*",
                "",
                first(
                  () => get(r, "title"),
                  () => ""
                )
              ),
              subject
            )))
              continue;
            yield r;
          }
        })()
      );
      require2(equal(at(listing, "bot"), role) && len(found) === 1, "核对新会话标题");
      chat = at(at(found, 0), "id");
    }
    latest = apply3("attach", { job: at(x, "job"), ref, chat }, at(out, "rev"));
    return { ref, chat, tab: get(latest, "tab"), attached: true };
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    return { ref, subject, pending: "已送达，核对本单绑定。未绑定只补 attach，勿重发" };
  }
  return null;
}
function retest(opt, t, x, execute2) {
  let allowed2, db, home2, note, prior, select2;
  require2(
    at(t, "stage") === "queued" && at(t, "mode") === "report" && get(get(t, "strategy", {}), "workType") === "verify" && !nonempty(get(t, "jobs")) && !nonempty(get(t, "smallBatch")) && !nonempty(get(get(t, "review", {}), "steps")) && nonempty(get(t, "relatedItem")) && equal(at(t, "relatedItem"), get(x, "fromItem")) && get(x, "reviewed") === true,
    "仅新受理的关联专项报告适用，请核实授权和版本。中途恢复用 next 补缺失动作"
  );
  allowed2 = /* @__PURE__ */ new Set([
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
  require2(
    within(set(x), allowed2) && has(["create", "read"], get(x, "dataMode")) && (!nonempty(get(x, "copyFrom")) || at(x, "dataMode") === "create"),
    "只读选 read，获准新建或复制时选 create，其他范围走常规派工"
  );
  require2(
    nonempty(re.fullmatch("[a-f0-9]{64}", str(get(x, "runtimeDigest", "")))),
    "先核实实际运行摘要"
  );
  require2(nonempty(get(x, "candidate")) && nonempty(get(x, "job")), "填本轮唯一候选及 job");
  note = safe(get(x, "note"), 1e3);
  home2 = joinPath(Path.home(), ".orca-rd");
  prior = load2(home2, at(x, "fromItem"));
  require2(
    get(prior, "stage") === "done" && equal(get(prior, "environment"), at(t, "environment")) && equal(get(prior, "projectId"), at(t, "projectId")),
    "请使用同项目同环境的已结单测试来源"
  );
  select2 = record(
    (function* () {
      for (const k of items(at(t, "criteria"))) {
        yield [k, k];
      }
    })()
  );
  {
    const _scope = scope(
      contextlib.closing(
        sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
      )
    );
    db = _scope.value;
    let _success = true;
    try {
      selected(db, t, { ...x, select: select2 });
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  function step(action2, payload = {}) {
    let result3;
    result3 = run(opt, { action: action2, rev: at(t, "rev"), ...payload }, execute2);
    t = load2(home2, at(t, "item"));
    require2(equal(at(t, "rev"), at(result3, "rev")), "状态有变，请核对 next");
    return result3;
  }
  step("plan", { note });
  step("workspace", { mode: "runtime" });
  step("build", {
    fromItem: at(x, "fromItem"),
    select: select2,
    note,
    ...nonempty(get(x, "copyFrom")) ? { copyFrom: at(x, "copyFrom") } : {}
  });
  step("verify", {
    candidate: at(x, "candidate"),
    validation: "runtime",
    runtimeDigest: at(x, "runtimeDigest"),
    note
  });
  return step("dispatch", {
    role: QA,
    job: at(x, "job"),
    note,
    dataMode: at(x, "dataMode"),
    environmentMode: "exclusive",
    ...nonempty(get(x, "accountPool")) ? { accountPool: at(x, "accountPool") } : {}
  });
}
function close_report(opt, t, x, execute2) {
  let d, extra2, j, job, note, ref, rows2, summaryText, verdict2;
  require2(
    at(t, "mode") === "report" && nonempty(valid(t)) && get(get(t, "strategy", {}), "workType") === "verify" && !nonempty(get(t, "verification")) && !nonempty(get(t, "smallBatch")) && !nonempty(joint(t)) && has(["test", "done"], at(t, "stage")) && !nonempty(get(t, "checkStop")) && !nonempty(get(t, "approval")) && !nonempty(get(t, "handoffs")) && !nonempty(waits(t)),
    "仅独立专项报告使用 report，研发任务按原流程核验"
  );
  require2(
    get(x, "reviewed") === true && equal(get(x, "candidate"), get(t, "candidate")) && get(x, "confirmed") === true && nonempty(get(x, "ref")),
    "请核实原测评人已结束、原消息、候选和证据"
  );
  ref = at(x, "ref");
  note = safe(get(x, "note"), 320);
  if (nonempty(at(t, "jobs"))) {
    require2(len(at(t, "jobs")) === 1, "其他任务尚未结束");
    [job, j] = next(iter(entries2(at(t, "jobs"))));
    require2(
      equal(get(j, "ref"), ref) && equal(at(j, "role"), QA) && nonempty(get(j, "receipt")),
      "等原测试岗用 test-results 登记完整实测回执"
    );
    rows2 = at(at(j, "receipt"), "results");
  } else {
    require2(
      equal(get(get(t, "caseReport", {}), "ref"), ref) && equal(get(t, "testRef"), ref),
      "回执与交付版本不一致"
    );
    rows2 = at(at(t, "caseReport"), "results");
  }
  d = disposition(t, rows2);
  require2(
    equal(get(x, "result"), at(d, "result")) && at(d, "result") !== "UNTESTED",
    "核验本次真实结果，存在未测项时改走 review 并补验。" + dump(d)
  );
  require2(!has(at(d, "counts"), "UNTESTED"), "存在未测项，请 review 后补验");
  require2(
    !nonempty(get(t, "assessment")) || equal(at(at(t, "assessment"), "result"), at(d, "result")),
    "上轮裁决不一致"
  );
  verdict2 = at(d, "result");
  summaryText = plus(
    plus(
      verdict2 + " · ",
      join2(
        ", ",
        (function* () {
          for (const [k, v] of items(entries2(at(d, "counts")))) {
            yield plus(str(k) + " ", str(v));
          }
        })()
      )
    ) + " · ",
    note
  );
  function step(payload = {}) {
    let out;
    out = run(opt, { ...payload, rev: at(t, "rev") }, execute2);
    t = load2(joinPath(Path.home(), ".orca-rd"), at(t, "item"));
    require2(equal(at(out, "rev"), at(t, "rev")), "进度变化，先核对 next");
    return out;
  }
  if (nonempty(at(t, "jobs"))) {
    step({ action: "review", job, ref, confirmed: true, completed: true, note });
  }
  if (at(t, "stage") === "test") {
    extra2 = {};
    if (verdict2 === "FAIL") {
      extra2["failed"] = sorted(
        [
          new Set(
            (function* () {
              for (const [k, status3] of items(entries2(at(d, "issues")))) {
                if (!(status3 === "FAIL")) continue;
                yield at(at(at(t, "cases"), k), "ac");
              }
            })()
          )
        ],
        {}
      );
    }
    step({
      action: "decide",
      candidate: at(t, "candidate"),
      result: verdict2,
      reviewed: true,
      note,
      evidence: summaryText,
      ...extra2
    });
  }
  if (at(t, "stage") === "done" && !equal(get(t, "synced"), at(t, "rev"))) {
    step({ action: "finish", note: summaryText });
  }
  return {
    item: at(t, "item"),
    stage: at(t, "stage"),
    rev: at(t, "rev"),
    reportFile: at(at(t, "caseReport"), "file"),
    next: equal(get(t, "synced"), at(t, "rev")) ? "已结单，按原消息回复入口一次" : "核实 next",
    ...d
  };
}
function run(opt, request2, execute2) {
  let action2, c, card2, cases, db, dim, final, home2, j, k, key5, me, note, obs, out, parts, prior, result3, rev, row, sent, stopped2, stored, t, value, x;
  home2 = joinPath(Path.home(), ".orca-rd");
  require2(!nonempty(opt.sandbox), "现场操作由真实协调聊天执行，沙盒用离线模拟");
  t = load2(home2, int(opt.arg));
  if (opt.action === "next") {
    const pending4 = Object.keys(t.jobs || {}).filter(
      (k2) => ["unknown", "notified"].includes(t.jobs[k2].notice?.state)
    );
    if (pending4.length && t.run && t.stage === "test") {
      try {
        const inbox = cli(
          opt.orca,
          "orchestration",
          "inbox",
          "--run",
          t.run,
          "--full",
          "--limit",
          "100"
        );
        if (Array.isArray(inbox.messages)) {
          for (const job of pending4)
            inspectNotification(String(joinPath(home2, "state.sqlite")), t.item, job, inbox.messages);
          t = load2(home2, t.item);
        }
      } catch {
      }
    }
    result3 = status2(t);
    if (nonempty(get(t, "projectId")) && !has(CLOSED, at(t, "stage"))) {
      {
        const _scope = scope(
          contextlib.closing(
            sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
          )
        );
        db = _scope.value;
        let _success = true;
        try {
          stopped2 = stopped(db, t);
          if (nonempty(stopped2)) {
            result3["stopNotice"] = { operations: stopped2, next: "先反馈，条件改变后传 correction 简述变化" };
          }
          if (!nonempty(allowed(db, t))) {
            result3["cardNotice"] = "核实原卡状态与归属。已获恢复指令时先更新原卡进度，勿新开单。";
          }
          if (!equal(
            guides(at(registry(db, at(t, "projectId")), "root")),
            get(t, "skillVersion")
          )) {
            result3["guideNotice"] = "无在途且核实变化后 act guides，传 reviewed=true 与 note";
          }
        } catch (error) {
          _success = false;
          throw error;
        } finally {
          _scope.finish(_success);
        }
      }
    }
    return result3;
  }
  require2(isKind(request2, "dict"), "传一个 JSON 对象");
  x = { ...request2 };
  action2 = pop(x, "action", null);
  if (action2 === "resume-notice") {
    const job = val(x, "job"), ref = val(x, "ref");
    const notice = t.jobs?.[job]?.notice;
    if (!notice || notice.ref !== ref || notice.state !== "pending")
      throw new ValueError("仅允许继续本次未发送的通知");
    const chat = notice.kind === "restart" ? identity2(opt.orca)[0] : cli(opt.orca, "bot", "chats", "--bot", QA).chats?.find((c2) => c2.self);
    if (!chat || chat.home || chat.closed || chat.id !== notice.from)
      throw new ValueError("仅原会话可续发未发送的通知");
    return {
      item: t.item,
      continuation: deliverNotice(
        String(joinPath(home2, "state.sqlite")),
        t.item,
        job,
        ref,
        notice.kind,
        chat.id,
        (...args) => cli(opt.orca, ...args),
        (current2) => manager_item(opt.orca, current2, true)
      )
    };
  }
  if (action2 === "joint" && nonempty(get(t, "cases"))) {
    requireCoverage(t);
  }
  if (action2 === "joint") {
    require2(
      equal(setdefault(x, "role", owner(t)), owner(t)),
      "按页面或接口自动选择联调负责人"
    );
    update(x, { jointCheck: true, environmentMode: "exclusive" });
    setdefault(x, "note", "原岗复用本机服务验证主路径，回传联调证据");
    action2 = "dispatch";
  }
  require2(
    has(ACTIONS, action2) || has(["report", "retest"], action2),
    "可用 joint, retest, report, " + join2(", ", ACTIONS)
  );
  require2(
    !nonempty(
      intersect(
        set(x),
        /* @__PURE__ */ new Set([
          "op",
          "item",
          "event",
          "version",
          "coordinatorChat",
          "run",
          "source",
          "target",
          "parentRef"
        ])
      )
    ),
    "勿传底层事件字段"
  );
  rev = pop(x, "rev", at(t, "rev"));
  require2(equal(rev, at(t, "rev")), "事项已变化，读 next 核对当前进度");
  require2(
    nonempty(get(t, "coordinatorChat")) && nonempty(get(t, "run")),
    "先用 coord.cjs init 绑定原卡及 Run"
  );
  if (action2 === "retest") {
    return retest(opt, t, x, execute2);
  }
  if (action2 === "report") {
    return close_report(opt, t, x, execute2);
  }
  function apply3(op, fields2, revision) {
    let payload;
    payload = {
      ...fields2,
      item: at(t, "item"),
      event: uuid.uuid4().hex,
      op,
      version: at(t, "version"),
      rev: revision
    };
    if (op === "reserve") {
      x["event"] = at(payload, "event");
    }
    return execute2({ action: "apply", arg: dump(payload), sandbox: null, orca: opt.orca, precheck: false });
  }
  if (action2 === "workspace" && nonempty(active(t))) {
    setdefault(x, "branch", at(at(t, "strategy"), "branch"));
    setdefault(x, "mode", "write");
  }
  if (action2 === "build" && has(x, "fromItem")) {
    if (!has(x, "select")) {
      x["select"] = record(
        (function* () {
          for (const k2 of items(at(t, "criteria"))) {
            yield [k2, k2];
          }
        })()
      );
    }
    if (isKind(get(x, "select"), "list")) {
      x["select"] = record(
        (function* () {
          for (const k2 of items(at(x, "select"))) {
            yield [k2, k2];
          }
        })()
      );
    }
    {
      const _scope = scope(
        contextlib.closing(
          sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
        )
      );
      db = _scope.value;
      let _success = true;
      try {
        prior = selected(db, t, x);
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
    require2(
      !nonempty(intersection(set(at(prior, "cases")), get(x, "cases", {}))),
      "新用例须用不同编号"
    );
    x["cases"] = { ...at(prior, "cases"), ...get(x, "cases", {}) };
  }
  if (action2 === "build" && nonempty(active(t))) {
    require2(
      nonempty(false),
      "维护不走 build 或验收，绑定 workspace 后直接 dispatch 给一名开发工程师"
    );
  }
  if (action2 === "build" && nonempty(get(t, "projectId")) && get(x, "verification", "independent") === "independent") {
    cases = { ...get(t, "cases", {}), ...get(x, "cases", {}) };
    if (x.integration !== "source") requireCoverage({ ...t, cases });
  }
  if (action2 === "dispatch") {
    require2(has(SPECIALISTS, get(x, "role")), "请用在用岗位");
    require2(
      !(equal(at(x, "role"), QA) && has(["build", "fix"], at(t, "stage")) && !nonempty(get(t, "verification"))),
      "独立测试先 verify 确定候选再 dispatch，未发送"
    );
    require2(
      len(get(x, "note", "")) <= 1e3,
      "派工说明超过 1000 字，删去 context 已有的用例、环境和工具模板；只传目标与边界"
    );
    safe(get(x, "note"), 1e3);
    require2(
      !nonempty(get(at(t, "jobs"), get(x, "job"))),
      "岗位在途，核对 next 和原消息，不重发"
    );
    {
      const _scope = scope(
        contextlib.closing(
          sqlite3.connect(joinPath(home2, "state.sqlite").as_uri() + "?mode=ro", { uri: true })
        )
      );
      db = _scope.value;
      let _success = true;
      try {
        sent = db.execute(
          "SELECT 1 FROM events WHERE item=? AND json_extract(data,'$.op')='attach' AND json_extract(data,'$.job')=? LIMIT 1",
          [at(t, "item"), get(x, "job")]
        ).fetchone();
        require2(
          !nonempty(sent) || equal(get(get(get(t, "handoffs", {}), at(x, "role"), {}), "job"), get(x, "job")),
          "该 job 已派过，先核对原回执。仅新一轮复验或明确补验使用新 job。"
        );
      } catch (error) {
        _success = false;
        throw error;
      } finally {
        _scope.finish(_success);
      }
    }
    if (x.restartFor) setdefault(x, "environmentMode", "exclusive");
    if (equal(at(x, "role"), OPS)) {
      setdefault(x, "environmentMode", "read");
      require2(
        has(["build", "fix", "diagnose"], at(t, "stage")) || !!x.restartFor,
        "实施岗须先 build。已有运行信息只需复核，不必重派"
      );
      require2(
        !nonempty(get(x, "resources")) && !nonempty(get(x, "dataMode")),
        "实施岗自动关联本机资源，去掉 resources 和 dataMode，更新时指定 environmentMode=exclusive"
      );
    }
  }
  if (action2 === "review") {
    stored = get(get(at(t, "jobs"), get(x, "job"), {}), "receipt");
    if (nonempty(stored) && nonempty(get(x, "completed"))) {
      for ([k, value] of items(entries2(stored))) {
        require2(equal(setdefault(x, k, value), value), "原岗已登记回执，禁止重新转录或覆盖");
      }
    }
    if (has(x, "usage")) {
      usage_text(at(x, "usage"));
    }
    j = get(at(t, "jobs"), get(x, "job"));
    if (nonempty(j) && nonempty(get(j, "account")) && !has(x, "accountStatus")) {
      require2(
        nonempty(false),
        "请按原岗位回执填 accountStatus：确认注销 logged-out，未登录 unused，未知 unknown，账号在线且未执行 online。不要猜测或打印账号。"
      );
    }
    require2(
      nonempty(j) && nonempty(get(j, "ref")) && equal(at(j, "ref"), get(x, "ref")) && get(x, "confirmed") === true && isKind(get(x, "completed"), "bool"),
      "按原 job、ref 核实结束，传 confirmed=true 和 completed 布尔值"
    );
  }
  if (action2 === "decide") {
    require2(
      nonempty(get(x, "candidate")) && equal(at(x, "candidate"), get(t, "candidate")),
      "按本轮实际 candidate 裁决"
    );
    require2(get(x, "reviewed") === true, "核实实际证据后传 reviewed=true");
    x["evidence"] = summary(t, get(x, "evidence"));
    setdefault(x, "independent", !bool(get(t, "verification")));
    if (get(x, "result") === "PASS") {
      require2(!nonempty(gaps(t)), "缺少用例证据 " + dump(gaps(t)));
      if (nonempty(get(t, "cases"))) {
        require2(
          equal(
            set(
              (function* () {
                for (const c2 of items(values2(at(t, "cases")))) {
                  yield at(c2, "ac");
                }
              })()
            ),
            set(at(t, "criteria"))
          ),
          "仍有验收项未定义用例，核对本轮范围"
        );
        if (!nonempty(get(x, "observations"))) {
          obs = {};
          for ([key5, c] of items(entries2(at(t, "cases")))) {
            row = at(at(at(t, "caseReport"), "results"), key5);
            dim = get({ ui: "flow", api: "logic", data: "logic" }, at(row, "via"), "result");
            parts = setdefault(obs, at(c, "ac"), {});
            parts[dim] = strip(
              plus(
                plus(plus(get(parts, dim, "") + " ", key5) + " ", at(row, "actual")) + " ",
                at(row, "evidence")
              )
            );
            if (len(at(parts, dim)) > 500) {
              parts[dim] = "详见本次逐项实测回执 " + at(at(t, "caseReport"), "ref");
            }
          }
          x["observations"] = obs;
        }
      }
      if (nonempty(get(t, "cases")) && equal(
        set(
          (function* () {
            for (const c2 of items(values2(at(t, "cases")))) {
              yield at(c2, "ac");
            }
          })()
        ),
        set(at(t, "criteria"))
      )) {
        setdefault(x, "passed", at(t, "criteria"));
      }
    }
  }
  if (action2 === "verify" && get(get(t, "workspace", {}), "mode") === "runtime" && !nonempty(get(x, "runtimeDigest"))) {
    require2(nonempty(false), "纯运行验收需要 runtimeDigest，按实际被测组件版本计算 SHA256 后传入");
  }
  if (action2 === "finish") {
    require2(
      at(t, "stage") === "done" && !nonempty(get(t, "externalClosure")) && !nonempty(at(t, "jobs")) && !nonempty(waits(t)) && !nonempty(get(t, "checkStop")) && !nonempty(get(t, "handoffs")) && !nonempty(get(t, "approval")),
      "尚未完成裁决或仍有在途资源"
    );
    require2(equal(set(x), /* @__PURE__ */ new Set(["note"])), "只传已核实的结单摘要 note");
    note = safe(summary(t, at(x, "note")), 500);
    me = at(identity2(opt.orca), 0);
    require2(
      equal(at(me, "id"), at(t, "coordinatorChat")) && !nonempty(get(me, "home")),
      "仅原协调聊天可结单"
    );
    card2 = at(cli(opt.orca, "bot", "item", "show", at(t, "item")), "item");
    require2(
      equal(at(card2, "number"), at(t, "item")) && equal(at(at(card2, "chat"), "id"), at(me, "id")) && equal(at(card2, "title"), at(t, "title")),
      "原卡已变更"
    );
    if (at(card2, "status") !== "done") {
      require2(
        has(["in-progress", "in_progress"], at(card2, "status")) && equal(at(load2(home2, at(t, "item")), "rev"), rev),
        "先核对原卡状态及版本"
      );
      cli(
        opt.orca,
        "bot",
        "item",
        "set",
        at(t, "item"),
        "--expected-version",
        at(card2, "version"),
        "--status",
        "done",
        "--comment",
        note
      );
      card2 = at(cli(opt.orca, "bot", "item", "show", at(t, "item")), "item");
      require2(at(card2, "status") === "done", "核对原生卡状态，勿重复写评论");
    }
    x = { nativeVersion: at(card2, "version") };
  }
  out = apply3(at(ACTIONS, action2), x, rev);
  result3 = record(
    (function* () {
      for (const k2 of [
        "queued",
        "wake",
        "ready",
        "cardNotice",
        "cardUpdate",
        "reviewSignal",
        "guideNotice",
        "cleanupNotice",
        "cleaned",
        "tab"
      ]) {
        if (!has(out, k2)) continue;
        yield [k2, at(out, k2)];
      }
    })()
  );
  if (action2 === "plan" && !nonempty(get(out, "approval"))) {
    card2 = at(cli(opt.orca, "bot", "item", "show", at(t, "item")), "item");
    require2(
      equal(at(at(card2, "chat"), "id"), at(t, "coordinatorChat")) && equal(at(card2, "title"), at(t, "title")),
      "已计划，核实原卡身份"
    );
    if (at(card2, "status") === "planned" && !nonempty(get(t, "startedNative"))) {
      cli(
        opt.orca,
        "bot",
        "item",
        "set",
        at(t, "item"),
        "--expected-version",
        at(card2, "version"),
        "--status",
        "in-progress",
        "--comment",
        at(x, "note")
      );
      card2 = at(cli(opt.orca, "bot", "item", "show", at(t, "item")), "item");
    }
    if (replace(at(card2, "status"), "_", "-") === "in-progress") {
      apply3("sync", { nativeVersion: at(card2, "version") }, at(out, "rev"));
    }
  }
  if (action2 === "dispatch" && !nonempty(get(out, "queued"))) {
    try {
      result3["delivery"] = dispatch(opt.orca, t, x, out, apply3);
    } catch (_caught) {
      if (_caught instanceof Exit) throw _caught;
      const exc = _caught;
      result3["delivery"] = {
        pending: "保留预留。先查原消息及收件人，禁止重发",
        reason: getattr(exc, "code", errorName(exc)),
        tag: at(x, "event").slice(-10)
      };
    }
  }
  final = load2(home2, at(t, "item"));
  if (out.continuation) result3.continuation = out.continuation;
  if (action2 === "finish" && nonempty(get(final, "requestRef"))) {
    result3["replyHint"] = "核实以原 requestRef 关联回复入口一次，勿重复发送";
  }
  return { ...status2(final), ...result3 };
}

// scheduler/recover_all.ts
var OUTCOMES = ["continued", "running", "waiting", "blocked", "done"];
var PREFIX = "recovery-notice:";
function ledger2(write = false) {
  return ledger(HOME, write);
}
function inventory3(exe) {
  let args, card2, cards, cursor, n, owner2, page, seen;
  args = ["bot", "item", "list", "--bot", MANAGER, "--all", "--limit", "100"];
  cards = {};
  seen = set();
  owner2 = null;
  cursor = null;
  while (nonempty(true)) {
    page = cli(exe, ...items(args), ...items(nonempty(cursor) ? ["--cursor", cursor] : []));
    need(
      equal(at(page, "botName"), MANAGER) && nonempty(at(page, "botId")) && (!nonempty(owner2) || equal(owner2, at(page, "botId"))),
      "负责人身份发生变化"
    );
    owner2 = at(page, "botId");
    for (card2 of items(at(page, "items"))) {
      n = at(card2, "number");
      need(isKind(n, "int") && n > 0 && !has(cards, n), "分页存在重复或无效事项，请重新只读核对");
      cards[n] = card2;
    }
    cursor = first(
      () => get(page, "nextCursor"),
      () => get(page, "cursor")
    );
    if (!nonempty(cursor)) {
      return [owner2, cards];
    }
    need(!has(seen, cursor), "原生事项分页游标重复");
    add(seen, cursor);
  }
  return null;
}
function check_owner(db, owner2) {
  let row;
  row = db.execute("SELECT data FROM config WHERE name='bot'").fetchone();
  need(!nonempty(row) || equal(at(row, 0), owner2), "台账属于其他负责人，请核对本机团队");
  return null;
}
function signature2(t) {
  return [get(t, "coordinatorChat"), at(t, "run"), at(t, "version"), at(t, "rev")];
}
function disposition2(db, t, card2, owner2, live, data) {
  let assigned, chat, dest, stage, status3, versions2;
  stage = at(t, "stage");
  chat = get(t, "coordinatorChat");
  if (has(CLOSED, stage)) {
    return ["review", "本地已结，核对原生状态或待回收工作区"];
  }
  if (has(HOLD, stage) || nonempty(get(t, "recoveryLimit"))) {
    return ["hold", get(PHASES, stage, stage)];
  }
  if (!has(PHASES, stage)) {
    return ["review", "阶段未知"];
  }
  if (!nonempty(card2) || !equal(at(card2, "number"), at(t, "item"))) {
    return ["review", "缺少对应原生卡"];
  }
  assigned = first(
    () => get(card2, "assignee"),
    () => ({})
  );
  if (!equal(
    get(
      first(
        () => get(card2, "owner"),
        () => ({})
      ),
      "botId"
    ),
    owner2
  ) || !equal(get(assigned, "botId"), owner2) || get(assigned, "kind") !== "bot") {
    return ["review", "卡片归属或指派不符"];
  }
  dest = first(
    () => get(card2, "chat"),
    () => ({})
  );
  if (!nonempty(chat) || !has(live, chat) || !equal(get(dest, "id"), chat) || nonempty(get(dest, "gone"))) {
    return ["review", "原协调会话未确认或已变更"];
  }
  if (!nonempty(at(t, "run"))) {
    return ["review", "未绑定 Run，先查已有记录"];
  }
  if (!equal(get(card2, "title"), at(t, "title"))) {
    return ["review", "原生标题变化"];
  }
  if (nonempty(get(card2, "snoozedUntil")) && at(card2, "snoozedUntil") > time.time() * 1e3) {
    return ["hold", "原生事项暂缓"];
  }
  status3 = replace(get(card2, "status", ""), "_", "-");
  if (has(["needs-you", "canceled", "done"], status3)) {
    return ["hold", "原生 " + status3];
  }
  if (status3 === "planned" && (stage !== "queued" || nonempty(get(t, "startedNative")))) {
    return ["hold", "原生计划中，核实暂停"];
  }
  if (status3 === "waiting" && !nonempty(waits(t)) && !nonempty(get(t, "workspaceWait"))) {
    return ["hold", "等待外部条件"];
  }
  if (!has(["in-progress", "planned", "waiting"], status3)) {
    return ["review", "原生状态未知"];
  }
  if (!isKind(get(card2, "version"), "int") || at(card2, "version") < 1) {
    return ["review", "原生版本未知"];
  }
  versions2 = Array.from(
    (function* () {
      for (const x of [
        get(t, "nativeVersion"),
        get(native(db, at(t, "item")), "nativeVersion")
      ]) {
        if (!(x !== null)) continue;
        yield x;
      }
    })()
  );
  if (any(
    (function* () {
      for (const v of items(versions2)) {
        yield v > at(card2, "version");
      }
    })()
  )) {
    return ["review", "原生版本过旧"];
  }
  if (get(t, "nativeVersion") !== null && !equal(at(card2, "version"), at(t, "nativeVersion"))) {
    return ["review", "原生卡有未核实的更新，先比对活动与原单"];
  }
  if (status3 === "planned" && (!nonempty(versions2) || !equal(at(card2, "version"), get(t, "nativeVersion")))) {
    return ["review", "原生计划状态未同步，先辨明是否主动暂停"];
  }
  if (nonempty(prerequisites(t, data)) && !nonempty(at(t, "jobs")) && !nonempty(get(t, "checkStop"))) {
    return ["hold", "等待前置事项或版本确认"];
  }
  return ["inspect", "仅通知原协调者核对在途、检查点和实际结果"];
}
function classify(db, t, card2, owner2, live, data) {
  let n, reason, rec, result3, status3;
  n = at(t, "item");
  [status3, reason] = disposition2(db, t, card2, owner2, live, data);
  result3 = {
    item: n,
    stage: at(t, "stage"),
    rev: at(t, "rev"),
    status: status3,
    reason,
    jobs: len(at(t, "jobs")),
    unattached: sum(
      (function* () {
        for (const j of items(values2(at(t, "jobs")))) {
          yield !nonempty(get(j, "ref"));
        }
      })()
    ),
    checkStop: len(get(t, "checkStop", {}))
  };
  const handoffs = health(t);
  if (handoffs.length) result3.handoffs = handoffs;
  const next2 = decision(t);
  if (next2) result3.decision = next2;
  rec = get2(db, plus(PREFIX, str(n)));
  if (nonempty(rec) && at(rec, "status") !== "resolved") {
    update(result3, { notice: at(rec, "notice"), noticeStatus: at(rec, "status") });
    if (nonempty(get(rec, "message"))) {
      result3["message"] = at(rec, "message");
    }
    if (nonempty(get(rec, "outcome"))) {
      result3["outcome"] = at(rec, "outcome");
    }
    if (status3 === "inspect") {
      if (has(["verify", "notified"], at(rec, "status")) && (!equal(at(rec, "signature"), signature2(t)) || !equal(at(rec, "nativeVersion"), at(card2, "version")))) {
        update(result3, { status: "review", reason: "原通知已过期，核实原消息后处理" });
      } else {
        update(result3, { status: at(rec, "status"), reason: "已有恢复记录，请核实原消息和回执" });
      }
    }
  }
  return result3;
}
function discover(owner2, cards, live) {
  let a, bound2, c, card2, cleanup2, closed, data, db, items2, known, n, pending4, raw, rec, starting, t, temporary;
  {
    const _scope = scope(ledger2());
    db = _scope.value;
    let _success = true;
    try {
      check_owner(db, owner2);
      data = rows(db);
      known = new Set(
        (function* () {
          for (const t2 of items(data)) {
            yield at(t2, "item");
          }
        })()
      );
      bound2 = new Set(
        (function* () {
          for (const t2 of items(data)) {
            yield get(t2, "intakeId");
          }
        })()
      );
      starting = [];
      for ([raw] of items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
        a = json.loads(raw);
        if (!has(bound2, at(a, "intakeId"))) {
          starting.push(
            record(
              (function* () {
                for (const k of ["intakeId", "delivery", "coordinatorChat", "sentRef"]) {
                  if (!has(a, k)) continue;
                  yield [k, at(a, k)];
                }
              })()
            )
          );
        }
      }
      items2 = [];
      closed = 0;
      for (t of items(data)) {
        card2 = get(cards, at(t, "item"));
        temporary = first(
          () => get(t, "temporary"),
          () => get(t, "workspace"),
          () => ({})
        );
        cleanup2 = chain(
          () => get(temporary, "kind") === "temporary",
          () => !nonempty(get(temporary, "removed"))
        );
        if (has(CLOSED, at(t, "stage")) && !nonempty(cleanup2) && (!nonempty(card2) || equal(get(card2, "status"), at(t, "stage")))) {
          rec = get2(db, plus(PREFIX, str(at(t, "item"))), {});
          if (!has(["verify", "notified", "checking"], get(rec, "status"))) {
            closed = closed + 1;
            continue;
          }
        }
        items2.push(classify(db, t, card2, owner2, live, data));
      }
      for ([n, c] of items(entries2(cards))) {
        if (!has(known, n) && !has(CLOSED, get(c, "status"))) {
          items2.push({ item: n, status: "review", reason: "仅原生事项，核实原聊天，不重复建单" });
        }
      }
      pending4 = [];
      for ([raw] of items(db.execute("SELECT data FROM config WHERE name LIKE ?", [PREFIX + "%"]))) {
        rec = json.loads(raw);
        if (at(rec, "status") === "reported" && !nonempty(get(rec, "confirmed"))) {
          pending4.push(
            record(
              (function* () {
                for (const k of ["item", "notice", "message", "outcome", "updated"]) {
                  yield [k, at(rec, k)];
                }
              })()
            )
          );
        }
      }
      return { items: items2, starting, closed, pendingReports: pending4 };
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return null;
}
function send(exe, n, record8) {
  let f, ids, path2, receipt2, text2, token;
  token = at(record8, "notice");
  text2 = "[RD-RECOVER] #" + str(n) + " 恢复核对，notice=" + str(token) + "。只处理本单，不分流。先读 task-recovery 的全局恢复流程，使用本条原始消息 ID 执行 take。仅领取成功后核实原 Run、在途、检查点及副作用，按原授权补缺。结果不明不重放。finish 后按本条消息关联回复一次真实结论。";
  path2 = joinPath(Path(tempfile.gettempdir()), "rd-recover-" + token + ".txt");
  {
    const _scope = scope(path2.open("x", { encoding: "utf8" }));
    f = _scope.value;
    let _success = true;
    try {
      f.write(text2);
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  receipt2 = cli(
    exe,
    "orchestration",
    "send",
    "--to",
    "bot:" + MANAGER,
    "--chat",
    at(at(record8, "signature"), 0),
    "--type",
    "question",
    "--subject",
    "核对 #" + str(n) + " 中断现场",
    "--body-file",
    path2
  );
  ids = set(re.findall("\\bmsg_[\\w-]+", json.dumps(receipt2)));
  need(len(ids) === 1, "发送结果待核对");
  path2.unlink({ missing_ok: true });
  return pop(ids);
}
function notify_one(exe, n, owner2, home2, listed, rev) {
  let actor, card2, current2, data, db, key5, live, message, rec, row, t;
  [actor, live] = identity2(exe);
  need(nonempty(at(actor, "home")) && equal(at(actor, "id"), home2), "入口已变更");
  card2 = at(cli(exe, "bot", "item", "show", n), "item");
  key5 = plus(PREFIX, str(n));
  {
    const _scope = scope(ledger2(true));
    db = _scope.value;
    let _success = true;
    try {
      check_owner(db, owner2);
      data = rows(db);
      t = next(
        (function* () {
          for (const t2 of items(data)) {
            if (!equal(at(t2, "item"), n)) continue;
            yield t2;
          }
        })(),
        null
      );
      need(nonempty(t) && equal(at(t, "rev"), rev), "扫描后台账已变化");
      row = classify(db, t, card2, owner2, subtract(live, /* @__PURE__ */ new Set([home2])), data);
      if (at(row, "status") !== "inspect") {
        return row;
      }
      need(equal(at(card2, "version"), at(listed, "version")), "扫描后原生版本已变化");
      rec = {
        item: n,
        status: "verify",
        notice: uuid.uuid4().hex,
        signature: signature2(t),
        owner: owner2,
        nativeVersion: at(card2, "version"),
        at: now()
      };
      put(db, key5, rec);
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  try {
    message = send(exe, n, rec);
  } catch (_caught) {
    if (_caught instanceof Exit) throw _caught;
    return {
      ...row,
      status: "verify",
      notice: at(rec, "notice"),
      reason: "投递结果未知，先核对原消息，禁止重发"
    };
  }
  {
    const _scope = scope(ledger2(true));
    db = _scope.value;
    let _success = true;
    try {
      current2 = get2(db, key5);
      need(equal(at(current2, "notice"), at(rec, "notice")), "恢复批次已变更");
      if (at(current2, "status") === "verify") {
        update(current2, { status: "notified", message });
        put(db, key5, current2);
      }
      if (nonempty(get(current2, "outcome"))) {
        row["outcome"] = at(current2, "outcome");
      }
      return {
        ...row,
        status: at(current2, "status"),
        notice: at(rec, "notice"),
        message,
        reason: "原协调者回执为准"
      };
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return null;
}
function inspect_all(exe, notify2, item = null) {
  let cards, chats, i, live, me, n, owner2, result3, row;
  if (nonempty(notify2)) {
    ;
    [me, live] = identity2(exe);
    need(nonempty(at(me, "home")), "仅研发总负责人 Home 可发起全局恢复");
    discard(live, at(me, "id"));
  } else {
    chats = at(cli(exe, "bot", "chats", "--bot", MANAGER), "chats");
    live = new Set(
      (function* () {
        for (const c of items(chats)) {
          if (!(!nonempty(get(c, "closed")) && !nonempty(get(c, "home")))) continue;
          yield at(c, "id");
        }
      })()
    );
  }
  ;
  [owner2, cards] = inventory3(exe);
  result3 = discover(owner2, cards, live);
  if (nonempty(notify2)) {
    for ([i, row] of items(enumerate(at(result3, "items")))) {
      if (at(row, "status") !== "inspect" || item !== null && !equal(item, at(row, "item"))) {
        continue;
      }
      n = at(row, "item");
      try {
        at(result3, "items")[i] = notify_one(exe, n, owner2, at(me, "id"), at(cards, n), at(row, "rev"));
      } catch (_caught) {
        if (_caught instanceof Exit) throw _caught;
        update(row, { status: "review", reason: "核对失败或记录变化，先 scan 查明投递状态" });
      }
    }
  }
  return {
    ...result3,
    counts: {
      ...Counter(
        (function* () {
          for (const r of items(at(result3, "items"))) {
            yield at(r, "status");
          }
        })()
      )
    }
  };
}
function transition(args) {
  let card2, db, info, key5, live, me, n, prior, reason, rec, response, run2, sig, state, states, t;
  n = args.item;
  key5 = plus(PREFIX, str(n));
  [me, live] = identity2(args.orca);
  {
    const _scope = scope(ledger2());
    db = _scope.value;
    let _success = true;
    try {
      prior = get2(db, key5);
      need(nonempty(prior) && equal(at(prior, "notice"), args.notice), "通知已失效或不存在");
      need(
        nonempty(
          has(["resolve", "confirm"], args.action) ? at(me, "home") : chain(
            () => !nonempty(at(me, "home")),
            () => equal(at(me, "id"), at(at(prior, "signature"), 0))
          )
        ),
        "非本次恢复所属聊天"
      );
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  if (args.action === "take" || args.action === "resolve" && args.proof === "stale") {
    card2 = at(cli(args.orca, "bot", "item", "show", n), "item");
  }
  if (args.action === "take") {
    run2 = at(at(prior, "signature"), 1);
    response = cli(args.orca, "orchestration", "run-show", "--id", run2);
    info = get(response, "run", response);
    need(
      equal(
        first(
          () => get(info, "runId"),
          () => get(info, "id")
        ),
        run2
      ),
      "原 Run 不符"
    );
  }
  {
    const _scope = scope(ledger2(true));
    db = _scope.value;
    let _success = true;
    try {
      rec = get2(db, key5);
      need(nonempty(rec) && equal(at(rec, "notice"), args.notice), "通知已更新");
      check_owner(db, at(rec, "owner"));
      t = at(tickets(db), n);
      sig = signature2(t);
      need(
        equal(sig.slice(0, 3), at(rec, "signature").slice(0, 3)) || has(["resolve", "confirm"], args.action),
        "原单、Run 或版本已变化"
      );
      if (args.action === "take") {
        need(has(["verify", "notified"], at(rec, "status")), "已领取或结案，不重复执行");
        need(
          nonempty(re.fullmatch("msg_[\\w-]+", args.message)) && equal(get(rec, "message", args.message), args.message),
          "需使用本次真实消息 ID"
        );
        need(
          equal(sig, at(rec, "signature")) && equal(at(card2, "version"), at(rec, "nativeVersion")),
          "投递后状态变化，重新核对"
        );
        [state, reason] = disposition2(db, t, card2, at(rec, "owner"), live, rows(db));
        need(state === "inspect", reason);
        update(rec, { status: "checking", message: args.message });
      } else if (args.action === "finish") {
        need(at(rec, "status") === "checking", "未领取或已报告");
        need(args.outcome !== "done" || at(t, "stage") === "done", "尚未完成验收");
        need(
          !has(["continued", "running"], args.outcome) || !has(union(HOLD, CLOSED), at(t, "stage")),
          "暂停或已结，不能报告续跑"
        );
        if (args.outcome === "running") {
          need(
            any(
              (function* () {
                for (const j of items(values2(at(t, "jobs")))) {
                  yield get(j, "ref");
                }
              })()
            ),
            "缺少在途执行引用"
          );
        }
        if (args.outcome === "continued") {
          need(
            !equal(sig, at(rec, "signature")) && !nonempty(get(t, "checkStop")) && all(
              (function* () {
                for (const j of items(values2(at(t, "jobs")))) {
                  yield get(j, "ref");
                }
              })()
            ),
            "缺少续办进度或仍有待查派工"
          );
        }
        update(rec, { status: "reported", outcome: args.outcome, signature: sig });
      } else if (args.action === "confirm") {
        need(
          at(rec, "status") === "reported" && equal(args.message, at(rec, "message")),
          "原恢复回执不匹配"
        );
        rec["confirmed"] = true;
      } else {
        states = {
          absent: /* @__PURE__ */ new Set(["verify"]),
          stopped: /* @__PURE__ */ new Set(["verify", "notified", "checking"]),
          settled: /* @__PURE__ */ new Set(["reported"]),
          stale: /* @__PURE__ */ new Set(["verify", "notified"])
        };
        need(has(at(states, args.proof), at(rec, "status")), "复核结论与原通知状态不符");
        if (args.proof === "stopped" && at(rec, "status") === "verify") {
          need(
            nonempty(
              re.fullmatch(
                "msg_[\\w-]+",
                first(
                  () => args.message,
                  () => ""
                )
              )
            ),
            "需补充核实过的原消息 ID"
          );
          rec["message"] = args.message;
        }
        if (args.proof === "settled") {
          need(nonempty(get(rec, "confirmed")), "先核实并确认上轮报告");
        }
        if (args.proof === "stale") {
          need(
            !equal(sig, at(rec, "signature")) || equal(at(card2, "number"), n) && !equal(at(card2, "version"), at(rec, "nativeVersion")),
            "通知未失效，请核实真实投递状态"
          );
        }
        update(rec, { status: "resolved", proof: args.proof });
      }
      rec["updated"] = now();
      put(db, key5, rec);
      return {
        item: n,
        status: at(rec, "status"),
        ...record(
          (function* () {
            for (const k of ["message", "outcome"]) {
              if (!has(rec, k)) continue;
              yield [k, at(rec, k)];
            }
          })()
        )
      };
    } catch (error) {
      _success = false;
      throw error;
    } finally {
      _scope.finish(_success);
    }
  }
  return null;
}

// scheduler/cli.ts
var import_node_path3 = require("node:path");
function options4(args) {
  const fields2 = {}, pos = [];
  for (let i = 0; i < args.length; i++) {
    const key5 = args[i];
    if (!key5.startsWith("--")) pos.push(key5);
    else if (key5 === "--precheck" || key5 === "--apply") fields2[key5.slice(2)] = true;
    else {
      ensure(
        ["--orca", "--sandbox", "--item", "--notice", "--message", "--outcome", "--proof", "--rev"].includes(
          key5
        ) && args[i + 1],
        "请检查命令参数"
      );
      fields2[key5.slice(2)] = args[++i];
    }
  }
  ensure(pos.length > 0 && pos.length <= 2, "请指定调度命令与事项或原消息编号");
  return {
    ...fields2,
    action: pos[0],
    arg: pos[1] ?? null,
    orca: fields2.orca ? String(fields2.orca) : null,
    precheck: !!fields2.precheck,
    sandbox: fields2.sandbox ? Path(fields2.sandbox).resolve() : null
  };
}
function team(opt) {
  ensure(!opt.apply || opt.action === "restore-cases", "--apply 仅用于恢复定义");
  const valid2 = "act next commit test-plan test-results strategy compare efficiency deliveries related environment apply routes list context stats show history board pending import-native accounts account-clear observe checkpoint handover patrol restore-cases".split(
    " "
  );
  ensure(valid2.includes(opt.action), "未知命令，可用 " + valid2.join(", "));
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
    ensure(/^[1-9]\d*$/.test(opt.arg || ""), "需要原事项编号");
    return run(opt, opt.action === "act" ? actInput(json.loads(sys.stdin.read())) : {}, execute);
  }
  return execute(opt);
}
function router(opt) {
  ensure(
    !opt.sandbox && "open init here mine project resolve focus recover reconcile projects review".split(" ").includes(opt.action),
    "请核对协调命令"
  );
  return main(opt);
}
function recover2(opt) {
  ensure(
    !opt.sandbox && ["scan", "notify", "take", "finish", "confirm", "resolve"].includes(opt.action),
    "请核对恢复命令"
  );
  if (opt.item !== void 0) ensure(opt.action === "notify" && /^[1-9]\d*$/.test(opt.item), "请核对通知范围");
  if (["scan", "notify"].includes(opt.action))
    return inspect_all(opt.orca, opt.action === "notify", opt.item ? Number(opt.item) : null);
  ensure(opt.notice && opt.arg && /^[1-9]\d*$/.test(opt.arg), "需要原事项和恢复通知编号");
  ensure(!["take", "confirm"].includes(opt.action) || opt.message, "请指定消息编号");
  ensure(opt.action !== "finish" || OUTCOMES.includes(opt.outcome), "恢复结果无效");
  ensure(
    opt.action !== "resolve" || ["absent", "stopped", "settled", "stale"].includes(opt.proof),
    "缺少复核结论"
  );
  return transition({ ...opt, item: Number(opt.arg), message: opt.message ?? null });
}
function main2(name = (0, import_node_path3.basename)(process.argv[1], ".cjs"), argv = process.argv.slice(2)) {
  try {
    const opt = options4(argv);
    const out = name === "coord" ? router(opt) : name === "recover_all" ? recover2(opt) : team(opt);
    if (out != null) console.log(dump(out));
    if (name === "coord" && Array.isArray(out) && out.some((x) => x?.error)) process.exitCode = 2;
  } catch (e) {
    if (e instanceof Exit) {
      process.exitCode = e.status;
      return;
    }
    const message = e instanceof SyntaxError ? "输入不是有效 JSON" : e instanceof Error ? e.message : "操作未完成";
    console.log(
      dump({
        error: message.slice(0, 420),
        ...e instanceof InputError ? { issues: e.issues } : {},
        next: message.includes("连续两次") ? "停止本动作，反馈原错误。条件改变后传 correction。" : "先核对原操作结果，不重复派工或写入。"
      })
    );
    process.exitCode = 2;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  main
});
