import { Banknote, ChevronRight, Lightbulb, Paperclip, Pencil, Receipt } from 'lucide-react';
import { convert, formatMoney, isFinished, TreasuryReceipt } from '../../lib/treasury';
import type { Insight, InsightAction } from '../../lib/treasuryInsights';
import RollingNumber from '../../ui/RollingNumber';
import { INSIGHT_ICONS, localDayKey, TONE_COLOR, type TreasuryState } from './useTreasury';

/** What the screen works out once its data has loaded. */
export function treasuryView(s: TreasuryState) {
    const {
        data,
        setFocusedProjectId,
        setArchiveOpen,
        setTab,
        setMoneyView,
        setMoneyType,
        setMoneyAccount,
        selectedDay,
        setSelectedDay,
        setModal,
        receiptDay,
        setReceiptDay,
        isExtraSmall,
        cur,
        visibleRows,
        cards,
    } = s;

    const sectionTitle = (icon: React.ReactNode, text: string, action?: React.ReactNode) => (
        <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
            <div className="flex items-center gap-2">{icon}<span className="text-sm font-bold text-primary">{text}</span></div>
            {action}
        </div>
    );

    // Acting on a suggestion: focus what it is about, then open the tab that can
    // do something about it.
    const runInsight = (a: InsightAction) => {
        // Any money-tab suggestion clears the slices first. Landing on the right
        // filter only to find an empty list because a day or an account was still
        // selected is worse than not filtering at all - and that cuts both ways:
        // when this reset lived inside the `unlinked` branch, every OTHER money
        // suggestion inherited a sticky income-only filter from the last one, so
        // "Net negative -> Review spending" opened on an empty list of expenses.
        if (a.tab === 'money') {
            setMoneyType(a.filter === 'unlinked' ? 'unlinked' : 'all');
            setMoneyAccount('all');
            setSelectedDay('');
            setMoneyView('all');
        }
        if (a.projectId) {
            setFocusedProjectId(a.projectId);
            // Finished work sits inside the collapsed archive - open it, or the
            // click would focus a card nobody can see.
            const p = data.projects.find(x => x.id === a.projectId);
            if (p && isFinished(p)) setArchiveOpen(true);
        }
        setTab(a.tab);
    };

    // One suggestion. Actionable ones are real buttons that take you to the fix;
    // the rest are inert cards, so a hover never promises something that isn't there.
    const renderInsight = (ins: Insight) => {
        const Icon = INSIGHT_ICONS[ins.icon] || Lightbulb;
        const c = TONE_COLOR[ins.tone];
        const act = ins.action;
        return (
            <button key={ins.id} type="button" disabled={!act} title={act?.label}
                onClick={act ? () => runInsight(act) : undefined}
                className={`group text-left w-full flex items-start gap-3 p-3 rounded-2xl border transition-[background-color,border-color] duration-200
                    ${ins.tone === 'urgent'
                        ? 'border-rose-500/25 bg-rose-500/[0.06]'
                        : 'border-black/[0.06] dark:border-white/[0.06] bg-black/[0.015] dark:bg-white/[0.02]'}
                    ${act ? 'cursor-pointer hover:border-blue-500/40 hover:bg-blue-500/[0.05]' : 'cursor-default'}`}>
                <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${c}24`, color: c }}><Icon size={17} /></span>
                <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                        <span className="text-[10.5px] font-bold uppercase tracking-[0.08em] leading-tight" style={{ color: c }}>{ins.label}</span>
                        {ins.value && <span className="text-xs font-extrabold text-primary tnum shrink-0">{ins.value}</span>}
                    </span>
                    <span className="block text-[13px] leading-snug text-sec mt-0.5">{ins.text}</span>
                </span>
                {act && <ChevronRight size={15} className="shrink-0 mt-1.5 text-sec/35 group-hover:text-blue-500 transition-colors" />}
            </button>
        );
    };

    // One money-ledger row (income or expense), tappable to edit.
    const renderMoneyRow = (r: TreasuryState['moneyRows'][number]) => {
        if (r.t === 'income') {
            const i = r.raw;
            const proj = i.projectId ? data.projects.find(p => p.id === i.projectId) : null;
            const acct = i.accountId ? data.accounts.find(a => a.id === i.accountId) : null;
            return (
                <div key={`i-${i.id}`} onClick={() => setModal({ mode: 'income', income: i })} role="button" tabIndex={0} className="flex items-center gap-3 p-3.5 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors group">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-emerald-500/10 text-emerald-500 flex-shrink-0"><Banknote size={16} /></div>
                    <div className="min-w-0 flex-1">
                        <span className="text-sm font-semibold text-primary truncate block">{proj ? proj.name : (i.note || 'Payment')}</span>
                        <span className="text-xs text-sec truncate block">{i.date}{proj && i.note ? ` · ${i.note}` : ''}{acct ? ` · → ${acct.name}` : ''}</span>
                    </div>
                    {i.attachments?.length ? <span className="flex items-center gap-0.5 text-[11px] text-sec font-semibold flex-shrink-0" title={`${i.attachments.length} attachment${i.attachments.length === 1 ? '' : 's'}`}><Paperclip size={12} />{i.attachments.length}</span> : null}
                    <span className="text-sm font-bold text-emerald-500 tnum flex-shrink-0">+{formatMoney(i.amount, i.currency)}</span>
                    <Pencil size={14} className="text-sec opacity-40 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                </div>
            );
        }
        const e = r.raw;
        const eproj = e.projectId ? data.projects.find(p => p.id === e.projectId) : null;
        const eacct = e.accountId ? data.accounts.find(a => a.id === e.accountId) : null;
        return (
            <div key={`e-${e.id}`} onClick={() => setModal({ mode: 'expense', expense: e })} role="button" tabIndex={0} className="flex items-center gap-3 p-3.5 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors group">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-rose-500/10 text-rose-400 flex-shrink-0"><Receipt size={16} /></div>
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-primary truncate">{e.label}</span>
                        {e.recurring && <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400">monthly</span>}
                        {e.clientPaid && <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500">client-paid</span>}
                    </div>
                    <span className="text-xs text-sec truncate block">{e.category ? `${e.category} · ` : ''}{eproj ? `${eproj.name} · ` : ''}{e.date}{eacct ? ` · ← ${eacct.name}` : ''}</span>
                </div>
                {e.attachments?.length ? <span className="flex items-center gap-0.5 text-[11px] text-sec font-semibold flex-shrink-0" title={`${e.attachments.length} attachment${e.attachments.length === 1 ? '' : 's'}`}><Paperclip size={12} />{e.attachments.length}</span> : null}
                <span className="text-sm font-bold text-rose-500 tnum flex-shrink-0">−{formatMoney(e.amount, e.currency)}</span>
                <Pencil size={14} className="text-sec opacity-40 group-hover:opacity-100 transition-opacity flex-shrink-0" />
            </div>
        );
    };

    // Net of a day's rows in the display currency, + a friendly header label.
    const dayNet = (rows: TreasuryState['moneyRows']) => rows.reduce((s, r) => {
        const amt = convert(r.raw.amount || 0, r.raw.currency, cur, data.config.rates);
        if (r.t === 'income') return s + amt;
        if (r.raw.clientPaid) return s; // client-paid: not my money
        return s - amt;
    }, 0);
    const fmtDayHeader = (day: string) => {
        if (day === '-') return 'Undated';
        const d = new Date(`${day}T00:00:00`);
        if (Number.isNaN(d.getTime())) return day;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const diff = Math.round((today.getTime() - d.getTime()) / 86400000);
        if (diff === 0) return 'Today';
        if (diff === 1) return 'Yesterday';
        return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
    };
    // Move the day filter by ±1 day (starts from today when none is set).
    const stepDay = (delta: number) => {
        const base = selectedDay ? new Date(`${selectedDay}T00:00:00`) : new Date();
        base.setDate(base.getDate() + delta);
        setSelectedDay(`${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`);
    };
    const dayRows = selectedDay ? visibleRows.filter(r => r.date === selectedDay) : [];

    // ── Receipts tab: day navigator + row renderer (the memos live up with the others,
    // before the early return, since hooks can't run conditionally). ──
    const stepReceiptDay = (delta: number) => {
        const base = receiptDay ? new Date(`${receiptDay}T00:00:00`) : new Date();
        base.setDate(base.getDate() + delta);
        setReceiptDay(localDayKey(base.getTime()));
    };

    const renderReceiptRow = (r: TreasuryReceipt) => {
        const d = new Date(r.sentAt);
        return (
            <div key={r.id} className="flex items-center gap-3 p-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-blue-500/10 text-blue-500"><Receipt size={16} /></div>
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-primary truncate">{r.to}</span>
                        {r.via === 'mcp' && <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400">via AI</span>}
                    </div>
                    <div className="text-[11px] text-sec truncate">
                        {r.projectNames && r.projectNames.length ? r.projectNames.join(', ') : '-'} · {d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at {d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                    {r.receiptNo && <div className="text-[10px] text-sec/60 font-mono mt-0.5">{r.receiptNo}</div>}
                </div>
                <div className="text-right shrink-0">
                    <div className="text-base font-extrabold text-primary tnum">{formatMoney(r.total, r.currency)}</div>
                    {typeof r.balance === 'number' && r.balance > 0 && <div className="text-[10.5px] text-amber-500 font-semibold leading-tight mt-0.5">{formatMoney(r.balance, r.currency)} due</div>}
                </div>
            </div>
        );
    };

    const kpiCards = (
        <div className={`grid gap-3 ${isExtraSmall ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'}`}>
            {cards.map(c => {
                const Icon = c.icon;
                return (
                    <div key={c.label} className="glass-panel p-4 flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-sec uppercase tracking-wider">{c.label}</span>
                            <Icon size={16} style={{ color: c.color }} />
                        </div>
                        <RollingNumber
                            text={formatMoney(c.value, cur)}
                            className="text-2xl font-extrabold font-inter tnum"
                            style={{ color: c.color }}
                        />
                    </div>
                );
            })}
        </div>
    );

    return {
        ...s,
        sectionTitle,
        renderInsight,
        renderMoneyRow,
        dayNet,
        fmtDayHeader,
        stepDay,
        dayRows,
        stepReceiptDay,
        renderReceiptRow,
        kpiCards,
    };
}

export type TreasuryView = ReturnType<typeof treasuryView>;
