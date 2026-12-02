import { AnimatePresence, motion } from 'motion/react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, Mail, Plus, Trash2, Video } from 'lucide-react';
import { PERSONAL_CATEGORY } from '../../lib/categories';
import { CategoryBadge, ViaBadge } from './Badges';
import { MONTHS, PANEL_VARIANTS, SECTION_VARIANTS } from './useCanary';
import type { CanaryView } from './canaryOptions';

export default function CanaryBookings({ s }: { s: CanaryView }) {
    const {
        isDark,
        viewDate,
        selectedDate,
        setSelectedDate,
        direction,
        setViewingMeeting,
        belowLg,
        narrow,
        setConfirmDelete,
        categories,
        setCategoryFilter,
        sectionCustom,
        calendarDays,
        changeMonth,
        allCategories,
        categoryOf,
        activeFilter,
        visibleMeetings,
        selectedDayMeetings,
        handleAddNew,
        variants,
        containerBg,
    } = s;
    return (
                <motion.div key="bookings" custom={sectionCustom} variants={SECTION_VARIANTS} initial="hidden" animate="shown" exit="gone" className="grid grid-cols-1 lg:grid-cols-canary gap-8" style={{ alignItems: belowLg ? 'start' : 'stretch' }}>
                    {/* Left: Calendar Component */}
                    <motion.div variants={PANEL_VARIANTS} className="w-full h-fit flex flex-col gap-4 min-[460px]:gap-6 p-4 min-[460px]:p-8 rounded-[24px] min-[460px]:rounded-[32px] border shadow-sm relative overflow-visible"
                        style={{
                            backgroundColor: containerBg,
                            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)',
                            backdropFilter: 'blur(20px)'
                        }}>
                        <div className="absolute top-0 right-0 w-64 h-64 bg-blue-500/5 blur-[100px] rounded-full" />

                        {/* Integrated Navigation Inside Box */}
                        <div className="flex items-center justify-between relative z-10 mb-4">
                            <div className="flex flex-col">
                                <div className="flex items-center gap-4">
                                    <h3 className="text-2xl font-bold m-0" style={{ color: isDark ? '#fff' : '#000' }}>
                                        {MONTHS[viewDate.getMonth()]} {viewDate.getFullYear()}
                                    </h3>

                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <button onClick={() => changeMonth(-1)} className="w-8 h-8 flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 rounded-lg transition-all border border-transparent hover:border-white/5" style={{ color: isDark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)' }}>
                                    <ChevronLeft size={16} />
                                </button>
                                <button onClick={() => changeMonth(1)} className="w-8 h-8 flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 rounded-lg transition-all border border-transparent hover:border-white/5" style={{ color: isDark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)' }}>
                                    <ChevronRight size={16} />
                                </button>
                            </div>
                        </div>

                        {/* Day Headers */}
                        <div className="grid grid-cols-7 gap-1 md:gap-2">
                            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, idx) => (
                                <div key={idx} className="text-center text-[10px] md:text-[11px] font-bold tracking-widest opacity-40" style={{ color: isDark ? '#fff' : '#000' }}>
                                    {day}
                                </div>
                            ))}
                        </div>

                        {/* Calendar Grid */}
                        <div className="relative mt-4">
                            <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                                <motion.div
                                    key={viewDate.toISOString()}
                                    custom={direction}
                                    variants={variants}
                                    initial="enter"
                                    animate="center"
                                    exit="exit"
                                    transition={{ type: "spring", stiffness: 300, damping: 30 }}
                                    className="grid grid-cols-7 gap-1 md:gap-3 w-full"
                                >
                                    {calendarDays.map((date, idx) => {
                                        const isSelected = date?.toDateString() === selectedDate.toDateString();
                                        const isToday = date?.toDateString() === new Date().toDateString();
                                        const dayMeetings = date ? visibleMeetings.filter(m => m.date.toDateString() === date.toDateString()) : [];

                                        return (
                                            <div
                                                key={idx}
                                                onClick={() => date && setSelectedDate(date)}
                                                // Slightly landscape rather than square: six rows of square cells at
                                                // this column width made the month taller than a laptop viewport, so
                                                // the whole page picked up a scrollbar and clipped the button below.
                                                // The ratio still scales with the panel, so nothing is hard-coded.
                                                style={{ aspectRatio: '1 / 0.82' }}
                                                className={`relative rounded-xl md:rounded-2xl transition-all duration-200 cursor-pointer flex flex-col items-center justify-center gap-0.5 md:gap-1
                                                ${date ? 'hover:scale-[1.02] active:scale-95' : 'opacity-0 pointer-events-none'}
                                                ${!isSelected ? 'hover:bg-black/5 dark:hover:bg-white/5' : ''}
                                            `}
                                            >
                                                {isSelected && date && (
                                                    <motion.div
                                                        layoutId="main-selected-day-bg"
                                                        initial={false}
                                                        transition={{ type: "spring", stiffness: 500, damping: 40, mass: 1 }}
                                                        style={{
                                                            position: 'absolute', inset: 0,
                                                            borderRadius: 12,
                                                            backgroundColor: 'rgb(59, 130, 246)',
                                                            boxShadow: '0 4px 12px -2px rgba(59, 130, 246, 0.5)',
                                                            zIndex: 0
                                                        }}
                                                    />
                                                )}
                                                {date && (
                                                    <>
                                                        <span className={`text-sm md:text-lg font-bold relative z-10 ${isSelected ? 'text-white' : isToday ? 'text-blue-500' : ''}`} style={{ color: !isSelected && !isToday ? (isDark ? '#fff' : '#000') : undefined }}>
                                                            {date.getDate()}
                                                        </span>

                                                        <div className="flex gap-0.5 md:gap-1 justify-center relative z-10">
                                                            {dayMeetings.slice(0, narrow ? 1 : 3).map((m) => (
                                                                <div
                                                                    key={m.id}
                                                                    className="w-1 h-1 rounded-full"
                                                                    style={{ backgroundColor: isSelected ? 'rgba(255,255,255,0.5)' : categoryOf(m).color }}
                                                                />
                                                            ))}
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })}
                                </motion.div>
                            </AnimatePresence>
                        </div>
                    </motion.div>

                    {/* Meeting List - Right Panel */}
                    <motion.div variants={PANEL_VARIANTS} className="flex flex-col gap-4 min-[460px]:gap-6 p-4 min-[460px]:p-8 rounded-[24px] min-[460px]:rounded-[32px] border shadow-sm min-h-0"
                        style={{
                            backgroundColor: containerBg,
                            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)',
                            backdropFilter: 'blur(20px)'
                        }}>
                        <div className="flex flex-col gap-3">

                            <h3 className="text-2xl font-bold m-0" style={{ color: isDark ? '#fff' : '#000' }}>
                                {selectedDate.toLocaleDateString('default', { weekday: 'long', day: 'numeric', month: 'short' })}
                            </h3>

                            {/* Only worth showing once there's something to filter BY. */}
                            {categories.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    {[{ id: 'all', name: 'All', color: PERSONAL_CATEGORY.color }, ...allCategories].map(c => {
                                        const on = activeFilter === c.id;
                                        return (
                                            <button
                                                key={c.id}
                                                type="button"
                                                onClick={() => setCategoryFilter(c.id)}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors"
                                                style={on
                                                    ? { background: `${c.color}26`, color: c.color }
                                                    : { background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)', color: 'var(--text-muted)' }}
                                            >
                                                {c.id !== 'all' && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: c.color }} />}
                                                {c.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-2" style={{
                            scrollbarWidth: 'thin',
                            scrollbarColor: isDark ? 'rgba(255,255,255,0.2) transparent' : 'rgba(0,0,0,0.1) transparent'
                        }}>
                            {selectedDayMeetings.length > 0 ? (
                                selectedDayMeetings.map((meeting) => (
                                    <div
                                        key={meeting.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => setViewingMeeting(meeting)}
                                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setViewingMeeting(meeting); } }}
                                        className="group p-4 rounded-2xl border transition-all hover:translate-x-1 cursor-pointer"
                                        style={{
                                            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)',
                                            backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.4)'
                                        }}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                                                <h4 className="text-sm font-bold m-0 truncate" style={{ color: isDark ? '#fff' : '#000' }}>{meeting.title}</h4>
                                                {meeting.email && (
                                                    <div className="flex items-center gap-1.5 min-w-0" style={{ color: isDark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)' }}>
                                                        <Mail size={11} className="opacity-60 shrink-0" />
                                                        <span className="text-[11px] truncate">{meeting.email}</span>
                                                    </div>
                                                )}
                                                <div className="flex items-center gap-2 text-[11px] font-medium flex-wrap" style={{ color: isDark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)' }}>
                                                    <div className="flex items-center gap-1.5 p-1 rounded-md bg-black/5 dark:bg-white/5">
                                                        <Clock size={12} className="opacity-70" />
                                                        <span>{meeting.time}</span>
                                                    </div>
                                                    {meeting.link && (
                                                        <div className="flex items-center gap-1.5 p-1 rounded-md text-blue-500 bg-blue-500/10">
                                                            <Video size={12} />
                                                            <span className="font-semibold">Meet link</span>
                                                        </div>
                                                    )}
                                                    {meeting.category && <CategoryBadge cat={categoryOf(meeting)} />}
                                                    {meeting.via && <ViaBadge via={meeting.via} />}
                                                </div>
                                                <span className="text-[11px] opacity-40 italic font-normal line-clamp-1">{meeting.reason || 'No description'}</span>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <button
                                                    onClick={() => setConfirmDelete(meeting.id)}
                                                    className="p-2 hover:bg-red-500/10 rounded-lg transition-all group/del"
                                                    aria-label="Delete session"
                                                >
                                                    <Trash2 size={14} className="text-red-500/60 group-hover/del:text-red-500" />
                                                </button>
                                                <ChevronRight size={16} className="opacity-30 group-hover:opacity-70 group-hover:translate-x-0.5 transition-all" style={{ color: isDark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)' }} />
                                            </div>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="flex-1 flex flex-col items-center justify-center opacity-30 gap-3">
                                    <CalendarIcon size={28} />
                                    <span className="text-[10px] md:text-xs font-bold uppercase tracking-widest">No Sessions</span>
                                </div>
                            )}
                        </div>

                        <button
                            onClick={handleAddNew}
                            className="w-full py-3 md:py-4 rounded-xl font-bold text-white text-xs md:text-sm flex items-center justify-center gap-2 shadow-lg transition-all hover:scale-[1.02] active:scale-[0.98]"
                            style={{ background: 'linear-gradient(135deg, #1A1A1A 0%, #333333 100%)', boxShadow: '0 8px 30px rgba(0,0,0,0.2)' }}
                        >
                            <Plus size={16} />
                            CREATE NEW SESSION
                        </button>
                    </motion.div>
                </motion.div>
    );
}
