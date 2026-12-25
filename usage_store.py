"""Local usage projection. Persist counts and opaque fingerprints only."""

import datetime as dt
import hashlib
import json
import os
import re
import sqlite3
import tempfile
from pathlib import Path


def digest(x):
    return hashlib.sha256(str(x).encode()).hexdigest()


def read(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save(path, body):
    tmp = None
    try:
        path.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
            tmp = Path(f.name)
            json.dump(body, f)
        tmp.replace(path)
        return True
    except OSError:
        return False
    finally:
        if tmp:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass


def roots(home):
    candidates = list(home.glob(".codex*"))
    extra = read(home / ".orca-rd/podweft-usage.json").get("roots", [])
    if isinstance(extra, list):
        candidates.extend(
            Path(v)
            for v in extra
            if isinstance(v, str) and Path(v).is_absolute() and not v.startswith(("\\\\", "//"))
        )
    if home == Path.home() and os.getenv("CODEX_HOME"):
        candidates.append(Path(os.environ["CODEX_HOME"]))
    return {p for p in candidates if p.is_dir()}


def reverse_lines(f):
    f.seek(0, 2)
    end = f.tell()
    tail = b""
    while end:
        size = min(end, 65536)
        end -= size
        f.seek(end)
        pieces = (f.read(size) + tail).split(b"\n")
        tail = pieces[0]
        yield from reversed(pieces[1:])
    yield tail


def number(v):
    return v if type(v) == int and v >= 0 else None


def breakdown(root, path, key, folder):
    if not path:
        return {}
    try:
        file = Path(path.removeprefix("\\\\?\\")).resolve()
        if not file.name.endswith("-" + key + ".jsonl") or not any(
            file.is_relative_to(root.resolve() / d) for d in ("sessions", "archived_sessions")
        ):
            return {}
        st = file.stat()
        cache = folder / "logs" / (digest((file, key)) + ".json")
        stamp = [st.st_size, st.st_mtime_ns]
        old = read(cache)
        if old.get("stamp") == stamp:
            return old["counts"]
        with file.open("rb") as f:
            for line in reverse_lines(f):
                if b'"token_count"' not in line:
                    continue
                try:
                    event = json.loads(line)
                    payload = event["payload"]
                    if event["type"] != "event_msg" or payload["type"] != "token_count":
                        continue
                    v = payload["info"]["total_token_usage"]
                    counts = {
                        k: number(v.get(n))
                        for k, n in dict(
                            total="total_tokens",
                            inputs="input_tokens",
                            cached="cached_input_tokens",
                            outputs="output_tokens",
                            reasoning="reasoning_output_tokens",
                        ).items()
                    }
                    if not counts["total"]:
                        continue
                    save(cache, dict(stamp=stamp, counts=counts))
                    return counts
                except (KeyError, TypeError, ValueError, AttributeError):
                    continue
    except (OSError, ValueError, KeyError, RuntimeError):
        pass
    return {}


def provider(home, keys, folder):
    from desk import read_only

    found = {}
    if not keys:
        return found
    for root in sorted(roots(home)):
        for db in sorted(root.glob("state_*.sqlite")):
            try:
                with read_only(db) as con:
                    cols = {c[1] for c in con.execute("pragma table_info(threads)")}
                    path = "rollout_path" if "rollout_path" in cols else "NULL"
                    rows = con.execute(
                        f"select id,tokens_used,{path} from threads where id in ({','.join('?' for _ in keys)})",
                        tuple(keys),
                    ).fetchall()
                for key, total, path in rows:
                    details = breakdown(root, path, key, folder)
                    total = number(total) or 0
                    if total > details.get("total", 0):
                        details = {"total": total}
                    if not details:
                        continue
                    details["source"] = "Codex 索引" if total == details["total"] else "Codex 用量日志"
                    old = found.get(key, {})
                    if (details["total"], len(details)) > (old.get("total", 0), len(old)):
                        found[key] = details
            except (OSError, sqlite3.Error):
                continue
    return found


def tool_counts(con, chat):
    seen = set()
    reads = failed = repeat = 0
    for name, state, code, raw in con.execute(
        """select json_extract(payload_json,'$.body.name'),json_extract(payload_json,'$.body.state'),
        json_extract(payload_json,'$.body.exitCode'),json_extract(payload_json,'$.body.input')
        from journal_items where session_id=? and kind='tool-call' and json_valid(payload_json)""",
        (chat,),
    ):
        failed += int(state == "failed" or (type(code) == int and code != 0))
        if not isinstance(raw, str):
            continue
        try:
            obj = json.loads(raw)
            cmd = obj.get("command", "") if isinstance(obj, dict) else ""
        except ValueError:
            cmd = raw
        if name != "read" and not (
            name == "shell"
            and isinstance(cmd, str)
            and re.search(
                r"(?:^|[\s;|\x22\x27])(Get-Content|cat|type|more|head|tail|sed\s+-n)\s", cmd, re.I
            )
        ):
            continue
        reads += 1
        sig = digest(raw)
        repeat += int(sig in seen)
        seen.add(sig)
    return dict(failed=failed, reads=reads, repeat=repeat)


def combine(stats, links, focus, ids, owners, metrics, home, closed):
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    folder = home / ".orca-rd/podweft-usage" if home else None
    frozen = {}
    known_owners = {digest(k): v for k, v in owners.items()}
    wanted = {}
    for chat, items in links.items():
        if focus is not None and focus not in items:
            continue
        if len(items) != 1:
            continue
        item = next(iter(items))
        keys = ids.get(chat, set())
        if folder and item in closed:
            path = folder / "closed" / (digest((item, closed[item], chat)) + ".json")
            old = read(path)
            hashes = set(old.get("keys", []))
            if (
                hashes
                and old.get("version") == 2
                and not any(len(v) > 1 or chat not in v for h in hashes if (v := known_owners.get(h)))
            ):
                frozen[chat] = old
                if not keys or (
                    hashes == {digest(k) for k in keys}
                    and not old["usage"]["partial"]
                    and old["usage"].get("inputs") is not None
                ):
                    continue
        if keys:
            wanted[chat] = keys
    unique = {k for keys in wanted.values() for k in keys if len(owners[k]) == 1}
    db = provider(home, unique, folder) if folder else {}
    for chat, keys in wanted.items():
        rows = []
        for key in keys & unique:
            v = metrics.get(key, {})
            cache = dict(
                total=number(v.get("totalTokens")),
                cached=number(v.get("totalCachedInputTokens")),
                inputs=number(v.get("totalInputTokens")),
                outputs=number(v.get("totalOutputTokens")),
                reasoning=number(v.get("totalReasoningOutputTokens")),
                source="Orca 缓存",
            )
            row = db.get(key, cache)
            if (cache["total"] or 0) > (row["total"] or 0):
                row = cache
            if not row["total"]:
                continue
            if row["total"] == cache["total"]:
                row = {k: row.get(k) if row.get(k) is not None else value for k, value in cache.items()}
            rows.append(row)
        if not rows:
            stats[chat]["gap"] = (
                "线程跨会话复用，无法单独归属"
                if keys - unique
                else "已有线程关联，本地用量来源未收录这个线程"
            )
            continue

        def total(k):
            return sum(r[k] for r in rows) if all(r.get(k) is not None for r in rows) else None

        u = {k: total(k) for k in ("total", "inputs", "outputs", "cached", "reasoning")}
        u.update(partial=len(rows) != len(keys), sources=sorted({r["source"] for r in rows}))
        stats[chat]["usage"] = u
        item = next(iter(links[chat]))
        if folder and item in closed:
            path = folder / "closed" / (digest((item, closed[item], chat)) + ".json")
            record = dict(
                version=2,
                keys=sorted(digest(k) for k in keys),
                usage=u,
                activity=stats[chat].get("activity"),
                at=now,
            )
            if chat in frozen and frozen[chat]["usage"] == u:
                continue
            if save(path, record):
                frozen[chat] = record
            else:
                frozen.pop(chat, None)
    for chat, old in frozen.items():
        stats.setdefault(chat, {}).update(
            usage=dict(old["usage"], snapshot=old["at"]), activity=old.get("activity")
        )
    return stats, now if any(r.get("usage") for r in stats.values()) else None
