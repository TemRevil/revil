import type { ReactNode } from 'react';
import StandaloneBar from './StandaloneBar';
import PageTitle from './PageTitle';
import PageLinks from './PageLinks';
import type { PAGE_LINKS } from '../lib/pageLinks';
import './standalone.css';
import './pageTransition.css';
import './privacy.css';

/**
 * The frame of the short reading pages (about, contact, terms): the privacy page's
 * heading and text column on the project pages' bar, with no contents list (they are a
 * screen or two long) and the links to the other pages at the end.
 */
export default function InfoPage({ href, title, lead, children, graph }: {
    href: (typeof PAGE_LINKS)[number]['href'];
    /** The page's name, on the bar's curtain and as its heading. */
    title: string;
    lead: string;
    children: ReactNode;
    /** The page's JSON-LD, already stringified (lib/siteProfile jsonLd). */
    graph: string;
}) {
    return (
        <div className="pj">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: graph }} />
            <div className="pj-wrap">
                <StandaloneBar title={title} />
                <main className="pv">
                    <header className="pv-hero pj-page-heading">
                        <PageTitle>{title}</PageTitle>
                        <p className="pv-lead">{lead}</p>
                    </header>
                    <div className="pv-layout">
                        <article className="pv-article">
                            {children}
                            <PageLinks current={href} />
                        </article>
                    </div>
                </main>
            </div>
        </div>
    );
}
