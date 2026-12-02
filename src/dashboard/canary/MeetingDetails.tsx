import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar as CalendarIcon, Clock, Edit2, Mail, Trash2, Video, X } from 'lucide-react';
import { CategoryBadge } from './Badges';
import type { CanaryView } from './canaryOptions';

export default function MeetingDetails({ s }: { s: CanaryView }) {
    const {
        isDark,
        viewingMeeting,
        setViewingMeeting,
        setConfirmDelete,
        categoryOf,
        handleReschedule,
    } = s;
    return (
                typeof document !== 'undefined' && createPortal(
                    <AnimatePresence mode="wait">
                        {viewingMeeting && (
                            <motion.div
                                key="canary-view-overlay"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/40 backdrop-blur-sm p-2 md:p-4"
                            >
                                <div className="absolute inset-0" onClick={() => setViewingMeeting(null)} />
                                <motion.div
                                    key="canary-view-content"
                                    initial={{ scale: 0.9, opacity: 0, y: 20 }}
                                    animate={{ scale: 1, opacity: 1, y: 0 }}
                                    exit={{ scale: 0.9, opacity: 0, y: 20 }}
                                    className="relative w-full max-w-lg rounded-2xl md:rounded-[32px] overflow-hidden flex flex-col shadow-2xl max-h-[95vh]"
                                    style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.95)' : 'rgba(255,255,255,0.95)', border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}` }}
                                >
                                    {/* Header */}
                                    <div className="p-5 md:p-6 border-b flex items-center justify-between gap-3" style={{ borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }}>
                                        <div className="flex items-center gap-3 min-w-0">
                                            <span className="grid place-items-center shrink-0 rounded-2xl" style={{ width: 44, height: 44, background: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                                                <CalendarIcon size={22} />
                                            </span>
                                            <div className="min-w-0">
                                                <h3 className="text-lg font-bold m-0 truncate" style={{ color: isDark ? '#fff' : '#000' }}>{viewingMeeting.title}</h3>
                                                <p className="text-[11px] font-semibold uppercase tracking-wider m-0" style={{ color: 'var(--text-muted)' }}>Booking details</p>
                                            </div>
                                        </div>
                                        <button onClick={() => setViewingMeeting(null)} className="p-2 hover:bg-black/5 dark:hover:bg-white/5 rounded-lg transition-colors shrink-0" style={{ color: isDark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)' }} aria-label="Close">
                                            <X size={18} />
                                        </button>
                                    </div>

                                    {/* Body */}
                                    <div className="p-5 md:p-6 flex flex-col gap-5 overflow-y-auto custom-scrollbar">
                                        {viewingMeeting.email && (
                                            <div className="flex flex-col gap-1">
                                                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Email</span>
                                                <a href={`mailto:${viewingMeeting.email}`} className="text-sm font-semibold hover:text-blue-500 transition-colors break-all select-all inline-flex items-center gap-2" style={{ color: isDark ? '#fff' : '#000' }}>
                                                    <Mail size={14} className="opacity-60 shrink-0" />
                                                    {viewingMeeting.email}
                                                </a>
                                            </div>
                                        )}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                            <div className="flex flex-col gap-1">
                                                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Date</span>
                                                <span className="text-sm font-semibold" style={{ color: isDark ? '#fff' : '#000' }}>{viewingMeeting.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                                            </div>
                                            <div className="flex flex-col gap-1">
                                                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Time</span>
                                                <span className="text-sm font-semibold inline-flex items-center gap-2" style={{ color: isDark ? '#fff' : '#000' }}><Clock size={14} className="opacity-60 shrink-0" />{viewingMeeting.time}</span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1.5 items-start">
                                            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Category</span>
                                            <CategoryBadge cat={categoryOf(viewingMeeting)} size="md" />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>What it&apos;s for</span>
                                            <span className="text-sm leading-relaxed" style={{ color: isDark ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.85)' }}>{viewingMeeting.reason || 'No description provided.'}</span>
                                        </div>
                                        {viewingMeeting.link && (
                                            <a href={viewingMeeting.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors self-start no-underline" style={{ background: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                                                <Video size={16} /> Join meeting
                                            </a>
                                        )}
                                    </div>

                                    {/* Footer actions */}
                                    <div className="p-5 md:p-6 border-t flex items-center justify-between gap-3" style={{ borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }}>
                                        <button
                                            type="button"
                                            onClick={() => { const id = viewingMeeting.id; setViewingMeeting(null); setConfirmDelete(id); }}
                                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer transition-colors"
                                            style={{ border: '1px solid rgba(239,68,68,0.4)', color: '#ef4444' }}
                                        >
                                            <Trash2 size={16} /> Delete
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => { const m = viewingMeeting; setViewingMeeting(null); handleReschedule(m); }}
                                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold cursor-pointer transition-all"
                                            style={{ background: '#3b82f6', color: '#fff' }}
                                        >
                                            <Edit2 size={16} /> Edit
                                        </button>
                                    </div>
                                </motion.div>
                            </motion.div>
                        )}
                    </AnimatePresence>,
                    document.body
                )
    );
}
