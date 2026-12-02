import { createPortal } from 'react-dom';
import { Edit2, Radio, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import LoadingCurtain from '../../ui/LoadingCurtain';
import Alert from '../../ui/Alert';
import Toggle from '../../ui/Toggle';
import MConfirmModal from '../ConfirmModal';
import MStory from './Story';
import TrailsStories from './TrailsStories';
import TrailsOverview from './TrailsOverview';
import TrailsLinks from './TrailsLinks';
import { useTrails, VIEWS } from './useTrails';

const DTrails = () => {
    const s = useTrails();
    const {
        windowWidth,
        isDark,
        isLoading,
        alert,
        hideAlert,
        view,
        setView,
        links,
        rankProjects,
        setStoryFilter,
        setOpenStoryId,
        setPendingStory,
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
        liveCount,
        saveDraft,
        deleteLink,
        forgetLinkVisits,
        deleteStory,
        startEdit,
        viewCaption,
    } = s;
    return (
        <div className="flex flex-col gap-6 h-full overflow-y-auto lg:overflow-hidden p-1 sm:p-0">
            <LoadingCurtain open={isLoading} portal />

            {/* One header row - tabs, what you're looking at, and the live pill.
                Everything below it is content. */}
            <div className="flex items-center gap-x-3 gap-y-2 flex-wrap shrink-0">
                <div className="flex overflow-x-auto" style={{
                    gap: isExtraSmall ? '4px' : '6px',
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
                    padding: isExtraSmall ? '4px' : '5px',
                    borderRadius: '14px',
                    width: isExtraSmall ? '100%' : 'fit-content',
                }}>
                    {VIEWS.map(item => {
                        const Icon = item.icon;
                        const active = view === item.id;
                        return (
                            <button
                                key={item.id}
                                onClick={() => setView(item.id)}
                                className="relative flex items-center whitespace-nowrap cursor-pointer font-semibold transition-colors"
                                style={{
                                    gap: isExtraSmall ? '6px' : '8px',
                                    padding: isExtraSmall ? '8px 12px' : '9px 16px',
                                    borderRadius: '10px',
                                    color: active ? `rgb(${item.tint})` : 'var(--text-secondary)',
                                    fontSize: isExtraSmall ? '13px' : '14px',
                                    flex: isExtraSmall ? 1 : 'none',
                                }}
                            >
                                {active && (
                                    <motion.span
                                        layoutId="trails-view-pill"
                                        className="absolute inset-0 rounded-[10px]"
                                        style={{ background: `rgba(${item.tint}, ${isDark ? 0.18 : 0.1})` }}
                                        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                                    />
                                )}
                                <Icon size={isExtraSmall ? 15 : 17} className="relative z-10" />
                                <span className="relative z-10">
                                    {item.id === 'links' ? `${item.label} (${links.length})` : item.label}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {liveCount > 0 && (
                    <button
                        onClick={() => { setView('stories'); setStoryFilter('live'); }}
                        className="inline-flex items-center gap-2 px-3 h-9 rounded-full text-xs font-bold cursor-pointer transition-colors"
                        style={{ background: 'rgba(34,197,94,0.14)', color: '#22c55e' }}
                    >
                        <Radio size={13} className="animate-pulse" />
                        {liveCount} reading now
                    </button>
                )}

                {/* Hidden on the narrowest screens, where the tabs already fill the row. */}
                <p className="text-muted text-sm m-0 hidden md:block ml-auto text-right">{viewCaption}</p>
            </div>

            <div className="flex-1 min-h-0">
                <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                        key={view}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full min-h-0 flex flex-col"
                    >
                        {view === 'stories' && <TrailsStories s={s} />}

                        {view === 'overview' && <TrailsOverview s={s} />}

                        {view === 'links' && <TrailsLinks s={s} />}
                    </motion.div>
                </AnimatePresence>
            </div>

            {/* link options menu */}
            {activeMenu && createPortal(
                <>
                    <div className="fixed inset-0 z-[999]" onClick={() => setActiveMenu(null)} />
                    <div className="fixed z-[1000] glass-panel min-w-[200px] p-2 animate-pop flex flex-col gap-1 shadow-2xl"
                        style={{ top: `${menuPos.top}px`, right: `${menuPos.right}px`, borderRadius: '16px' }}>
                        <button
                            onClick={() => { const l = links.find(x => x.id === activeMenu); if (l) startEdit(l); }}
                            className="w-full text-left flex items-center gap-2.5 bg-transparent border-none cursor-pointer rounded-lg text-sm p-2.5 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                            style={{ color: 'var(--text-primary)' }}>
                            <Edit2 size={15} /> Edit &amp; tailor
                        </button>
                        <div className="mx-2 my-1 h-px" style={{ background: 'var(--card-border)' }} />
                        <button
                            onClick={() => {
                                const id = activeMenu;
                                setConfirmConfig({
                                    isOpen: true,
                                    title: 'Forget this link’s visits',
                                    message: 'Every story recorded through this link is deleted and its counters go back to zero. The link itself keeps working.',
                                    type: 'warning',
                                    onConfirm: () => forgetLinkVisits(id),
                                });
                            }}
                            className="w-full text-left flex items-center gap-2.5 bg-transparent border-none cursor-pointer rounded-lg text-sm p-2.5 transition-colors hover:bg-orange-500/10"
                            style={{ color: 'rgb(249, 115, 22)' }}>
                            <Trash2 size={15} /> Forget its visits
                        </button>
                        <button
                            onClick={() => {
                                const id = activeMenu;
                                setConfirmConfig({
                                    isOpen: true,
                                    title: 'Remove link',
                                    message: 'The link stops working immediately. Visits already recorded through it stay.',
                                    type: 'danger',
                                    onConfirm: () => deleteLink(id),
                                });
                            }}
                            className="w-full text-left flex items-center gap-2.5 bg-transparent border-none cursor-pointer rounded-lg text-sm p-2.5 transition-colors hover:bg-red-500/10"
                            style={{ color: 'rgb(239, 68, 68)' }}>
                            <Trash2 size={15} /> Remove link
                        </button>
                    </div>
                </>,
                document.body,
            )}

            {/* link editor */}
            {editingLink && draft && createPortal(
                <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/45 backdrop-blur-md animate-fade-in"
                    onClick={() => { setEditingLink(null); setDraft(null); }}>
                    <motion.div
                        initial={{ opacity: 0, scale: 0.97, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="glass-panel w-full max-w-[560px] overflow-hidden shadow-2xl flex flex-col"
                        style={{ maxHeight: '88vh' }}
                        onClick={e => e.stopPropagation()}>
                        <div className="px-7 py-5 border-b flex items-center justify-between gap-3" style={{ borderColor: 'var(--card-border)' }}>
                            <div className="flex flex-col min-w-0">
                                <h2 className="heading-sm m-0 truncate">{editingLink.Name}</h2>
                                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>What this link does differently</span>
                            </div>
                        </div>

                        <div className="px-7 py-6 flex flex-col gap-5 overflow-y-auto custom-scrollbar">
                            <div className="grid gap-4" style={{ gridTemplateColumns: windowWidth >= 520 ? '1fr 1fr' : '1fr' }}>
                                <div className="flex flex-col gap-2">
                                    <label className="input-label m-0" htmlFor="trails-edit-name">Who it is for</label>
                                    <input id="trails-edit-name" type="text" className="input-field" value={draft.Name}
                                        onChange={e => setDraft({ ...draft, Name: e.target.value })} />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label className="input-label m-0" htmlFor="trails-edit-for">What it is about</label>
                                    <input id="trails-edit-for" type="text" className="input-field" value={draft.For}
                                        onChange={e => setDraft({ ...draft, For: e.target.value })} />
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <label className="input-label m-0" htmlFor="trails-edit-greeting">Greeting on the hero</label>
                                <input id="trails-edit-greeting" type="text" className="input-field" maxLength={160}
                                    placeholder="Leave empty for the usual one"
                                    value={draft.Greeting}
                                    onChange={e => setDraft({ ...draft, Greeting: e.target.value })} />
                            </div>

                            <div className="flex flex-col gap-1">
                                {[
                                    {
                                        key: 'Notify' as const,
                                        title: 'Email me when it is opened',
                                        note: 'With a button that jumps straight to the visit.',
                                        value: draft.Notify,
                                    },
                                    {
                                        key: 'AutoCv' as const,
                                        title: 'Open the CV by itself',
                                        note: 'Pops once the hero finishes, for people here to read it.',
                                        value: draft.AutoCv,
                                    },
                                ].map(row => (
                                    <div key={row.key} className="flex items-center gap-4 py-3" style={{ borderBottom: '1px solid var(--card-border)' }}>
                                        <div className="flex flex-col flex-1 min-w-0">
                                            <span className="text-sm font-semibold" style={{ color: isDark ? '#fff' : '#000' }}>{row.title}</span>
                                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.note}</span>
                                        </div>
                                        <Toggle
                                            checked={row.value}
                                            onChange={next => setDraft({ ...draft, [row.key]: next })}
                                            aria-label={row.title}
                                        />
                                    </div>
                                ))}
                            </div>

                            <div className="flex flex-col gap-2.5">
                                <span className="input-label m-0">Float these projects to the top</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {rankProjects.length === 0 && (
                                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No projects yet.</span>
                                    )}
                                    {rankProjects.map(p => {
                                        const on = draft.Pinned.includes(p.id);
                                        return (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => setDraft({
                                                    ...draft,
                                                    Pinned: on ? draft.Pinned.filter(x => x !== p.id) : [...draft.Pinned, p.id].slice(0, 12),
                                                })}
                                                className="px-3 h-8 rounded-lg text-[11px] font-bold cursor-pointer transition-colors"
                                                style={{
                                                    background: on ? 'rgba(16,185,129,0.16)' : (isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'),
                                                    color: on ? '#10b981' : 'var(--text-muted)',
                                                }}
                                            >
                                                {p.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        <div className="px-7 py-4 border-t flex items-center justify-end gap-3" style={{ borderColor: 'var(--card-border)' }}>
                            <button onClick={() => { setEditingLink(null); setDraft(null); }} className="btn btn-secondary !px-6 !py-2.5">Cancel</button>
                            <button onClick={saveDraft} disabled={!draft.Name.trim() || !draft.For.trim()} className="btn btn-primary !px-7 !py-2.5">
                                Save
                            </button>
                        </div>
                    </motion.div>
                </div>,
                document.body,
            )}

            <MStory
                story={openStory}
                isDark={isDark}
                windowWidth={windowWidth}
                onClose={() => { setOpenStoryId(null); setPendingStory(''); }}
                onDelete={id => setConfirmConfig({
                    isOpen: true,
                    title: 'Delete this visit',
                    message: 'The story and everything in it goes. The daily totals it already contributed to stay as they are.',
                    type: 'danger',
                    onConfirm: () => deleteStory(id),
                })}
            />

            {alert?.show && (
                <Alert type={alert.type} message={alert.message} onClose={() => hideAlert()} duration={alert.duration ?? 4000} />
            )}

            <MConfirmModal
                isOpen={confirmConfig.isOpen}
                title={confirmConfig.title}
                message={confirmConfig.message}
                type={confirmConfig.type}
                onConfirm={confirmConfig.onConfirm}
                onClose={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
};

export default DTrails;
