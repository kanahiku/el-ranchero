import { createClient, type QueryParams } from '@sanity/client';

import { elRancheroSanityProjectId } from './project';

const projectId = elRancheroSanityProjectId(import.meta.env.SANITY_PROJECT_ID);
const dataset = import.meta.env.SANITY_DATASET ?? 'production';
const token = import.meta.env.SANITY_API_TOKEN || undefined;

/**
 * Published reads only, served by the API CDN (its own, larger quota).
 *
 * Keep the token: authenticated responses skip Sanity's 60s global edge cache and use
 * only the regional cache, which Sanity clears on publish. Without it, a page rebuilt by
 * /api/revalidate could pick up the copy from before the publish.
 */
export const sanityClient = createClient({
  projectId,
  dataset,
  apiVersion: '2026-09-15',
  useCdn: true,
  perspective: 'published',
  ...(token ? { token } : {}),
});

/** Must stay below REVALIDATE_DELAY_MS in src/pages/api/revalidate.ts. */
export const SHARED_QUERY_TTL_MS = 5_000;

const sharedQueries = new Map<string, { expires: number; result: Promise<unknown> }>();

/**
 * Fetch for queries used by many pages (navigation, footer, menu, testimonials…).
 * Simultaneous and back-to-back renders on one server instance share a single request.
 * Failures are not kept. Treat the result as read-only: callers share the same object.
 */
export function fetchShared<T>(query: string, params: QueryParams = {}): Promise<T> {
  const key = JSON.stringify([query, params]);
  const now = Date.now();
  const hit = sharedQueries.get(key);
  if (hit && hit.expires > now) return hit.result as Promise<T>;

  const result = sanityClient.fetch<T>(query, params);
  const entry = { expires: now + SHARED_QUERY_TTL_MS, result };
  sharedQueries.set(key, entry);
  result.catch(() => {
    if (sharedQueries.get(key) === entry) sharedQueries.delete(key);
  });
  return result;
}
