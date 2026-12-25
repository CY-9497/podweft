"""Podweft configuration adapter. Mutations require an explicit form submission."""

import contextlib
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
from urllib.parse import urlsplit
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).parent / "skills" / "rd-orchestrator" / "scripts"))
import account_pool

FILES = ("projects", "environments", "account-pools")
DISABLED = "podweft-disabled"


class Invalid(ValueError):
    pass


def require(cond, reason):
    if not cond:
        raise Invalid(reason)


def root_site(value):
    try:
        site = account_pool.canonical(value)
        require("://" in site, "请使用完整站点根地址")
        return site
    except (ValueError, TypeError):
        raise Invalid("站点应为 HTTP(S) 根地址，不含登录信息、路径或参数") from None


def clean_url(value):
    if not value:
        return ""
    try:
        p = urlsplit(value)
        if (
            p.scheme not in ("http", "https")
            or not p.hostname
            or p.username is not None
            or p.query
            or p.fragment
        ):
            return ""
        if p.port == 0 or "\\" in value or any(c.isspace() for c in value):
            return ""
        return value
    except (ValueError, TypeError):
        return ""


def ensure_url(value, optional=False):
    require(
        (optional and not value) or clean_url(value), "请使用 HTTP(S) 地址，不要包含凭据、查询参数或片段"
    )
    return value


def prop(d, key, required=False):
    v = d.get(key, "")
    require(isinstance(v, str) and len(v) <= 500 and not any(ord(c) < 32 for c in v), "字段格式不正确")
    v = v.strip()
    require(v or not required, "请补充必填字段")
    return v


def number(d, key):
    v = str(d.get(key, ""))
    require(v.isdigit() and 1 <= int(v) <= 999, "数量和分钟应为 1 到 999 的整数")
    return int(v)


def csv(s):
    return list(dict.fromkeys(v.strip() for v in re.split("[,，]", s) if v.strip()))


def identity(domain, user):
    return (
        "account:"
        + domain
        + "/id-"
        + hashlib.sha256((domain + "\0" + user.casefold()).encode()).hexdigest()[:24]
    )


def config_bytes(base):
    result = {}
    for name in FILES:
        f = base / (name + ".json")
        require(not f.is_symlink() and f.resolve().parent == base.resolve(), "配置路径已重定向，未写入")
        result[name] = f.read_bytes() if f.exists() else None
    return result


def decode(raw):
    return {
        k: json.loads(v.decode("utf-8-sig"), object_pairs_hook=account_pool.unique) if v is not None else {}
        for k, v in raw.items()
    }


def revision(raw, meta, held):
    h = hashlib.sha256()
    for entry in raw.values():
        h.update(entry or b"")
    h.update(json.dumps([meta, held], sort_keys=True).encode())
    return h.hexdigest()


def read_state(db):
    if not db:
        return [], {}, {}
    tickets = [json.loads(x) for x, in db.execute("SELECT data FROM tickets")]
    settings = db.execute("SELECT data FROM config WHERE name='podweft:resources'").fetchone()
    return tickets, account_pool.holds(db), json.loads(settings[0]) if settings else {}


def busy(tickets):
    return {
        key: (t, j)
        for t in tickets
        for bag in ("jobs", "checkStop", "handoffs")
        for j in t.get(bag, {}).values()
        for key in [*j.get("resources", []), j.get("account")]
        if key and key.startswith("account:")
    }


def slot(site, login):
    return hashlib.sha256((site + "\0" + login.casefold()).encode()).hexdigest()


def environment(name, v, systems):
    details = v.get("systems", {})
    out = dict(
        key=name,
        entry=clean_url(v.get("entry")),
        services=", ".join(v.get("services", [])),
        projects=", ".join(v.get("projects", [])),
        nginx=v.get("nginx", ""),
        fallback=clean_url(v.get("fallback")),
        note=v.get("note", ""),
    )
    for k in ["jenkins", "k8s", "nacos"]:
        spec = details.get(k, {})
        site = systems.get(spec.get("site"), {})
        out[k] = clean_url(site.get("url"))
        if k == "jenkins":
            out.update(
                front=spec.get("jobs", {}).get("frontend", ""),
                back=spec.get("jobs", {}).get("backend", ""),
                branchParameter=spec.get("branchParameter", ""),
            )
        if k == "k8s":
            out.update(
                cluster=site.get("cluster", ""),
                workspace=site.get("workspace", ""),
                ns=spec.get("namespace", ""),
                kproject=spec.get("project", ""),
                deployFront=spec.get("workloads", {}).get("frontend", ""),
                deployBack=spec.get("workloads", {}).get("backend", ""),
            )
        if k == "nacos":
            out.update(
                space=spec.get("namespace", ""),
                group=spec.get("group", ""),
                dataIds=", ".join(spec.get("dataIds", [])),
            )
    return out


def snapshot(base):
    import desk

    file = base / "state.sqlite"
    with desk.read_only(file) if file.is_file() else contextlib.nullcontext() as db:
        raw = config_bytes(base)
        cfg = decode(raw)
        tickets, held, meta = read_state(db)
    p, e, a = (cfg[k] for k in FILES)
    domain = a.get("authDomain", "")
    systems = e.get("systems", {})
    envs = [environment(key, v, systems) for key, v in e.get("environments", {}).items()]
    sites = a.get("pools", {})
    projects = []
    for k, v in p.get("projects", {}).items():
        env = v["environment"]
        default = e.get("environments", {}).get(env, {}).get("entry", "").rstrip("/")
        pool = meta.get("bindings", {}).get(k, default if default in sites else "")
        projects.append(
            dict(
                key=k,
                name=v["name"],
                repo=v["root"],
                branch=v["integrationBranch"],
                mine=v["personalBranch"],
                remote=v.get("remote", "origin"),
                aliases=", ".join(v.get("aliases", [])),
                env=env,
                pool=pool,
            )
        )
    accounts = []
    pools = []
    jobs = []
    lookup = {}
    used = busy(tickets)
    shared_count = Counter(
        (domain if "://" in name else name.split("/")[0], entry.partition("/")[0].casefold())
        for name, items in sites.items()
        for entry in items
    )
    for site, rows in sites.items():
        account_pool.canonical(site)
        web = "://" in site
        prefix = domain if web else site.split("/")[0]
        options = meta.get("pools", {}).get(site, {})
        pools.append(
            dict(
                key=site,
                name=options.get("name", site),
                domain=prefix,
                web=web,
                browsers=options.get("browsers", 2),
                idle=options.get("idle", 20),
            )
        )
        for entry in rows:
            user = entry.partition("/")[0]
            if web and "/" not in entry:
                raise Invalid("账号池格式异常")
            key = identity(domain, user) if web else "account:" + prefix + "/" + user
            task = used.get(key)
            state = (
                "占用中"
                if task
                else (
                    "停用"
                    if held.get(key, {}).get("reason") == DISABLED
                    else "待核实" if key in held else "可用"
                )
            )
            lookup[key, site] = user
            lookup.setdefault(key, user)
            accounts.append(
                dict(
                    login=user,
                    key=slot(site, user),
                    pool=site,
                    domain=prefix,
                    web=web,
                    state=state,
                    enabled=key not in held,
                    pending=key in held and held[key].get("reason") != DISABLED,
                    reason={"unknown": "上次任务未报告退出结果", "online": "上次登录提示账号在线"}.get(
                        held.get(key, {}).get("reason"), ""
                    ),
                    shared=shared_count[prefix, user.casefold()],
                    alias=meta.get("notes", {}).get(slot(site, user), ""),
                    role=task[1]["role"] if task else "",
                    title=desk.task_title(task[0]["title"]) if task else "",
                    since=task[1].get("since") if task else None,
                )
            )
    for t in tickets:
        for j in t.get("jobs", {}).values():
            key = j.get("account") or next(
                (r for r in j.get("resources", []) if r.startswith("account:")), None
            )
            jobs.append(
                dict(
                    role=desk.text(j.get("role")),
                    title=desk.task_title(t.get("title")),
                    project=desk.label(t.get("project")),
                    account=lookup.get(
                        (key, j.get("accountPool")), lookup.get(key, "待核对" if key else "")
                    ),
                    pool=j.get("accountPool", ""),
                    since=j.get("since"),
                )
            )
    return dict(
        rev=revision(raw, meta, held),
        projects=projects,
        envs=envs,
        pools=pools,
        accounts=accounts,
        jobs=jobs,
        domain=domain,
        limit=p.get("policy", {}).get("maxExecutors", 3),
        systems=[dict(name=k, entry=clean_url(v.get("url"))) for k, v in systems.items()],
    )


def check_key(key, rows, creating):
    require(
        re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,89}", key), "标识仅允许字母、数字、点、下划线及短横线"
    )
    require((key in rows) != creating, "标识重复或原记录已变更")


def project(cfg, meta, d, new):
    p = cfg["projects"].setdefault("projects", {})
    key = prop(d, "key", True)
    check_key(key, p, new)
    row = p.setdefault(
        key,
        dict(
            temporaryBranchPrefix="podweft",
            protected=[],
            autoCommit=False,
            autoCleanup=False,
            autoPush=False,
            autoMergeToIntegration=False,
            publication="explicit-authorization",
        ),
    )
    env = prop(d, "env", True)
    target = cfg["environments"].get("environments", {}).get(env)
    require(
        target and (not target.get("projects") or key in target["projects"]),
        "目标环境未允许此项目，请先检查环境关联",
    )
    branch, mine, remote = (prop(d, k, True) for k in ("branch", "mine", "remote"))
    require(branch != mine, "个人分支和远程主分支应分开")
    for b in (branch, mine, remote):
        require(
            not re.search(r"(^[-./]|[ /]$|[~^:?*\[\\\s]|//|\.\.|@{|\.lock$)", b),
            "请检查 Git 远程名及分支名",
        )
    repo = prop(d, "repo", True)
    require(Path(repo).is_absolute(), "请输入仓库的本机绝对路径")
    name = prop(d, "name", True)
    aliases = csv(prop(d, "aliases"))
    norm = lambda s: re.sub(r"\s+", "", s.replace("\\", "/").rstrip("/")).casefold()
    for k, v in p.items():
        if k != key:
            require(
                not set(map(norm, [key, name, repo, *aliases])).intersection(
                    map(norm, [k, v["name"], v["root"], *v.get("aliases", [])])
                ),
                "仓库、项目名或别名已在其他项目使用",
            )
    row.update(
        name=name,
        root=repo,
        personalBranch=mine,
        integrationBranch=branch,
        environment=env,
        remote=remote,
        aliases=aliases,
    )
    pool = prop(d, "pool")
    require(not pool or pool in cfg["account-pools"].get("pools", {}), "资源池不存在")
    meta.setdefault("bindings", {})[key] = pool


def jobpath(value):
    if not value:
        return ""
    path = (
        "/" + value.strip("/") + "/"
        if value.startswith("/job/")
        else "".join("/job/" + k for k in value.strip("/").split("/")) + "/"
    )
    require(
        re.fullmatch(r"(?:/job/[A-Za-z0-9_.-]+)+/", path) and not {".", ".."}.intersection(path.split("/")),
        "Jenkins 任务请填写目录/任务名或 /job/目录/job/任务名/",
    )
    return path


def update_env(cfg, d, new):
    doc = cfg["environments"]
    rows = doc.setdefault("environments", {})
    key = prop(d, "key", True)
    check_key(key, rows, new)
    row = rows.setdefault(key, {"mode": "single"})
    systems = doc.setdefault("systems", {})
    old = environment(key, row, systems)
    entry = ensure_url(prop(d, "entry", True))
    services = csv(prop(d, "services"))
    if not services:
        u = urlsplit(entry)
        services = [u.hostname + "/" + str(u.port or (443 if u.scheme == "https" else 80))]
    require(
        all(
            re.fullmatch(r"[^/\s]+/[1-9]\d{0,4}", s) and int(s.rsplit("/", 1)[1]) <= 65535 for s in services
        ),
        "服务请按 主机/端口 填写，多个服务用逗号分隔",
    )
    row.update(entry=entry, services=services)
    projects = csv(prop(d, "projects"))
    require(all(re.fullmatch("[a-zA-Z0-9_.-]+", p) for p in projects), "关联项目请使用项目标识")
    require(
        not projects
        or all(
            k in projects for k, v in cfg["projects"].get("projects", {}).items() if v["environment"] == key
        ),
        "请保留将当前环境作为默认值的项目",
    )
    if projects or "projects" in row:
        row["projects"] = projects
    for k in ["nginx", "fallback", "note"]:
        value = prop(d, k)
        if k == "fallback":
            if value:
                ensure_url(value)
            elif not old[k]:
                continue
        if value or k in row:
            row[k] = value
    for kind in ["jenkins", "k8s", "nacos"]:
        url = prop(d, kind)
        spec = row.get("systems", {}).get(kind, {})
        if not url:
            require(not spec, "已有系统必须保留入口地址")
            require(
                not any(
                    prop(d, k)
                    for k in {
                        "jenkins": ["front", "back", "branchParameter"],
                        "k8s": ["ns", "deployFront", "deployBack", "workspace", "cluster", "kproject"],
                        "nacos": ["group", "space", "dataIds"],
                    }[kind]
                ),
                "请填写对应系统的入口地址",
            )
            continue
        ensure_url(url)
        if url != old[kind] or (
            kind == "k8s" and any(prop(d, k) != old[k] for k in ("cluster", "workspace"))
        ):
            # Copy-on-write prevents an endpoint edit from affecting another environment.
            ref = "podweft-" + key + "-" + kind
            original = systems.get(spec.get("site"), {})
            if ref in systems and spec.get("site") != ref:
                raise Invalid("目标系统名称冲突")
            if any(
                k != key and v.get("systems", {}).get(kind, {}).get("site") == ref for k, v in rows.items()
            ):
                ref += "-" + uuid4().hex[:10]
            site = {**original, "url": url}
            host = root_site(urlsplit(url).scheme + "://" + urlsplit(url).netloc)
            if url != old[kind]:
                site.pop("poolRef", None)
                if host in cfg["account-pools"].get("pools", {}):
                    site["poolRef"] = host
            if kind != "nacos":
                site.update(access="read-only", mutation="ask-each-time")
            if kind == "k8s":
                site.update(cluster=prop(d, "cluster"), workspace=prop(d, "workspace"))
            systems[ref] = site
            spec["site"] = ref
        if kind == "jenkins":
            for field, component in [("front", "frontend"), ("back", "backend")]:
                value = prop(d, field)
                if value != old[field]:
                    if value:
                        spec.setdefault("jobs", {})[component] = jobpath(value)
                    else:
                        spec.get("jobs", {}).pop(component, None)
            if prop(d, "branchParameter") != old["branchParameter"]:
                spec["branchParameter"] = prop(d, "branchParameter")
        if kind == "k8s":
            for field, component in [("deployFront", "frontend"), ("deployBack", "backend")]:
                value = prop(d, field)
                if value != old[field]:
                    if value:
                        spec.setdefault("workloads", {})[component] = value
                    else:
                        spec.get("workloads", {}).pop(component, None)
            for field, k in [("ns", "namespace"), ("kproject", "project")]:
                if prop(d, field) != old[field]:
                    spec[k] = prop(d, field)
        if kind == "nacos":
            if prop(d, "space") != old["space"]:
                spec["namespace"] = prop(d, "space")
            if prop(d, "group") != old["group"]:
                spec["group"] = prop(d, "group")
            if prop(d, "dataIds") != old["dataIds"]:
                spec["dataIds"] = csv(prop(d, "dataIds"))
        row.setdefault("systems", {})[kind] = spec


def pool(cfg, meta, d, new, tickets, held):
    accounts = cfg["account-pools"]
    pools = accounts.setdefault("pools", {})
    identifier = prop(d, "key", True)
    key = root_site(identifier)
    domain = prop(d, "domain", True)
    require(account_pool.PART.fullmatch(domain), "统一认证域使用小写字母、数字、点、短横线或下划线")
    old = accounts.get("authDomain")
    if old and old != domain:
        require(d.get("confirmDomain") is True, "认证域为所有站点共享，请确认变更范围")
        require(
            not held and not busy(tickets) and not any(t.get("accountWait") for t in tickets),
            "存在占用、待核实或排队账号，暂不可改认证域",
        )
    require(
        not any("://" not in site and site.split("/")[0] == domain for site in pools),
        "认证域已用于旧版代号池",
    )
    accounts["authDomain"] = domain
    if new:
        require(not any(account_pool.canonical(site) == key for site in pools), "此站点已配置资源池")
        pools[key] = []
    else:
        require(identifier in pools, "原站点已变更")
        key = identifier
    values = meta.setdefault("pools", {})
    values[key] = dict(name=prop(d, "name", True), browsers=number(d, "browsers"), idle=number(d, "idle"))
    cfg["projects"].setdefault("policy", {})["maxExecutors"] = number(d, "workers")


def account(cfg, meta, d, new, tickets, held, db):
    doc = cfg["account-pools"]
    domain = doc.get("authDomain")
    pools = doc.get("pools", {})
    target = prop(d, "pool", True)
    require(target in pools, "请选择已有账号池")
    if "://" not in target:
        user = prop(d, "login", True)
        require(
            not new
            and user in pools[target]
            and prop(d, "key", True) == slot(target, user)
            and not d.get("password"),
            "代号池仅支持维护备注和状态",
        )
        alias = "account:" + target.split("/")[0] + "/" + user
        meta.setdefault("notes", {})[slot(target, user)] = prop(d, "alias")
        return account_state(
            db,
            alias,
            d,
            tickets,
            held,
            sum(
                user in items for site, items in pools.items() if site.split("/")[0] == target.split("/")[0]
            ),
        )
    require(domain, "请先建立登录站点资源池")
    used = busy(tickets)
    notes = meta.setdefault("notes", {})
    source = None
    old_key = None
    old_pass = ""
    if not new:
        original = prop(d, "key", True)
        for site, items in pools.items():
            if "://" not in site:
                continue
            for pos, entry in enumerate(items):
                old_user, sep, pw = entry.partition("/")
                if slot(site, old_user) == original and sep:
                    source = (site, pos)
                    old_key = identity(domain, old_user)
                    old_pass = pw
        require(source is not None, "原账号未找到，请刷新")
        moved = source[0] != target or pools[source[0]][source[1]].partition("/")[0] != prop(
            d, "login", True
        )
        if moved:
            require(old_key not in used, "账号正在使用，释放后可更换登录名或站点")
            require(
                old_key not in held or held[old_key].get("reason") == DISABLED,
                "请先确认待核实账号的状态，再更换身份",
            )
    user = prop(d, "login", True)
    require("/" not in user and not any(c.isspace() for c in user), "账号名称不能包含空白或斜杠")
    alias = identity(domain, user)
    require(
        alias == old_key
        or (alias not in used and (alias not in held or held[alias].get("reason") == DISABLED)),
        "目标账号被占用或待核实",
    )
    require(
        not any(
            u.partition("/")[0].casefold() == user.casefold() and source != (target, i)
            for i, u in enumerate(pools[target])
        ),
        "该站点已有同名账号",
    )
    if source and (source[0] != target or pools[source[0]][source[1]].partition("/")[0] != user):
        require(d.get("password"), "更换登录站点或账号时需要重新输入密码")
    pwd = d.get("password") or old_pass
    require(
        isinstance(pwd, str) and pwd and len(pwd) <= 2048 and not any(ord(c) < 32 for c in pwd),
        "请填写有效登录密码",
    )
    require(type(d.get("on")) is bool, "请选择是否启用")
    if source:
        s, index = source
        del pools[s][index]
        notes.pop(original, None)
    text = user + "/" + pwd
    if source and source[0] == target:
        pools[target].insert(source[1], text)
    else:
        pools[target].append(text)
    notes[slot(target, user)] = prop(d, "alias")
    if old_key and old_key != alias and old_key in held:
        if not any(
            identity(domain, x.partition("/")[0]) == old_key
            for s, items in pools.items()
            if "://" in s
            for x in items
        ):
            db.execute("DELETE FROM config WHERE name=?", ("hold:" + old_key,))
    shared = sum(
        any(x.partition("/")[0].casefold() == user.casefold() for x in items)
        for site, items in pools.items()
        if "://" in site
    )
    account_state(db, alias, d, tickets, held, shared)


def account_state(db, alias, d, tickets, held, shared):
    record = held.get(alias)
    pending = record is not None and record.get("reason") != DISABLED
    if pending:
        choice = d.get("review")
        require(choice in ("keep", "available", "disabled"), "待核实账号请选择保留、确认可用或停用")
        if choice == "keep":
            return
        require(alias not in busy(tickets), "账号正在占用，任务释放后才能确认可用")
        enable = choice == "available"
    else:
        require(not d.get("review"), "账号状态已变化，请刷新核对")
        enable = d.get("on")
        require(type(enable) is bool, "请选择是否启用")
        if enable == (record is None):
            return
    if shared > 1:
        require(
            d.get("confirmDomain") is True, "该账号同时用于其他站点。请确认统一认证域范围的启用或停用。"
        )
    if record is not None:
        require(record.get("event"), "该条记录缺少退出事件，请核对调度台账")
        account_pool.clear(db, alias, record["event"])
    if not enable:
        db.execute(
            "INSERT INTO config(name,data) VALUES(?,?)",
            ("hold:" + alias, json.dumps(dict(reason=DISABLED, event=uuid4().hex, item=None))),
        )


def write_file(target, content):
    fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".pw-", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, target)
    finally:
        Path(tmp).unlink(missing_ok=True)


def save(base, request):
    require(request.get("confirmed") is True, "请核对本次保存内容")
    require((base / "state.sqlite").is_file(), "找不到本机调度台账，请先初始化研发团队")
    with contextlib.closing(
        sqlite3.connect((base / "state.sqlite").as_uri() + "?mode=rw", uri=True, timeout=3)
    ) as db:
        db.execute("BEGIN IMMEDIATE")
        tickets, held, meta = read_state(db)
        raw = config_bytes(base)
        require(
            request.get("rev") == revision(raw, meta, held), "配置已被其他窗口修改，关闭表单并刷新后再试"
        )
        cfg = decode(raw)
        original = decode(raw)
        action = request.get("kind")
        d = request["fields"]
        new = request.get("create")
        require(isinstance(d, dict) and type(new) is bool, "操作参数不完整")
        check_queue = action == "account" and any(t.get("accountWait") for t in tickets)
        if check_queue:
            import rd, schedule

            before = rd.available(db, tickets)
        if action == "project":
            project(cfg, meta, d, new)
        elif action == "env":
            update_env(cfg, d, new)
        elif action == "pool":
            pool(cfg, meta, d, new, tickets, held)
        elif action == "account":
            account(cfg, meta, d, new, tickets, held, db)
        else:
            raise Invalid("不支持此操作")
        changed = [k for k in FILES if cfg[k] != original[k]]
        for t in tickets:
            if t.get("stage") in ("done", "canceled"):
                continue
            pid = t.get("projectId")
            env = t.get("environment")
            if "projects" in changed and original["projects"].get("projects", {}).get(pid) != cfg[
                "projects"
            ].get("projects", {}).get(pid):
                raise Invalid(
                    "项目仍有关联的未结事项 #"
                    + str(t["item"])
                    + "，修改会使其工作区基线失效，请在结单后保存"
                )
            if "environments" in changed and (
                env == d["key"] or t.get("opsRunning") or t.get("opsGrant") or t.get("opsApproval")
            ):
                raise Invalid("事项 #" + str(t["item"]) + " 正在使用此环境或等待运维确认，请完成后再改")
        if action in ("pool", "account"):
            pools = cfg["account-pools"].get("pools", {})
            for k, items in pools.items():
                account_pool.canonical(k)
                if "://" in k:
                    require(
                        all(
                            isinstance(x, str) and x.partition("/")[0] and x.partition("/")[2]
                            for x in items
                        ),
                        "登录资料格式异常，未保存",
                    )
        meta["generation"] = uuid4().hex
        db.execute(
            "INSERT OR REPLACE INTO config(name,data) VALUES(?,?)",
            ("podweft:resources", json.dumps(meta, ensure_ascii=False)),
        )
        require(config_bytes(base) == raw, "文件已变化，请核对后重试")
        written = {}
        try:
            for name in changed:
                content = (json.dumps(cfg[name], ensure_ascii=False, indent=2) + "\n").encode("utf8")
                write_file(base / (name + ".json"), content)
                written[name] = content
            if action in ("pool", "account"):
                account_pool.inventory(db)
            if check_queue:
                schedule.notifications(db, before, rd.available(db, tickets))
            db.commit()
        except Exception:
            db.rollback()
            for name, content in written.items():
                path = base / (name + ".json")
                if path.read_bytes() != content:
                    continue
                if raw[name] is None:
                    path.unlink()
                else:
                    write_file(path, raw[name])
            raise
    return {"saved": True}
