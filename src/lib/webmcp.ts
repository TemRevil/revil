import { cachedCollection, cachedDoc, type Data, type Row } from './dataCache';
import { availabilityStatus, formatHourSlot, parseAvailabilityConfig, WEEKDAY_LABELS } from './availability';
import { cleanName, projectSlugs } from './projectSlug';

/**
 * WebMCP: the public homepage offers a few read-only tools to the browser's own agent
 * (`registerTool` on `document.modelContext`, or `navigator.modelContext` in Chrome's early
 * preview), so it can answer "what has he built" or "how do I book a call" without
 * scraping the page.
 *
 * Everything here is what the page already shows every visitor, read from lib/dataCache
 * (the build's snapshot, this device's copy, or what the page has read): no network call
 * and no Firebase, so the SDK stays off the public pages. Nothing is written, and nothing
 * owner-only is reachable: no messages, bookings, taken times, treasury or visit stories
 * (those are the private MCP server's, behind the owner's sign-in).
 */

type Tool = ModelContextTool;

/** Where the tools read the public content from; the tests hand in their own. */
export interface PublicContent {
    projects(): Row[] | undefined;
    account(): Data | null | undefined;
    availability(): Data | null | undefined;
    origin(): string;
}

const browserContent: PublicContent = {
    projects: () => cachedCollection(['Projects']),
    account: () => cachedDoc(['Settings', 'Account']),
    availability: () => cachedDoc(['Settings', 'Availability']),
    origin: () => location.origin,
};

const tagList = (p: Row): string[] => {
    // The homepage cards show the stack when a project has one, else its tags.
    const pick = (v: unknown) =>
        (Array.isArray(v) ? v : Object.values((v || {}) as Record<string, unknown>))
            .map((t) => String(typeof t === 'string' ? t : (t as { Name?: string } | null)?.Name || '').trim())
            .filter(Boolean);
    const stack = pick(p.Stack);
    return stack.length ? stack : pick(p.Tags);
};

/** Ordered as the portfolio is: its own listing order, a project never reordered (0) last. */
const sorted = (rows: Row[]) => [...rows].sort((a, b) => (Number(a.Listing) || 999) - (Number(b.Listing) || 999));

export function tools(content: PublicContent = browserContent): Tool[] {
    const loaded = <T>(value: T | null | undefined, what: string): T => {
        // Not loaded yet is not "empty": an agent that reads "no projects" would believe it.
        if (value == null) throw new Error(`${what} has not loaded yet. Try again in a moment.`);
        return value;
    };

    return [
        {
            name: 'list_projects',
            title: 'List projects',
            description: "Tem Revil's portfolio projects: name, summary, stack, and links to its page, live site, source code or download. Optionally only those built with one technology.",
            inputSchema: {
                type: 'object',
                properties: { tag: { type: 'string', description: 'Only projects built with this technology, e.g. "React". Case-insensitive.' } },
                additionalProperties: false,
            },
            annotations: { readOnlyHint: true },
            execute: async (input) => {
                const rows = loaded(content.projects(), 'The project list');
                const slugs = projectSlugs(rows.map((r) => r.id));
                const tag = typeof input?.tag === 'string' ? input.tag.trim().toLowerCase() : '';
                const projects = sorted(rows)
                    .map((p) => ({ p, tags: tagList(p) }))
                    .filter(({ tags }) => !tag || tags.some((t) => t.toLowerCase() === tag))
                    .map(({ p, tags }) => ({
                        name: cleanName(p.id),
                        summary: p.Description || '',
                        technologies: tags,
                        page: `${content.origin()}/projects/${slugs.get(p.id)}`,
                        ...(p['Live Link'] ? { liveSite: p['Live Link'] } : {}),
                        ...(p['Repository Link'] ? { sourceCode: p['Repository Link'] } : {}),
                        ...(p['Download Link'] ? { download: p['Download Link'] } : {}),
                    }));
                return { count: projects.length, projects };
            },
        },
        {
            name: 'get_booking_info',
            title: 'How to book a call',
            description: "How to book a free call with Tem Revil: the booking page, the call's length, whether he is taking on work now, and the days and hours he takes calls (in his own time zone).",
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            annotations: { readOnlyHint: true },
            execute: async () => {
                const availability = loaded(content.availability(), 'The availability');
                const config = parseAvailabilityConfig(availability);
                return {
                    bookingPage: `${content.origin()}/book`,
                    call: 'Free, 60 minutes, on Google Meet. Pick an open date and a time on the booking page; times show in the visitor\'s own time zone and the invitation with the Meet link is emailed. The booking page needs a browser: an agent without one should send the person there or to the email address from get_contact_info.',
                    status: availabilityStatus(availability['Current Availability']).label,
                    hostTimeZone: String(availability['Current Time'] ?? ''),
                    workingDays: config.workingDays.map((d) => WEEKDAY_LABELS[d]),
                    workingHoursInHostTimeZone: [...config.hours].sort((a, b) => a - b).map(formatHourSlot),
                };
            },
        },
        {
            name: 'get_contact_info',
            title: 'Contact details',
            description: "How to reach Tem Revil (Mohammed Ahmed): his public email address, profiles and the booking page.",
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            annotations: { readOnlyHint: true },
            execute: async () => {
                const account = loaded(content.account(), 'The contact details');
                const links = (account['Social Links'] || {}) as Record<string, string>;
                return {
                    name: String(account.name || 'Tem Revil'),
                    role: String(account.title || ''),
                    email: String(account.Email || ''),
                    profiles: Object.fromEntries(Object.entries(links).filter(([, url]) => typeof url === 'string' && url)),
                    bookingPage: `${content.origin()}/book`,
                };
            },
        },
    ];
}

/**
 * Registers the tools if the browser has WebMCP; does nothing, and logs nothing, where it
 * doesn't. Returns the cleanup, which unregisters them (a remount would otherwise register
 * the same names twice, and the second registration is refused).
 */
export function registerWebMcpTools(content: PublicContent = browserContent): () => void {
    const context = (typeof document !== 'undefined' ? document.modelContext : undefined)
        ?? (typeof navigator !== 'undefined' ? navigator.modelContext : undefined);
    if (!context || typeof context.registerTool !== 'function') return () => {};

    const controller = new AbortController();
    for (const tool of tools(content)) {
        try {
            // The current spec returns a promise that rejects when the tool is refused (a
            // duplicate name, an origin it won't take); the preview returns nothing.
            Promise.resolve(context.registerTool(tool, { signal: controller.signal })).catch(() => {});
        } catch { /* a browser that refuses a tool just goes without it */ }
    }
    return () => controller.abort();
}
