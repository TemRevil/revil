import { describe, expect, it } from 'vitest';
import { baseGraph, organizationRef, personRef, SOCIAL_PROFILES } from './siteProfile';

type Node = Record<string, unknown> & { '@type': string; '@id'?: string };
const nodes = baseGraph as Node[];
const org = nodes.find((n) => n['@type'] === 'Organization')!;

describe('the Organization node printed on every page', () => {
    it('is there, with the name, address of the site, logo, profiles and a way to contact', () => {
        expect(org['@id']).toBe('https://temrevil.com/#organization');
        expect(org).toMatchObject({
            name: 'Tem Revil',
            url: 'https://temrevil.com',
            email: 'hello@temrevil.com',
            logo: { '@type': 'ImageObject', url: 'https://temrevil.com/icon-512.webp' },
            founder: personRef,
            sameAs: Object.values(SOCIAL_PROFILES),
            contactPoint: { '@type': 'ContactPoint', email: 'hello@temrevil.com', url: 'https://temrevil.com/book' },
        });
    });

    it('is not a LocalBusiness and states no legal name: the site gives neither a premises nor an entity', () => {
        expect(org['@type']).toBe('Organization');
        expect(org).not.toHaveProperty('legalName');
    });

    it('is tied to the person, who works for it', () => {
        const person = nodes.find((n) => n['@type'] === 'Person')!;
        expect(person.worksFor).toEqual(organizationRef);
    });
});
