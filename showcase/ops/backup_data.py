"""Back up the live data before cleanup_data.py clears it for the demo recording.

Writes one JSONL file per table, the flywheel cases with their ticket numbers, a dump of
the chat checkpoints in Mongo, and manifest.json with the row counts. The backup holds
customers' personal data, so it must live outside the repo.

    cd backend && uv run python ../showcase/ops/backup_data.py --out E:/LLMOps/cms-backups/2026-12-06
"""

import argparse
import asyncio
import json
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

# The `cms.config` import must come first: importing it injects the OS trust store into
# ssl before any HTTPS client is constructed (see backend/src/cms/cli/delete_case.py).
import cms.config  # noqa: F401
from cms.db.session import close_supabase, get_supabase

TABLES = [
    "tickets", "drafts", "draft_feedback", "dept_responses", "ticket_events",
    "agent_runs", "inbound_emails", "chat_sessions", "messages", "feedback",
]
PAGE = 1000  # Supabase returns at most 1000 rows per request
REPO = Path(__file__).resolve().parents[2]
MONGO_DUMP = ["docker", "exec", "cms-mongo", "mongodump", "--db", "cms_chat",
              "--archive=/tmp/cms_chat.gz", "--gzip"]


async def count_rows(table: str) -> int:
    res = await get_supabase().table(table).select("id", count="exact", head=True).execute()
    return res.count or 0


async def _all_rows(table: str, columns: str = "*", **equals) -> list[dict]:
    """Every row, a page at a time, ordered by id so pages neither overlap nor skip."""
    rows: list[dict] = []
    while True:
        query = get_supabase().table(table).select(columns)
        for column, value in equals.items():
            query = query.eq(column, value)
        res = await query.order("id").range(len(rows), len(rows) + PAGE - 1).execute()
        rows.extend(res.data)
        if len(res.data) < PAGE:
            return rows


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="\n") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


async def export_table(table: str, out_dir: Path) -> int:
    rows = await _all_rows(table)
    _write_jsonl(out_dir / f"{table}.jsonl", rows)
    return len(rows)


async def fetch_flywheel_cases() -> list[dict]:
    """Cases minted from tickets, each with its `ticket_no` (None once its ticket is gone)."""
    rows = await _all_rows("cases", "*, tickets(ticket_no)", source="flywheel")
    for row in rows:
        ticket = row.pop("tickets", None)
        row["ticket_no"] = ticket["ticket_no"] if ticket else None
    return rows


def write_manifest(out_dir: Path, counts: dict[str, int], flywheel_cases: list[dict]) -> Path:
    path = out_dir / "manifest.json"
    manifest = {
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "counts": counts,
        "flywheel_cases": flywheel_cases,
    }
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def backup_matches(manifest: dict, live_counts: dict[str, int]) -> bool:
    """True only if the backup has every table, each with the row count it has live."""
    counts = manifest.get("counts", {})
    return all(t in counts and t in live_counts and counts[t] == live_counts[t] for t in TABLES)


async def _backup(out_dir: Path) -> int:
    try:
        counts = {}
        for table in TABLES:
            counts[table] = await export_table(table, out_dir)
            print(f"{table:<16} {counts[table]:>6} rows")
        cases = await fetch_flywheel_cases()
        _write_jsonl(out_dir / "flywheel_cases.jsonl", cases)
        print(f"{'flywheel cases':<16} {len(cases):>6} rows")
    finally:
        await close_supabase()

    subprocess.run(MONGO_DUMP, check=True, capture_output=True, text=True)
    subprocess.run(["docker", "cp", "cms-mongo:/tmp/cms_chat.gz", str(out_dir)], check=True,
                   capture_output=True, text=True)
    print(f"{'cms_chat.gz':<16} {(out_dir / 'cms_chat.gz').stat().st_size:>6} bytes")

    summary = [{"id": c["id"], "title": c["title"], "ticket_no": c["ticket_no"]} for c in cases]
    print(f"Wrote {write_manifest(out_dir, counts, summary)}")
    return 0


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Back up the live data before cleanup_data.py.")
    parser.add_argument("--out", type=Path, required=True, help="backup folder, outside the repo")
    out_dir = parser.parse_args().out.resolve()
    if out_dir == REPO or REPO in out_dir.parents:
        parser.error("the backup holds personal data; write it outside the repo")
    out_dir.mkdir(parents=True, exist_ok=True)
    return asyncio.run(_backup(out_dir))


if __name__ == "__main__":
    sys.exit(main())
