"""Fill the workbench queue with four made-up complaints before the demo recording.

The recording's own tickets (the refund and the sparking charger) are filed on camera, so
they are not seeded here. Every customer is invented and every address is @example.com.

    cd backend && uv run python ../showcase/ops/seed_demo_tickets.py --api http://localhost:8000
"""

import argparse
import asyncio
import sys
import time

# The `cms.config` import must come first: importing it injects the OS trust store into
# ssl before any HTTPS client is constructed (see backend/src/cms/cli/delete_case.py).
import cms.config  # noqa: F401
import httpx
from cms.db.session import close_supabase, get_supabase

DEMO_TICKETS = [
    {
        "subject": "Wrong colour delivered",
        "body": "I ordered the BrewMate 1.7 L kettle in white (order #57102), but a teal one arrived "
        "today. I'd like the white one I paid for.",
        "customer_email": "kavya.nair@example.com",
        "severity": "normal",
    },
    {
        "subject": "Charged twice on UPI",
        "body": "My UPI app shows two debits of ₹2,499 for order #57311, but I only placed the order "
        "once. Please refund the extra charge.",
        "customer_email": "arjun.sharma@example.com",
        "severity": "high",
    },
    {
        "subject": "Marked delivered, not received",
        "body": "Tracking for order #56987 says it was delivered yesterday evening, but nothing reached "
        "me and nobody at home received a parcel.",
        "customer_email": "priya.desai@example.com",
        "severity": "high",
    },
    {
        "subject": "OTP not arriving at login",
        "body": "I'm trying to log in to my account, but the OTP never arrives by SMS. I've tried five "
        "times in the last hour.",
        "customer_email": "vikram.singh@example.com",
        "severity": "normal",
    },
]
UNSETTLED = {"new", "processing"}
POLL_SECONDS = 3
TIMEOUT_SECONDS = 90


def validate_demo_tickets(tickets: list[dict]) -> None:
    """Demo data appears on a public page: refuse any address outside example.com."""
    for ticket in tickets:
        if not ticket["customer_email"].lower().endswith("@example.com"):
            raise ValueError(f"{ticket['customer_email']} is not an @example.com address")


async def _seed(api: str) -> int:
    validate_demo_tickets(DEMO_TICKETS)
    async with httpx.AsyncClient(base_url=api, timeout=30) as client:
        created = []
        for ticket in DEMO_TICKETS:
            res = await client.post("/api/v1/tickets", json=ticket)
            res.raise_for_status()
            created.append(res.json())
            print(f"Filed T-{created[-1]['ticket_no']}: {ticket['subject']}")

    ids = [t["id"] for t in created]
    deadline = time.monotonic() + TIMEOUT_SECONDS
    try:
        while True:
            res = await get_supabase().table("tickets").select("ticket_no, status").in_("id", ids).execute()
            if all(row["status"] not in UNSETTLED for row in res.data) or time.monotonic() > deadline:
                break
            await asyncio.sleep(POLL_SECONDS)
    finally:
        await close_supabase()

    for row in sorted(res.data, key=lambda r: r["ticket_no"]):
        print(f"T-{row['ticket_no']} → {row['status']}")
    return 0 if all(row["status"] not in UNSETTLED for row in res.data) else 1


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Seed the demo queue with made-up complaints.")
    parser.add_argument("--api", default="http://localhost:8000", help="the API's base URL")
    return asyncio.run(_seed(parser.parse_args().api))


if __name__ == "__main__":
    sys.exit(main())
