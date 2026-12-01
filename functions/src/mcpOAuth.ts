/**
 * The MCP server's OAuth 2.1 side: discovery metadata, client registration, the
 * /authorize bounce to the site's Google sign-in, the bridge callback, the owner's
 * approval screen, /token, and the bearer check every MCP request passes.
 */
import type { Request } from "firebase-functions/v2/https";
import { getAuth } from "firebase-admin/auth";
import { createHash } from "crypto";
import type { Response } from "express";
import { clientIp } from "./geoip";
import { APPROVAL_TTL_MS, CODE_TTL_MS, LOGIN_TTL_MS, authorizeSlot, clientPath, consumeSecret, grantRefusal, lookupAccessToken, redeemAuthCode, redeemRefreshToken, registerClient, storeSecret, type ApprovalRec, type CodeRec, type LoginRec, type TokenRec } from "./mcpGrants";
import { SCOPE_READ, SCOPE_WRITE, SUPPORTED_SCOPES, hasScope, narrowScope, parseScope } from "./mcpRules";
import { SITE_URL, adminCheck, baseUrl, db, grantDeps, json, mcpConfig, now, opaque, strParam } from "./mcpCore";

/** Registered client ids are `mcp_` + random base64url; nothing else reaches a document path. */
export const CLIENT_ID_RE = /^mcp_[A-Za-z0-9_-]{8,64}$/;
/** RFC 7636: an S256 challenge is exactly 43 base64url characters; a verifier is 43-128 unreserved ones. */
export const CODE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
export const CODE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

// CORS for the bridge callback: the /mcp-login page calls it with fetch() (not a
// navigating form POST - that trips CSP form-action on the downstream redirect),
// so the response body must be readable from the site origin.
export function setCors(req: Request, res: Response): void {
  const origin = req.headers.origin || "";
  if (origin === SITE_URL) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
  }
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type, Accept");
}

// The bridge page sends `Accept: application/json` so it can read the redirect URL
// and navigate itself; a direct browser POST (no such header) still gets a 302.
export const wantsJson = (req: Request): boolean => ((req.headers.accept || "").includes("application/json"));

export function callbackError(req: Request, res: Response, status: number, msg: string): void {
  setCors(req, res);
  if (wantsJson(req)) { json(res, status, { error: msg }); return; }
  res.status(status).send(msg);
}

export function callbackRedirect(req: Request, res: Response, url: string): void {
  setCors(req, res);
  if (wantsJson(req)) { json(res, 200, { redirect: url }); return; }
  res.redirect(302, url);
}

// ── OAuth: discovery metadata ──────────────────────────────────────
export function protectedResourceMetadata(_req: Request, res: Response): void {
  const base = baseUrl();
  json(res, 200, {
    resource: base,
    authorization_servers: [base],
    scopes_supported: SUPPORTED_SCOPES,
    bearer_methods_supported: ["header"],
  });
}

export function authServerMetadata(_req: Request, res: Response): void {
  const base = baseUrl();
  json(res, 200, {
    issuer: base,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    registration_endpoint: `${base}/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: SUPPORTED_SCOPES,
  });
}

// ── OAuth: dynamic client registration (RFC 7591) ──────────────────
/**
 * A redirect_uri is where an authorization code gets delivered, and registration is
 * open to anyone, so the shape is checked here: https, or http on the loopback
 * address (which is how desktop MCP clients receive their callback). No fragment,
 * no credentials, no other scheme. This does not by itself make registration safe -
 * an attacker can still register their own https host - which is why /oauth/approve
 * makes the owner look at the destination before any code is minted.
 */
export function validRedirectUri(v: unknown): boolean {
  if (typeof v !== "string" || !v || v.length > 2000) return false;
  let u: URL;
  try { u = new URL(v); } catch { return false; }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return !!u.hostname;
  if (u.protocol === "http:") return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  return false;
}

// ── Rate limits for the two endpoints anyone can call ──────────────
// /register and /authorize need no sign-in and each one writes a document, so every
// request is capped per hashed IP (the same clientIp() rule the site's forms use).
// A client id is public, so a connected client is not exempt: it draws from its own
// roomier per-caller bucket. There is no shared cap that strangers could fill to lock
// the owner out. What these requests create expires fast (a login in 10 minutes, an
// unused client in a day) and cleanupMcp deletes it. The limits live in ./mcpGrants.

/** This caller's key for the per-IP buckets: a hash, never the address itself. */
export function callerKey(req: Request): string {
  // This is the one function behind Firebase Hosting (its own domain, from MCP_BASE_URL).
  const ip = clientIp(req.headers, req.ip, new URL(baseUrl()).hostname) || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

/** Answer a refused slot with 429 and a Retry-After. */
export function tooMany(res: Response, retryAfterMs: number): void {
  res.set("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
  json(res, 429, { error: "slow_down", error_description: "Too many requests - try again later." });
}

export async function register(req: Request, res: Response): Promise<void> {
  if (req.method !== "POST") return json(res, 405, { error: "invalid_request", error_description: "POST only" });
  const body = req.body || {};
  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (redirectUris.length === 0) {
    return json(res, 400, { error: "invalid_client_metadata", error_description: "redirect_uris required" });
  }
  if (redirectUris.length > 5) {
    return json(res, 400, { error: "invalid_client_metadata", error_description: "at most 5 redirect_uris" });
  }
  const bad = redirectUris.find((u: unknown) => !validRedirectUri(u));
  if (bad !== undefined) {
    return json(res, 400, {
      error: "invalid_redirect_uri",
      error_description: "redirect_uris must be https, or http on localhost.",
    });
  }
  const clientName = (typeof body.client_name === "string" && body.client_name.trim() ? body.client_name : "MCP Client").slice(0, 200);

  const t = now();
  const r = await registerClient(db(), { redirectUris, clientName, callerKey: callerKey(req), now: t });
  if (!r.ok) return tooMany(res, r.retryAfterMs);
  return json(res, 201, { ...r.record, client_id_issued_at: Math.floor(Number(r.record.createdAt || t) / 1000) });
}

// ── OAuth: /authorize → bounce to Google for the human login ───────
export async function authorize(req: Request, res: Response): Promise<void> {
  const q = req.query;
  // Every parameter is a single bounded string before anything is looked up or
  // stored: a repeated `?state=a&state=b` arrives as an array, and an unbounded value
  // would be copied into Firestore as-is.
  const clientId = strParam(q.client_id, 80);
  const redirectUri = strParam(q.redirect_uri, 2000);
  const codeChallenge = strParam(q.code_challenge, 128);
  const state = q.state === undefined ? "" : strParam(q.state, 500);
  const resource = q.resource === undefined ? baseUrl() : strParam(q.resource, 2000);
  if (!clientId || !CLIENT_ID_RE.test(clientId) || !redirectUri || q.response_type !== "code" || state === null || resource === null) {
    return json(res, 400, { error: "invalid_request" });
  }
  if (q.code_challenge_method !== "S256" || !codeChallenge || !CODE_CHALLENGE_RE.test(codeChallenge)) {
    return json(res, 400, { error: "invalid_request", error_description: "PKCE S256 required" });
  }
  const scope = parseScope(q.scope);
  if ("error" in scope) return json(res, 400, { error: "invalid_scope", error_description: scope.error });
  const client = (await db().doc(clientPath(clientId)).get()).data();
  const clientExp = client?.expiresAt?.toMillis?.();
  if (!client || !(client.redirect_uris || []).includes(redirectUri) || (typeof clientExp === "number" && clientExp <= now())) {
    return json(res, 400, { error: "invalid_client", error_description: "unknown client / redirect_uri" });
  }
  // Every request is limited per caller; a connected client has its own, roomier bucket.
  const slot = await authorizeSlot(db(), client, callerKey(req), now());
  if (!slot.ok) return tooMany(res, slot.retryAfterMs);

  // Stash the pending request; resume after the bridge page confirms the admin.
  // `authTime` is when this authorization began; it rides along to every record
  // that follows, so a revoke from now on cancels this flow at whatever step it is.
  const t = now();
  const login: LoginRec = {
    clientId, redirectUri, codeChallenge, clientState: state, scope: scope.scope, resource,
    authTime: t, exp: t + LOGIN_TTL_MS,
  };
  const loginState = await storeSecret(db(), "login", login);

  // Send the user to the portfolio's Google sign-in bridge page. Use the explicit
  // `.html` file: the static export deploys the page as `mcp-login.html`, while a
  // bare `/mcp-login` 301-redirects to `/mcp-login/`, which the host serves as a
  // directory request → 403 Forbidden. Pointing straight at the file avoids that.
  const bridge = new URL(`${SITE_URL}/mcp-login.html`);
  bridge.searchParams.set("s", loginState);
  bridge.searchParams.set("cb", `${baseUrl()}/oauth/firebase/callback`);
  res.redirect(302, bridge.toString());
}

// ── OAuth: bridge callback → verify Firebase ID token → issue code ─
// The /mcp-login page fetch()es { s, id_token } here with Accept: application/json
// and reads back { redirect } to navigate itself (a navigating form POST trips CSP
// form-action on the downstream client redirect). A plain browser POST still gets a
// 302. CORS is set on every response so the site origin can read the body.
export async function firebaseCallback(req: Request, res: Response): Promise<void> {
  const loginState = opaque((req.body && req.body.s) || req.query.s);
  const idToken = strParam((req.body && req.body.id_token) || req.query.id_token, 8192);
  if (!loginState || !idToken) return callbackError(req, res, 400, "Missing or malformed login state or token.");

  // Spent on first use, in a transaction, whatever the outcome below.
  const login = await consumeSecret<LoginRec>(db(), "login", loginState);
  if (!login || login.exp < now()) {
    return callbackError(req, res, 400, "Login request expired - start again from your MCP client.");
  }
  const refusal = grantRefusal(await mcpConfig(), login.authTime);
  if (refusal) return callbackError(req, res, 403, refusal);

  let decoded;
  try {
    // checkRevoked: a disabled account or one whose sessions were revoked is refused here too.
    decoded = await getAuth().verifyIdToken(idToken, true);
  } catch {
    return callbackError(req, res, 401, "Invalid sign-in token.");
  }

  // Admin gate: the `admin: true` custom claim and nothing else - the same signal
  // every Firestore rule checks (request.auth.token.admin).
  if (decoded.admin !== true) {
    return callbackError(req, res, 403, "Access denied - this account is not the portfolio admin.");
  }

  // Proving who you are is not the same as agreeing to this. Registration is open
  // and unauthenticated, so anyone can register a client pointing at their own host
  // and send the owner a crafted /authorize link; if the code were minted here it
  // would travel straight to that host on one click, and PKCE would protect nothing
  // because the attacker owns both halves of it. So stop, and hand back a pending
  // approval that names the client and the exact destination. /oauth/approve mints
  // the code, and only after the human has looked at that destination and agreed.
  const clientSnap = await db().doc(clientPath(login.clientId)).get();
  const clientName = String(clientSnap.data()?.client_name || "Unknown client").slice(0, 200);

  const rec: ApprovalRec = {
    clientId: login.clientId,
    clientName,
    redirectUri: login.redirectUri,
    codeChallenge: login.codeChallenge,
    clientState: login.clientState,
    scope: login.scope,
    resource: login.resource,
    sub: decoded.uid,
    authTime: login.authTime,
    exp: now() + APPROVAL_TTL_MS,
  };
  const approval = await storeSecret(db(), "approval", rec);
  const canWrite = hasScope(rec.scope, SCOPE_WRITE);

  setCors(req, res);
  if (wantsJson(req)) {
    return json(res, 200, {
      approval,
      client_name: clientName,
      redirect_uri: login.redirectUri,
      redirect_host: safeHost(login.redirectUri),
      scope: rec.scope,
      can_write: canWrite,
    });
  }
  // Plain-browser fallback: the same decision as a minimal self-contained form.
  res.status(200).send(consentPage(approval, clientName, login.redirectUri, canWrite));
}

/** Hostname of a redirect URI for display, or a literal marker if it will not parse. */
export function safeHost(raw: string): string {
  try { return new URL(raw).host; } catch { return "unparseable"; }
}

/**
 * The no-JavaScript consent page. The bridge at /mcp-login renders its own styled
 * version from the JSON above; this exists so a direct browser POST still gets a
 * real decision rather than a silent redirect.
 */
export function consentPage(approval: string, clientName: string, redirectUri: string, canWrite: boolean): string {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const button = "padding:.6rem 1.2rem;font-size:15px;margin-right:.5rem";
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Authorize MCP client</title>
<body style="font:15px/1.6 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem">
<h1 style="font-size:1.25rem">Authorize this client?</h1>
<p>${canWrite
    ? "It asks for full admin access: to read and change your bookings, messages, projects and treasury, and to send receipts. You can allow read-only access instead."
    : "It asks for read-only access to your bookings, messages, projects and treasury."}</p>
<p><b>Client:</b> ${esc(clientName)}<br><b>Code will be sent to:</b><br>
<code style="word-break:break-all">${esc(redirectUri)}</code></p>
<p style="color:#666;font-size:13px">If you did not start this from your own MCP client, close this page.</p>
<form method="POST" action="${esc(baseUrl())}/oauth/approve">
<input type="hidden" name="approval" value="${esc(approval)}">
<button type="submit" style="${button}">${canWrite ? "Approve full access" : "Approve"}</button>
${canWrite ? `<button type="submit" name="scope" value="${SCOPE_READ}" style="${button}">Read-only</button>` : ""}
</form>
</body>`;
}

// ── OAuth: /oauth/approve → the human agreed; now mint the code ────
export async function approveAuthorization(req: Request, res: Response): Promise<void> {
  const approval = opaque((req.body && req.body.approval) || req.query.approval);
  if (!approval) return callbackError(req, res, 400, "Missing or malformed approval.");

  const rec = await consumeSecret<ApprovalRec>(db(), "approval", approval); // single use
  if (!rec || rec.exp < now()) {
    return callbackError(req, res, 400, "This approval expired - start again from your MCP client.");
  }
  const refusal = grantRefusal(await mcpConfig(), rec.authTime);
  if (refusal) return callbackError(req, res, 403, refusal);
  if (!(await adminCheck.fresh(rec.sub, rec.authTime))) {
    return callbackError(req, res, 403, "Access denied - this account is not the portfolio admin.");
  }
  // The owner may approve less than the client asked for (read-only), never more.
  const scope = narrowScope(rec.scope, (req.body && req.body.scope) || req.query.scope);
  if ("error" in scope) return callbackError(req, res, 400, scope.error);

  const code: CodeRec = {
    clientId: rec.clientId,
    redirectUri: rec.redirectUri,
    codeChallenge: rec.codeChallenge,
    scope: scope.scope,
    resource: rec.resource,
    sub: rec.sub,
    authTime: rec.authTime,
    exp: now() + CODE_TTL_MS,
  };
  const authCode = await storeSecret(db(), "codes", code);

  const back = new URL(rec.redirectUri);
  back.searchParams.set("code", authCode);
  if (rec.clientState) back.searchParams.set("state", rec.clientState);
  return callbackRedirect(req, res, back.toString());
}

// ── OAuth: /token (authorization_code + refresh_token) ─────────────
// The grants themselves (hashing, one-time redemption in a transaction, client
// binding, revocation, admin recheck, absolute lifetime) live in ./mcpGrants.
export async function token(req: Request, res: Response): Promise<void> {
  const b = req.body || {};
  const raw = strParam(b.client_id, 80);
  // A malformed id could address another Firestore path; it is simply no client.
  const clientId = raw && CLIENT_ID_RE.test(raw) ? raw : null;
  if (b.grant_type === "authorization_code") {
    const code = opaque(b.code);
    const redirectUri = strParam(b.redirect_uri, 2000);
    const verifier = strParam(b.code_verifier, 128);
    if (!code || !clientId || !redirectUri || !verifier || !CODE_VERIFIER_RE.test(verifier)) {
      return json(res, 400, { error: "invalid_request", error_description: "code, client_id, redirect_uri and a valid code_verifier are required" });
    }
    const r = await redeemAuthCode(db(), { code, clientId, redirectUri, codeVerifier: verifier }, grantDeps);
    return r.ok ? json(res, 200, r.body) : json(res, 400, { error: r.error, error_description: r.description });
  }

  if (b.grant_type === "refresh_token") {
    const refreshTok = opaque(b.refresh_token);
    if (!refreshTok || !clientId) {
      return json(res, 400, { error: "invalid_request", error_description: "refresh_token and client_id are required" });
    }
    const r = await redeemRefreshToken(db(), { refreshToken: refreshTok, clientId }, grantDeps);
    return r.ok ? json(res, 200, r.body) : json(res, 400, { error: r.error, error_description: r.description });
  }

  return json(res, 400, { error: "unsupported_grant_type" });
}

export async function verifyBearer(req: Request): Promise<TokenRec | null> {
  const auth = req.headers.authorization || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const tok = opaque(m[1].trim());
  if (!tok) return null;
  return lookupAccessToken(db(), tok, now());
}
