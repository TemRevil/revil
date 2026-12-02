import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Lightbulb } from 'lucide-react';
import { TreasuryChart } from './TreasuryChart';
import { INSIGHT_PREVIEW } from './useTreasury';
import type { TreasuryView } from './treasuryView';

export default function TreasuryOverview({ s }: { s: TreasuryView }) {
    const {
        isDark,
        insightsOpen,
        setInsightsOpen,
        chartFilter,
        setChartFilter,
        insights,
        insightsToAct,
        cur,
        chartData,
        renderInsight,
        kpiCards,
    } = s;
    return (
                        <>
                            {kpiCards}
                            {/* Suggestions. lib/treasury.ts decides WHAT is worth saying;
                                this decides how much of it you see at once - loudest first,
                                two across, and everything past the first four folded away.
                                The old panel was one column of equally-weighted rows that ran
                                the length of the screen before the chart got a look in. */}
                            <div className="glass-panel p-4 sm:p-5">
                                <div className="flex items-center justify-between gap-3 mb-3.5">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-amber-400/15 text-amber-500"><Lightbulb size={15} /></span>
                                        <span className="text-sm font-bold text-primary">Suggestions</span>
                                        <span className="text-xs text-sec truncate hidden sm:inline">
                                            {insightsToAct ? `${insightsToAct} waiting on a decision` : 'Nothing is waiting on you'}
                                        </span>
                                    </div>
                                    <span className={`text-[11px] font-bold tnum px-2 py-0.5 rounded-full shrink-0 ${insightsToAct ? 'bg-amber-500/15 text-amber-500' : 'bg-black/[0.05] dark:bg-white/[0.07] text-sec'}`}>{insights.length}</span>
                                </div>
                                <div className="grid gap-1.5 sm:grid-cols-2">
                                    {insights.slice(0, INSIGHT_PREVIEW).map(renderInsight)}
                                </div>
                                <AnimatePresence initial={false}>
                                    {insightsOpen && (
                                        <motion.div key="more" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                                            transition={{ duration: 0.28, ease: 'easeInOut' }} className="overflow-hidden">
                                            <div className="grid gap-1.5 sm:grid-cols-2 pt-1.5">
                                                {insights.slice(INSIGHT_PREVIEW).map(renderInsight)}
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                                {insights.length > INSIGHT_PREVIEW && (
                                    <button onClick={() => setInsightsOpen(o => !o)}
                                        className="mt-4 w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border-none bg-transparent cursor-pointer text-xs font-bold text-sec hover:text-primary hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors">
                                        {insightsOpen ? 'Show less' : `${insights.length - INSIGHT_PREVIEW} more`}
                                        <ChevronDown size={14} className={`transition-transform duration-200 ${insightsOpen ? 'rotate-180' : ''}`} />
                                    </button>
                                )}
                            </div>
                            {chartData.length === 0 ? (
                                <div className="glass-panel p-8 text-center text-sec text-sm">No dated activity yet - add a project payment or an expense and the graph fills in from that day.</div>
                            ) : (
                                <TreasuryChart data={chartData} filter={chartFilter} setFilter={setChartFilter} isDark={isDark} cur={cur} />
                            )}
                        </>
    );
}
