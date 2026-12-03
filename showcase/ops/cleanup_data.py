"""Clear the live data so the demo recording starts from an empty desk.

A dry run by default: it lists what --apply would delete and the flywheel cases, which it
keeps (remove the ones you choose with `cms-delete-case T-<n>` first, while their tickets
still exist). --apply deletes only when the backup's row counts still match live data.

    cd backend && uv run python ../showcase/ops/cleanup_data.py --backup E:/LLMOps/cms-backups/2026-12-06 [--apply]
"""

import argparse
import asyncio
import json
import subprocess
import sys
from pathlib import Path

# backup_data imports `cms.config` before anything else, which must come first.
from backup_data import TABLES, backup_matches, count_rows, fetch_flywheel_cases
from cms.db.session import close_supabase, get_supabase
from postgrest.types import ReturnMethod

# Children go with their parents: chat_sessions cascades to messages and feedback; tickets
# cascades to drafts, draft_feedback, dept_responses, ticket_events and agent_runs, and sets
# cases.ticket_id to null. "id is not null" matches every row: a delete needs a filter.
DELETE_ORDER = ["inbound_emails", "chat_sessions", "tickets"]
MONGO_DROP = ["docker", "exec", "cms-mongo", "mongosh", "cms_chat", "--quiet",
              "--eval", "db.dropDatabase()"]


async def _live_counts() -> dict[str, int]:
    return {t: await count_rows(t) for t in TABLES}


def _print_counts(title: str, live: dict[str, int], backup: dict[str, int]) -> None:
    print(title)
    for t in TABLES:
        print(f"  {t:<16} {live[t]:>6}   (backup {backup.get(t, 'missing')})")


async def _cleanup(backup_dir: Path, apply: bool) -> int:
    manifest = json.loads((backup_dir / "manifest.json").read_text(encoding="utf-8"))
    try:
        live = await _live_counts()
        matches = backup_matches(manifest, live)
        print(f"Backup {backup_dir}, taken {manifest['created_at']}: "
              f"{'matches' if matches else 'does not match'} live data.\n")
        _print_counts("Rows that --apply deletes:", live, manifest["counts"])
        print("  and the Mongo database cms_chat (chat checkpoints)\n")

        cases = await fetch_flywheel_cases()
        print(f"Flywheel cases ({len(cases)}), kept unless you remove them first:")
        for c in cases:
            ticket = f"T-{c['ticket_no']}" if c["ticket_no"] is not None else "no ticket"
            print(f"  {ticket:<10} {c['title']}")

        if not apply:
            print("\nDry run: nothing was deleted.")
            return 0
        if not matches:
            print("Backup does not match live data; run backup_data.py again.", file=sys.stderr)
            return 2

        print()
        for t in DELETE_ORDER:
            await get_supabase().table(t).delete(returning=ReturnMethod.minimal) \
                .not_.is_("id", "null").execute()
            print(f"Deleted every row of {t}")
        mongo = subprocess.run(MONGO_DROP, check=True, capture_output=True, text=True)
        print(f"Mongo cms_chat: {mongo.stdout.strip()}\n")

        after = await _live_counts()
        _print_counts("Rows left:", after, manifest["counts"])
        return 0 if not any(after.values()) else 1
    finally:
        await close_supabase()


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Clear the live data for the demo recording.")
    parser.add_argument("--backup", type=Path, required=True, help="folder backup_data.py wrote")
    parser.add_argument("--apply", action="store_true", help="delete; without it, a dry run")
    args = parser.parse_args()
    return asyncio.run(_cleanup(args.backup, args.apply))


if __name__ == "__main__":
    sys.exit(main())
