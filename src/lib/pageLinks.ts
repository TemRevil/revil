/**
 * The about, contact and legal pages, in the order they are linked: the homepage's quiet
 * line under the bar (home/Navbar.tsx), the end of each of these pages (standalone/PageLinks.tsx),
 * and the homepage's <noscript> copy. One list, so a page can't be missing from one of them.
 * Client-safe on purpose (no project snapshot).
 */
export const PAGE_LINKS = [
    { href: '/about', label: 'About' },
    { href: '/contact', label: 'Contact' },
    { href: '/privacy', label: 'Privacy' },
    { href: '/terms', label: 'Terms' },
] as const;
