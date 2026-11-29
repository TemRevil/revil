import { beforeEach, describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  AUTHORIZE_LIMITS, GRANT_MAX_MS, REFRESH_TTL_MS, REGISTER_LIMITS, adminChecker, authorizeSlot, registerClient, consumeSecret, expiresAt, isActiveAdmin, isConnectedClient, knownClient,
  lookupAccessToken, redeemAuthCode, redeemRefreshToken, sha256url, storeCode, storeSecret, sweepMcp, takeRateSlot,
  type AdminSubject, type CodeRec, type GrantDeps, type TokenResponse,
} from "./mcpGrants";
import { bookWithCalendar, incomeEntryId, recordIncome, saveMeeting, type MeetingCalendar } from "./mcpWrites";
import type { CreateOutcome } from "./googleCalendar";

// ── A small in-memory Firestore with optimistic transactions ─────────
// Enough of the Admin SDK surface for the MCP code: doc get/set/create/delete/update,
// transactions that retry when a document they read changed before commit (as
// Firestore's do), batches, and collection queries (where / orderBy / count). A query
// read inside a transaction makes it retry when ANY document of that collection
// changes before commit - coarser than Firestore, which watches the query's range,
// but it never misses a write that Firestore would catch. Every read yields to the
// event loop, so two "parallel" calls really interleave.

type Data = Record<string, unknown>;
const tick = () => new Promise<void>((r) => setImmediate(r));
const isPlain = (v: unknown): v is Data => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

/** Deep copy of plain objects and arrays; class instances (Timestamps) are kept as they are. */
function clone<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clone) as T;
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) as T;
  return v;
}

function deepMerge(base: Data, patch: Data): Data {
  const out: Data = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlain(v) && isPlain(out[k]) ? deepMerge(out[k] as Data, v) : v;
  }
  return out;
}

class FakeSnap {
  constructor(readonly ref: FakeRef, private readonly value: Data | undefined) {}
  get exists() { return this.value !== undefined; }
  get id() { return this.ref.id; }
  data() { return this.value === undefined ? undefined : clone(this.value); }
  get(field: string) { return this.value?.[field]; }
}

class FakeRef {
  constructor(readonly db: FakeDb, readonly path: string) {}
  get id() { return this.path.split("/").pop() as string; }
  async get() { await tick(); return new FakeSnap(this, this.db.read(this.path)); }
  async set(data: Data, opts?: { merge?: boolean }) { await tick(); this.db.write(this.path, data, !!opts?.merge); }
  async create(data: Data) {
    await tick();
    if (this.db.read(this.path)) throw new Error(`already exists: ${this.path}`);
    this.db.write(this.path, data, false);
  }
  async update(data: Data) {
    await tick();
    if (!this.db.read(this.path)) throw new Error(`no document: ${this.path}`);
    this.db.write(this.path, data, true);
  }
  async delete() { await tick(); this.db.remove(this.path); }
}

type Filter = [field: string, op: string, value: unknown];

function matches(d: Data, [field, op, want]: Filter): boolean {
  const v = d[field];
  if (v === undefined || typeof v !== typeof want) return false;
  const [a, b] = [v as number | string, want as number | string];
  switch (op) {
    case "==": return a === b;
    case "<": return a < b;
    case "<=": return a <= b;
    case ">": return a > b;
    case ">=": return a >= b;
    default: throw new Error(`unsupported operator ${op}`);
  }
}

class FakeQuery {
  constructor(readonly db: FakeDb, readonly name: string, readonly filters: Filter[] = [], readonly order?: string) {}
  doc(id: string) { return this.db.doc(`${this.name}/${id}`); }
  where(field: string, op: string, value: unknown) { return new FakeQuery(this.db, this.name, [...this.filters, [field, op, value]], this.order); }
  orderBy(field: string) { return new FakeQuery(this.db, this.name, this.filters, field); }
  select() { return this; }
  run() {
    const docs = this.db.paths()
      .filter((p) => p.startsWith(`${this.name}/`) && p.split("/").length === 2)
      .map((p) => new FakeSnap(this.db.doc(p), this.db.read(p)))
      .filter((s) => this.filters.every((f) => matches(s.data() as Data, f)));
    const key = this.order;
    if (key) docs.sort((x, y) => String(x.get(key)).localeCompare(String(y.get(key))));
    return { docs, size: docs.length, empty: docs.length === 0 };
  }
  async get() { await tick(); return this.run(); }
  count() { return { get: async () => { await tick(); const n = this.run().size; return { data: () => ({ count: n }) }; } }; }
}

type Op = { kind: "set"; path: string; data: Data; merge: boolean } | { kind: "create"; path: string; data: Data } | { kind: "delete"; path: string };

class FakeTx {
  readonly reads = new Map<string, number>();
  readonly ops: Op[] = [];
  constructor(private readonly db: FakeDb) {}
  async get(target: FakeRef | FakeQuery) {
    await tick();
    if (target instanceof FakeQuery) {
      this.reads.set(`collection:${target.name}`, this.db.version(`collection:${target.name}`));
      return target.run();
    }
    this.reads.set(target.path, this.db.version(target.path));
    return new FakeSnap(target, this.db.read(target.path));
  }
  set(ref: FakeRef, data: Data, opts?: { merge?: boolean }) { this.ops.push({ kind: "set", path: ref.path, data, merge: !!opts?.merge }); return this; }
  create(ref: FakeRef, data: Data) { this.ops.push({ kind: "create", path: ref.path, data }); return this; }
  update(ref: FakeRef, data: Data) { this.ops.push({ kind: "set", path: ref.path, data, merge: true }); return this; }
  delete(ref: FakeRef) { this.ops.push({ kind: "delete", path: ref.path }); return this; }
}

class FakeDb {
  private readonly docs = new Map<string, Data>();
  private readonly versions = new Map<string, number>();
  doc(path: string) { return new FakeRef(this, path); }
  read(path: string) { const d = this.docs.get(path); return d === undefined ? undefined : clone(d); }
  version(path: string) { return this.versions.get(path) || 0; }
  private bump(path: string) {
    const col = `collection:${path.split("/").slice(0, -1).join("/")}`;
    for (const key of [path, col]) this.versions.set(key, this.version(key) + 1);
  }
  write(path: string, data: Data, merge: boolean) {
    const prev = this.docs.get(path);
    this.docs.set(path, merge && prev ? deepMerge(prev, data) : { ...data });
    this.bump(path);
  }
  remove(path: string) { this.docs.delete(path); this.bump(path); }
  paths() { return [...this.docs.keys()]; }
  async runTransaction<T>(fn: (tx: FakeTx) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const tx = new FakeTx(this);
      const out = await fn(tx);
      await tick();
      if ([...tx.reads].some(([p, v]) => this.version(p) !== v)) continue; // someone wrote what we read: retry
      if (tx.ops.some((op) => op.kind === "create" && this.read(op.path))) throw new Error("already exists");
      for (const op of tx.ops) {
        if (op.kind === "set") this.write(op.path, op.data, op.merge);
        else if (op.kind === "create") this.write(op.path, op.data, false);
        else this.remove(op.path);
      }
      return out;
    }
    throw new Error("transaction contention");
  }
  collection(name: string) { return new FakeQuery(this, name); }
  batch() {
    const ops: Op[] = [];
    const b = {
      set: (ref: FakeRef, data: Data, opts?: { merge?: boolean }) => { ops.push({ kind: "set", path: ref.path, data, merge: !!opts?.merge }); return b; },
      update: (ref: FakeRef, data: Data) => { ops.push({ kind: "set", path: ref.path, data, merge: true }); return b; },
      delete: (ref: FakeRef) => { ops.push({ kind: "delete", path: ref.path }); return b; },
      commit: async () => {
        await tick();
        for (const op of ops) {
          if (op.kind === "delete") this.remove(op.path);
          else this.write(op.path, op.data, op.kind === "set" && op.merge);
        }
      },
    };
    return b;
  }
}

// ── fixtures ─────────────────────────────────────────────────────────
const T0 = Date.UTC(2026, 9, 27, 9, 0);
const CLIENT = "mcp_testclient000000001";
const REDIRECT = "https://client.example/callback";
const VERIFIER = "v".repeat(43);

let fake: FakeDb;
let db: Firestore;
let clock: number;
let admins: Set<string>;
const deps = (): GrantDeps => ({ now: () => clock, stillAdmin: async (sub) => admins.has(sub) });

function codeRec(over: Partial<CodeRec> = {}): CodeRec {
  return {
    clientId: CLIENT, redirectUri: REDIRECT, codeChallenge: sha256url(VERIFIER), resource: "https://mcp.example",
    scope: "mcp:read mcp:write", sub: "owner", authTime: T0, exp: T0 + 5 * 60 * 1000, ...over,
  };
}

async function connect(over: Partial<CodeRec> = {}): Promise<TokenResponse> {
  const code = await storeCode(db, codeRec(over));
  const r = await redeemAuthCode(db, { code, clientId: CLIENT, redirectUri: REDIRECT, codeVerifier: VERIFIER }, deps());
  if (!r.ok) throw new Error(`connect failed: ${r.error}`);
  return r.body;
}

beforeEach(async () => {
  fake = new FakeDb();
  db = fake as unknown as Firestore;
  clock = T0;
  admins = new Set(["owner"]);
  await fake.doc(`MCP/clients_${CLIENT}`).set({ client_id: CLIENT, redirect_uris: [REDIRECT], client_name: "Test client" });
  await fake.doc("Settings/MCP").set({ enabled: true, writesEnabled: true });
});

describe("token storage", () => {
  it("never stores an access or refresh token in the clear", async () => {
    const t = await connect();
    const everything = JSON.stringify(fake.paths().map((p) => [p, fake.read(p)]));
    expect(everything).not.toContain(t.access_token);
    expect(everything).not.toContain(t.refresh_token);
  });

  it("finds an access token by its hash", async () => {
    const t = await connect();
    const rec = await lookupAccessToken(db, t.access_token, clock);
    expect(rec?.sub).toBe("owner");
    expect(rec?.authTime).toBe(T0);
    expect(await lookupAccessToken(db, `${t.access_token}x`, clock)).toBeNull();
  });
});

describe("one-time redemption", () => {
  it("lets an authorization code be redeemed only once, even in parallel", async () => {
    const code = await storeCode(db, codeRec());
    const input = { code, clientId: CLIENT, redirectUri: REDIRECT, codeVerifier: VERIFIER };
    const results = await Promise.all([redeemAuthCode(db, input, deps()), redeemAuthCode(db, input, deps())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("lets a refresh token be redeemed only once, even in parallel", async () => {
    const t = await connect();
    const input = { refreshToken: t.refresh_token, clientId: CLIENT };
    const results = await Promise.all([redeemRefreshToken(db, input, deps()), redeemRefreshToken(db, input, deps())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("retires the old access token when a refresh token is used", async () => {
    const t = await connect();
    const r = await redeemRefreshToken(db, { refreshToken: t.refresh_token, clientId: CLIENT }, deps());
    expect(r.ok).toBe(true);
    expect(await lookupAccessToken(db, t.access_token, clock)).toBeNull();
  });
});

describe("refresh grant", () => {
  it("is bound to the client it was issued to", async () => {
    const t = await connect();
    const r = await redeemRefreshToken(db, { refreshToken: t.refresh_token, clientId: "mcp_someoneelse00000000" }, deps());
    expect(r.ok).toBe(false);
  });

  it("stops when the subject is no longer an admin", async () => {
    const t = await connect();
    admins.delete("owner");
    const r = await redeemRefreshToken(db, { refreshToken: t.refresh_token, clientId: CLIENT }, deps());
    expect(r.ok).toBe(false);
  });

  it("ends at the grant's absolute lifetime, however often it is refreshed", async () => {
    let t = await connect();
    // Refresh every 20 days: each refresh token alone would live 30 more days.
    for (let day = 20; day < 90; day += 20) {
      clock = T0 + day * 86_400_000;
      const r = await redeemRefreshToken(db, { refreshToken: t.refresh_token, clientId: CLIENT }, deps());
      expect(r.ok).toBe(true);
      if (r.ok) t = r.body;
    }
    // Issued on day 80: the new access token may not outlive the grant.
    const rec = await lookupAccessToken(db, t.access_token, clock);
    expect(rec).not.toBeNull();
    clock = T0 + GRANT_MAX_MS + 1;
    expect(clock - (T0 + 80 * 86_400_000)).toBeLessThan(REFRESH_TTL_MS);
    const late = await redeemRefreshToken(db, { refreshToken: t.refresh_token, clientId: CLIENT }, deps());
    expect(late.ok).toBe(false);
  });
});

describe("revocation boundary", () => {
  it("refuses a code from an authorization that started before the owner revoked", async () => {
    const code = await storeCode(db, codeRec({ authTime: T0 - 60_000 }));
    await fake.doc("Settings/MCP").set({ revokedBefore: T0 - 1000 }, { merge: true });
    const r = await redeemAuthCode(db, { code, clientId: CLIENT, redirectUri: REDIRECT, codeVerifier: VERIFIER }, deps());
    expect(r.ok).toBe(false);
  });

  it("refuses a refresh from a grant authorized before the revocation, even if its tokens are newer", async () => {
    const t = await connect({ authTime: T0 - 60_000 });
    await fake.doc("Settings/MCP").set({ revokedBefore: T0 - 1000 }, { merge: true });
    const r = await redeemRefreshToken(db, { refreshToken: t.refresh_token, clientId: CLIENT }, deps());
    expect(r.ok).toBe(false);
  });

  it("refuses new tokens while MCP is turned off", async () => {
    const code = await storeCode(db, codeRec());
    await fake.doc("Settings/MCP").set({ enabled: false }, { merge: true });
    const r = await redeemAuthCode(db, { code, clientId: CLIENT, redirectUri: REDIRECT, codeVerifier: VERIFIER }, deps());
    expect(r.ok).toBe(false);
  });
});

describe("open endpoints under anonymous load", () => {
  const LIMITS = { perIp: 10, windowMs: 3_600_000 };

  it("limits each caller on its own, so other callers can never use up the owner's slots", async () => {
    // A flood from a hundred addresses, each up to its own limit.
    for (let i = 0; i < 100; i++) {
      for (let j = 0; j < LIMITS.perIp; j++) expect((await takeRateSlot(db, "register", `attacker${i}`, LIMITS, clock)).ok).toBe(true);
    }
    expect((await takeRateSlot(db, "register", "attacker0", LIMITS, clock)).ok).toBe(false);
    expect((await takeRateSlot(db, "register", "owner-ip", LIMITS, clock)).ok).toBe(true);
    // A caller's slots come back when its window has passed, and its record expires with it.
    clock += LIMITS.windowMs;
    expect((await takeRateSlot(db, "register", "attacker0", LIMITS, clock)).ok).toBe(true);
  });

  it("marks a client as known once the owner has connected it, and hands it back on re-registration", async () => {
    expect(await knownClient(db, [REDIRECT], "Test client", clock)).toBeNull();
    expect(isConnectedClient(fake.read(`MCP/clients_${CLIENT}`), clock)).toBe(false);
    await connect();
    expect(isConnectedClient(fake.read(`MCP/clients_${CLIENT}`), clock)).toBe(true);
    expect((await knownClient(db, [REDIRECT], "Test client", clock))?.client_id).toBe(CLIENT);
    // Different metadata is a different client, and goes through the normal limits.
    expect(await knownClient(db, [REDIRECT], "Another client", clock)).toBeNull();
    expect(await knownClient(db, ["https://evil.example/cb"], "Test client", clock)).toBeNull();
  });

  it("limits /authorize per caller even for a connected client, whose id anyone can see", async () => {
    await connect();
    const client = fake.read(`MCP/clients_${CLIENT}`) as Record<string, unknown>;
    let allowed = 0;
    for (let i = 0; i < 1000; i++) if ((await authorizeSlot(db, client, "stranger", clock)).ok) allowed++;
    expect(allowed).toBeGreaterThan(AUTHORIZE_LIMITS.perIp); // a connected client gets a roomier bucket...
    expect(allowed).toBeLessThan(1000);                      // ...but never an unlimited one
    // That caller's flood leaves every other caller, the owner included, untouched.
    expect((await authorizeSlot(db, client, "owner-ip", clock)).ok).toBe(true);
  });

  it("sends a re-registration with a connected client's metadata through the per-caller limit", async () => {
    await connect();
    const reg = () => registerClient(db, { redirectUris: [REDIRECT], clientName: "Test client", callerKey: "stranger", now: clock });
    const results = [];
    for (let i = 0; i < REGISTER_LIMITS.perIp + 5; i++) results.push(await reg());
    expect(results.filter((r) => r.ok)).toHaveLength(REGISTER_LIMITS.perIp);
    expect(results.at(-1)?.ok).toBe(false);
    // The ones let through got the approved client back rather than a new document.
    const first = results[0];
    expect(first.ok && "record" in first ? first.record.client_id : null).toBe(CLIENT);
    expect(fake.paths().filter((p) => p.startsWith("MCP/clients_"))).toHaveLength(1);
    // Another caller still registers.
    expect((await registerClient(db, { redirectUris: [REDIRECT], clientName: "Test client", callerKey: "owner-ip", now: clock })).ok).toBe(true);
  });

  it("stops treating a client as known once its registration has expired", async () => {
    await connect();
    clock += 181 * 24 * 60 * 60 * 1000;
    expect(await knownClient(db, [REDIRECT], "Test client", clock)).toBeNull();
  });
});

describe("one-time secrets", () => {
  it("hands a login or approval to only one of two racing callers", async () => {
    const s = await storeSecret(db, "approval", { exp: T0 + 60_000 });
    const got = await Promise.all([consumeSecret(db, "approval", s), consumeSecret(db, "approval", s)]);
    expect(got.filter(Boolean)).toHaveLength(1);
  });
});

describe("admin check", () => {
  const admin: AdminSubject = { customClaims: { admin: true } };

  it("needs the admin claim, an enabled account and no later session revoke", () => {
    expect(isActiveAdmin(admin, T0)).toBe(true);
    expect(isActiveAdmin(null, T0)).toBe(false);                                 // deleted
    expect(isActiveAdmin({ ...admin, disabled: true }, T0)).toBe(false);         // disabled
    expect(isActiveAdmin({ customClaims: {} }, T0)).toBe(false);                 // claim removed
    expect(isActiveAdmin({ ...admin, tokensValidAfterTime: new Date(T0 + 5000).toUTCString() }, T0)).toBe(false);
    expect(isActiveAdmin({ ...admin, tokensValidAfterTime: new Date(T0 - 5000).toUTCString() }, T0)).toBe(true);
  });

  it("caches for a few minutes, then asks again", async () => {
    let now = T0;
    let user: AdminSubject | null = admin;
    let lookups = 0;
    const check = adminChecker(async () => { lookups++; return user; }, 5 * 60_000, () => now);
    expect(await check.cached("owner", T0)).toBe(true);
    user = null; // account deleted
    now += 60_000;
    expect(await check.cached("owner", T0)).toBe(true); // still inside the cache window
    now += 5 * 60_000;
    expect(await check.cached("owner", T0)).toBe(false);
    expect(await check.fresh("owner", T0)).toBe(false);
    expect(lookups).toBe(3);
  });
});

describe("cleanup", () => {
  it("deletes expired and pre-expiry records, keeps live ones, gives old clients a grace period", async () => {
    await fake.doc("MCP/tokens_live").set({ expiresAt: expiresAt(T0 + 1000) });
    await fake.doc("MCP/tokens_dead").set({ expiresAt: expiresAt(T0 - 1000) });
    await fake.doc("MCP/tokens_oldformat").set({ sub: "owner", exp: T0 + 1000 });
    await fake.doc("MCP/clients_mcp_old").set({ client_id: "mcp_old" });
    const r = await sweepMcp(db, T0);
    const left = fake.paths().filter((p) => p.startsWith("MCP/"));
    expect(left).toContain("MCP/tokens_live");
    expect(left).not.toContain("MCP/tokens_dead");
    expect(left).not.toContain("MCP/tokens_oldformat");
    expect(left).toContain("MCP/clients_mcp_old");
    expect(r.stamped).toBe(2); // the old client and the fixture client, both without expiresAt
    expect(fake.read("MCP/clients_mcp_old")?.expiresAt).toBeDefined();
  });
});

describe("bookings", () => {
  // 10:00 owner time (UTC+02:00) on 2026-11-02 = 08:00 UTC
  const TEN = Date.UTC(2026, 10, 2, 8, 0);
  const at = (ms: number) => ({ Name: "Guest", start: new Date(ms).toISOString(), timeZone: null, utcOffset: 2 });
  const meetings = () => fake.paths().filter((p) => p.startsWith("CanaryMeetings/"));

  it("refuses a second meeting in a taken slot, even when both are added at once", async () => {
    const add = (id: string, ms: number) => saveMeeting(db, { id, patch: at(ms), startMs: ms, isNew: true });
    const results = await Promise.all([add("a", TEN), add("b", TEN + 30 * 60_000)]);
    expect(results.sort()).toEqual(["clash", "saved"]);
    expect(meetings()).toHaveLength(1);
  });

  it("stores each meeting as its own document and allows back-to-back slots", async () => {
    expect(await saveMeeting(db, { id: "a", patch: at(TEN), startMs: TEN, isNew: true })).toBe("saved");
    expect(await saveMeeting(db, { id: "b", patch: at(TEN + 3_600_000), startMs: TEN + 3_600_000, isNew: true })).toBe("saved");
    expect(fake.read("CanaryMeetings/b")?.start).toBe("2026-11-02T09:00:00.000Z");
    expect(meetings()).toHaveLength(2);
  });

  it("checks a longer meeting over its whole length, and a long stored one from its start", async () => {
    const twoHours = 2 * 3_600_000;
    // A two-hour meeting from 10:00 runs into an 11:30 one; a one-hour meeting would not.
    await saveMeeting(db, { id: "late", patch: at(TEN + 90 * 60_000), startMs: TEN + 90 * 60_000, isNew: true });
    expect(await saveMeeting(db, { id: "long", patch: at(TEN), startMs: TEN, lengthMs: twoHours, isNew: true })).toBe("clash");
    expect(await saveMeeting(db, { id: "short", patch: at(TEN), startMs: TEN, isNew: true })).toBe("saved");
    // A three-hour meeting stored from 06:00 still holds 08:30.
    const SIX = TEN - 4 * 3_600_000;
    await saveMeeting(db, { id: "morning", patch: { ...at(SIX), end: new Date(SIX + 3 * 3_600_000).toISOString() }, startMs: SIX, lengthMs: 3 * 3_600_000, isNew: true });
    expect(await saveMeeting(db, { id: "x", patch: at(SIX + 150 * 60_000), startMs: SIX + 150 * 60_000, isNew: true })).toBe("clash");
  });

  it("lets a booking be rescheduled onto its own slot, and refuses a missing one", async () => {
    await saveMeeting(db, { id: "a", patch: at(TEN), startMs: TEN, isNew: true });
    expect(await saveMeeting(db, { id: "a", patch: { Name: "Renamed" }, startMs: TEN, isNew: false })).toBe("saved");
    expect(fake.read("CanaryMeetings/a")).toMatchObject({ Name: "Renamed", start: "2026-11-02T08:00:00.000Z" });
    expect(await saveMeeting(db, { id: "zzz", patch: { Name: "x" }, startMs: null, isNew: false })).toBe("missing");
    expect(fake.read("CanaryMeetings/zzz")).toBeUndefined();
  });

  describe("with a calendar event and Meet link", () => {
    const LINK = "https://meet.google.com/abc-defg-hij";
    function calendar(create: () => Promise<CreateOutcome>) {
      const log = { created: 0, cancelled: [] as (string | undefined)[] };
      const cal: MeetingCalendar = {
        create: async () => { log.created++; return create(); },
        cancel: async (eventId) => { log.cancelled.push(eventId); return true; },
      };
      return { cal, log };
    }
    const book = (id: string, ms: number, cal: MeetingCalendar) =>
      bookWithCalendar(db, { id, patch: { ...at(ms), Email: "guest@example.com" }, startMs: ms }, cal);

    it("makes the event first and stores its Meet link and id on the new booking", async () => {
      const { cal, log } = calendar(async () => ({ kind: "created", id: "evt1", link: LINK }));
      expect(await book("a", TEN, cal)).toEqual({ status: "saved", eventId: "evt1", link: LINK });
      expect(log.created).toBe(1);
      // In the document the moment it is created: the confirmation mail is sent from that first write.
      expect(fake.read("CanaryMeetings/a")).toMatchObject({ MeetingLink: LINK, GoogleEventId: "evt1", Email: "guest@example.com" });
    });

    it("stores no link field when the calendar made the event without one", async () => {
      const { cal } = calendar(async () => ({ kind: "created", id: "evt1", link: "" }));
      expect(await book("a", TEN, cal)).toEqual({ status: "saved", eventId: "evt1", link: "" });
      expect(fake.read("CanaryMeetings/a")).not.toHaveProperty("MeetingLink");
    });

    it("never makes an event for a slot that is already taken", async () => {
      await saveMeeting(db, { id: "x", patch: at(TEN), startMs: TEN, isNew: true });
      const { cal, log } = calendar(async () => ({ kind: "created", id: "evt1", link: LINK }));
      expect(await book("a", TEN + 30 * 60_000, cal)).toEqual({ status: "clash" });
      expect(log.created).toBe(0);
      expect(meetings()).toEqual(["CanaryMeetings/x"]);
    });

    it("cancels the event when the slot was taken while it was being made", async () => {
      const { cal, log } = calendar(async () => {
        await saveMeeting(db, { id: "x", patch: at(TEN), startMs: TEN, isNew: true });
        return { kind: "created", id: "evt1", link: LINK };
      });
      expect(await book("a", TEN, cal)).toEqual({ status: "clash" });
      expect(log.cancelled).toEqual(["evt1"]);
      expect(meetings()).toEqual(["CanaryMeetings/x"]);
    });

    it("books nothing when the calendar refuses", async () => {
      const { cal, log } = calendar(async () => ({ kind: "refused", invalidEmail: true }));
      expect(await book("a", TEN, cal)).toEqual({ status: "refused", invalidEmail: true });
      expect(log.cancelled).toEqual([]);
      expect(meetings()).toEqual([]);
    });

    it("books nothing and cancels whatever may have been made when the calendar does not confirm", async () => {
      const { cal, log } = calendar(async () => ({ kind: "unknown" }));
      expect(await book("a", TEN, cal)).toEqual({ status: "unconfirmed", cancelled: true });
      expect(log.cancelled).toEqual([undefined]);
      expect(meetings()).toEqual([]);
    });
  });
});

describe("monthly payments", () => {
  beforeEach(async () => {
    await fake.doc("TreasuryProjects/p1").set({ name: "Retainer", monthly: true, nextPaymentDate: "2026-11-05" });
  });
  const pay = (key: string) => recordIncome(db, {
    id: incomeEntryId(key), entry: { amount: 100, currency: "USD", date: "2026-11-04", projectId: "p1", monthlyPayment: true },
    monthlyProjectId: "p1",
  });
  const income = () => fake.paths().filter((p) => p.startsWith("TreasuryIncome/"));

  it("records a retried payment once and advances the due date once", async () => {
    const first = await pay("req-1");
    const retry = await pay("req-1");
    expect(first).toEqual({ duplicate: false, nextPaymentDate: "2026-12-05" });
    expect(retry.duplicate).toBe(true);
    expect(income()).toHaveLength(1);
    expect(fake.read("TreasuryProjects/p1")?.nextPaymentDate).toBe("2026-12-05");
  });

  it("advances once per payment when two different payments land together", async () => {
    await Promise.all([pay("req-1"), pay("req-2")]);
    expect(income()).toHaveLength(2);
    expect(fake.read("TreasuryProjects/p1")?.nextPaymentDate).toBe("2027-01-05");
  });
});
