import {Season3LeaderboardClient, SEASON_BOARDS} from './season3-leaderboard-client.js';
import {leaderboardMarkup} from './live-score-view.js?v=21';
import {loadLastVoyage} from './voyage-history.js?v=21';
const client = new Season3LeaderboardClient();
const asked=new URLSearchParams(location.search).get('season'), season=Object.hasOwn(SEASON_BOARDS,asked)?asked:'v22';
document.getElementById('season-title').textContent=season==='v22'?'Season 3 · live leaderboard':SEASON_BOARDS[season];
const $ = id => document.getElementById(id);
async function refresh() {
  $('refresh').disabled = true;
  const recover = client.retryPending().then(results => {
    const saved = results.filter(row => row.status === 'fulfilled').length;
    const failed = results.filter(row => row.status === 'rejected');
    $('recovery').textContent = [saved ? `${saved} previously unsaved voyage(s) recovered.` : '',
      ...failed.map(row => `A previous voyage was not saved: ${row.reason.message}`)].filter(Boolean).join('\n');
  });
  await recover;
  try {
    const board = await client.board({season});
    const last = loadLastVoyage();
    const current = board.entries.find(entry => entry.id === last?.entry.id);
    $('board').innerHTML = leaderboardMarkup({...board, current, limit:100});
    const detail=$('own-score'), ledger=$('own-score-rows');
    ledger.replaceChildren();
    detail.hidden=!last?.scoreRows?.length||last.entry.version!==board.version;
    if(!detail.hidden)for(const row of last.scoreRows){
      const li=document.createElement('li'), label=document.createElement('span'), score=document.createElement('strong');
      label.textContent=row.label;score.textContent=(row.points>0?'+':'')+row.points.toLocaleString('en-US');
      li.append(label,score);ledger.append(li);
    }

    $('status').textContent = `${board.total} ranked voyages · Updated ${new Date().toLocaleTimeString()}`;
  } catch { $('status').textContent = 'Leaderboard unavailable. Please retry shortly. No sample scores are shown.'; }
  $('refresh').disabled = false;
}
$('refresh').onclick = refresh;
refresh();
