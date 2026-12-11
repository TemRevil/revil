import type { Metadata } from 'next';
import { SITE_URL } from '../../lib/projectPages';
import { baseGraph, jsonLd, personRef, websiteRef, EMAIL, LOCATION, SHARE_CARD, SOCIAL_PROFILES } from '../../lib/siteProfile';
import InfoPage from '../../standalone/InfoPage';

const title = 'Contact | Tem Revil';
const description = 'How to reach Tem Revil (Mohammed Ahmed): email, a free 60 minute call booked online, and his profiles on GitHub, LinkedIn and Instagram.';

export const metadata: Metadata = {
    title,
    description,
    alternates: { canonical: '/contact' },
    openGraph: { type: 'website', url: `${SITE_URL}/contact`, title, description, siteName: 'Tem Revil', locale: 'en_US', images: [SHARE_CARD] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_CARD.url] },
};

const PROFILES = [
    { name: 'GitHub', url: SOCIAL_PROFILES.github },
    { name: 'LinkedIn', url: SOCIAL_PROFILES.linkedin },
    { name: 'Instagram', url: SOCIAL_PROFILES.instagram },
];

export default function Contact() {
    const graph = jsonLd([
        ...baseGraph,
        {
            '@type': 'ContactPage',
            '@id': `${SITE_URL}/contact#webpage`,
            url: `${SITE_URL}/contact`,
            name: title,
            description,
            inLanguage: 'en',
            isPartOf: websiteRef,
            about: personRef,
            mainEntity: { '@id': `${SITE_URL}/#organization` },
        },
        {
            '@type': 'BreadcrumbList',
            '@id': `${SITE_URL}/contact#breadcrumb`,
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Tem Revil', item: SITE_URL },
                { '@type': 'ListItem', position: 2, name: 'Contact', item: `${SITE_URL}/contact` },
            ],
        },
    ]);
    return (
        <InfoPage
            href="/contact"
            title="Contact"
            lead="For a project, a role, a collaboration or a podcast: email, or pick a time for a call."
            graph={graph}
        >
            <section aria-labelledby="email">
                <h2 id="email">Email</h2>
                <p><a href={`mailto:${EMAIL}`}>{EMAIL}</a></p>
            </section>
            <section aria-labelledby="call">
                <h2 id="call">A call</h2>
                <p>A free 60 minute Google Meet call. Pick an open date and a time on <a href="/book">the booking page</a>: times are shown in your own time zone, and the invitation with the Meet link is emailed to you.</p>
            </section>
            <section aria-labelledby="elsewhere">
                <h2 id="elsewhere">Elsewhere</h2>
                <ul>
                    {PROFILES.map(({ name, url }) => (
                        <li key={name}><strong>{name}:</strong> <a href={url} rel="me noopener">{url.replace(/^https:\/\/(www\.)?/, '')}</a></li>
                    ))}
                </ul>
                <p>Based in {LOCATION}.</p>
            </section>
        </InfoPage>
    );
}
