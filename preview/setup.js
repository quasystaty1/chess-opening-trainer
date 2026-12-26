// The username form and the bar that shows whose games are in use. Shared by both pages.
import { loadPlayer, savePlayer, forgetPlayer, prefs, PlayerError, SITES, TIMES, timeText } from './player.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const SAY = {
  name: () => 'Usernames have 2 to 30 letters, numbers, dashes or underscores.',
  missing: (n, s) => `${s} has no player called ${n}. Check the spelling, or try the other site.`,
  busy: (n, s) => `${s} is limiting requests right now. Wait a minute and try again.`,
  network: (n, s) => `${s} didn’t answer. Check your connection and try again in a minute.`,
  empty: (n, s) => `${n} has no standard games on ${s} in the past year.`,
};
export function mountSetup(el, done) {
  el.className = 'form';
  el.innerHTML = `<div class="in"><div><h2>Build a set from your own games</h2><p>Enter a username. The trainer reads a year of public games and picks openings to keep, repair or replace.</p></div>
    <form id="find"><fieldset id="site"><legend>Site</legend>${Object.entries(SITES).map(([k, v], i) => `<label><input type="radio" name="site" id="site-${k}" value="${k}"${i ? '' : ' checked'}>${v}</label>`).join('')}</fieldset>
    <label for="user">Username</label><div class="row"><input id="user" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="30" required><button id="go">Read games</button></div>
    <p id="state" role="status">Games are read by your browser and stay in it.</p><progress id="bar" max="1" value="0" hidden></progress></form></div>`;
  const $ = id => el.querySelector('#' + id);
  $('find').onsubmit = async e => {
    e.preventDefault();
    const site = el.querySelector('[name=site]:checked').value, name = $('user').value.trim();
    $('go').disabled = true; $('bar').hidden = false; $('bar').value = 0; $('state').className = '';
    $('state').textContent = `Reading games from ${SITES[site]}. This can take up to a minute.`;
    try {
      const p = await loadPlayer(site, name, (part, n) => { $('bar').value = part; $('state').textContent = `Read ${n.toLocaleString()} games so far.`; });
      if (!p.games.length) throw new PlayerError('empty');
      forgetPlayer(); savePlayer(p); done(p);
    } catch (err) {
      $('state').className = 'bad';
      $('state').textContent = (SAY[err instanceof PlayerError ? err.message : 'network'] || SAY.network)(name, SITES[site]);
      $('go').disabled = false; $('bar').hidden = true;
    }
  };
}
export function playerBar(el, p, n, { page, change }) {
  el.className = 'bar';
  const f = prefs();
  el.innerHTML = `<div class="in"><p><strong>${esc(p.name)}</strong> on ${SITES[p.site]}. ${n.toLocaleString()} ${timeText(f.time)} in the past year${p.site === 'lichess' && p.games.length >= 900 ? ', from the latest 1,000' : ''}.${n < 30 ? ' That is very few, so the picks are mostly standard ones. Try another time control.' : ''}</p>
    <div class="row"><label for="time">Use</label><select id="time">${Object.entries(TIMES).map(([k, v]) => `<option value="${k}"${k === f.time ? ' selected' : ''}>${v}</option>`).join('')}</select><a class="btn" href="${page[0]}">${page[1]}</a><button id="other">Change player</button></div></div>`;
  el.querySelector('#time').onchange = e => { prefs({ time: e.target.value }); change(p); el.querySelector('#time')?.focus(); };
  el.querySelector('#other').onclick = () => { forgetPlayer(); change(null); document.querySelector('#user')?.focus(); };
}
