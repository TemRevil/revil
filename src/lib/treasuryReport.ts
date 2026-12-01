/** The Treasury export: one standalone HTML report of the books. */
import { accountBalance, computeTotals, formatMoney, projectPaymentStatus, projectReceived } from './money';
import { type TreasuryData, isFinished } from './treasury';

// ---------------------------------------------------------------------------
// Standalone HTML report export
// ---------------------------------------------------------------------------

const esc = (s: string) =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export function buildHtmlReport(data: TreasuryData, generatedAt: Date): string {
    const t = computeTotals(data);
    const cur = data.config.displayCurrency;
    const date = generatedAt.toISOString().slice(0, 10);
    const sorted = [...data.projects].sort((a, b) => a.order - b.order);

    const card = (label: string, value: string, accent: string) =>
        `<div class="card"><span class="k">${esc(label)}</span><span class="v" style="color:${accent}">${esc(value)}</span></div>`;

    const rates = data.config.rates;
    const projectRows = sorted.map(p => {
        const received = projectReceived(p, data.income, rates);
        const status = projectPaymentStatus(p, data.income, rates);
        return `
        <tr>
          <td><b>${esc(p.name)}</b>${p.client ? `<div class="sub">${esc(p.client)}</div>` : ''}</td>
          <td><span class="pill ${p.status}">${esc(p.status)}</span></td>
          <td>${p.priceAmount ? formatMoney(p.priceAmount, p.priceCurrency) : '-'}${p.monthly ? '/mo' : ''}</td>
          <td><span class="pay ${status}">${p.monthly ? 'monthly' : status}</span></td>
          <td>${formatMoney(received, p.priceCurrency)}</td>
          <td>${esc(p.startDate || '-')} → ${esc(p.endDate || (isFinished(p) ? '-' : 'ongoing'))}</td>
          <td class="notes">${esc(p.notes || '')}</td>
        </tr>`;
    }).join('');

    const accountRows = [...(data.accounts || [])]
        .sort((a, b) => a.order - b.order)
        .map(a => {
            const bal = accountBalance(a, data.income, data.expenses, rates);
            return `
        <tr>
          <td><b>${esc(a.name)}</b>${a.archived ? ' <span class="pill recurring">archived</span>' : ''}</td>
          <td><span class="pill recurring">${esc(a.type)}</span></td>
          <td>${esc(a.currency)}</td>
          <td>${formatMoney(a.openingBalance || 0, a.currency)}</td>
          <td style="color:${bal >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700">${formatMoney(bal, a.currency)}</td>
        </tr>`;
        }).join('');

    const projById = new Map(data.projects.map(p => [p.id, p.name]));
    const accById = new Map((data.accounts || []).map(a => [a.id, a.name]));
    const incomeRows = [...(data.income || [])]
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .map(i => `
        <tr>
          <td><b>${formatMoney(i.amount, i.currency)}</b></td>
          <td>${esc(i.projectId ? (projById.get(i.projectId) || '-') : '-')}</td>
          <td>${esc(i.accountId ? (accById.get(i.accountId) || '-') : '-')}</td>
          <td>${esc(i.date || '-')}</td>
          <td class="notes">${esc(i.note || '')}</td>
        </tr>`).join('');

    const expenseRows = [...data.expenses]
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .map(e => `
        <tr>
          <td><b>${esc(e.label)}</b>${e.recurring ? ' <span class="pill recurring">recurring</span>' : ''}${e.clientPaid ? ' <span class="pill recurring">client-paid</span>' : ''}${e.projectId ? `<div class="sub">${esc(projById.get(e.projectId) || '')}</div>` : ''}</td>
          <td>${esc(e.category || '-')}</td>
          <td>${esc(e.accountId ? (accById.get(e.accountId) || '-') : '-')}</td>
          <td>${formatMoney(e.amount, e.currency)}</td>
          <td>${esc(e.date || '-')}</td>
        </tr>`).join('');

    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Treasury Report - ${date}</title>
<style>
  :root{--bg:#0b0b0f;--panel:#15151c;--line:#26262f;--text:#e9e9f0;--muted:#9b9bab;--green:#22c55e;--red:#f87171;--amber:#f59e0b;}
  *{box-sizing:border-box} body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;background:var(--bg);color:var(--text);padding:32px}
  .wrap{max-width:1000px;margin:0 auto}
  h1{font-size:26px;margin:0 0 4px} .meta{color:var(--muted);margin-bottom:28px}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin-bottom:32px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:6px}
  .card .k{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
  .card .v{font-size:24px;font-weight:800}
  h2{font-size:16px;margin:28px 0 12px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
  table{width:100%;border-collapse:collapse;background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden}
  th,td{text-align:left;padding:12px 14px;border-bottom:1px solid var(--line);vertical-align:top}
  th{color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.08em}
  tr:last-child td{border-bottom:none}
  .sub{color:var(--muted);font-size:12px} .notes{color:var(--muted);font-size:13px;max-width:240px}
  .pill,.pay{font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;text-transform:capitalize}
  .pill.active{background:rgba(59,130,246,.15);color:#60a5fa} .pill.pending{background:rgba(245,158,11,.15);color:var(--amber)}
  .pill.completed{background:rgba(34,197,94,.15);color:var(--green)} .pill.recurring{background:rgba(148,163,184,.18);color:#cbd5e1}
  .pay.paid{background:rgba(34,197,94,.15);color:var(--green)} .pay.partial{background:rgba(245,158,11,.15);color:var(--amber)}
  .pay.unpaid{background:rgba(248,113,113,.15);color:var(--red)}
  footer{margin-top:32px;color:var(--muted);font-size:12px;text-align:center}
</style></head><body><div class="wrap">
  <h1>Treasury Report</h1>
  <div class="meta">Generated ${esc(generatedAt.toLocaleString())} · Totals in ${cur}</div>
  <div class="cards">
    ${card('Received', formatMoney(t.earned, cur), 'var(--green)')}
    ${card('Outstanding', formatMoney(t.outstanding, cur), 'var(--amber)')}
    ${card('Spent', formatMoney(t.spent, cur), 'var(--red)')}
    ${card('Net profit', formatMoney(t.net, cur), t.net >= 0 ? 'var(--green)' : 'var(--red)')}
  </div>
  ${(data.accounts || []).length ? `<h2>Accounts (${data.accounts.length})</h2>
  <table><thead><tr><th>Account</th><th>Type</th><th>Currency</th><th>Opening</th><th>Balance</th></tr></thead>
  <tbody>${accountRows}</tbody></table>` : ''}
  <h2>Projects (${sorted.length})</h2>
  <table><thead><tr><th>Project</th><th>Status</th><th>Price</th><th>Payment</th><th>Received</th><th>Timeline</th><th>Notes</th></tr></thead>
  <tbody>${projectRows || '<tr><td colspan="7" style="color:var(--muted)">No projects yet.</td></tr>'}</tbody></table>
  <h2>Income (${(data.income || []).length})</h2>
  <table><thead><tr><th>Amount</th><th>Project</th><th>Account</th><th>Date</th><th>Note</th></tr></thead>
  <tbody>${incomeRows || '<tr><td colspan="5" style="color:var(--muted)">No income logged yet.</td></tr>'}</tbody></table>
  <h2>Expenses (${data.expenses.length})</h2>
  <table><thead><tr><th>Item</th><th>Category</th><th>Account</th><th>Amount</th><th>Date</th></tr></thead>
  <tbody>${expenseRows || '<tr><td colspan="5" style="color:var(--muted)">No expenses yet.</td></tr>'}</tbody></table>
  <footer>The State of Revil - Treasury · ${date}</footer>
</div></body></html>`;
}
