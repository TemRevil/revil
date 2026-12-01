/** The owner's own calls from the dashboard: sign-in alerts, receipts, replies, mail retries and Spark. */
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getAuth } from "firebase-admin/auth";
import { FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { defineSecret } from "firebase-functions/params";
import { HELLO_EMAIL, createTransporter, resendKey, smtpUser } from "./mail.js";
import { escapeHtml as escHtml } from "./html.js";
import { clientIp } from "./geoip.js";
import { SITE_URL, emailShell } from "./emailShell.js";
import { jobId, retryFailed } from "./outbox.js";
import { replyPath } from "./forms.js";
import { COLLECTIONS } from "./collections.js";
import { GUEST_EMAIL_RE } from "./meetingNotices.js";
import { db, escSubject, hostTime, infoRows, queue, readHostZone, requireAdmin } from "./siteCore.js";

// LLM provider key for the dashboard assistant ("Spark"). Held server-side so it
// never ships in the public client bundle.
const llmApiKey = defineSecret("LLM_API_KEY");

// =====================================================================
//  2c-ii. retryMailJob - admin-only: put a failed MailJobs entry back in the queue
//          and try it at once. The job's recipient and content are never taken from
//          the caller - only its id - so this can only resend what the functions
//          queued. MailJobs is read-only to every client (firestore.rules).
// =====================================================================
export const retryMailJob = onCall(
  { region: "us-central1", enforceAppCheck: true, secrets: [resendKey] },
  async (request) => {
    await requireAdmin(request.auth, "Admin only.");
    const id = (request.data as { id?: unknown } | undefined)?.id;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) {
      throw new HttpsError("invalid-argument", "A mail job id is required.");
    }
    const status = await retryFailed(id);
    if (!status) throw new HttpsError("failed-precondition", "Only a failed mail job can be retried.");
    return { status };
  },
);

// =====================================================================
//  3. notifyLogin - Callable function triggered by dashboard on sign-in
//     Queues an email alert with date/time/device info. A sign-in by anyone
//     but the owner is refused here: the account is deleted (the page's own
//     client-side delete can fail and leave it behind) and the owner gets a
//     "blocked sign-in" alert, at most one per BLOCKED_ALERT_EVERY_MS so a
//     script can't flood the inbox (every attempt is still counted).
// =====================================================================
const BLOCKED_ALERT_EVERY_MS = 10 * 60 * 1000;

async function blockSignIn(auth: { uid: string; token?: Record<string, unknown> }, userAgent: unknown, ip: string): Promise<void> {
  const email = String(auth.token?.email || "Unknown");
  try {
    await getAuth().deleteUser(auth.uid);
  } catch (err) {
    console.error("[notifyLogin] could not delete blocked account:", (err as Error)?.message);
  }
  const ref = db.doc("Security/blockedSignIns");
  const now = Date.now();
  const shouldAlert = await db.runTransaction(async (tx) => {
    const last = Number((await tx.get(ref)).data()?.lastAlertAt || 0);
    const alert = now - last >= BLOCKED_ALERT_EVERY_MS;
    tx.set(ref, {
      count: FieldValue.increment(1),
      lastAttemptAt: now,
      lastEmail: email,
      ...(alert ? { lastAlertAt: now } : {}),
    }, { merge: true });
    return alert;
  });
  console.warn("[notifyLogin] blocked a non-admin sign-in", { alerted: shouldAlert });
  if (!shouldAlert) return;
  const when = hostTime(now, await readHostZone());
  await queue(jobId("blocked-sign-in", String(now)), {
    to: smtpUser.value(),
    fromName: "Revil Security",
    subject: escSubject(`Blocked sign-in: ${email}`),
    label: "Blocked sign-in",
    html: emailShell({
      title: "Blocked sign-in",
      preheader: `Someone who isn't you tried to sign in: ${email}`,
      bodyHtml: `
        <h2>Blocked sign-in</h2>
        <p>An account that isn't yours signed in on the admin page. It was refused and deleted; it never reached any private data.</p>
        <div class="divider"></div>
        <div>${infoRows([
          ["Account", escHtml(email)],
          ["When", escHtml(when)],
          ["IP Address", escHtml(ip)],
          ["Device", `<span style="font-size:13px">${escHtml(String(userAgent || "Unknown"))}</span>`],
        ])}</div>
        <div class="divider"></div>
        <p style="font-size:13px">Further attempts within 10 minutes are counted but not emailed.</p>
      `,
      footerHtml: `Security alert from <a href="${SITE_URL}" style="color:#3395ff;text-decoration:none">temrevil.com</a>`,
    }),
  });
}

export const notifyLogin = onCall(
  {
    region: "us-central1",
    secrets: [smtpUser],
    enforceAppCheck: true,
  },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Sign in required.");
    const auth = request.auth;
    const { userAgent, provider } = request.data || {};
    // The same client-IP rule the rate limits use. It is still caller-influenced
    // input (see geoip.ts), so it is escaped like any other field.
    const ip = clientIp(request.rawRequest.headers, request.rawRequest.ip) || "Unknown";
    // Only the owner may sign in - and the gate fails closed. Anyone else is removed.
    try {
      await requireAdmin(auth, "Access denied.");
    } catch {
      await blockSignIn(auth, userAgent, ip);
      throw new HttpsError("permission-denied", "Access denied - account not recognized.");
    }

    const now = Date.now();
    const when = hostTime(now, await readHostZone());
    await queue(jobId("login", auth.uid, String(now)), {
      to: smtpUser.value(),
      fromName: "Revil Security",
      subject: escSubject(`Login alert: ${when}`),
      label: "Login alert",
      html: emailShell({
        title: "Login Alert",
        preheader: `Sign-in detected ${when}`,
        bodyHtml: `
        <h2>Sign-In Detected</h2>
        <p>A sign-in to your portfolio admin was detected.</p>
        <div class="divider"></div>
        <div>${infoRows([
          ["Account", escHtml(auth.token?.email || "Unknown")],
          ["Provider", `<span class="badge badge-blue">${escHtml(provider || "google.com")}</span>`],
          ["When", escHtml(when)],
          ["IP Address", `<code>${escHtml(ip)}</code>`],
          ["Device", `<span style="font-size:13px">${escHtml(userAgent || "Unknown")}</span>`],
        ])}</div>
        <div class="divider"></div>
        <p style="font-size:13px">If this wasn't you, change your password immediately and review your account security.</p>
      `,
        footerHtml: `Security alert from <a href="${SITE_URL}" style="color:#3395ff;text-decoration:none">temrevil.com</a>`,
      }),
    });
    return { status: "queued" };
  },
);

// =====================================================================
//  3b. sendReceipt - admin-only: email a project receipt to a customer.
//      The dashboard builds the receipt HTML (same string it previews and
//      lets you download) and passes it here; this just verifies the caller
//      is the owner, validates, and sends it via Resend from hello@temrevil.com.
//      Emailing prebuilt HTML is safe because it's admin-only + App Check.
// =====================================================================
export const sendReceipt = onCall(
  {
    region: "us-central1",
    secrets: [smtpUser, resendKey],
    enforceAppCheck: true,
  },
  async (request) => {
    await requireAdmin(request.auth, "Only the portfolio owner can send receipts.");

    const { to, subject, html, meta } = (request.data || {}) as {
      to?: string; subject?: string; html?: string;
      meta?: { receiptNo?: string; currency?: string; total?: number; balance?: number; projectIds?: string[]; projectNames?: string[] };
    };
    const email = String(to || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      throw new HttpsError("invalid-argument", "A valid customer email is required.");
    }
    // Guard against an empty or absurdly large payload (it's built by the admin's
    // dashboard, but still worth a sane bound).
    if (typeof html !== "string" || html.length < 40 || html.length > 200000) {
      throw new HttpsError("invalid-argument", "Receipt content is missing or too large.");
    }

    try {
      const transporter = createTransporter();
      const owner = smtpUser.value();
      await transporter.sendMail({
        from: `"Tem Revil" <${HELLO_EMAIL}>`,
        to: email,
        // Keep the owner a silent copy of every receipt sent, unless they're the recipient.
        bcc: owner && owner.toLowerCase() !== email.toLowerCase() ? owner : undefined,
        replyTo: HELLO_EMAIL,
        subject: (subject ? String(subject).slice(0, 200) : "") || "Your receipt from Tem Revil",
        html,
      });
      console.log("Receipt emailed");

      // Log it to the sent-receipts history (best-effort; a logging failure must not
      // fail the send, which already went out).
      try {
        const id = `rcp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        await db.collection(COLLECTIONS.treasuryReceipts).doc(id).set({
          receiptNo: meta?.receiptNo || "",
          to: email,
          sentAt: Date.now(),
          currency: meta?.currency || "USD",
          total: typeof meta?.total === "number" ? meta.total : 0,
          ...(typeof meta?.balance === "number" ? { balance: meta.balance } : {}),
          projectIds: Array.isArray(meta?.projectIds) ? meta.projectIds : [],
          projectNames: Array.isArray(meta?.projectNames) ? meta.projectNames : [],
          via: "dashboard",
        });
      } catch (logErr) {
        console.error("Receipt sent but history log failed:", logErr);
      }

      return { status: "sent" };
    } catch (err) {
      console.error("Failed to send receipt:", err);
      throw new HttpsError("internal", "Failed to send the receipt email.");
    }
  },
);

// =====================================================================
//  3c. sendReply - admin-only: reply to a contact message from the
//      dashboard composer. The dashboard builds the branded HTML (the
//      same string it previews) and uploads any attachments to Storage
//      under replies/<folder>/; this verifies the caller is the owner,
//      reads those objects from our own bucket, sends the reply via
//      Resend from hello@temrevil.com (owner bcc'd), then deletes them.
// =====================================================================
export const sendReply = onCall(
  {
    region: "us-central1",
    secrets: [smtpUser, resendKey],
    enforceAppCheck: true,
    memory: "512MiB",
    timeoutSeconds: 120,
  },
  async (request) => {
    await requireAdmin(request.auth, "Only the portfolio owner can send replies.");

    const { to, subject, html, attachments } = (request.data || {}) as {
      to?: string; subject?: string; html?: string;
      attachments?: { name?: string; url?: string }[];
    };
    const email = String(to || "").trim();
    if (!GUEST_EMAIL_RE.test(email)) {
      throw new HttpsError("invalid-argument", "A valid recipient email is required.");
    }
    if (typeof html !== "string" || html.length < 40 || html.length > 200000) {
      throw new HttpsError("invalid-argument", "Reply content is missing or too large.");
    }

    // Read attachments straight from our own Storage bucket (the dashboard uploaded
    // them to replies/<folder>/). Restricting to that prefix means this can never be
    // steered into reading unrelated objects, and there's no external fetch (no SSRF).
    const MAX_FILES = 10;
    const MAX_TOTAL = 20 * 1024 * 1024;
    const mailAttachments: { filename: string; content: Buffer }[] = [];
    const uploaded: string[] = [];
    if (Array.isArray(attachments) && attachments.length) {
      if (attachments.length > MAX_FILES) {
        throw new HttpsError("invalid-argument", `At most ${MAX_FILES} attachments per reply.`);
      }
      const bucket = getStorage().bucket();
      let total = 0;
      for (const a of attachments) {
        const path = replyPath(a?.url, bucket.name);
        if (!path) {
          throw new HttpsError("invalid-argument", "Invalid attachment reference.");
        }
        uploaded.push(path);
        try {
          const [buf] = await bucket.file(path).download();
          total += buf.length;
          if (total > MAX_TOTAL) {
            throw new HttpsError("invalid-argument", "Attachments exceed the 20 MB total limit.");
          }
          mailAttachments.push({
            filename: String(a?.name || path.split("/").pop() || "attachment"),
            content: buf,
          });
        } catch (err) {
          if (err instanceof HttpsError) throw err;
          console.error("Failed to read a reply attachment:", (err as Error)?.message);
          throw new HttpsError("internal", "Could not read one of the attachments.");
        }
      }
    }

    try {
      const transporter = createTransporter();
      const owner = smtpUser.value();
      await transporter.sendMail({
        from: `"Tem Revil" <${HELLO_EMAIL}>`,
        to: email,
        // Keep the owner a silent copy of every reply sent, unless they're the recipient.
        bcc: owner && owner.toLowerCase() !== email.toLowerCase() ? owner : undefined,
        replyTo: HELLO_EMAIL,
        subject: (subject ? String(subject).slice(0, 200) : "") || "Reply from Tem Revil",
        html,
        attachments: mailAttachments.length ? mailAttachments : undefined,
      });
      console.log(`Reply emailed (${mailAttachments.length} attachment(s))`);
      // The uploads were only the way into this one mail: they go once it is sent.
      // (The daily cleanup removes any left by a reply that never went out.)
      await Promise.all(uploaded.map((p) => getStorage().bucket().file(p).delete({ ignoreNotFound: true })
        .catch((e) => console.error("Failed to remove a sent reply's upload:", (e as Error)?.message))));
      return { status: "sent" };
    } catch (err) {
      console.error("Failed to send reply:", err);
      throw new HttpsError("internal", "Failed to send the reply email.");
    }
  },
);

// =====================================================================
//  4. llm - admin-only proxy for the dashboard assistant ("Spark")
//     Holds the provider API key server-side (Secret Manager) so it never
//     ships in the public client bundle. The client sends the provider-native
//     request body; this function injects the key and forwards to the fixed
//     provider endpoint (no arbitrary URLs → no SSRF). App Check enforced.
// =====================================================================

/** Detect the provider from the server key's prefix (mirrors src/lib/llm.ts). */
function detectLlmProvider(key: string): "anthropic" | "gemini" | "openai" | null {
  if (!key) return null;
  if (key.startsWith("sk-ant")) return "anthropic";
  if (key.startsWith("AIza") || key.startsWith("AQ.")) return "gemini";
  if (key.startsWith("sk-")) return "openai";
  return null;
}

export const llm = onCall(
  {
    region: "us-central1",
    secrets: [llmApiKey],
    enforceAppCheck: true,
  },
  async (request) => {
    await requireAdmin(request.auth, "Admin only.");

    const key = (llmApiKey.value() || "").trim();
    const provider = detectLlmProvider(key);
    if (!provider) {
      throw new HttpsError("failed-precondition", "Server LLM key is not configured.");
    }

    const { kind, model, body } = request.data || {};

    // The client asks which provider the server key is, so it can build native
    // requests / parse responses without ever seeing the key.
    if (kind === "provider") return { provider };

    if (kind !== "models" && kind !== "chat") {
      throw new HttpsError("invalid-argument", "kind must be 'provider', 'models', or 'chat'.");
    }
    // model is interpolated into the Gemini URL path - allow only safe chars.
    if (kind === "chat" && (typeof model !== "string" || !/^[A-Za-z0-9.\-_]+$/.test(model))) {
      throw new HttpsError("invalid-argument", "Invalid model id.");
    }

    // Build the outbound request from a fixed host map (never a client-supplied URL).
    let url: string;
    let method = "GET";
    let headers: Record<string, string> = {};
    let reqBody: string | undefined;
    if (provider === "anthropic") {
      headers = { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" };
      if (kind === "models") {
        url = "https://api.anthropic.com/v1/models?limit=100";
      } else {
        url = "https://api.anthropic.com/v1/messages";
        method = "POST";
        reqBody = JSON.stringify(body || {});
      }
    } else if (provider === "openai") {
      headers = { Authorization: `Bearer ${key}`, "content-type": "application/json" };
      if (kind === "models") {
        url = "https://api.openai.com/v1/models";
      } else {
        url = "https://api.openai.com/v1/chat/completions";
        method = "POST";
        reqBody = JSON.stringify(body || {});
      }
    } else {
      // gemini - key goes in the query string
      const enc = encodeURIComponent(key);
      if (kind === "models") {
        url = `https://generativelanguage.googleapis.com/v1beta/models?key=${enc}`;
      } else {
        url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${enc}`;
        method = "POST";
        headers = { "content-type": "application/json" };
        reqBody = JSON.stringify(body || {});
      }
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    try {
      const r = await fetch(url, { method, headers, body: reqBody, signal: ctrl.signal });
      const text = await r.text();
      let data: unknown;
      try { data = JSON.parse(text); } catch { data = text; }
      // Pass the provider's status through so the client surfaces real errors.
      return { ok: r.ok, status: r.status, data };
    } catch (err) {
      console.error("llm proxy error:", err);
      throw new HttpsError("internal", "LLM request failed.");
    } finally {
      clearTimeout(timer);
    }
  },
);
