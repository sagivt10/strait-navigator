/**
 * Which look the game is drawn with. Purely visual: nothing here reaches the simulation, scoring or replay.
 *
 * - 'public': the cinematic look (coast, dynamic sea, models), with no review tools. Every host but localhost.
 * - 'classic': the Season 2 look. Any host, with ?look=classic.
 * - 'review': localhost only. Each part is asked for separately (?coast=cinematic&sea=dynamic&assets=new) and the
 *   comparison keys and review panels are available. ?look=public on localhost shows exactly what players get.
 */
export const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
export const isLocal = place => !!place && LOCAL_HOSTS.includes(place.hostname);

/** The captain players see in the public look: 'v2' (the modelled captain) or 'original' (the caricature). */
export const PUBLIC_FIGURE = 'v2';

export function lookFor(place = globalThis.location) {
  const asked = new URLSearchParams(place?.search || '').get('look');
  if (asked === 'classic') return 'classic';
  if (!isLocal(place)) return place ? 'public' : 'classic';
  return asked === 'public' ? 'public' : 'review';
}
