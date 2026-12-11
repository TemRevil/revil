import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerWebMcpTools, tools, type PublicContent } from './webmcp';

const content: PublicContent = {
    projects: () => [
        { id: 'Zeta (old)', Description: 'Last one', Listing: 0, Tags: { 1: 'Vue' }, 'Live Link': 'https://zeta.example' },
        { id: 'Alpha', Description: 'First one', Listing: 1, Tags: { 1: 'React', 2: { Name: 'Firebase' } }, 'Repository Link': 'https://github.com/x/alpha', Views: { Project: 9 } },
        { id: 'Beta', Description: 'Second', Listing: 2, Stack: ['TypeScript'], Tags: { 1: 'ignored when a stack exists' } },
    ],
    account: () => ({ name: 'Tem Revil', title: 'Frontend & AI Engineer', Email: 'hello@example.com', 'Social Links': { GitHub: 'https://github.com/x', Empty: '' } }),
    availability: () => ({ 'Current Availability': '76%', 'Current Time': 'UTC+03:00 (Cairo)', workingDays: [0, 1], hours: [18, 9], BookedSlots: 'never shown' }),
    origin: () => 'https://temrevil.com',
};
const byName = (c: PublicContent = content) => Object.fromEntries(tools(c).map((t) => [t.name, t]));
const run = (name: string, input: Record<string, unknown> = {}, c: PublicContent = content) => byName(c)[name].execute(input);

describe('the tools', () => {
    it('are read-only and describe their input', () => {
        for (const t of tools(content)) {
            expect(t.annotations?.readOnlyHint).toBe(true);
            expect(t.description.length).toBeGreaterThan(20);
            expect(t.inputSchema).toMatchObject({ type: 'object' });
        }
    });

    it('list_projects returns the portfolio in its own order with links, and no view counts', async () => {
        const out = (await run('list_projects')) as { count: number; projects: Record<string, unknown>[] };
        expect(out.count).toBe(3);
        expect(out.projects.map((p) => p.name)).toEqual(['Alpha', 'Beta', 'Zeta']);
        expect(out.projects[0]).toMatchObject({ page: 'https://temrevil.com/projects/alpha', technologies: ['React', 'Firebase'], sourceCode: 'https://github.com/x/alpha' });
        expect(out.projects[1].technologies).toEqual(['TypeScript']);
        expect(out.projects[2]).toMatchObject({ liveSite: 'https://zeta.example' });
        expect(JSON.stringify(out)).not.toContain('Views');
    });

    it('list_projects filters by technology, case-insensitively', async () => {
        const out = (await run('list_projects', { tag: ' react ' })) as { projects: { name: string }[] };
        expect(out.projects.map((p) => p.name)).toEqual(['Alpha']);
    });

    it('get_booking_info gives the page, status, zone, days and hours, and nothing about taken times', async () => {
        const out = (await run('get_booking_info')) as Record<string, unknown>;
        expect(out).toMatchObject({ bookingPage: 'https://temrevil.com/book', status: 'Handled', hostTimeZone: 'UTC+03:00 (Cairo)', workingDays: ['Sun', 'Mon'] });
        expect(out.workingHoursInHostTimeZone).toEqual(['09:00 AM', '06:00 PM']);
        expect(JSON.stringify(out)).not.toContain('never shown');
    });

    it('get_contact_info gives the public email and profiles, dropping empty ones', async () => {
        expect(await run('get_contact_info')).toEqual({
            name: 'Tem Revil', role: 'Frontend & AI Engineer', email: 'hello@example.com',
            profiles: { GitHub: 'https://github.com/x' }, bookingPage: 'https://temrevil.com/book',
        });
    });

    it('refuse, rather than answer "nothing", while the content has not loaded', async () => {
        const unloaded = { ...content, projects: () => undefined, account: () => undefined, availability: () => null };
        for (const name of ['list_projects', 'get_booking_info', 'get_contact_info']) {
            await expect(run(name, {}, unloaded)).rejects.toThrow(/not loaded yet/);
        }
    });
});

describe('registerWebMcpTools', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('does nothing, quietly, where the browser has no WebMCP', () => {
        vi.stubGlobal('document', {});
        vi.stubGlobal('navigator', {});
        expect(() => registerWebMcpTools(content)()).not.toThrow();
    });

    it('registers every tool on document.modelContext, and unregisters them with the cleanup', () => {
        const calls: { name: string; signal: AbortSignal }[] = [];
        vi.stubGlobal('document', { modelContext: { registerTool: (t: { name: string }, o: { signal: AbortSignal }) => { calls.push({ name: t.name, signal: o.signal }); return Promise.resolve(); } } });
        vi.stubGlobal('navigator', {});
        const stop = registerWebMcpTools(content);
        expect(calls.map((c) => c.name)).toEqual(['list_projects', 'get_booking_info', 'get_contact_info']);
        expect(calls[0].signal.aborted).toBe(false);
        stop();
        expect(calls.every((c) => c.signal.aborted)).toBe(true);
    });

    it('falls back to navigator.modelContext (Chrome\'s early preview)', () => {
        const names: string[] = [];
        vi.stubGlobal('document', {});
        vi.stubGlobal('navigator', { modelContext: { registerTool: (t: { name: string }) => { names.push(t.name); } } });
        registerWebMcpTools(content);
        expect(names).toHaveLength(3);
    });

    it('survives a registration the browser refuses, by throwing or by rejecting', async () => {
        vi.stubGlobal('document', { modelContext: { registerTool: (t: { name: string }) => { if (t.name === 'list_projects') throw new Error('x'); return Promise.reject(new Error('duplicate')); } } });
        expect(() => registerWebMcpTools(content)).not.toThrow();
        await new Promise((r) => setTimeout(r, 0)); // an unhandled rejection would fail the run here
    });
});
