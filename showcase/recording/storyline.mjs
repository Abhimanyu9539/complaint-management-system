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
  const row = page.getByRole('button').filter({ hasText: new RegExp(`\\bT-${ticket.ticket_no}\\b`) });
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

/** Asks the chat assistant a question and opens the answer's first source. */
async function ask(ctx, question) {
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
  if (await sources.count()) {
    await ctx.click(sources.locator('xpath=following-sibling::button[1]'));
    await ctx.hold(3000);
  }
}

function istToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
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
      await page.getByLabel('Password', { exact: true }).fill(env.password);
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
        return end;
      });
      await page.keyboard.type(greeting ? 'Hi Rohan,' : 'Hi Rohan,\n\n', { delay: 60 });
      await ctx.hold(1200);
      await ctx.click(page.getByRole('button', { name: 'Done editing' }));
      await ctx.click(page.getByRole('button', { name: 'Send to customer' }));
      await ctx.hold(1500);
      await ctx.click(page.getByRole('button', { name: 'Send email' }));
      await page.getByText('Sent to the customer').waitFor({ timeout: 60_000 });
      await ctx.caption('Sent. The edit is saved as feedback, and the ticket is resolved.', 3000);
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
      await page.getByLabel('Department').selectOption({ label: 'Product Safety' });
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
      await ctx.speed(() => page.getByRole('heading', { name: 'Department guidance' }).waitFor({ timeout: MODEL_WAIT }));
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
      await ctx.hold(5000);
    },
  },
  {
    caption: 'Each night Airflow turns the previous day\'s resolved tickets into searchable cases. Here it runs for today.',
    async run(ctx) {
      const { page, env } = ctx;
      ctx.mark('clip-start', { name: 'flywheel' });
      await page.goto(`${env.airflow}/dags/mint_cases`);
      await ctx.click(page.getByRole('button', { name: /^Trigger/ }).first());
      const day = page.getByLabel(/day/i).first();
      await day.waitFor();
      await ctx.click(day);
      await day.fill(istToday());
      await ctx.hold(1200);
      await ctx.click(page.getByRole('dialog').getByRole('button', { name: /^Trigger/ }));

      await ctx.caption('Each resolved ticket is summarised, scrubbed, checked for duplicates and indexed.', 600);
      const summary = page.getByText(/Day \d{4}-\d{2}-\d{2}: (\d+ ticket|nothing to mint)/);
      await ctx.speed(async () => {
        // The run page lists the tasks; the summary line is in summarise's log.
        await page.getByText(/^summarise/).first().waitFor({ timeout: MODEL_WAIT });
        await page.getByText('success').first().waitFor({ timeout: MODEL_WAIT });
      });
      await ctx.click(page.getByText(/^summarise/).first());
      await summary.first().waitFor({ timeout: 60_000 });
      const line = await summary.first().textContent();
      const minted = Number(line.match(/(\d+) minted/)?.[1] ?? 0);
      const duplicate = Number(line.match(/(\d+) duplicate/)?.[1] ?? 0);
      await ctx.point(summary.first(), 600);
      await ctx.caption(minted ? 'The refund ticket is now a case in the knowledge base.'
        : duplicate ? 'Duplicate case skipped by the LLM judge.' : 'Nothing new to mint for today.', 3500);

      await page.goto(`${env.app}/chat`);
      await ctx.caption(minted ? 'The next agent who asks finds it.' : 'Asking the assistant about the same kind of complaint.', 600);
      await ask(ctx, 'Have we seen a refund delayed after a return pickup before?');
      ctx.mark('clip-end', { name: 'flywheel' });
    },
  },
];
