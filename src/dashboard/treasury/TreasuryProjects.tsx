import { AnimatePresence, motion, Reorder } from 'motion/react';
import { Briefcase, CalendarClock, CheckCircle2, ChevronLeft, Clock, GripVertical, Pencil, Plus, Receipt, Repeat } from 'lucide-react';
import { formatMoney, hasInstallments, installmentMonthlyAmount, installmentsPaidCount, isFinished, PROJECT_STATUSES, projectBalance, projectContractTotal, projectNextPaymentDate, projectPaymentStatus, projectReceived, ProjectStatus, statusMeta } from '../../lib/treasury';
import DatePicker from '../../ui/DatePicker';
import Select from '../../ui/Select';
import { localDayKey } from './useTreasury';
import type { TreasuryView } from './treasuryView';

export default function TreasuryProjects({ s }: { s: TreasuryView }) {
    const {
        isDark,
        data,
        setFocusedProjectId,
        archiveOpen,
        setArchiveOpen,
        setModal,
        setReceiptFor,
        setProjectStatus,
        setProjectDate,
        handleReorderActive,
        persistOrder,
        activeProjects,
        completedProjects,
        focusedProject,
        statusColor,
        payColor,
        sectionTitle,
    } = s;
    return (
                        <div className="flex flex-col gap-6">
                            {/* Dual-Pane active workspace */}
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                {/* Left Column: Active Projects slider (col-span-2) */}
                                <div className="lg:col-span-2 glass-panel p-5 flex flex-col gap-4">
                                    {sectionTitle(
                                        <Briefcase size={16} className="text-blue-400" />,
                                        'Active projects',
                                        <button onClick={() => setModal({ mode: 'project', project: null })} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-bold text-white bg-blue-500 hover:bg-blue-600 shadow-lg shadow-blue-500/20 transition-all active:scale-95"><Plus size={16} /> Project</button>
                                    )}
                                    <p className="text-xs text-sec -mt-2">Drag cards to reorder - everything not finished. Click a card to focus details.</p>
                                    
                                    {activeProjects.length === 0 ? (
                                        <div className="border-2 border-dashed border-input-border rounded-2xl p-8 text-center text-sec text-sm">No active projects. Click "+ Project" to add one.</div>
                                    ) : (
                                        <Reorder.Group as="div" layoutScroll axis="x" values={activeProjects} onReorder={handleReorderActive} className="flex gap-3 overflow-x-auto pb-3 custom-scrollbar">
                                            {activeProjects.map(p => {
                                                const pay = projectPaymentStatus(p, data.income, data.config.rates);
                                                const bal = projectBalance(p, data.income, data.config.rates);
                                                const received = projectReceived(p, data.income, data.config.rates);
                                                const isFocused = focusedProject?.id === p.id;
                                                return (
                                                    <Reorder.Item as="div" key={p.id} value={p} onDragEnd={persistOrder}
                                                        onClick={() => setFocusedProjectId(p.id)}
                                                        className={`group flex-shrink-0 w-[240px] p-4 flex flex-col gap-3 cursor-grab active:cursor-grabbing relative border rounded-2xl backdrop-blur-md shadow-sm hover:shadow-md transition-[border-color,box-shadow,background-color] duration-200 select-none
                                                            ${isFocused 
                                                                ? 'bg-white border-blue-500/50 dark:border-blue-400/50 ring-1 ring-blue-500/30 dark:bg-[#1c1c24]' 
                                                                : 'bg-slate-50 dark:bg-[#13131a] border-slate-200/80 dark:border-white/5'}`}
                                                    >
                                                        <div className="absolute top-0 left-4 right-4 h-0.5 rounded-full" style={{ background: statusColor(p.status) }} />
                                                        
                                                        <div className="min-w-0 pr-14">
                                                            <h4 className="text-[15px] font-bold text-primary truncate" title={p.name}>{p.name}</h4>
                                                            {p.client && <p className="text-xs text-sec truncate">{p.client}</p>}
                                                        </div>

                                                        <div className="absolute top-4 right-4 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity duration-200">
                                                            <div className="p-1.5 rounded-lg text-sec/45 hover:text-primary cursor-grab active:cursor-grabbing hover:bg-black/5 dark:hover:bg-white/10 transition-colors">
                                                                <GripVertical size={14} />
                                                            </div>
                                                            <button onClick={(e) => { e.stopPropagation(); setModal({ mode: 'project', project: p }); }} className="p-1.5 rounded-lg text-sec hover:text-primary hover:bg-black/5 dark:hover:bg-white/10 transition-colors"><Pencil size={14} /></button>
                                                        </div>
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: `${statusColor(p.status)}22`, color: statusColor(p.status) }}>{statusMeta(p.status).label}</span>
                                                            {p.monthly
                                                                ? <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: '#10b98122', color: '#10b981' }}>monthly</span>
                                                                : <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: `${payColor[pay]}22`, color: payColor[pay] }}>{pay}</span>}
                                                            {/* The list already flags retainers; flag plans too, or installments are
                                                                invisible until you open the project. */}
                                                            {hasInstallments(p) && (
                                                                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full tnum" style={{ background: '#3395ff22', color: '#3395ff' }}>{p.installmentMonths}x</span>
                                                            )}
                                                        </div>
                                                        <div>
                                                            <span className="text-base font-extrabold text-primary tnum">{p.priceAmount ? formatMoney(p.priceAmount, p.priceCurrency) : '-'}{p.monthly ? <span className="text-xs font-bold text-sec">/mo</span> : ''}</span>
                                                            {received > 0 && <p className="text-[10.5px] text-emerald-500 font-semibold leading-tight mt-0.5">{formatMoney(received, p.priceCurrency)} received</p>}
                                                            {!p.monthly && bal > 0 && <p className="text-[10.5px] text-amber-500 font-semibold leading-tight mt-0.5">{formatMoney(bal, p.priceCurrency)} to collect</p>}
                                                            {p.monthly && (() => { const np = projectNextPaymentDate(p, data.income); return np ? <p className="text-[10.5px] text-sec font-semibold leading-tight mt-0.5">next {new Date(`${np}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p> : null; })()}
                                                        </div>
                                                        <div className="text-[10.5px] text-sec flex items-center gap-1 mt-auto pt-2"><Clock size={11} /><span>{p.startDate || '-'}{p.endDate ? ` → ${p.endDate}` : isFinished(p) ? '' : ' → ongoing'}</span></div>
                                                    </Reorder.Item>
                                                );
                                            })}
                                        </Reorder.Group>
                                    )}
                                </div>

                                {/* Right Column: Focus Detail Panel (col-span-1) */}
                                <div className="glass-panel p-5 flex flex-col gap-4 h-full min-h-[300px]">
                                    {focusedProject ? (
                                        <div className="flex flex-col gap-4 h-full justify-between">
                                            {/* Header details */}
                                            <div className="flex flex-col gap-3">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-blue-500 font-inter">Project Focus</span>
                                                        <h3 className="text-lg font-black text-primary truncate mt-0.5" title={focusedProject.name}>{focusedProject.name}</h3>
                                                        {focusedProject.client && <p className="text-xs text-sec truncate">{focusedProject.client}</p>}
                                                    </div>
                                                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full" style={{ background: `${statusColor(focusedProject.status)}22`, color: statusColor(focusedProject.status) }}>{statusMeta(focusedProject.status).label}</span>
                                                </div>

                                                {/* Progress Tracker */}
                                                {!focusedProject.monthly && focusedProject.priceAmount > 0 && (() => {
                                                    const received = projectReceived(focusedProject, data.income, data.config.rates);
                                                    // Measure against price + installment surcharge, NOT the raw price - otherwise
                                                    // "% paid" overstates and contradicts the "left" figure right next to it
                                                    // (which already uses the true total via projectBalance).
                                                    const owed = projectContractTotal(focusedProject);
                                                    const pct = Math.min(100, Math.round((received / owed) * 100));
                                                    const onPlan = hasInstallments(focusedProject);
                                                    const months = focusedProject.installmentMonths || 0;
                                                    const perMonth = installmentMonthlyAmount(focusedProject);
                                                    // Shared with the receipt builder so the two never disagree (it also
                                                    // carries the rounding tolerance a bare floor() got wrong).
                                                    const paidCount = installmentsPaidCount(focusedProject, data.income, data.config.rates);
                                                    return (
                                                        <div className="flex flex-col gap-2 p-3.5 rounded-2xl bg-black/[0.02] dark:bg-white/[0.02] border border-black/5 dark:border-white/5">
                                                            <div className="flex items-center justify-between text-xs font-bold text-sec">
                                                                <span>Payment progress</span>
                                                                <span className="tnum text-emerald-500">{pct}% paid</span>
                                                            </div>
                                                            <div className="w-full h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden relative">
                                                                <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.4, ease: "easeOut" }} className="h-full bg-emerald-500 rounded-full" />
                                                                {/* On a plan, notch the bar into one segment per installment, so you can
                                                                    read "how many months are covered" straight off the bar. */}
                                                                {onPlan && Array.from({ length: months - 1 }, (_, i) => (
                                                                    <div
                                                                        key={i}
                                                                        className="absolute top-0 bottom-0 w-px bg-white/70 dark:bg-black/50"
                                                                        style={{ left: `${((i + 1) / months) * 100}%` }}
                                                                    />
                                                                ))}
                                                            </div>
                                                            {onPlan && (
                                                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                                                    <span className="inline-flex items-center gap-1.5 font-bold text-blue-500">
                                                                        <CalendarClock size={13} className="shrink-0" />
                                                                        <span className="tnum">{months} installments x {formatMoney(perMonth, focusedProject.priceCurrency)}/mo</span>
                                                                    </span>
                                                                    <span className="font-semibold text-sec tnum">{paidCount} of {months} paid</span>
                                                                </div>
                                                            )}
                                                            <div className="flex flex-wrap items-center justify-between text-[11px] text-sec gap-2 mt-0.5">
                                                                <span className="font-semibold text-emerald-500 tnum">{formatMoney(received, focusedProject.priceCurrency)} received</span>
                                                                <span className="font-semibold text-amber-500 tnum">{formatMoney(projectBalance(focusedProject, data.income, data.config.rates), focusedProject.priceCurrency)} left</span>
                                                            </div>
                                                        </div>
                                                    );
                                                })()}

                                                {/* Monthly retainer: rate + next due date */}
                                                {focusedProject.monthly && (
                                                    <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-emerald-500/[0.04] border border-emerald-500/15">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <Repeat size={15} className="text-emerald-500 shrink-0" />
                                                            <div className="min-w-0">
                                                                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">Monthly retainer</div>
                                                                <div className="text-xs text-sec truncate">{focusedProject.priceAmount ? `${formatMoney(focusedProject.priceAmount, focusedProject.priceCurrency)}/mo` : 'No rate set'}</div>
                                                            </div>
                                                        </div>
                                                        <div className="text-right shrink-0">
                                                            <div className="text-[10px] font-bold uppercase tracking-wider text-sec">Next payment</div>
                                                            <div className="text-xs font-bold text-primary tnum">
                                                                {(() => { const np = projectNextPaymentDate(focusedProject, data.income); return np ? new Date(`${np}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Log a payment'; })()}
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Sub-Ledger: Linked Transactions */}
                                                <div className="flex flex-col gap-2">
                                                    <span className="text-[10px] font-bold uppercase tracking-wider text-sec font-inter">Linked ledger</span>
                                                    <div className="max-h-[140px] overflow-y-auto pr-1 flex flex-col gap-1.5 custom-scrollbar min-h-[60px]">
                                                        {(() => {
                                                            const linkedInc = data.income.filter(i => i.projectId === focusedProject.id);
                                                            const linkedExp = data.expenses.filter(e => e.projectId === focusedProject.id);
                                                            if (linkedInc.length === 0 && linkedExp.length === 0) {
                                                                return <div className="text-[11px] text-sec italic text-center py-4 bg-black/[0.01] dark:bg-white/[0.01] rounded-xl border border-dashed border-black/5 dark:border-white/5">No payments or expenses linked.</div>;
                                                            }
                                                            return (
                                                                <>
                                                                    {linkedInc.map(i => (
                                                                        <div key={`li-${i.id}`} onClick={() => setModal({ mode: 'income', income: i })} role="button" tabIndex={0} title="Edit this payment"
                                                                            className="group flex items-center justify-between gap-2 p-2 rounded-xl bg-emerald-500/[0.03] dark:bg-emerald-500/[0.05] border border-emerald-500/10 text-xs cursor-pointer hover:border-emerald-500/40 hover:bg-emerald-500/[0.08] transition-colors">
                                                                            <span className="text-sec truncate max-w-[120px] flex items-center gap-1.5">{i.note || 'Payment'}<Pencil size={11} className="text-sec opacity-0 group-hover:opacity-70 transition-opacity shrink-0" /></span>
                                                                            <span className="font-bold text-emerald-500 tnum">+{formatMoney(i.amount, i.currency)}</span>
                                                                        </div>
                                                                    ))}
                                                                    {linkedExp.map(e => (
                                                                        <div key={`le-${e.id}`} onClick={() => setModal({ mode: 'expense', expense: e })} role="button" tabIndex={0} title="Edit this expense"
                                                                            className="group flex items-center justify-between gap-2 p-2 rounded-xl bg-rose-500/[0.03] dark:bg-rose-500/[0.05] border border-rose-500/10 text-xs cursor-pointer hover:border-rose-500/40 hover:bg-rose-500/[0.08] transition-colors">
                                                                            <span className="text-sec truncate max-w-[120px] flex items-center gap-1.5">{e.label}<Pencil size={11} className="text-sec opacity-0 group-hover:opacity-70 transition-opacity shrink-0" /></span>
                                                                            <span className="font-bold text-rose-500 tnum">-{formatMoney(e.amount, e.currency)}</span>
                                                                        </div>
                                                                    ))}
                                                                </>
                                                            );
                                                        })()}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Quick Actions Panel */}
                                            <div className="flex flex-col gap-2 mt-auto pt-4 border-t border-[var(--section-border)]">
                                                <div className="grid grid-cols-2 gap-2">
                                                    <button onClick={() => setModal({ mode: 'income', income: { projectId: focusedProject.id, date: localDayKey(Date.now()), amount: 0, currency: focusedProject.priceCurrency, createdAt: Date.now(), id: '' } })} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold text-emerald-600 dark:text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/15 transition-all"><Plus size={14} /> Log income</button>
                                                    <button onClick={() => setModal({ mode: 'expense', expense: { projectId: focusedProject.id, date: localDayKey(Date.now()), amount: 0, currency: focusedProject.priceCurrency, createdAt: Date.now(), id: '', label: '' } })} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold text-rose-500 bg-rose-500/10 hover:bg-rose-500/15 transition-all"><Plus size={14} /> Log expense</button>
                                                </div>
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sec"><CheckCircle2 size={12} /> Status</div>
                                                    <Select
                                                        value={focusedProject.status}
                                                        options={PROJECT_STATUSES.map(m => ({ value: m.id, label: m.label, hint: m.hint }))}
                                                        onChange={(v) => setProjectStatus(focusedProject, v as ProjectStatus)}
                                                        isDark={isDark}
                                                        searchable={false}
                                                        aria-label="Project status"
                                                    />
                                                    {/* The date whichever status stamped, editable in place - the work
                                                        rarely ended on the day someone got round to marking it. */}
                                                    {isFinished(focusedProject) && (
                                                        <div className="flex flex-col gap-1 mt-0.5">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider text-sec">Ended</span>
                                                            <DatePicker value={focusedProject.endDate || ''} onChange={(d) => setProjectDate(focusedProject, 'endDate', d)} isDark={isDark} placeholder="Not ended" />
                                                        </div>
                                                    )}
                                                    {focusedProject.status === 'paused' && (
                                                        <div className="flex flex-col gap-1 mt-0.5">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider text-sec">Paused since</span>
                                                            <DatePicker value={focusedProject.pausedAt || ''} onChange={(d) => setProjectDate(focusedProject, 'pausedAt', d)} isDark={isDark} placeholder="Today" />
                                                        </div>
                                                    )}
                                                    {focusedProject.status === 'closed' && focusedProject.closedReason && (
                                                        <p className="text-[11px] text-sec m-0">{focusedProject.closedReason}</p>
                                                    )}
                                                </div>
                                                <button onClick={() => setReceiptFor(focusedProject.id)} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold text-primary bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.11] transition-all"><Receipt size={14} /> Receipt</button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="h-full flex items-center justify-center text-center text-sec text-xs italic">Select an active project card to view detail actions.</div>
                                    )}
                                </div>
                            </div>

                            {/* Completed Projects Archive Section */}
                            <div className="glass-panel p-5 flex flex-col gap-3">
                                <button onClick={() => setArchiveOpen(!archiveOpen)} className="flex items-center justify-between w-full border-none bg-transparent p-0 cursor-pointer text-sec hover:text-primary transition-colors">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle2 size={16} className="text-emerald-500" />
                                        <span className="text-sm font-bold text-primary">Completed projects archive</span>
                                        <span className="text-[11px] font-bold tnum px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500">{completedProjects.length}</span>
                                    </div>
                                    <motion.div animate={{ rotate: archiveOpen ? -90 : 0 }} transition={{ duration: 0.2 }}><ChevronLeft size={16} /></motion.div>
                                </button>
                                
                                <AnimatePresence initial={false}>
                                    {archiveOpen && (
                                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: "easeInOut" }} className="overflow-hidden">
                                            {completedProjects.length === 0 ? (
                                                <div className="text-xs text-sec italic py-6 text-center">No completed projects archived yet.</div>
                                            ) : (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 pt-3">
                                                    {completedProjects.map(p => {
                                                        const received = projectReceived(p, data.income, data.config.rates);
                                                        return (
                                                            <div key={p.id} onClick={() => setFocusedProjectId(p.id)} 
                                                                className={`p-4 rounded-2xl border flex flex-col gap-2 relative shadow-sm hover:shadow-md transition-[border-color,box-shadow,background-color] duration-200 cursor-pointer backdrop-blur-sm
                                                                    ${focusedProject?.id === p.id 
                                                                        ? 'bg-white border-blue-500/30 ring-1 ring-blue-500/30 dark:bg-[#1c1c24]' 
                                                                        : 'bg-slate-50 dark:bg-[#13131a] border-slate-200/80 dark:border-white/5'}`}
                                                            >
                                                                <div className="absolute top-0 left-4 right-4 h-0.5 rounded-full bg-emerald-500" />
                                                                <div className="min-w-0 pr-10">
                                                                    <h4 className="text-sm font-bold text-primary truncate" title={p.name}>{p.name}</h4>
                                                                    {p.client && <p className="text-[11px] text-sec truncate">{p.client}</p>}
                                                                </div>
                                                                <div className="absolute top-4 right-4 flex gap-1">
                                                                    <button onClick={(e) => { e.stopPropagation(); setModal({ mode: 'project', project: p }); }} className="p-1 rounded-lg text-sec hover:text-primary hover:bg-black/5 dark:hover:bg-white/10 transition-colors"><Pencil size={12} /></button>
                                                                </div>
                                                                <div className="flex items-center justify-between text-xs border-t border-black/[0.03] dark:border-white/[0.03] pt-2 mt-1 gap-2 flex-wrap">
                                                                    <span className="font-bold text-primary tnum">{p.priceAmount ? formatMoney(p.priceAmount, p.priceCurrency) : '-'}</span>
                                                                    {received > 0 && <span className="text-[10px] text-emerald-500 font-semibold tnum">paid</span>}
                                                                </div>
                                                                {/* This list holds both endings, so it says which one this was. */}
                                                                <div className="text-[10px] text-sec flex items-center gap-1 mt-1"><Clock size={11} /><span>{statusMeta(p.status).label} {p.endDate || '-'}</span></div>
                                                                <button onClick={(e) => { e.stopPropagation(); setProjectStatus(p, 'active'); }} className="mt-2 py-1.5 rounded-lg text-[10px] font-bold bg-blue-500/10 text-blue-500 hover:bg-blue-500/15 transition-all w-fit px-3">Reopen</button>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>
                        </div>
    );
}
