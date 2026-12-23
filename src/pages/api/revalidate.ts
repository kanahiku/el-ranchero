export const prerender = false;

import type { APIRoute } from 'astro';
import { timingSafeEqual } from 'node:crypto';
import { getBlogPostSlugs, getStaticPagePaths } from '~/lib/content';
import { getPathsForDocument, type ChangedDocument } from '~/lib/content/revalidatePaths';

/**
 * Sanity webhook (Manage → API → Webhooks):
 * URL: https://YOUR_DOMAIN/api/revalidate
 * Method: POST
 * Header: Authorization: Bearer <SANITY_REVALIDATE_SECRET>
 * Trigger: Create / Update / Delete
 * Filter: !(_id in path("drafts.**"))
 * Projection: {_id, _type, from, "slug": coalesce(slug.current, slug), "previousSlug": before().slug.current,
 *   "relatedPages": coalesce(relatedPages, []), "previousRelatedPages": before().relatedPages}
 *
 * On publish, this refreshes the cached HTML (ISR) of the pages that show the
 * changed document (see revalidatePaths.ts), without a Vercel rebuild.
 */

/**
 * Wait before rebuilding, so pages do not pick up pre-publish content from Sanity's CDN
 * or from the shared query cache. Must stay above SHARED_QUERY_TTL_MS and well under
 * Sanity's 30s webhook timeout.
 */
const REVALIDATE_DELAY_MS = 8_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function readChangedDocument(request: Request): Promise<ChangedDocument | null> {
  try {
    const body = await request.json();
    return body && typeof body._type === 'string' ? body : null;
  } catch {
    return null;
  }
}

function secretsEqual(provided: string, expected: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function bearerToken(request: Request) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (match?.[1]) return match[1].trim();
  return (
    request.headers.get('x-revalidate-secret')?.trim() || new URL(request.url).searchParams.get('secret')?.trim() || ''
  );
}

function asPath(path: string) {
  const trimmed = path.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

async function revalidatePath(origin: string, path: string, bypassToken: string) {
  const url = new URL(asPath(path), origin).toString();
  const response = await fetch(url, {
    method: 'HEAD',
    headers: { 'x-prerender-revalidate': bypassToken },
    redirect: 'manual',
  });
  return {
    path: asPath(path),
    status: response.status,
    cache: response.headers.get('x-vercel-cache'),
  };
}

export const POST: APIRoute = async ({ request }) => {
  const secret = import.meta.env.SANITY_REVALIDATE_SECRET || '';
  const bypassToken = import.meta.env.ISR_BYPASS_TOKEN || '';

  if (!secret || !secretsEqual(bearerToken(request), secret)) return json({ error: 'Unauthorized' }, 401);
  if (!bypassToken) return json({ error: 'ISR_BYPASS_TOKEN is not configured' }, 500);

  const doc = await readChangedDocument(request);
  if (!doc) return json({ error: 'Expected a JSON body with _type. Check the webhook projection.' }, 400);

  let waited = false;
  const waitForSanityCdn = async () => {
    if (waited) return;
    waited = true;
    await new Promise((resolve) => setTimeout(resolve, REVALIDATE_DELAY_MS));
  };

  const paths = await getPathsForDocument(doc, {
    staticPaths: getStaticPagePaths(),
    getBlogSlugs: async (relatedPages) => {
      await waitForSanityCdn();
      return getBlogPostSlugs(relatedPages);
    },
  });
  if (!paths.length) return json({ type: doc._type, revalidated: 0, results: [] });
  await waitForSanityCdn();

  const origin = new URL(request.url).origin;
  const results = await Promise.all(
    paths.map(async (path) => {
      try {
        return await revalidatePath(origin, path, bypassToken);
      } catch (error) {
        return {
          path,
          status: 0,
          error: error instanceof Error ? error.message : 'revalidate failed',
        };
      }
    })
  );

  return json({ type: doc._type, revalidated: results.length, results });
};
