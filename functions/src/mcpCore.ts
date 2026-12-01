/**
 * What every part of the MCP server shares: the Firestore handle, the settings and
 * admin checks, the owner's clock, the tool result helpers, the audit log and the
 * small readers the tools use (availability, categories, receipt mail).
 */
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import type { Response } from "express";
import { getFirestore, type QuerySnapshot } from "firebase-admin/firestore";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Currency, Rates } from "./money";
import { MAX_MEETING_MINUTES, MIN_MEETING_MINUTES, hostZone, parseAvailability, type HostZone } from "./booking";
import { COLLECTIONS } from "./collections";
import { HELLO_EMAIL, smtpUser } from "./mail";
import { jobId, sendNow, type MailMessage } from "./outbox";
import { adminChecker, parseMcpConfig, rand, type AdminSubject, type GrantDeps, type McpCfg } from "./mcpGrants";

// The MCP server class is loaded via dynamic import() below (the SDK is ESM-only),
// which resolves to the package's ESM build. Type against that same build - a plain
// `import type` from a CommonJS module resolves to the CJS build, whose McpServer is
// nominally distinct (private fields), so the two wouldn't be assignable.
export type McpServerInstance = import("@modelcontextprotocol/sdk/server/mcp.js", { with: { "resolution-mode": "import" } }).McpServer;

// Portfolio origin (an authorized Firebase Auth domain) that hosts /mcp-login.
export const SITE_URL = (process.env.MCP_SITE_URL || "https://temrevil.com").replace(/\/+$/, "");

/** How long a subject's admin status is trusted between Firebase Auth lookups on MCP calls. */
export const ADMIN_CHECK_TTL_MS = 5 * 60 * 1000;

/** A booking's length in whole minutes, as add_booking and update_booking take it. */
export const duration = z.number().int().min(MIN_MEETING_MINUTES).max(MAX_MEETING_MINUTES);

/** The treasury's own default currency (DEFAULT_CONFIG.defaultCurrency in src/lib/treasury.ts). */
export const DEFAULT_TREASURY_CURRENCY: Currency = "USD";

// ── small helpers ──────────────────────────────────────────────────

/**
 * Every opaque value we hand out (auth code, access/refresh token, login state,
 * approval) is base64url, and each one is pasted into a document path. Check the
 * shape before it gets there: a caller-supplied value carrying `/` addresses a
 * different document, and one with an odd segment count throws instead of
 * returning a clean 400.
 */
export const OPAQUE_RE = /^[A-Za-z0-9_-]{8,128}$/;
export const opaque = (v: unknown): string | null => (typeof v === "string" && OPAQUE_RE.test(v) ? v : null);
export const now = (): number => Date.now();

/** A query/body value that must be a single string of bounded length (arrays and objects refused). */
export function strParam(v: unknown, max: number): string | null {
  return typeof v === "string" && v.length <= max ? v : null;
}

export function json(res: Response, status: number, obj: unknown): void {
  res.set("Content-Type", "application/json");
  res.set("Cache-Control", "no-store");
  res.status(status).send(JSON.stringify(obj));
}

// External base URL of THIS function (must include the /mcp path segment). Pinned to
// the MCP_BASE_URL env so the OAuth metadata + login callback advertise a stable,
// exact origin. We deliberately do NOT fall back to the request's Host header: that
// value is client-controlled, and trusting it would let a spoofed Host poison the
// advertised OAuth endpoints and the token callback URL. MCP_BASE_URL is set in
// functions/.env; if it's ever missing we fail closed rather than trust the request.
export function baseUrl(): string {
  const configured = process.env.MCP_BASE_URL;
  if (!configured) {
    throw new Error("MCP_BASE_URL is not configured - refusing to derive the base URL from the untrusted Host header.");
  }
  return configured.replace(/\/+$/, "");
}

export const db = () => getFirestore();

export async function mcpConfig(): Promise<McpCfg> {
  const snap = await db().doc("Settings/MCP").get();
  return parseMcpConfig(snap.data());
}

/** A Firebase Auth user for the admin checks, or null when the account is gone. */
export async function getAuthUser(uid: string): Promise<AdminSubject | null> {
  try {
    return await getAuth().getUser(uid);
  } catch (err) {
    if ((err as { code?: string })?.code === "auth/user-not-found") return null;
    throw err;
  }
}

export const adminCheck = adminChecker(getAuthUser, ADMIN_CHECK_TTL_MS);
export const grantDeps: GrantDeps = { now, stillAdmin: adminCheck.fresh };

// ── treasury records + time helpers. The money math is ./money, generated from the
// dashboard's src/lib/money.ts, so every figure here is the one the dashboard shows. ──
export interface Account { id?: string; name?: string; type?: string; currency: Currency; openingBalance?: number; archived?: boolean; excludeFromNetProfit?: boolean; order?: number; createdAt?: number; notes?: string; }
export interface Income { id?: string; amount?: number; currency: Currency; date?: string; note?: string; projectId?: string; accountId?: string; monthlyPayment?: boolean; createdAt?: number; }
export interface Expense { id?: string; label?: string; amount?: number; currency: Currency; category?: string; date?: string; recurring?: boolean; projectId?: string; accountId?: string; clientPaid?: boolean; notes?: string; createdAt?: number; }
export interface Project { id?: string; name?: string; client?: string; clientEmail?: string; monthly?: boolean; priceAmount?: number; priceCurrency: Currency; paidAmount?: number; nextPaymentDate?: string; startDate?: string; endDate?: string | null; pausedAt?: string | null; closedAt?: string | null; closedReason?: string; status?: string; installmentMonths?: number; installmentPercent?: number; }
export interface TreasurySettings { rates?: Rates; displayCurrency?: Currency; [k: string]: unknown; }

export const pad2 = (n: number): string => String(n).padStart(2, "0");

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export interface TimeInfo { date: string; time: string; offsetLabel: string; weekday: string; pretty: string; }

/** Current date/time at a numeric UTC offset (hours, may be .5). */
export function formatLocal(offsetHours: number): TimeInfo {
  const off = Number.isFinite(offsetHours) ? offsetHours : 0;
  const d = new Date(Date.now() + off * 3600000);
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const abs = Math.abs(off);
  const label = `UTC${off >= 0 ? "+" : "-"}${pad2(Math.floor(abs))}:${pad2(Math.round((abs % 1) * 60))}`;
  const date = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  return { date, time, offsetLabel: label, weekday: days[d.getUTCDay()], pretty: `${days[d.getUTCDay()]}, ${date} ${time} (${label})` };
}

/**
 * The owner's clock, read exactly as the public booking (bookMeeting) reads it:
 * Settings/Availability through booking.ts `hostZone` - the IANA `timeZone` when set
 * (so daylight saving is followed), else the fixed "Current Time" offset. One source,
 * so a meeting stored over MCP and one booked on the site sit on the same clock.
 */
export async function hostClock(): Promise<HostZone> {
  try {
    return hostZone((await db().doc("Settings/Availability").get()).data());
  } catch {
    return hostZone(undefined);
  }
}

// ── MCP tools ──────────────────────────────────────────────────────
export const ok = (obj: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] });
export const fail = (msg: string): CallToolResult => ({ content: [{ type: "text", text: msg }], isError: true });

// ── Audit log ──────────────────────────────────────────────────────
// Every tool call is recorded to the top-level `McpAudit` collection (admin-only via
// the catch-all rule; the token-locked `MCP/` collection is intentionally left alone).
// This is the trail the dashboard shows: what the connected AI actually did, and when.

/** The short, PII-light text of a failed tool result. */
export function resultError(r: CallToolResult): string | undefined {
  const c = r?.content?.[0] as { text?: string } | undefined;
  return c?.text ? String(c.text).slice(0, 300) : undefined;
}

/** Compact, redacted snapshot of a tool's args (never full HTML/long strings, but enough
 *  to see what happened). Long strings are truncated; arrays/objects are collapsed. */
export function summarizeArgs(args: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!args || typeof args !== "object") return out;
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "string") out[k] = v.length > 80 ? `${v.slice(0, 80)}…` : v;
    else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (Array.isArray(v)) out[k] = `[${v.length}]`;
    else out[k] = "{…}";
  }
  return out;
}

/** Append one entry to the MCP audit log. Best-effort - never throws into a tool call. */
export async function logAudit(e: {
  tool: string; write: boolean; ok: boolean; error?: string;
  args: unknown; sub?: string; iat?: number;
}): Promise<void> {
  try {
    const id = `${now().toString(36)}_${rand(4)}`;
    await db().doc(`McpAudit/${id}`).set({
      tool: e.tool,
      write: e.write,
      ok: e.ok,
      ...(e.error ? { error: e.error.slice(0, 300) } : {}),
      args: summarizeArgs(e.args),
      at: now(),
      ...(e.sub ? { sub: e.sub } : {}),
      ...(e.iat ? { iat: e.iat } : {}),
    });
  } catch (err) {
    console.error("[mcp] audit log write failed:", err);
  }
}

/** Every document of a per-entry collection as a typed array, each with its id. */
export function readEntries<T extends object>(s: QuerySnapshot): Array<T & { id: string }> {
  return s.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
}

/** One of the per-entry collections (./collections). */
export const entries = (name: keyof typeof COLLECTIONS) => db().collection(COLLECTIONS[name]);

// ── Availability (working days + hours) - parsed by booking.ts, which mirrors src/lib/availability.ts ──
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function sortUnique(arr: number[]): number[] {
  return [...new Set(arr)].sort((a, b) => a - b);
}
export function hourLabel(h: number): string {
  const period = h >= 12 ? "PM" : "AM";
  return `${pad2(h % 12 || 12)}:00 ${period}`;
}
export async function readAvailability(): Promise<{ workingDays: number[]; hours: number[] }> {
  const snap = await db().doc("Settings/Availability").get();
  return parseAvailability(snap.data());
}

/** One of the owner's meeting categories, as stored under Settings/Canary.Categories. */
export interface CategoryRow { id: string; name: string; color: string; created: number }

/**
 * The built-in bucket. It is never stored: a booking is Personal exactly when it
 * carries no `Category` field. Mirrors src/lib/categories.ts on the dashboard side.
 */
export const PERSONAL_CATEGORY_ID = "personal";
export const PERSONAL_CATEGORY_NAME = "Personal";

/** The owner's categories, oldest first - the same order the dashboard shows. */
export async function readCategories(): Promise<CategoryRow[]> {
  const snap = await db().doc("Settings/Canary").get();
  const raw = (snap.exists ? snap.data()?.Categories : null) || {};
  const rows: CategoryRow[] = [];
  for (const [id, val] of Object.entries(raw as Record<string, { Name?: string; Color?: string; Created?: number }>)) {
    const name = typeof val?.Name === "string" ? val.Name.trim() : "";
    if (!id || id === PERSONAL_CATEGORY_ID || !name) continue;
    rows.push({
      id,
      name,
      color: typeof val?.Color === "string" ? val.Color : "#3b82f6",
      created: typeof val?.Created === "number" ? val.Created : 0,
    });
  }
  return rows.sort((a, b) => a.created - b.created || a.name.localeCompare(b.name));
}

/** Name of a stored category id, for read tools. Unknown/absent reads as Personal. */
export function categoryName(cats: CategoryRow[], id: unknown): string {
  if (typeof id !== "string" || !id || id === PERSONAL_CATEGORY_ID) return PERSONAL_CATEGORY_NAME;
  return cats.find((c) => c.id === id)?.name || PERSONAL_CATEGORY_NAME;
}

/**
 * Resolve what the caller passed - an exact name or the raw id, case-insensitive.
 * `id: null` means Personal (store nothing). An unknown value is an ERROR rather
 * than a silently-created category: the owner makes those in the dashboard, so
 * inventing one here would put a booking in a bucket that does not exist.
 */
export async function resolveCategory(input: string): Promise<{ id?: string | null; name?: string; error?: string }> {
  const want = input.trim().toLowerCase();
  if (!want || want === PERSONAL_CATEGORY_ID) return { id: null, name: PERSONAL_CATEGORY_NAME };
  const cats = await readCategories();
  const hit = cats.find((c) => c.id.toLowerCase() === want || c.name.toLowerCase() === want);
  if (!hit) {
    const list = cats.length ? cats.map((c) => `"${c.name}"`).join(", ") : "none yet";
    return {
      error: `No category called "${input}". The owner's categories are: ${list} (plus the built-in "Personal"). ` +
        "Call list_categories to see them. Categories are created in the dashboard (Canary → Options), not from here - " +
        "if this one should exist, tell the owner to add it there first.",
    };
  }
  return { id: hit.id, name: hit.name };
}

/**
 * Send a receipt to a customer through the mail outbox, with the owner as a silent
 * copy. "sent" when the first try went out; otherwise "queued" with the reason - the
 * outbox keeps retrying and a final failure stays visible in MailJobs. null when it
 * could not even be queued.
 */
export async function sendReceiptMail(id: string, m: { to: string; subject: string; html: string; label: string }):
  Promise<{ status: "sent" } | { status: "queued"; note: string } | null> {
  const owner = smtpUser.value();
  const mail: MailMessage = {
    to: m.to,
    bcc: owner && owner.toLowerCase() !== m.to.toLowerCase() ? owner : undefined,
    replyTo: HELLO_EMAIL,
    fromName: "Tem Revil",
    subject: m.subject,
    html: m.html,
    label: m.label,
  };
  try {
    const r = await sendNow(jobId(id), mail);
    return r.status === "sent"
      ? { status: "sent" }
      : { status: "queued", note: `Not delivered yet${r.lastError ? ` (${r.lastError})` : ""}; it is retried automatically and shows in the dashboard if it keeps failing.` };
  } catch (err) {
    console.error("[mcp] receipt could not be queued:", (err as Error)?.message);
    return null;
  }
}
