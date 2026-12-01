import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, type QuerySnapshot, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertTriangle, Briefcase, CalendarClock, Clock, Gauge, Hourglass, Landmark, LayoutDashboard, Lightbulb, Mail, PauseCircle, Percent, Receipt, RefreshCcw, Repeat, Rocket, SlidersHorizontal, Tag, TrendingDown, TrendingUp, Unlink, Users, Wallet, XCircle } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { deleteObject, getStorage, listAll, ref } from 'firebase/storage';
import app, { db } from '../../lib/firebase';
import { appAuth } from '../../lib/appAuth';
import { accountOptions, accountsTotal, buildDailySeries, computeTotals, DEFAULT_CONFIG, fetchLiveRates, isFinished, isOngoing, normalizeProject, ProjectStatus, statusMeta, TreasuryAccount, TreasuryData, TreasuryExpense, TreasuryIncome, TreasuryProject, TreasuryReceipt } from '../../lib/treasury';
import { actionableCount, buildInsights, type InsightIcon, type InsightTone } from '../../lib/treasuryInsights';
import { buildHtmlReport } from '../../lib/treasuryReport';
import { AlertType } from '../../ui/Alert';
import useSafeAlert from '../../hooks/useSafeAlert';
import useTheme from '../../hooks/useTheme';
import useMediaQuery from '../../hooks/useMediaQuery';
import { XS_QUERY } from '../breakpoints';
import { entryDoc, orderUpdates, planIncomeSave } from './writes';
import { COLLECTIONS } from '../../lib/collections';
import { ChartFilter, ChartPoint } from './TreasuryChart';

// Lazy Dashboard chunk - keeps firebase/storage out of the eager bundle.
export const storage = getStorage(app);

// Treasury is admin-only: one document per project, payment, expense, account and
// sent receipt (lib/collections), plus Treasury/settings for currency + FX. The
// homepage's public name/status list (Settings/HandledProjects) is kept by a backend
// trigger on TreasuryProjects, not written from here.
export const PROJECTS = collection(db, COLLECTIONS.treasuryProjects);
export const SPENDINGS = collection(db, COLLECTIONS.treasurySpendings);
export const INCOME = collection(db, COLLECTIONS.treasuryIncome);
export const ACCOUNTS = collection(db, COLLECTIONS.treasuryAccounts);
export const RECEIPTS = collection(db, COLLECTIONS.treasuryReceipts);
export const SETTINGS_DOC = doc(db, 'Treasury', 'settings');

/** A collection snapshot as rows, each with its document id. */
export const rowsOf = <T,>(snap: QuerySnapshot) => snap.docs.map(d => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T);

/** Local 'YYYY-MM-DD' day key for a ms-epoch timestamp (receipts store sentAt in ms). */
export const localDayKey = (ms: number): string => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export type Tab = 'overview' | 'projects' | 'money' | 'accounts' | 'receipts' | 'settings';

// Per-insight Lucide icon + severity colour. The icon and the eyebrow carry the
// meaning on their own, so colour is never the only thing saying "this is bad".
export const INSIGHT_ICONS: Record<InsightIcon, typeof Wallet> = {
    overdue: AlertTriangle, outstanding: Clock, invoice: Receipt, installment: CalendarClock,
    paused: PauseCircle, closed: XCircle, live: Rocket, pending: Hourglass, running: Hourglass,
    ratio: Percent, profit: TrendingUp, loss: TrendingDown, runway: Gauge, account: Landmark,
    noprice: Tag, recurring: Repeat, client: Users, unlinked: Unlink, email: Mail,
    rates: RefreshCcw, empty: Lightbulb,
};
export const TONE_COLOR: Record<InsightTone, string> = { urgent: '#f43f5e', warn: '#f59e0b', good: '#22c55e', info: '#3b82f6' };
// How many suggestions show before the rest fold away - two rows of the two-column
// grid. Enough to act on, short enough that the chart stays on screen.
export const INSIGHT_PREVIEW = 4;

export function useTreasury() {
    const isDark = useTheme();
    const [loading, setLoading] = useState(true);
    const [settingsLoaded, setSettingsLoaded] = useState(false);
    const [data, setData] = useState<TreasuryData>({ config: { ...DEFAULT_CONFIG }, projects: [], expenses: [], income: [], accounts: [], receipts: [] });
    const [focusedProjectId, setFocusedProjectId] = useState<string | null>(null);
    const [archiveOpen, setArchiveOpen] = useState(false);
    const [insightsOpen, setInsightsOpen] = useState(false);
    const [tab, setTab] = useState<Tab>('overview');
    const [chartFilter, setChartFilter] = useState<ChartFilter>('daily');
    const [moneyView, setMoneyView] = useState<'all' | 'day'>('all');
    const [moneyType, setMoneyType] = useState<'all' | 'income' | 'expense' | 'unlinked'>('all');
    // Account filter: 'all' = every account, or a specific account id.
    const [moneyAccount, setMoneyAccount] = useState<string>('all');
    const [selectedDay, setSelectedDay] = useState(''); // '' = no day filter
    const [modal, setModal] = useState<{ mode: 'project' | 'expense' | 'income'; project?: TreasuryProject | null; expense?: TreasuryExpense | null; income?: TreasuryIncome | null } | null>(null);
    // Which project the receipt builder opened from (more can be added inside it). Null = closed.
    const [receiptFor, setReceiptFor] = useState<string | null>(null);
    // Receipts-tab filters (mirror the Money tab): by customer, flat vs grouped-by-day, and a day jump.
    const [receiptCustomer, setReceiptCustomer] = useState<string>('all');
    const [receiptView, setReceiptView] = useState<'all' | 'day'>('all');
    const [receiptDay, setReceiptDay] = useState('');
    const [accountModal, setAccountModal] = useState<{ account: TreasuryAccount | null } | null>(null);
    const [ratesLoading, setRatesLoading] = useState(false);
    const ratesChecked = useRef(false);
    const { alert, showAlert, hideAlert } = useSafeAlert();

    // Settings are STAGED in a draft and committed via Save / Discard (like
    // SettingsTab) - currency choices + FX rates don't persist until you save.
    const [draft, setDraft] = useState<TreasuryData['config']>({ ...DEFAULT_CONFIG });
    const [settingsDirty, setSettingsDirty] = useState(false);

    const isExtraSmall = useMediaQuery(XS_QUERY);

    useEffect(() => {
        // Treasury docs are admin-only - attach the listeners ONLY once a user is
        // signed in, so we never fire an unauthenticated read (which Firestore
        // rejects with permission-denied). onAuthStateChanged also re-attaches if
        // the session restores after this mounts (e.g. dashboard kept on refresh).
        let unsubs: Array<() => void> = [];
        const detach = () => { unsubs.forEach(u => u()); unsubs = []; };
        // Caught error handler → never an "uncaught snapshot listener" console error.
        const onErr = (e: { code?: string }) => { if (e?.code !== 'permission-denied') console.warn('[Treasury] listener error', e); setLoading(false); };

        const attach = () => {
            unsubs.push(onSnapshot(PROJECTS, snap => {
                const projects = snap.docs
                    .map((d, i) => normalizeProject(d.id, d.data(), i))
                    .sort((a, b) => a.order - b.order);
                setData(prev => ({ ...prev, projects }));
                setLoading(false);
            }, onErr));
            unsubs.push(onSnapshot(SPENDINGS, snap => {
                const expenses = rowsOf<TreasuryExpense>(snap)
                    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
                setData(prev => ({ ...prev, expenses }));
            }, onErr));
            unsubs.push(onSnapshot(INCOME, snap => {
                const income = rowsOf<TreasuryIncome>(snap)
                    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
                setData(prev => ({ ...prev, income }));
            }, onErr));
            unsubs.push(onSnapshot(ACCOUNTS, snap => {
                const accounts = rowsOf<TreasuryAccount>(snap)
                    .map((a, i) => ({ ...a, order: a.order ?? i }))
                    .sort((a, b) => a.order - b.order);
                setData(prev => ({ ...prev, accounts }));
            }, onErr));
            unsubs.push(onSnapshot(RECEIPTS, snap => {
                const receipts = rowsOf<TreasuryReceipt>(snap)
                    .sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0)); // newest first
                setData(prev => ({ ...prev, receipts }));
            }, onErr));
            unsubs.push(onSnapshot(SETTINGS_DOC, snap => {
                const c = (snap.exists() ? snap.data() : {}) as Partial<TreasuryData['config']>;
                const config: TreasuryData['config'] = {
                    defaultCurrency: c.defaultCurrency ?? DEFAULT_CONFIG.defaultCurrency,
                    displayCurrency: c.displayCurrency ?? DEFAULT_CONFIG.displayCurrency,
                    rates: { ...DEFAULT_CONFIG.rates, ...(c.rates || {}) },
                    ratesUpdatedAt: c.ratesUpdatedAt,
                };
                setData(prev => ({ ...prev, config }));
                setSettingsLoaded(true);
            }, e => { onErr(e); setSettingsLoaded(true); }));
        };

        const offAuth = onAuthStateChanged(appAuth(), user => {
            detach();
            if (user) attach(); else { setLoading(false); setSettingsLoaded(true); }
        });
        return () => { offAuth(); detach(); };
    }, []);

    const showToast = useCallback((text: string, tone: 'good' | 'warn' | 'info') => {
        const type: AlertType = tone === 'good' ? 'success' : tone === 'warn' ? 'warning' : 'info';
        showAlert({ type, message: text });
    }, [showAlert]);

    // Every entry is its own document (see treasury/writes.ts): a save replaces that one
    // document whole and a delete removes it, so no other row is ever rewritten. The
    // listeners above get Firestore's local echo straight away, so the screen updates
    // without a hand-kept copy.
    const failed = useCallback((what: string) => (err: unknown) => {
        console.warn(`[Treasury] ${what} save failed`, err);
        showToast('Save failed - check connection', 'warn');
    }, [showToast]);
    const putRow = useCallback((col: typeof PROJECTS, entry: { id: string }, what: string) => {
        const { id, data: row } = entryDoc(entry);
        setDoc(doc(col, id), row).catch(failed(what));
    }, [failed]);
    const removeRow = useCallback((col: typeof PROJECTS, id: string, what: string) => {
        deleteDoc(doc(col, id)).catch(failed(what));
    }, [failed]);

    const writeConfig = useCallback((config: TreasuryData['config']) => {
        setData(prev => ({ ...prev, config }));
        return setDoc(SETTINGS_DOC, { ...config, lastWrite: serverTimestamp() }, { merge: true });
    }, []);

    // Always-current snapshot of the committed config, so the async silent rate
    // refresh never writes against a stale closure (which used to clobber the
    // saved currency back to USD when it fired before the settings doc loaded).
    const configRef = useRef(data.config);
    useEffect(() => { configRef.current = data.config; }, [data.config]);

    const saveProject = (p: TreasuryProject) => putRow(PROJECTS, p, 'project');
    const deleteProject = (id: string) => removeRow(PROJECTS, id, 'project');
    const saveExpense = (e: TreasuryExpense) => putRow(SPENDINGS, e, 'spending');
    // Best-effort: drop any uploaded receipt images for an entry when it's deleted.
    const purgeAttachments = (id: string) => {
        listAll(ref(storage, `treasury/${id}`))
            .then(res => Promise.all(res.items.map(it => deleteObject(it).catch(() => { }))))
            .catch(() => { /* nothing to clean / offline */ });
    };

    const deleteExpense = (id: string) => { purgeAttachments(id); removeRow(SPENDINGS, id, 'spending'); };

    // A newly-logged monthly retainer payment advances that project's schedule to the
    // next due date (even if the money arrived early or late). The payment and the
    // advance commit in one transaction against the project as stored, so neither can
    // land without the other.
    const saveIncome = (i: TreasuryIncome) => {
        const isNew = !data.income.some(x => x.id === i.id);
        const advances = isNew && i.monthlyPayment && i.projectId && data.projects.find(p => p.id === i.projectId)?.monthly;
        if (!advances) {
            putRow(INCOME, i, 'income');
            return;
        }
        runTransaction(db, async tx => {
            const projectRef = doc(PROJECTS, i.projectId!);
            const snap = await tx.get(projectRef);
            const stored = snap.exists() ? snap.data() as Partial<TreasuryProject> : undefined;
            const plan = planIncomeSave(i, true, stored);
            tx.set(doc(INCOME, plan.income.id), plan.income.data);
            if (plan.project) tx.update(projectRef, plan.project.data);
            return { nextDate: plan.nextDate, name: stored?.name };
        }).then(({ nextDate, name }) => {
            if (!nextDate) { showToast('Payment logged', 'good'); return; }
            const pretty = new Date(`${nextDate}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            showToast(`Logged ${name ?? 'the project'}'s monthly payment - next due ${pretty}`, 'good');
        }).catch(err => { console.warn('[Treasury] income save failed', err); showToast('Save failed - check connection', 'warn'); });
    };
    const deleteIncome = (id: string) => { purgeAttachments(id); removeRow(INCOME, id, 'income'); };

    // Add/edit a single account: its entry is replaced whole, so an optional field the
    // edit cleared (notes, archived, excludeFromNetProfit) really goes, and no other
    // account is touched (e.g. an opening-balance edit made via the MCP).
    const saveAccount = (a: TreasuryAccount) => putRow(ACCOUNTS, a, 'account');
    const deleteAccount = (id: string) => removeRow(ACCOUNTS, id, 'account');

    /**
     * Move a project to a status, stamping the date that status is about.
     *
     * Each stamp is written once and then left alone: re-entering a status keeps
     * the original date rather than resetting it, so "paused since March" doesn't
     * silently become today the next time the card is touched. Clearing a stamp is
     * deliberate - leaving 'closed' for live work drops closedAt, because a project
     * that is running again was plainly not closed on that date after all.
     */
    const setProjectStatus = (p: TreasuryProject, status: ProjectStatus) => {
        if (status === p.status) return;
        const today = localDayKey(Date.now());
        const meta = statusMeta(status);
        const next: TreasuryProject = { ...p, status };

        next.endDate = meta.finished ? (p.endDate || today) : null;
        // Cleared on resume, or a project paused in January, resumed in March and
        // paused again today still reports its pause as 8 months old.
        next.pausedAt = status === 'paused' ? (p.pausedAt || today) : null;
        // Closed means the work ended, so closedAt IS the end date - derived, never
        // stamped separately, or completing on one day and closing on another leaves
        // the two disagreeing about when the project finished.
        if (status === 'closed') next.closedAt = next.endDate;
        else { next.closedAt = null; next.closedReason = ''; }

        saveProject(next);
        showToast(`"${p.name}" is now ${meta.label.toLowerCase()}`, meta.finished ? 'good' : 'info');
    };

    /**
     * Correct a date a status stamped. Marking a project Completed or Closed
     * records today, but work is usually marked done days or weeks after it
     * actually ended - so the stamp is editable here rather than final, without
     * having to open the full editor.
     *
     * For a closed project endDate and closedAt are the same day by definition,
     * so editing one moves the other; they can never drift apart.
     */
    const setProjectDate = (p: TreasuryProject, field: 'endDate' | 'pausedAt', date: string) => {
        const next: TreasuryProject = { ...p, [field]: date || null };
        if (field === 'endDate' && p.status === 'closed') next.closedAt = date || null;
        saveProject(next);
    };

    // -- staged settings (Save / Discard) -------------------------------------
    // Keep the draft in sync with the committed config UNLESS the user is editing.
    // Adjusted during render (React's documented pattern) rather than in an effect, so a
    // freshly-synced config never renders one frame behind. `settingsDirty` still guards
    // it, so an in-progress edit is never clobbered by an incoming snapshot.
    const [syncedConfig, setSyncedConfig] = useState(data.config);
    if (syncedConfig !== data.config) {
        setSyncedConfig(data.config);
        if (!settingsDirty) setDraft(data.config);
    }

    const stageConfig = (patch: Partial<TreasuryData['config']>) => { setDraft(d => ({ ...d, ...patch })); setSettingsDirty(true); };
    const saveSettings = async () => {
        try {
            await writeConfig(draft);
            setSettingsDirty(false);
            showToast('Settings saved', 'good');
        } catch (e) {
            console.warn('[Treasury] settings save failed', e);
            showToast("Couldn't save - make sure you're signed in as admin.", 'warn');
        }
    };
    const discardSettings = () => { setDraft(data.config); setSettingsDirty(false); };

    // -- live exchange rates --------------------------------------------------
    const refreshRates = useCallback(async (silent = false) => {
        if (!silent) setRatesLoading(true);
        const r = await fetchLiveRates();
        if (!silent) setRatesLoading(false);
        if (r) {
            if (silent) {
                // Read the latest committed config (NOT a captured closure) so we only
                // touch the rate fields and never overwrite the saved currency.
                writeConfig({ ...configRef.current, rates: r.rates, ratesUpdatedAt: r.updatedAt }).catch(() => { });
            } else {
                setDraft(d => ({ ...d, rates: r.rates, ratesUpdatedAt: r.updatedAt }));
                setSettingsDirty(true);
                showToast('Rates fetched - Save to apply', 'info');
            }
        } else if (!silent) {
            showToast("Couldn't reach FX source - kept current rates", 'warn');
        }
    }, [writeConfig, showToast]);

    // Auto-refresh once per session if rates are missing or older than 6h. MUST wait
    // for the settings doc to load first - otherwise it would compute "age" from the
    // default config and write defaults (USD) over the real saved currency.
    useEffect(() => {
        if (loading || !settingsLoaded || ratesChecked.current) return;
        ratesChecked.current = true;
        const age = Date.now() - (configRef.current.ratesUpdatedAt || 0);
        if (age > 6 * 3600 * 1000) refreshRates(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, settingsLoaded]);

    const handleReorderActive = (newActive: TreasuryProject[]) => {
        const completed = data.projects.filter(isFinished);
        const merged = [...newActive, ...completed].map((p, idx) => ({ ...p, order: idx }));
        setData(d => ({ ...d, projects: merged }));
    };
    // Only the rows whose position changed get a new `order`, checked against each
    // project as stored so one removed elsewhere meanwhile isn't brought back as a stub.
    const persistOrder = () => {
        const ids = data.projects.map(p => p.id);
        runTransaction(db, async tx => {
            const snaps = await Promise.all(ids.map(id => tx.get(doc(PROJECTS, id))));
            const stored: Record<string, { order?: unknown }> = {};
            snaps.forEach(s => { if (s.exists()) stored[s.id] = s.data(); });
            for (const u of orderUpdates(stored, ids)) tx.update(doc(PROJECTS, u.id), { order: u.order });
        }).catch(err => { console.warn('[Treasury] order save failed', err); showToast('Save failed - check connection', 'warn'); });
    };

    const exportHtml = () => {
        const html = buildHtmlReport(data, new Date());
        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `treasury-${localDayKey(Date.now())}.html`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Report downloaded', 'good');
    };

    // -- derived --------------------------------------------------------------
    const totals = useMemo(() => computeTotals(data), [data]);
    const insights = useMemo(() => buildInsights(data), [data]);
    const insightsToAct = useMemo(() => actionableCount(insights), [insights]);
    const cur = data.config.displayCurrency;
    const dailySeries = useMemo(() => buildDailySeries(data), [data]);

    const activeProjects = useMemo(() => data.projects.filter(isOngoing), [data.projects]);
    const completedProjects = useMemo(() => data.projects.filter(isFinished), [data.projects]);

    const liveAccounts = useMemo(() => accountOptions(data.accounts), [data.accounts]);
    const archivedAccounts = useMemo(() => data.accounts.filter(a => a.archived), [data.accounts]);
    const liquidTotal = useMemo(() => accountsTotal(data), [data]);

    const focusedProject = useMemo(() => {
        if (focusedProjectId) {
            const found = data.projects.find(p => p.id === focusedProjectId);
            if (found) return found;
        }
        return activeProjects[0] || null;
    }, [data.projects, focusedProjectId, activeProjects]);

    // Unified money ledger (income + expenses), newest first, for the Money tab.
    const moneyRows = useMemo(() => [
        ...data.income.map(i => ({ t: 'income' as const, date: i.date, raw: i })),
        ...data.expenses.map(e => ({ t: 'expense' as const, date: e.date, raw: e })),
    ].sort((a, b) => (b.date || '').localeCompare(a.date || '')), [data.income, data.expenses]);

    // Apply the income/expense type filter and the account filter together.
    const visibleRows = useMemo(() => {
        let rows = moneyType === 'all'
            ? moneyRows
            // Unlinked is income-only by definition: an expense has no project earnings to miss.
            : moneyType === 'unlinked'
                ? moneyRows.filter(r => r.t === 'income' && !r.raw.projectId)
                : moneyRows.filter(r => r.t === moneyType);
        if (moneyAccount !== 'all') rows = rows.filter(r => r.raw.accountId === moneyAccount);
        return rows;
    }, [moneyRows, moneyType, moneyAccount]);

    // Same rows grouped by day (newest day first) for the "By day" view.
    const moneyByDay = useMemo(() => {
        const map = new Map<string, typeof moneyRows>();
        for (const r of visibleRows) { const k = r.date || '-'; (map.get(k) ?? map.set(k, []).get(k)!).push(r); }
        return Array.from(map.entries());
    }, [visibleRows]);

    // ── Receipts tab data (kept here, before the early return, so the hooks always run) ──
    const receiptCustomers = useMemo(
        () => [...new Set(data.receipts.map(r => r.to).filter(Boolean))],
        [data.receipts],
    );
    const filteredReceipts = useMemo(
        () => (receiptCustomer === 'all' ? data.receipts : data.receipts.filter(r => r.to === receiptCustomer)),
        [data.receipts, receiptCustomer],
    );
    const receiptDayRows = useMemo(
        () => (receiptDay ? filteredReceipts.filter(r => localDayKey(r.sentAt) === receiptDay) : []),
        [filteredReceipts, receiptDay],
    );
    const receiptsByDay = useMemo(() => {
        const map = new Map<string, TreasuryReceipt[]>();
        for (const r of filteredReceipts) { const k = localDayKey(r.sentAt); (map.get(k) ?? map.set(k, []).get(k)!).push(r); }
        return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0])); // newest day first
    }, [filteredReceipts]);

    // Aggregate the continuous daily series for the active filter (D-Views style).
    const chartData = useMemo<ChartPoint[]>(() => {
        if (!dailySeries.length) return [];
        if (chartFilter === 'daily') {
            return dailySeries.map(s => { const d = new Date(`${s.date}T00:00:00`); return { label: `${d.getDate()}/${d.getMonth() + 1}`, fullDate: s.date, earned: s.earned, spent: s.spent, type: 'daily' as const }; });
        }
        if (chartFilter === 'weekly') {
            const weeks: Record<string, { e: number; s: number }> = {};
            dailySeries.forEach(s => {
                const d = new Date(`${s.date}T00:00:00`);
                const day = d.getDay();
                const monday = new Date(d); monday.setDate(d.getDate() - day + (day === 0 ? -6 : 1));
                const key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
                (weeks[key] ||= { e: 0, s: 0 }); weeks[key].e += s.earned; weeks[key].s += s.spent;
            });
            return Object.entries(weeks).sort((a, b) => a[0].localeCompare(b[0])).map(([key, v]) => { const d = new Date(`${key}T00:00:00`); return { label: `${d.getDate()}/${d.getMonth() + 1}`, fullDate: key, earned: v.e, spent: v.s, type: 'weekly' as const }; });
        }
        const months: Record<string, { e: number; s: number }> = {};
        dailySeries.forEach(s => { const key = s.date.slice(0, 7); (months[key] ||= { e: 0, s: 0 }); months[key].e += s.earned; months[key].s += s.spent; });
        return Object.entries(months).sort((a, b) => a[0].localeCompare(b[0])).map(([key, v]) => { const d = new Date(`${key}-01T00:00:00`); return { label: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(), fullDate: `${key}-01`, earned: v.e, spent: v.s, type: 'monthly' as const }; });
    }, [dailySeries, chartFilter]);

    const cards = [
        { label: 'Received', value: totals.earned, icon: TrendingUp, color: '#22c55e' },
        { label: 'Outstanding', value: totals.outstanding, icon: Clock, color: '#f59e0b' },
        { label: 'Spent', value: totals.spent, icon: TrendingDown, color: '#f43f5e' },
        { label: 'Net profit', value: totals.net, icon: Wallet, color: totals.net >= 0 ? '#22c55e' : '#f43f5e' },
    ];

    const statusColor = (s: string) => statusMeta(s).color;
    const payColor: Record<string, string> = { paid: '#22c55e', partial: '#f59e0b', unpaid: '#f43f5e' };

    const TABS: { id: Tab; label: string; icon: typeof Wallet }[] = [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'projects', label: 'Projects', icon: Briefcase },
        { id: 'money', label: 'Money', icon: Wallet },
        { id: 'accounts', label: 'Accounts', icon: Landmark },
        { id: 'receipts', label: 'Receipts', icon: Receipt },
        { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
    ];

    return {
        isDark,
        loading,
        settingsLoaded,
        data,
        setFocusedProjectId,
        archiveOpen,
        setArchiveOpen,
        insightsOpen,
        setInsightsOpen,
        tab,
        setTab,
        chartFilter,
        setChartFilter,
        moneyView,
        setMoneyView,
        moneyType,
        setMoneyType,
        moneyAccount,
        setMoneyAccount,
        selectedDay,
        setSelectedDay,
        modal,
        setModal,
        receiptFor,
        setReceiptFor,
        receiptCustomer,
        setReceiptCustomer,
        receiptView,
        setReceiptView,
        receiptDay,
        setReceiptDay,
        accountModal,
        setAccountModal,
        ratesLoading,
        alert,
        hideAlert,
        draft,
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
        setProjectStatus,
        setProjectDate,
        stageConfig,
        saveSettings,
        discardSettings,
        refreshRates,
        handleReorderActive,
        persistOrder,
        exportHtml,
        totals,
        insights,
        insightsToAct,
        cur,
        activeProjects,
        completedProjects,
        liveAccounts,
        archivedAccounts,
        liquidTotal,
        focusedProject,
        moneyRows,
        visibleRows,
        moneyByDay,
        receiptCustomers,
        filteredReceipts,
        receiptDayRows,
        receiptsByDay,
        chartData,
        cards,
        statusColor,
        payColor,
        TABS,
    };
}

export type TreasuryState = ReturnType<typeof useTreasury>;
