import { describe, expect, it, vi } from 'vitest';
import * as money from './money';
import { accountBalance, computeTotals, entryAmount, nextMonthlyPaymentDate, projectReceived, rateStampDay, ratesOn, type MoneyProject, type Rates } from './money';

const rates: Rates = { USD: 1, EGP: 50, EUR: 1 };

describe('money', () => {
    it('loads', () => {
        expect(Object.keys(money).length).toBeGreaterThan(0);
    });
});

describe('legacy paid amounts', () => {
    const totalsFor = (projects: MoneyProject[]) => computeTotals({
        config: { displayCurrency: 'USD', rates }, projects, income: [], expenses: [], accounts: [],
    });

    it('caps a one-off project at what it owes, surcharge included, in every view', () => {
        const p: MoneyProject = { id: 'a', priceAmount: 100, priceCurrency: 'USD', installmentMonths: 2, installmentPercent: 10, paidAmount: 110 };
        expect(projectReceived(p, [], rates)).toBe(110);
        expect(totalsFor([p]).earned).toBe(110);
    });

    it('never reports more received than owed on a one-off project', () => {
        const p: MoneyProject = { id: 'a', priceAmount: 100, priceCurrency: 'USD', paidAmount: 500 };
        expect(projectReceived(p, [], rates)).toBe(100);
        expect(totalsFor([p]).earned).toBe(100);
    });

    it('leaves a retainer and an unpriced project uncapped', () => {
        const retainer: MoneyProject = { id: 'r', priceAmount: 100, priceCurrency: 'USD', monthly: true, paidAmount: 300 };
        const unpriced: MoneyProject = { id: 'u', priceCurrency: 'USD', paidAmount: 40 };
        expect(projectReceived(retainer, [], rates)).toBe(300);
        expect(projectReceived(unpriced, [], rates)).toBe(40);
        expect(totalsFor([retainer, unpriced]).earned).toBe(340);
    });
});

describe('nextMonthlyPaymentDate', () => {
    it('keeps a 31st billing day after a short month', () => {
        expect(nextMonthlyPaymentDate({ startDate: '2026-01-31', nextPaymentDate: '2026-02-28' }, '2026-02-28')).toBe('2026-03-31');
        expect(nextMonthlyPaymentDate({ startDate: '2026-01-31', nextPaymentDate: '2026-03-31' }, '2026-03-31')).toBe('2026-04-30');
        expect(nextMonthlyPaymentDate({ startDate: '2026-01-30', nextPaymentDate: '2026-02-28' }, '2026-02-28')).toBe('2026-03-30');
    });

    it('keeps a billing day that only looks clamped', () => {
        expect(nextMonthlyPaymentDate({ startDate: '2026-01-28', nextPaymentDate: '2026-02-28' }, '2026-02-28')).toBe('2026-03-28');
    });

    it('clamps into a short month and seeds from the start date', () => {
        expect(nextMonthlyPaymentDate({ nextPaymentDate: '2026-01-31' }, '2026-01-31')).toBe('2026-02-28');
        expect(nextMonthlyPaymentDate({ startDate: '2026-05-15' }, '2026-05-20')).toBe('2026-06-15');
    });
});

describe('entries keep the rate of their own date', () => {
    // $1 spent when 10 EGP bought a dollar; the rate has since moved to 15.
    const today: Rates = { USD: 1, EGP: 15, EUR: 1 };
    const then: Rates = { USD: 1, EGP: 10, EUR: 1 };
    const egpAccount = { id: 'bank', currency: 'EGP' as const, openingBalance: 100 };

    it('converts an entry at its own rates, and at the given ones without them', () => {
        expect(entryAmount({ amount: 1, currency: 'USD', rates: then }, 'EGP', today)).toBe(10);
        expect(entryAmount({ amount: 1, currency: 'USD' }, 'EGP', today)).toBe(15);
    });

    it('fills a currency the entry has no rate for from the given rates', () => {
        expect(entryAmount({ amount: 15, currency: 'EGP', rates: { USD: 1, EGP: 15 } as Rates }, 'EUR', { USD: 1, EGP: 30, EUR: 2 })).toBe(2);
    });

    it('takes what an expense cost on its day off an account, not what it would cost now', () => {
        expect(accountBalance(egpAccount, [], [{ amount: 1, currency: 'USD', accountId: 'bank', rates: then }], today)).toBe(90);
    });

    it('counts old spending and income at their own rates in the totals', () => {
        const t = computeTotals({
            config: { displayCurrency: 'EGP', rates: today },
            projects: [], accounts: [],
            income: [{ amount: 2, currency: 'USD', rates: then }],
            expenses: [{ amount: 1, currency: 'USD', rates: then }],
        });
        expect(t.earned).toBe(20);
        expect(t.spent).toBe(10);
    });

    it("counts a project's payments at their own rates", () => {
        const p: MoneyProject = { id: 'p', priceAmount: 300, priceCurrency: 'EGP' };
        expect(projectReceived(p, [{ amount: 1, currency: 'USD', projectId: 'p', rates: then }], today)).toBe(10);
    });
});

describe('ratesOn', () => {
    const archive = (date: string, egp: number, eur: number) => ({ date, usd: { egp, eur, usd: 1 } });
    const fakeFetch = (routes: Record<string, unknown>) => vi.fn(async (url: string) => {
        const hit = Object.entries(routes).find(([k]) => url.includes(k));
        return hit ? new Response(JSON.stringify(hit[1])) : new Response('nope', { status: 404 });
    });

    it("reads a past day's USD rates from the daily archive", async () => {
        const f = fakeFetch({ 'currency-api@2026-07-15': archive('2026-07-15', 50.7, 0.87) });
        expect(await ratesOn('2026-07-15', { fetch: f, today: '2026-12-02' })).toEqual({ USD: 1, EGP: 50.7, EUR: 0.87 });
    });

    it('tries the mirror when the first source fails', async () => {
        const f = fakeFetch({ '2026-07-15.currency-api.pages.dev': archive('2026-07-15', 50.7, 0.87) });
        expect(await ratesOn('2026-07-15', { fetch: f, today: '2026-12-02' })).toEqual({ USD: 1, EGP: 50.7, EUR: 0.87 });
    });

    it("uses the latest rates for today, whose day isn't archived yet", async () => {
        const f = fakeFetch({ 'currency-api@latest': archive('2026-12-01', 53.9, 0.92) });
        expect(await ratesOn('2026-12-02', { fetch: f, today: '2026-12-02' })).toEqual({ USD: 1, EGP: 53.9, EUR: 0.92 });
    });

    it('gives up rather than guess on a past day nobody has', async () => {
        expect(await ratesOn('2020-01-01', { fetch: fakeFetch({}), today: '2026-12-02' })).toBeNull();
    });

    it('refuses an answer without a usable rate', async () => {
        const f = fakeFetch({ 'currency-api@2026-07-15': archive('2026-07-15', 0, 0.87) });
        expect(await ratesOn('2026-07-15', { fetch: f, today: '2026-12-02' })).toBeNull();
    });
});

describe('rateStampDay', () => {
    const r = { USD: 1, EGP: 50, EUR: 0.9 };
    it('asks for the entry date when it has no rates yet', () => {
        expect(rateStampDay({ date: '2026-07-15' })).toBe('2026-07-15');
    });
    it('asks again when the date changed after stamping', () => {
        expect(rateStampDay({ date: '2026-07-16', rates: r, ratesDate: '2026-07-15' })).toBe('2026-07-16');
    });
    it('asks again when the stored rates are incomplete', () => {
        expect(rateStampDay({ date: '2026-07-15', rates: { USD: 1, EGP: 50 }, ratesDate: '2026-07-15' })).toBe('2026-07-15');
    });
    it('needs nothing once stamped for its date', () => {
        expect(rateStampDay({ date: '2026-07-15', rates: r, ratesDate: '2026-07-15' })).toBeNull();
    });
    it('needs nothing without a valid date', () => {
        expect(rateStampDay({})).toBeNull();
        expect(rateStampDay({ date: '15/07/2026' })).toBeNull();
        expect(rateStampDay(undefined)).toBeNull();
    });
});
