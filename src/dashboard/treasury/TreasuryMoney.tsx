import { ChevronLeft, ChevronRight, Plus, Wallet } from 'lucide-react';
import { formatMoney } from '../../lib/treasury';
import DatePicker from '../../ui/DatePicker';
import Select from '../../ui/Select';
import type { TreasuryView } from './treasuryView';

export default function TreasuryMoney({ s }: { s: TreasuryView }) {
    const {
        isDark,
        data,
        moneyView,
        setMoneyView,
        moneyType,
        setMoneyType,
        moneyAccount,
        setMoneyAccount,
        selectedDay,
        setSelectedDay,
        setModal,
        cur,
        moneyRows,
        visibleRows,
        moneyByDay,
        sectionTitle,
        renderMoneyRow,
        dayNet,
        fmtDayHeader,
        stepDay,
        dayRows,
    } = s;
    return (
                        <div className="glass-panel overflow-hidden">
                            {/* Sticky header */}
                            <div className="sticky top-0 z-10 px-5 pt-5 pb-3 border-b border-[var(--section-border)]" style={{ background: isDark ? 'rgba(15,15,20,0.92)' : 'rgba(255,255,255,0.92)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
                                {sectionTitle(
                                    <Wallet size={16} className="text-blue-400" />,
                                    'Money',
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <div className="w-[152px]">
                                            <Select
                                                value={moneyType === 'income' ? 'Income only' : moneyType === 'expense' ? 'Expenses only' : moneyType === 'unlinked' ? 'Unlinked income' : 'Income & expenses'}
                                                options={['Income & expenses', 'Income only', 'Expenses only', 'Unlinked income']}
                                                onChange={(v) => setMoneyType(v === 'Income only' ? 'income' : v === 'Expenses only' ? 'expense' : v === 'Unlinked income' ? 'unlinked' : 'all')}
                                                isDark={isDark}
                                                searchable={false}
                                            />
                                        </div>
                                        <div className="w-[136px]">
                                            <Select
                                                value={moneyView === 'day' ? 'Grouped by day' : 'Flat list'}
                                                options={['Flat list', 'Grouped by day']}
                                                onChange={(v) => setMoneyView(v === 'Grouped by day' ? 'day' : 'all')}
                                                isDark={isDark}
                                                searchable={false}
                                            />
                                        </div>
                                        {data.accounts.length > 0 && (
                                            <div className="w-[152px]">
                                                <Select
                                                    value={moneyAccount === 'all' ? 'All accounts' : (data.accounts.find(a => a.id === moneyAccount)?.name ?? 'All accounts')}
                                                    options={['All accounts', ...data.accounts.map(a => a.name)]}
                                                    onChange={(v) => setMoneyAccount(v === 'All accounts' ? 'all' : (data.accounts.find(a => a.name === v)?.id ?? 'all'))}
                                                    isDark={isDark}
                                                    searchable={data.accounts.length > 6}
                                                />
                                            </div>
                                        )}
                                        <button onClick={() => setModal({ mode: 'income', income: null })} className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-bold text-white bg-blue-500 hover:bg-blue-600 shadow-lg shadow-blue-500/20 transition-all active:scale-95"><Plus size={16} /> Add money</button>
                                    </div>
                                )}
                                {/* Day navigator: ‹  date  › */}
                                <div className="flex items-center gap-2">
                                    <button onClick={() => stepDay(-1)} title="Previous day" className="p-2 rounded-xl text-sec hover:text-primary border border-[var(--input-border)] hover:bg-black/5 dark:hover:bg-white/10 transition-all flex-shrink-0"><ChevronLeft size={16} /></button>
                                    <div className="w-44"><DatePicker value={selectedDay} onChange={setSelectedDay} isDark={isDark} placeholder="Jump to a day" allowClear /></div>
                                    <button onClick={() => stepDay(1)} title="Next day" className="p-2 rounded-xl text-sec hover:text-primary border border-[var(--input-border)] hover:bg-black/5 dark:hover:bg-white/10 transition-all flex-shrink-0"><ChevronRight size={16} /></button>
                                    {selectedDay && <button onClick={() => setSelectedDay('')} className="text-xs font-semibold text-blue-500 hover:text-blue-600 px-1">Clear</button>}
                                </div>
                            </div>

                            {/* Body */}
                            <div className="p-5">
                                {moneyRows.length === 0 ? (
                                    <div className="glass-surface p-6 text-center text-sec text-sm">Nothing yet. Click "+ Add money" to log income or an expense.</div>
                                ) : !selectedDay && visibleRows.length === 0 ? (
                                    <div className="glass-surface p-6 text-center text-sec text-sm">No entries match these filters.</div>
                                ) : selectedDay ? (
                                    <div className="glass-surface overflow-hidden">
                                        <div className={`flex items-center justify-between px-3.5 py-2 ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]'}`}>
                                            <span className="text-[11px] font-bold text-sec uppercase tracking-wider">{fmtDayHeader(selectedDay)}</span>
                                            {dayRows.length > 0 && (() => { const net = dayNet(dayRows); return <span className="text-xs font-bold tnum" style={{ color: net >= 0 ? '#10b981' : '#f43f5e' }}>{net >= 0 ? '+' : '−'}{formatMoney(Math.abs(net), cur)}</span>; })()}
                                        </div>
                                        {dayRows.length > 0
                                            ? <div className="divide-y divide-[var(--input-border)]">{dayRows.map(renderMoneyRow)}</div>
                                            : <div className="p-6 text-center text-sec text-sm">No entries on this day.</div>}
                                    </div>
                                ) : moneyView === 'all' ? (
                                    <div className="glass-surface divide-y divide-[var(--input-border)] overflow-hidden">
                                        {visibleRows.map(renderMoneyRow)}
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-3">
                                        {moneyByDay.map(([day, rows]) => {
                                            const net = dayNet(rows);
                                            return (
                                                <div key={day} className="glass-surface overflow-hidden">
                                                    <div className={`flex items-center justify-between px-3.5 py-2 ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]'}`}>
                                                        <span className="text-[11px] font-bold text-sec uppercase tracking-wider">{fmtDayHeader(day)}</span>
                                                        <span className="text-xs font-bold tnum" style={{ color: net >= 0 ? '#10b981' : '#f43f5e' }}>{net >= 0 ? '+' : '−'}{formatMoney(Math.abs(net), cur)}</span>
                                                    </div>
                                                    <div className="divide-y divide-[var(--input-border)]">
                                                        {rows.map(renderMoneyRow)}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
    );
}
