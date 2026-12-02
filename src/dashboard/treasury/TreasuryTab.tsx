import { AnimatePresence, motion } from 'motion/react';
import { Sparkles } from 'lucide-react';
import MTreasuryEntry from './TreasuryEntry';
import MReceipt from './Receipt';
import MAccount from './Account';
import SaveBar from '../SaveBar';
import Alert from '../../ui/Alert';
import { EASE } from '../motion';
import TreasuryOverview from './TreasuryOverview';
import TreasuryProjects from './TreasuryProjects';
import TreasuryMoney from './TreasuryMoney';
import TreasuryAccounts from './TreasuryAccounts';
import TreasuryReceipts from './TreasuryReceipts';
import TreasurySettings from './TreasurySettings';
import { useTreasury } from './useTreasury';
import { treasuryView } from './treasuryView';

const DTreasury = () => {
    const state = useTreasury();
    const {
        loading,
        settingsLoaded,
    } = state;
    if (loading || !settingsLoaded) {
        return <div className="w-full h-full flex items-center justify-center text-sec"><Sparkles className="animate-pulse mr-2" size={20} /> Loading treasury…</div>;
    }

    const s = treasuryView(state);
    const {
        isDark,
        data,
        tab,
        setTab,
        modal,
        setModal,
        receiptFor,
        setReceiptFor,
        accountModal,
        setAccountModal,
        alert,
        hideAlert,
        settingsDirty,
        isExtraSmall,
        showToast,
        saveProject,
        deleteProject,
        saveExpense,
        deleteExpense,
        saveIncome,
        deleteIncome,
        saveAccount,
        deleteAccount,
        saveSettings,
        discardSettings,
        TABS,
    } = s;
    return (
        <div className="h-[85vh] flex flex-col gap-5 relative">
            {/* Navbar */}
            <div className="glass-surface p-1.5 rounded-xl flex gap-2 overflow-x-auto shrink-0">
                {TABS.map(t => {
                    const Icon = t.icon;
                    const active = tab === t.id;
                    return (
                        <button key={t.id} onClick={() => setTab(t.id)}
                            className={`flex items-center gap-2 px-5 py-3 rounded-lg border-none cursor-pointer font-sans font-semibold text-sm whitespace-nowrap transition-all
                                ${active ? 'bg-blue-500/15 text-blue-500' : 'bg-transparent text-gray-500 hover:bg-blue-500/10 hover:text-blue-500 dark:text-gray-400 dark:hover:text-blue-400'}`}>
                            <Icon size={18} />
                            <span className={isExtraSmall ? 'hidden' : ''}>{t.label}</span>
                        </button>
                    );
                })}
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1 pb-6">
                {/* Plays on a tab switch only: the dashboard already fades this whole page in
                    once when it opens, and a second entrance on mount read as a stutter. */}
                <AnimatePresence mode="wait" initial={false}>
                <motion.div key={tab} className="flex flex-col gap-5"
                    initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, ease: EASE.outQuint }}>

                    {tab === 'overview' && <TreasuryOverview s={s} />}

                    {tab === 'projects' && <TreasuryProjects s={s} />}

                    {tab === 'money' && <TreasuryMoney s={s} />}

                    {tab === 'accounts' && <TreasuryAccounts s={s} />}

                    {tab === 'receipts' && <TreasuryReceipts s={s} />}

                    {tab === 'settings' && <TreasurySettings s={s} />}
                </motion.div>
                </AnimatePresence>
            </div>

            {/* Staged-settings bar (shared component) */}
            <SaveBar show={tab === 'settings' && settingsDirty} onApply={saveSettings} onCancel={discardSettings} isDark={isDark} />

            {/* Alerts (shared app component) */}
            {alert?.show && <Alert type={alert.type} message={alert.message} onClose={hideAlert} duration={alert.duration} />}

            <AnimatePresence>
                {modal && (
                    <MTreasuryEntry
                        // Remount per record. Every field in the form (price, the installment
                        // sliders, ...) is seeded ONCE from `project` via useState initialisers
                        // and never re-synced, so reusing the instance for a different record
                        // would silently show the previous one's values. The key forces a fresh
                        // mount, so the sliders always read the record you actually opened.
                        key={modal.project?.id ?? modal.expense?.id ?? modal.income?.id ?? modal.mode}
                        mode={modal.mode}
                        config={data.config}
                        project={modal.project}
                        expense={modal.expense}
                        income={modal.income}
                        projects={data.projects}
                        accounts={data.accounts}
                        expenseList={data.expenses}
                        incomeList={data.income}
                        rates={data.config.rates}
                        nextOrder={data.projects.length}
                        onSaveProject={saveProject}
                        onSaveExpense={saveExpense}
                        onSaveIncome={saveIncome}
                        onDelete={modal.project ? () => deleteProject(modal.project!.id) : modal.expense ? () => deleteExpense(modal.expense!.id) : modal.income ? () => deleteIncome(modal.income!.id) : undefined}
                        onClose={() => setModal(null)}
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {accountModal && (
                    <MAccount
                        config={data.config}
                        account={accountModal.account}
                        nextOrder={data.accounts.length}
                        onSave={saveAccount}
                        onDelete={accountModal.account ? () => deleteAccount(accountModal.account!.id) : undefined}
                        onClose={() => setAccountModal(null)}
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {receiptFor && (
                    <MReceipt
                        projects={data.projects}
                        income={data.income}
                        rates={data.config.rates}
                        displayCurrency={data.config.displayCurrency}
                        initialProjectId={receiptFor}
                        isDark={isDark}
                        onClose={() => setReceiptFor(null)}
                        onToast={showToast}
                    />
                )}
            </AnimatePresence>
        </div>
    );
};

export default DTreasury;
