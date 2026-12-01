/** The Firestore triggers that mail the owner and the visitor when a message or meeting is written. */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { getStorage } from "firebase-admin/storage";
import { smtpUser } from "./mail.js";
import { escapeHtml as escHtml } from "./html.js";
import { hostWallClock, slotStart } from "./booking.js";
import { ACCENT, SITE_URL, emailShell } from "./emailShell.js";
import { MEET_LINK_RE } from "./googleCalendar.js";
import { jobId } from "./outbox.js";
import { attachmentPath, timeAtOffset, visitorOffset } from "./forms.js";
import { COLLECTIONS } from "./collections.js";
import { GUEST_EMAIL_RE, cancelNotices } from "./meetingNotices.js";
import { escAttr, escSubject, guestAckMail, guestCancelMail, hostTime, infoRows, ourBucket, ownerInboxes, queue, readHostZone, refreshBookedSlots, type MeetingDoc, type MessageDoc } from "./siteCore.js";

// =====================================================================
//  2. notifyCanaryMessage / notifyCanaryMeeting - Firestore triggers, one run per
//     message or meeting document.
//     A new message or meeting queues the owner's notification and the visitor's
//     acknowledgement; a cancelled meeting tells both; a deleted message has its
//     uploads removed; every meeting write refreshes the public busy-slot list.
//
//     Every mail is queued under an id made from the entry's id, and a job is
//     only ever created once, so a trigger that runs twice for one write can't
//     send anything twice.
// =====================================================================
export const notifyCanaryMessage = onDocumentWritten(
  {
    document: `${COLLECTIONS.messages}/{messageId}`,
    region: "us-central1",
    secrets: [smtpUser],
  },
  async (event) => {
    const key = event.params.messageId;
    const before = event.data?.before?.exists ? event.data.before.data() as MessageDoc : null;
    const e = event.data?.after?.exists ? event.data.after.data() as MessageDoc : null;
    const bucket = ourBucket();

    // ── A deleted message: remove its uploads ──────────────────
    // Only paths that really are contact uploads (emails/<folder>/<file> in our
    // bucket). A hand-edited entry naming any other file - a site image - is skipped.
    if (before && !e) {
      for (const f of before["Files Attached"] || []) {
        const path = attachmentPath(f?.url, bucket);
        if (!path) {
          if (f?.url) console.warn(`Message ${key}: skipped an attachment link outside emails/`);
          continue;
        }
        try {
          await getStorage().bucket().file(path).delete({ ignoreNotFound: true });
        } catch (err) {
          console.error(`Failed to delete an attachment of message ${key}:`, (err as Error)?.message);
        }
      }
      return;
    }

    // ── A new message ──────────────────────────────────────────
    if (before || !e || !e.Name) return;
    const owner = ownerInboxes();
    const zone = await readHostZone();
    {
      const sentAt = Number(new Date(e.Timestamp ?? NaN));
      const ts = Number.isFinite(sentAt) ? hostTime(sentAt, zone) : "Unknown";

      const files = e["Files Attached"] || [];
      const attachmentHtml = files.length
        ? `<div class="divider"></div>
             <p style="font-size:13px;margin-bottom:8px">ATTACHMENTS</p>
             ${files.map((f) => attachmentPath(f?.url, bucket)
                // An unverified URL is shown as plain text, never as a clickable link.
                ? `<p style="margin:4px 0"><a href="${escAttr(f.url)}" style="color:#3395ff;text-decoration:none">${escHtml(f.name)}</a></p>`
                : `<p style="margin:4px 0">${escHtml(f?.name)} <span style="font-size:12px">(link not verified - open from the dashboard)</span></p>`)
              .join("")}`
        : "";

      const safeName = escHtml(e.Name);
      const safeEmailAttr = escAttr(e.Email);
      await queue(jobId("contact-owner", key), {
        to: owner,
        fromName: "Revil Portfolio",
        replyTo: GUEST_EMAIL_RE.test(String(e.Email || "")) ? e.Email : undefined,
        subject: escSubject(`New message from ${e.Name}`),
        label: "Contact notification",
        html: emailShell({
          title: "New Message Received",
          preheader: `${e.Name} sent you a message`,
          bodyHtml: `
          <h2>New Contact Message</h2>
          <p>You received a new message through your portfolio.</p>
          <div class="divider"></div>
          <div>${infoRows([
            ["From", safeName],
            ["Email", `<a href="mailto:${safeEmailAttr}" style="color:#3395ff;text-decoration:none">${escHtml(e.Email)}</a>`],
            ["Phone", `${escHtml(e.Number || "Not provided")} ${e.Whatsapp ? `<span class="badge badge-green">WhatsApp</span>` : ""}`],
            ["Time", escHtml(ts)],
          ])}</div>
          <div class="divider"></div>
          <p style="font-size:13px;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px">MESSAGE</p>
          <div class="message-box">${escHtml(e.Message || "").replace(/\n/g, "<br/>")}</div>
          ${attachmentHtml}
          <div style="margin-top:24px;text-align:center">
            <a href="mailto:${safeEmailAttr}?subject=Re: Portfolio Contact" class="btn">Reply to ${safeName}</a>
          </div>
        `,
          footerHtml: `Sent from <a href="${SITE_URL}" style="color:#3395ff;text-decoration:none">temrevil.com</a> contact form`,
        }),
      });

      if (e.Ack !== false && GUEST_EMAIL_RE.test(String(e.Email || ""))) {
        await queue(jobId("contact-ack", key), guestAckMail(String(e.Email), e.Name,
          "I got your message",
          "Thanks for reaching out through my portfolio - your message has landed in my inbox.",
          [], "", "Contact acknowledgement"));
      }
    }

  },
);

export const notifyCanaryMeeting = onDocumentWritten(
  {
    document: `${COLLECTIONS.meetings}/{meetingId}`,
    region: "us-central1",
    secrets: [smtpUser],
  },
  async (event) => {
    const key = event.params.meetingId;
    const before = event.data?.before?.exists ?? false;
    const m = event.data?.after?.exists ? event.data.after.data() as MeetingDoc : null;

    // ── A new meeting ──────────────────────────────────────────
    if (!before && m && m.Name) {
      const owner = ownerInboxes();
      const zone = await readHostZone();
      const meetLink = typeof m.MeetingLink === "string" && MEET_LINK_RE.test(m.MeetingLink) ? m.MeetingLink : null;
      const meetButton = meetLink
        ? `<div style="margin-top:24px;text-align:center"><a href="${escAttr(meetLink)}" class="btn">Join Google Meet</a></div>`
        : "";
      const at = slotStart(m);
      const guestOffset = visitorOffset(m.UserTimezone);
      const ownerWhen = at === null ? "Unknown time" : hostTime(at, zone);
      const guestWhen = at !== null && guestOffset !== null ? timeAtOffset(at, guestOffset) : null;
      const wall = at === null ? null : hostWallClock(at, zone);
      const subjectWhen = wall ? ` on ${wall.date} at ${wall.time}` : "";

      const mName = escHtml(m.Name);
      await queue(jobId("meeting-owner", key), {
        to: owner,
        fromName: "Revil Portfolio",
        replyTo: GUEST_EMAIL_RE.test(String(m.Email || "")) ? m.Email : undefined,
        subject: escSubject(`Meeting booked: ${m.Name}${subjectWhen}`),
        label: "Booking notification",
        html: emailShell({
          title: "New Meeting Booked",
          preheader: `${m.Name} booked a meeting${wall ? ` on ${wall.date}` : ""}`,
          bodyHtml: `
          <h2>New Meeting Booked</h2>
          <p>Someone scheduled a meeting through your portfolio.</p>
          <div class="divider"></div>
          <div>${infoRows([
            ["Guest", mName],
            ["Email", `<a href="mailto:${escAttr(m.Email)}" style="color:#3395ff;text-decoration:none">${escHtml(m.Email)}</a>`],
            ["Your time", `<span class="badge badge-blue">${escHtml(ownerWhen)}</span>`],
            ...(guestWhen ? [["Guest time", escHtml(guestWhen)] as [string, string]] : []),
            ["Reason", escHtml(m["What For"] || m.Reason || "Not specified")],
          ])}</div>
          ${meetButton}
        `,
          footerHtml: `Sent from <a href="${SITE_URL}" style="color:#3395ff;text-decoration:none">temrevil.com</a> meeting system`,
        }),
      });

      if (m.Ack !== false && GUEST_EMAIL_RE.test(String(m.Email || ""))) {
        // The time is computed from the booked instant on the guest's own clock, not
        // copied from anything the browser sent.
        await queue(jobId("meeting-ack", key), guestAckMail(String(m.Email), m.Name,
          "Your call is booked",
          "Thanks for booking a call - it's on my calendar.",
          [["When", escHtml(guestWhen || ownerWhen)]], meetButton, "Booking acknowledgement"));
      }
    }

    // ── A cancelled meeting ────────────────────────────────────
    // Deleted from the dashboard, by the MCP's cancel_booking or the dashboard assistant.
    // Only a call that was still ahead is a cancellation (cancelNotices decides); the
    // calendar invite itself is withdrawn by whoever deleted it, which also makes Google
    // send the guest its own cancellation.
    const gone = before && !m ? event.data?.before?.data() as MeetingDoc | undefined : undefined;
    if (gone) {
      const at = slotStart(gone);
      const notice = cancelNotices({ Name: gone.Name, Email: gone.Email, Ack: gone.Ack, startMs: at }, Date.now());
      if (notice.owner && at !== null) {
        const zone = await readHostZone();
        const wall = hostWallClock(at, zone);
        const ownerWhen = hostTime(at, zone);
        const guestOffset = visitorOffset(gone.UserTimezone);
        const guestWhen = guestOffset !== null ? timeAtOffset(at, guestOffset) : ownerWhen;
        const hasEmail = GUEST_EMAIL_RE.test(String(gone.Email || ""));
        await queue(jobId("meeting-cancel-owner", key), {
          to: ownerInboxes(),
          fromName: "Revil Portfolio",
          ...(hasEmail ? { replyTo: String(gone.Email) } : {}),
          subject: escSubject(`Meeting cancelled: ${gone.Name} on ${wall.date} at ${wall.time}`),
          label: "Cancellation notification",
          html: emailShell({
            title: "Meeting Cancelled",
            preheader: `${gone.Name}'s call on ${wall.date} is off the calendar`,
            bodyHtml: `
          <h2>Meeting Cancelled</h2>
          <p>This call was cancelled and its slot is free again on the booking calendar.</p>
          <div class="divider"></div>
          <div>${infoRows([
            ["Guest", escHtml(gone.Name)],
            ["Email", hasEmail
              ? `<a href="mailto:${escAttr(gone.Email)}" style="color:${ACCENT};text-decoration:none">${escHtml(gone.Email)}</a>`
              : "Not provided"],
            ["Was at", escHtml(ownerWhen)],
            ["Reason", escHtml(gone["What For"] || gone.Reason || "Not specified")],
            ["Guest told", notice.guest ? "Yes, by email" : "No"],
          ])}</div>
        `,
            footerHtml: `Sent from <a href="${SITE_URL}" style="color:${ACCENT};text-decoration:none">temrevil.com</a> meeting system`,
          }),
        });
        if (notice.guest) {
          await queue(jobId("meeting-cancel", key), guestCancelMail(notice.guest, gone.Name, guestWhen));
        }
      }
    }

    // ── Public busy slots ──────────────────────────────────────
    // CanaryMeetings is admin-only (visitor details, Meet links); the public calendar
    // reads Settings/BookedSlots instead, rebuilt from a query of every meeting that
    // has not ended. Writing that doc does not re-trigger this function.
    try {
      await refreshBookedSlots();
    } catch (err) {
      console.error("Failed to refresh booked slots:", (err as Error)?.message);
    }
  },
);
