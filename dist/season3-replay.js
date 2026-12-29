import {createRun, stepRun, fireIntercept, activateBoost} from './season3-logic.js';
import {scoreRun} from './scoring.js?v=21';
import {ReplayError, ReplayRecorder as Season2Recorder, MAX_REPLAY_EVENTS, MAX_RUN_SECONDS} from './replay.js?v=21';
export {ReplayError, MAX_REPLAY_EVENTS, MAX_RUN_SECONDS};

// Season 3 network protocol. It pins the Season 3 rules (Season 2's route, drones, missiles, hull and
// scoring, plus the one mine field and the stored boost) exactly as season3-logic.js has them.
// Like v21: never round dt or controls. Mines need no event: they follow from the run.
// Old tickets keep the original mine immunity until their outboxes drain.
export const PREVIOUS_REPLAY_VERSION = 'v22-replay-1';
export const REPLAY_VERSION = 'v22-replay-2';
export const BOARD_VERSION = 'v22-1';
/** The ranked Season 3 rules: variant D, and every voyage starts with no stored boost. */
export const SEASON3_RULES = Object.freeze({mines: true, storedBoost: true, startBoostCharges: 0});

const finite = n => typeof n === 'number' && Number.isFinite(n);
/** Re-sail a Season 3 voyage from its seed and events; throws ReplayError on anything impossible. */
export function replayRun(seed, replay) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new ReplayError('Invalid challenge seed.');
  const legacyMineProtection = replay?.version === PREVIOUS_REPLAY_VERSION;
  if (!replay || (!legacyMineProtection && replay.version !== REPLAY_VERSION) || !Array.isArray(replay.events) ||
      !replay.events.length || replay.events.length > MAX_REPLAY_EVENTS) throw new ReplayError('Unsupported or oversized replay.');
  const run = createRun({supportSeed: seed, season3: SEASON3_RULES});
  for (const event of replay.events) {
    if (!['playing', 'docking'].includes(run.state)) throw new ReplayError('Events follow a finished voyage.');
    if (!Array.isArray(event)) throw new ReplayError('Invalid replay event.');
    if (event.length === 1 && event[0] === 'i') {
      if (!fireIntercept(run)) throw new ReplayError('Impossible interception.');
    } else if (event.length === 1 && event[0] === 'b') {
      if (!activateBoost(run)) throw new ReplayError('Impossible boost.');
    } else {
      if (event.length !== 3 || !event.every(finite) || event[0] < 0 || event[0] > .05 ||
          Math.abs(event[1]) > 1 || Math.abs(event[2]) > 1) throw new ReplayError('Invalid frame controls.');
      stepRun(run, {throttle: event[1], steer: event[2]}, event[0], legacyMineProtection);
      if (run.time > MAX_RUN_SECONDS) throw new ReplayError('Voyage exceeds the ranked replay limit.');
    }
  }
  if (!['won', 'lost'].includes(run.state)) throw new ReplayError('Voyage has not ended.');
  return {run, result: scoreRun(run)};
}

/** Same limits and frame clamp as the Season 2 recorder, plus the boost tap. */
export class ReplayRecorder extends Season2Recorder {
  boost() { this.append(['b']); }
  snapshot() { return this.error ? null : {version: REPLAY_VERSION, events: this.events.map(event => [...event])}; }
}
