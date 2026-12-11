import { SITE_URL } from './projectPages';

/**
 * /robots.txt, written by hand because Next's robots.ts (MetadataRoute.Robots) cannot
 * emit a Content-Signal line (https://contentsignals.org). One rule for every crawler:
 * everything public is open, search and AI crawlers alike; a per-bot "Allow: /" would
 * say nothing more than this already does.
 *
 * Content-Signal says what a crawler may do with what it fetched: appear in search
 * results (search=yes), be quoted in an AI answer (ai-input=yes), and be used to train
 * a model (ai-train=no). The line sits inside the group it applies to.
 */
export const CONTENT_SIGNAL = 'search=yes, ai-input=yes, ai-train=no';

export const robotsText = () => `User-agent: *
Content-Signal: ${CONTENT_SIGNAL}
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`;
