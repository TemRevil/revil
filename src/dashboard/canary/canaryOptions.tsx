import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Clock, Edit2, Plus, Tags, Trash2 } from 'lucide-react';
import { ALL_HOURS, formatHourSlot, WEEKDAY_LABELS } from '../../lib/availability';
import { MAX_CATEGORY_NAME, PERSONAL_CATEGORY } from '../../lib/categories';
import BookPageEditor from './BookPageEditor';
import { ColorSwatches } from './Badges';
import { type CanaryState, OPTIONS_TABS, PANEL_VARIANTS, SECTION_VARIANTS } from './useCanary';

/** What the screen works out once its data has loaded. */
export function canaryOptions(s: CanaryState) {
    const {
        reduceMotion,
        optionsTab,
        optionsDir,
        switchOptionsTab,
        isDark,
        meetings,
        showAlert,
        categories,
        newCatName,
        setNewCatName,
        newCatColor,
        setNewCatColor,
        editingCatId,
        setEditingCatId,
        editCatName,
        setEditCatName,
        editCatColor,
        setEditCatColor,
        catBusy,
        setConfirmDeleteCat,
        activeSection,
        availDraft,
        availDirty,
        availSaving,
        sectionCustom,
        containerBg,
        toggleWorkDay,
        toggleHour,
        saveAvailability,
        previewSlots,
        rowLayoutTransition,
        addCategory,
        startEditCategory,
        saveCategoryEdit,
    } = s;
    const categoriesEditor = (
        <motion.div variants={PANEL_VARIANTS}
            className="w-full flex flex-col gap-6 p-6 min-[460px]:p-8 rounded-[24px] min-[460px]:rounded-[32px] border shadow-sm"
            style={{ backgroundColor: containerBg, borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }}
        >
            <div className="flex items-start gap-4">
                <span className="grid place-items-center shrink-0 rounded-2xl" style={{ width: 48, height: 48, background: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                    <Tags size={24} />
                </span>
                <div>
                    <h3 className="text-lg sm:text-xl font-bold m-0" style={{ color: isDark ? '#fff' : '#000' }}>Categories</h3>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        Sort bookings into buckets of your own. You set them when you edit a booking, or the assistant does over MCP - guests are never asked, so anything booked from the site arrives as Personal.
                    </p>
                </div>
            </div>

            <div className="flex flex-col gap-1.5">
                {/* Personal is the floor of the list, not an entry you can act on. */}
                <motion.div layout={!reduceMotion} transition={rowLayoutTransition} className="flex items-center gap-3 px-3.5 h-12 rounded-xl" style={{ background: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}>
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: PERSONAL_CATEGORY.color }} />
                    <span className="text-sm font-bold" style={{ color: isDark ? '#fff' : '#000' }}>{PERSONAL_CATEGORY.name}</span>
                    <span className="ml-auto text-[11px] font-bold px-2 py-1 rounded-md shrink-0" style={{ background: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)', color: 'var(--text-muted)' }}>
                        Default
                    </span>
                </motion.div>

                {categories.map(cat => {
                    const used = meetings.filter(m => m.category === cat.id).length;
                    const editing = editingCatId === cat.id;
                    return (
                        // One box per category that MORPHS: layout animates the row growing
                        // into the editor (and back), while the two contents cross-fade
                        // inside it - rather than one element vanishing and another
                        // appearing in its place.
                        <motion.div
                            key={cat.id}
                            layout={!reduceMotion}
                            transition={rowLayoutTransition}
                            className="rounded-xl overflow-hidden"
                            style={{
                                background: editing
                                    ? (isDark ? 'rgba(59,130,246,0.06)' : 'rgba(59,130,246,0.04)')
                                    : (isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)'),
                                border: `1px solid ${editing ? '#3b82f6' : 'transparent'}`,
                            }}
                        >
                            <AnimatePresence mode="popLayout" initial={false}>
                                {editing ? (
                                    <motion.div
                                        key="edit"
                                        layout="position"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: reduceMotion ? 0 : 0.14 }}
                                        className="flex flex-col gap-3 p-3"
                                    >
                                        <input
                                            type="text"
                                            autoFocus
                                            value={editCatName}
                                            maxLength={MAX_CATEGORY_NAME}
                                            onChange={(e) => setEditCatName(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') saveCategoryEdit(); if (e.key === 'Escape') setEditingCatId(null); }}
                                            className="w-full h-10 rounded-lg border px-3 text-sm font-semibold outline-none focus:border-blue-500 transition-colors"
                                            style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#fff', borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)', color: isDark ? '#fff' : '#000' }}
                                        />
                                        <div className="flex items-center justify-between gap-3 flex-wrap">
                                            <ColorSwatches value={editCatColor} onPick={setEditCatColor} isDark={isDark} />
                                            <div className="flex items-center gap-1 ml-auto">
                                                <button type="button" onClick={() => setEditingCatId(null)} className="px-3 h-9 rounded-lg text-xs font-bold cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10" style={{ color: 'var(--text-muted)' }}>Cancel</button>
                                                <button type="button" onClick={saveCategoryEdit} disabled={catBusy} className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-bold cursor-pointer transition-colors disabled:opacity-50" style={{ background: '#3b82f6', color: '#fff' }}>
                                                    <Check size={14} /> Save
                                                </button>
                                            </div>
                                        </div>
                                    </motion.div>
                                ) : (
                                    <motion.div
                                        key="view"
                                        layout="position"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: reduceMotion ? 0 : 0.14 }}
                                        className="group flex items-center gap-3 px-3.5 h-12"
                                    >
                                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: cat.color }} />
                                        <span className="text-sm font-bold truncate" style={{ color: isDark ? '#fff' : '#000' }}>{cat.name}</span>
                                        <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>
                                            {used === 0 ? 'unused' : `${used} booking${used === 1 ? '' : 's'}`}
                                        </span>
                                        {/* Actions stay reachable by keyboard; the mouse only reveals them. */}
                                        <div className="ml-auto flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                            <button type="button" onClick={() => startEditCategory(cat)} aria-label={`Rename ${cat.name}`} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                                                <Edit2 size={14} />
                                            </button>
                                            <button type="button" onClick={() => setConfirmDeleteCat(cat)} aria-label={`Delete ${cat.name}`} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer text-red-500/70 hover:text-red-500">
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </motion.div>
                    );
                })}

                {categories.length === 0 && (
                    <p className="text-sm px-1 pt-1" style={{ color: 'var(--text-muted)' }}>
                        No categories yet. Add one below and it becomes pickable on every booking.
                    </p>
                )}
            </div>

            {/* New category */}
            <div className="flex flex-col gap-3 pt-1">
                <label htmlFor="new-category" className="text-sm font-bold" style={{ color: isDark ? '#fff' : '#000' }}>New category</label>
                <div className="flex items-center gap-2">
                    <input
                        id="new-category"
                        type="text"
                        value={newCatName}
                        maxLength={MAX_CATEGORY_NAME}
                        placeholder="Category name"
                        onChange={(e) => setNewCatName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') addCategory(); }}
                        className="flex-1 min-w-0 h-11 rounded-xl border px-4 text-sm font-medium outline-none focus:border-blue-500 transition-colors"
                        style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)', color: isDark ? '#fff' : '#000' }}
                    />
                    <button
                        type="button"
                        onClick={addCategory}
                        disabled={catBusy || !newCatName.trim()}
                        className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-xl text-sm font-bold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                        style={{ background: '#3b82f6', color: '#fff' }}
                    >
                        <Plus size={16} /> Add
                    </button>
                </div>
                <ColorSwatches value={newCatColor} onPick={setNewCatColor} isDark={isDark} />
            </div>
        </motion.div>
    );

    const hoursPanel = (
            <motion.div variants={PANEL_VARIANTS}
                className="w-full flex flex-col gap-7 p-6 min-[460px]:p-8 rounded-[24px] min-[460px]:rounded-[32px] border shadow-sm"
                style={{ backgroundColor: containerBg, borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }}
            >
                <div className="flex items-start gap-4">
                    <span className="grid place-items-center shrink-0 rounded-2xl" style={{ width: 48, height: 48, background: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                        <Clock size={24} />
                    </span>
                    <div>
                        <h3 className="text-lg sm:text-xl font-bold m-0" style={{ color: isDark ? '#fff' : '#000' }}>Working hours &amp; days</h3>
                        <p className="text-sm mt-1 max-w-xl" style={{ color: 'var(--text-muted)' }}>
                            Pick exactly which days and hours guests can book - toggle any hour on or off individually, gaps in the middle included. These drive the public booking calendar; off-days and unpicked hours are hidden from guests.
                        </p>
                    </div>
                </div>

                {/* Working days */}
                <div className="flex flex-col gap-3">
                    <label className="text-sm font-bold" style={{ color: isDark ? '#fff' : '#000' }}>Working days</label>
                    <div className="flex flex-wrap gap-2">
                        {WEEKDAY_LABELS.map((label, d) => {
                            const on = availDraft.workingDays.includes(d);
                            return (
                                <button
                                    key={label}
                                    type="button"
                                    onClick={() => toggleWorkDay(d)}
                                    aria-pressed={on}
                                    className="px-4 py-2 rounded-xl text-sm font-bold border transition-colors cursor-pointer"
                                    style={on
                                        ? { background: '#3b82f6', color: '#fff', borderColor: '#3b82f6' }
                                        : { background: 'transparent', color: 'var(--text-muted)', borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)' }}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                    {availDraft.workingDays.length === 0 && (
                        <p className="text-sm" style={{ color: '#ef4444' }}>No working days selected - guests won&apos;t be able to book any day.</p>
                    )}
                </div>

                {/* Working hours (individually toggleable) */}
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-3">
                        <label className="text-sm font-bold" style={{ color: isDark ? '#fff' : '#000' }}>Working hours</label>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{availDraft.hours.length} selected</span>
                    </div>
                    <div className="gap-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))' }}>
                        {ALL_HOURS.map(h => {
                            const on = availDraft.hours.includes(h);
                            return (
                                <button
                                    key={h}
                                    type="button"
                                    onClick={() => toggleHour(h)}
                                    aria-pressed={on}
                                    className="px-2 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer text-center"
                                    style={on
                                        ? { background: '#3b82f6', color: '#fff', borderColor: '#3b82f6' }
                                        : { background: 'transparent', color: 'var(--text-muted)', borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)' }}
                                >
                                    {formatHourSlot(h)}
                                </button>
                            );
                        })}
                    </div>
                    {availDraft.hours.length === 0 && (
                        <p className="text-sm" style={{ color: '#ef4444' }}>No hours selected - guests won&apos;t be able to book any time.</p>
                    )}
                </div>

                {/* Preview */}
                {previewSlots.length > 0 && (
                    <div className="flex flex-col gap-2">
                        <label className="text-sm font-bold" style={{ color: isDark ? '#fff' : '#000' }}>What guests will see</label>
                        <div className="flex flex-wrap gap-2">
                            {previewSlots.map(s => (
                                <span key={s} className="px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)', color: 'var(--text-muted)' }}>{s}</span>
                            ))}
                        </div>
                    </div>
                )}

                {/* Save */}
                <div className="flex justify-end">
                    <button
                        type="button"
                        onClick={saveAvailability}
                        disabled={!availDirty || availSaving}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ background: '#3b82f6', color: '#fff' }}
                    >
                        <Check size={16} />
                        {availSaving ? 'Saving…' : 'Save hours'}
                    </button>
                </div>
            </motion.div>
    );

    // Options is split into sections instead of stacking every panel on one page; a
    // floating bar at the bottom switches between them, like the Projects sub-nav.
    // Portaled to <body>: the section slides with a transform, and a transformed ancestor
    // would pin a position:fixed bar to the section instead of the viewport.
    const optionsBar = typeof document !== 'undefined' && activeSection === 'hours' && createPortal(
        <nav aria-label="Options sections" className="fixed bottom-5 left-1/2 -translate-x-1/2 max-[560px]:left-4 max-[560px]:translate-x-0 z-[1100]">
            <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center gap-1 p-1.5 rounded-2xl md:gap-1.5 md:p-2 md:rounded-3xl backdrop-blur-xl shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.3)]"
                style={{ backgroundColor: 'var(--subnav-bg, rgba(255,255,255,0.25))', border: '1px solid var(--section-border)' }}
            >
                {OPTIONS_TABS.map(tab => {
                    const isActive = optionsTab === tab.key;
                    const Icon = tab.icon;
                    return (
                        <button
                            key={tab.key}
                            type="button"
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => switchOptionsTab(tab.key)}
                            className="relative flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold md:gap-2.5 md:px-5 md:py-2.5 md:rounded-2xl md:text-sm transition-colors duration-200 cursor-pointer"
                            style={{ color: isActive ? 'var(--accent)' : 'var(--text-muted)', background: 'transparent', border: 'none' }}
                        >
                            {isActive && (
                                <motion.div
                                    layoutId="options-subnav-pill"
                                    className="absolute inset-0 rounded-xl md:rounded-2xl"
                                    style={{ background: 'rgba(51, 149, 255, 0.12)', border: '1px solid rgba(51, 149, 255, 0.25)' }}
                                    transition={reduceMotion ? { duration: 0 } : { type: 'spring', damping: 28, stiffness: 380 }}
                                />
                            )}
                            <Icon strokeWidth={2.2} className="relative z-10 w-[15px] h-[15px] md:w-[18px] md:h-[18px]" />
                            <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                        </button>
                    );
                })}
            </motion.div>
        </nav>,
        document.body,
    );

    const hoursEditor = (
        // Bottom padding keeps the last panel's buttons clear of the floating bar.
        <motion.div key="hours" custom={sectionCustom} variants={SECTION_VARIANTS} initial="hidden" animate="shown" exit="gone" className="w-full pb-28">
            <AnimatePresence mode="wait" custom={optionsDir} initial={false}>
                <motion.div
                    key={optionsTab}
                    custom={optionsDir}
                    variants={{
                        enter: (d: number) => ({ x: reduceMotion ? 0 : (d > 0 ? 40 : -40), opacity: 0 }),
                        center: { x: 0, opacity: 1 },
                        exit: (d: number) => ({ x: reduceMotion ? 0 : (d > 0 ? -40 : 40), opacity: 0 }),
                    }}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
                    className="w-full"
                    style={{ maxWidth: optionsTab === 'book' ? undefined : 760 }}
                >
                    {optionsTab === 'hours' ? hoursPanel
                        : optionsTab === 'categories' ? categoriesEditor
                        : <BookPageEditor isDark={isDark} containerBg={containerBg} showAlert={showAlert} />}
                </motion.div>
            </AnimatePresence>
            {optionsBar}
        </motion.div>
    );

    return {
        ...s,
        hoursEditor,
    };
}

export type CanaryView = ReturnType<typeof canaryOptions>;
