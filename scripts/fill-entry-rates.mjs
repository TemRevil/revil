/**
 * Stamp every income and expense entry that has no exchange rates for its own date
 * with the rates of that date, the same stamp the stampIncomeRates / stampSpendingRates
 * functions put on each new or re-dated entry. Entries saved before those functions
 * existed carry none, so the dashboard converts them at today's rates until this runs.
 *
 *   node scripts/fill-entry-rates.mjs           # dry run: lists what it would stamp
 *   node scripts/fill-entry-rates.mjs --write   # stamps them
 *
 * Only `rates` and `ratesDate` are written, and only if the entry is unchanged since it
 * was read, so an edit made meanwhile is never overwritten (that entry is skipped and
 * the function stamps it instead). Safe to run again: stamped entries are left alone.
 *
 * Auth: $FIRESTORE_ACCESS_TOKEN, else a token for gcloud's active account, which must
 * be able to write the project's Firestore (the owner's account can).
 */
import { execSync } from 'node:child_process';
import { decodeFields } from '../src/lib/firestoreRest.mjs';
import { COLLECTIONS } from '../src/lib/collections.ts';
import { rateStampDay, ratesOn } from '../src/lib/money.ts';

const PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'temrevil1';
const DOCS = `projects/${PROJECT_ID}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/${DOCS}/`;
const WRITE = process.argv.includes('--write');

function getToken() {
    if (process.env.FIRESTORE_ACCESS_TOKEN) return process.env.FIRESTORE_ACCESS_TOKEN.trim();
    // A fixed command with nothing interpolated into it. It goes through a shell because
    // gcloud is a .cmd on Windows, which Node won't execFile without one.
    try {
        return execSync('gcloud auth print-access-token', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 90_000 }).trim();
    } catch {
        throw new Error('Could not get a token from gcloud. Run `gcloud auth login` with the owner account, or set FIRESTORE_ACCESS_TOKEN.');
    }
}

const token = getToken();
const auth = { Authorization: `Bearer ${token}` };

/** Every document in a collection as { id, updateTime, data }. */
async function readCollection(col) {
    const docs = [];
    let page = '';
    do {
        const res = await fetch(`${BASE}${col}?pageSize=300${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`, { headers: auth });
        if (res.status === 404) break;
        if (!res.ok) throw new Error(`Firestore ${res.status} reading ${col}: ${await res.text()}`);
        const body = await res.json();
        for (const d of body.documents || []) {
            docs.push({ id: d.name.split('/').pop(), updateTime: d.updateTime, data: decodeFields(d.fields || {}) });
        }
        page = body.nextPageToken || '';
    } while (page);
    return docs;
}

/** Writes only rates and ratesDate, and only if the entry wasn't changed since it was read. */
async function stamp(col, doc, rates, day) {
    const q = new URLSearchParams();
    q.append('updateMask.fieldPaths', 'rates');
    q.append('updateMask.fieldPaths', 'ratesDate');
    q.append('currentDocument.updateTime', doc.updateTime);
    const fields = {
        rates: { mapValue: { fields: Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, { doubleValue: v }])) } },
        ratesDate: { stringValue: day },
    };
    const res = await fetch(`${BASE}${col}/${encodeURIComponent(doc.id)}?${q}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
    });
    if (res.ok) return 'stamped';
    // FAILED_PRECONDITION: edited since it was read, so the function stamps it instead.
    if (res.status === 400 || res.status === 409) {
        const text = await res.text();
        if (/FAILED_PRECONDITION|updateTime/i.test(text)) return 'changed';
        throw new Error(`Firestore ${res.status} on ${col}/${doc.id}: ${text}`);
    }
    throw new Error(`Firestore ${res.status} on ${col}/${doc.id}: ${await res.text()}`);
}

const byDay = new Map(); // one lookup per date, however many entries share it
const ratesFor = (day) => {
    if (!byDay.has(day)) byDay.set(day, ratesOn(day));
    return byDay.get(day);
};

const totals = { stamped: 0, wouldStamp: 0, done: 0, noDate: 0, noRates: 0, changed: 0 };
const noRateDays = new Set();

for (const col of [COLLECTIONS.treasuryIncome, COLLECTIONS.treasurySpendings]) {
    const docs = await readCollection(col);
    console.log(`\n${col}: ${docs.length} entries`);
    for (const doc of docs) {
        const day = rateStampDay(doc.data);
        if (!day) {
            if (typeof doc.data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(doc.data.date)) totals.done++;
            else { totals.noDate++; console.log(`  skip ${doc.id}: no valid date`); }
            continue;
        }
        const rates = await ratesFor(day);
        if (!rates) { totals.noRates++; noRateDays.add(day); continue; }
        const line = `${doc.id}  ${day}  ${doc.data.amount ?? 0} ${doc.data.currency || '?'}  EGP ${rates.EGP}  EUR ${rates.EUR}`;
        if (!WRITE) { totals.wouldStamp++; console.log(`  would stamp ${line}`); continue; }
        const result = await stamp(col, doc, rates, day);
        if (result === 'stamped') { totals.stamped++; console.log(`  stamped ${line}`); }
        else { totals.changed++; console.log(`  skip ${doc.id}: edited while running, the function stamps it`); }
    }
}

console.log(`\n${WRITE ? `Stamped ${totals.stamped}` : `Would stamp ${totals.wouldStamp}`}, already stamped ${totals.done}, no date ${totals.noDate}, edited meanwhile ${totals.changed}, no rates found ${totals.noRates}.`);
if (noRateDays.size) console.log(`No rates found for: ${[...noRateDays].sort().join(', ')}. Run again later.`);
if (!WRITE && totals.wouldStamp) console.log('Dry run. Add --write to stamp them.');
