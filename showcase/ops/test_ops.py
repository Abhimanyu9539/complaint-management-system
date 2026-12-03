"""The ops scripts' safety checks: cleanup needs a matching backup; demo data uses example addresses."""

import pytest
from backup_data import TABLES, backup_matches
from seed_demo_tickets import DEMO_TICKETS, validate_demo_tickets


def test_backup_matches_when_counts_equal():
    m = {"counts": {t: 3 for t in TABLES}}
    assert backup_matches(m, {t: 3 for t in TABLES})


def test_apply_refuses_without_a_matching_backup():
    m = {"counts": {t: 3 for t in TABLES}}
    live = {**{t: 3 for t in TABLES}, "tickets": 4}  # a ticket arrived after the backup
    assert not backup_matches(m, live)


def test_backup_missing_a_table_does_not_match():
    assert not backup_matches({"counts": {"tickets": 3}}, {t: 3 for t in TABLES})


def test_demo_tickets_use_example_addresses_only():
    validate_demo_tickets(DEMO_TICKETS)
    with pytest.raises(ValueError):
        validate_demo_tickets([{**DEMO_TICKETS[0], "customer_email": "someone@gmail.com"}])
