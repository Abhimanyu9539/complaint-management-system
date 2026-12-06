// The demo, scene by scene. Each scene's caption shows before it runs (record.mjs). Model
// waits run inside ctx.speed (4× in the video), and each workflow clip on the page is cut
// between its clip-start and clip-end markers, named after the page's workflow ids.
//
// The customers and orders are made up; every address is @example.com.

const REFUND = {
  subject: 'Refund not received after return',
  body: 'I returned my AirPure 300 purifier (order #48213) on 21 November and the pickup was confirmed, '
    + "but the ₹6,499 refund still hasn't reached my card.",
  email: 'rohan.mehta@example.com',
  severity: 'normal',
};
const CHARGER = {
  subject: 'Charger sparked while charging',
  body: 'The charger of my X200 vacuum sparked and smelled of burning plastic last night (order #4521). '
    + "I've unplugged it. Is it safe to keep using the vacuum?",
  email: 'meera.iyer@example.com',
  severity: 'high',
};
const SAFETY_ANSWER = 'Ask the customer to stop using the charger. We will send a replacement charger free '
  + 'of cost within 3 business days and collect the old one for inspection.';
const MODEL_WAIT = 240_000;
const HELD = 'Needs review before sending:'; // the draft pane's note on a held ticket
const FLYWHEEL_DAG = 'mint_cases';
const FLYWHEEL_WAIT = 300_000; // scheduling three tasks, plus a summary, a duplicate check and an ingest per ticket
// summarise's log line (backend/airflow/dags/mint_cases.py).
const SUMMARY = /Day (\d{4}-\d{2}-\d{2}): (?:(\d+) ticket\(s\), (\d+) minted, (\d+) duplicate, (\d+) skipped|nothing to mint)/;

/** Fills the public complaint form and returns the API's {id, ticket_no, status}. */
async function fileComplaint(ctx, complaint) {
  const { page, env } = ctx;
  await page.goto(`${env.app}/ticket`);
  await ctx.type(page.getByLabel('Subject'), complaint.subject);
  await ctx.type(page.getByLabel('What happened'), complaint.body, 12);
  await ctx.type(page.getByLabel('Your email'), complaint.email);
  await page.getByLabel('How urgent is this?').selectOption(complaint.severity);
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/v1\/tickets$/.test(r.url()));
  await ctx.click(page.getByRole('button', { name: 'Submit complaint' }));
  const ticket = await (await created).json();
  await page.getByRole('status').waitFor();
  return ticket;
}

/** Opens a ticket from the workbench queue and waits, sped up, for its draft. */
async function openWhenDrafted(ctx, ticket, waitCaption) {
  const { page, env } = ctx;
  if (!page.url().startsWith(`${env.app}/`) || page.url().includes('/ticket') || page.url().includes('/chat')) {
    await page.goto(`${env.app}/`);
  }
  // The row's text runs together ("…returnT-16Returns?…"), so match its reference span exactly.
  const row = page.getByRole('button').filter({ has: page.getByText(`T-${ticket.ticket_no}`, { exact: true }) });
  await ctx.click(row);
  await ctx.caption(waitCaption, 600);
  await ctx.speed(() => page.getByRole('button', { name: 'Edit', exact: true }).waitFor({ timeout: MODEL_WAIT }));
}

/** Shows an email in Mailpit, then returns to the ticket in the workbench. */
async function showEmail(ctx, subject, ticket) {
  const { page, env } = ctx;
  await page.goto(env.mailpit);
  await ctx.click(page.getByText(subject, { exact: false }).first());
  await ctx.hold(4500);
  await page.goto(`${env.app}/?ticket=${ticket.id}`);
  await page.getByText(`T-${ticket.ticket_no}`).first().waitFor();
}

/** Asks the chat assistant a question and opens one of the answer's sources: the first whose
 *  title starts with `prefer`, captioned with `preferCaption`, or else the first. */
async function ask(ctx, question, { prefer, preferCaption } = {}) {
  const { page } = ctx;
  await ctx.type(page.getByLabel('Message the assistant'), question, 30);
  await ctx.click(page.getByRole('button', { name: 'Send message' }));
  const stop = page.getByRole('button', { name: 'Stop generating' });
  await ctx.speed(async () => {
    await stop.waitFor({ timeout: 15_000 }).catch(() => {}); // a fast answer may finish first
    await stop.waitFor({ state: 'hidden', timeout: MODEL_WAIT });
  });
  await ctx.hold(2500);
  const sources = page.getByText(/^\d+ sources?$/).last();
  if (!(await sources.count())) return;
  const preferred = prefer && sources.locator(`xpath=following-sibling::button[starts-with(@title, "${prefer}")]`);
  if (preferred && (await preferred.count())) {
    await ctx.caption(preferCaption, 600);
    await ctx.click(preferred.first());
  } else {
    await ctx.click(sources.locator('xpath=following-sibling::button[1]'));
  }
  await ctx.hold(3000);
}

function istToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/** The DAG's runs, newest first, from Airflow's REST API with the UI's sign-in cookie. */
async function flywheelRuns(page) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await page.evaluate(async (dag) => {
        const res = await fetch(`/api/v2/dags/${dag}/dagRuns?order_by=-run_after&limit=20`, { credentials: 'include' });
        if (!res.ok) throw new Error(`Airflow's API answered ${res.status}`);
        return (await res.json()).dag_runs;
      }, FLYWHEEL_DAG);
    } catch (err) {
      // The UI may navigate mid-call, which destroys the page's context: ask the next document.
      if (attempt >= 5 || !/context was destroyed|navigat/i.test(err.message)) throw err;
      await page.waitForLoadState('domcontentloaded').catch(() => {});
    }
  }
}

/**
 * Triggers the flywheel DAG for today (IST) from the Airflow UI, waits for the run, and opens
 * summarise's log. Returns the summary line's counts and its locator.
 */
export async function runFlywheel(ctx) {
  const { page, env } = ctx;
  const day = istToday();
  await page.goto(`${env.airflow}/dags/${FLYWHEEL_DAG}`);
  const before = new Set((await flywheelRuns(page)).map((run) => run.dag_run_id));
  await ctx.click(page.getByRole('button', { name: /^Trigger/ }).first());
  const dialog = page.getByRole('dialog').filter({ hasText: 'Trigger Dag' });
  // The day param renders as a date input whose label is not tied to it.
  const dayField = dialog.locator('#element_day');
  await ctx.click(dayField);
  await dayField.fill(day);
  await ctx.hold(1200);
  await ctx.click(dialog.getByRole('button', { name: 'Trigger', exact: true }));

  await ctx.caption('Each resolved ticket is summarised, scrubbed, checked for duplicates and indexed.', 600);
  const run = await ctx.speed(async () => {
    const deadline = Date.now() + FLYWHEEL_WAIT;
    for (;;) {
      const fresh = (await flywheelRuns(page)).find((r) => !before.has(r.dag_run_id));
      if (fresh && (fresh.state === 'success' || fresh.state === 'failed')) return fresh;
      if (Date.now() > deadline) throw new Error(`The ${FLYWHEEL_DAG} run did not finish within ${FLYWHEEL_WAIT / 1000} s`);
      await page.waitForTimeout(2000);
    }
  });
  // A run without the day param covers yesterday, and the captions would then be wrong.
  if (run.conf?.day !== day) throw new Error(`Run ${run.dag_run_id} covers ${run.conf?.day ?? 'yesterday'}, not ${day}`);
  if (run.state !== 'success') throw new Error(`Run ${run.dag_run_id} failed; see its logs in Airflow`);

  await page.goto(`${env.airflow}/dags/${FLYWHEEL_DAG}/runs/${run.dag_run_id}/tasks/summarise`);
  const summary = page.getByText(SUMMARY).first();
  await summary.waitFor({ timeout: 60_000 });
  return { summary, ...parseSummary(await summary.textContent()) };
}

/** summarise's counts from its log line, or null for any other line. */
export function parseSummary(text) {
  const match = text.match(SUMMARY);
  if (!match) return null;
  const [, day, tickets = 0, minted = 0, duplicate = 0, skipped = 0] = match;
  return { day, tickets: +tickets, minted: +minted, duplicate: +duplicate, skipped: +skipped };
}

/** What the flywheel run did, in the caption's words: it claims only what the counts say. */
export function flywheelCaption({ tickets, minted, duplicate, skipped }) {
  if (!tickets) return 'No tickets were resolved today, so there is nothing to mint.';
  if (tickets === 1) {
    if (minted) return "Today's resolved ticket is now a past case in the knowledge base.";
    if (duplicate) return 'The LLM judge found a matching case already, so it was not minted again.';
    return "The ticket was skipped; the mint task's log says why.";
  }
  const parts = [
    minted && `${minted} minted`,
    duplicate && `${duplicate} duplicate${duplicate === 1 ? '' : 's'} skipped`,
    skipped && `${skipped} skipped`,
  ].filter(Boolean);
  return `${tickets} resolved tickets: ${parts.join(', ')}.`;
}

/**
 * Off camera, before recording: a new browser's first visit to Airflow bounces through its Home
 * page to sign in, so sign in here and let the flywheel scene open the DAG page directly.
 */
export async function prepare(context, env) {
  const page = await context.newPage();
  try {
    await page.goto(env.airflow);
    const deadline = Date.now() + 15_000;
    while (!(await context.cookies(env.airflow)).some((c) => c.name === '_token')) {
      if (Date.now() > deadline) throw new Error(`Airflow at ${env.airflow} did not sign this browser in`);
      await page.waitForTimeout(500);
    }
  } finally {
    await page.close();
  }
}

export const scenes = [
  {
    caption: 'A customer reports a missing refund on the public complaint form.',
    async run(ctx) {
      ctx.mark('clip-start', { name: 'intake' });
      ctx.state.refund = await fileComplaint(ctx, REFUND);
      await ctx.caption(`Saved as T-${ctx.state.refund.ticket_no}. The ticket graph starts on it in the background.`, 3000);
    },
  },
  {
    caption: 'A support agent signs in to the workbench.',
    async run(ctx) {
      const { page, env, state } = ctx;
      await page.goto(`${env.app}/login`);
      await ctx.type(page.getByLabel('Email'), env.email);
      // The label reads "Password*" (a required mark), and the eye button is "Show password".
      const password = page.getByLabel(/^Password/);
      await ctx.click(password);
      await password.fill(env.password);
      await ctx.click(page.getByRole('button', { name: 'Sign in', exact: true }));
      await page.waitForURL(`${env.app}/`);
      await openWhenDrafted(ctx, state.refund,
        'The graph masks personal data, ranks 12 departments, retrieves policies and past cases, and drafts a cited reply.');
      const held = await page.getByText(HELD).isVisible();
      await ctx.caption(held ? 'Held for review: the reasons are listed above the draft.'
        : 'Drafted. The review gate found nothing that needs a second look.', 2500);
      ctx.mark('clip-end', { name: 'intake' });

      ctx.mark('clip-start', { name: 'review-send' });
      await ctx.caption('The draft cites the policy it relies on, as [1].', 600);
      await ctx.point(page.getByRole('button', { name: 'Edit', exact: true }), 2500);
      ctx.mark('poster');
      await ctx.caption('The predicted department, with its confidence and the runner-up.', 600);
      await ctx.point(page.getByRole('heading', { name: 'Predicted department' }), 2800);
      await ctx.caption('The policies it retrieved, and similar past cases, each with its score.', 600);
      await ctx.point(page.getByRole('heading', { name: 'Policy context' }), 2400);
      await ctx.point(page.getByRole('heading', { name: 'Similar past cases' }), 2400);
    },
  },
  {
    caption: 'The agent edits the greeting, then sends the reply.',
    async run(ctx) {
      const { page, state } = ctx;
      await ctx.click(page.getByRole('button', { name: 'Edit', exact: true }));
      const reply = page.getByLabel('Reply');
      // Replace a short greeting line ("Dear customer,") if the draft opens with one.
      const greeting = await reply.evaluate((el) => {
        const first = el.value.split('\n')[0];
        const end = first.length <= 40 && /,\s*$/.test(first) ? first.length : 0;
        el.focus();
        el.setSelectionRange(0, end);
        return { end, first: first.trim() };
      });
      const hello = greeting.first === 'Hi Rohan,' ? 'Hello Rohan,' : 'Hi Rohan,'; // always a real edit
      await page.keyboard.type(greeting.end ? hello : `${hello}\n\n`, { delay: 60 });
      await ctx.hold(1200);
      await ctx.click(page.getByRole('button', { name: 'Done editing' }));
      await ctx.click(page.getByRole('button', { name: 'Send to customer' }));
      await ctx.hold(1500);
      await ctx.click(page.getByRole('button', { name: 'Send email' }));
      // The app's note reads "Sent to the customer · <accepted|edited>."
      const sent = page.getByText(/^Sent to the customer/);
      await sent.waitFor({ timeout: 60_000 });
      const edited = /edited\.?$/.test((await sent.textContent()).trim());
      await ctx.caption(edited ? 'Sent. The edit is saved as feedback, and the ticket is resolved.'
        : 'Sent, and the ticket is resolved.', 3000);
      await ctx.caption('The customer gets the reply without the citation markers. A local mail catcher stands in for the inbox.', 600);
      await showEmail(ctx, `Re: ${REFUND.subject} [T-${state.refund.ticket_no}]`, state.refund);
      ctx.mark('clip-end', { name: 'review-send' });
    },
  },
  {
    caption: 'Another complaint: a vacuum charger sparked while charging.',
    async run(ctx) {
      const { page, state } = ctx;
      ctx.mark('clip-start', { name: 'escalation' });
      state.charger = await fileComplaint(ctx, CHARGER);
      await openWhenDrafted(ctx, state.charger, `T-${state.charger.ticket_no} goes through the same graph.`);
      if (await page.getByText(HELD).isVisible()) {
        await ctx.caption('Held for review, with the reasons in plain words.', 600);
        await ctx.point(page.getByText(HELD), 3500);
      }

      await ctx.caption('The agent escalates to Product Safety, and the model drafts the question.', 600);
      await ctx.click(page.getByRole('button', { name: 'Escalate' }));
      // Exact: "Question for the department" is on screen too.
      await page.getByLabel('Department', { exact: true }).selectOption({ label: 'Product Safety' });
      const question = page.getByLabel('Question for the department');
      await ctx.speed(() => page.waitForFunction(
        () => [...document.querySelectorAll('textarea')].some((t) => !t.disabled && t.value.trim().length > 40),
        null, { timeout: MODEL_WAIT },
      ));
      await ctx.point(question, 3500);
      await ctx.click(page.getByRole('button', { name: 'Send to department' }));
      const answerBox = page.getByLabel("Product Safety's answer");
      await answerBox.waitFor({ timeout: 60_000 });
      await ctx.caption(`The question goes to the department by email, tagged [T-${state.charger.ticket_no}].`, 600);
      await showEmail(ctx, `[T-${state.charger.ticket_no}] Question from Customer Care`, state.charger);

      await ctx.caption("Product Safety replies. The agent pastes the answer into the workbench.", 1200);
      await ctx.click(answerBox);
      await answerBox.fill(SAFETY_ANSWER);
      await ctx.hold(1500);
      await ctx.click(page.getByRole('button', { name: 'Save answer and redraft' }));
      await ctx.caption('The graph runs again, with the department\'s answer as source [1].', 600);
      // The guidance heading is on screen before the redraft starts. The drafting note shows it
      // running, and the note going away is the new draft arriving.
      const drafting = page.getByText('Drafting in progress…');
      await ctx.speed(async () => {
        await drafting.waitFor({ timeout: 30_000 });
        await drafting.waitFor({ state: 'hidden', timeout: MODEL_WAIT });
      });
      await ctx.point(page.getByRole('heading', { name: 'Department guidance' }), 3000);
      await ctx.point(page.getByRole('button', { name: 'Edit', exact: true }), 2500);
      ctx.mark('clip-end', { name: 'escalation' });
    },
  },
  {
    caption: 'Agents can also ask the chat assistant about policy and past cases.',
    async run(ctx) {
      const { page, env } = ctx;
      ctx.mark('clip-start', { name: 'chat' });
      await page.goto(`${env.app}/chat`);
      await ask(ctx, "What's our replacement window for a defective unit?");
      await ctx.caption('A follow-up. The assistant rewrites it into a standalone question before searching.', 600);
      await ask(ctx, 'And if the customer has already opened the box?');
      ctx.mark('clip-end', { name: 'chat' });
    },
  },
  {
    caption: 'Admins see the health of every service the app depends on.',
    async run(ctx) {
      const { page, env } = ctx;
      await page.goto(`${env.app}/admin`);
      // Every load probes each dependency for real, which takes a few seconds.
      await ctx.speed(() => page.getByText(/^(All systems go|Degraded)$/).waitFor({ timeout: 60_000 }),
        ' (checking each service, shown at 4× speed)');
      await ctx.point(page.getByText('System health').first(), 3500);
      await ctx.caption('Every graph run is recorded: each node\'s timing, and every model call with its tokens and cost.', 600);
      await page.goto(`${env.app}/admin/activity`);
      await ctx.hold(2500);
      await ctx.click(page.locator('tr[role="button"]').first());
      await ctx.hold(5000);
      await page.keyboard.press('Escape');
    },
  },
  {
    caption: 'Prometheus alert rules: model spend, failed runs, guard failures and a slow ticket graph.',
    async run(ctx) {
      const { page, env } = ctx;
      await page.goto(`${env.prometheus}/alerts`);
      const rule = page.getByText('LlmDailyBudgetExceeded', { exact: true });
      await rule.waitFor();
      await ctx.hold(1500);
      await ctx.click(rule);
      await ctx.caption('The spend rule fires when model calls over the last 24 hours cost more than $5.', 4500);
    },
  },
  {
    caption: 'Each night Airflow turns the previous day\'s resolved tickets into searchable cases. Here it runs for today.',
    async run(ctx) {
      const { page, env, state } = ctx;
      ctx.mark('clip-start', { name: 'flywheel' });
      const result = await runFlywheel(ctx);
      await ctx.point(result.summary, 600);
      await ctx.caption(flywheelCaption(result), 3500);

      await page.goto(`${env.app}/chat`);
      // The chat reopens the last conversation; this question gets one of its own.
      await ctx.click(page.getByRole('button', { name: 'New chat', exact: true }).filter({ visible: true }).first());
      await ctx.caption('An agent asks the assistant about the same kind of complaint.', 600);
      // Minted cases are titled "T-<n> — department / category"; claim a citation only if it is there.
      const n = state.refund?.ticket_no;
      await ask(ctx, 'Have we seen a refund delayed after a return pickup before?', n && result.minted
        ? { prefer: `T-${n} `, preferCaption: `It cites T-${n}, the case minted a moment ago.` } : {});
      ctx.mark('clip-end', { name: 'flywheel' });
    },
  },
];
