// The username form and the bar that shows whose games are in use. Shared by both pages.
import { loadPlayer, savePlayer, forgetPlayer, prefs, needsMore, since, gamesText, PlayerError, SITES, MAINS, PERIODS } from './player.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const SAY = {
  name: () => 'Usernames have 2 to 30 letters, numbers, dashes or underscores.',
  missing: (n, s) => `${s} has no player called ${n}. Check the spelling, or try the other site.`,
  busy: (n, s) => `${s} is limiting requests right now. Wait a minute and try again.`,
  network: (n, s) => `${s} didn’t answer. Check your connection and try again in a minute.`,
  empty: (n, s, f) => `${n} has no games to read on ${s} ${f.period ? 'in this period. Try a longer one' : 'in standard chess'}.`,
};
const say = (err, name, site) => (SAY[err instanceof PlayerError ? err.message : 'network'] || SAY.network)(name, SITES[site], prefs());

/* the two choices, used in the form and in the bar */
const picks = (f, any) => `<label for="main">Training for</label><select id="main">${any ? '<option value="">Suggest one for me</option>' : ''}${Object.entries(MAINS).map(([k, m]) => `<option value="${k}"${k === f.main ? ' selected' : ''}>${m.name}</option>`).join('')}</select>
  <label for="period">Period</label><select id="period">${[1, 3, 6, 12, 0].map(k => `<option value="${k}"${k === +f.period ? ' selected' : ''}>${PERIODS[k]}</option>`).join('')}</select>`;
function readPicks(el) {
  const main = el.querySelector('#main').value || null, period = +el.querySelector('#period').value, old = prefs();
  const same = main === old.main, again = same && old.why && period !== +old.period;      // a suggested format is suggested afresh for a new period
  return prefs({ period, main: again ? null : main, why: same && !again ? old.why : '' });
}
/* reads games with a progress bar and a way to stop early */
async function reading(el, run) {
  const stop = new AbortController(), bar = el.querySelector('#bar'), state = el.querySelector('#state'), btn = el.querySelector('#stop');
  bar.hidden = btn.hidden = false; bar.value = 0; state.className = '';
  btn.onclick = () => stop.abort();
  try {
    return await run({ signal: stop.signal, tell: (part, n) => { bar.value = part; state.textContent = `Read ${n.toLocaleString()} games so far.`; } });
  } finally { bar.hidden = btn.hidden = true; }
}
const progress = text => `<p id="state" role="status">${text}</p><progress id="bar" max="1" value="0" aria-label="Games read" hidden></progress><button type="button" id="stop" hidden>Stop and use these</button>`;

// The menu link reads "?change=1". It shows the form again, and the current player stays until a new one is read.
export function wantsChange() {
  const u = new URL(location.href);
  if (!u.searchParams.has('change')) return false;
  u.searchParams.delete('change'); history.replaceState(null, '', u);
  return true;
}
const menu = p => { document.getElementById('change').textContent = p ? 'Change player' : 'Choose player'; };

export function mountSetup(el, done, current) {
  menu(current);
  el.className = 'form';
  el.innerHTML = `<div class="in"><div><h2>Build a set from your own games</h2><p>Enter a username. The trainer reads your public games and picks openings to keep, repair or replace.</p></div>
    <form id="find"><fieldset id="site"><legend>Site</legend>${Object.entries(SITES).map(([k, v], i) => `<label><input type="radio" name="site" id="site-${k}" value="${k}"${i ? '' : ' checked'}>${v}</label>`).join('')}</fieldset>
    <label for="user">Username</label><div class="row"><input id="user" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="30" required><button id="go">Read games</button></div>
    <div class="row">${picks({ ...prefs(), main: null }, true)}</div>${progress('Games are read by your browser and stay in it.')}${current ? `<button type="button" id="keep">Keep ${esc(current.name)}</button>` : ''}</form></div>`;
  const $ = id => el.querySelector('#' + id);
  if (current) $('keep').onclick = () => done(current);
  $('find').onsubmit = async e => {
    e.preventDefault();
    const site = el.querySelector('[name=site]:checked').value, name = $('user').value.trim(), before = prefs(), f = readPicks(el);
    $('go').disabled = $('period').disabled = $('main').disabled = true;
    $('state').textContent = `Reading games from ${SITES[site]}.${f.period === 0 ? ' All time can take a few minutes.' : site === 'lichess' ? ' This can take a minute or two.' : ''}`;
    try {
      const p = await reading(el, o => loadPlayer(site, name, { from: since(f.period), ...o }));
      if (!p.games.length) throw new PlayerError('empty');
      forgetPlayer(); prefs({ extra: [] }); savePlayer(p); done(p);
    } catch (err) {
      $('state').className = 'bad'; $('state').textContent = say(err, name, site);
      if (current) prefs(before);                           // the current player keeps their choices
      $('go').disabled = $('period').disabled = $('main').disabled = false;
    }
  };
}
export function playerBar(el, p, n, { page, change }) {
  menu(p);
  el.className = 'bar';
  const f = prefs(), day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const short = p.stopped && since(f.period) < p.from ? ` Games before ${day(p.from)} weren’t read${p.site === 'lichess' ? ', because lichess is read 3,000 games at a time' : ''}.` : '';
  el.innerHTML = `<div class="in"><div class="row top"><p><strong>${esc(p.name)}</strong> on ${SITES[p.site]}. ${n.toLocaleString()} ${gamesText(f)}.${short}${f.why ? ` We suggest this format because ${f.why}. You can change it.` : ''}${n < 30 ? ' That is very few, so the picks are mostly standard ones. Try a longer period or another format.' : ''}</p>
    <a class="btn" href="${page[0]}">${page[1]}</a><button id="again">Read latest games</button></div>
    <div class="row">${picks(f)}</div>${progress('')}</div>`;
  const $ = id => el.querySelector('#' + id);
  const lock = on => { for (const x of ['period', 'main', 'again']) $(x).disabled = on; };
  const read = async opt => {
    lock(true); $('state').textContent = `Reading games from ${SITES[p.site]}.`;
    try { const q = await reading(el, o => loadPlayer(p.site, p.name, { ...opt, ...o })); savePlayer(q); change(q); }
    catch (err) { lock(false); $('state').className = 'bad'; $('state').textContent = say(err, p.name, p.site); }
  };
  const pick = async e => {
    const g = readPicks(el), id = e.target.id;
    if (needsMore(p, g)) await read({ from: since(g.period), have: p });
    else { lock(true); $('state').textContent = 'Rebuilding.'; await new Promise(r => setTimeout(r, 30)); change(p); }
    document.getElementById(id)?.focus();
  };
  $('period').onchange = e => pick(e);
  $('main').onchange = e => pick(e);
  $('again').onclick = () => read({ from: Math.min(since(prefs().period), p.full ? 0 : p.from) });
}
