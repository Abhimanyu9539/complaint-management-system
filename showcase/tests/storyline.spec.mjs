import { test, expect } from '@playwright/test';
import { flywheelCaption, parseSummary } from '../recording/storyline.mjs';

// summarise's log lines, as mint_cases.py writes them and the Airflow UI shows them.
test('parses a summary line with counts', () => {
  expect(parseSummary('[2026-12-06 15:02:11] INFO - Day 2026-12-06: 3 ticket(s), 1 minted, 1 duplicate, 1 skipped'))
    .toEqual({ day: '2026-12-06', tickets: 3, minted: 1, duplicate: 1, skipped: 1 });
});

test('parses a day with nothing to mint as zero counts', () => {
  expect(parseSummary('[2026-11-14 22:43:58] INFO - Day 2026-11-13: nothing to mint'))
    .toEqual({ day: '2026-11-13', tickets: 0, minted: 0, duplicate: 0, skipped: 0 });
});

test('ignores log lines that are not the summary', () => {
  expect(parseSummary("Done. Returned value was: {'day': '2026-11-13', 'tickets': 0}")).toBeNull();
});

test('the flywheel caption claims only what the counts say', () => {
  const counts = (c) => ({ tickets: 0, minted: 0, duplicate: 0, skipped: 0, ...c });
  expect(flywheelCaption(counts({}))).toBe('No tickets were resolved today, so there is nothing to mint.');
  expect(flywheelCaption(counts({ tickets: 1, minted: 1 })))
    .toBe("Today's resolved ticket is now a past case in the knowledge base.");
  expect(flywheelCaption(counts({ tickets: 1, duplicate: 1 })))
    .toBe('The LLM judge found a matching case already, so it was not minted again.');
  expect(flywheelCaption(counts({ tickets: 1, skipped: 1 }))).toBe("The ticket was skipped; the mint task's log says why.");
  expect(flywheelCaption(counts({ tickets: 3, minted: 2, duplicate: 1 }))).toBe('3 resolved tickets: 2 minted, 1 duplicate skipped.');
});
