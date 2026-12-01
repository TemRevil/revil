/** The MCP tools that change portfolio projects and the treasury, and send receipts. */
import { z } from "zod";
import { FieldPath } from "firebase-admin/firestore";
import { LEGACY_PAYMENT_LABEL, buildReceiptHtml, projectReceiptLine, receiptNumber, receiptPaymentRows, type ReceiptLine } from "./receipt";
import { buildItemizedReceiptHtml, resolveItemizedLines, revReceiptNumber } from "./itemizedReceipt";
import { CURRENCIES, DEFAULT_RATES, convert, hasInstallments, projectContractTotal, type Currency } from "./money";
import { rand } from "./mcpGrants";
import { INVALID_DATE, isValidYmd, projectNameError, receiptRecipient } from "./mcpRules";
import { incomeEntryId, recordIncome } from "./mcpWrites";
import { DEFAULT_TREASURY_CURRENCY, db, entries, fail, now, ok, readEntries, round2, sendReceiptMail, type Income, type McpServerInstance, type Project, type TimeInfo, type TreasurySettings } from "./mcpCore";

export function registerTreasuryTools(server: McpServerInstance, time: TimeInfo): void {
  // Resolve the date to stamp on a treasury entry. The client (an LLM) has no reliable
  // clock and tends to reuse a stale "today", so the SERVER is the source of truth:
  //  - omitted  -> stamp the server's own current local date (time.date), never the
  //    client's guess. This is the common "log it for today" path.
  //  - provided -> only accepted for BACKDATING a real past entry; a future date (past the
  //    server's today) is rejected as a stale/guessed clock.
  // `time.date` is the owner-local date computed fresh when this connection opened.
  // YYYY-MM-DD compares chronologically as plain strings.
  const resolveEntryDate = (input?: string): { date?: string; error?: string } => {
    if (!input) return { date: time.date };
    if (!isValidYmd(input)) return { error: INVALID_DATE };
    if (input > time.date) {
      return { error: `That date (${input}) is in the future - the server's current date is ${time.date}. Omit \`date\` to log it for today, or pass a real past date to backdate.` };
    }
    return { date: input };
  };

  server.registerTool("create_or_update_project",
    {
      title: "Create or update a project",
      description: "Add a new portfolio project or update an existing one (matched by name). This is a partial update: only the fields you pass are written, and any field you omit is left exactly as it was - so editing one field never wipes the others.",
      inputSchema: {
        name: z.string().min(1).describe("Project name (also the document id)"),
        description: z.string().optional().describe("The short summary (1-2 sentences): cards, the project popup and search snippets"),
        caseStudy: z.string().optional().describe("The long write-up shown only on the project's own page (/projects/<slug>), folded under 'The story behind it'. Plain text: '### Heading' lines, '- ' bullets, **bold**, blank lines between paragraphs"),
        liveLink: z.string().optional(),
        repoLink: z.string().optional(),
        downloadLink: z.string().optional(),
        tags: z.array(z.string()).optional(),
        listing: z.number().optional().describe("Sort order (lower shows first)"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      // The name is the document id, so a "/" or a reserved id would write somewhere else.
      const nameError = projectNameError(a.name);
      if (nameError) return fail(nameError);
      // Build the write from ONLY the fields the caller actually passed. Firestore
      // Fields we DON'T include are preserved untouched. Previously the four
      // link/description keys were always written with a `?? ""` fallback, so a partial
      // edit (e.g. just description) silently blanked Live/Repository/Download Link.
      // Omitting absent fields makes every edit a true non-destructive merge.
      const doc: Record<string, unknown> = {};
      if (a.description !== undefined) doc.Description = a.description;
      if (a.caseStudy !== undefined) doc["Case Study"] = a.caseStudy;
      if (a.liveLink !== undefined) doc["Live Link"] = a.liveLink;
      if (a.repoLink !== undefined) doc["Repository Link"] = a.repoLink;
      if (a.downloadLink !== undefined) doc["Download Link"] = a.downloadLink;
      if (a.tags) {
        const tagsMap: Record<string, string> = {};
        a.tags.forEach((t, i) => { tagsMap[(i + 1).toString()] = t; });
        doc.Tags = tagsMap;
      }
      if (typeof a.listing === "number") doc.Listing = a.listing;

      if (!Object.keys(doc).length) {
        return fail("Nothing to write - pass at least one field besides name (description, caseStudy, liveLink, repoLink, downloadLink, tags, or listing).");
      }

      // mergeFields, not merge: merge deep-merges maps, so a shorter tag list kept the
      // old list's extra numbered keys (5 tags written over 7 left 7, two of them stale).
      // mergeFields replaces each written field whole and leaves the rest alone.
      await db().doc(`Projects/${a.name}`).set(doc, { mergeFields: Object.keys(doc).map((k) => new FieldPath(k)) });
      return ok({ status: "saved", id: a.name, changed: Object.keys(doc) });
    });

  server.registerTool("delete_project",
    {
      title: "Delete a project",
      description: "Permanently remove a portfolio project by name.",
      inputSchema: { name: z.string().min(1) },
      annotations: { destructiveHint: true },
    },
    async (a) => {
      const nameError = projectNameError(a.name);
      if (nameError) return fail(nameError);
      const ref = db().doc(`Projects/${a.name}`);
      if (!(await ref.get()).exists) return fail(`No project named "${a.name}". Use list_projects to find the exact name.`);
      await ref.delete();
      return ok({ status: "deleted", id: a.name });
    });

  server.registerTool("add_account",
    {
      title: "Add a treasury account",
      description: "Create a money account (bank/cash/card/wallet) that income lands in and expenses are paid from.",
      inputSchema: {
        name: z.string().min(1),
        type: z.enum(["cash", "bank", "card", "wallet", "other"]).optional().describe("defaults bank"),
        currency: z.enum(["USD", "EGP", "EUR"]),
        openingBalance: z.number().optional().describe("starting balance, defaults 0"),
        notes: z.string().optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const id = `acct_${rand(6)}`;
      const order = (await entries("treasuryAccounts").count().get()).data().count;
      const entry = {
        name: a.name, type: a.type || "bank", currency: a.currency,
        openingBalance: a.openingBalance || 0,
        ...(a.notes ? { notes: a.notes } : {}),
        order, createdAt: now(),
      };
      await entries("treasuryAccounts").doc(id).create(entry);
      return ok({ status: "added", id });
    });

  server.registerTool("update_account",
    {
      title: "Update a treasury account",
      description: "Change an existing account's settings (name, type, currency, opening/starting balance, notes, archived). Match by id from list_accounts; only the fields you pass are changed.",
      inputSchema: {
        id: z.string().min(1).describe("account id (see list_accounts)"),
        name: z.string().min(1).optional(),
        type: z.enum(["cash", "bank", "card", "wallet", "other"]).optional(),
        currency: z.enum(["USD", "EGP", "EUR"]).optional(),
        openingBalance: z.number().optional().describe("the starting balance before logged activity"),
        notes: z.string().optional(),
        archived: z.boolean().optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const ref = entries("treasuryAccounts").doc(a.id);
      if (!(await ref.get()).exists) return fail(`No account with id ${a.id}. Use list_accounts to find the right id.`);
      const src = a as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const k of ["name", "type", "currency", "openingBalance", "notes", "archived"]) {
        if (src[k] !== undefined) patch[k] = src[k];
      }
      if (!Object.keys(patch).length) return fail("Nothing to update - pass at least one field to change.");
      await ref.update(patch);
      return ok({ status: "updated", id: a.id, changed: Object.keys(patch) });
    });

  server.registerTool("add_expense",
    {
      title: "Add a treasury expense",
      description: "Log a spending in the treasury. Pass accountId to deduct it from a specific account (see list_accounts). OMIT `date` to log it for today - the server stamps its own current date; only pass `date` to backdate a real past expense (do not compute 'today' yourself).",
      inputSchema: {
        label: z.string().min(1),
        amount: z.number(),
        currency: z.enum(["USD", "EGP", "EUR"]),
        category: z.string().optional(),
        date: z.string().optional().describe("YYYY-MM-DD - OMIT for today (server-stamped). Pass only to backdate a past entry; a future date is rejected."),
        recurring: z.boolean().optional(),
        projectId: z.string().optional().describe("link to a treasury project id"),
        accountId: z.string().optional().describe("account it was paid FROM (see list_accounts)"),
        clientPaid: z.boolean().optional().describe("the client/customer paid it - recorded only, not counted as spending or pulled from an account"),
        notes: z.string().optional().describe("free-text note (e.g. receipt details), kept off the short label"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const d = resolveEntryDate(a.date);
      if (d.error) return fail(d.error);
      const id = `exp_${rand(6)}`;
      const entry = {
        label: a.label, amount: a.amount, currency: a.currency, recurring: !!a.recurring,
        ...(a.category ? { category: a.category } : {}),
        ...(a.projectId ? { projectId: a.projectId } : {}),
        ...(a.accountId && !a.clientPaid ? { accountId: a.accountId } : {}),
        ...(a.clientPaid ? { clientPaid: true } : {}),
        ...(a.notes ? { notes: a.notes } : {}),
        date: d.date, createdAt: now(),
      };
      await entries("treasurySpendings").doc(id).create(entry);
      // Echo the date actually recorded + the server's clock, so a stale-dated call is visible.
      return ok({ status: "added", id, date: d.date, serverDate: time.date });
    });

  server.registerTool("update_expense",
    {
      title: "Update a treasury expense",
      description: "Change fields on an existing expense by id (e.g. link an account, fix the amount/date). Only the fields you pass change. Find ids via treasury_overview.",
      inputSchema: {
        id: z.string().min(1).describe("expense id (see treasury_overview)"),
        label: z.string().min(1).optional(),
        amount: z.number().optional(),
        currency: z.enum(["USD", "EGP", "EUR"]).optional(),
        category: z.string().optional(),
        date: z.string().optional().describe("YYYY-MM-DD - a future date is rejected. Leave out to keep the existing date."),
        recurring: z.boolean().optional(),
        projectId: z.string().optional(),
        accountId: z.string().optional().describe("account it was paid FROM (see list_accounts)"),
        clientPaid: z.boolean().optional().describe("the client/customer paid it - recorded only, not counted as spending or pulled from an account"),
        notes: z.string().optional().describe("free-text note (e.g. receipt details), kept off the short label"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const ref = entries("treasurySpendings").doc(a.id);
      if (!(await ref.get()).exists) return fail(`No expense with id ${a.id}. Use treasury_overview to find the right id.`);
      // Validate AND keep the result. The old form threw `d.date` away and let the
      // loop below copy the raw input, so `date: ""` sailed through (resolveEntryDate
      // returns today, with no error, for empty input) and blanked the entry's date -
      // dropping it out of every day and month rollup, unrecoverably.
      let resolvedDate: string | undefined;
      if (a.date !== undefined) {
        const d = resolveEntryDate(a.date);
        if (d.error) return fail(d.error);
        resolvedDate = d.date;
      }
      const src = a as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const k of ["label", "amount", "currency", "category", "date", "recurring", "projectId", "accountId", "clientPaid", "notes"]) {
        if (src[k] !== undefined) patch[k] = src[k];
      }
      if (resolvedDate !== undefined) patch.date = resolvedDate;
      if (!Object.keys(patch).length) return fail("Nothing to update - pass at least one field to change.");
      await ref.update(patch);
      return ok({ status: "updated", id: a.id, changed: Object.keys(patch) });
    });

  server.registerTool("add_treasury_project",
    {
      title: "Add a treasury project",
      description:
        "Create a CLIENT project in the treasury (the money side: client, price, billing). This is NOT a portfolio project - " +
        "use create_or_update_project for the public showcase. Pick ONE billing shape and confirm the numbers with the owner first: " +
        "(a) fixed price - pass price; optionally split it with installmentMonths (2-24). installmentPercent is an OPTIONAL extra " +
        "charge worked out on the WHOLE price, so the client pays price x (1 + percent/100) divided over those months. " +
        "(b) monthly retainer - pass monthly=true, and then `price` is the per-MONTH rate with no fixed total (installments don't apply). " +
        "Money received is never set here: log it with add_income linked to this project's id. " +
        "The customer's email (where receipts go) is set by the owner in the dashboard only, never over MCP.",
      inputSchema: {
        name: z.string().min(1),
        client: z.string().optional(),
        price: z.number().describe("contracted price; the per-MONTH rate when monthly=true"),
        currency: z.enum(["USD", "EGP", "EUR"]),
        status: z.enum(["pending", "active", "paused", "live", "completed", "closed"]).optional()
          .describe("defaults to active. " + "pending = agreed but not started, active = being worked on, paused = development stopped for now, live = delivered and still maintained, completed = finished and handed over, closed = ended without finishing. paused and closed are PRIVATE - they never appear on the public site."),
        monthly: z.boolean().optional().describe("open-ended retainer: price is charged every month"),
        installmentMonths: z.number().int().min(2).max(24).optional().describe("split the fixed price over this many months"),
        installmentPercent: z.number().min(0).max(100).optional().describe("extra charge as a % of the WHOLE price"),
        startDate: z.string().refine(isValidYmd, INVALID_DATE).optional().describe("YYYY-MM-DD"),
        notes: z.string().optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const monthly = !!a.monthly;
      // A retainer has no fixed total, so it can't also be an installment plan.
      const plan = !monthly && (a.installmentMonths || 0) > 1;
      if (monthly && a.installmentMonths) {
        return fail("A monthly retainer can't also be paid in installments - it has no fixed total. Pass either monthly=true OR installmentMonths.");
      }

      const id = `proj_${rand(6)}`;
      const order = (await entries("treasuryProjects").count().get()).data().count;

      const entry = {
        name: a.name.trim(),
        ...(a.client ? { client: a.client } : {}),
        status: a.status || "active",
        priceAmount: a.price,
        priceCurrency: a.currency,
        ...(monthly ? { monthly: true } : {}),
        ...(plan ? { installmentMonths: a.installmentMonths } : {}),
        ...(plan && a.installmentPercent ? { installmentPercent: a.installmentPercent } : {}),
        paidAmount: 0,
        paymentStatus: "unpaid",
        ...(a.notes ? { notes: a.notes } : {}),
        startDate: a.startDate || null,
        endDate: null,
        order,
        createdAt: now(),
      };
      await entries("treasuryProjects").doc(id).create(entry);

      const total = a.price * (1 + (plan ? (a.installmentPercent || 0) : 0) / 100);
      return ok({
        status: "added",
        id,
        billing: monthly ? "monthly retainer" : plan ? "installments" : "fixed price",
        ...(plan
          ? { total, perMonth: total / (a.installmentMonths as number), months: a.installmentMonths }
          : {}),
      });
    });

  server.registerTool("update_treasury_project",
    {
      title: "Update a treasury project",
      description:
        "Change fields on an existing treasury project by id - price, client, status, billing shape, or the installment plan. " +
        "Only the fields you pass change; everything you omit is left as-is. Find ids via treasury_overview. " +
        "Installments: pass installmentMonths (2-24) to put a fixed-price project on a plan, and installmentPercent for an " +
        "OPTIONAL extra charge worked out on the WHOLE price (client pays price x (1 + percent/100) split over the months). " +
        "Pass installmentMonths=0 to clear the plan (back to paying in one go). A monthly retainer has no fixed total, so it " +
        "cannot have installments. Money received is NOT set here - log it with add_income linked to this project. " +
        "The customer's email (where receipts go) is set by the owner in the dashboard only, never over MCP.",
      inputSchema: {
        id: z.string().min(1).describe("treasury project id (see treasury_overview)"),
        name: z.string().optional(),
        client: z.string().optional(),
        price: z.number().optional().describe("contracted price; the per-MONTH rate when monthly=true"),
        currency: z.enum(["USD", "EGP", "EUR"]).optional(),
        status: z.enum(["pending", "active", "paused", "live", "completed", "closed"]).optional()
          .describe("pending = agreed but not started, active = being worked on, paused = development stopped for now, live = delivered and still maintained, completed = finished and handed over, closed = ended without finishing. paused and closed are PRIVATE - they never appear on the public site." + " Setting paused or closed stamps the date it happened."),
        monthly: z.boolean().optional().describe("open-ended retainer"),
        installmentMonths: z.number().int().min(0).max(24).optional().describe("2-24 sets a plan; 0 clears it"),
        installmentPercent: z.number().min(0).max(100).optional().describe("extra charge as a % of the WHOLE price"),
        startDate: z.string().refine((v) => v === "" || isValidYmd(v), INVALID_DATE).optional()
          .describe("YYYY-MM-DD; an empty string clears it"),
        notes: z.string().optional(),
        closedReason: z.string().optional().describe("why it ended - only meaningful with status 'closed'"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const ref = entries("treasuryProjects").doc(a.id);
      const snap = await ref.get();
      const cur = snap.exists ? snap.data() as Project : undefined;
      if (!cur) return fail(`No treasury project with id "${a.id}". List them with treasury_overview.`);

      const patch: Record<string, unknown> = {};
      if (a.name !== undefined) patch.name = a.name.trim();
      if (a.client !== undefined) patch.client = a.client;
      if (a.price !== undefined) patch.priceAmount = a.price;
      if (a.currency !== undefined) patch.priceCurrency = a.currency;
      if (a.status !== undefined) patch.status = a.status;
      if (a.monthly !== undefined) patch.monthly = a.monthly;
      if (a.startDate !== undefined) patch.startDate = a.startDate || null;
      if (a.notes !== undefined) patch.notes = a.notes;
      if (a.closedReason !== undefined) patch.closedReason = a.closedReason;
      // Moving to a status that is *about* a moment stamps that moment, once. An
      // existing stamp is kept, so re-confirming a pause doesn't move its date -
      // but LEAVING that status clears it. Mirrors setProjectStatus in
      // TreasuryTab.tsx; the two must agree or the dashboard and MCP disagree about
      // when a project paused or finished.
      if (a.status !== undefined) {
        const finished = a.status === "completed" || a.status === "closed";
        const endDate = finished ? (cur.endDate || time.date) : null;
        patch.endDate = endDate;
        // Cleared on resume. Without this a project paused in January, resumed in
        // March and paused again today still reports its pause as 8 months old.
        patch.pausedAt = a.status === "paused" ? (cur.pausedAt || time.date) : null;
        // Closed means the work ended, so closedAt IS the end date - derived, never
        // stamped independently, or completing on one day and closing on another
        // leaves the two disagreeing about when the project finished.
        if (a.status === "closed") patch.closedAt = endDate;
        else { patch.closedAt = null; patch.closedReason = ""; }
      }
      // 0/1 clears the plan. Written as 0 rather than deleted so a merge can express it.
      if (a.installmentMonths !== undefined) {
        const m = a.installmentMonths > 1 ? a.installmentMonths : 0;
        patch.installmentMonths = m;
        if (!m) patch.installmentPercent = 0;
      }
      if (a.installmentPercent !== undefined) patch.installmentPercent = a.installmentPercent;

      if (!Object.keys(patch).length) return fail("Nothing to update - pass at least one field to change.");

      const merged = { ...cur, ...patch } as Project;
      if (merged.monthly && (merged.installmentMonths || 0) > 1) {
        return fail("A monthly retainer can't also be paid in installments - it has no fixed total. Clear one or the other.");
      }

      await ref.update(patch);

      const total = projectContractTotal(merged);
      return ok({
        status: "updated",
        id: a.id,
        changed: Object.keys(patch),
        billing: merged.monthly ? "monthly retainer" : hasInstallments(merged) ? "installments" : "fixed price",
        ...(hasInstallments(merged)
          ? { total: round2(total), perMonth: round2(total / (merged.installmentMonths as number)), months: merged.installmentMonths }
          : {}),
      });
    });

  server.registerTool("send_treasury_receipt",
    {
      title: "Send a receipt",
      description:
        "Build a Tem Revil receipt (or payment request) for ONE or MORE treasury projects and email it to the customer. " +
        "Pass projectIds (from treasury_overview). It is the dashboard's own receipt: each project's price / paid / balance, totals, " +
        "and the dated payments from the income log. kind 'paid' thanks them for money received; kind 'due' asks for the balance " +
        "(defaults to 'paid' when anything has been received, else 'due'). " +
        "It only goes to the customer email the owner saved on these projects in the dashboard: every selected project must " +
        "carry that same address, and `to`, if passed, must match it. currency defaults to the first project's currency (others are converted at current rates); " +
        "date defaults to today. ALWAYS confirm the recipient and the amounts with the owner before sending - this sends a real email. " +
        "The owner is bcc'd a copy.",
      inputSchema: {
        projectIds: z.array(z.string().min(1)).min(1).describe("treasury project ids to include (see treasury_overview)"),
        to: z.string().email().optional().describe("recipient email; must be the customer email saved on the projects (the default)"),
        customerName: z.string().optional().describe("defaults to the first project's client"),
        currency: z.enum(["USD", "EGP", "EUR"]).optional().describe("receipt currency; defaults to the first project's currency"),
        date: z.string().refine(isValidYmd, INVALID_DATE).optional().describe("issue date YYYY-MM-DD; defaults today"),
        note: z.string().optional().describe("optional note printed on the receipt"),
        kind: z.enum(["paid", "due"]).optional().describe("'paid' = receipt for money received; 'due' = payment request for the balance"),
        dueBy: z.string().refine(isValidYmd, INVALID_DATE).optional().describe("kind 'due' only: settle-by date YYYY-MM-DD"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const [pdoc, idoc, sdoc] = await Promise.all([
        entries("treasuryProjects").get(),
        entries("treasuryIncome").get(),
        db().doc("Treasury/settings").get(),
      ]);
      const allProjects = readEntries<Project>(pdoc);
      const income = readEntries<Income>(idoc);
      const rates = ((sdoc.data() || {}) as TreasurySettings).rates || DEFAULT_RATES;

      // Keep the order the caller asked for. An unknown id is refused below rather than
      // silently dropped, so the receipt never covers less than the owner confirmed.
      const selected = a.projectIds
        .map((id) => allProjects.find((p) => p.id === id))
        .filter((p): p is Project & { id: string } => !!p);
      if (!selected.length) return fail("None of those project ids exist. List them with treasury_overview.");

      if (selected.length < a.projectIds.length) {
        return fail("Some of those project ids don't exist. List them with treasury_overview.");
      }

      const first = selected[0];
      // Only ever the address the owner saved in the dashboard, so text a visitor wrote
      // can never steer a receipt (and the client's figures) to another inbox.
      const recipient = receiptRecipient(a.to, selected);
      if ("error" in recipient) return fail(recipient.error);
      const to = recipient.to;
      const cur = a.currency || first.priceCurrency || "USD";

      const lines: ReceiptLine[] = selected.map((p) => projectReceiptLine(p, income, rates, cur));
      const totals = lines.reduce(
        (t, l) => ({ price: t.price + l.price, paid: t.paid + l.paid, balance: t.balance + (l.balance || 0) }),
        { price: 0, paid: 0, balance: 0 },
      );

      // Issue date defaults to the server's own current local date (never a client guess).
      const humanDate = (iso: string) => {
        const dt = new Date(`${iso}T00:00:00`);
        return isNaN(dt.getTime()) ? iso : dt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      };
      const dateLabel = humanDate(a.date || time.date);
      const receiptNo = receiptNumber();
      const kind = a.kind || (totals.paid > 0 ? "paid" : "due");
      // The dated payments behind the Paid figure, as the dashboard lists them. Only the
      // day: an entry's clock time is the moment it was typed in, in the owner's timezone,
      // which the server cannot honestly reconstruct.
      const payments = receiptPaymentRows(selected, income, rates, cur, (p) => !!p.monthly)
        .map((r) => ({ dateLabel: r.date ? humanDate(r.date) : LEGACY_PAYMENT_LABEL, amount: r.amount, note: selected.length > 1 ? r.project : undefined }));

      const html = buildReceiptHtml({
        receiptNo,
        dateLabel,
        customerName: (a.customerName || first.client || undefined),
        customerEmail: to,
        currency: cur,
        lines,
        totals,
        note: a.note,
        converted: selected.some((p) => p.priceCurrency !== cur),
        kind,
        paidOnLabel: kind === "paid" && payments.length === 1 && payments[0].dateLabel !== LEGACY_PAYMENT_LABEL ? payments[0].dateLabel : undefined,
        dueByLabel: kind === "due" && a.dueBy ? humanDate(a.dueBy) : undefined,
        payments,
      });

      // Through the outbox: a send that fails now is retried and stays on record.
      const delivery = await sendReceiptMail(`mcp-receipt_${receiptNo}_${now().toString(36)}`, {
        to,
        subject: kind === "due" ? `Payment request ${receiptNo} from Tem Revil` : `Receipt ${receiptNo} from Tem Revil`,
        html,
        label: kind === "due" ? "Payment request" : "Receipt",
      });
      if (!delivery) return fail("Failed to queue the receipt email.");

      // Log it to the sent-receipts history (best-effort - the email already went out).
      try {
        const rid = `rcp_${now().toString(36)}${rand(3)}`;
        await entries("treasuryReceipts").doc(rid).set({
          receiptNo,
          to,
          sentAt: now(),
          currency: cur,
          total: round2(totals.price),
          balance: round2(totals.balance),
          projectIds: selected.map((p) => p.id),
          projectNames: selected.map((p) => p.name),
          via: "mcp",
        });
      } catch (logErr) {
        console.error("[mcp] receipt sent but history log failed:", logErr);
      }

      return ok({
        ...delivery,
        to,
        receiptNo,
        currency: cur,
        projects: selected.map((p) => p.name),
        totals,
      });
    });

  server.registerTool("send_itemized_receipt",
    {
      title: "Send an itemized receipt",
      description:
        "Send the DARK itemized Revil receipt: free-form line items that each carry their own " +
        "currency, optional dated sub-entries nested under a line (what shipped for that project), " +
        "and one total per currency. For repeated units pass qty + unitPrice and omit amount - the receipt then prints '3 x $50.00' under the label. " +
        "When the receipt mixes currencies it also shows an " +
        "emphasized grand-total row underneath, converting everything into the treasury's base " +
        `currency (${DEFAULT_TREASURY_CURRENCY} unless the owner changed it) at current rates - override with grandTotalCurrency. Use this instead of ` +
        "send_treasury_receipt when the receipt needs custom wording, a work log, or mixed " +
        "currencies. Everything is escaped and rendered server-side. Pass the treasury projectIds it is for: it only goes " +
        "to the customer email the owner saved on those projects in the dashboard (`to`, if passed, must match it). " +
        "ALWAYS confirm the recipient and every amount with the owner before sending - this sends a real email. The owner is bcc'd a copy.",
      inputSchema: {
        projectIds: z.array(z.string().min(1)).min(1).describe("treasury project ids this receipt is for (see treasury_overview); recorded in the receipt history"),
        to: z.string().email().optional().describe("recipient email; must be the customer email saved on the projects (the default)"),
        customerName: z.string().optional().describe("name shown under 'Bill to'"),
        customerSubtitle: z.string().optional().describe("second line under the name, e.g. 'RooleTask project'"),
        lines: z.array(z.object({
          label: z.string().min(1),
          caption: z.string().optional().describe("small muted line under the label"),
          qty: z.number().positive().optional().describe("how many units - omit for a single-amount line"),
          unitPrice: z.number().optional().describe("price of ONE unit; required when qty is set"),
          amount: z.number().optional().describe("line total; omit when qty + unitPrice are given (they get multiplied)"),
          currency: z.enum(["USD", "EGP", "EUR"]),
          details: z.array(z.object({
            date: z.string().describe("short date chip, e.g. '2 Jul'"),
            text: z.string(),
          })).optional().describe("dated sub-entries nested under this line item"),
        })).min(1).describe("the receipt's line items, in order"),
        workLogTitle: z.string().optional().describe("heading for a standalone work-log section"),
        workLog: z.array(z.object({ date: z.string(), text: z.string() })).optional()
          .describe("standalone dated entries above the items (use `details` instead to nest them under a line)"),
        subject: z.string().optional().describe("email subject; defaults to 'Receipt from Revil'"),
        date: z.string().refine(isValidYmd, INVALID_DATE).optional().describe("issue date YYYY-MM-DD; defaults today"),
        note: z.string().optional().describe("optional note printed above the footer"),
        grandTotalCurrency: z.enum(["USD", "EGP", "EUR"]).optional()
          .describe("if set, append ONE emphasized grand total: every line converted into this currency at current rates (in addition to the per-currency totals)"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const [pdoc, sdoc] = await Promise.all([
        entries("treasuryProjects").get(),
        db().doc("Treasury/settings").get(),
      ]);
      const allProjects = readEntries<Project>(pdoc);
      const selected = a.projectIds
        .map((id) => allProjects.find((p) => p.id === id))
        .filter((p): p is Project & { id: string } => !!p);
      if (selected.length < a.projectIds.length) {
        return fail("Some of those project ids don't exist. List them with treasury_overview.");
      }
      // Only ever the address the owner saved in the dashboard (see send_treasury_receipt).
      const recipient = receiptRecipient(a.to, selected);
      if ("error" in recipient) return fail(recipient.error);
      const to = recipient.to;

      // Issue date defaults to the server's own current local date (never a client guess).
      // Both are strict YYYY-MM-DD, so the day always parses.
      const valid = new Date(`${a.date || time.date}T00:00:00`);
      const dateLabel = valid.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      const receiptNo = revReceiptNumber(valid);

      // Resolve every line's total ONCE, by the renderer's own rule, so the email, the
      // per-currency totals, the grand total and the history log cannot disagree. A line
      // with no price, or an amount that contradicts qty x unitPrice, is refused.
      const resolved = resolveItemizedLines(a.lines);
      if ("error" in resolved) return fail(resolved.error);
      const lines = resolved.lines;

      // Grand total: one converted figure shown as an emphasized row UNDER the per-currency
      // totals. Appears automatically whenever the receipt mixes currencies (converted into
      // the treasury's base currency), or is forced/overridden by grandTotalCurrency.
      let grandTotal: { currency: string; amount: number; note?: string } | undefined;
      {
        const settings = (sdoc.data() || {}) as TreasurySettings;
        const rates = settings.rates || DEFAULT_RATES;
        const distinct = [...new Set(lines.map((l) => l.currency))];
        // Same fallback as the dashboard's treasury settings.
        const baseCur: Currency = CURRENCIES.find((c) => c === settings.defaultCurrency) || DEFAULT_TREASURY_CURRENCY;
        const gc = a.grandTotalCurrency || (distinct.length > 1 ? baseCur : undefined);
        if (gc) {
          const amount = round2(lines.reduce((s, l) => s + convert(l.amount || 0, l.currency, gc, rates), 0));
          const others = distinct.filter((c) => c !== gc);
          grandTotal = {
            currency: gc,
            amount,
            note: others.length
              ? `Grand total: ${others.join(", ")} converted to ${gc} at current rates.`
              : `Grand total in ${gc}.`,
          };
        }
      }

      const html = buildItemizedReceiptHtml({
        receiptNo,
        dateLabel,
        customerName: a.customerName,
        customerSubtitle: a.customerSubtitle,
        workLogTitle: a.workLogTitle,
        workLog: a.workLog,
        lines,
        grandTotal,
        note: a.note,
      });

      // Headline figure for the history log: the total of the first currency used.
      const headCur = lines[0].currency;
      const headTotal = round2(lines
        .filter((l) => l.currency === headCur)
        .reduce((s, l) => s + (l.amount || 0), 0));

      const delivery = await sendReceiptMail(`mcp-itemized_${receiptNo}_${now().toString(36)}`, {
        to,
        subject: (a.subject || "Receipt from Revil").slice(0, 200),
        html,
        label: "Itemized receipt",
      });
      if (!delivery) return fail("Failed to queue the receipt email.");

      try {
        const rid = `rcp_${now().toString(36)}${rand(3)}`;
        await entries("treasuryReceipts").doc(rid).set({
          receiptNo,
          to,
          sentAt: now(),
          currency: headCur,
          total: headTotal,
          projectIds: selected.map((p) => p.id),
          projectNames: selected.map((p) => p.name),
          via: "mcp",
        });
      } catch (logErr) {
        console.error("[mcp] itemized receipt sent but history log failed:", logErr);
      }

      return ok({ ...delivery, to, receiptNo, lines: lines.length, headline: { currency: headCur, total: headTotal } });
    });

  server.registerTool("add_income",
    {
      title: "Add treasury income",
      description: "Log money received. Pass accountId to add it to an account, and monthlyPayment=true if it's a monthly retainer's payment (advances the project's next-due date). OMIT `date` to log it for today - the server stamps its own current date; only pass `date` to backdate a real past payment (do not compute 'today' yourself).",
      inputSchema: {
        amount: z.number(),
        currency: z.enum(["USD", "EGP", "EUR"]),
        date: z.string().optional().describe("YYYY-MM-DD - OMIT for today (server-stamped). Pass only to backdate a past entry; a future date is rejected."),
        note: z.string().optional(),
        projectId: z.string().optional().describe("link to a treasury project id"),
        accountId: z.string().optional().describe("account it landed IN (see list_accounts)"),
        monthlyPayment: z.boolean().optional().describe("true if this IS a monthly retainer's payment"),
        requestId: z.string().min(1).max(200).optional()
          .describe("Any unique string for this one payment. Retrying with the same requestId never records it twice. Pass a fresh one for a genuinely separate payment that looks identical (same amount, date, project and note)."),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const d = resolveEntryDate(a.date);
      if (d.error) return fail(d.error);
      const date = d.date as string;
      // The entry id comes from the request, so a retried call (a timeout, a reconnect)
      // lands on the entry it already wrote instead of logging the money twice. Without
      // a requestId, the payment's own content is the key.
      const key = a.requestId
        ? `req:${a.requestId}`
        : `auto:${JSON.stringify([a.amount, a.currency, date, a.note || "", a.projectId || "", a.accountId || "", !!a.monthlyPayment])}`;
      const id = incomeEntryId(key);
      const entry = {
        amount: a.amount, currency: a.currency, date, createdAt: now(),
        ...(a.note ? { note: a.note } : {}),
        ...(a.projectId ? { projectId: a.projectId } : {}),
        ...(a.accountId ? { accountId: a.accountId } : {}),
        ...(a.monthlyPayment ? { monthlyPayment: true } : {}),
      };
      // The entry and, for a confirmed monthly payment, the retainer's next-due date are
      // written in one transaction, so neither can land without the other.
      const r = await recordIncome(db(), {
        id,
        entry,
        ...(a.monthlyPayment && a.projectId ? { monthlyProjectId: a.projectId } : {}),
      });
      if (r.duplicate) {
        return ok({
          status: "already_recorded", id, date,
          note: "This payment was already logged (same requestId, or the same amount, date, project and note), so nothing was added. Pass a new requestId if it really is a second payment.",
        });
      }
      return ok({ status: "added", id, date, serverDate: time.date, ...(r.nextPaymentDate ? { nextPaymentDate: r.nextPaymentDate } : {}) });
    });

  server.registerTool("update_income",
    {
      title: "Update treasury income",
      description: "Change fields on an existing income entry by id (e.g. link an account, fix the amount/date). Only the fields you pass change. Find ids via treasury_overview.",
      inputSchema: {
        id: z.string().min(1).describe("income id (see treasury_overview)"),
        amount: z.number().optional(),
        currency: z.enum(["USD", "EGP", "EUR"]).optional(),
        date: z.string().optional().describe("YYYY-MM-DD - a future date is rejected. Leave out to keep the existing date."),
        note: z.string().optional(),
        projectId: z.string().optional(),
        accountId: z.string().optional().describe("account it landed IN (see list_accounts)"),
        monthlyPayment: z.boolean().optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const ref = entries("treasuryIncome").doc(a.id);
      if (!(await ref.get()).exists) return fail(`No income with id ${a.id}. Use treasury_overview to find the right id.`);
      // Validate AND keep the result. The old form threw `d.date` away and let the
      // loop below copy the raw input, so `date: ""` sailed through (resolveEntryDate
      // returns today, with no error, for empty input) and blanked the entry's date -
      // dropping it out of every day and month rollup, unrecoverably.
      let resolvedDate: string | undefined;
      if (a.date !== undefined) {
        const d = resolveEntryDate(a.date);
        if (d.error) return fail(d.error);
        resolvedDate = d.date;
      }
      const src = a as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const k of ["amount", "currency", "date", "note", "projectId", "accountId", "monthlyPayment"]) {
        if (src[k] !== undefined) patch[k] = src[k];
      }
      if (resolvedDate !== undefined) patch.date = resolvedDate;
      if (!Object.keys(patch).length) return fail("Nothing to update - pass at least one field to change.");
      await ref.update(patch);
      return ok({ status: "updated", id: a.id, changed: Object.keys(patch) });
    });

  server.registerTool("delete_treasury_entry",
    {
      title: "Delete a treasury expense or income entry",
      description: "Remove an entry by id from spendings or income.",
      inputSchema: { kind: z.enum(["expense", "income"]), id: z.string().min(1) },
      annotations: { destructiveHint: true },
    },
    async (a) => {
      const ref = entries(a.kind === "expense" ? "treasurySpendings" : "treasuryIncome").doc(a.id);
      if (!(await ref.get()).exists) return fail(`No ${a.kind} with id ${a.id}. Use treasury_overview to find the right id.`);
      await ref.delete();
      return ok({ status: "deleted", kind: a.kind, id: a.id });
    });
}
