"""Create the demo admin who signs in during the recording: Ananya Rao, a made-up person.

The password comes from DEMO_ADMIN_PASSWORD only, and is never printed or saved. Running it
again for an existing account only sets the role and the display name.

    cd backend && DEMO_ADMIN_PASSWORD=… uv run python ../showcase/ops/create_demo_admin.py
"""

import asyncio
import os
import sys

# The `cms.config` import must come first: importing it injects the OS trust store into
# ssl before any HTTPS client is constructed (see backend/src/cms/cli/delete_case.py).
import cms.config  # noqa: F401
from cms.db.session import close_supabase, get_supabase

EMAIL = "ananya.rao@example.com"
NAME = "Ananya Rao"
PER_PAGE = 1000


async def _find_user(email: str):
    page = 1
    while True:
        users = await get_supabase().auth.admin.list_users(page=page, per_page=PER_PAGE)
        for user in users:
            if (user.email or "").lower() == email:
                return user
        if len(users) < PER_PAGE:
            return None
        page += 1


async def _create(password: str | None) -> int:
    try:
        user = await _find_user(EMAIL)
        if user is None:
            if not password:
                print("Set DEMO_ADMIN_PASSWORD to create the account.", file=sys.stderr)
                return 2
            res = await get_supabase().auth.admin.create_user({
                "email": EMAIL,
                "password": password,
                "email_confirm": True,
                "user_metadata": {"display_name": NAME},
            })
            user = res.user
            print(f"Created {EMAIL}")
        else:
            print(f"{EMAIL} exists; its password is unchanged")
        # The sign-up trigger made the profile as an agent; the demo signs in as an admin.
        await get_supabase().table("profiles").update(
            {"role": "admin", "display_name": NAME, "is_active": True}
        ).eq("id", user.id).execute()
        print(f"{NAME} is an active admin")
        return 0
    finally:
        await close_supabase()


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    return asyncio.run(_create(os.environ.get("DEMO_ADMIN_PASSWORD")))


if __name__ == "__main__":
    sys.exit(main())
