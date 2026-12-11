import { PAGE_LINKS } from '../lib/pageLinks';

/** The other about, contact and legal pages, at the end of each of them. */
export default function PageLinks({ current }: { current: (typeof PAGE_LINKS)[number]['href'] }) {
    return (
        <nav className="pv-more" aria-label="More about this site">
            {PAGE_LINKS.filter(({ href }) => href !== current).map(({ href, label }) => (
                <a key={href} href={href}>{label}</a>
            ))}
        </nav>
    );
}
