/**
 * /sitemap.xml and /rss.xml: Vercel's CDN keeps them for 5 minutes, then serves the old
 * copy for up to an hour while it fetches a new one. Browsers always revalidate.
 */
export const FEED_CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600';
