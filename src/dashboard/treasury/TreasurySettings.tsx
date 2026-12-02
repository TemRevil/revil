import { Download, RefreshCcw } from 'lucide-react';
import { CURRENCIES, CURRENCY_SYMBOL } from '../../lib/treasury';
import type { TreasuryView } from './treasuryView';

export default function TreasurySettings({ s }: { s: TreasuryView }) {
    const {
        isDark,
        ratesLoading,
        draft,
        stageConfig,
        refreshRates,
        exportHtml,
    } = s;
    return (
                        <>
                            <div className="glass-panel p-5 flex flex-col gap-5">
                                <h3 className="heading-sm m-0">Currency</h3>
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs font-semibold text-sec uppercase tracking-wider">Show totals in</label>
                                    <div className={`flex rounded-xl border ${isDark ? 'border-white/10 bg-white/5' : 'border-black/10 bg-black/[0.03]'} p-1 gap-1 w-fit`}>
                                        {CURRENCIES.map(c => (
                                            <button key={c} onClick={() => stageConfig({ displayCurrency: c })} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${draft.displayCurrency === c ? 'bg-blue-500 text-white shadow' : 'text-sec hover:text-primary'}`}>{CURRENCY_SYMBOL[c]} {c}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs font-semibold text-sec uppercase tracking-wider">Default for new entries</label>
                                    <p className="text-xs text-sec -mt-1">Used when you don't name a currency - e.g. "add 100" vs "add 100$". New projects & expenses are added in this currency.</p>
                                    <div className={`flex rounded-xl border ${isDark ? 'border-white/10 bg-white/5' : 'border-black/10 bg-black/[0.03]'} p-1 gap-1 w-fit`}>
                                        {CURRENCIES.map(c => (
                                            <button key={c} onClick={() => stageConfig({ defaultCurrency: c })} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${draft.defaultCurrency === c ? 'bg-emerald-500 text-white shadow' : 'text-sec hover:text-primary'}`}>{c}</button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div className="glass-panel p-5 flex flex-col gap-4">
                                <div className="flex items-start justify-between gap-3 flex-wrap">
                                    <div>
                                        <h3 className="heading-sm m-0">Exchange rates</h3>
                                        <p className="text-xs text-sec mt-1">
                                            Live mid-market rates (units per $1), pulled from the internet.
                                            {draft.ratesUpdatedAt ? ` Updated ${new Date(draft.ratesUpdatedAt).toLocaleString()}.` : ' Not fetched yet.'}
                                        </p>
                                    </div>
                                    <button onClick={() => refreshRates(false)} disabled={ratesLoading} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-blue-500 border border-blue-500/20 bg-blue-500/5 hover:bg-blue-500/10 transition-all disabled:opacity-50">
                                        <RefreshCcw size={15} className={ratesLoading ? 'animate-spin' : ''} /> {ratesLoading ? 'Updating…' : 'Update now'}
                                    </button>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {CURRENCIES.map(c => (
                                        <div key={c} className="glass-surface p-4 flex flex-col gap-1">
                                            <span className="text-xs font-semibold text-sec uppercase tracking-wider">{CURRENCY_SYMBOL[c]} {c} per $1</span>
                                            <span className="text-2xl font-extrabold text-primary tnum">{c === 'USD' ? '1.00' : (draft.rates[c] || 0).toLocaleString(undefined, { maximumFractionDigits: 4 })}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="glass-panel p-5 flex items-center justify-between gap-4 flex-wrap">
                                <div>
                                    <h3 className="heading-sm m-0">Export</h3>
                                    <p className="text-xs text-sec mt-1">Download a styled, self-contained HTML report of all projects & spendings.</p>
                                </div>
                                <button onClick={exportHtml} className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-blue-500 hover:bg-blue-600 shadow-lg shadow-blue-500/20 transition-all active:scale-95"><Download size={16} /> Export report</button>
                            </div>
                        </>
    );
}
