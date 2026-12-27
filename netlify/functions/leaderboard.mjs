import { createApi } from '../../server/api.js';
// Season 3 release: the site and its ranking open together, in one deploy. SN_SEASON3 in the Netlify environment still wins (off = Season 2).
const handle = createApi({ env: { SN_SEASON3: 'active', ...process.env } });
export default (request, context) => handle(request, { ip: context.ip || 'unknown' });
export const config = { path: ['/api/runs', '/api/runs/*', '/api/leaderboard'] };
