/**
 * Treasury - pure logic layer (no React).
 *
 * Holds the data model, the project, account and expense helpers the dashboard
 * uses, and the daily earned/spent series. The money math is in ./money, the
 * Suggestions panel in ./treasuryInsights and the HTML report in ./treasuryReport.
 *
 * Storage: admin-only Firestore, one document per entry (TreasuryProjects,
 * TreasuryIncome, TreasurySpendings, TreasuryAccounts, TreasuryReceipts; see
 * ./collections) plus Treasury/settings, so prices and earnings are never public. The homepage's "projects I handle" list is a sanitized mirror a backend
 * trigger keeps (see ./handledProjects).
 */

import {
    type Currency, type Rates, type PaymentStatus,
    DEFAULT_RATES, convert, entryAmount, projectReceived, excludedAccountIds,
    hasInstallments, installmentMonthlyAmount,
    projectPaymentStatus, ymd, accountBalance,
} from './money';
import { levenshtein } from './fuzzy';
import { STATUS_FLAGS, storedStatus, type ProjectStatus } from './handledProjects';

// The money math lives in ./money (shared with the Cloud Functions); everything that
// imported it from here keeps doing so.
export * from './money';

/**
 * Where a project stands. ONE field, no second opinion: an earlier model kept a
 * `done` boolean beside this one and the two could disagree, so `done` is gone
 * and everything that read it now asks isFinished()/isOngoing().
 */
export type { ProjectStatus };

interface ProjectStatusMeta {
    id: ProjectStatus;
    label: string;
    /** One line saying when to pick it, shown under the picker. */
    hint: string;
    color: string;
    /**
     * Whether the homepage's "projects I handle" list may name it. Work that
     * stopped stays private - a client should never read "paused" or "closed"
     * next to their own name - and finished work drops off the list the way it
     * always did.
     */
    publicly: boolean;
    /** The work has ended, so it leaves the active board and stops being WIP. */
    finished: boolean;
}

/**
 * Every status, in the order the picker offers them. Whether a status is public and
 * whether it means the work ended come from STATUS_FLAGS, the one definition the
 * homepage mirror trigger also uses.
 */
export const PROJECT_STATUSES: ProjectStatusMeta[] = [
    { id: 'pending', label: 'Pending', hint: 'Agreed, not started yet', color: '#f59e0b', ...STATUS_FLAGS.pending },
    { id: 'active', label: 'Active', hint: 'Being worked on right now', color: '#3b82f6', ...STATUS_FLAGS.active },
    { id: 'paused', label: 'Paused', hint: 'Development stopped for now - records the date', color: '#a855f7', ...STATUS_FLAGS.paused },
    { id: 'live', label: 'Live', hint: 'Delivered and still maintained', color: '#14b8a6', ...STATUS_FLAGS.live },
    { id: 'completed', label: 'Completed', hint: 'Finished and handed over', color: '#22c55e', ...STATUS_FLAGS.completed },
    { id: 'closed', label: 'Closed', hint: 'Ended without finishing - records the date and why', color: '#ef4444', ...STATUS_FLAGS.closed },
];

const STATUS_META = new Map<string, ProjectStatusMeta>(PROJECT_STATUSES.map(m => [m.id, m]));

/** Metadata for a status; anything unrecognised reads as Active. */
export function statusMeta(status: string): ProjectStatusMeta {
    return STATUS_META.get(status) || PROJECT_STATUSES[1];
}

/** The work is over - completed or closed. This is what `done` used to mean. */
export const isFinished = (p: { status: ProjectStatus }): boolean => statusMeta(p.status).finished;
/** Still on the books: pending, active, paused or live. */
export const isOngoing = (p: { status: ProjectStatus }): boolean => !statusMeta(p.status).finished;

/**
 * Read a stored project into the current shape.
 *
 * Documents written before the statuses were unified carry a separate `done`
 * boolean, and it could disagree with `status`. `done` wins when it says the work
 * is over, because it is the flag the old dashboard actually acted on - so a
 * project marked done back then lands on 'completed' instead of reappearing on
 * the active board. The field itself is dropped here and never written again.
 */
export function normalizeProject(id: string, raw: Record<string, unknown>, index: number): TreasuryProject {
    const status = storedStatus(raw);
    const { done: _legacy, status: _stored, order: _order, ...rest } = raw as Record<string, unknown>;
    return {
        ...(rest as unknown as Omit<TreasuryProject, 'id' | 'status' | 'order'>),
        id,
        status,
        order: typeof raw.order === 'number' ? raw.order : index,
    };
}

export type AccountType = 'cash' | 'bank' | 'card' | 'wallet' | 'other';
export const ACCOUNT_TYPES: AccountType[] = ['cash', 'bank', 'card', 'wallet', 'other'];

// A place money actually lives - a bank account, cash, a card, a digital wallet.
// Income lands in one; expenses are paid from one. Its running balance is the
// opening balance plus every linked income minus every linked expense (each
// converted into the account's own currency).
export interface TreasuryAccount {
    id: string;
    name: string;                 // e.g. "Main bank", "Cash", "PayPal"
    type: AccountType;
    currency: Currency;           // the account's native currency
    openingBalance: number;       // balance before any logged activity, in `currency`
    notes?: string;
    archived?: boolean;           // hidden from pickers, kept for history
    // true = income/expenses linked to this account are left out of Net profit
    // (and the earnings/spendings trend) even though they still count toward
    // this account's own balance. Use for money that isn't real business P&L -
    // e.g. a savings account, a client's escrow, or a transfer already counted
    // elsewhere. Undefined/false = counts normally (the default for every account).
    excludeFromNetProfit?: boolean;
    order: number;
    createdAt: number;            // ms epoch
}

export interface TreasuryProject {
    id: string;
    name: string;
    client?: string;
    clientEmail?: string;         // customer email, for sending receipts
    status: ProjectStatus;
    priceAmount: number;          // contracted price (or, if monthly, the monthly rate), in priceCurrency
    priceCurrency: Currency;
    monthly?: boolean;            // a retainer that pays priceAmount every month
    // Installment plan: the FIXED total split into equal monthly payments over a
    // duration. Distinct from `monthly` (an open-ended retainer with no total) - the
    // two are mutually exclusive. Absent/0/1 months = paid in one go, as before.
    installmentMonths?: number;   // duration in months (>= 2 to count as a plan)
    installmentPercent?: number;  // optional surcharge, % of the WHOLE price
    paymentStatus: PaymentStatus;
    paidAmount: number;           // received so far, in priceCurrency
    notes?: string;
    startDate?: string | null;    // 'YYYY-MM-DD'
    endDate?: string | null;      // 'YYYY-MM-DD' - stamped when the work ends (completed or closed)
    // When development was last paused. Kept after resuming, so the card can still
    // say when the project last went quiet.
    pausedAt?: string | null;     // 'YYYY-MM-DD'
    closedAt?: string | null;     // 'YYYY-MM-DD' - when it ended without finishing
    closedReason?: string;        // why it ended - dashboard only, never mirrored publicly
    nextPaymentDate?: string;     // 'YYYY-MM-DD' - for monthly retainers: when the next payment is due (auto-advanced)
    order: number;
    createdAt: number;            // ms epoch
}

export interface TreasuryExpense {
    id: string;
    label: string;
    amount: number;
    currency: Currency;
    category?: string;
    date: string;                 // 'YYYY-MM-DD'
    recurring?: boolean;          // a monthly fee
    projectId?: string;           // optional: a fee tied to a specific project
    accountId?: string;           // optional: the account it was paid FROM
    clientPaid?: boolean;         // the client/customer covered it - recorded only, not my spending, never pulled from an account
    attachments?: string[];       // optional: receipt/proof image download URLs
    notes?: string;
    rates?: Rates;                // the rates on `date`, stamped by the stamp*Rates functions
    ratesDate?: string;           // the date those rates are for; a changed `date` gets new ones
    createdAt: number;
}

// A dated payment received. Optionally tied to a project (money earned FROM it),
// logged whenever it actually arrives - not necessarily at the project's start.
export interface TreasuryIncome {
    id: string;
    amount: number;
    currency: Currency;
    date: string;                 // 'YYYY-MM-DD' - when the money came in
    projectId?: string;           // optional link to the project it's from
    accountId?: string;           // optional: the account it landed IN
    attachments?: string[];       // optional: receipt/proof image download URLs
    monthlyPayment?: boolean;     // true = this IS a monthly retainer's payment (advances the project's schedule)
    note?: string;
    rates?: Rates;                // the rates on `date`, stamped by the stamp*Rates functions
    ratesDate?: string;           // the date those rates are for; a changed `date` gets new ones
    createdAt: number;
}

export interface TreasuryConfig {
    defaultCurrency: Currency;    // used when a command omits a currency
    displayCurrency: Currency;    // currency the cards/totals are shown in
    rates: Rates;
    ratesUpdatedAt?: number;      // ms epoch of the last live-FX refresh
}

// Free, keyless, CORS-enabled FX source (includes EGP, unlike ECB-only feeds).
const FX_ENDPOINT = 'https://open.er-api.com/v6/latest/USD';

/** Pull live USD-based rates from the internet. Returns null on any failure. */
export async function fetchLiveRates(): Promise<{ rates: Rates; updatedAt: number } | null> {
    try {
        const res = await fetch(FX_ENDPOINT);
        if (!res.ok) return null;
        const json = await res.json() as { result?: string; rates?: Record<string, number> };
        if (json.result !== 'success' || !json.rates) return null;
        const r = json.rates;
        const rates: Rates = {
            USD: 1,
            EGP: typeof r.EGP === 'number' ? r.EGP : DEFAULT_RATES.EGP,
            EUR: typeof r.EUR === 'number' ? r.EUR : DEFAULT_RATES.EUR,
        };
        return { rates, updatedAt: Date.now() };
    } catch {
        return null;
    }
}

export const DEFAULT_CONFIG: TreasuryConfig = {
    defaultCurrency: 'USD',
    displayCurrency: 'USD',
    rates: { ...DEFAULT_RATES },
};

/** A log entry for a receipt that was emailed (from the dashboard or over MCP). */
export interface TreasuryReceipt {
    id: string;
    receiptNo: string;
    to: string;                       // recipient email
    sentAt: number;                   // ms epoch
    currency: Currency;
    total: number;                    // grand total (price) at send time, in `currency`
    balance?: number;                 // balance due at send time
    projectIds: string[];
    projectNames: string[];
    via?: 'dashboard' | 'mcp';
}

export interface TreasuryData {
    config: TreasuryConfig;
    projects: TreasuryProject[];
    expenses: TreasuryExpense[];
    income: TreasuryIncome[];
    accounts: TreasuryAccount[];
    receipts: TreasuryReceipt[];
}

// ---------------------------------------------------------------------------
// Ids & money math
// ---------------------------------------------------------------------------

export function uid(prefix = 'p'): string {
    return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

/* ── Installment plans ─────────────────────────────────────────────────────────
 * A plan splits the contracted price into `installmentMonths` equal payments, with an
 * optional surcharge charged as a % of the WHOLE price. Everything below degrades to
 * the old behaviour when the fields are absent (no percent => x1, no months => no plan),
 * so existing projects keep exactly the same numbers.
 */

/**
 * How many whole installments the money received so far covers - i.e. the "3" in
 * "installment 3 of 6". Mirrors the figure the Projects tab already shows, so a receipt
 * and the dashboard can never disagree. Returns 0 when the project isn't on a plan.
 */
export function installmentsPaidCount(p: TreasuryProject, income: TreasuryIncome[], rates: Rates): number {
    if (!hasInstallments(p)) return 0;
    const perMonth = installmentMonthlyAmount(p);
    if (perMonth <= 0) return 0;
    // Tolerance of 0.1% of one installment. A plan of 8,480 over 6 is 1,413.3333 a month,
    // but the client pays a rounded 1,413.33 - so two real payments divide to 1.99998 and a
    // bare floor() would report "installment 1 of 6" after they had paid two. The tolerance
    // is relative, so it scales across currencies and still refuses a genuinely short month.
    const received = projectReceived(p, income, rates) + perMonth * 0.001;
    return Math.min(p.installmentMonths || 0, Math.floor(received / perMonth));
}

/**
 * Clock time of a payment, e.g. "5:00 PM" - or '' when we don't honestly know it.
 * An income entry stores the DAY the money arrived plus `createdAt`, the moment the entry
 * was typed in. Those two only describe the same event when it was logged on the day it
 * arrived; a payment entered three days later would otherwise be stamped with the time of
 * the data entry. In that case we drop the time rather than print a fiction.
 */
export function paymentTimeLabel(i: Pick<TreasuryIncome, 'date' | 'createdAt'>): string {
    if (!i.date || !i.createdAt) return '';
    const at = new Date(i.createdAt);
    if (Number.isNaN(at.getTime())) return '';
    const loggedDay = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    if (loggedDay !== i.date) return '';
    return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/**
 * How many monthly-retainer payments have been logged. Unlike an installment plan this is
 * open-ended, so there is no denominator. Only payments flagged `monthlyPayment` count,
 * matching projectReceived's rule for retainers.
 */
export function retainerPaymentsCount(p: TreasuryProject, income: TreasuryIncome[]): number {
    if (!p.monthly) return 0;
    return income.filter(i => i.projectId === p.id && i.monthlyPayment).length;
}

export function derivePaymentStatus(p: Pick<TreasuryProject, 'priceAmount' | 'paidAmount'>): PaymentStatus {
    if (!p.priceAmount) return 'unpaid';
    if (p.paidAmount >= p.priceAmount) return 'paid';
    if (p.paidAmount > 0) return 'partial';
    return 'unpaid';
}

// ---------------------------------------------------------------------------
// Expense templates (repeat suggestions) & money-modal project option lists
// ---------------------------------------------------------------------------

export interface ExpenseTemplate {
    label: string;
    amount: number;
    currency: Currency;
    category?: string;
    recurring?: boolean;
    count: number;       // how many times this label has been logged
    lastUsed: number;    // createdAt (ms) of the most recent occurrence
}

/**
 * Distinct expense "templates" built from past expenses, so a repeated cost can be
 * re-added in one tap instead of retyped. Grouped case-insensitively by label; each
 * template carries the MOST RECENT amount/currency/category/recurring plus a usage
 * count. Sorted by frequency, then recency.
 */
function expenseTemplates(expenses: TreasuryExpense[]): ExpenseTemplate[] {
    const byLabel = new Map<string, ExpenseTemplate>();
    for (const e of expenses || []) {
        const label = (e.label || '').trim();
        const key = label.toLowerCase();
        if (!key) continue;
        const at = e.createdAt || 0;
        const prev = byLabel.get(key);
        if (!prev) {
            byLabel.set(key, { label, amount: e.amount || 0, currency: e.currency, category: e.category, recurring: e.recurring, count: 1, lastUsed: at });
        } else {
            prev.count += 1;
            if (at >= prev.lastUsed) {
                // Keep the most recent occurrence's details as the template.
                prev.lastUsed = at;
                prev.label = label;
                prev.amount = e.amount || 0;
                prev.currency = e.currency;
                prev.category = e.category;
                prev.recurring = e.recurring;
            }
        }
    }
    return Array.from(byLabel.values()).sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
}

/**
 * Templates relevant to what's being typed. Substring matches rank first; the rest
 * fall back to a Levenshtein fuzzy match (vs the whole label and each word) so typos
 * and near-misses still surface. Empty query → nothing (suggestions are type-driven,
 * not shown on focus). An exact, identical label is omitted.
 */
export function matchExpenseTemplates(query: string, expenses: TreasuryExpense[], limit = 6): ExpenseTemplate[] {
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];
    const threshold = Math.max(2, Math.ceil(q.length * 0.45)); // allowed edit distance
    const scored: { t: ExpenseTemplate; rank: number; score: number }[] = [];
    for (const t of expenseTemplates(expenses)) {
        const l = t.label.toLowerCase();
        if (l === q) continue;                                  // already typed in full
        const idx = l.indexOf(q);
        if (idx >= 0) { scored.push({ t, rank: 0, score: idx }); continue; } // substring
        let dist = levenshtein(q, l);
        for (const w of l.split(/\s+/)) dist = Math.min(dist, levenshtein(q, w));
        if (dist <= threshold) scored.push({ t, rank: 1, score: dist });     // fuzzy
    }
    scored.sort((a, b) => a.rank - b.rank || a.score - b.score || b.t.count - a.t.count || b.t.lastUsed - a.t.lastUsed);
    return scored.slice(0, limit).map(s => s.t);
}

/** Distinct expense categories used before, ranked by frequency then recency. */
export function expenseCategories(expenses: TreasuryExpense[]): string[] {
    const counts = new Map<string, { name: string; count: number; lastUsed: number }>();
    for (const e of expenses || []) {
        const name = (e.category || '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        const at = e.createdAt || 0;
        const prev = counts.get(key);
        if (!prev) counts.set(key, { name, count: 1, lastUsed: at });
        else { prev.count += 1; if (at >= prev.lastUsed) { prev.lastUsed = at; prev.name = name; } }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed).map(c => c.name);
}

/**
 * Past categories relevant to what's typed. Empty query → the full list (so the
 * menu can be browsed on focus); otherwise substring matches first, then a
 * Levenshtein fuzzy fallback. An exact, identical value is omitted.
 */
export function matchCategories(query: string, categories: string[], limit = 8): string[] {
    const q = (query || '').trim().toLowerCase();
    if (!q) return categories.slice(0, limit);
    const threshold = Math.max(2, Math.ceil(q.length * 0.45));
    const scored: { name: string; rank: number; score: number }[] = [];
    for (const name of categories) {
        const l = name.toLowerCase();
        if (l === q) continue;
        const idx = l.indexOf(q);
        if (idx >= 0) { scored.push({ name, rank: 0, score: idx }); continue; }
        let dist = levenshtein(q, l);
        for (const w of l.split(/\s+/)) dist = Math.min(dist, levenshtein(q, w));
        if (dist <= threshold) scored.push({ name, rank: 1, score: dist });
    }
    scored.sort((a, b) => a.rank - b.rank || a.score - b.score);
    return scored.slice(0, limit).map(s => s.name);
}

/** Projects an EXPENSE can be linked to: exclude finished/completed projects. */
export function expenseProjectOptions(projects: TreasuryProject[]): TreasuryProject[] {
    return (projects || []).filter(isOngoing);
}

/**
 * Projects INCOME can be linked to: keep any that still owe money (unpaid or
 * partial) so a late payment can be logged - even if the project is marked done -
 * plus monthly retainers (which keep receiving). Fully-paid one-offs drop off.
 */
export function incomeProjectOptions(projects: TreasuryProject[], income: TreasuryIncome[], rates: Rates): TreasuryProject[] {
    return (projects || []).filter(p => p.monthly || projectPaymentStatus(p, income, rates) !== 'paid');
}

// ---------------------------------------------------------------------------
// Monthly retainer scheduling
// ---------------------------------------------------------------------------

/**
 * The next-due date to SHOW for a monthly retainer. Prefers the stored
 * nextPaymentDate, but if it's missing yet payments have been recorded, derives
 * it from the latest payment (one month on, kept on the start date's billing day)
 * so the UI never makes you guess. Returns null only when nothing is recorded.
 */
export function projectNextPaymentDate(p: TreasuryProject, income: TreasuryIncome[]): string | null {
    if (p.nextPaymentDate) return p.nextPaymentDate;
    if (!p.monthly) return null;
    const valid = (s?: string | null) => !!s && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
    const linked = (income || []).filter(i => i.projectId === p.id && valid(i.date));
    if (!linked.length) return null;
    // Prefer payments explicitly marked as the monthly payment, else any linked income.
    const flagged = linked.filter(i => i.monthlyPayment);
    const basis = flagged.length ? flagged : linked;
    const latest = basis.map(i => i.date).sort().slice(-1)[0];
    const d = new Date(`${latest}T00:00:00`);
    const billingDay = valid(p.startDate) ? new Date(`${p.startDate}T00:00:00`).getDate() : d.getDate();
    const lastDayNext = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate();
    return ymd(new Date(d.getFullYear(), d.getMonth() + 1, Math.min(billingDay, lastDayNext)));
}

// ---------------------------------------------------------------------------
// Accounts - where money actually lives
// ---------------------------------------------------------------------------

/** How many income + expense entries touch this account. */
export function accountActivityCount(accId: string, income: TreasuryIncome[], expenses: TreasuryExpense[]): number {
    return (income || []).filter(i => i.accountId === accId).length + (expenses || []).filter(e => e.accountId === accId).length;
}

/** Combined balance of all (non-archived) accounts, in the display currency. */
export function accountsTotal(data: TreasuryData): number {
    const { displayCurrency: cur, rates } = data.config;
    return (data.accounts || [])
        .filter(a => !a.archived)
        .reduce((s, a) => s + convert(accountBalance(a, data.income, data.expenses, rates), a.currency, cur, rates), 0);
}

/** Accounts selectable for a new entry: live ones first, by order. */
export function accountOptions(accounts: TreasuryAccount[]): TreasuryAccount[] {
    return (accounts || []).filter(a => !a.archived).sort((a, b) => a.order - b.order);
}

// ---------------------------------------------------------------------------
// Continuous daily series (powers the day/week/month paginated chart)
// ---------------------------------------------------------------------------

interface DaySeriesPoint { date: string; earned: number; spent: number; }

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDay = (s: string | null | undefined, fallbackMs?: number) =>
    s || (fallbackMs ? dayKey(new Date(fallbackMs)) : '');

/**
 * One point per calendar day from the FIRST recorded entry through today
 * (zero-filled on quiet days), in the display currency. Earnings are attributed
 * to a project's end/start date; expenses to their own date.
 */
export function buildDailySeries(data: TreasuryData): DaySeriesPoint[] {
    const { displayCurrency: cur, rates } = data.config;
    const excluded = excludedAccountIds(data.accounts);
    const earned: Record<string, number> = {};
    const spent: Record<string, number> = {};

    for (const p of data.projects) {
        if (!p.paidAmount) continue;
        const day = toDay(p.endDate || p.startDate, p.createdAt);
        if (day) earned[day] = (earned[day] || 0) + convert(Math.min(p.paidAmount, p.priceAmount || p.paidAmount), p.priceCurrency, cur, rates);
    }
    for (const i of (data.income || [])) {
        if (i.accountId && excluded.has(i.accountId)) continue;
        const day = toDay(i.date, i.createdAt);
        if (day) earned[day] = (earned[day] || 0) + entryAmount(i, cur, rates);
    }
    for (const e of data.expenses) {
        if (e.clientPaid) continue;
        if (e.accountId && excluded.has(e.accountId)) continue;
        const day = toDay(e.date, e.createdAt);
        if (day) spent[day] = (spent[day] || 0) + entryAmount(e, cur, rates);
    }

    const days = Array.from(new Set([...Object.keys(earned), ...Object.keys(spent)])).filter(Boolean).sort();
    if (!days.length) return [];

    const start = new Date(`${days[0]}T00:00:00`);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const out: DaySeriesPoint[] = [];
    for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
        const key = dayKey(d);
        out.push({ date: key, earned: earned[key] || 0, spent: spent[key] || 0 });
    }
    return out;
}
