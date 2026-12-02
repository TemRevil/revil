import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronLeft, ChevronRight, Edit2, Trash2, X } from 'lucide-react';
import { PERSONAL_CATEGORY } from '../../lib/categories';
import CustomTimePicker from '../../ui/CustomTimePicker';
import Select from '../../ui/Select';
import { slotOccupied } from './meetings';
import { isPastDay, TIME_OPTIONS } from './useCanary';
import type { CanaryView } from './canaryOptions';

export default function MeetingEditor({ s }: { s: CanaryView }) {
    const {
        isDark,
        editingMeeting,
        setEditingMeeting,
        modalDirection,
        modalViewDate,
        wideModal,
        hostClock,
        meetings,
        showAlert,
        setConfirmDelete,
        changeModalMonth,
        allCategories,
        categoryOf,
        editOriginal,
        editDirty,
        customOn,
        handleSaveMeeting,
        modalCalendarDays,
        variants,
    } = s;
    return (
                typeof document !== 'undefined' && createPortal(
                    <AnimatePresence mode="wait">
                        {editingMeeting && (
                            <motion.div
                                key="canary-modal-overlay"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/40 backdrop-blur-sm p-2 md:p-4"
                            >
                                <div className="absolute inset-0" onClick={() => setEditingMeeting(null)} />

                                <motion.div
                                    key="canary-modal-content"
                                    initial={{ scale: 0.9, opacity: 0, y: 20 }}
                                    animate={{ scale: 1, opacity: 1, y: 0 }}
                                    exit={{ scale: 0.9, opacity: 0, y: 20 }}
                                    className="relative w-full max-w-3xl rounded-2xl md:rounded-[28px] overflow-hidden flex flex-col shadow-2xl max-h-[92vh]"
                                    style={{ backgroundColor: isDark ? 'rgba(10,10,14,0.97)' : 'rgba(255,255,255,0.97)', border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'}` }}
                                >
                                    {/* Header: says what this is and which booking, so the fields
                                        below don't have to carry that job on their own. */}
                                    <div className="px-5 md:px-7 py-4 md:py-5 border-b flex items-start justify-between gap-3" style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)' }}>
                                        <div className="flex items-center gap-3 min-w-0">
                                            <span className="grid place-items-center shrink-0 rounded-2xl" style={{ width: 42, height: 42, background: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                                                <Edit2 size={20} />
                                            </span>
                                            <div className="min-w-0">
                                                <h3 className="text-base md:text-lg font-bold m-0 leading-tight" style={{ color: isDark ? '#fff' : '#000' }}>Edit booking</h3>
                                                <p className="text-xs m-0 mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                                                    {editOriginal
                                                        ? `Booked for ${editOriginal.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} at ${editOriginal.time}`
                                                        : 'Booking details'}
                                                    {editingMeeting.email ? ` · ${editingMeeting.email}` : ''}
                                                </p>
                                            </div>
                                        </div>
                                        <button onClick={() => setEditingMeeting(null)} aria-label="Close" className="w-9 h-9 grid place-items-center shrink-0 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors cursor-pointer" style={{ color: isDark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)' }}>
                                            <X size={18} />
                                        </button>
                                    </div>

                                    <div className="px-5 md:px-7 py-5 md:py-6 overflow-y-auto custom-scrollbar">
                                        {/* Explicit columns rather than a md: variant: responsive grid-cols
                                            variants do not survive this file's class ordering (the base
                                            grid-cols wins), and the width is already tracked here. */}
                                        <div style={{ display: 'grid', gridTemplateColumns: wideModal ? '1fr 264px' : '1fr', gap: wideModal ? '2rem' : '1.5rem' }}>
                                            {/* Left: what the booking IS */}
                                            <div className="flex flex-col gap-5 min-w-0">
                                                <div className="flex flex-col gap-2">
                                                    <label htmlFor="booking-title" className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Booked by</label>
                                                    <input
                                                        id="booking-title"
                                                        type="text"
                                                        className="w-full h-11 rounded-xl border px-3.5 text-sm font-medium transition-colors focus:border-blue-500 outline-none"
                                                        style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)', color: isDark ? '#fff' : '#000' }}
                                                        value={editingMeeting.title}
                                                        onChange={(e) => setEditingMeeting({ ...editingMeeting, title: e.target.value })}
                                                        placeholder="Guest or meeting name"
                                                    />
                                                </div>

                                                <div className="flex flex-col gap-2">
                                                    <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Category</label>
                                                    <div className="flex items-center gap-2">
                                                        {/* The swatch is the only place the colour appears in this
                                                            modal, so the pick reads at a glance next to the name. */}
                                                        <span className="w-11 h-11 grid place-items-center rounded-xl shrink-0" style={{ background: `${categoryOf(editingMeeting).color}1f` }}>
                                                            <span className="w-3 h-3 rounded-full" style={{ background: categoryOf(editingMeeting).color }} />
                                                        </span>
                                                        <div className="flex-1 min-w-0">
                                                            <Select
                                                                value={editingMeeting.category || PERSONAL_CATEGORY.id}
                                                                options={allCategories.map(c => ({
                                                                    value: c.id,
                                                                    label: c.name,
                                                                    hint: c.id === PERSONAL_CATEGORY.id ? 'Default' : undefined,
                                                                }))}
                                                                // Personal is stored as no category at all, hence the undefined.
                                                                onChange={(v) => setEditingMeeting({ ...editingMeeting, category: v === PERSONAL_CATEGORY.id ? undefined : v })}
                                                                isDark={isDark}
                                                                aria-label="Booking category"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex flex-col gap-2">
                                                    <div className="flex items-baseline justify-between gap-3">
                                                        <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Time</label>
                                                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>host time</span>
                                                    </div>
                                                    <div className="gap-1.5" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))' }}>
                                                        {TIME_OPTIONS.map((time) => {
                                                            const isTaken = slotOccupied({ ...editingMeeting, time }, meetings, hostClock);
                                                            const on = editingMeeting.time === time;
                                                            return (
                                                                <button
                                                                    key={time}
                                                                    type="button"
                                                                    disabled={isTaken}
                                                                    onClick={() => setEditingMeeting({ ...editingMeeting, time })}
                                                                    className="h-9 rounded-lg text-[11px] font-bold border transition-colors disabled:cursor-not-allowed cursor-pointer"
                                                                    style={on
                                                                        ? { background: '#3b82f6', color: '#fff', borderColor: '#3b82f6' }
                                                                        : { background: 'transparent', color: isTaken ? 'var(--text-muted)' : (isDark ? '#fff' : '#000'), borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)', opacity: isTaken ? 0.35 : 1 }}
                                                                    title={isTaken ? 'Already booked' : undefined}
                                                                >
                                                                    {time}
                                                                </button>
                                                            );
                                                        })}

                                                        {/* Custom (free) slot, styled like the others: a picker so you can
                                                            reschedule to any time, not just the fixed hours.
                                                            zIndex clears this modal's own z-[2000]. */}
                                                        <CustomTimePicker
                                                            className="h-9 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap"
                                                            style={customOn
                                                                ? { background: '#3b82f6', color: '#fff', borderColor: '#3b82f6' }
                                                                : { background: 'transparent', color: isDark ? '#fff' : '#000', borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)' }}
                                                            isDark={isDark}
                                                            active={customOn}
                                                            value={editingMeeting.time}
                                                            zIndex={2100}
                                                            validate={(t) => {
                                                                const taken = meetings.some(m =>
                                                                    m.id !== editingMeeting.id &&
                                                                    m.date.toDateString() === editingMeeting.date.toDateString() &&
                                                                    m.time === t
                                                                );
                                                                return taken ? 'That time is already booked, pick another.' : null;
                                                            }}
                                                            onError={(msg) => showAlert({ type: 'warning', message: msg })}
                                                            onApply={(t) => setEditingMeeting({ ...editingMeeting, time: t })}
                                                        />
                                                    </div>
                                                </div>

                                                {editingMeeting.via && (
                                                    <div className="flex flex-col gap-1.5">
                                                        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Booked from</span>
                                                        <p className="text-sm leading-relaxed m-0" style={{ color: isDark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.7)' }}>
                                                            {editingMeeting.via === 'book' ? 'The book page (temrevil.com/book)' : 'The contact window on the portfolio'}
                                                        </p>
                                                    </div>
                                                )}

                                                {editingMeeting.reason && (
                                                    <div className="flex flex-col gap-1.5">
                                                        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>What it&apos;s for</span>
                                                        <p className="text-sm leading-relaxed m-0" style={{ color: isDark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.7)' }}>{editingMeeting.reason}</p>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Right: when */}
                                            <div className="flex flex-col gap-3 min-w-0">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-sm font-bold" style={{ color: isDark ? '#fff' : '#000' }}>
                                                        {modalViewDate.toLocaleDateString('default', { month: 'long', year: 'numeric' })}
                                                    </span>
                                                    <div className="flex items-center gap-1">
                                                        <button type="button" onClick={() => changeModalMonth(-1)} aria-label="Previous month" className="w-7 h-7 grid place-items-center rounded-lg cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10" style={{ color: isDark ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.55)' }}><ChevronLeft size={15} /></button>
                                                        <button type="button" onClick={() => changeModalMonth(1)} aria-label="Next month" className="w-7 h-7 grid place-items-center rounded-lg cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10" style={{ color: isDark ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.55)' }}><ChevronRight size={15} /></button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-7 gap-1 text-center">
                                                    {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                                                        <div key={idx} className="text-[10px] font-bold" style={{ color: 'var(--text-muted)' }}>{d}</div>
                                                    ))}
                                                </div>

                                                <div className="overflow-hidden relative">
                                                    <AnimatePresence mode="popLayout" initial={false} custom={modalDirection}>
                                                        <motion.div
                                                            key={modalViewDate.toISOString()}
                                                            custom={modalDirection}
                                                            variants={variants}
                                                            initial="enter"
                                                            animate="center"
                                                            exit="exit"
                                                            transition={{ type: "spring", stiffness: 300, damping: 30 }}
                                                            className="grid grid-cols-7 gap-1"
                                                        >
                                                            {modalCalendarDays.map((date, idx) => {
                                                                const isSelected = date?.toDateString() === editingMeeting.date.toDateString();
                                                                const isToday = date?.toDateString() === new Date().toDateString();
                                                                // Past days stay selectable (unlike the public booking calendar) - they
                                                                // just sit back visually, and saving onto one asks for confirmation.
                                                                const isPast = !!date && isPastDay(date);
                                                                return (
                                                                    <button
                                                                        key={idx}
                                                                        type="button"
                                                                        disabled={!date}
                                                                        onClick={() => date && setEditingMeeting({ ...editingMeeting, date })}
                                                                        title={isPast ? 'This day has already passed' : undefined}
                                                                        className={`relative grid place-items-center aspect-square rounded-lg border-none bg-transparent p-0 ${date ? 'cursor-pointer' : 'pointer-events-none'} ${date && !isSelected ? 'hover:bg-black/5 dark:hover:bg-white/10' : ''}`}
                                                                        style={{ opacity: date ? (isPast && !isSelected ? 0.4 : 1) : 0 }}
                                                                    >
                                                                        {isSelected && date && (
                                                                            <motion.span
                                                                                layoutId="modal-selected-day-bg"
                                                                                initial={false}
                                                                                transition={{ type: "spring", stiffness: 500, damping: 40, mass: 1 }}
                                                                                style={{ position: 'absolute', inset: 0, borderRadius: 8, backgroundColor: '#3b82f6', zIndex: 0 }}
                                                                            />
                                                                        )}
                                                                        <span className="relative z-10 text-xs" style={{
                                                                            color: isSelected ? '#fff' : (isToday ? '#3b82f6' : (isDark ? '#fff' : '#000')),
                                                                            fontWeight: isSelected || isToday ? 700 : 500,
                                                                        }}>
                                                                            {date?.getDate()}
                                                                        </span>
                                                                    </button>
                                                                );
                                                            })}
                                                        </motion.div>
                                                    </AnimatePresence>
                                                </div>

                                                {/* Where this edit actually lands, spelled out. */}
                                                <div className="rounded-xl px-3 py-2.5 mt-auto" style={{ background: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}>
                                                    <div className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Moving to</div>
                                                    <div className="text-sm font-bold leading-snug" style={{ color: isDark ? '#fff' : '#000' }}>
                                                        {editingMeeting.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
                                                    </div>
                                                    <div className="text-sm font-semibold" style={{ color: '#3b82f6' }}>{editingMeeting.time}</div>
                                                    {isPastDay(editingMeeting.date) && (
                                                        <div className="text-[11px] font-semibold mt-1.5" style={{ color: '#f59e0b' }}>That day has already passed.</div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Footer: the destructive action kept apart from the two safe ones. */}
                                    <div className="px-5 md:px-7 py-4 border-t flex items-center justify-between gap-3 flex-wrap" style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)', backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)' }}>
                                        <button
                                            type="button"
                                            onClick={() => setConfirmDelete(editingMeeting.id)}
                                            className="inline-flex items-center gap-2 px-3 h-10 rounded-xl text-sm font-bold cursor-pointer transition-colors text-red-500 hover:bg-red-500/10"
                                        >
                                            <Trash2 size={16} />
                                            Cancel session
                                        </button>
                                        <div className="flex items-center gap-2 ml-auto">
                                            <button
                                                type="button"
                                                onClick={() => setEditingMeeting(null)}
                                                className="px-4 h-10 rounded-xl font-bold text-sm cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                                                style={{ color: 'var(--text-muted)' }}
                                            >
                                                Discard
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleSaveMeeting()}
                                                disabled={!editDirty}
                                                className="inline-flex items-center gap-2 px-5 h-10 rounded-xl text-white font-bold text-sm cursor-pointer transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100"
                                                style={{ background: '#3b82f6' }}
                                            >
                                                <Check size={17} strokeWidth={2.5} />
                                                Save changes
                                            </button>
                                        </div>
                                    </div>
                                </motion.div>
                            </motion.div>
                        )}
                    </AnimatePresence>,
                    document.body
                )
    );
}
