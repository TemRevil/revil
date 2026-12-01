/**
 * What the site's functions share: the Firestore handle, the shapes of the message and
 * meeting records, the mail helpers, the owner's clock, the admin gate and the public
 * busy-slot list.
 */
import { HttpsError } from "firebase-functions/v2/https";
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { CONNECTION } from "./calendarAuth.js";
import { HELLO_EMAIL, notifyAlso, ownerRecipients, smtpUser } from "./mail.js";
import { escapeHtml as escHtml } from "./html.js";
import { hostWallClock, hostZone, isUpcoming, type HostZone } from "./booking.js";
import { SITE_URL, emailShell } from "./emailShell.js";
import { enqueueMail, type MailMessage } from "./outbox.js";
import { futureSlots, greetingName, offsetLabel, upcomingFrom } from "./forms.js";
import { COLLECTIONS } from "./collections.js";

initializeApp();
export const db = getFirestore();

// ── Shapes of the Firestore records these functions read ─────────────
// One document per contact message (CanaryMessages/{id}) and per meeting
// (CanaryMeetings/{id}); the id is the key the entry always had.
export interface MessageDoc {
  Name?: string;
  Email?: string;
  Number?: string;
  Message?: string;
  Whatsapp?: boolean;
  Timestamp?: string | number;
  "Files Attached"?: Array<{ url?: string; name?: string }>;
  RepliedAt?: number;
  /** false when the visitor's acknowledgement quota was used up at submission. */
  Ack?: boolean;
}
export interface MeetingDoc {
  Name?: string;
  Email?: string;
  /** When it starts, as a UTC ISO instant. */
  start?: string;
  /** The owner's clock when it was booked: a zone name, or a fixed offset. */
  timeZone?: string | null;
  utcOffset?: number | null;
  UserLocalTime?: string;
  UserTimezone?: number;
  MeetingLink?: string;
  "What For"?: string;
  Reason?: string;
  Ack?: boolean;
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const AVAILABILITY = "Settings/Availability";
export const BOOKED_SLOTS = "Settings/BookedSlots";
/** The owner's Google Calendar busy blocks, as last read (refreshCalendarBusy). Function-only. */
export const CALENDAR_BUSY = `${CONNECTION}/Cache/Busy`;
export const messages = () => db.collection(COLLECTIONS.messages);
export const meetings = () => db.collection(COLLECTIONS.meetings);
/** Meetings that have not ended yet, in start order. */
export const upcomingMeetings = (nowMs: number) => meetings().where("start", ">", upcomingFrom(nowMs)).orderBy("start");

/** The project's default Storage bucket: the only one any stored link may point into. */
export function ourBucket(): string {
  return getStorage().bucket().name;
}

/**
 * Escape user-supplied strings used inside an HTML attribute (mailto:, href, etc).
 * Prevents attribute breakout without breaking URL protocols.
 */
export function escAttr(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Sanitize a string for use in an email subject / header.
 * Strips line breaks (prevents SMTP header injection) and clamps length.
 */
export function escSubject(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(/[\r\n]+/g, " ").trim().slice(0, 200);
}

/** Label/value rows for a mail body. Values are HTML: escape anything a visitor typed. */
export function infoRows(rows: Array<[string, string]>): string {
  return rows.map(([label, value], i) => `
            <div class="info-row"${i === rows.length - 1 ? ' style="border:none"' : ""}>
              <div class="info-label">${escHtml(label)}</div>
              <div class="info-value">${value}</div>
            </div>`).join("");
}

/** Who gets the new-message and meeting-booked notices: the owner's inbox, hello@ and OWNER_NOTIFY_ALSO. */
export function ownerInboxes(): string[] {
  return ownerRecipients(smtpUser.value(), notifyAlso.value());
}

/** The owner's clock, from Settings/Availability (a zone name, else the fixed offset). */
export async function readHostZone(): Promise<HostZone> {
  return hostZone((await db.doc(AVAILABILITY).get()).data());
}

/** "27/10/2026 at 02:15 PM (Europe/Istanbul)": an instant on the owner's clock. */
export function hostTime(instantMs: number, zone: HostZone): string {
  const w = hostWallClock(instantMs, zone);
  return `${w.date} at ${w.time} (${typeof zone === "string" ? zone : offsetLabel(zone)})`;
}

/**
 * The single admin gate for every callable in this file: the `admin` custom claim,
 * which `scripts/set-admin.mjs` sets and the Firestore and Storage rules check too.
 * Nothing else counts, so the functions and the rules can never disagree on who the
 * owner is.
 */
export async function requireAdmin(
  auth: { uid: string; token?: Record<string, unknown> } | undefined,
  denial: string,
): Promise<void> {
  if (!auth) throw new HttpsError("unauthenticated", "Sign in required.");
  if (auth.token?.admin !== true) throw new HttpsError("permission-denied", denial);
}

/**
 * An acknowledgement to the address a visitor typed. It carries no text the visitor
 * wrote: anyone can type a stranger's address, so the only visitor field used is the
 * name, and only when it is plainly a name (greetingName); otherwise "Hi there". Rows
 * and the button are server-built.
 */
export function guestAckMail(to: string, entryName: unknown, heading: string, intro: string,
  rows: Array<[string, string]>, ctaHtml: string, label: string): MailMessage {
  const name = greetingName(entryName);
  return {
    to,
    subject: heading,
    fromName: "Revil",
    replyTo: HELLO_EMAIL,
    label,
    html: emailShell({
      title: heading,
      preheader: "Thanks - I'll get back to you within 24 hours.",
      bodyHtml: `
          <h2>${escHtml(heading)}</h2>
          <p>Hi ${escHtml(name || "there")},</p>
          <p>${intro}</p>
          ${rows.length ? `<div class="divider"></div><div>${infoRows(rows)}</div>` : ""}
          ${ctaHtml}
          <div class="divider"></div>
          <p>I'll personally get back to you within <strong>24 hours</strong>. If it's urgent, just reply to this email.</p>
          <p style="margin-top:16px">- Revil</p>
        `,
    }),
  };
}

/** The guest's "your call is cancelled" mail, with a way to book another time. */
export function guestCancelMail(to: string, entryName: unknown, when: string): MailMessage {
  const name = greetingName(entryName);
  const heading = "Your call is cancelled";
  return {
    to,
    subject: heading,
    fromName: "Revil",
    replyTo: HELLO_EMAIL,
    label: "Cancellation notice",
    html: emailShell({
      title: heading,
      preheader: `Your call on ${when} is off the calendar.`,
      bodyHtml: `
          <h2>${escHtml(heading)}</h2>
          <p>Hi ${escHtml(name || "there")},</p>
          <p>Your call has been cancelled, so its calendar invite and meeting link no longer apply.</p>
          <div class="divider"></div>
          <div>${infoRows([["Was at", escHtml(when)]])}</div>
          <div style="margin-top:24px;text-align:center"><a href="${SITE_URL}/book" class="btn">Book a new time</a></div>
          <div class="divider"></div>
          <p>If you'd rather sort out a time together, just reply to this email.</p>
          <p style="margin-top:16px">- Revil</p>
        `,
    }),
  };
}

/** Queue mail without letting a queueing failure undo the work that caused it. */
export async function queue(id: string, mail: MailMessage): Promise<void> {
  try {
    await enqueueMail(id, mail);
  } catch (err) {
    console.error(`Could not queue mail ${id}:`, (err as Error)?.message);
  }
}

/**
 * Rebuilds the public busy-slot list from a query of the meetings that have not ended,
 * plus the owner's own busy blocks (refreshCalendarBusy), inside one transaction - never
 * from the one meeting a trigger fired for. Reading the
 * query in the transaction is what makes it safe: a run for an older write can't put
 * back what was true then, because a newer meeting write makes the transaction retry
 * with the newer meetings. Each slot is a start instant and nothing else.
 */
export async function refreshBookedSlots(): Promise<void> {
  const slotsRef = db.doc(BOOKED_SLOTS);
  await db.runTransaction(async (tx) => {
    const now = Date.now();
    const [snap, cur, busy] = await Promise.all([tx.get(upcomingMeetings(now)), tx.get(slotsRef), tx.get(db.doc(CALENDAR_BUSY))]);
    const blocks = ((busy.data()?.Blocks || []) as Array<{ start: string; end: string }>).filter((b) => isUpcoming(b, now));
    const slots = [...futureSlots(snap.docs.map((d) => d.data() as MeetingDoc), now), ...blocks]
      .sort((a, b) => a.start.localeCompare(b.start));
    if (cur.exists && JSON.stringify(cur.data()?.Slots) === JSON.stringify(slots)) return;
    // Replaces the whole doc, so a slot list in an older shape is dropped with it.
    tx.set(slotsRef, { Slots: slots, lastWrite: FieldValue.serverTimestamp() });
  });
}
