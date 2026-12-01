import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Calendar as CalendarIcon, Clock, Mail, Reply, Trash2 } from 'lucide-react';
import Alert from '../../ui/Alert';
import MConfirmModal from '../ConfirmModal';
import MContact from '../../home/contact/Contact';
import MReply from './Reply';
import LoadingCurtain from '../../ui/LoadingCurtain';
import MailFailures from './MailFailures';
import CanaryBookings from './CanaryBookings';
import CanaryMails from './CanaryMails';
import MeetingDetails from './MeetingDetails';
import MeetingEditor from './MeetingEditor';
import AttachmentPreview from './AttachmentPreview';
import { useCanary } from './useCanary';
import { canaryOptions } from './canaryOptions';

const DCanary = () => {
    const state = useCanary();


    const s = canaryOptions(state);
    const {
        isDark,
        isLoading,
        editingMeeting,
        setEditingMeeting,
        isBookingOpen,
        setIsBookingOpen,
        meetings,
        alert,
        showAlert,
        hideAlert,
        confirmDelete,
        setConfirmDelete,
        confirmDeleteCat,
        setConfirmDeleteCat,
        confirmPastSave,
        setConfirmPastSave,
        activeSection,
        emails,
        replyTo,
        setReplyTo,
        openOptionsId,
        setOpenOptionsId,
        menuPos,
        handleTabChange,
        sectionCustom,
        handleDelete,
        handleSaveMeeting,
        handleDeleteEmail,
        handleReplyEmail,
        markReplied,
        deleteCategory,
        hoursEditor,
    } = s;
    return (
        <div className="w-full h-full flex flex-col gap-6" style={{ opacity: 1 }}>
            <LoadingCurtain open={isLoading} portal />
            {/* Header Navbar */}
            <div className="glass-surface p-1.5 rounded-xl flex gap-2 overflow-x-auto shrink-0 w-fit self-center min-[960px]:self-start">
                <button
                    onClick={() => handleTabChange('bookings')}
                    className={`
                        flex items-center gap-2 px-5 py-2.5 rounded-lg border-none cursor-pointer font-sans font-bold text-sm whitespace-nowrap transition-all
                        ${activeSection === 'bookings' ? 'bg-blue-500/15 text-blue-500' : 'bg-transparent text-gray-500 hover:bg-blue-500/10 hover:text-blue-500 dark:text-gray-400 dark:hover:text-blue-400'}
                    `}
                >
                    <CalendarIcon size={16} />
                    <span className="hidden sm:inline">Bookings</span>
                </button>
                <button
                    onClick={() => handleTabChange('mails')}
                    className={`
                        flex items-center gap-2 px-5 py-2.5 rounded-lg border-none cursor-pointer font-sans font-bold text-sm whitespace-nowrap transition-all
                        ${activeSection === 'mails' ? 'bg-blue-500/15 text-blue-500' : 'bg-transparent text-gray-500 hover:bg-blue-500/10 hover:text-blue-500 dark:text-gray-400 dark:hover:text-blue-400'}
                    `}
                >
                    <Mail size={16} />
                    <span className="hidden sm:inline">Mails</span>
                    {emails.length > 0 && (
                        <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${activeSection === 'mails' ? 'bg-blue-500 text-white' : 'bg-gray-200 text-gray-600 dark:bg-white/20 dark:text-white'}`}>
                            {emails.length}
                        </span>
                    )}
                </button>
                <button
                    onClick={() => handleTabChange('hours')}
                    className={`
                        flex items-center gap-2 px-5 py-2.5 rounded-lg border-none cursor-pointer font-sans font-bold text-sm whitespace-nowrap transition-all
                        ${activeSection === 'hours' ? 'bg-blue-500/15 text-blue-500' : 'bg-transparent text-gray-500 hover:bg-blue-500/10 hover:text-blue-500 dark:text-gray-400 dark:hover:text-blue-400'}
                    `}
                >
                    <Clock size={16} />
                    <span className="hidden sm:inline">Options</span>
                </button>
            </div>

            {/* Mail the functions gave up on; renders nothing while all of it went out. */}
            <MailFailures isDark={isDark} showAlert={showAlert} />

            {/* A section enters only when the owner switches to it. On the tab's first
                paint it is already in place: the dashboard fades the whole tab in once, and
                a second entrance on top of that was the double animation. */}
            <AnimatePresence mode="wait" initial={false} custom={sectionCustom}>
            {activeSection === 'hours' ? hoursEditor : activeSection === 'bookings' ? (
                // alignItems is set here rather than through lg:items-stretch so the
                // bookings column always matches the calendar beside it. The calendar is
                // a fixed 6-row month, so that height never moves - which is what stops
                // the panel growing and shrinking as you step between an empty day and a
                // busy one. Inline because this file's responsive variants lose to their
                // own base class (see the grid-cols note in the modal).
                <CanaryBookings key="bookings" s={s} />
            ) : (
                /* Mails Section */
                <CanaryMails key="mails" s={s} />
            )
            }
            </AnimatePresence>

            {/* Meeting details (info-first; Edit hands off to the edit modal) */}
            <MeetingDetails s={s} />

            {/* Modal */}
            <MeetingEditor s={s} />

            {/* Confirmation & Feedback */}
            {/* Guard on .show, not on the object: useSafeAlert keeps the last alert in state
                and only flips `show` to false, so `{alert && ...}` left the toast mounted for
                good - and a mounted toast keeps re-running its own exit animation. */}
            {alert?.show && <Alert type={alert.type} message={alert.message} onClose={() => hideAlert()} duration={alert.duration ?? 4000} />}
            <MConfirmModal
                isOpen={!!confirmDelete}
                title={activeSection === 'mails' ? "Delete Message" : "Cancel Session"}
                message={activeSection === 'mails'
                    ? "Are you sure you want to delete this message? This action cannot be undone."
                    : "Are you sure you want to cancel this session? This action cannot be undone."
                }
                type="danger"
                confirmText={activeSection === 'mails' ? "Delete Message" : "Cancel Session"}
                onConfirm={() => {
                    if (confirmDelete) {
                        if (activeSection === 'mails') {
                            handleDeleteEmail(confirmDelete);
                        } else {
                            const meeting = meetings.find(m => m.id === confirmDelete);
                            handleDelete(confirmDelete, meeting);
                            setConfirmDelete(null);
                            setEditingMeeting(null);
                        }
                    }
                }}
                onClose={() => setConfirmDelete(null)}
            />

            <MConfirmModal
                isOpen={!!confirmDeleteCat}
                title="Delete category"
                message={confirmDeleteCat
                    ? `Delete "${confirmDeleteCat.name}"? ${meetings.filter(m => m.category === confirmDeleteCat.id).length} booking(s) using it will go back to Personal. The bookings themselves are kept.`
                    : ''}
                type="danger"
                confirmText="Delete category"
                onConfirm={() => {
                    if (confirmDeleteCat) deleteCategory(confirmDeleteCat);
                    setConfirmDeleteCat(null);
                }}
                onClose={() => setConfirmDeleteCat(null)}
            />

            {/* Rescheduling backwards in time - allowed, but never by accident. */}
            <MConfirmModal
                isOpen={confirmPastSave}
                title="Reschedule to a past date"
                message={editingMeeting
                    ? `${editingMeeting.date.toLocaleDateString('default', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} at ${editingMeeting.time} has already passed. Save this session there anyway?`
                    : ''}
                type="warning"
                confirmText="Reschedule anyway"
                onConfirm={() => {
                    setConfirmPastSave(false);
                    handleSaveMeeting(true);
                }}
                onClose={() => setConfirmPastSave(false)}
            />

            {/* Specialized Booking Modal */}
            {isBookingOpen && (
                <MContact
                    onClose={() => setIsBookingOpen(false)}
                    initialTab="meeting"
                    hideTabs={true}
                />
            )}

            <AnimatePresence>
                {replyTo && (
                    <MReply
                        email={replyTo}
                        isDark={isDark}
                        onClose={() => setReplyTo(null)}
                        onSent={() => markReplied(replyTo.id)}
                        notify={(message, type) => showAlert({ type, message })}
                    />
                )}
            </AnimatePresence>

            {/* Email Options Menu Portal & Attachment Preview (Omitted for brevity as they are unchanged) */}
            {
                openOptionsId && createPortal(
                    <>
                        <div
                            className="fixed inset-0 z-[999]"
                            onClick={() => setOpenOptionsId(null)}
                        />
                        <div className="fixed z-[1000] glass-panel min-w-[140px] p-2 animate-pop flex flex-col gap-1 shadow-2xl" style={{
                            top: `${menuPos.top}px`,
                            right: `${menuPos.right}px`,
                            borderRadius: '16px',
                            backgroundColor: isDark ? 'rgba(10, 10, 12, 0.95)' : 'rgba(255, 255, 255, 0.95)',
                            border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.1)',
                            backdropFilter: 'blur(20px)'
                        }}>
                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const email = emails.find(e => e.id === openOptionsId);
                                    if (email) handleReplyEmail(email);
                                }}
                                className="w-full text-left flex items-center gap-2 bg-transparent border-none cursor-pointer rounded-lg text-sm p-2.5 transition-colors"
                                style={{
                                    color: isDark ? '#60a5fa' : '#2563eb',
                                    fontFamily: "'Inter', sans-serif"
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = isDark ? 'rgba(59, 130, 246, 0.1)' : 'rgba(37, 99, 235, 0.05)'}
                                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            >
                                <Reply size={16} /> Reply
                            </button>

                            <div className="mx-2 my-0.5 h-[1px]" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }} />

                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDelete(openOptionsId);
                                    setOpenOptionsId(null);
                                }}
                                className="w-full text-left flex items-center gap-2 bg-transparent border-none cursor-pointer rounded-lg text-sm p-2.5 transition-colors"
                                style={{
                                    color: 'rgb(239, 68, 68)',
                                    fontFamily: "'Inter', sans-serif"
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = isDark ? 'rgba(239, 68, 68, 0.1)' : 'rgba(239, 68, 68, 0.05)'}
                                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            >
                                <Trash2 size={16} /> Delete
                            </button>
                        </div>
                    </>,
                    document.body
                )
            }

            <AttachmentPreview s={s} />
        </div >
    );
};

export default DCanary;
