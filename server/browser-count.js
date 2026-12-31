import {createHmac} from 'node:crypto';

// Only called after a Season 3 ticket is issued. Never pass the request, IP or run to storage.
export async function countBrowser(id, env = process.env, send = fetch) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return;
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const browser = createHmac('sha256', env.LEADERBOARD_RATE_SALT)
    .update('sn:v22-1:browser:' + id).digest('hex');
  const response = await send(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/sn_count_browser', {
    method: 'POST', headers: {apikey:key, ...(key.startsWith('sb_secret_') ? {} : {Authorization:'Bearer '+key}),
      'Content-Type':'application/json'},
    body: JSON.stringify({p_browser:browser}), signal:AbortSignal.timeout(2500)
  });
  if (!response.ok) throw new Error('Counter unavailable');
}
