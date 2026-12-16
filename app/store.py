"""SQLite history of simulated runs and the anomalies detected in them.

The simulation itself stays in memory. This module keeps only what the operator needs to trace a
detection afterwards: which run produced it, which records and timestamps it covers, which limits
applied, and when the dashboard noticed it. If the database cannot be opened the dashboard keeps
working and reports that history is not being saved.
"""
from __future__ import annotations

import json
import logging
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from threading import RLock

from . import events

log = logging.getLogger("solarspc.store")
STATE_DIR = Path(os.environ.get("STATE_DIR", Path(__file__).resolve().parent.parent / "state"))
FILENAME = "solarspc.sqlite3"
# An event counts as active only if the latest analysis confirmed it this recently.
FRESH_SECONDS = 30
SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    group_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    epoch_ms INTEGER NOT NULL,
    rate REAL NOT NULL,
    warmup INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    kind TEXT NOT NULL,
    chart TEXT NOT NULL DEFAULT '',
    param TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    first_seq INTEGER NOT NULL,
    last_seq INTEGER NOT NULL,
    first_ms INTEGER NOT NULL,
    last_ms INTEGER NOT NULL,
    points INTEGER NOT NULL,
    status TEXT NOT NULL,
    detected_seq INTEGER NOT NULL,
    detected_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    context TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_lookup ON events (run_id, kind, param, chart, last_seq);
CREATE INDEX IF NOT EXISTS events_time ON events (first_ms);
"""

_lock = RLock()
_conn: sqlite3.Connection | None = None
_failed = False


def now() -> datetime:
    return datetime.now(timezone.utc)


def _stamp(moment: datetime) -> str:
    return moment.isoformat(timespec="milliseconds")


def _db() -> sqlite3.Connection | None:
    global _conn, _failed
    if _conn is None and not _failed:
        try:
            STATE_DIR.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(STATE_DIR / FILENAME, check_same_thread=False, timeout=10)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA foreign_keys=ON")
            conn.executescript(SCHEMA)
            _conn = conn
        except (OSError, sqlite3.Error) as exc:
            _failed = True
            log.warning("History is not being saved. Could not open %s: %s", STATE_DIR / FILENAME, exc)
    return _conn


def available() -> bool:
    with _lock:
        return _db() is not None


def _json(value) -> str:
    return json.dumps(value, default=float, separators=(",", ":"))


def record(run: dict, latest: tuple[int, int], param: str, episodes: list[dict],
           states: list[dict], injections: list[dict]) -> None:
    """Log one analysis of a live run. Safe to repeat: the same detection updates its existing row."""
    with _lock:
        conn = _db()
        if conn is None:
            return
        stamp = _stamp(now())
        try:
            with conn:
                conn.execute(
                    "INSERT OR IGNORE INTO runs VALUES (?,?,?,?,?,?,?)",
                    (run["run_id"], run["dataset_id"], run["group"], stamp,
                     run["epoch_ms"], run["rate"], run["warmup"]),
                )
                touched = [_upsert_signal(conn, run["run_id"], param, ep, latest, stamp) for ep in episodes]
                _end_untouched(conn, run["run_id"], param, {i for i in touched if i}, stamp)
                for state in states:
                    _track_state(conn, run["run_id"], state, latest, stamp)
                for injection in injections:
                    _log_injection(conn, run["run_id"], injection, stamp)
                conn.execute(
                    "UPDATE events SET status='ended', updated_at=? "
                    "WHERE run_id=? AND kind='injection' AND status='active' AND last_seq<=?",
                    (stamp, run["run_id"], latest[0]),
                )
        except sqlite3.Error as exc:
            log.warning("Could not save detections: %s", exc)


def _upsert_signal(conn, run_id, param, ep, latest, stamp) -> int | None:
    """Insert an episode, or widen the stored one that overlaps or touches it."""
    rows = conn.execute(
        "SELECT * FROM events WHERE run_id=? AND kind='signal' AND param=? AND chart=? "
        "AND last_seq>=? AND first_seq<=? ORDER BY first_seq",
        (run_id, param, ep["chart"], ep["first_seq"] - 1, ep["last_seq"] + 1),
    ).fetchall()
    status = "active" if ep["active"] else "ended"
    if not rows:
        cursor = conn.execute(
            "INSERT INTO events (run_id,kind,chart,param,severity,title,detail,first_seq,last_seq,"
            "first_ms,last_ms,points,status,detected_seq,detected_at,updated_at,context) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (run_id, "signal", ep["chart"], param, ep["severity"], ep["title"], ep["detail"],
             ep["first_seq"], ep["last_seq"], ep["first_ms"], ep["last_ms"], ep["points"], status,
             latest[0], stamp, stamp, _json(ep["context"])),
        )
        return cursor.lastrowid if ep["active"] else None
    keep = rows[0]
    context = json.loads(keep["context"])
    if ep["extreme"]["excess"] > context["extreme"].get("excess", 0):
        context["extreme"] = ep["extreme"]
    first = min([(ep["first_seq"], ep["first_ms"])] + [(r["first_seq"], r["first_ms"]) for r in rows])
    last = max([(ep["last_seq"], ep["last_ms"])] + [(r["last_seq"], r["last_ms"]) for r in rows])
    points = max(ep["points"], sum(r["points"] for r in rows))
    conn.execute(
        "UPDATE events SET first_seq=?, first_ms=?, last_seq=?, last_ms=?, points=?, detail=?, status=?, "
        "updated_at=?, context=? WHERE id=?",
        (*first, *last, points, events.describe(ep["chart"], points, context["extreme"], context.get("unit", "")),
         status, stamp, _json(context), keep["id"]),
    )
    for extra in rows[1:]:
        conn.execute("DELETE FROM events WHERE id=?", (extra["id"],))
    return keep["id"] if ep["active"] else None


def _end_untouched(conn, run_id, param, touched: set, stamp) -> None:
    """Episodes that are no longer flagged by the latest analysis stay on record but stop being active."""
    for row in conn.execute(
        "SELECT id FROM events WHERE run_id=? AND kind='signal' AND param=? AND status='active'", (run_id, param)
    ).fetchall():
        if row["id"] not in touched:
            conn.execute("UPDATE events SET status='ended', updated_at=? WHERE id=?", (stamp, row["id"]))


def _track_state(conn, run_id, state, latest, stamp) -> None:
    """Forecast warnings and risk levels are states: one row per stretch during which they hold."""
    row = conn.execute(
        "SELECT * FROM events WHERE run_id=? AND kind=? AND param=? AND status='active'",
        (run_id, state["kind"], state["param"]),
    ).fetchone()
    seq, ms = latest
    if not state["active"]:
        if row:
            conn.execute("UPDATE events SET status='ended', updated_at=? WHERE id=?", (stamp, row["id"]))
        return
    if not row:
        conn.execute(
            "INSERT INTO events (run_id,kind,chart,param,severity,title,detail,first_seq,last_seq,"
            "first_ms,last_ms,points,status,detected_seq,detected_at,updated_at,context) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (run_id, state["kind"], "", state["param"], state["severity"], state["title"], state["detail"],
             seq, seq, ms, ms, 1, "active", seq, stamp, stamp, _json(state["context"])),
        )
        return
    rank = {"low": 0, "medium": 1, "high": 2}
    severity = max(row["severity"], state["severity"], key=lambda s: rank.get(s, -1))
    conn.execute(
        "UPDATE events SET severity=?, title=?, detail=?, last_seq=?, last_ms=?, points=?, updated_at=?, context=? "
        "WHERE id=?",
        (severity, state["title"], state["detail"], seq, ms, seq - row["first_seq"] + 1, stamp,
         _json(state["context"]), row["id"]),
    )


def _log_injection(conn, run_id, injection, stamp) -> None:
    exists = conn.execute(
        "SELECT 1 FROM events WHERE run_id=? AND kind='injection' AND first_seq=?", (run_id, injection["seq"])
    ).fetchone()
    if exists:
        return
    conn.execute(
        "INSERT INTO events (run_id,kind,chart,param,severity,title,detail,first_seq,last_seq,"
        "first_ms,last_ms,points,status,detected_seq,detected_at,updated_at,context) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (run_id, "injection", "", injection["param"], "info", injection["title"], injection["detail"],
         injection["seq"], injection["end_seq"], injection["ms"], injection["end_ms"],
         injection["end_seq"] - injection["seq"], "active", injection["seq"], stamp, stamp,
         _json(injection["context"])),
    )


def timeline(dataset_id: str, group: str, limit: int = 300) -> dict:
    """Newest-first events for every saved run of one line and tool filter."""
    with _lock:
        conn = _db()
        if conn is None:
            return {"persistent": False, "total": 0, "events": [], "runs": []}
        where = "FROM events e JOIN runs r ON r.run_id=e.run_id WHERE r.dataset_id=? AND r.group_name=?"
        args = (dataset_id, group)
        total = conn.execute(f"SELECT COUNT(*) {where}", args).fetchone()[0]
        rows = conn.execute(
            f"SELECT e.*, r.epoch_ms {where} ORDER BY e.first_ms DESC, e.id DESC LIMIT ?", (*args, limit)
        ).fetchall()
        runs = conn.execute(
            "SELECT run_id, created_at, epoch_ms, rate FROM runs WHERE dataset_id=? AND group_name=? "
            "ORDER BY created_at DESC LIMIT 25",
            args,
        ).fetchall()
    moment = now()
    return {
        "persistent": True,
        "total": total,
        "events": [_event(row, moment) for row in rows],
        "runs": [dict(row) for row in runs],
    }


def _event(row: sqlite3.Row, moment: datetime) -> dict:
    age = (moment - datetime.fromisoformat(row["updated_at"])).total_seconds()
    return {
        "id": row["id"],
        "origin": "simulated",
        "run": row["run_id"],
        "kind": row["kind"],
        "chart": row["chart"] or None,
        "param": row["param"],
        "severity": row["severity"],
        "title": row["title"],
        "detail": row["detail"],
        "first_record": row["first_seq"],
        "last_record": row["last_seq"],
        "start": row["first_ms"],
        "end": row["last_ms"],
        "points": row["points"],
        "status": "active" if row["status"] == "active" and age <= FRESH_SECONDS else "ended",
        "detected_at": row["detected_at"],
        "detected_record": row["detected_seq"],
        "updated_at": row["updated_at"],
        "context": json.loads(row["context"]),
    }
