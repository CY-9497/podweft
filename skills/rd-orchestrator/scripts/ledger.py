"""SQLite transactions for the local scheduler."""
import contextlib
import sqlite3

@contextlib.contextmanager
def transaction(home):
    state=home/'state.sqlite'
    if not state.is_file():
        raise ValueError('找不到调度台账')
    with contextlib.closing(sqlite3.connect(state,timeout=10)) as db:
        db.execute("BEGIN IMMEDIATE")
        yield db
        db.commit()
