/** The MCP tools that change working hours and bookings, and keep their Google Calendar events in step. */
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { MEETING_MS, hostWallClock, isoInstant, meetingLength, slotStart, zoneRecord } from "./booking";
import { calendarReady, ownerCalendar } from "./calendarAuth";
import { eventIdFor, type ChangeOutcome } from "./googleCalendar";
import { rand } from "./mcpGrants";
import { INVALID_DATE, isValidYmd, ownerInstant, ownerYmdHm } from "./mcpRules";
import { bookWithCalendar, saveMeeting } from "./mcpWrites";
import { PERSONAL_CATEGORY_NAME, db, duration, entries, fail, hostClock, hourLabel, now, ok, readAvailability, resolveCategory, sortUnique, type McpServerInstance, type TimeInfo } from "./mcpCore";

export function registerBookingTools(server: McpServerInstance, time: TimeInfo): void {
  // ---- writes ----

  server.registerTool("update_availability",
    {
      title: "Update working hours & days",
      description:
        "Set the owner's bookable working days and/or hours (drives the public booking calendar). " +
        "Each argument is the FULL new list and REPLACES the old one - read get_availability first, then send the complete list. " +
        "workingDays are weekday numbers (0=Sun … 6=Sat); hours are 24-hour integers (0–23). Pass only the one you want to change.",
      inputSchema: {
        workingDays: z.array(z.number().int().min(0).max(6)).optional().describe("Full list of working weekdays, 0=Sun … 6=Sat"),
        hours: z.array(z.number().int().min(0).max(23)).optional().describe("Full list of bookable hours, 24-hour 0–23"),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      if (!a.workingDays && !a.hours) return fail("Pass workingDays and/or hours (the full new list) to change.");
      const patch: Record<string, unknown> = {};
      if (a.workingDays) patch.workingDays = sortUnique(a.workingDays);
      if (a.hours) patch.hours = sortUnique(a.hours);
      await db().doc("Settings/Availability").set(patch, { merge: true });
      const updated = await readAvailability();
      return ok({ status: "updated", workingDays: updated.workingDays, hours: updated.hours, slots: updated.hours.map(hourLabel) });
    });

  // ---- bookings ----
  server.registerTool("add_booking",
    {
      title: "Add a booking",
      description:
        "Create a meeting/call booking in the dashboard's Canary inbox. " +
        "WITH the guest's `email` (the normal case - if the owner hasn't given it, ASK for it before calling): the site creates a Google Calendar event " +
        "with a Google Meet link, invites the guest, and emails them a confirmation with the link; the reply returns `meetingLink`. " +
        "If the calendar refuses or doesn't confirm, NOTHING is booked: tell the owner, don't retry silently. " +
        "Pass `meetingLink` only to use a link the owner already has (Zoom etc.) instead - then no event is made. " +
        "Omit `email` only for an in-person / phone booking or when the owner says so: no event, no link, no guest email. " +
        "Never invent a link. ALWAYS call get_current_time first and derive `date` from it - a date before today is rejected unless you pass `allowPast`. " +
        "BACKDATING (logging a meeting that already took place): owner-authorised only. Confirm the exact past date with the owner, get a clear yes, THEN call again with allowPast: true - never set it yourself to clear an error. " +
        "On a backdated booking, omit `email`: a guest address makes the site email them a confirmation for a meeting that is already over. " +
        "`category` files the booking under one of the owner's categories - call list_categories first and pass an EXACT name from it. " +
        "If the owner has not said which category this booking is for, ASK them and wait for an answer before calling: show the list and let them choose, \"Personal\" included. Omitting it silently files the booking as Personal, which is a real choice, not a safe default. " +
        "Pass `date` as YYYY-MM-DD and `time` as 24-hour HH:MM in the owner's timezone. " +
        "`durationMinutes` sets how long it runs (15 to 480; omit for 60): pass the length the owner gives, never round it to an hour. " +
        "A time that collides with another booking (over the whole length) is refused, by the same rule as the public booking form. " +
        "It marks the slot busy on the public calendar and emails the owner. A backdated booking never gets an event.",
      inputSchema: {
        name: z.string().min(1).describe("Guest name"),
        date: z.string().refine(isValidYmd, INVALID_DATE).describe("YYYY-MM-DD in the owner's timezone"),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("24-hour HH:MM in the owner's timezone"),
        durationMinutes: duration.optional().describe("How long the meeting runs, in minutes (15 to 480). Omit for the usual 60."),
        email: z.string().email().optional().describe("Guest email - gets a Calendar invite with a Google Meet link and a confirmation email with the link. Ask the owner for it if not given."),
        reason: z.string().optional().describe("What the call is for"),
        meetingLink: z.string().url().optional().describe("An existing meeting URL to use instead of a generated Meet link (no Calendar event is made). Usually omit."),
        allowPast: z.boolean().optional().describe("Set true ONLY to record a meeting that already happened, and ONLY after the owner has confirmed that exact past date. Ignored for today/future dates."),
        category: z.string().optional().describe("Category name (exactly as list_categories returns it) or its id. Omit - or pass \"Personal\" - for the built-in default. An unknown name is rejected: the owner adds categories in the dashboard."),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      // A booking date before the server's current local date is usually a stale clock, so it
      // stays refused by default. Deliberately recording a meeting that already happened is a
      // real need though, so it is allowed behind an opt-in the caller may only set once the
      // owner has confirmed the date - which is exactly what the error below asks for.
      // This escape hatch is MCP-only: the public booking form (Contact) never offers a past
      // day, so a visitor still cannot book one.
      const backdated = a.date < time.date;
      if (backdated && !a.allowPast) {
        return fail(
          `That booking date (${a.date}) is in the past - the current date is ${time.date}. ` +
          "If you meant an upcoming meeting, call get_current_time and use today or a later date. " +
          "If you really are recording a meeting that already happened, confirm that exact date with the owner first, then call again with allowPast: true.",
        );
      }
      // Resolve the bucket before writing anything: a name the owner never created is
      // a refusal, not a new category (only the dashboard creates those).
      let categoryId: string | null = null;
      let categoryLabel = PERSONAL_CATEGORY_NAME;
      if (a.category) {
        const r = await resolveCategory(a.category);
        if (r.error) return fail(r.error);
        categoryId = r.id ?? null;
        categoryLabel = r.name || PERSONAL_CATEGORY_NAME;
      }

      // The owner's wall-clock date and time become one UTC instant, stored with the
      // clock it was read on; the dashboard and the public calendar show it from that.
      const zone = await hostClock();
      const startMs = ownerInstant(a.date, a.time, zone);
      const shown = hostWallClock(startMs, zone);
      const lengthMs = a.durationMinutes === undefined ? MEETING_MS : a.durationMinutes * 60000;
      const endMs = startMs + lengthMs;

      const id = `${now()}_${rand(4)}`;
      const payload = {
        Name: a.name,
        start: isoInstant(startMs),
        // An hour is the absence of `end`, as on every public booking.
        ...(lengthMs !== MEETING_MS ? { end: isoInstant(endMs) } : {}),
        ...zoneRecord(zone),
        ...(a.email ? { Email: a.email } : {}),
        ...(a.reason ? { "What For": a.reason } : {}),
        ...(a.meetingLink ? { MeetingLink: a.meetingLink } : {}),
        // Personal is the absence of the field, so only a real category is written.
        ...(categoryId ? { Category: categoryId } : {}),
        timestamp: now(),
      };
      const clash = () => fail(`${shown.date} at ${shown.time} collides with an existing booking. Check list_bookings and pick a free time.`);

      // A guest to meet online: a Calendar event with a Meet link first, as the public
      // booking form does, so the link is in the booking (and the guest's confirmation
      // mail) from its first write. The invite carries the name only, never the reason:
      // that can be the owner's own note.
      let meetingLink = a.meetingLink ?? "";
      let busyNote: string | undefined;
      if (a.email && !a.meetingLink && !backdated) {
        if (!(await calendarReady())) {
          return fail("Nothing was booked: Google Calendar isn't connected (or needs reconnecting) in the dashboard's Settings > Calendar. Book without an email, or pass a meetingLink.");
        }
        const calendar = ownerCalendar();
        // The owner picked this time, so their own busy calendar is a warning, not a refusal.
        try {
          if ((await calendar.busy(startMs, endMs)).length) {
            busyNote = "This overlaps something already in the owner's Google Calendar. Tell the owner.";
          }
        } catch { /* only a warning: the booking goes ahead */ }
        const email = a.email;
        const r = await bookWithCalendar(db(), { id, patch: payload, startMs, lengthMs }, {
          create: () => calendar.createEvent({
            bookingId: id, name: a.name, email, startTime: isoInstant(startMs), endTime: isoInstant(endMs),
          }),
          cancel: async (eventId) => (await calendar.cancelEvent(eventId ?? eventIdFor(id))) === "ok",
        });
        if (r.status === "clash") return clash();
        if (r.status === "refused") {
          return fail(r.invalidEmail
            ? `Nothing was booked: Google Calendar rejected ${email} as an attendee. Check the address with the owner.`
            : "Nothing was booked: Google Calendar refused to create the event. Tell the owner; they can book from the dashboard.");
        }
        if (r.status === "unconfirmed") {
          return fail("Nothing was booked: Google Calendar didn't confirm the event. " + (r.cancelled
            ? "A cancel was sent for it in case it was made."
            : "A cancel for it wasn't confirmed either, so ask the owner to check their calendar for a stray event."));
        }
        meetingLink = r.link;
      } else {
        // Checked against the stored meetings and written in one transaction, by the
        // same collision rule as the public booking form.
        const saved = await saveMeeting(db(), { id, patch: payload, startMs, lengthMs, isNew: true });
        if (saved === "clash") return clash();
      }
      return ok({
        status: "booked", id, start: payload.start, date: a.date, time: a.time, durationMinutes: lengthMs / 60000, category: categoryLabel,
        hasMeetingLink: !!meetingLink, ...(meetingLink ? { meetingLink } : {}),
        guestEmailed: !!a.email,
        ...(busyNote ? { calendarWarning: busyNote } : {}),
        ...(backdated ? { backdated: true, note: `Recorded on ${a.date}, which is in the past (today is ${time.date}).` } : {}),
      });
    });

  // ── Google Calendar sync ──────────────────────────────────────────
  // Moves and cancels go to the owner's calendar through the same connection the
  // dashboard uses (./calendarAuth), by the booking's exact event id only: an event is
  // never searched for by guest or time, which could find someone else's.

  /** What a calendar change did, in words for the result. Never throws into a tool call. */
  const calendarChange = async (change: () => Promise<ChangeOutcome>): Promise<{ ok: boolean; error?: string }> => {
    if (!(await calendarReady())) return { ok: false, error: "Google Calendar isn't connected in Settings > Calendar" };
    const outcome = await change();
    if (outcome === "ok") return { ok: true };
    return { ok: false, error: outcome === "refused" ? "the calendar refused the change" : "the calendar did not confirm the change" };
  };

  server.registerTool("update_booking",
    {
      title: "Update / reschedule a booking",
      description:
        "Change an existing booking by id (get ids from list_bookings). PARTIAL update: only the fields you " +
        "pass change, anything omitted is left as-is. Use it to reschedule (pass `date` and/or `time`), fix the " +
        "guest's name/email, edit the reason, attach a meeting link you already have, or change how long it runs (`durationMinutes`). " +
        "ALWAYS call get_current_time first and derive `date` from it - a date before today is rejected unless you pass `allowPast`. " +
        "Moving a booking onto a day that has already passed is owner-authorised only: confirm the exact date with the owner, get a clear yes, THEN call again with allowPast: true. " +
        "`category` refiles the booking - call list_categories first and pass an EXACT name from it, or \"Personal\" to clear it. " +
        "Rescheduling (or lengthening) onto a time that collides with another booking is refused. A move keeps the booking's length unless you pass `durationMinutes`. " +
        "Rescheduling or a new length also MOVES the matching Google Calendar event, so the guest's invite follows. " +
        "Check `calendar` in the result: if it did not succeed, tell the owner to fix that event from the dashboard.",
      inputSchema: {
        id: z.string().min(1).describe("booking id (see list_bookings)"),
        date: z.string().refine(isValidYmd, INVALID_DATE).optional().describe("new date, YYYY-MM-DD in the owner's timezone"),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().describe("new time, 24-hour HH:MM in the owner's timezone"),
        durationMinutes: duration.optional().describe("new length in minutes (15 to 480); omitted keeps the current length"),
        name: z.string().min(1).optional().describe("guest name"),
        email: z.string().email().optional().describe("guest email"),
        reason: z.string().optional().describe("what the call is for"),
        meetingLink: z.string().url().optional().describe("meeting URL you already have - never invent one"),
        allowPast: z.boolean().optional().describe("Set true ONLY to move this booking onto a day that has already passed, and ONLY after the owner has confirmed that exact date. Ignored for today/future dates."),
        category: z.string().optional().describe("Category name (exactly as list_categories returns it) or its id; \"Personal\" clears it back to the default. An unknown name is rejected."),
      },
      annotations: { destructiveHint: false },
    },
    async (a) => {
      const snap = await entries("meetings").doc(a.id).get();
      const existing = snap.exists ? snap.data() as Record<string, string | undefined> : null;
      if (!existing) return fail(`No booking with id ${a.id}. Use list_bookings to find the right id.`);

      // Same rule as add_booking: the past is refused unless the owner confirmed it. Moving a
      // booking backwards drags its Google Calendar event back with it, so it needs the nod too.
      if (a.date && a.date < time.date && !a.allowPast) {
        return fail(
          `That date (${a.date}) is in the past - the current date is ${time.date}. ` +
          "If you meant an upcoming slot, call get_current_time and use today or a later date. " +
          "If you really are moving this booking onto a day that has already passed, confirm that exact date with the owner first, then call again with allowPast: true.",
        );
      }

      // Same resolution rule as add_booking; "Personal" deletes the stored field so
      // there is only ever one representation of "uncategorised".
      let categoryLabel: string | null = null;
      const patch: Record<string, unknown> = {};
      if (a.category) {
        const r = await resolveCategory(a.category);
        if (r.error) return fail(r.error);
        patch.Category = r.id ?? FieldValue.delete();
        categoryLabel = r.name || PERSONAL_CATEGORY_NAME;
      }
      if (a.name) patch.Name = a.name;
      if (a.email) patch.Email = a.email;
      if (a.reason) patch["What For"] = a.reason;
      if (a.meetingLink) patch.MeetingLink = a.meetingLink;

      // A new date or time is read on the owner's clock; the part not passed keeps the
      // booking's current value there.
      const zone = await hostClock();
      const oldStart = slotStart(existing);
      const oldLength = meetingLength(existing) ?? MEETING_MS;
      const lengthMs = a.durationMinutes === undefined ? oldLength : a.durationMinutes * 60000;
      const slotMoved = !!(a.date || a.time);
      const lengthChanged = lengthMs !== oldLength;
      let startMs: number | null = null;
      if (slotMoved) {
        const was = oldStart === null ? null : ownerYmdHm(oldStart, zone);
        const date = a.date ?? was?.date;
        const at = a.time ?? was?.time;
        if (!date || !at) return fail("This booking has no readable start time, so pass both `date` and `time`.");
        startMs = ownerInstant(date, at, zone);
        patch.start = isoInstant(startMs);
        Object.assign(patch, zoneRecord(zone));
      } else if (lengthChanged) {
        if (oldStart === null) return fail("This booking has no readable start time, so pass `date` and `time` with the new length.");
        startMs = oldStart;
      }
      // The end moves with the start, so a rescheduled meeting keeps its length.
      if (startMs !== null) patch.end = lengthMs === MEETING_MS ? FieldValue.delete() : isoInstant(startMs + lengthMs);
      if (!Object.keys(patch).length) return fail("Nothing to update - pass at least one field to change.");

      // Move the calendar event when the slot (or the guest's details) actually changed.
      const finalStart = startMs ?? oldStart;
      const finalWhen = finalStart === null ? null : ownerYmdHm(finalStart, zone);
      const finalEmail = String(patch.Email ?? existing.Email ?? "");
      const finalName = String(patch.Name ?? existing.Name ?? "");

      // Saved first, in one transaction with the collision check (only when the slot
      // moves), so the calendar event never follows a move that was refused.
      const saved = await saveMeeting(db(), { id: a.id, patch, startMs, lengthMs, isNew: false });
      if (saved === "missing") return fail(`No booking with id ${a.id}. Use list_bookings to find the right id.`);
      if (saved === "clash") {
        return fail(`${finalWhen?.date} at ${finalWhen?.time} collides with another booking. Check list_bookings and pick a free time.`);
      }

      let calendar = "no calendar event attached to this booking";
      if (existing.GoogleEventId && (slotMoved || lengthChanged || patch.Name || patch.Email)) {
        const start = finalStart === null ? null : new Date(finalStart);
        if (!start) {
          calendar = "Could not read the booking's stored start time, so the calendar event was left alone.";
        } else {
          const eventId = existing.GoogleEventId;
          const r = await calendarChange(() => ownerCalendar().updateEvent({
            eventId,
            name: finalName,
            email: finalEmail,
            startTime: start.toISOString(),
            endTime: new Date(start.getTime() + lengthMs).toISOString(),
          }));
          calendar = r.ok
            ? "Google Calendar event updated - the guest's invite now shows the new details."
            : `Google Calendar event NOT updated (${r.error}). Tell the owner to fix it from the dashboard.`;
        }
      } else if ((slotMoved || lengthChanged) && existing.MeetingLink) {
        // A booking with a link but no stored event id (e.g. added over MCP): nothing to move.
        calendar = "This booking has a meeting link but no Google Calendar event id, so nothing was moved. Tell the owner to check it in the dashboard.";
      }

      return ok({
        status: "updated",
        id: a.id,
        changed: Object.keys(patch),
        start: finalStart === null ? null : isoInstant(finalStart),
        date: finalWhen?.date ?? null,
        time: finalWhen?.time ?? null,
        durationMinutes: lengthMs / 60000,
        calendar,
        ...(categoryLabel ? { category: categoryLabel } : {}),
        ...(a.date && a.date < time.date ? { backdated: true, note: `Moved to ${a.date}, which is in the past (today is ${time.date}).` } : {}),
      });
    });

  server.registerTool("cancel_booking",
    {
      title: "Cancel / delete a booking",
      description:
        "Cancel a booking by id (get ids from list_bookings): removes it from the dashboard, frees its slot on the " +
        "public booking calendar, AND cancels the matching Google Calendar event so the guest's invite is withdrawn. " +
        "IRREVERSIBLE - always confirm the exact booking (guest, date, time) with the owner before calling. " +
        "Check `calendar` in the result: if it did not succeed, tell the owner to cancel that event from the dashboard.",
      inputSchema: {
        id: z.string().min(1).describe("booking id (see list_bookings)"),
      },
      annotations: { destructiveHint: true },
    },
    async (a) => {
      const ref = entries("meetings").doc(a.id);
      const snap = await ref.get();
      const existing = snap.exists ? snap.data() as Record<string, string | undefined> : null;
      if (!existing) return fail(`No booking with id ${a.id}. Use list_bookings to find the right id.`);
      const at = slotStart(existing);
      const when = at === null ? null : ownerYmdHm(at, await hostClock());

      // Cancel the calendar event FIRST (same order as the dashboard): if it fails we have
      // not yet destroyed the details needed to find the event again.
      let calendar = "no calendar event attached to this booking";
      if (existing.GoogleEventId) {
        const eventId = existing.GoogleEventId;
        const r = await calendarChange(() => ownerCalendar().cancelEvent(eventId));
        calendar = r.ok
          ? "Google Calendar event cancelled - the guest's invite is withdrawn."
          : `Google Calendar event NOT cancelled (${r.error}). Tell the owner to cancel it from the dashboard.`;
      }

      await ref.delete();
      return ok({
        status: "cancelled",
        id: a.id,
        // Echo what was removed so the owner sees exactly what went.
        cancelled: { name: existing.Name, start: existing.start ?? null, date: when?.date ?? null, time: when?.time ?? null, email: existing.Email },
        calendar,
      });
    });
}
