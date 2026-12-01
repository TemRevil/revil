/** The visitor forms (contact, booking) and the dashboard's calendar changes to a booked call. */
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getStorage } from "firebase-admin/storage";
import { CALENDAR_SECRETS, calendarReady, ownerCalendar } from "./calendarAuth.js";
import { HELLO_EMAIL, smtpUser } from "./mail.js";
import { escapeHtml as escHtml } from "./html.js";
import { clientIp } from "./geoip.js";
import { MEETING_MS, bookingRefusal, hostZone, isUpcoming, parseAvailability, type HostZone, zoneRecord } from "./booking.js";
import { emailShell } from "./emailShell.js";
import { HOLD_MS, RATE_LIMITS, holdActive, holdIds, quota, readQuotas, refundQuotas, takeQuotas, type Quota } from "./limits.js";
import { eventIdFor } from "./googleCalendar.js";
import { jobId } from "./outbox.js";
import { attachmentPath, greetingName, visitorOffset } from "./forms.js";
import { GUEST_EMAIL_RE } from "./meetingNotices.js";
import { AVAILABILITY, DAY_MS, HOUR_MS, db, hostTime, infoRows, meetings, messages, ourBucket, queue, requireAdmin, type MeetingDoc, type MessageDoc, upcomingMeetings } from "./siteCore.js";

// =====================================================================
//  2b. Public submissions - submitContact, bookMeeting
//
//  Visitors have NO write access to CanaryMessages or CanaryMeetings: they call
//  these functions, which validate every field, rate-limit per visitor IP and per
//  email address (./limits - there is no site-wide lock, so one sender can't block
//  everyone), and write one document through the Admin SDK. notifyCanaryMessage and
//  notifyCanaryMeeting then queue the emails.
// =====================================================================

/** The owner is warned once a day when this many messages wait for a reply. */
const CONTACT_INBOX_WARN = 40;
/** Upcoming meetings: past ones never count. */
const MEETINGS_CAP = 100;
const MAX_ATTACHMENTS = 5;
const CUSTOM_GRID_MS = 15 * 60_000;

/** The caller's address, as the rate limits see it. */
function callerIp(raw: { headers: Record<string, string | string[] | undefined>; ip?: string }): string {
  return clientIp(raw.headers, raw.ip) || "unknown";
}

/**
 * Acknowledgements to a typed address: at most 2 a day to one address and 3 a day
 * caused by one IP. Past that the submission still goes through; it just gets no ack.
 */
function ackQuotas(email: string, ip: string): Quota[] {
  return [
    quota("ack-to", email, 2, DAY_MS, ""),
    quota("ack-ip", ip, 3, DAY_MS, ""),
  ];
}

/** A trimmed string of at most `max` characters, or a clear invalid-argument error. */
function textField(v: unknown, label: string, max: number, required: boolean): string {
  if (v === undefined || v === null || v === "") {
    if (required) throw new HttpsError("invalid-argument", `${label} is required.`);
    return "";
  }
  if (typeof v !== "string") throw new HttpsError("invalid-argument", `${label} must be text.`);
  const s = v.trim();
  if (required && !s) throw new HttpsError("invalid-argument", `${label} is required.`);
  if (s.length > max) throw new HttpsError("invalid-argument", `${label} is too long (max ${max} characters).`);
  return s;
}

function emailField(v: unknown): string {
  const s = textField(v, "Email", 254, true);
  if (!GUEST_EMAIL_RE.test(s)) throw new HttpsError("invalid-argument", "Please enter a valid email address.");
  return s;
}

/** A message or meeting id: the same shape the entries always had. */
function entryId(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function attachmentsField(v: unknown): Promise<Array<{ name: string; url: string }>> {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new HttpsError("invalid-argument", "Attachments must be a list.");
  if (v.length > MAX_ATTACHMENTS) throw new HttpsError("invalid-argument", `At most ${MAX_ATTACHMENTS} attachments.`);
  const bucket = ourBucket();
  const out: Array<{ name: string; url: string }> = [];
  for (const f of v) {
    const file = (f || {}) as { name?: unknown; url?: unknown };
    const name = textField(file.name, "Attachment name", 200, true);
    const path = attachmentPath(file.url, bucket);
    if (!path) throw new HttpsError("invalid-argument", "An attachment link is not valid.");
    const [exists] = await getStorage().bucket().file(path).exists();
    if (!exists) throw new HttpsError("invalid-argument", "An attachment is missing - please attach it again.");
    out.push({ name, url: String(file.url) });
  }
  return out;
}

/**
 * Messages still waiting for a reply: every message minus the replied ones, as two
 * count queries (no message is read).
 */
async function unrepliedMessages(): Promise<number> {
  const [all, replied] = await Promise.all([
    messages().count().get(),
    messages().where("RepliedAt", ">", 0).count().get(),
  ]);
  return Math.max(0, all.data().count - replied.data().count);
}

/** Tell the owner, at most once a day, that messages are piling up unanswered. */
async function warnInboxPiling(): Promise<void> {
  const unreplied = await unrepliedMessages();
  if (unreplied < CONTACT_INBOX_WARN) return;
  const day = new Date().toISOString().slice(0, 10);
  await queue(jobId("inbox-filling", day), {
    to: smtpUser.value(),
    fromName: "Revil Portfolio",
    subject: `${unreplied} portfolio messages are waiting for a reply`,
    label: "Unreplied messages",
    html: emailShell({
      title: "Messages waiting",
      bodyHtml: `
          <h2>Messages are waiting for a reply</h2>
          <p>The contact form keeps taking messages; this is a reminder that a number of them are still unanswered. Reply to them or delete them in the dashboard.</p>
          <div class="divider"></div>
          <div>${infoRows([["Unreplied", String(unreplied)]])}</div>
        `,
    }),
  });
}

export const submitContact = onCall(
  { region: "us-central1", enforceAppCheck: true, secrets: [smtpUser] },
  async (request) => {
    const d = (request.data || {}) as Record<string, unknown>;
    const entry: MessageDoc = {
      Name: textField(d.name, "Name", 100, true),
      Email: emailField(d.email),
      "Files Attached": await attachmentsField(d.files),
      Message: textField(d.message, "Message", 5000, true),
      Number: textField(d.number, "Phone number", 40, false),
      Whatsapp: d.whatsapp === true,
      Timestamp: Date.now(),
    };
    const ip = callerIp(request.rawRequest);
    const quotas = [
      quota("contact-ip-hour", ip, 3, HOUR_MS, "You've sent a few messages already - please try again in an hour."),
      quota("contact-ip-day", ip, 10, DAY_MS, `You've sent a lot of messages today - please email ${HELLO_EMAIL} instead.`),
      quota("contact-email", entry.Email!, 3, DAY_MS, `This address has sent a few messages today - please email ${HELLO_EMAIL} instead.`),
    ];
    const acks = ackQuotas(entry.Email!, ip);
    const ref = messages().doc(entryId());

    await db.runTransaction(async (tx) => {
      const snaps = await readQuotas(tx, db, [...quotas, ...acks]);
      const row = { ...entry };
      const now = Date.now();
      const used = takeQuotas(tx, db, quotas, snaps.slice(0, quotas.length), now);
      if (used) throw new HttpsError("resource-exhausted", used.message);
      if (takeQuotas(tx, db, acks, snaps.slice(quotas.length), now)) row.Ack = false;
      tx.create(ref, row);
    });
    try {
      await warnInboxPiling();
    } catch (err) {
      console.error("Could not count unreplied messages:", (err as Error)?.message);
    }
    return { ok: true };
  },
);

/** Tell the owner about a booking whose Calendar state could not be confirmed. */
async function alertUnconfirmedBooking(requestId: string, what: string, email: string, startMs: number, zone: HostZone): Promise<void> {
  await queue(jobId("booking-check", requestId), {
    to: smtpUser.value(),
    fromName: "Revil Portfolio",
    subject: "A booking needs checking in your calendar",
    label: "Booking needs checking",
    html: emailShell({
      title: "Booking needs checking",
      bodyHtml: `
          <h2>A booking needs checking</h2>
          <p>${escHtml(what)} The visitor was told the booking did not go through. Check your calendar for an event at this time and remove it if it is there.</p>
          <div class="divider"></div>
          <div>${infoRows([
            ["Guest email", escHtml(email)],
            ["Time", escHtml(hostTime(startMs, zone))],
            ["Request", `<code>${escHtml(requestId)}</code>`],
          ])}</div>
        `,
    }),
  });
}

/**
 * Public booking. Validates the request, reserves the time, creates the Calendar event
 * (with Meet link) and records the meeting as its own CanaryMeetings document.
 *
 * The time must also be free in the owner's own Google Calendar, read live (the public
 * list of busy blocks can be up to 10 minutes old); if that can't be read, nothing is
 * booked. Only a confirmed event with a usable Meet link counts (./googleCalendar). A
 * refusal is passed on as a plain message; anything else - a timeout, a 5xx - may or may
 * not have made an event, so it is cancelled by its exact id (derived from the request
 * id) and the owner is told to check, and the visitor gets a generic answer. If
 * recording fails the event is cancelled too, so there is never an invite for a time
 * the public calendar does not show as taken.
 */
export const bookMeeting = onCall(
  { region: "us-central1", enforceAppCheck: true, secrets: [...CALENDAR_SECRETS, smtpUser], timeoutSeconds: 120 },
  async (request) => {
    const d = (request.data || {}) as Record<string, unknown>;
    const name = textField(d.name, "Name", 100, true);
    const email = emailField(d.email);
    const reason = textField(d.reason, "Reason", 1000, false);
    const userLocalTime = textField(d.userLocalTime, "Local time", 20, false);
    const userTimezone = visitorOffset(d.userTimezone) ?? 0;
    const via = d.via === "book" ? "book" : "contact";

    const startMs = new Date(typeof d.startTime === "string" ? d.startTime : NaN).getTime();
    if (Number.isNaN(startMs)) throw new HttpsError("invalid-argument", "Invalid meeting time.");
    const startTime = new Date(startMs).toISOString();
    const endTime = new Date(startMs + MEETING_MS).toISOString();

    const availability = (await db.doc(AVAILABILITY).get()).data() || {};
    const cfg = parseAvailability(availability);
    const zone = hostZone(availability);
    const ip = callerIp(request.rawRequest);
    const requestId = entryId();
    const meetingRef = meetings().doc(requestId);

    // Refunded when the booking does not happen; the attempts quota is not.
    const bookings = [
      quota("booking-ip", ip, 3, DAY_MS, "You've booked a few calls today already - please try again tomorrow."),
      quota("booking-email", email, 2, DAY_MS, `This email has a few calls booked today already - please email ${HELLO_EMAIL}.`),
    ];
    const attempts = [quota("booking-tries", ip, 10, DAY_MS, `Too many attempts today - please email ${HELLO_EMAIL} instead.`)];
    const acks = ackQuotas(email, ip);
    const holdRefs = holdIds(startMs, MEETING_MS, CUSTOM_GRID_MS).map((id) => db.collection(RATE_LIMITS).doc(id));
    const ownHold = db.collection(RATE_LIMITS).doc(`hold_${startMs}`);

    // 0. The calendar is connected, and the owner isn't busy then in it.
    const calendar = ownerCalendar();
    if (!(await calendarReady())) {
      console.error("bookMeeting: Google Calendar is not connected");
      throw new HttpsError("failed-precondition", `Booking is unavailable right now - please email ${HELLO_EMAIL}.`);
    }
    let busyThen: unknown[];
    try {
      busyThen = await calendar.busy(startMs, startMs + MEETING_MS);
    } catch {
      console.error("bookMeeting: the owner's busy times could not be read", { requestId });
      throw new HttpsError("unavailable", `Booking is unavailable right now - please email ${HELLO_EMAIL}.`);
    }
    if (busyThen.length) throw new HttpsError("already-exists", "That time slot is no longer available. Please pick another.");

    // 1. Reserve: the time is free and allowed, under the cap, not rate limited.
    const now = Date.now();
    let ackAllowed = true;
    await db.runTransaction(async (tx) => {
      const counted = [...bookings, ...attempts];
      // Only meetings that have not ended: past calls never count against the cap,
      // and none of them can overlap a time that is still bookable.
      const [upcoming, snaps, holds] = await Promise.all([
        tx.get(upcomingMeetings(now)),
        readQuotas(tx, db, [...counted, ...acks]),
        Promise.all(holdRefs.map((r) => tx.get(r))),
      ]);
      const booked = upcoming.docs.map((doc) => doc.data() as MeetingDoc).filter((m) => isUpcoming(m, now));
      if (booked.length >= MEETINGS_CAP) {
        throw new HttpsError("resource-exhausted", `Bookings are full right now - please email ${HELLO_EMAIL}.`);
      }
      // The same day, time and overlap rules the booking calendar draws from
      // (booking.ts, generated from src/lib/bookingRules.ts).
      const refusal = bookingRefusal(startMs, { nowMs: now, userTimezone, hostOffset: zone, cfg, meetings: booked });
      if (refusal) throw new HttpsError("failed-precondition", refusal);
      if (holds.some((h) => holdActive(h.data(), now))) {
        throw new HttpsError("already-exists", "That time slot is no longer available. Please pick another.");
      }
      const used = takeQuotas(tx, db, counted, snaps.slice(0, counted.length), now);
      if (used) throw new HttpsError("resource-exhausted", used.message);
      ackAllowed = !takeQuotas(tx, db, acks, snaps.slice(counted.length), now);
      tx.set(ownHold, { expiresAt: new Date(now + HOLD_MS) });
    });
    const dropHold = () => ownHold.delete().catch(() => undefined);
    const release = async () => {
      await refundQuotas(db, bookings, now);
      await dropHold();
    };

    // 2. Calendar event + Meet link. The invite reaches the address the visitor typed,
    // so it carries no free text from them: the name only when it is plainly a name,
    // and no reason (the owner reads that in the dashboard and the notification).
    const calendarName = greetingName(name) ?? "Guest";
    const outcome = await calendar.createEvent({ bookingId: requestId, name: calendarName, email, startTime, endTime });
    if (outcome.kind === "refused") {
      await release();
      console.warn("bookMeeting: Google Calendar refused the booking", { requestId });
      throw outcome.invalidEmail
        ? new HttpsError("invalid-argument", "Invalid Email Address provided.")
        : new HttpsError("internal", "Could not book meeting");
    }
    if (outcome.kind === "unknown") {
      await release();
      console.error("bookMeeting: Google Calendar did not confirm the event", { requestId });
      const cancel = await calendar.cancelEvent(eventIdFor(requestId));
      await alertUnconfirmedBooking(requestId,
        cancel === "ok"
          ? "The calendar did not confirm a booking, so a cancel was sent for it."
          : "The calendar did not confirm a booking, and the cancel sent for it was not confirmed either.",
        email, startMs, zone);
      throw new HttpsError("unavailable", `The booking couldn't be confirmed - please email ${HELLO_EMAIL} and I'll sort it out.`);
    }

    // 3. Record it (notifyCanaryMeeting queues the emails and refreshes BookedSlots).
    try {
      const entry: MeetingDoc & Record<string, unknown> = {
        start: startTime,
        ...zoneRecord(zone),
        UserLocalTime: userLocalTime,
        UserTimezone: userTimezone,
        Email: email,
        "What For": reason,
        Name: name,
        timestamp: Date.now(),
        MeetingLink: outcome.link,
        GoogleEventId: outcome.id,
        Via: via,
        ...(ackAllowed ? {} : { Ack: false }),
      };
      await meetingRef.create(entry);
    } catch (err) {
      console.error("bookMeeting: recording failed, cancelling the event:", (err as Error)?.message);
      if (await calendar.cancelEvent(outcome.id) !== "ok") {
        await alertUnconfirmedBooking(requestId,
          "A booking was made in the calendar but could not be recorded, and cancelling it was not confirmed.",
          email, startMs, zone);
      }
      await release();
      throw new HttpsError("internal", "Could not book meeting");
    }
    await dropHold();
    return { link: outcome.link };
  },
);

// =====================================================================
//  2c. syncMeeting - admin-only: create, update or cancel a Calendar event from
//      the dashboard's meeting editor (CanaryTab): move a session's event (and
//      re-invite its guest), or cancel it, by its exact event id. The payload
//      carries guest details, so it is never logged.
// =====================================================================
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

export const syncMeeting = onCall(
  { region: "us-central1", enforceAppCheck: true, secrets: CALENDAR_SECRETS, maxInstances: 10, timeoutSeconds: 60 },
  async (request) => {
    await requireAdmin(request.auth, "Admin only.");
    const d = (request.data || {}) as Record<string, unknown>;
    const eventId = typeof d.eventId === "string" ? d.eventId : "";
    if (!eventId) throw new HttpsError("invalid-argument", "This session has no calendar event.");
    if (!(await calendarReady())) {
      throw new HttpsError("failed-precondition", "Google Calendar isn't connected - connect it in Settings > Calendar.");
    }
    const calendar = ownerCalendar();

    let outcome;
    if (d.action === "cancel") {
      outcome = await calendar.cancelEvent(eventId);
    } else if (d.action === "update") {
      const startTime = typeof d.startTime === "string" && ISO_RE.test(d.startTime) ? d.startTime : "";
      const endTime = typeof d.endTime === "string" && ISO_RE.test(d.endTime) ? d.endTime : "";
      if (!startTime || !endTime || Date.parse(endTime) <= Date.parse(startTime)) {
        throw new HttpsError("invalid-argument", "Invalid meeting time.");
      }
      const name = textField(d.name, "Name", 100, true);
      const email = emailField(d.email);
      outcome = await calendar.updateEvent({ eventId, name, email, startTime, endTime });
    } else {
      throw new HttpsError("invalid-argument", "Unknown meeting action.");
    }

    if (outcome === "refused") {
      console.warn("syncMeeting: Google Calendar refused the change", { action: d.action });
      throw new HttpsError("internal", "The calendar refused the change.");
    }
    if (outcome !== "ok") {
      console.error("syncMeeting: Google Calendar did not confirm the change", { action: d.action });
      throw new HttpsError("unavailable", "The calendar didn't confirm the change - check it before trying again.");
    }
    return { ok: true };
  },
);
