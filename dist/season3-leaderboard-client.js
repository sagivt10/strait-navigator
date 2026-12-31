import {browserCountId} from './browser-count.js';
import {LeaderboardClient} from './leaderboard-client.js?v=21';
import {REPLAY_VERSION as SEASON2_REPLAY_VERSION} from './replay.js?v=21';
import {REPLAY_VERSION, PREVIOUS_REPLAY_VERSION, BOARD_VERSION} from './season3-replay.js';

/** Boards the game can show: the live Season 3 board and the two archives. */
export const SEASON_BOARDS = Object.freeze({v22: 'Season 3', v21: 'Season 2 · archive', v20: 'Season 1 · archive'});

/**
 * The Season 2 client, unchanged, asking for Season 3 tickets and boards. The outbox is shared: voyages
 * a Season 2 page left unsent are sent too, each to its own ticket, so the server checks them by Season 2 rules.
 */
export class Season3LeaderboardClient extends LeaderboardClient {
  async restore() {
    try {
      for (const item of await this.outbox.list()) {
        const version = item?.body?.replay?.version;
        if (!item?.challenge?.id || !item?.body?.token || ![REPLAY_VERSION, PREVIOUS_REPLAY_VERSION, SEASON2_REPLAY_VERSION].includes(version)) continue;
        item.persisted = true; this.pending.set(item.challenge.id, item);
      }
    } catch { /* Storage failures must never block starting or sending a run. */ }
  }
  async begin() {
    try {
      const id = browserCountId();
      const challenge = await this.request('/runs?season=v22', {method: 'POST', body: '{}',
        ...(id ? {headers: {'X-SN-Browser': id}} : {})});
      if (!challenge?.id || !challenge.token || challenge.version !== REPLAY_VERSION || challenge.boardVersion !== BOARD_VERSION ||
          !Number.isInteger(challenge.seed) || !Number.isFinite(Date.parse(challenge.expiresAt))) throw new Error('Unsupported ranking service.');
      return challenge;
    } catch { return null; }
  }
  /** season: 'v22' (default), or an archive: 'v21', 'v20'. The old {archive:true} still means Season 1. */
  async board({season = 'v22', archive = false} = {}) {
    const key = archive ? 'v20' : Object.hasOwn(SEASON_BOARDS, season) ? season : 'v22';
    return this.request(`/leaderboard?season=${key}`);
  }
}
