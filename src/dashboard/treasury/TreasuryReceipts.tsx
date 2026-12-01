import { ChevronLeft, ChevronRight, Receipt } from 'lucide-react';
import DatePicker from '../../ui/DatePicker';
import Select from '../../ui/Select';
import type { TreasuryView } from './treasuryView';

export default function TreasuryReceipts({ s }: { s: TreasuryView }) {
    const {
        isDark,
        data,
        receiptCustomer,
        setReceiptCustomer,
        receiptView,
        setReceiptView,
        receiptDay,
        setReceiptDay,
        receiptCustomers,
        filteredReceipts,
        receiptDayRows,
        receiptsByDay,
        sectionTitle,
        fmtDayHeader,
        stepReceiptDay,
        renderReceiptRow,
    } = s;
    return (
                        <div className="glass-panel overflow-hidden">
                            <div className="sticky top-0 z-10 px-5 pt-5 pb-3 border-b border-[var(--section-border)]" style={{ background: isDark ? 'rgba(15,15,20,0.92)' : 'rgba(255,255,255,0.92)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
                                {sectionTitle(
                                    <Receipt size={16} className="text-blue-400" />,
                                    'Receipts',
                                    data.receipts.length > 0 ? (
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-bold text-sec tnum mr-0.5">{filteredReceipts.length}{receiptCustomer !== 'all' ? ` of ${data.receipts.length}` : ''} sent</span>
                                            <div className="w-[176px]">
                                                <Select
                                                    value={receiptCustomer === 'all' ? 'All customers' : receiptCustomer}
                                                    options={['All customers', ...receiptCustomers]}
                                                    onChange={(v) => setReceiptCustomer(v === 'All customers' ? 'all' : v)}
                                                    isDark={isDark}
                                                    searchable={receiptCustomers.length > 6}
                                                />
                                            </div>
                                            <div className="w-[136px]">
                                                <Select
                                                    value={receiptView === 'day' ? 'Grouped by day' : 'Flat list'}
                                                    options={['Flat list', 'Grouped by day']}
                                                    onChange={(v) => setReceiptView(v === 'Grouped by day' ? 'day' : 'all')}
                                                    isDark={isDark}
                                                    searchable={false}
                                                />
                                            </div>
                                        </div>
                                    ) : undefined,
                                )}
                                {data.receipts.length > 0 && (
                                    <div className="flex items-center gap-2">
                                        <button onClick={() => stepReceiptDay(-1)} title="Previous day" className="p-2 rounded-xl text-sec hover:text-primary border border-[var(--input-border)] hover:bg-black/5 dark:hover:bg-white/10 transition-all flex-shrink-0"><ChevronLeft size={16} /></button>
                                        <div className="w-44"><DatePicker value={receiptDay} onChange={setReceiptDay} isDark={isDark} placeholder="Jump to a day" allowClear /></div>
                                        <button onClick={() => stepReceiptDay(1)} title="Next day" className="p-2 rounded-xl text-sec hover:text-primary border border-[var(--input-border)] hover:bg-black/5 dark:hover:bg-white/10 transition-all flex-shrink-0"><ChevronRight size={16} /></button>
                                        {receiptDay && <button onClick={() => setReceiptDay('')} className="text-xs font-semibold text-blue-500 hover:text-blue-600 px-1">Clear</button>}
                                    </div>
                                )}
                            </div>
                            <div className="p-5">
                                {data.receipts.length === 0 ? (
                                    <div className="glass-surface p-8 text-center text-sec text-sm">
                                        No receipts sent yet. Open a project in <span className="font-semibold">Projects</span> and hit <span className="font-semibold">Receipt</span> to send one.
                                    </div>
                                ) : !receiptDay && filteredReceipts.length === 0 ? (
                                    <div className="glass-surface p-6 text-center text-sec text-sm">No receipts match these filters.</div>
                                ) : receiptDay ? (
                                    <div className="glass-surface overflow-hidden">
                                        <div className={`flex items-center justify-between px-3.5 py-2 ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]'}`}>
                                            <span className="text-[11px] font-bold text-sec uppercase tracking-wider">{fmtDayHeader(receiptDay)}</span>
                                            {receiptDayRows.length > 0 && <span className="text-xs font-bold text-sec tnum">{receiptDayRows.length} sent</span>}
                                        </div>
                                        {receiptDayRows.length > 0
                                            ? <div className="divide-y divide-[var(--input-border)]">{receiptDayRows.map(renderReceiptRow)}</div>
                                            : <div className="p-6 text-center text-sec text-sm">No receipts on this day.</div>}
                                    </div>
                                ) : receiptView === 'all' ? (
                                    <div className="glass-surface divide-y divide-[var(--input-border)] overflow-hidden">
                                        {filteredReceipts.map(renderReceiptRow)}
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-3">
                                        {receiptsByDay.map(([day, rows]) => (
                                            <div key={day} className="glass-surface overflow-hidden">
                                                <div className={`flex items-center justify-between px-3.5 py-2 ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]'}`}>
                                                    <span className="text-[11px] font-bold text-sec uppercase tracking-wider">{fmtDayHeader(day)}</span>
                                                    <span className="text-xs font-bold text-sec tnum">{rows.length} sent</span>
                                                </div>
                                                <div className="divide-y divide-[var(--input-border)]">{rows.map(renderReceiptRow)}</div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
    );
}
