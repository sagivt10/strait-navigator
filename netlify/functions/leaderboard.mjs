import { countBrowser } from '../../server/browser-count.js';
import { createApi } from '../../server/api.js';
// Season 3 release: the site and its ranking open together, in one deploy. SN_SEASON3 in the Netlify environment still wins (off = Season 2).
const handle = createApi({ env: { SN_SEASON3: 'active', ...process.env } });
// Only the production site may reach the ranking database. Deploy Previews, branch deploys and deploy permalinks answer 503 before any
// database code runs, whatever secrets they were given; the page then plays in practice mode. Two independent signals: Netlify's own deploy
// context, and the "name--site.netlify.app" address that every non-production deploy is served from.
export function isProduction(request, context) {
  const deploy = context?.deploy?.context;
  return (deploy === undefined || deploy === 'production') && !/--[^.]+\.netlify\.app$/i.test(new URL(request.url).hostname);
}
const closed = () => new Response(JSON.stringify({ error: { code: 'preview', message: 'Ranking is closed on preview deployments. Practice voyages work.' } }), { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
export default async (request, context) => {
  if (!isProduction(request, context)) return closed();
  const response = await handle(request, { ip: context.ip || 'unknown' });
  if (response.status === 201 && new URL(request.url).searchParams.get('season') === 'v22') {
    const id = request.headers.get('X-SN-Browser');
    if (id && request.headers.get('Sec-GPC') !== '1' && typeof context.waitUntil === 'function') {
      try {
        context.waitUntil(countBrowser(id).catch(() => console.warn('Browser count unavailable')));
      } catch { /* A metric must never affect a ranked ticket. */ }
    }
  }
  return response;
};
export const config = { path: ['/api/runs', '/api/runs/*', '/api/leaderboard'] };
