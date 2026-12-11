import type { Metadata } from 'next';
import { SITE_URL, projectPages } from '../../lib/projectPages';
import { baseGraph, jsonLd, personRef, websiteRef, HOME_FAQ, JOB_TITLE, LOCATION, SERVICES, SHARE_CARD, SKILLS } from '../../lib/siteProfile';
import InfoPage from '../../standalone/InfoPage';

const title = 'About | Tem Revil';
const description = 'Tem Revil is the public name of Mohammed Ahmed, a frontend and AI engineer in El Mansoura, Egypt. What he builds, how he works and how to hire him.';

export const metadata: Metadata = {
    title,
    description,
    alternates: { canonical: '/about' },
    openGraph: { type: 'website', url: `${SITE_URL}/about`, title, description, siteName: 'Tem Revil', locale: 'en_US', images: [SHARE_CARD] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_CARD.url] },
};

// Only what the site already says about him (siteProfile: the same lists the homepage's
// <noscript> copy and llms.txt use), so this page can't drift from them.
const answer = (q: string) => HOME_FAQ.find((f) => f.q === q)?.a ?? '';

export default function About() {
    const graph = jsonLd([
        ...baseGraph,
        {
            '@type': 'AboutPage',
            '@id': `${SITE_URL}/about#webpage`,
            url: `${SITE_URL}/about`,
            name: title,
            description,
            inLanguage: 'en',
            isPartOf: websiteRef,
            about: personRef,
            mainEntity: personRef,
        },
        {
            '@type': 'BreadcrumbList',
            '@id': `${SITE_URL}/about#breadcrumb`,
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Tem Revil', item: SITE_URL },
                { '@type': 'ListItem', position: 2, name: 'About', item: `${SITE_URL}/about` },
            ],
        },
    ]);
    return (
        <InfoPage href="/about" title="About" lead={answer('Who is Tem Revil?')} graph={graph}>
            <section aria-labelledby="work">
                <h2 id="work">What he does</h2>
                <p>{JOB_TITLE}. Based in {LOCATION}, working with clients remotely worldwide.</p>
                <ul>{SKILLS.map((s) => <li key={s}>{s}</li>)}</ul>
            </section>
            <section aria-labelledby="services">
                <h2 id="services">What you can hire him for</h2>
                <ul>{SERVICES.map((s) => <li key={s}>{s}</li>)}</ul>
                <p>Open to freelance, remote and full-time work.</p>
                <p><a href="/book">Book a free 60 minute call</a> or <a href="/contact">get in touch</a>.</p>
            </section>
            <section aria-labelledby="built">
                <h2 id="built">What he has built</h2>
                <ul>
                    {projectPages.map((p) => (
                        <li key={p.slug}><a href={`/projects/${p.slug}`}>{p.name}</a></li>
                    ))}
                </ul>
                <p>Each one has its own page with the story behind it. <a href="/projects">All projects</a>.</p>
            </section>
        </InfoPage>
    );
}
