import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion, type Variants } from 'motion/react';
import { BookOpen, Clock, ExternalLink, FileText, ImageIcon, Tags, Video } from 'lucide-react';
import { collection, deleteDoc, deleteField, doc, onSnapshot, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import app, { db } from '../../lib/firebase';
import { AvailabilityConfig, buildHostSlots, DEFAULT_AVAILABILITY, parseAvailabilityConfig } from '../../lib/availability';
import { CATEGORY_COLORS, categoryKey, findCategory, MAX_CATEGORY_NAME, MeetingCategory, parseCategories, PERSONAL_CATEGORY } from '../../lib/categories';
import useSafeAlert from '../../hooks/useSafeAlert';
import useTheme from '../../hooks/useTheme';
import useMediaQuery from '../../hooks/useMediaQuery';
import { BELOW_LG_QUERY } from '../breakpoints';
import { EASE } from '../motion';
import { hostZone, type HostZone, isoInstant, MEETING_MS, meetingLength, zoneRecord } from '../../lib/bookingRules';
import { COLLECTIONS } from '../../lib/collections';
import { calendarErrorText, cancelRequest, meetingStart, slotOccupied, slotOnHostClock } from './meetings';

// Local Functions handle (lazy Dashboard chunk) - keeps firebase/functions out of eager.
export const functions = getFunctions(app);


export type OptionsTab = 'hours' | 'categories' | 'book';
export const OPTIONS_TABS: { key: OptionsTab; label: string; icon: typeof Clock }[] = [
    { key: 'hours', label: 'Working hours', icon: Clock },
    { key: 'categories', label: 'Categories', icon: Tags },
    { key: 'book', label: 'Book page', icon: BookOpen },
];

export interface Attachment {
    name: string;
    url: string;
}

export interface Meeting {
    id: string;
    title: string;
    /** "hh:mm AM/PM" on the owner's clock, worked out from `startMs` for display. */
    time: string;
    /** The owner's calendar day, as a local Date at midnight. */
    date: Date;
    /** When it starts: the stored UTC instant. */
    startMs: number;
    /** How long it runs: an hour unless it stores its own end (the MCP can book other lengths). */
    lengthMs: number;
    email?: string;
    link?: string;
    reason?: string;
    userTimezone?: number;
    googleEventId?: string;
    /** Category id. Absent = Personal, which is where every guest booking lands. */
    category?: string;
    /** Where a guest booked it: the /book page or the contact modal. Absent = older, or added here. */
    via?: 'book' | 'contact';
}

export interface Email {
    id: string;
    name: string;
    email: string;
    message: string;
    number: string;
    whatsapp: boolean;
    timestamp: number;
    attachments: Attachment[];
    repliedAt?: number;
}

/** A CanaryMeetings document. */
export interface MeetingData {
    Name?: string;
    /** UTC ISO instant. */
    start?: string;
    Email?: string;
    MeetingLink?: string;
    "What For"?: string;
    UserTimezone?: number;
    GoogleEventId?: string;
    Category?: string;
    Via?: string;
}

/** A CanaryMessages document. */
export interface EmailData {
    Name: string;
    Email: string;
    Message: string;
    Number: string;
    Whatsapp: boolean;
    Timestamp: number;
    "Files Attached"?: Attachment[];
    RepliedAt?: number;
}

export const TIME_OPTIONS = [
    "09:00 AM", "10:00 AM", "11:00 AM", "12:00 PM",
    "02:00 PM", "03:00 PM", "04:00 PM", "05:00 PM"
];

export const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

// Section switch: the section slides in the way the owner moved (custom = direction) and
// its panels follow a beat apart. Calm, as the old anime timeline was.
export const SECTION_VARIANTS: Variants = {
    hidden: (d: number) => ({ opacity: 0, x: d * 50 }),
    shown: { opacity: 1, x: 0, transition: { duration: 0.3, ease: EASE.outExpo, delayChildren: 0.02, staggerChildren: 0.03 } },
    gone: (d: number) => ({ opacity: 0, x: -d * 30, transition: { duration: 0.15, ease: EASE.inQuad } }),
};
export const PANEL_VARIANTS: Variants = {
    hidden: { opacity: 0, y: 20, scale: 0.99 },
    shown: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.45, ease: EASE.outExpo } },
};

// True when `d` falls on a day that has already passed (midnight-to-midnight, local).
// Rescheduling into one is allowed here - a session can genuinely be logged after the
// fact - but it goes through a confirmation first, since it is never what a misclick
// on the month arrows was meant to do.
export const isPastDay = (d: Date) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = new Date(d);
    day.setHours(0, 0, 0, 0);
    return day < today;
};

export function useCanary() {
    // Everything below that animates layout falls back to an instant change here.
    const reduceMotion = useReducedMotion();
    // Options tab: which section the floating bar at the bottom has picked.
    const [optionsTab, setOptionsTab] = useState<OptionsTab>('hours');
    const [optionsDir, setOptionsDir] = useState(0);
    const switchOptionsTab = (key: OptionsTab) => {
        if (key === optionsTab) return;
        const idx = (k: OptionsTab) => OPTIONS_TABS.findIndex(t => t.key === k);
        setOptionsDir(idx(key) > idx(optionsTab) ? 1 : -1);
        setOptionsTab(key);
    };
    const isDark = useTheme();
    const [viewDate, setViewDate] = useState(new Date());
    const [selectedDate, setSelectedDate] = useState<Date>(new Date());
    const [direction, setDirection] = useState(0);
    const [isLoading, setIsLoading] = useState(false);

    const [editingMeeting, setEditingMeeting] = useState<Meeting | null>(null);
    const [viewingMeeting, setViewingMeeting] = useState<Meeting | null>(null);
    const [isBookingOpen, setIsBookingOpen] = useState(false);
    const [modalDirection, setModalDirection] = useState(0);
    const [modalViewDate, setModalViewDate] = useState(new Date());
    const belowLg = useMediaQuery(BELOW_LG_QUERY);
    const narrow = useMediaQuery('(max-width: 419px)');
    const wideModal = useMediaQuery('(min-width: 820px)');
    const [meetingDocs, setMeetingDocs] = useState<Array<{ id: string; data: MeetingData }>>([]);
    // The owner's clock (an IANA zone, or a fixed offset for an older Availability doc).
    // Until Availability loads, this machine's own offset stands in.
    const [hostClock, setHostClock] = useState<HostZone>(() => -(new Date().getTimezoneOffset() / 60));
    // Each meeting's stored instant, shown on the owner's clock. A meeting without a
    // readable `start` is left out rather than shown at a made-up time.
    const meetings = useMemo(() => meetingDocs
        .map(({ id, data: m }): Meeting | null => {
            const slot = slotOnHostClock(m.start, hostClock);
            if (!slot) return null;
            return {
                id,
                title: m.Name || 'Untitled Session',
                time: slot.time,
                date: slot.date,
                startMs: slot.startMs,
                lengthMs: meetingLength(m) ?? MEETING_MS,
                email: m.Email,
                link: m.MeetingLink,
                reason: m["What For"],
                userTimezone: m.UserTimezone || -(new Date().getTimezoneOffset() / 60),
                googleEventId: m.GoogleEventId,
                category: typeof m.Category === 'string' ? m.Category : undefined,
                via: m.Via === 'book' || m.Via === 'contact' ? m.Via : undefined
            };
        })
        .filter((m): m is Meeting => m !== null)
        .sort((a, b) => a.startMs - b.startMs), [meetingDocs, hostClock]);
    const { alert, showAlert, hideAlert } = useSafeAlert(4000);
    const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
    // Owner-defined meeting categories (Options tab) + the filter over the bookings
    // list. Personal is not in here - it's the built-in fallback for an unset one.
    const [categories, setCategories] = useState<MeetingCategory[]>([]);
    const [categoryFilter, setCategoryFilter] = useState<string>('all');
    const [newCatName, setNewCatName] = useState('');
    const [newCatColor, setNewCatColor] = useState<string>(CATEGORY_COLORS[1]);
    const [editingCatId, setEditingCatId] = useState<string | null>(null);
    const [editCatName, setEditCatName] = useState('');
    const [editCatColor, setEditCatColor] = useState<string>(CATEGORY_COLORS[1]);
    const [catBusy, setCatBusy] = useState(false);
    const [confirmDeleteCat, setConfirmDeleteCat] = useState<MeetingCategory | null>(null);
    // Set when a reschedule lands on a day that has already passed: holds the save until
    // the owner confirms it, so a stray click on a past day can't silently move a session.
    const [confirmPastSave, setConfirmPastSave] = useState(false);
    const [previewAttachment, setPreviewAttachment] = useState<Attachment | null>(null);

    // Section state
    const [activeSection, setActiveSection] = useState<'bookings' | 'mails' | 'hours'>('bookings');
    // Working-hours editor state (Hours tab). availDirtyRef guards the live snapshot
    // from clobbering in-progress edits before they're saved.
    const [availDraft, setAvailDraft] = useState<AvailabilityConfig>(DEFAULT_AVAILABILITY);
    const [availDirty, setAvailDirty] = useState(false);
    const availDirtyRef = useRef(false);
    const [availSaving, setAvailSaving] = useState(false);
    const [emails, setEmails] = useState<Email[]>([]);
    const [selectedEmail, setSelectedEmail] = useState<Email | null>(null);
    const [replyTo, setReplyTo] = useState<Email | null>(null);
    const [openOptionsId, setOpenOptionsId] = useState<string | null>(null);
    const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });

    // Section switch direction: 1 slides the next section in from the right.
    const [sectionDir, setSectionDir] = useState(0);

    // Firestore Integration: one document per meeting and per message; the categories
    // stay a map on Settings/Canary.
    useEffect(() => {
        const onError = (what: string) => (err: unknown) => {
            console.warn(`[Connection] Canary ${what} sync error:`, err);
            if (!navigator.onLine) console.warn("User is offline");
        };
        const unsubMeetings = onSnapshot(collection(db, COLLECTIONS.meetings), (snap) => {
            setMeetingDocs(snap.docs.map((d) => ({ id: d.id, data: d.data() as MeetingData })));
        }, onError('meetings'));
        const unsubMessages = onSnapshot(collection(db, COLLECTIONS.messages), (snap) => {
            setEmails(snap.docs.map((d) => {
                const e = d.data() as EmailData;
                return {
                    id: d.id,
                    name: e.Name,
                    email: e.Email,
                    message: e.Message,
                    number: e.Number,
                    whatsapp: e.Whatsapp,
                    timestamp: e.Timestamp,
                    attachments: e["Files Attached"] || [],
                    repliedAt: e.RepliedAt
                };
            }).sort((a, b) => b.timestamp - a.timestamp));
        }, onError('messages'));
        const unsubCategories = onSnapshot(doc(db, 'Settings', 'Canary'), (snapshot) => {
            setCategories(parseCategories(snapshot.exists() ? snapshot.data().Categories : undefined));
        }, onError('categories'));
        return () => { unsubMeetings(); unsubMessages(); unsubCategories(); };
    }, []);

    // Track the host's timezone so reschedules reconstruct the correct UTC instant.
    useEffect(() => {
        const unsub = onSnapshot(doc(db, 'Settings', 'Availability'), (snap) => {
            const data = snap.exists() ? snap.data() : undefined;
            if (data) setHostClock(hostZone(data));
            // Load the working-days/hours config, but don't clobber unsaved edits.
            if (!availDirtyRef.current) setAvailDraft(parseAvailabilityConfig(data));
        });
        return () => unsub();
    }, []);

    const handleTabChange = (newTab: 'bookings' | 'mails' | 'hours') => {
        if (newTab === activeSection) return;
        const indices = { bookings: 0, mails: 1, hours: 2 };
        setSectionDir(indices[newTab] > indices[activeSection] ? 1 : -1);
        setActiveSection(newTab);
    };
    // Which way the sections slide; still with reduced motion, so only the fade remains.
    const sectionCustom = reduceMotion ? 0 : sectionDir;

    const calendarDays = useMemo(() => {
        const year = viewDate.getFullYear();
        const month = viewDate.getMonth();
        const firstDayOfMonth = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const days = [];
        for (let i = 0; i < firstDayOfMonth; i++) { days.push(null); }
        for (let i = 1; i <= daysInMonth; i++) { days.push(new Date(year, month, i)); }
        while (days.length < 42) { days.push(null); }
        return days;
    }, [viewDate]);

    const changeMonth = (delta: number) => {
        setDirection(delta);
        setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + delta, 1));
    };

    const changeModalMonth = (delta: number) => {
        setModalDirection(delta);
        setModalViewDate(new Date(modalViewDate.getFullYear(), modalViewDate.getMonth() + delta, 1));
    };

    // Personal first, then the owner's own, in the order they were added.
    const allCategories = useMemo(() => [PERSONAL_CATEGORY, ...categories], [categories]);
    const categoryOf = (m: Meeting) => findCategory(categories, m.category);

    // The filter drives BOTH the calendar dots and the day list, so a filtered month
    // reads honestly. It falls back to 'all' on its own if the category it points at
    // was just deleted, rather than showing an empty calendar with no explanation.
    const activeFilter = categoryFilter !== 'all' && !allCategories.some(c => c.id === categoryFilter) ? 'all' : categoryFilter;
    const visibleMeetings = useMemo(() => (
        activeFilter === 'all'
            ? meetings
            : meetings.filter(m => (m.category || PERSONAL_CATEGORY.id) === activeFilter)
    ), [meetings, activeFilter]);

    const selectedDayMeetings = useMemo(() => {
        return visibleMeetings.filter(m => m.date.toDateString() === selectedDate.toDateString());
    }, [visibleMeetings, selectedDate]);

    const handleReschedule = (meeting: Meeting) => {
        setEditingMeeting({ ...meeting, date: new Date(meeting.date) });
        setModalViewDate(new Date(meeting.date.getFullYear(), meeting.date.getMonth(), 1));
    };

    // What the booking looked like before this edit - drives the modal's summary line
    // and keeps Save inert until something actually changed.
    const editOriginal = editingMeeting ? meetings.find(m => m.id === editingMeeting.id) : undefined;
    const editDirty = !!(editingMeeting && editOriginal && (
        editingMeeting.title !== editOriginal.title
        || editingMeeting.time !== editOriginal.time
        || editingMeeting.date.toDateString() !== editOriginal.date.toDateString()
        || (editingMeeting.category || '') !== (editOriginal.category || '')
    ));
    // The edited time is one typed into the Custom slot, not one of the fixed hours.
    const customOn = !!editingMeeting?.time && !TIME_OPTIONS.includes(editingMeeting.time);

    // The calendar event is cancelled by its exact id only. A session stored without one
    // (added before ids were kept) is never searched for by email, name or time: that
    // search could find, and cancel, someone else's event. The owner is told instead.
    const handleDelete = async (id: string, meeting?: Meeting) => {
        setIsLoading(true);
        // What happened to the calendar event, reported once the app delete is stored.
        const done: { calendar: 'cancelled' | 'failed' | 'no-id' | 'none'; why?: string } = { calendar: 'none' };
        try {
            const cancel = meeting ? cancelRequest(meeting) : null;
            if (cancel) {
                try {
                    await httpsCallable(functions, 'syncMeeting')(cancel);
                    done.calendar = 'cancelled';
                } catch (syncErr) {
                    console.error("Google Sync Delete Error:", syncErr);
                    done.calendar = 'failed';
                    done.why = calendarErrorText(syncErr);
                }
            } else if (meeting?.email) {
                done.calendar = 'no-id';
            }

            await deleteDoc(doc(db, COLLECTIONS.meetings, id));

            if (done.calendar === 'failed') {
                showAlert({ type: 'warning', message: `Session cancelled in the app, but its calendar event was not removed: ${done.why} Remove it in Google Calendar.` });
            } else if (done.calendar === 'no-id') {
                showAlert({ type: 'warning', message: 'Session cancelled in the app. It had no linked calendar event, so remove any event for it in Google Calendar.' });
            } else {
                showAlert({ type: 'success', message: 'Session cancelled successfully' });
            }
        } catch (error) {
            console.error(error);
            showAlert({
                type: 'error',
                message: done.calendar === 'cancelled'
                    ? 'The calendar event was removed, but the session could not be deleted from the app. Try again.'
                    : 'Failed to cancel session',
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveMeeting = async (pastConfirmed = false) => {
        if (!editingMeeting) return;

        const originalMeeting = meetings.find(m => m.id === editingMeeting.id);
        if (!originalMeeting) return;

        const isTimeChanged = editingMeeting.time !== originalMeeting.time;
        const isDateChanged = editingMeeting.date.toDateString() !== originalMeeting.date.toDateString();
        const isTitleChanged = editingMeeting.title !== originalMeeting.title;
        const isCategoryChanged = (editingMeeting.category || '') !== (originalMeeting.category || '');

        if (!isTimeChanged && !isDateChanged && !isTitleChanged && !isCategoryChanged) {
            setEditingMeeting(null);
            return;
        }

        if (isTimeChanged || isDateChanged) {
            if (slotOccupied(editingMeeting, meetings, hostClock)) {
                showAlert({ type: 'warning', message: 'This time slot is already occupied.' });
                return;
            }

            // Moving the session onto a day that is already over: legitimate (recording a
            // call that happened, fixing a wrong date) but always deliberate, so ask once.
            // Confirming re-enters here with pastConfirmed and falls straight through.
            if (!pastConfirmed && isPastDay(editingMeeting.date)) {
                setConfirmPastSave(true);
                return;
            }
        }

        setIsLoading(true);
        try {
            // editingMeeting.time is the HOST's wall clock; meetingStart turns it into the
            // UTC instant the same way the public booking rules do.
            const startMs = meetingStart(editingMeeting, hostClock);
            if (startMs === null) {
                showAlert({ type: 'error', message: `"${editingMeeting.time}" is not a time this can read.` });
                return;
            }
            // A reschedule keeps the session's length.
            const start = new Date(startMs);
            const end = new Date(startMs + editingMeeting.lengthMs);

            // Only a session with a linked event is moved in the calendar. One without an
            // id is updated in the app alone: finding its event by search could move or
            // cancel the wrong one.
            const calendarChanged = isTimeChanged || isDateChanged || isTitleChanged;
            const unlinked = !!editingMeeting.email && !editingMeeting.googleEventId && calendarChanged;
            if (editingMeeting.email && editingMeeting.googleEventId && calendarChanged) {
                try {
                    await httpsCallable(functions, 'syncMeeting')({
                        action: 'update',
                        eventId: editingMeeting.googleEventId,
                        name: editingMeeting.title,
                        email: editingMeeting.email,
                        reason: editingMeeting.reason || '',
                        startTime: start.toISOString(),
                        endTime: end.toISOString()
                    });
                } catch (syncErr) {
                    // Nothing was changed yet, so the session simply stays where it was.
                    console.error('Google Sync Update Error:', syncErr);
                    showAlert({ type: 'error', message: `Session not moved: ${calendarErrorText(syncErr)}` });
                    return;
                }
            }

            // The new start is stored as an instant, with the clock it was picked on.
            const updatePayload: Record<string, unknown> = { Name: editingMeeting.title };
            if (isTimeChanged || isDateChanged) {
                Object.assign(updatePayload, {
                    start: isoInstant(startMs),
                    ...zoneRecord(hostClock),
                    // The end moves with the start; an hour-long session stores none.
                    end: editingMeeting.lengthMs === MEETING_MS ? deleteField() : isoInstant(end.getTime()),
                });
            }

            // Personal is the absence of a category, so picking it deletes the field
            // rather than storing the sentinel id - keeps one representation, not two.
            if (isCategoryChanged) {
                updatePayload.Category = editingMeeting.category ?? deleteField();
            }

            await updateDoc(doc(db, COLLECTIONS.meetings, editingMeeting.id), updatePayload);

            setEditingMeeting(null);
            showAlert(unlinked
                ? { type: 'warning', message: 'Session updated in the app. It has no linked calendar event, so change any event for it in Google Calendar by hand.' }
                : { type: 'success', message: 'Session rescheduled successfully' });
        } catch (error) {
            console.error(error);
            showAlert({ type: 'error', message: 'Failed to update session' });
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteEmail = async (emailId: string) => {
        setConfirmDelete(null);
        setOpenOptionsId(null);
        try {
            await deleteDoc(doc(db, COLLECTIONS.messages, emailId));
            if (selectedEmail?.id === emailId) {
                setSelectedEmail(null);
            }
            showAlert({ type: 'success', message: 'Email deleted successfully' });
        } catch (error) {
            console.error("Error deleting email:", error);
            showAlert({ type: 'error', message: 'Failed to delete email' });
        }
    };

    const handleReplyEmail = (email: Email) => {
        setReplyTo(email);
        setOpenOptionsId(null);
    };

    // Mark a message replied after a reply is sent (CanaryMessages is admin-writable).
    const markReplied = async (emailId: string) => {
        const at = Date.now();
        try {
            await updateDoc(doc(db, COLLECTIONS.messages, emailId), { RepliedAt: at });
        } catch (error) {
            console.error('Failed to mark message replied:', error);
        }
        setEmails(prev => prev.map(e => e.id === emailId ? { ...e, repliedAt: at } : e));
        setSelectedEmail(prev => prev && prev.id === emailId ? { ...prev, repliedAt: at } : prev);
    };

    const handleAddNew = () => {
        setIsBookingOpen(true);
    };

    const modalCalendarDays = useMemo(() => {
        const year = modalViewDate.getFullYear();
        const month = modalViewDate.getMonth();
        const firstDayOfMonth = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const days = [];
        for (let i = 0; i < firstDayOfMonth; i++) { days.push(null); }
        for (let i = 1; i <= daysInMonth; i++) { days.push(new Date(year, month, i)); }
        while (days.length < 42) { days.push(null); }
        return days;
    }, [modalViewDate]);

    const variants = {
        enter: (d: number) => ({ x: d > 0 ? '50%' : '-50%', opacity: 0 }),
        center: { x: 0, opacity: 1 },
        exit: (d: number) => ({ x: d > 0 ? '-50%' : '50%', opacity: 0 })
    };

    const containerBg = isDark ? '#00000040' : '#ffffff59';

    const renderAttachmentCard = (file: Attachment) => {
        const isImage = /\.(jpg|jpeg|png|gif|webp)$/i.test(file.name);
        const isVideo = /\.(mp4|webm|ogg)$/i.test(file.name);

        return (
            <button
                key={file.url}
                onClick={() => setPreviewAttachment(file)}
                className="group relative flex items-center gap-3 px-3 py-3 rounded-xl border transition-all hover:scale-[1.02] active:scale-[0.98] text-left overflow-hidden min-w-[200px]"
                style={{
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
                    borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
                }}
            >
                <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0 text-blue-500">
                    {isImage ? <ImageIcon size={16} /> : isVideo ? <Video size={16} /> : <FileText size={16} />}
                </div>

                <div className="flex flex-col gap-0.5 overflow-hidden flex-1">
                    <span className="text-xs font-bold truncate w-full" style={{ color: isDark ? '#fff' : '#000' }}>{file.name}</span>
                    <span className="text-[10px] opacity-40 uppercase tracking-wider font-bold">
                        {isImage ? 'Image' : isVideo ? 'Video' : 'Document'}
                    </span>
                </div>

                <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <ExternalLink size={14} className="opacity-40" />
                </div>
            </button>
        );
    };

    // ── Working-hours editor (Hours tab) ──────────────────────────────
    const patchAvail = (patch: Partial<AvailabilityConfig>) => {
        availDirtyRef.current = true;
        setAvailDirty(true);
        setAvailDraft(prev => ({ ...prev, ...patch }));
    };
    const toggleWorkDay = (d: number) => {
        const has = availDraft.workingDays.includes(d);
        patchAvail({
            workingDays: has
                ? availDraft.workingDays.filter(x => x !== d)
                : [...availDraft.workingDays, d].sort((a, b) => a - b),
        });
    };
    const toggleHour = (h: number) => {
        const has = availDraft.hours.includes(h);
        patchAvail({
            hours: has
                ? availDraft.hours.filter(x => x !== h)
                : [...availDraft.hours, h].sort((a, b) => a - b),
        });
    };
    const saveAvailability = async () => {
        setAvailSaving(true);
        try {
            await setDoc(doc(db, 'Settings', 'Availability'), {
                workingDays: availDraft.workingDays,
                hours: availDraft.hours,
            }, { merge: true });
            availDirtyRef.current = false;
            setAvailDirty(false);
            showAlert({ type: 'success', message: 'Working hours saved' });
        } catch {
            showAlert({ type: 'error', message: 'Failed to save - are you signed in as admin?' });
        } finally {
            setAvailSaving(false);
        }
    };
    const previewSlots = buildHostSlots(availDraft);

    // ── Categories ────────────────────────────────────────────────────────
    // Written straight through on every add/rename/delete rather than batched behind
    // a Save: they're independent of the working-hours draft above, and a half-typed
    // category is never something you want held hostage by an unsaved hours edit.
    const canaryRef = () => doc(db, 'Settings', 'Canary');

    /** Shared by every category row so the renamed one and its neighbours move together. */
    const rowLayoutTransition = reduceMotion
        ? { duration: 0 }
        : { layout: { type: 'spring' as const, stiffness: 460, damping: 40, mass: 0.8 } };

    /** Rejects blanks, over-long names, and anything colliding with an existing name. */
    const validateCatName = (name: string, ignoreId?: string): string | null => {
        const trimmed = name.trim();
        if (!trimmed) return 'Give the category a name first.';
        if (trimmed.length > MAX_CATEGORY_NAME) return `Keep it under ${MAX_CATEGORY_NAME} characters.`;
        const key = categoryKey(trimmed);
        if (key === categoryKey(PERSONAL_CATEGORY.name)) return 'Personal is the built-in category - pick another name.';
        if (categories.some(c => c.id !== ignoreId && categoryKey(c.name) === key)) return 'You already have a category with that name.';
        return null;
    };

    const addCategory = async () => {
        const problem = validateCatName(newCatName);
        if (problem) { showAlert({ type: 'warning', message: problem }); return; }
        setCatBusy(true);
        try {
            const id = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            await updateDoc(canaryRef(), {
                [`Categories.${id}`]: { Name: newCatName.trim(), Color: newCatColor, Created: Date.now() },
            });
            setNewCatName('');
            showAlert({ type: 'success', message: 'Category added' });
        } catch {
            showAlert({ type: 'error', message: 'Failed to add the category - are you signed in as admin?' });
        } finally {
            setCatBusy(false);
        }
    };

    const startEditCategory = (cat: MeetingCategory) => {
        setEditingCatId(cat.id);
        setEditCatName(cat.name);
        setEditCatColor(cat.color);
    };

    const saveCategoryEdit = async () => {
        if (!editingCatId) return;
        const problem = validateCatName(editCatName, editingCatId);
        if (problem) { showAlert({ type: 'warning', message: problem }); return; }
        setCatBusy(true);
        try {
            await updateDoc(canaryRef(), {
                [`Categories.${editingCatId}.Name`]: editCatName.trim(),
                [`Categories.${editingCatId}.Color`]: editCatColor,
            });
            setEditingCatId(null);
            showAlert({ type: 'success', message: 'Category updated' });
        } catch {
            showAlert({ type: 'error', message: 'Failed to update the category' });
        } finally {
            setCatBusy(false);
        }
    };

    /** Deleting a category also clears it off its bookings, which drop back to Personal. */
    const deleteCategory = async (cat: MeetingCategory) => {
        setCatBusy(true);
        try {
            // One batch: the category and its use on every booking go together. A booking
            // whose start can't be read still counts, so it is never left in a dead bucket.
            const batch = writeBatch(db);
            batch.update(canaryRef(), { [`Categories.${cat.id}`]: deleteField() });
            meetingDocs.filter(m => m.data.Category === cat.id).forEach(m => {
                batch.update(doc(db, COLLECTIONS.meetings, m.id), { Category: deleteField() });
            });
            await batch.commit();
            if (editingCatId === cat.id) setEditingCatId(null);
            if (categoryFilter === cat.id) setCategoryFilter('all');
            showAlert({ type: 'success', message: 'Category deleted' });
        } catch {
            showAlert({ type: 'error', message: 'Failed to delete the category' });
        } finally {
            setCatBusy(false);
        }
    };

    return {
        reduceMotion,
        optionsTab,
        optionsDir,
        switchOptionsTab,
        isDark,
        viewDate,
        selectedDate,
        setSelectedDate,
        direction,
        isLoading,
        editingMeeting,
        setEditingMeeting,
        viewingMeeting,
        setViewingMeeting,
        isBookingOpen,
        setIsBookingOpen,
        modalDirection,
        modalViewDate,
        belowLg,
        narrow,
        wideModal,
        hostClock,
        meetings,
        alert,
        showAlert,
        hideAlert,
        confirmDelete,
        setConfirmDelete,
        categories,
        setCategoryFilter,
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
        confirmDeleteCat,
        setConfirmDeleteCat,
        confirmPastSave,
        setConfirmPastSave,
        previewAttachment,
        setPreviewAttachment,
        activeSection,
        availDraft,
        availDirty,
        availSaving,
        emails,
        selectedEmail,
        setSelectedEmail,
        replyTo,
        setReplyTo,
        openOptionsId,
        setOpenOptionsId,
        menuPos,
        setMenuPos,
        handleTabChange,
        sectionCustom,
        calendarDays,
        changeMonth,
        changeModalMonth,
        allCategories,
        categoryOf,
        activeFilter,
        visibleMeetings,
        selectedDayMeetings,
        handleReschedule,
        editOriginal,
        editDirty,
        customOn,
        handleDelete,
        handleSaveMeeting,
        handleDeleteEmail,
        handleReplyEmail,
        markReplied,
        handleAddNew,
        modalCalendarDays,
        variants,
        containerBg,
        renderAttachmentCard,
        toggleWorkDay,
        toggleHour,
        saveAvailability,
        previewSlots,
        rowLayoutTransition,
        addCategory,
        startEditCategory,
        saveCategoryEdit,
        deleteCategory,
    };
}

export type CanaryState = ReturnType<typeof useCanary>;
