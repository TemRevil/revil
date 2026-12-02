import { Landmark, Pencil, Plus, Wallet2 } from 'lucide-react';
import { accountActivityCount, accountBalance, formatMoney } from '../../lib/treasury';
import { ACCOUNT_COLOR, ACCOUNT_ICON } from './Account';
import type { TreasuryView } from './treasuryView';

export default function TreasuryAccounts({ s }: { s: TreasuryView }) {
    const {
        data,
        setAccountModal,
        cur,
        liveAccounts,
        archivedAccounts,
        liquidTotal,
    } = s;
    return (
                        <div className="flex flex-col gap-5">
                            {/* Liquid total + add */}
                            <div className="glass-panel p-5 flex items-center justify-between gap-4 flex-wrap">
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="w-11 h-11 rounded-2xl flex items-center justify-center bg-blue-500/12 text-blue-500 shrink-0"><Wallet2 size={22} /></span>
                                    <div className="min-w-0">
                                        <div className="text-[11px] font-bold uppercase tracking-wider text-sec">Total balance · {cur}</div>
                                        <div className="text-2xl sm:text-3xl font-black tnum text-primary leading-tight" style={{ color: liquidTotal >= 0 ? undefined : '#f43f5e' }}>{formatMoney(liquidTotal, cur)}</div>
                                        <div className="text-[11px] text-sec">{liveAccounts.length} active account{liveAccounts.length === 1 ? '' : 's'}</div>
                                    </div>
                                </div>
                                <button onClick={() => setAccountModal({ account: null })} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-blue-500 hover:bg-blue-600 shadow-lg shadow-blue-500/20 transition-all active:scale-95"><Plus size={16} /> Account</button>
                            </div>

                            {data.accounts.length === 0 ? (
                                <div className="glass-panel p-10 text-center flex flex-col items-center gap-3">
                                    <span className="w-14 h-14 rounded-2xl flex items-center justify-center bg-blue-500/10 text-blue-500"><Landmark size={26} /></span>
                                    <p className="text-sm text-sec max-w-sm">No accounts yet. Add a bank, cash or wallet, then pick it when logging income or an expense to track each balance.</p>
                                    <button onClick={() => setAccountModal({ account: null })} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-blue-500 hover:bg-blue-600 shadow-lg shadow-blue-500/20 transition-all active:scale-95"><Plus size={16} /> Add your first account</button>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {liveAccounts.map(a => {
                                        const bal = accountBalance(a, data.income, data.expenses, data.config.rates);
                                        const moves = accountActivityCount(a.id, data.income, data.expenses);
                                        const Icon = ACCOUNT_ICON[a.type];
                                        const tColor = ACCOUNT_COLOR[a.type];
                                        return (
                                            <div key={a.id} onClick={() => setAccountModal({ account: a })} role="button" tabIndex={0}
                                                className="group glass-panel p-4 flex flex-col gap-3 cursor-pointer hover:shadow-md transition-shadow relative">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${tColor}1f`, color: tColor }}><Icon size={18} /></span>
                                                        <div className="min-w-0">
                                                            <div className="text-sm font-bold text-primary truncate" title={a.name}>{a.name}</div>
                                                            <div className="text-[10px] font-bold uppercase tracking-wider text-sec">{a.type} · {a.currency}</div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        {a.excludeFromNetProfit && (
                                                            <span title="Excluded from Net profit and the earnings chart" className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-sec">Off P&amp;L</span>
                                                        )}
                                                        <Pencil size={14} className="text-sec opacity-40 group-hover:opacity-100 transition-opacity" />
                                                    </div>
                                                </div>
                                                <div>
                                                    <div className="text-[10px] font-bold uppercase tracking-wider text-sec">Balance</div>
                                                    <div className="text-xl font-extrabold tnum" style={{ color: bal >= 0 ? '#10b981' : '#f43f5e' }}>{formatMoney(bal, a.currency)}</div>
                                                </div>
                                                <div className="text-[11px] text-sec flex items-center justify-between gap-2 pt-1 border-t border-[var(--section-border)]">
                                                    <span>{moves} movement{moves === 1 ? '' : 's'}</span>
                                                    <span className="tnum">opening {formatMoney(a.openingBalance || 0, a.currency)}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {archivedAccounts.length > 0 && (
                                <div className="glass-panel p-5 flex flex-col gap-3">
                                    <span className="text-sm font-bold text-primary flex items-center gap-2"><Landmark size={15} className="text-sec" /> Archived accounts</span>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                        {archivedAccounts.map(a => {
                                            const bal = accountBalance(a, data.income, data.expenses, data.config.rates);
                                            const Icon = ACCOUNT_ICON[a.type];
                                            return (
                                                <div key={a.id} onClick={() => setAccountModal({ account: a })} role="button" tabIndex={0}
                                                    className="glass-surface p-3.5 flex items-center justify-between gap-2 cursor-pointer opacity-70 hover:opacity-100 transition-opacity">
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-black/5 dark:bg-white/5 text-sec shrink-0"><Icon size={16} /></span>
                                                        <div className="min-w-0">
                                                            <div className="text-sm font-semibold text-primary truncate">{a.name}</div>
                                                            <div className="text-[10px] font-bold uppercase tracking-wider text-sec">{a.currency}</div>
                                                        </div>
                                                    </div>
                                                    <span className="text-sm font-bold tnum text-sec">{formatMoney(bal, a.currency)}</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
    );
}
