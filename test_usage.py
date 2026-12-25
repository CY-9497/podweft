import json, sqlite3, unittest
from tempfile import TemporaryDirectory
from pathlib import Path
import desk


class UsageTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.root = self.home / "Orca"
        self.root.mkdir()
        self.domain = self.root / "agent-session-domain.db"
        self.links = {"chat-a": {1}}
        self.closed = {1: ("created", "closed")}
        with sqlite3.connect(self.domain) as c:
            c.execute("create table journal_items(session_id,codex_thread_id,kind,payload_json)")
            body = json.dumps(
                dict(
                    body=dict(
                        name="shell",
                        state="failed",
                        exitCode=1,
                        input=dict(command="powershell.exe -Command Get-Content private-file"),
                    )
                )
            )
            c.executemany(
                "insert into journal_items values ('chat-a','thread-a','tool-call',?)", [(body,)] * 2
            )
        c.close()

    def add(self, name, total, log=True):
        root = self.home / name
        root.mkdir()
        path = root / "sessions" / "rollout-x-thread-a.jsonl"
        if log:
            path.parent.mkdir()

            def line(n):
                return json.dumps(
                    dict(
                        type="event_msg",
                        payload=dict(
                            type="token_count",
                            info=dict(
                                total_token_usage=dict(
                                    total_tokens=n,
                                    input_tokens=90,
                                    cached_input_tokens=60,
                                    output_tokens=10,
                                    reasoning_output_tokens=4,
                                )
                            ),
                        ),
                    )
                )

            path.write_text(line(5) + "\n" + line(100) + "\n" + "x" * 96000 + "\n" + '{"token_count":')
        with sqlite3.connect(root / "state_8.sqlite") as c:
            c.execute("create table threads(id,tokens_used,rollout_path)")
            c.execute("insert into threads values ('thread-a',?,?)", (total, str(path)))
        c.close()
        return root

    def lookup(self, closed=None):
        return desk.usage(self.root, self.links, 1, self.home, closed)[0].get("chat-a", {})

    def test_duplicate_and_cached_breakdown(self):
        self.add(".codex", 100)
        self.add(".codex-other", 96)
        (self.root / "orca-codex-usage.json").write_text(
            json.dumps(dict(sessions=[dict(sessionId="thread-a", totalTokens=80)]))
        )
        row = self.lookup()
        self.assertEqual(
            [row["usage"][k] for k in ("total", "inputs", "outputs", "cached", "reasoning")],
            [100, 90, 10, 60, 4],
        )
        self.assertEqual(row["activity"]["failed"], 2)
        self.assertEqual(row["activity"]["repeat"], 1)
        self.assertEqual(row, self.lookup())

    def test_manual_profile_and_total_only(self):
        custom = self.add("custom", 123, False)
        self.assertNotIn("usage", self.lookup())
        conf = self.home / ".orca-rd"
        conf.mkdir()
        (conf / "podweft-usage.json").write_text(json.dumps(dict(roots=[str(custom)])))
        u = self.lookup()["usage"]
        self.assertEqual(u["total"], 123)
        self.assertIsNone(u["cached"])

    def test_closed_missing_records_and_reopen(self):
        self.add(".codex", 100)
        u = self.lookup(self.closed)["usage"]
        self.assertTrue(u["snapshot"])
        for file in (self.home / ".orca-rd").rglob("*.json"):
            data = file.read_text()
            for value in ("private-file", "chat-a", "thread-a"):
                self.assertNotIn(value, data)
        self.domain.unlink()
        self.assertEqual(self.lookup(self.closed)["usage"], u)
        self.assertNotIn("usage", self.lookup())
        self.assertNotIn("usage", self.lookup({1: ("created", "later")}))

    def test_shared_snapshot_excluded(self):
        self.add(".codex", 100)
        self.lookup(self.closed)
        self.links["chat-a"].add(2)
        self.assertNotIn("usage", self.lookup(self.closed))
        self.links["chat-a"].remove(2)
        with sqlite3.connect(self.domain) as c:
            c.execute("insert into journal_items values ('chat-b','thread-a','turn','{}')")
        c.close()
        self.assertNotIn("usage", self.lookup(self.closed))

    def test_newer_log_or_index(self):
        self.add(".codex", 80)
        self.assertEqual(self.lookup()["usage"]["total"], 100)
        self.add(".codex-next", 120)
        u = self.lookup()["usage"]
        self.assertEqual(u["total"], 120)
        self.assertIsNone(u["inputs"])
