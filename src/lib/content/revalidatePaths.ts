/**
 * Which pages show a given Sanity document. Used by /api/revalidate so a publish
 * rebuilds only those pages. When a page starts using another document type, add it here.
 *
 * /sitemap.xml and /rss.xml are not listed: they expire on their own (see sitemap.xml.ts).
 */
export interface ChangedDocument {
  _id?: string;
  _type?: string;
  /** Slug field as sent by the webhook: a plain string or a Sanity slug object. */
  slug?: string | { current?: string } | null;
  /** Slug before the change, so the old blog URL is refreshed too. */
  previousSlug?: string | null;
  /** Blog posts: "Related pages" after and before the change. */
  relatedPages?: string[] | null;
  previousRelatedPages?: string[] | null;
  /** `redirect` documents only. */
  from?: string | null;
}

export interface SitePaths {
  /** Every fixed route, e.g. "/", "/menu", "/menu/tacos". */
  staticPaths: string[];
  /** Slugs of published posts: all, or only those linked to one of the given related pages. */
  getBlogSlugs: (relatedPages?: string[]) => Promise<string[]>;
}

const SINGLE_PAGE: Record<string, string> = {
  homepageContent: '/',
  aboutContent: '/about',
  cateringContent: '/catering',
  locationsContent: '/locations',
  reviewsContent: '/reviews',
  contactPageContent: '/contact',
  orderOnlineContent: '/order-online',
  menuHubContent: '/menu',
};

/** Document type → URL section and the `_id` prefix the Studio gives these documents. */
const SUB_PAGE: Record<string, { base: string; idPrefix: string }> = {
  menuCategoryPage: { base: '/menu', idPrefix: 'menu-page-' },
  cateringSubPage: { base: '/catering', idPrefix: 'catering-page-' },
  eventsSubPage: { base: '/events', idPrefix: 'events-page-' },
  locationsSubPage: { base: '/locations', idPrefix: 'locations-page-' },
  legalPage: { base: '', idPrefix: 'legal-page-' },
};

function slugOf(doc: ChangedDocument): string {
  const slug = typeof doc.slug === 'string' ? doc.slug : doc.slug?.current;
  return (slug ?? '').replace(/^\/+|\/+$/g, '');
}

export async function getPathsForDocument(doc: ChangedDocument, site: SitePaths): Promise<string[]> {
  const type = doc._type ?? '';
  const id = doc._id ?? '';
  if (id.startsWith('drafts.') || id.startsWith('versions.')) return [];

  const childrenOf = (base: string) => site.staticPaths.filter((path) => path.startsWith(`${base}/`));
  const blogPostPaths = async (relatedPages?: string[]) =>
    (await site.getBlogSlugs(relatedPages)).map((slug) => `/blog/${slug}`);

  if (SINGLE_PAGE[type]) return [SINGLE_PAGE[type]];

  const subPage = SUB_PAGE[type];
  if (subPage) {
    const slug = slugOf(doc) || (id.startsWith(subPage.idPrefix) ? id.slice(subPage.idPrefix.length) : '');
    const path = `${subPage.base}/${slug}`;
    return slug && site.staticPaths.includes(path) ? [path] : [];
  }

  switch (type) {
    // Header and footer are on every page.
    case 'siteNavigation':
    case 'siteFooter':
      return [...new Set([...site.staticPaths, ...(await blogPostPaths())])];

    // The "More events" table on each sub-page comes from the hub document.
    case 'eventsContent':
      return ['/events', ...childrenOf('/events')];

    // Dish lists are on the category pages only; the hub does not show them.
    case 'menuItem':
      return childrenOf('/menu');

    case 'menuCategory':
    case 'menuPagesContent':
    case 'meatOption':
      return ['/menu', ...childrenOf('/menu')];

    case 'testimonial':
      return ['/', '/reviews'];

    // Every post shows the CTA and link labels from the blog page document.
    case 'blogIndexContent':
      return ['/blog', ...(await blogPostPaths())];

    // The post itself, the listing, and posts that can show it as a related card
    // (they share a related page with it). Without that field in the payload: all posts.
    case 'blogPost': {
      const paths = new Set(['/blog']);
      for (const slug of [slugOf(doc), doc.previousSlug]) if (slug) paths.add(`/blog/${slug}`);

      const related = doc.relatedPages && [...doc.relatedPages, ...(doc.previousRelatedPages ?? [])];
      if (!related || related.length) {
        for (const path of await blogPostPaths(related ?? undefined)) paths.add(path);
      }
      return [...paths];
    }

    // Redirects are only looked up for blog URLs that no longer exist.
    case 'redirect':
      return doc.from?.startsWith('/blog/') ? [doc.from] : [];

    // Not shown on any page: siteSettings, image uploads (sanity.imageAsset), system documents.
    default:
      return [];
  }
}
