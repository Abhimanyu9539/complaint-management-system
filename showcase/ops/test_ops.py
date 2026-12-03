"""cleanup_data.py --apply deletes only when the backup's row counts still match live data."""

from backup_data import TABLES, backup_matches


def test_backup_matches_when_counts_equal():
    m = {"counts": {t: 3 for t in TABLES}}
    assert backup_matches(m, {t: 3 for t in TABLES})


def test_apply_refuses_without_a_matching_backup():
    m = {"counts": {t: 3 for t in TABLES}}
    live = {**{t: 3 for t in TABLES}, "tickets": 4}  # a ticket arrived after the backup
    assert not backup_matches(m, live)


def test_backup_missing_a_table_does_not_match():
    assert not backup_matches({"counts": {"tickets": 3}}, {t: 3 for t in TABLES})
