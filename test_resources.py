"""Exercise only a temporary coordinator with fictitious data."""

import json
from pathlib import Path
import sqlite3
import tempfile
from unittest import TestCase, mock

import resource_store as store
import account_pool
import environments
import projects

SITE = "https://one.example"
POOL = dict(key=SITE, domain="demo", name="共享测试池", idle="10", workers="4", browsers="2")
ENV = dict(
    key="test",
    entry=SITE,
    projects="sample",
    jenkins="https://ci.example",
    front="demo/web",
    back="demo/api",
    branchParameter="branch",
    k8s="https://k.example",
    ns="test",
    deployBack="api",
    nacos="https://config.example",
    space="testing",
    group="DEFAULT_GROUP",
    dataIds="a.properties，b.properties",
)
ACCOUNT = dict(pool=SITE, login="example-user", password="mock/value", alias="业务演示", on=True)


class Resources(TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.db = sqlite3.connect(self.base / "state.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript(
            "create table tickets(id integer primary key,data text);create table config(name text primary key,data text);"
        )
        self.proj = dict(
            key="sample",
            name="示例项目",
            env="test",
            repo=str(self.base),
            branch="main",
            mine="dev",
            remote="origin",
            aliases="演示",
            pool=SITE,
        )
        self.put("pool", POOL)
        self.put("env", ENV)
        self.put("project", self.proj)
        self.put("account", ACCOUNT)

    def view(self):
        return store.snapshot(self.base)

    def put(self, kind, fields, new=True, rev=None):
        result = store.save(
            self.base,
            dict(kind=kind, fields=fields, create=new, confirmed=True, rev=rev or self.view()["rev"]),
        )
        self.assertTrue(result["saved"])

    def test_bridge_submission(self):
        import io, bridge

        with tempfile.TemporaryDirectory() as path:
            home = Path(path)
            base = home / ".orca-rd"
            base.mkdir()
            db = sqlite3.connect(base / "state.sqlite")
            self.db.backup(db)
            db.close()
            for entry in self.base.glob("*.json"):
                (base / entry.name).write_bytes(entry.read_bytes())
            state = bridge.read(home, "resources", [])
            edit = dict(state["accounts"][0], on=True, password="", alias="回读确认")
            submit = dict(kind="account", fields=edit, create=False, rev=state["rev"], confirmed=True)
            with mock.patch(
                "sys.stdin", io.TextIOWrapper(io.BytesIO(json.dumps(submit, ensure_ascii=False).encode()))
            ):
                self.assertTrue(bridge.read(home, "resource-save", [])["saved"])
            self.assertEqual(bridge.read(home, "resources", [])["accounts"][0]["alias"], "回读确认")

    def test_native_lookup(self):
        self.assertEqual(
            projects.registry(self.db, projects.match(self.db, "演示"))["personalBranch"], "dev"
        )
        self.assertEqual(self.view()["limit"], 4)
        ops = environments.lookup(self.db, dict(projectId="sample", environment="test"))
        self.assertEqual(ops["systems"]["jenkins"]["jobs"]["backend"], "/job/demo/job/api/")
        self.assertEqual(ops["systems"]["k8s"]["mutation"], "ask-each-time")
        self.assertEqual(ops["systems"]["nacos"]["dataIds"], ["a.properties", "b.properties"])
        self.put("project", dict(self.proj, mine="feature/x"), False)
        self.assertEqual(projects.registry(self.db, "sample")["personalBranch"], "feature/x")
        self.put("pool", dict(POOL, workers="2", name="改名"), False)
        self.assertEqual(self.view()["pools"][0]["name"], "改名")
        self.assertEqual(self.view()["limit"], 2)

    def test_shared_endpoints(self):
        e = projects.config(self.db, "environments")
        for kind in ("k8s", "jenkins"):
            spec = e["environments"]["test"]["systems"][kind]
            newname = "shared-" + kind
            e["systems"][newname] = e["systems"].pop(spec["site"])
            spec["site"] = newname
        e["environments"]["other"] = dict(e["environments"]["test"], entry="https://other.example")
        file = self.base / "environments.json"
        file.write_text(json.dumps(e), encoding="utf8")
        orig = environments.lookup(self.db, dict(projectId="sample", environment="other"))
        self.put(
            "env",
            dict(
                self.view()["envs"][0],
                jenkins="https://new.example",
                ns="changed",
                k8s="https://other-k.example",
            ),
            False,
        )
        self.assertEqual(environments.lookup(self.db, dict(projectId="sample", environment="other")), orig)
        self.assertEqual(self.view()["envs"][0]["ns"], "changed")

    def test_disabled_and_revision(self):
        prev = self.view()
        item = prev["accounts"][0]
        self.assertNotIn(ACCOUNT["password"], json.dumps(prev))
        self.put("account", dict(item, on=False, password=""), False)
        self.assertIsNone(account_pool.allocate(self.db, [], SITE))
        with self.assertRaisesRegex(store.Invalid, "刷新"):
            self.put("account", dict(item, on=True), False, prev["rev"])
        self.put("account", dict(item, on=True, alias="修改用途"), False)
        alias = account_pool.allocate(self.db, [], SITE)
        self.assertEqual(account_pool.load(self.db, (SITE, alias))[1]["password"], ACCOUNT["password"])
        self.assertEqual(self.view()["accounts"][0]["alias"], "修改用途")
        self.put("account", dict(item, on=True, password="changed"), False)
        self.assertEqual(account_pool.load(self.db, (SITE, alias))[1]["password"], "changed")

    def test_shared_accounts(self):
        second = "https://two.example"
        self.put("pool", dict(POOL, key=second))
        row = self.view()["accounts"][0]
        with self.assertRaisesRegex(store.Invalid, "密码"):
            self.put("account", dict(row, on=True, pool=second), False)
        self.put("account", dict(ACCOUNT, pool=second))
        with self.assertRaisesRegex(store.Invalid, "其他站点"):
            self.put("account", dict(row, on=False), False)
        self.put("account", dict(row, on=False, confirmDomain=True), False)
        self.assertIsNone(account_pool.allocate(self.db, [], second))
        self.assertEqual([a["state"] for a in self.view()["accounts"]], ["停用", "停用"])

    def test_busy_and_hold(self):
        key = account_pool.allocate(self.db, [], SITE)
        t = dict(
            item=1,
            projectId="sample",
            environment="test",
            title="测试",
            stage="build",
            jobs=dict(a=dict(role="qa", accountPool=SITE, resources=[key])),
        )
        self.db.execute("insert into tickets values(1,?)", (json.dumps(t),))
        self.db.commit()
        self.assertEqual(self.view()["jobs"][0]["account"], ACCOUNT["login"])
        row = self.view()["accounts"][0]
        self.put("account", dict(row, on=True, alias="在用时改备注", password="changed"), False)
        self.assertEqual(self.view()["accounts"][0]["state"], "占用中")
        self.assertEqual(self.view()["accounts"][0]["alias"], "在用时改备注")
        self.assertEqual(account_pool.load(self.db, (SITE, key))[1]["password"], "changed")
        with self.assertRaisesRegex(store.Invalid, "占用|使用"):
            self.put("account", dict(row, login="rename", password="new", on=True), False)
        with self.assertRaisesRegex(store.Invalid, "基线"):
            self.put("project", dict(self.proj, mine="changed"), False)
        with self.assertRaisesRegex(store.Invalid, "环境"):
            self.put("env", dict(ENV, ns="other"), False)
        self.put("pool", dict(POOL, name="new"), False)
        self.db.execute("delete from tickets")
        self.db.execute(
            "insert into config values(?,?)",
            ("hold:" + key, json.dumps(dict(reason="unknown", event="stop1"))),
        )
        self.db.commit()
        with self.assertRaisesRegex(store.Invalid, "待核实"):
            self.put("account", dict(self.view()["accounts"][0], on=True), False)

        row = self.view()["accounts"][0]
        self.put("account", dict(row, on=False, review="keep", alias="核对资料"), False)
        self.assertIsNone(account_pool.allocate(self.db, [], SITE))
        self.put("account", dict(row, on=False, review="available"), False)
        self.assertEqual(account_pool.allocate(self.db, [], SITE), key)
        self.assertEqual(self.view()["accounts"][0]["state"], "可用")

    def test_shared_confirmation_and_changed_event(self):
        other = "https://two.example"
        self.put("pool", dict(POOL, key=other))
        self.put("account", dict(ACCOUNT, pool=other))
        key = account_pool.allocate(self.db, [], SITE)

        def hold(event):
            self.db.execute(
                "insert or replace into config values(?,?)",
                ("hold:" + key, json.dumps(dict(reason="online", event=event))),
            )
            self.db.commit()

        hold("event1")
        snapshot = self.view()
        row = dict(snapshot["accounts"][0], review="available", on=False)
        self.assertEqual(row["shared"], 2)
        with self.assertRaisesRegex(store.Invalid, "其他站点"):
            self.put("account", row, False)
        row["confirmDomain"] = True
        hold("event2")
        with self.assertRaisesRegex(store.Invalid, "刷新"):
            self.put("account", row, False, snapshot["rev"])
        self.put("account", row, False)
        self.assertEqual(account_pool.allocate(self.db, [], other), key)

    def test_invalid_and_rollback(self):
        before = self.view()
        with self.assertRaises(store.Invalid):
            self.put("account", ACCOUNT)
        with self.assertRaises(store.Invalid):
            self.put("env", dict(ENV, entry="https://a:b@example.org"), False)
        with self.assertRaises(store.Invalid):
            self.put("pool", dict(POOL, domain="different"), False)
        real = store.write_file

        def fail(file, content):
            if file.name == "account-pools.json":
                raise OSError("fixture")
            real(file, content)

        with mock.patch.object(store, "write_file", fail), self.assertRaises(OSError):
            self.put("pool", dict(POOL, key="https://new.example", workers="1"))
        self.assertEqual(before, self.view())
