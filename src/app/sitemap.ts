import type { MetadataRoute } from 'next'
import { projectPages } from '../lib/projectPages'
import { lastModified, newest } from '../lib/lastModified'

const siteUrl = 'https://temrevil.com'

export const dynamic = 'force-static'

// <lastmod> is when a page's own source last changed in git (lib/lastModified), never
// the build time: a sitemap that stamps every URL with each deploy teaches Google to
// ignore the field. It was left out entirely until the owner asked for it (2026-12-11).
// Where git can't say (a shallow clone, no history), the page gets no <lastmod>.
const home = lastModified(['src/app/page.tsx', 'src/home', 'src/lib/siteProfile.ts'])
const book = lastModified(['src/app/book', 'src/book'])
const projects = lastModified(['src/app/projects/page.tsx', 'src/standalone/ProjectsList.tsx', 'src/data/public.snapshot.json'])
// Each project page is the shared template plus the project's own copy. The copy reaches
// the build through the CI snapshot, which isn't committed, so the date follows the template.
const project = newest(
  lastModified(['src/app/projects/[slug]', 'src/standalone/CaseStudy.tsx', 'src/standalone/ProjectGallery.tsx']),
  lastModified(['src/data/public.snapshot.json']),
)
const about = lastModified(['src/app/about', 'src/lib/siteProfile.ts'])
const contact = lastModified(['src/app/contact', 'src/lib/siteProfile.ts'])
const privacy = lastModified(['src/app/privacy', 'src/standalone/Terms.tsx'])
const terms = lastModified(['src/app/terms', 'src/standalone/Terms.tsx'])

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: siteUrl,
      lastModified: home,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${siteUrl}/book`,
      lastModified: book,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${siteUrl}/projects`,
      lastModified: projects,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${siteUrl}/about`,
      lastModified: about,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${siteUrl}/contact`,
      lastModified: contact,
      changeFrequency: 'yearly',
      priority: 0.6,
    },
    {
      url: `${siteUrl}/privacy`,
      lastModified: privacy,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${siteUrl}/terms`,
      lastModified: terms,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    ...projectPages.map((p) => ({
      url: `${siteUrl}/projects/${p.slug}`,
      lastModified: project,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
  ]
}
