import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// public/.well-known/mcp/server-card.json is hand-written metadata about the server in
// functions/src/mcp.ts. These tests keep the two from drifting, and keep the card honest:
// it describes a private owner-only server, so it must say auth is required and must not
// list tools (they depend on what the owner granted, and a static list could be wrong).
const card = JSON.parse(readFileSync('public/.well-known/mcp/server-card.json', 'utf8'));
const mcp = readFileSync('functions/src/mcp.ts', 'utf8');
const live = (field: string) => new RegExp(`^\\s*${field}: "([^"]+)",`, 'm').exec(mcp)?.[1];

describe('MCP server card', () => {
    it('names and versions the server the way it introduces itself', () => {
        expect(live('name')).toBe('revil-portfolio');
        expect(card.serverInfo.name).toBe(live('name'));
        expect(card.serverInfo.version).toBe(live('version'));
        expect(card.version).toBe(live('version'));
        expect(card.title).toBe(live('title'));
    });

    it('points at the server over streamable HTTP, on the MCP host', () => {
        expect(card.transport).toEqual({ type: 'streamable-http', endpoint: 'https://mcp.temrevil.com/' });
        expect(card.remotes[0]).toMatchObject({ type: 'streamable-http', url: 'https://mcp.temrevil.com/' });
    });

    it('says the server is private: sign-in required, OAuth only', () => {
        expect(card.authentication).toEqual({ required: true, schemes: ['oauth2'] });
        expect(card.description).toMatch(/private/i);
    });

    it('declares only what the server registers (tools) and lists none', () => {
        expect(Object.keys(card.capabilities)).toEqual(['tools']);
        expect(card.tools).toEqual(['dynamic']);
        expect(JSON.stringify(card)).not.toMatch(/inputSchema|add_booking|treasury|list_messages/);
    });

    it('keeps the description inside the current spec\'s 100 characters', () => {
        expect(card.description.length).toBeLessThanOrEqual(100);
    });
});
