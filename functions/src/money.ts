// GENERATED from src/lib/money.ts by scripts/sync-shared.mjs - edit that file.

/**
 * Treasury money math - the ONE definition of what a project has received, what it is
 * owed, an account's balance and the treasury totals.
 *
 * The dashboard (src/lib/treasury.ts re-exports all of this) and the AI tools in the
 * Cloud Functions (functions/src/mcp.ts) both read from it, so the assistant can never
 * quote a figure the dashboard would not show. The functions build copies this file to
 * functions/src/money.ts (functions/scripts/sync-shared.mjs): edit it here. It must stay
 * dependency-free.
 */

export type Currency = 'USD' | 'EGP' | 'EUR';
export const CURRENCIES: Currency[] = ['USD', 'EGP', 'EUR'];

export const CURRENCY_SYMBOL: Record<Currency, string> = {
    USD: '$',
    EGP: 'E£',
    EUR: '€',
};

// Exchange rates expressed as "units of this currency per 1 USD". Editable by
// the admin (live FX would need a paid API; manual keeps the site free + offline).
export type Rates = Record<Currency, number>;

export const DEFAULT_RATES: Rates = { USD: 1, EGP: 48, EUR: 0.92 };

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

/** The fields of a treasury project the money math reads. */
export interface MoneyProject {
    id?: string;
    status?: string;
    priceAmount?: number;         // contracted price (or, if monthly, the monthly rate), in priceCurrency
    priceCurrency: Currency;
    paidAmount?: number;          // legacy manual "received so far", in priceCurrency
    monthly?: boolean;
    installmentMonths?: number;
    installmentPercent?: number;
    nextPaymentDate?: string | null;
    startDate?: string | null;
}

export interface MoneyIncome {
    amount?: number;
    date?: string;                // 'YYYY-MM-DD' - when the money came in
    createdAt?: number;           // ms epoch - when the entry was logged
    currency: Currency;
    projectId?: string;
    accountId?: string;
    monthlyPayment?: boolean;
    rates?: Rates;                // the rates on `date`, stamped when it is saved (see entryAmount)
}

export interface MoneyExpense {
    amount?: number;
    currency: Currency;
    accountId?: string;
    clientPaid?: boolean;
    rates?: Rates;                // the rates on its date, stamped when it is saved (see entryAmount)
}

export interface MoneyAccount {
    id?: string;
    currency: Currency;
    openingBalance?: number;
    excludeFromNetProfit?: boolean;
}

/** Convert an amount between currencies using units-per-USD rates. */
export function convert(amount: number, from: Currency, to: Currency, rates: Rates): number {
    if (!amount || from === to) return amount || 0;
    const fromRate = rates[from] || DEFAULT_RATES[from];
    const toRate = rates[to] || DEFAULT_RATES[to];
    const usd = amount / fromRate;
    return usd * toRate;
}

/**
 * An income or expense entry's amount in another currency, at the rates of the entry's
 * own date. Each entry is stamped with those rates when it is saved (the stampIncomeRates and
 * stampSpendingRates functions, and scripts/fill-entry-rates.mjs for older entries), so a rate that moves
 * later never changes what money already spent or received was worth. An entry without
 * them, or without one of its currencies, falls back to `rates`.
 */
export function entryAmount(e: { amount?: number; currency: Currency; rates?: Rates }, to: Currency, rates: Rates): number {
    return convert(e.amount || 0, e.currency, to, e.rates ? { ...rates, ...e.rates } : rates);
}

/**
 * The day an entry's rates should be stamped for, or null when it needs nothing: it has
 * no valid date, or it already carries rates for that date. A changed date needs new ones.
 */
export function rateStampDay(e: { date?: unknown; rates?: unknown; ratesDate?: unknown } | undefined): string | null {
    const day = typeof e?.date === 'string' ? e.date : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const r = e?.rates as Partial<Rates> | undefined;
    const stamped = !!r && typeof r === 'object' && (['USD', 'EGP', 'EUR'] as const).every(c => typeof r[c] === 'number' && r[c]! > 0);
    return stamped && e?.ratesDate === day ? null : day;
}

// A free daily archive of USD-based rates (it covers EGP, which the ECB feeds don't),
// with a mirror on a second host. Each day's file is published once that day is over.
const RATE_ARCHIVES = [
    (day: string) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${day}/v1/currencies/usd.min.json`,
    (day: string) => `https://${day}.currency-api.pages.dev/v1/currencies/usd.min.json`,
];

/**
 * The USD-based rates on a day ('YYYY-MM-DD'). Today or a later day has no archived
 * file yet, so it gets the latest one. Null when no source answers with usable rates:
 * a guessed rate would be stored for good, so the caller leaves the entry as it is.
 */
export async function ratesOn(
    day: string,
    opts: { fetch?: (url: string) => Promise<Response>; today?: string } = {},
): Promise<Rates | null> {
    const get = opts.fetch || fetch;
    const today = opts.today || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const key = day >= today ? 'latest' : day;
    for (const url of RATE_ARCHIVES) {
        try {
            const res = await get(url(key));
            if (!res.ok) continue;
            const usd = ((await res.json()) as { usd?: Record<string, unknown> }).usd || {};
            const egp = usd.egp, eur = usd.eur;
            if (typeof egp === 'number' && egp > 0 && typeof eur === 'number' && eur > 0) {
                return { USD: 1, EGP: egp, EUR: eur };
            }
        } catch { /* try the next source */ }
    }
    return null;
}

/** Pretty money in a given currency, no fractional noise for whole amounts. */
export function formatMoney(amount: number, currency: Currency): string {
    const rounded = Math.round((amount + Number.EPSILON) * 100) / 100;
    const hasFraction = Math.abs(rounded % 1) > 0.001;
    const num = new Intl.NumberFormat('en-US', {
        minimumFractionDigits: hasFraction ? 2 : 0,
        maximumFractionDigits: 2,
    }).format(rounded);
    return `${CURRENCY_SYMBOL[currency] || ''}${num}`;
}

export interface TreasuryTotals {
    earned: number;       // received (paid) money, in display currency
    outstanding: number;  // contracted minus received, in display currency
    contracted: number;   // total contracted price, in display currency
    spent: number;        // total expenses, in display currency
    net: number;          // earned - spent
    currency: Currency;
}

/**
 * How much a project has received, in its own currency: its (legacy) manual
 * paidAmount PLUS the income logged against it. So earnings can be recorded
 * over time, not only when the project is created.
 *
 * For a MONTHLY retainer, "received" means the retainer that's been paid, so it
 * counts ONLY income flagged as the month's payment (monthlyPayment) - one-off
 * or goodwill income linked to the project is real money (it still shows in the
 * ledger and the global earned total) but is not part of the retainer tally.
 * One-off projects have no such flag, so every linked payment counts.
 */
export function projectReceived(p: MoneyProject, income: MoneyIncome[], rates: Rates): number {
    const linked = (income || []).filter(i =>
        p.id !== undefined && i.projectId === p.id && (!p.monthly || i.monthlyPayment)
    );
    const sum = linked.reduce((s, i) => s + entryAmount(i, p.priceCurrency, rates), 0);
    return legacyPaid(p) + sum;
}

/**
 * The legacy manual paidAmount as every view counts it, in the project's currency. A
 * one-off project can't have received more than it owes (installment surcharge
 * included), so a larger figure typed by hand is capped there; a retainer, or a project
 * with no price yet, has no total to cap against.
 */
export function legacyPaid(p: Pick<MoneyProject, 'paidAmount' | 'priceAmount' | 'monthly' | 'installmentMonths' | 'installmentPercent'>): number {
    const paid = p.paidAmount || 0;
    const owed = projectContractTotal(p);
    return p.monthly || !owed ? paid : Math.min(paid, owed);
}

/**
 * The individual income entries behind a project's received total, oldest first. Uses the
 * SAME filter as projectReceived (a retainer counts only flagged monthly payments), so a
 * listing of payments can never disagree with the Paid figure sitting next to it. The
 * legacy per-project paidAmount carries no date, so it deliberately has no entry here -
 * callers that need the complete total must still use projectReceived.
 */
export function projectPayments<T extends MoneyIncome>(p: MoneyProject, income: T[]): T[] {
    return (income || [])
        .filter(i => p.id !== undefined && i.projectId === p.id && (!p.monthly || i.monthlyPayment))
        .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
}

/** Ids of accounts marked to be left out of Net profit and its trend series. */
export function excludedAccountIds(accounts: MoneyAccount[]): Set<string> {
    const ids = new Set<string>();
    for (const a of accounts || []) if (a.excludeFromNetProfit && a.id) ids.add(a.id);
    return ids;
}

/** What computeTotals reads: the display currency, the rates and the four ledgers. */
export interface MoneyLedger {
    config: { displayCurrency: Currency; rates: Rates };
    projects: MoneyProject[];
    income: MoneyIncome[];
    expenses: MoneyExpense[];
    accounts: MoneyAccount[];
}

export function computeTotals(data: MoneyLedger): TreasuryTotals {
    const { displayCurrency: cur, rates } = data.config;
    const excluded = excludedAccountIds(data.accounts);
    let earned = 0, outstanding = 0, contracted = 0, spent = 0;

    for (const p of data.projects) {
        // Monthly retainers have no fixed total - priceAmount is a per-month rate,
        // so they don't contribute to contracted/outstanding.
        if (p.monthly) continue;
        // Owed = price + any installment surcharge (identical to price when there's no plan).
        const price = convert(projectContractTotal(p), p.priceCurrency, cur, rates);
        const received = convert(projectReceived(p, data.income, rates), p.priceCurrency, cur, rates);
        contracted += price;
        // A CLOSED project is one the client walked away from without paying, so
        // its balance is not money still expected - counting it would quietly
        // inflate the receivables figure with debt already written off. It stays
        // in `contracted`, which records what was agreed, not what is coming.
        if (p.status === 'closed') continue;
        outstanding += Math.max(0, price - received);
    }
    // Earned = every payment actually received: legacy per-project paidAmount +
    // all logged income (linked or standalone). No double counting - income is
    // never folded into paidAmount. Income tied to an excluded account is left
    // out (legacy paidAmount has no account, so it always counts).
    for (const p of data.projects) earned += convert(legacyPaid(p), p.priceCurrency, cur, rates);
    for (const i of (data.income || [])) { if (i.accountId && excluded.has(i.accountId)) continue; earned += entryAmount(i, cur, rates); }

    // Client-paid expenses are recorded for reference only - they're not my money.
    // Expenses paid from an excluded account are likewise left out of Net profit.
    for (const e of data.expenses) {
        if (e.clientPaid) continue;
        if (e.accountId && excluded.has(e.accountId)) continue;
        spent += entryAmount(e, cur, rates);
    }
    return { earned, outstanding, contracted, spent, net: earned - spent, currency: cur };
}

/* ── Installment plans ─────────────────────────────────────────────────────────
 * A plan splits the contracted price into `installmentMonths` equal payments, with an
 * optional surcharge charged as a % of the WHOLE price. Everything below degrades to
 * the old behaviour when the fields are absent (no percent => x1, no months => no plan),
 * so existing projects keep exactly the same numbers.
 */

/** True when the project is billed as a fixed-total installment plan. */
export function hasInstallments(p: Pick<MoneyProject, 'monthly' | 'installmentMonths'>): boolean {
    return !p.monthly && (p.installmentMonths || 0) > 1;
}

/** Contracted price plus the installment surcharge (% of the whole price). */
export function installmentTotal(p: Pick<MoneyProject, 'priceAmount' | 'installmentPercent'>): number {
    return (p.priceAmount || 0) * (1 + (p.installmentPercent || 0) / 100);
}

/** What the client pays per month under the plan (0 when there's no plan). */
export function installmentMonthlyAmount(
    p: Pick<MoneyProject, 'priceAmount' | 'installmentPercent' | 'installmentMonths' | 'monthly'>
): number {
    if (!hasInstallments(p)) return 0;
    return installmentTotal(p) / (p.installmentMonths || 1);
}

/**
 * The full amount owed on a project: the contracted price plus any installment
 * surcharge. This - not raw priceAmount - is what a client actually owes, so balance,
 * payment status and the treasury totals are all measured against it.
 * Monthly retainers have no fixed total, so they keep using the per-month rate.
 */
export function projectContractTotal(p: Pick<MoneyProject, 'priceAmount' | 'installmentPercent' | 'installmentMonths' | 'monthly'>): number {
    return hasInstallments(p) ? installmentTotal(p) : (p.priceAmount || 0);
}

/** Per-project remaining balance (total owed − received), in the project's own currency. */
export function projectBalance(p: MoneyProject, income: MoneyIncome[], rates: Rates): number {
    return Math.max(0, projectContractTotal(p) - projectReceived(p, income, rates));
}

/** Payment status using total received (paidAmount + linked income). */
export function projectPaymentStatus(p: MoneyProject, income: MoneyIncome[], rates: Rates): PaymentStatus {
    if (!p.priceAmount) return 'unpaid';
    const received = projectReceived(p, income, rates);
    if (received >= projectContractTotal(p)) return 'paid';
    if (received > 0) return 'partial';
    return 'unpaid';
}

/** A Date as 'YYYY-MM-DD' on its own (local) calendar. */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days in the month of a date. */
const daysInMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

/**
 * Advance a 'YYYY-MM-DD' date by one calendar month onto `billingDay`, clamped to the
 * target month's length so e.g. Jan 31 → Feb 28 (not an overflow into March).
 */
function addOneMonth(dateStr: string, billingDay: number): string {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    return ymd(new Date(next.getFullYear(), next.getMonth(), Math.min(billingDay, daysInMonth(next))));
}

/**
 * The date a monthly retainer's NEXT payment falls due, once the current one is
 * confirmed received. Anchors to the project's existing scheduled date if it has
 * one (so the billing day stays fixed regardless of whether the money arrived
 * early or late); otherwise seeds the first cycle from the project's start date,
 * falling back to the payment date. Always lands one calendar month after the
 * cycle just paid.
 *
 * The billing day is the start date's day of the month: a scheduled date sitting on
 * the last day of a short month was clamped there, and must not drag every later
 * payment earlier (Jan 31 → Feb 28 → Mar 31, not Mar 28).
 */
export function nextMonthlyPaymentDate(p: Pick<MoneyProject, 'nextPaymentDate' | 'startDate'>, paymentDate: string): string {
    const at = (s?: string | null) => (s ? new Date(`${s}T00:00:00`) : null);
    const valid = (s?: string | null) => !!s && !Number.isNaN(at(s)!.getTime());
    const anchor = valid(p.nextPaymentDate) ? p.nextPaymentDate!
        : valid(p.startDate) ? p.startDate!
        : valid(paymentDate) ? paymentDate
        : ymd(new Date());
    const a = at(anchor)!;
    let billingDay = a.getDate();
    if (valid(p.startDate) && billingDay === daysInMonth(a)) {
        billingDay = Math.max(billingDay, at(p.startDate)!.getDate());
    }
    return addOneMonth(anchor, billingDay);
}

/**
 * Running balance of an account: its opening balance, plus every income logged
 * INTO it, minus every expense paid FROM it - each entry converted into the
 * account's own currency so mixed-currency activity still nets correctly.
 */
export function accountBalance(acc: MoneyAccount, income: MoneyIncome[], expenses: MoneyExpense[], rates: Rates): number {
    let bal = acc.openingBalance || 0;
    if (acc.id === undefined) return bal;
    for (const i of income || []) if (i.accountId === acc.id) bal += entryAmount(i, acc.currency, rates);
    for (const e of expenses || []) if (e.accountId === acc.id && !e.clientPaid) bal -= entryAmount(e, acc.currency, rates);
    return bal;
}
