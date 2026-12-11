import type { Metadata } from 'next';
import { SITE_URL } from '../../lib/projectPages';
import { baseGraph, jsonLd, personRef, websiteRef, EMAIL, SHARE_CARD } from '../../lib/siteProfile';
import InfoPage from '../../standalone/InfoPage';
import TermsList from '../../standalone/Terms';

const title = 'Terms | Tem Revil';
const description = 'The terms of using temrevil.com: who owns the work shown, links to other sites, and how the contact and booking forms may be used.';

export const metadata: Metadata = {
    title,
    description,
    alternates: { canonical: '/terms' },
    openGraph: { type: 'website', url: `${SITE_URL}/terms`, title, description, siteName: 'Tem Revil', locale: 'en_US', images: [SHARE_CARD] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_CARD.url] },
};

export default function Terms() {
    const graph = jsonLd([
        ...baseGraph,
        {
            '@type': 'WebPage',
            '@id': `${SITE_URL}/terms#webpage`,
            url: `${SITE_URL}/terms`,
            name: title,
            description,
            inLanguage: 'en',
            isPartOf: websiteRef,
            about: personRef,
        },
        {
            '@type': 'BreadcrumbList',
            '@id': `${SITE_URL}/terms#breadcrumb`,
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Tem Revil', item: SITE_URL },
                { '@type': 'ListItem', position: 2, name: 'Terms', item: `${SITE_URL}/terms` },
            ],
        },
    ]);
    return (
        <InfoPage href="/terms" title="Terms" lead="The short version: look around, ask before reusing anyone's work, and use the forms for what they are for." graph={graph}>
            <section aria-labelledby="using">
                <h2 id="using">Using the site</h2>
                <TermsList />
            </section>
            <section aria-labelledby="forms">
                <h2 id="forms">The contact and booking forms</h2>
                <p>Use them to reach Tem Revil or to book a free 60 minute call. What they keep, and why, is on the <a href="/privacy">privacy page</a>.</p>
            </section>
            <section aria-labelledby="questions">
                <h2 id="questions">Questions</h2>
                <p>Email <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.</p>
            </section>
            <p className="pv-note">Last updated December 2026.</p>
        </InfoPage>
    );
}
