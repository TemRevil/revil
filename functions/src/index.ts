// First, so the Admin app is initialized before any other module loads.
import "./siteCore.js";

// ── Secrets (set via: firebase functions:secrets:set NAME) ────────────
// The email ones (SMTP_USER, RESEND_API_KEY) live in ./mail with the sender, and the
// Google Calendar connection's (GOOGLE_OAUTH_CLIENT_SECRET, CALENDAR_TOKEN_KEY) in
// ./calendarAuth.

// Remote MCP server (agentic portfolio access over OAuth) and its daily cleanup -
// defined in their own module and re-exported so `firebase deploy --only functions:mcp` works.
export { mcp, cleanupMcp } from "./mcp.js";

// The owner's Google Calendar connection (Settings > Calendar): see ./calendarAuth.
export { googleCalendar, calendarOAuth } from "./calendarAuth.js";

// Mail is delivered by the outbox (./outbox): every notification is a MailJobs
// document first, retried until it is sent and kept as `failed` if it never is.
export { sendMail, retryMail } from "./outbox.js";

// =====================================================================
//  1. Visit recording - see ./analytics.ts
//     `trackSession` replaced the old `syncSession`, which merged every visit
//     through a link into one string field and was never actually App Check
//     enforced (onRequest ignores that option). syncSession is gone.
// =====================================================================
export { trackSession } from "./analytics.js";

// The rest live in their own modules, re-exported here under the same names so
// every deployed function keeps its name.
export { notifyCanaryMessage, notifyCanaryMeeting } from "./siteNotices.js";
export { submitContact, bookMeeting, syncMeeting } from "./publicForms.js";
export { mirrorTreasuryProjects, stampIncomeRates, stampSpendingRates, cleanupAttachments, refreshCalendarBusy } from "./scheduledJobs.js";
export { retryMailJob, notifyLogin, sendReceipt, sendReply, llm } from "./ownerActions.js";
