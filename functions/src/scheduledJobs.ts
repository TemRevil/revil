/** The background jobs: the public projects mirror, the daily cleanup and the owner's busy times. */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { CALENDAR_SECRETS, CONNECTION, calendarStatus, markBrokenAlerted, ownerCalendar } from "./calendarAuth.js";
import { smtpUser } from "./mail.js";
import { escapeHtml as escHtml } from "./html.js";
import { BOOKING_WINDOW_DAYS, hostZone, parseAvailability } from "./booking.js";
import { emailShell } from "./emailShell.js";
import { handledProjectsMirror, sameMirror, type HandledProject } from "./handledProjects.js";
import { RATE_LIMITS } from "./limits.js";
import { MAIL_JOBS, jobId } from "./outbox.js";
import { attachmentPath, busyBlocks } from "./forms.js";
import { COLLECTIONS } from "./collections.js";
import { rateStampDay, ratesOn } from "./money.js";
import { AVAILABILITY, CALENDAR_BUSY, DAY_MS, db, messages, ourBucket, queue, refreshBookedSlots, type MessageDoc } from "./siteCore.js";

// =====================================================================
//  2d. mirrorTreasuryProjects - keeps the PUBLIC Settings/HandledProjects (the
//      homepage's "projects I handle") in step with the private TreasuryProjects,
//      whoever wrote it: the dashboard, Spark or the MCP tools. Only name, status
//      and position are published (./handledProjects holds the one projection).
// =====================================================================
export const mirrorTreasuryProjects = onDocumentWritten(
  { document: `${COLLECTIONS.treasuryProjects}/{projectId}`, region: "us-central1" },
  async () => {
    const srcRef = db.collection(COLLECTIONS.treasuryProjects);
    const outRef = db.doc("Settings/HandledProjects");
    // Rebuilt from a query of every project inside the transaction, never from the
    // one project this run fired for, so a run for an older write can't publish an
    // older list over a newer one.
    await db.runTransaction(async (tx) => {
      const [src, out] = await Promise.all([tx.get(srcRef), tx.get(outRef)]);
      const entries: Record<string, unknown> = {};
      for (const doc of src.docs) entries[doc.id] = doc.data();
      const next = handledProjectsMirror(entries);
      const prev = out.data()?.projects as Record<string, HandledProject> | undefined;
      const clean = !!prev && typeof prev === "object" && Object.keys(out.data() || {}).every((k) => k === "projects" || k === "lastWrite")
        && Object.values(prev).every((p) => !!p && typeof p === "object" && Object.keys(p).length === 3);
      if (clean && sameMirror(prev!, next)) return;
      // Replaces the whole doc, so any field an older build published is dropped.
      tx.set(outRef, { projects: next, lastWrite: FieldValue.serverTimestamp() });
    });
  },
);

// =====================================================================
//  2d-2. stampIncomeRates / stampSpendingRates - stamp each income and expense with the exchange rates
//      of its own date, whoever wrote it (the dashboard, Spark or the MCP tools), so
//      later rate moves never change what past money was worth (see entryAmount).
//      A changed date gets new rates; an entry already stamped for its date is left
//      alone, which also ends the second run this write itself causes.
// =====================================================================
async function stampRates(ref: FirebaseFirestore.DocumentReference, after: Record<string, unknown> | undefined): Promise<void> {
  const day = rateStampDay(after);
  if (!day) return;
  const rates = await ratesOn(day);
  if (!rates) {
    console.warn(`No exchange rates found for ${day}; ${ref.path} keeps today's rates until scripts/fill-entry-rates.mjs runs.`);
    return;
  }
  await db.runTransaction(async (tx) => {
    const now = await tx.get(ref);
    // The entry may have been deleted or re-dated while the rates were being fetched.
    if (!now.exists || rateStampDay(now.data()) !== day) return;
    tx.update(ref, { rates, ratesDate: day });
  });
}

const stampEntryRates = (col: string) => onDocumentWritten(
  { document: `${col}/{entryId}`, region: "us-central1" },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    await stampRates(after.ref, after.data());
  },
);
export const stampIncomeRates = stampEntryRates(COLLECTIONS.treasuryIncome);
export const stampSpendingRates = stampEntryRates(COLLECTIONS.treasurySpendings);

// =====================================================================
//  2e. cleanupAttachments - the daily sweep:
//      - contact uploads (emails/) no message points to, once a day old: Storage
//        rules can't count uploads, so this stops emails/ becoming free hosting;
//      - reply uploads (replies/) a day old: sendReply removes them once sent,
//        this catches replies that were never sent;
//      - rate-limit documents whose window has passed, and the two site-wide
//        lock documents the old limits used;
//      - delivered mail jobs older than 30 days (failed ones stay for the owner);
//      - Google Calendar connect attempts that were never finished;
//      - the public busy-slot list, so meetings that ended drop off it.
// =====================================================================
async function deleteOldUploads(prefix: string, keep: Set<string>, cutoff: number): Promise<number> {
  const [files] = await getStorage().bucket().getFiles({ prefix });
  let deleted = 0;
  for (const file of files) {
    if (keep.has(file.name)) continue;
    const created = Date.parse(String(file.metadata?.timeCreated || ""));
    if (!Number.isFinite(created) || created > cutoff) continue;
    try {
      await file.delete();
      deleted++;
    } catch (err) {
      console.error("Failed to delete an old upload:", (err as Error)?.message);
    }
  }
  return deleted;
}

async function deleteMatching(query: FirebaseFirestore.Query): Promise<number> {
  let deleted = 0;
  for (;;) {
    const snap = await query.limit(400).get();
    if (snap.empty) return deleted;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted += snap.size;
    if (snap.size < 400) return deleted;
  }
}

export const cleanupAttachments = onSchedule(
  { schedule: "every day 04:00", timeZone: "Etc/UTC", region: "us-central1" },
  async () => {
    const now = Date.now();
    const cutoff = now - DAY_MS;
    const bucket = ourBucket();

    const kept = await messages().select("Files Attached").get();
    const keep = new Set<string>();
    for (const doc of kept.docs) {
      for (const f of (doc.data() as MessageDoc)["Files Attached"] || []) {
        const path = attachmentPath(f?.url, bucket);
        if (path) keep.add(path);
      }
    }
    const steps: Array<[string, () => Promise<number | void>]> = [
      ["orphaned contact uploads", () => deleteOldUploads("emails/", keep, cutoff)],
      ["old reply uploads", () => deleteOldUploads("replies/", new Set(), cutoff)],
      ["expired rate limits", () => deleteMatching(db.collection(RATE_LIMITS).where("expiresAt", "<", new Date(now)))],
      ["legacy site-wide locks", async () => {
        await Promise.all(["contact", "meeting"].map((id) => db.collection(RATE_LIMITS).doc(id).delete()));
      }],
      ["delivered mail older than 30 days", () => deleteMatching(db.collection(MAIL_JOBS).where("sentAt", "<", now - 30 * DAY_MS))],
      ["expired calendar connect attempts", () => deleteMatching(db.collection(`${CONNECTION}/States`).where("expiresAt", "<", now))],
      ["busy-slot refresh", () => refreshBookedSlots()],
    ];
    for (const [label, step] of steps) {
      try {
        const n = await step();
        console.log(`cleanupAttachments: ${label}${typeof n === "number" ? `: ${n}` : " done"}`);
      } catch (err) {
        console.error(`cleanupAttachments: ${label} failed:`, (err as Error)?.message);
      }
    }
  },
);

// =====================================================================
//  2f. refreshCalendarBusy - every 10 minutes, the owner's busy times in their own
//      Google Calendar (start and end only, never what the events are) are read and
//      published with the booked meetings in Settings/BookedSlots, so the booking
//      page greys them out. bookMeeting checks the exact hour live as well, so a block
//      added since the last run can't be booked over.
//      When the calendar isn't connected, nothing is published; when Google stopped
//      honouring the connection, the owner is told once to reconnect.
// =====================================================================
export const refreshCalendarBusy = onSchedule(
  { schedule: "every 10 minutes", timeZone: "Etc/UTC", region: "us-central1", secrets: [...CALENDAR_SECRETS, smtpUser] },
  async () => {
    const status = await calendarStatus();
    let blocks: Array<{ start: string; end: string }> = [];
    if (status.connected && !status.broken) {
      const now = Date.now();
      const availability = (await db.doc(AVAILABILITY).get()).data() || {};
      try {
        const raw = await ownerCalendar().busy(now, now + (BOOKING_WINDOW_DAYS + 2) * DAY_MS);
        blocks = busyBlocks(raw, now, parseAvailability(availability), hostZone(availability));
      } catch (err) {
        // Keep what was published last: a short outage shouldn't open every busy time.
        console.error("refreshCalendarBusy: busy times could not be read:", (err as Error)?.message);
        return;
      }
    }

    if (status.broken && await markBrokenAlerted()) {
      await queue(jobId("calendar-broken", String(status.connectedAt)), {
        to: smtpUser.value(),
        fromName: "Revil Portfolio",
        subject: "Reconnect Google Calendar - bookings are paused",
        label: "Calendar disconnected",
        html: emailShell({
          title: "Reconnect Google Calendar",
          bodyHtml: `
          <h2>Google Calendar needs reconnecting</h2>
          <p>Google stopped accepting the site's connection to ${escHtml(status.account || "your calendar")} (it was revoked, or the account's password changed). Until it is reconnected, visitors can't book calls and the booking page doesn't know when you're busy.</p>
          <p>Open the dashboard, then Settings, then Calendar, and choose Reconnect.</p>
        `,
        }),
      });
    }

    const ref = db.doc(CALENDAR_BUSY);
    const cur = (await ref.get()).data()?.Blocks;
    if (JSON.stringify(cur || []) === JSON.stringify(blocks)) return;
    await ref.set({ Blocks: blocks, readAt: Date.now() });
    await refreshBookedSlots();
  },
);
