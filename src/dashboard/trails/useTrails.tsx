import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Footprints, Link2, Mail, Users } from 'lucide-react';
import { collection, deleteDoc, doc, getDocs, increment, limit as fsLimit, onSnapshot, orderBy, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import useSafeAlert from '../../hooks/useSafeAlert';
import { ConfirmType } from '../ConfirmModal';
import { isLive, loadFlagFont } from './Story';
import { type DayDoc, type LinkDoc, sawBookPage, type SessionDoc, type SocialStatsDoc, type TotalsDoc } from '../../lib/analytics/types';
import { STORY_KEY } from '../../home/Algorithm';
import useTheme from '../../hooks/useTheme';
import { ChartDataPoint } from './AnalyticsChart';
import { RankInput } from './ProjectRankings';

/**
 * Trails - what people actually did on the portfolio.
 *
 * Three views over one dataset: every visit as its own story, the shape of
 * traffic over time, and the share links that produced some of it. All of it
 * reads `Analytics/*`, which only the trackSession Cloud Function writes.
 *
 * This replaced a tab that could only ever show one merged blob per link, and
 * nothing at all for a visitor who arrived without one.
 */

/** A share link plus the id it lives under. */
export interface LinkRow extends LinkDoc {
    id: string;
    url: string;
}

export interface SocialRow extends Pick<SocialStatsDoc, 'Clicks' | 'AwayMs'> {
    name: string;
}

export interface SourceRow {
    name: string;
    Name?: string;
    Kind?: string;
    Sessions?: number;
    LastAt?: number;
}

/** What each kind is called on screen, and the colour it wears. */
export const SOURCE_KINDS: Record<string, { label: string; color: string }> = {
    ai: { label: 'Assistant', color: '#a855f7' },
    search: { label: 'Search', color: '#3b82f6' },
    social: { label: 'Social', color: '#ec4899' },
    mail: { label: 'Email', color: '#f59e0b' },
    referral: { label: 'Link', color: '#10b981' },
    direct: { label: 'Typed in', color: '#64748b' },
};

export type StoryFilter = 'all' | 'live' | 'links' | 'book' | 'contacted';
export type TrailsView = 'stories' | 'overview' | 'links';

// ── the tab ──────────────────────────────────────────────────────────────
export const VIEWS: Array<{ id: TrailsView; label: string; icon: typeof Footprints; tint: string }> = [
    { id: 'stories', label: 'Stories', icon: Footprints, tint: '59, 130, 246' },
    { id: 'overview', label: 'Overview', icon: Activity, tint: '16, 185, 129' },
    { id: 'links', label: 'Links', icon: Link2, tint: '168, 85, 247' },
];

export const STORY_FILTERS: Array<{ id: StoryFilter; label: string }> = [
    { id: 'all', label: 'Everyone' },
    { id: 'live', label: 'Reading now' },
    { id: 'links', label: 'From a link' },
    { id: 'book', label: 'Book page' },
    { id: 'contacted', label: 'Reached contact' },
];

export function useTrails() {
    const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);
    const isDark = useTheme();
    const [isLoading, setIsLoading] = useState(false);
    const { alert, showAlert, hideAlert } = useSafeAlert(4000);

    const [view, setView] = useState<TrailsView>('stories');
    const [sessions, setSessions] = useState<SessionDoc[]>([]);
    const [dailySeries, setDailySeries] = useState<Array<{ date: string; value: number; projectViews: number; socialClicks: number }>>([]);
    const [totals, setTotals] = useState<TotalsDoc | null>(null);
    const [links, setLinks] = useState<LinkRow[]>([]);
    const [socials, setSocials] = useState<SocialRow[]>([]);
    const [sources, setSources] = useState<SourceRow[]>([]);
    const [rankProjects, setRankProjects] = useState<RankInput[]>([]);

    const [storyFilter, setStoryFilter] = useState<StoryFilter>('all');
    useEffect(() => { loadFlagFont(); }, []);
    const [search, setSearch] = useState('');
    const [linkFilter, setLinkFilter] = useState<string | null>(null);
    const [openStoryId, setOpenStoryId] = useState<string | null>(null);
    // A "someone opened your link" email parks the visit id before login. Read it
    // once at mount; the story opens as soon as the visits arrive.
    const [pendingStory, setPendingStory] = useState<string>(() => {
        if (typeof window === 'undefined') return '';
        try { return sessionStorage.getItem(STORY_KEY) || ''; } catch { return ''; }
    });

    const [chartFilter, setChartFilter] = useState<'daily' | 'weekly' | 'monthly'>('daily');

    const [name, setName] = useState('');
    const [forField, setForField] = useState('');
    const [copied, setCopied] = useState<string | null>(null);
    const [activeMenu, setActiveMenu] = useState<string | null>(null);
    const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
    const [editingLink, setEditingLink] = useState<LinkRow | null>(null);
    const [draft, setDraft] = useState<{ Name: string; For: string; Notify: boolean; AutoCv: boolean; Greeting: string; Pinned: string[] } | null>(null);

    const [confirmConfig, setConfirmConfig] = useState<{
        isOpen: boolean; title: string; message: string; onConfirm: () => void; type?: ConfirmType;
    }>({ isOpen: false, title: '', message: '', onConfirm: () => { } });

    const isExtraSmall = windowWidth < 400;

    useEffect(() => {
        const onResize = () => setWindowWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    // ── data ─────────────────────────────────────────────────────────────
    useEffect(() => {
        // Every listener below reads /Analytics, which the rules open to the admin
        // alone - so they are refused together or not at all. Say it once instead of
        // five times, and say it at all: four of these had no error callback, so a
        // refusal surfaced only as a wall of uncaught "Error in snapshot listener" in
        // the console while the page sat there looking merely empty.
        let told = false;
        const onDenied = () => {
            if (told) return;
            told = true;
            showAlert({ type: 'error', message: 'Could not load visits.' });
        };

        const stories = onSnapshot(
            query(collection(db, 'Analytics', 'Sessions', 'Items'), orderBy('StartedAt', 'desc'), fsLimit(300)),
            snap => setSessions(snap.docs.map(d => ({ ...(d.data() as SessionDoc), Id: d.id }))),
            onDenied,
        );

        const days = onSnapshot(collection(db, 'Analytics', 'Days', 'Items'), snap => {
            const rows = snap.docs
                .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d.id))
                .map(d => {
                    const v = d.data() as Partial<DayDoc>;
                    return {
                        date: d.id,
                        value: Number(v.Sessions || 0),
                        projectViews: Number(v.Projects || 0),
                        socialClicks: Number(v.Socials || 0),
                    };
                })
                .sort((a, b) => a.date.localeCompare(b.date));
            setDailySeries(rows);
        }, onDenied);

        const totalsUnsub = onSnapshot(doc(db, 'Analytics', 'Totals'), snap => {
            setTotals(snap.exists() ? (snap.data() as TotalsDoc) : null);
        }, onDenied);

        const linksUnsub = onSnapshot(collection(db, 'Analytics', 'Links', 'Items'), snap => {
            const rows: LinkRow[] = snap.docs.map(d => {
                const data = d.data() as LinkDoc;
                return {
                    ...data,
                    id: d.id,
                    Tailor: data.Tailor || { AutoCv: false, Greeting: '', Pinned: [] },
                    url: `${window.location.origin}/revil/${data.Code || ''}`,
                };
            });
            rows.sort((a, b) => (b.LastOpenAt || 0) - (a.LastOpenAt || 0) || Number(b.id) - Number(a.id));
            setLinks(rows);
        }, onDenied);

        const socialsUnsub = onSnapshot(collection(db, 'Analytics', 'Socials', 'Items'), snap => {
            setSocials(snap.docs
                .map(d => ({ name: d.id, ...(d.data() as SocialStatsDoc) }))
                .sort((a, b) => (b.Clicks || 0) - (a.Clicks || 0)));
        }, onDenied);

        const sourcesUnsub = onSnapshot(collection(db, 'Analytics', 'Sources', 'Items'), snap => {
            setSources(snap.docs
                .map(d => ({ name: d.id, ...(d.data() as Omit<SourceRow, 'name'>) }))
                .sort((a, b) => (b.Sessions || 0) - (a.Sessions || 0)));
        }, onDenied);

        const projectsUnsub = onSnapshot(collection(db, 'Projects'), snap => {
            setRankProjects(snap.docs.map(d => {
                const data = d.data();
                const v = (data.Views || {}) as { Project?: number; Live?: number; Github?: number; Download?: number };
                return {
                    id: d.id,
                    name: d.id,
                    icon: data['Project Icon'] || '',
                    views: Number(v.Project || 0) || 0,
                    liveViews: Number(v.Live || 0) || 0,
                    githubViews: Number(v.Github || 0) || 0,
                    downloadViews: Number(v.Download || 0) || 0,
                };
            }));
        });

        return () => { stories(); days(); totalsUnsub(); linksUnsub(); socialsUnsub(); sourcesUnsub(); projectsUnsub(); };
    }, [showAlert]);

    // Claim the parked id so a refresh does not reopen the same story forever.
    useEffect(() => {
        if (!pendingStory) return;
        try { sessionStorage.removeItem(STORY_KEY); } catch { /* nothing to clear */ }
    }, [pendingStory]);

    // Derived rather than stored, so whatever is open stays in step with its live
    // document and the deep link needs no state-copying effect of its own.
    const openStory = useMemo(() => {
        const wanted = openStoryId || pendingStory;
        return wanted ? sessions.find(s => s.Id === wanted) || null : null;
    }, [sessions, openStoryId, pendingStory]);

    // ── derived ──────────────────────────────────────────────────────────
    const visibleStories = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return sessions.filter(s => {
            if (s.Owner) return false;                       // the owner's own browser
            if (linkFilter && s.Link?.Id !== linkFilter) return false;
            if (storyFilter === 'live' && !isLive(s)) return false;
            if (storyFilter === 'links' && !s.Link) return false;
            if (storyFilter === 'book' && !sawBookPage(s)) return false;
            if (storyFilter === 'contacted' && !(s.Contact?.Opens || s.Contact?.Sent)) return false;
            if (!needle) return true;
            return [
                s.Geo?.Country, s.Geo?.Code, s.Device?.Browser, s.Device?.OS,
                s.Link?.Name, s.Link?.For, s.Entry?.Ref,
            ].some(field => (field || '').toLowerCase().includes(needle));
        });
    }, [sessions, search, storyFilter, linkFilter]);

    const liveCount = useMemo(() => sessions.filter(s => !s.Owner && isLive(s)).length, [sessions]);

    const chartData = useMemo(() => {
        if (!dailySeries.length) return [] as ChartDataPoint[];
        let aggregated: ChartDataPoint[];

        if (chartFilter === 'daily') {
            const sliceCount = windowWidth < 450 ? -30 : windowWidth < 768 ? -60 : -180;
            aggregated = dailySeries.slice(sliceCount).map(s => {
                const d = new Date(s.date);
                return {
                    label: `${d.getDate()}/${d.getMonth() + 1}`,
                    dateNum: d.getDate(),
                    value: s.value,
                    projectViews: s.projectViews,
                    socialClicks: s.socialClicks,
                    fullDate: s.date,
                    type: 'daily' as const,
                };
            });
        } else if (chartFilter === 'weekly') {
            const weeks: Record<string, { total: number; p: number; s: number }> = {};
            dailySeries.forEach(s => {
                // The date keys are UTC, so bucket by the UTC Monday - using local
                // getDay() put anyone west of UTC in the wrong week.
                const d = new Date(s.date);
                const day = d.getUTCDay();
                const monday = new Date(d);
                monday.setUTCDate(d.getUTCDate() - day + (day === 0 ? -6 : 1));
                if (isNaN(monday.getTime())) return;
                const key = monday.toISOString().split('T')[0];
                if (!weeks[key]) weeks[key] = { total: 0, p: 0, s: 0 };
                weeks[key].total += s.value;
                weeks[key].p += s.projectViews;
                weeks[key].s += s.socialClicks;
            });
            aggregated = Object.entries(weeks).map(([date, vals]) => {
                const d = new Date(date);
                return {
                    label: `${d.getDate()}/${d.getMonth() + 1}`,
                    dateNum: d.getMonth() + 1,
                    value: vals.total, projectViews: vals.p, socialClicks: vals.s,
                    fullDate: date, type: 'weekly' as const,
                };
            }).sort((a, b) => a.fullDate.localeCompare(b.fullDate));
        } else {
            const months: Record<string, { total: number; p: number; s: number }> = {};
            dailySeries.forEach(s => {
                const key = s.date.slice(0, 7);
                if (!months[key]) months[key] = { total: 0, p: 0, s: 0 };
                months[key].total += s.value;
                months[key].p += s.projectViews;
                months[key].s += s.socialClicks;
            });
            aggregated = Object.entries(months).map(([key, vals]) => {
                const [year, month] = key.split('-');
                const date = new Date(Number(year), Number(month) - 1, 1);
                return {
                    label: date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
                    dateNum: Number(year),
                    value: vals.total, projectViews: vals.p, socialClicks: vals.s,
                    fullDate: key, type: 'monthly' as const,
                };
            }).sort((a, b) => a.fullDate.localeCompare(b.fullDate));
        }

        // Same date a year earlier, for the ghost comparison line.
        const byDate = new Map(dailySeries.map(s => [s.date, s.value]));
        return aggregated.map(item => {
            const d = new Date(item.fullDate);
            if (isNaN(d.getTime())) return { ...item, prevValue: 0 };
            d.setFullYear(d.getFullYear() - 1);
            return { ...item, prevValue: byDate.get(d.toISOString().split('T')[0]) || 0 };
        });
    }, [dailySeries, chartFilter, windowWidth]);

    // ── link actions ─────────────────────────────────────────────────────
    const createLink = async () => {
        if (!name.trim() || !forField.trim()) return;
        setIsLoading(true);
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let code = '';
        for (let i = 0; i < 8; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));

        try {
            const existing = await getDocs(collection(db, 'Analytics', 'Links', 'Items'));
            const ids = existing.docs.map(d => parseInt(d.id)).filter(id => !isNaN(id));
            const nextId = (ids.length ? Math.max(...ids) + 1 : 1).toString();

            await setDoc(doc(db, 'Analytics', 'Links', 'Items', nextId), {
                Code: code,
                Name: name.trim(),
                For: forField.trim(),
                Created: Date.now(),
                Opens: 0,
                Sessions: 0,
                LastOpenAt: null,
                Notify: true,
                Tailor: { AutoCv: false, Greeting: '', Pinned: [] },
            } satisfies LinkDoc);
            setName('');
            setForField('');
            showAlert({ type: 'success', message: 'Link ready. It emails you the moment it is opened.' });
        } catch {
            showAlert({ type: 'error', message: 'Could not create that link.' });
        } finally {
            setIsLoading(false);
        }
    };

    const patchLink = useCallback(async (id: string, patch: Record<string, unknown>, message?: string) => {
        try {
            await updateDoc(doc(db, 'Analytics', 'Links', 'Items', id), patch);
            if (message) showAlert({ type: 'success', message });
        } catch {
            showAlert({ type: 'error', message: 'Could not save that change.' });
        }
    }, [showAlert]);

    const saveDraft = async () => {
        if (!editingLink || !draft) return;
        if (!draft.Name.trim() || !draft.For.trim()) return;
        await patchLink(editingLink.id, {
            Name: draft.Name.trim(),
            For: draft.For.trim(),
            Notify: draft.Notify,
            Tailor: { AutoCv: draft.AutoCv, Greeting: draft.Greeting.trim().slice(0, 160), Pinned: draft.Pinned },
        }, 'Link updated.');
        setEditingLink(null);
        setDraft(null);
    };

    const deleteLink = async (id: string) => {
        setActiveMenu(null);
        try {
            await deleteDoc(doc(db, 'Analytics', 'Links', 'Items', id));
            showAlert({ type: 'success', message: 'Link removed. Its visits are still on record.' });
        } catch {
            showAlert({ type: 'error', message: 'Could not remove that link.' });
        }
    };

    /** Throw away every story that came through one link, and zero its counters. */
    const forgetLinkVisits = async (id: string) => {
        setActiveMenu(null);
        setIsLoading(true);
        try {
            const found = await getDocs(query(
                collection(db, 'Analytics', 'Sessions', 'Items'),
                where('Link.Id', '==', id),
            ));
            await Promise.all(found.docs.map(d => deleteDoc(d.ref)));
            await updateDoc(doc(db, 'Analytics', 'Links', 'Items', id), { Opens: 0, Sessions: 0, LastOpenAt: null });
            showAlert({ type: 'success', message: `Forgot ${found.size} visit${found.size === 1 ? '' : 's'}.` });
        } catch {
            showAlert({ type: 'error', message: 'Could not clear those visits.' });
        } finally {
            setIsLoading(false);
        }
    };

    const deleteStory = async (id: string) => {
        const story = sessions.find(s => s.Id === id);
        try {
            await deleteDoc(doc(db, 'Analytics', 'Sessions', 'Items', id));
            // The link counted this visit; take it back so its card agrees with the
            // list. An owner visit was never counted. A removed link has no card.
            const linkId = story && !story.Owner ? story.Link?.Id : undefined;
            let recounted = true;
            if (linkId && links.some(l => l.id === linkId)) {
                await updateDoc(doc(db, 'Analytics', 'Links', 'Items', linkId), {
                    Opens: increment(-1),
                    Sessions: increment(-1),
                }).catch(() => { recounted = false; });
            }
            setOpenStoryId(null);
            setPendingStory('');
            showAlert(recounted
                ? { type: 'success', message: 'Visit deleted.' }
                : { type: 'error', message: 'Visit deleted, but its link still counts it.' });
        } catch {
            showAlert({ type: 'error', message: 'Could not delete that visit.' });
        }
    };

    const copyToClipboard = async (link: string, id: string) => {
        try {
            await navigator.clipboard.writeText(link);
            setCopied(id);
            setTimeout(() => setCopied(null), 2000);
        } catch {
            showAlert({ type: 'error', message: 'Could not copy that.' });
        }
    };

    const openMenu = (e: React.MouseEvent<HTMLButtonElement>, id: string) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        setMenuPos({ top: rect.bottom + 4, right: document.documentElement.clientWidth - rect.right });
        setActiveMenu(activeMenu === id ? null : id);
    };

    const startEdit = (link: LinkRow) => {
        setEditingLink(link);
        setDraft({
            Name: link.Name || '',
            For: link.For || '',
            Notify: link.Notify !== false,
            AutoCv: link.Tailor?.AutoCv === true,
            Greeting: link.Tailor?.Greeting || '',
            Pinned: link.Tailor?.Pinned || [],
        });
        setActiveMenu(null);
    };

    // ── render ───────────────────────────────────────────────────────────
    // Sits beside the tabs. The tab is the title; this only adds what the tab
    // can't say, which is what you are looking at right now.
    const viewCaption = view === 'stories'
        ? 'Every visit, in the order it happened'
        : view === 'links'
            ? 'Private doors into the portfolio, one per person'
            : dailySeries.length ? `Since ${dailySeries[0].date}` : 'Nothing recorded yet';

    const counters = [
        { label: 'Visits', value: totals?.Sessions ?? 0, icon: <Footprints size={18} />, tint: '#3b82f6' },
        { label: 'People', value: totals?.Visitors ?? 0, icon: <Users size={18} />, tint: '#10b981' },
        { label: 'Link opens', value: totals?.LinkOpens ?? 0, icon: <Link2 size={18} />, tint: '#a855f7' },
        { label: 'Reached contact', value: totals?.Contacts ?? 0, icon: <Mail size={18} />, tint: '#ec4899' },
    ];

    return {
        windowWidth,
        isDark,
        isLoading,
        alert,
        hideAlert,
        view,
        setView,
        sessions,
        totals,
        links,
        socials,
        sources,
        rankProjects,
        storyFilter,
        setStoryFilter,
        search,
        setSearch,
        linkFilter,
        setLinkFilter,
        setOpenStoryId,
        setPendingStory,
        chartFilter,
        setChartFilter,
        name,
        setName,
        forField,
        setForField,
        copied,
        activeMenu,
        setActiveMenu,
        menuPos,
        editingLink,
        setEditingLink,
        draft,
        setDraft,
        confirmConfig,
        setConfirmConfig,
        isExtraSmall,
        openStory,
        visibleStories,
        liveCount,
        chartData,
        createLink,
        patchLink,
        saveDraft,
        deleteLink,
        forgetLinkVisits,
        deleteStory,
        copyToClipboard,
        openMenu,
        startEdit,
        viewCaption,
        counters,
    };
}

export type TrailsState = ReturnType<typeof useTrails>;
