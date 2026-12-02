import { AnimatePresence, motion } from 'motion/react';
import { Check, Clock, Mail, MoreVertical, Paperclip, Phone, Reply, Trash2 } from 'lucide-react';
import { PANEL_VARIANTS, SECTION_VARIANTS } from './useCanary';
import type { CanaryView } from './canaryOptions';

export default function CanaryMails({ s }: { s: CanaryView }) {
    const {
        isDark,
        setConfirmDelete,
        emails,
        selectedEmail,
        setSelectedEmail,
        openOptionsId,
        setOpenOptionsId,
        setMenuPos,
        sectionCustom,
        handleReplyEmail,
        containerBg,
        renderAttachmentCard,
    } = s;
    return (
                <motion.div key="mails" custom={sectionCustom} variants={SECTION_VARIANTS} initial="hidden" animate="shown" exit="gone" className="grid grid-cols-1 lg:grid-cols-mail gap-6 md:gap-8 h-full min-h-[600px] max-h-[900px]">
                    {/* Left: Mails List */}
                    <motion.div variants={PANEL_VARIANTS} className="flex flex-col gap-4 p-6 md:p-8 rounded-[24px] md:rounded-[32px] border shadow-sm h-full overflow-hidden"
                        style={{
                            backgroundColor: containerBg,
                            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)',
                            backdropFilter: 'blur(20px)'
                        }}>
                        <div className="flex flex-col gap-2">

                            <h3 className="text-2xl font-bold m-0" style={{ color: isDark ? '#fff' : '#000' }}>Inbox</h3>
                        </div>

                        <div className="flex-1 overflow-y-auto flex flex-col gap-3 pr-1 mr-1 custom-scrollbar">
                            {emails.length > 0 ? (
                                emails.map((email) => (
                                    <div
                                        key={email.id}
                                        onClick={() => setSelectedEmail(email)}
                                        className={`group relative p-3 md:p-4 rounded-xl md:rounded-2xl border transition-all cursor-pointer ${selectedEmail?.id === email.id ? 'shadow-md' : 'hover:translate-x-1 hover:border-gray-300 dark:hover:border-white/20'}`}
                                        style={{
                                            borderColor: selectedEmail?.id === email.id ? 'rgb(59, 130, 246)' : (isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'),
                                            backgroundColor: selectedEmail?.id === email.id ? (isDark ? 'rgba(59, 130, 246, 0.2)' : 'rgba(59, 130, 246, 0.1)') : (isDark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.4)')
                                        }}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex flex-col gap-1 overflow-hidden flex-1 min-w-0">
                                                <h4 className="text-sm font-bold m-0 truncate" style={{ color: isDark ? '#fff' : '#000' }}>{email.name}</h4>
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <Mail size={11} className="opacity-50 shrink-0" />
                                                    <span className="text-[11px] opacity-70 truncate select-all">{email.email}</span>
                                                </div>
                                                {email.number && (
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <Phone size={11} className="opacity-50 shrink-0" />
                                                        <span className="text-[11px] opacity-70 truncate select-all">{email.number}</span>
                                                        {email.whatsapp && (
                                                            <span className="text-[9px] font-bold text-green-500 bg-green-500/10 px-1.5 py-0.5 rounded-full shrink-0">WhatsApp</span>
                                                        )}
                                                    </div>
                                                )}
                                                <p className="m-0 text-[11px] opacity-60 line-clamp-1 mt-0.5">{email.message}</p>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <span className="text-[9px] font-bold opacity-40">{new Date(email.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                                                    {email.attachments.length > 0 && (
                                                        <div className="flex items-center gap-1 text-[9px] font-bold text-blue-500">
                                                            <Paperclip size={10} />
                                                            <span>{email.attachments.length}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Options Menu Button */}
                                            <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        const rect = e.currentTarget.getBoundingClientRect();
                                                        setMenuPos({
                                                            top: rect.bottom + 4,
                                                            right: window.innerWidth - rect.right
                                                        });
                                                        setOpenOptionsId(openOptionsId === email.id ? null : email.id);
                                                    }}
                                                    className={`p-1.5 rounded-lg border-none bg-transparent cursor-pointer transition-all ${openOptionsId === email.id ? 'text-blue-500 bg-blue-500/10' : 'opacity-0 group-hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5'}`}
                                                >
                                                    <MoreVertical size={16} />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="flex-1 flex flex-col items-center justify-center opacity-30 gap-3">
                                    <Mail size={28} />
                                    <span className="text-[10px] font-bold uppercase tracking-widest">No Messages</span>
                                </div>
                            )}
                        </div>
                    </motion.div>

                    {/* Right: Mail View */}
                    <motion.div variants={PANEL_VARIANTS} className="flex flex-col gap-6 p-6 md:p-8 rounded-[24px] md:rounded-[32px] border shadow-sm h-full overflow-hidden"
                        style={{
                            backgroundColor: containerBg,
                            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)',
                            backdropFilter: 'blur(20px)'
                        }}>
                        {selectedEmail ? (
                            <AnimatePresence mode="wait">
                                <motion.div
                                    key={selectedEmail.id}
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -20 }}
                                    transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                                    className="flex flex-col gap-6 h-full overflow-y-auto pr-2 custom-scrollbar"
                                >
                                    {/* Header & Actions */}
                                    <div className="flex flex-col gap-6">
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="flex items-center gap-4">

                                                <div className="flex flex-col gap-1">
                                                    <h2 className="text-xl md:text-2xl font-bold m-0 leading-tight" style={{ color: isDark ? '#fff' : '#000' }}>
                                                        {selectedEmail.name}
                                                    </h2>
                                                    <div className="flex items-center gap-2 text-xs font-medium opacity-50">
                                                        <span>{new Date(selectedEmail.timestamp).toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                                                        <span>•</span>
                                                        <span>{new Date(selectedEmail.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                                                        {selectedEmail.repliedAt && (
                                                            <>
                                                                <span>•</span>
                                                                <span className="inline-flex items-center gap-1 text-emerald-500 opacity-100">
                                                                    <Check size={12} /> Replied
                                                                </span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <button
                                                    onClick={() => handleReplyEmail(selectedEmail)}
                                                    className="p-2.5 md:px-4 md:py-2 rounded-xl bg-blue-500 text-white shadow-lg shadow-blue-500/20 hover:bg-blue-600 active:scale-95 transition-all flex items-center gap-2"
                                                    title="Reply"
                                                >
                                                    <Reply size={18} />
                                                    <span className="hidden md:inline font-bold text-sm">{selectedEmail.repliedAt ? 'Reply again' : 'Reply'}</span>
                                                </button>
                                                <button
                                                    onClick={() => setConfirmDelete(selectedEmail.id)}
                                                    className="p-2.5 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 active:scale-95 transition-all border border-transparent hover:border-red-500/20"
                                                    title="Delete Message"
                                                >
                                                    <Trash2 size={18} />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Metadata Card */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-2xl border"
                                            style={{
                                                backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.5)',
                                                borderColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'
                                            }}
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-black/5 dark:bg-white/5 opacity-70">
                                                    <Mail size={14} />
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="text-[10px] uppercase font-bold opacity-40">Email Address</span>
                                                    <span className="text-sm font-semibold select-all" style={{ color: isDark ? '#fff' : '#000' }}>{selectedEmail.email}</span>
                                                </div>
                                            </div>

                                            {selectedEmail.number && (
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-black/5 dark:bg-white/5 opacity-70">
                                                        <Clock size={14} className="rotate-0" />
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-[10px] uppercase font-bold opacity-40">Phone Number</span>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-sm font-semibold select-all" style={{ color: isDark ? '#fff' : '#000' }}>{selectedEmail.number}</span>
                                                            {selectedEmail.whatsapp && (
                                                                <a
                                                                    href={`https://wa.me/${selectedEmail.number.replace(/\D/g, '')}`}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="px-1.5 py-0.5 rounded bg-green-500/15 text-green-500 text-[9px] font-black uppercase tracking-wider border border-green-500/20 hover:bg-green-500/25 transition-colors cursor-pointer no-underline"
                                                                    title="Chat on WhatsApp"
                                                                >
                                                                    WA
                                                                </a>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="my-2 h-[1px] w-full bg-gradient-to-r from-transparent via-black/5 dark:via-white/10 to-transparent" />

                                    {/* Message Body */}
                                    <div className="flex flex-col gap-2">
                                        <span className="text-[10px] font-black uppercase tracking-[0.2em] opacity-40 ml-1">Message Content</span>
                                        <div className="p-4 md:p-6 rounded-[24px]" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)' }}>
                                            <p className="m-0 text-sm md:text-base leading-loose whitespace-pre-wrap font-medium opacity-90" style={{ color: isDark ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.8)' }}>
                                                {selectedEmail.message}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Attachments */}
                                    {selectedEmail.attachments.length > 0 && (
                                        <div className="flex flex-col gap-4 mt-2">
                                            <div className="flex items-center justify-between pb-2 border-b border-dashed" style={{ borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }}>
                                                <div className="flex items-center gap-2">
                                                    <Paperclip size={16} className="text-blue-500" />
                                                    <span className="text-xs font-black uppercase tracking-widest opacity-60">
                                                        Attachments ({selectedEmail.attachments.length})
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap gap-3">
                                                {selectedEmail.attachments.map(renderAttachmentCard)}
                                            </div>
                                        </div>
                                    )}
                                </motion.div>
                            </AnimatePresence>
                        ) : (
                            <div className="flex-1 flex flex-col items-center justify-center opacity-30 gap-3">
                                <Mail size={48} />
                                <span className="text-sm font-bold uppercase tracking-widest">Select a message to view</span>
                            </div>
                        )}
                    </motion.div>
                </motion.div>
    );
}
