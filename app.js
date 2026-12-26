import { Chess } from './chess.js';
// A cached page from before this script needs a fresh copy, once.
if (!document.getElementById('nav') && !sessionStorage.getItem('fresh')) { sessionStorage.setItem('fresh', 1); location.reload(); }
import { LINES, ALL, OPENINGS } from './lines.js';
import { analyse, savedPlayer, prefs, settle, gamesText } from './player.js';
import { mountSetup, playerBar, wantsChange } from './setup.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- saved progress, one record per line ---------- */
const STEPS = [0, 1, 3, 7, 16, 35, 90]; // days until a line comes back, by box
const KEY = 'opening-trainer-progress';
let prog = {}, col = null;
try { prog = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
const day = (add = 0) => {
  const d = new Date(); d.setDate(d.getDate() + add);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const keepLocal = () => { try { localStorage.setItem(KEY, JSON.stringify(prog)); } catch {} };
const queueWrite = {};
function push(id) {
  if (!col) return;
  const body = JSON.parse(JSON.stringify(prog[id]));
  queueWrite[id] = (queueWrite[id] || Promise.resolve())
    .then(() => col.doc(id).set(body))
    .then(() => saved('Progress is saved to your account, so it follows you to other devices.'),
      () => saved('Your last result could not be saved to your account. It is kept in this browser.'));
}
function saved(t) { $('saved').textContent = t; }
function record(line, missed) {
  const old = prog[line.id] || { box: 0, runs: 0, clean: 0, weak: {} };
  const r = { ...old, weak: { ...old.weak }, runs: old.runs + 1, at: Date.now() };
  const wasDue = !old.due || old.due <= day();
  if (missed.length) {
    r.box = 0; r.due = day();
    for (const p of missed) r.weak[p] = (r.weak[p] || 0) + 1;
  } else {
    r.clean = old.clean + 1;
    if (wasDue) { r.box = Math.min(old.box + 1, STEPS.length - 1); r.due = day(STEPS[r.box]); }
    for (const p in r.weak) if (--r.weak[p] <= 0) delete r.weak[p];
  }
  prog[line.id] = r;
  keepLocal(); push(line.id);
}
const isDue = l => prog[l.id] && prog[l.id].due <= day();
const daysTo = due => Math.round((new Date(due + 'T12:00') - new Date(day() + 'T12:00')) / 864e5);

async function connect() {
  const c = window.claude;
  if (!c?.use) return saved('Progress is saved in this browser.');
  saved('Loading your saved progress.');
  const slow = setTimeout(() => saved('Saved progress is slow to load. Results are kept in this browser for now.'), 10000);
  try {
    const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
    const id = await user?.id();
    if (!db || !id) throw 0;
    const mine = db.collection('data/users/' + id);
    let first = true;
    mine.onSnapshot(s => {
      clearTimeout(slow);
      const seen = {};
      for (const d of s.docs) {
        const v = d.data(); seen[d.id] = v.at || 0;
        if (!prog[d.id] || (v.at || 0) > (prog[d.id].at || 0)) prog[d.id] = JSON.parse(JSON.stringify(v));
      }
      if (first && !s.metadata?.fromCache) {
        first = false; col = mine;
        for (const k in prog) if ((prog[k].at || 0) > (seen[k] ?? -1)) push(k);
        saved('Progress is saved to your account, so it follows you to other devices.');
      }
      keepLocal(); library(); recommend(); reviewButton();
    }, () => { clearTimeout(slow); saved('Your account storage is unavailable. Progress is saved in this browser.'); });
  } catch { clearTimeout(slow); saved('Progress is saved in this browser.'); }
}

/* ---------- the visitor's own set, when they have looked up a player ---------- */
let player = null, plan = null, showAll = false, changing = wantsChange();
const VERDICT = { keep: 'Keep', repair: 'Repair', replace: 'Replace', start: 'Start here', none: 'No lines yet' };
const pool = () => plan ? plan.ops.flatMap(o => plan.order.filter(id => LINES[id].op.id === o)).map(id => LINES[id]) : ALL;
function usePlayer(p) {
  player = p;
  const f = p && settle(p);
  plan = p ? analyse(p, f) : null;
  if (plan && !plan.set.length) plan = null;
  setupBand(); recommend(); library(); reviewButton();
}
// After a new period, format or player: say what was rebuilt and which picks changed.
const pickOf = p => p.op || (p.added && p.alt) || null;
function rebuild(p) {
  const old = plan && Object.fromEntries(plan.plan.map(x => [x.slot, x]));
  usePlayer(p);
  if (!plan) return;
  const name = id => id ? OPENINGS.find(o => o.id === id).name : 'no lines yet', diff = [];
  if (old) for (const x of plan.plan) {
    const o = old[x.slot], a = o && pickOf(o), b = pickOf(x), where = x.title.replace(/^White, a/, 'As White a').replace(/^Black, a/, 'As Black a').replace(/^White, first/, 'White, first');
    if (!o) diff.push(`${where}: ${name(b)}`);
    else if (a !== b) diff.push(`${where}: ${name(b)}, was ${name(a)}`);
    else if (o.verdict !== x.verdict) diff.push(`${where}: ${name(b)} is now “${VERDICT[x.verdict]}”, was “${VERDICT[o.verdict]}”`);
  }
  $('rebuilt').innerHTML = `<strong>Your trainer was rebuilt from ${plan.games.length.toLocaleString()} ${esc(gamesText(prefs()))}.</strong>${plan.borrowed ? ` Another ${plan.borrowed.toLocaleString()} from the closest formats fill the gaps and count for less.` : ''} ${!old ? '' : diff.length ? `Changed: ${diff.map(esc).join('. ')}.` : 'The picks stayed the same.'} Your progress is untouched.`;
  // show the new first pick, unless a practice run is under way
  if (!(S.mode === 'practice' && !S.done && S.ply) && !plan.set.includes(S.line.op.id)) open(firstOf(plan.ops[0]), 'learn');
}
// where to begin in an opening: a line that is due, then a new one, then the one you meet most
const firstOf = id => {
  const l = pool().filter(x => x.op.id === id);
  return (l.find(isDue) || l.find(x => !prog[x.id]) || l[0]).id;
};
function recommend() {
  $('recs').hidden = !plan;
  if (!plan) { $('rebuilt').textContent = ''; return; }
  const rank = ['replace', 'repair', 'start', 'keep', 'none'], tag = { ...VERDICT, replace: 'New to learn', none: 'Added by you' };
  $('cards').innerHTML = plan.plan.filter(pickOf).sort((x, y) => rank.indexOf(x.verdict) - rank.indexOf(y.verdict)).map(p => {
    const id = pickOf(p), l = pool().filter(x => x.op.id === id), done = l.filter(x => prog[x.id]?.box).length;
    return `<button data-op="${id}"><span class="tag ${p.verdict}">${tag[p.verdict]}</span><strong>${esc(OPENINGS.find(o => o.id === id).name)}</strong><span>${esc(p.title)}</span><span>${esc(p.short)}</span><span>${done} of ${l.length} lines learned</span></button>`;
  }).join('');
}
function setupBand() {
  const el = $('setup');
  if (window.claude) { $('nav').remove(); return el.remove(); }        // game sites can't be reached from inside Claude
  if (!player || changing) return mountSetup(el, p => { const same = p === player; changing = false; if (same) return usePlayer(p); plan = null; rebuild(p); const n = pool()[0]; if (n) open(n.id, 'learn'); }, player);
  playerBar(el, player, plan?.games.length ?? 0, { page: ['player.html', 'See player data'], change: rebuild });
}

/* ---------- state ---------- */
const S = { line: ALL[0], mode: 'learn', ply: 0, flip: false, sel: null, tries: 0, missed: [], done: false, queue: null, blind: false, msg: '', hint: 0, bad: null, filter: '' };
let timer = 0, dragging = null;
const mine = () => S.line.op.side;
const game = () => new Chess(S.line.fens[S.ply]);
const myTurn = () => S.ply < S.line.plies.length && S.line.plies[S.ply].color === mine();
const wait = (f, ms) => { clearTimeout(timer); timer = setTimeout(f, ms); };

function open(id, mode, opt = {}) {
  clearTimeout(timer);
  Object.assign(S, { line: LINES[id], mode, ply: opt.ply || 0, sel: null, tries: 0, missed: [], done: false, queue: opt.queue || null, blind: !!opt.queue, msg: '', hint: 0, bad: null, flip: LINES[id].op.side === 'b' });
  draw();
  if (mode === 'practice') reply();
  if (opt.scroll && $('stage').getBoundingClientRect().top < -40) $('stage').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
}
function step(to, anim) {
  const was = S.ply;
  S.ply = Math.max(0, Math.min(S.line.plies.length, to));
  S.sel = null; S.bad = null; S.hint = 0; S.tries = 0; S.msg = '';
  draw(anim !== false && S.ply === was + 1);
}
function reply() {           // practice: the opponent answers, or the line ends
  if (S.ply >= S.line.plies.length) return finish();
  if (myTurn()) return;
  wait(() => { step(S.ply + 1); if (S.ply >= S.line.plies.length) finish(); }, S.ply ? 550 : 350);
}
function finish() {
  if (S.done) return;
  S.done = true; S.blind = false;
  record(S.line, S.missed);
  if (S.queue && S.missed.length) S.queue.push(S.line.id);
  draw(); library(); recommend(); reviewButton();
}
function miss() { if (!S.missed.includes(S.ply)) S.missed.push(S.ply); }

function tryMove(from, to) {
  const g = game();
  let m = null;
  try { m = g.move({ from, to, promotion: 'q' }); } catch {}
  S.sel = null;
  if (!m) { S.msg = `<span>That isn’t a legal move here.</span>`; return draw(); }
  const want = S.line.plies[S.ply];
  if (m.from === want.from && m.to === want.to) {
    step(S.ply + 1, dragging === null);
    if (S.mode === 'practice') reply();
    return;
  }
  const fen = S.line.fens[S.ply];
  const other = ALL.find(l => l !== S.line && l.op.side === mine() && l.fens.some((f, i) => f === fen && l.plies[i]?.san === m.san));
  if (S.mode === 'learn') {
    S.msg = `<span>${esc(m.san)} is legal, but this line continues ${esc(want.san)}.</span>`;
  } else if (other) {
    S.msg = `<span>${esc(m.san)} is a good move too, from the ${esc(other.op.name)} (${esc(other.name)}). This drill wants the other move. No penalty.</span>`;
  } else {
    S.tries++; miss();
    S.bad = [from, to];
    S.hint = Math.min(2, S.tries);
    S.msg = `<span class="bad">${esc(m.san)} isn’t the move here.</span><span>${S.tries < 2 ? `Look at your ${NAMES[game().get(want.from).type]} on ${want.from}.` : `Play ${esc(want.san)}.`}</span>`;
  }
  draw();
}
function hint() {
  const want = S.line.plies[S.ply];
  miss(); S.hint = Math.min(2, S.hint + 1); S.bad = null;
  S.msg = S.hint < 2 ? `<span>It’s a ${NAMES[game().get(want.from).type]} move, from ${want.from}.</span>` : `<span>Play <b>${esc(want.san)}</b>.</span>`;
  draw();
}
function startReview() {
  const own = l => plan?.set.includes(l.op.id) ? 0 : 1;      // lines from the current set come first
  let q = ALL.filter(isDue).sort((a, b) => own(a) - own(b) || (prog[a.id].due < prog[b.id].due ? -1 : prog[a.id].due > prog[b.id].due ? 1 : 0)).map(l => l.id);
  if (!q.length) { const n = pool().find(l => !prog[l.id]); if (n) return open(n.id, 'learn', { scroll: 1 }); q = pool().filter(l => prog[l.id]).sort((a, b) => prog[a.id].due < prog[b.id].due ? -1 : 1).slice(0, 5).map(l => l.id); }
  const id = q.shift(); open(id, 'practice', { queue: q, scroll: 1 });
}

/* ---------- drawing ---------- */
const order = () => { const o = []; for (let r = 8; r; r--) for (const f of 'abcdefgh') o.push(f + r); return S.flip ? o.reverse() : o; };
function draw(anim) { board(anim); coach(); }
function board(anim) {
  const g = game(), last = S.line.plies[S.ply - 1], want = S.line.plies[S.ply];
  const focus = document.activeElement?.dataset?.sq;
  const dots = S.sel ? g.moves({ square: S.sel, verbose: true }).map(m => m.to) : [];
  $('board').innerHTML = order().map((sq, i) => {
    const p = g.get(sq), dark = (sq.charCodeAt(0) + +sq[1]) % 2 === 0;
    const c = [dark && 'd', last && (sq === last.from || sq === last.to) && 'hl', sq === S.sel && 'sel', S.bad?.includes(sq) && 'bad', dots.includes(sq) && 'dot', S.mode === 'practice' && S.hint && want && sq === want.from && 'hint'].filter(Boolean).join(' ');
    return `<button data-sq="${sq}" class="${c}" tabindex="${(focus || S.sel || (last ? last.to : 'e2')) === sq ? 0 : -1}" aria-label="${sq}${p ? `, ${p.color === 'w' ? 'white' : 'black'} ${NAMES[p.type]}` : ''}">${p ? `<img alt="" draggable="false" src="pieces/${p.color}${p.type.toUpperCase()}.svg">` : ''}${i > 55 ? `<i class="f">${sq[0]}</i>` : ''}${i % 8 === 0 ? `<i class="r">${sq[1]}</i>` : ''}</button>`;
  }).join('');
  if (focus) cell(focus)?.focus();
  let arrow = null;
  if (S.mode === 'learn' && want) arrow = want;
  if (S.mode === 'practice' && S.hint > 1 && want) arrow = want;
  $('arrows').innerHTML = arrow ? arrowSvg(arrow.from, arrow.to) : '';
  if (anim && last && !calm.matches) {
    const a = cell(last.from).getBoundingClientRect(), b = cell(last.to).getBoundingClientRect();
    cell(last.to).style.zIndex = 3;
    cell(last.to).querySelector('img')?.animate([{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }
}
const cell = sq => document.querySelector(`#board [data-sq="${sq}"]`);
function arrowSvg(a, b) {
  const at = s => { const x = s.charCodeAt(0) - 97, y = 8 - s[1]; return S.flip ? [7.5 - x, 7.5 - y] : [x + .5, y + .5]; };
  const [x1, y1] = at(a), [x2, y2] = at(b), L = Math.hypot(x2 - x1, y2 - y1), u = (x2 - x1) / L, v = (y2 - y1) / L;
  const ex = x2 - u * .4, ey = y2 - v * .4;
  return `<g fill="#f5b52e" stroke="#24121f" stroke-width=".03" opacity=".9"><path d="M${x1 + u * .3 - v * .07} ${y1 + v * .3 + u * .07}L${ex - v * .07} ${ey + u * .07}L${ex - v * .2} ${ey + u * .2}L${x2} ${y2}L${ex + v * .2} ${ey - u * .2}L${ex + v * .07} ${ey - u * .07}L${x1 + u * .3 + v * .07} ${y1 + v * .3 - u * .07}Z"/></g>`;
}
const num = i => `${(i >> 1) + 1}${i % 2 ? '…' : '.'}`;
const noteOf = i => { const p = S.line.plies[i]; return p?.note ? `<span><b>${num(i)} ${esc(p.san)}</b> ${esc(p.note)}</span>` : ''; };
function coach() {
  const l = S.line, n = l.plies.length, prac = S.mode === 'practice';
  $('opname').textContent = `${l.op.name}, playing ${mine() === 'w' ? 'White' : 'Black'}`;
  $('linename').textContent = S.blind ? 'Which line is this?' : l.name;
  $('tlearn').setAttribute('aria-pressed', !prac); $('tprac').setAttribute('aria-pressed', prac);
  for (const b of ['first', 'prev']) $(b).disabled = !S.ply || (prac && !S.done);
  for (const b of ['next', 'last']) $(b).disabled = S.ply >= n || (prac && !S.done);
  let say = S.msg, acts = '';
  if (prac && S.done && S.ply === n) {
    const m = S.missed.length, r = prog[l.id], d = daysTo(r.due);
    say = m ? `<span class="bad">Line finished with ${m} missed ${m > 1 ? 'moves' : 'move'}.</span><span>${S.missed.map(p => `<b>${num(p)} ${esc(l.plies[p].san)}</b>`).join(', ')}. This line stays in today’s review until you play it clean.</span>`
      : `<span class="good">Clean run. Every move was right.</span><span>It comes back ${d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}.</span>`;
    say += noteOf(n - 1);
    acts = S.queue?.length ? `<button class="sun" data-a="queue">Next line, ${S.queue.length} left</button>` : S.queue ? '<button class="sun" data-a="after">Finish review</button>' : m ? '' : '<button class="sun" data-a="another">Next line</button>';
    acts += `<button data-a="again"${m && !S.queue ? ' class="sun"' : ''}>Practise again</button><button data-a="learn">Study this line</button>`;
  } else if (prac && !S.done) {
    if (!say) say = noteOf(S.ply - 2) + noteOf(S.ply - 1);
    if (myTurn()) { say = `<span><b>Your move.</b> ${S.ply < 2 ? `Play ${mine() === 'w' ? 'White' : 'Black'}’s moves from memory.` : ''}</span>` + say; acts = '<button data-a="hint">Show a hint</button>'; }
    acts += '<button data-a="again">Start over</button>';
  } else {
    if (!S.ply && !prac) say += `${l.about ? `<span>${esc(l.about)}</span>` : ''}<span>Follow the arrow, or press ▶ to step through.</span>`;
    else say += noteOf(S.ply - 1) || (say ? '' : `<span><b>${num(S.ply - 1)} ${esc(l.plies[S.ply - 1].san)}</b></span>`);
    acts = S.ply < n && !prac ? '<button class="sun" data-a="next">Next move</button>' : '<button class="sun" data-a="again">Now play it from memory</button>';
  }
  $('say').innerHTML = say; $('acts').innerHTML = acts;
  const upto = prac && !S.done ? S.ply : n;
  let h = '';
  for (let i = 0; i < upto; i += 2) h += `<li>${i / 2 + 1}.` + [i, i + 1].filter(k => k < upto).map(k => `<button data-ply="${k + 1}"${k + 1 === S.ply ? ' aria-current="true"' : ''}${S.missed.includes(k) ? ' class="miss"' : ''}${prac && !S.done ? ' disabled style="opacity:1"' : ''}>${esc(l.plies[k].san)}</button>`).join('') + '</li>';
  $('moves').innerHTML = h || '<li>Moves appear here as you play.</li>';
  $('coach').classList.toggle('start', !S.ply && !prac);
  $('about').innerHTML = `<h3>The idea of the ${esc(l.op.name)}</h3><p>${esc(l.op.idea)} ${esc(l.op.more)}</p><h3>Main goals</h3><ul>${l.op.plans.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`;
}
function lineRow(l) {
  const r = prog[l.id], d = r && daysTo(r.due), n = plan?.reached[l.id];
  const st = !r ? 'Not practised yet' : d <= 0 ? '<em class="due">Due for review now</em>' : `<em class="ok">Clean, back ${d === 1 ? 'tomorrow' : `in ${d} days`}</em>`;
  return `<div class="ln"><div><strong>${esc(l.name)}</strong><span>${st}${n > 4 && !showAll ? `. You reach this in ${n} games` : ''}</span></div><div><button data-learn="${l.id}">Learn</button><button data-prac="${l.id}">Practice</button></div></div>`;
}
const opRow = (o, lines, top, text) => `<article class="op"><div>${top}<h3>${esc(o.name)}</h3>${text ? `<p>${text}</p>` : `<p class="side">${esc(o.why)}</p>`}<details${text ? '' : ' open'}><summary>Main idea and strategy</summary><p>${esc(o.idea)} ${esc(o.more)}</p></details></div><div>${lines.map(lineRow).join('')}</div></article>`;
function library() {
  const mineOnly = plan && !showAll;
  $('libtitle').textContent = mineOnly ? 'Your set' : 'All openings';
  $('all').hidden = !plan; $('all').textContent = showAll ? 'Show your set' : 'Show all openings';
  $('source').textContent = mineOnly ? `Chosen from ${player.name}’s own games. Openings to replace or repair come first, and in openings you already play, the lines you meet most are at the top.` : 'Sound lines for longer games, from 5-minute blitz up. Pick one opening for White, one against 1.e4 and one against 1.d4, and get to know those first.';
  for (const b of $('filter').children) b.setAttribute('aria-pressed', b.dataset.f === S.filter);
  const side = o => !S.filter || o === S.filter;
  if (mineOnly) {
    const rank = ['replace', 'repair', 'start', 'keep', 'none'];
    $('ops').innerHTML = plan.plan.filter(p => side(p.title.startsWith('White') ? 'w' : 'b')).sort((x, y) => rank.indexOf(x.verdict) - rank.indexOf(y.verdict)).map(p => {
      const id = p.op || (p.added && p.alt), top = `<p class="side">${esc(p.title)}</p><p class="tag ${p.verdict}">${VERDICT[p.verdict]}</p>`;
      const add = p.alt ? `<button data-add="${p.alt}">${p.added ? 'Remove these lines' : `Try the ${esc(OPENINGS.find(o => o.id === p.alt).name)} instead`}</button>` : '';
      if (!id) return `<article class="op"><div>${top}<h3>${esc(p.main?.name || 'Other first moves')}</h3></div><div><p>${esc(p.text)}</p>${add}</div></article>`;
      const ids = [id, ...(['italian', 'ruy', 'scotch'].includes(id) ? ['nf3other'] : [])];
      return opRow(OPENINGS.find(o => o.id === id), plan.order.filter(x => ids.includes(LINES[x].op.id)).map(x => LINES[x]), top, esc(p.text)) + (add ? `<p>${add}</p>` : '');
    }).join('');
  } else $('ops').innerHTML = OPENINGS.filter(o => side(o.side)).map(o => opRow(o, o.lines, `<p class="side">${o.side === 'w' ? 'White' : 'Black'}</p>`)).join('');
  const lk = mineOnly ? plan.leaks.filter(k => k.sure < .02).slice(0, 5) : [];
  $('leaks').innerHTML = lk.length ? `<h3>Where your games leave these lines</h3><p>A different move isn’t always a mistake. These are the ones that come up often and score no better than expected.</p>${lk.map(k => `<div class="ln"><div><strong>You play ${num(k.ply)} ${esc(k.san)}, the trainer teaches ${esc(k.want.join(' or '))}</strong><span>${esc(LINES[k.line].op.name)}. ${k.n} of ${k.total} games, ${Math.round(k.score * 100)}% score</span></div><div><button data-learn="${k.line}" data-at="${k.ply}">Show position</button></div></div>`).join('')}` : '';
  const w = ALL.flatMap(l => Object.entries(prog[l.id]?.weak || {}).filter(([p]) => l.plies[p]).map(([p, c]) => ({ l, p: +p, c }))).sort((a, b) => b.c - a.c).slice(0, 5);
  $('weak').innerHTML = w.length ? `<h3>Moves you miss most</h3>${w.map(x => `<div class="ln"><div><strong>${num(x.p)} ${esc(x.l.plies[x.p].san)}</strong><span>${esc(x.l.op.name)}, ${esc(x.l.name)}</span></div><div><button data-learn="${x.l.id}" data-at="${x.p}">Show position</button></div></div>`).join('')}` : '';
}
function reviewButton() {
  const n = ALL.filter(isDue).length;
  $('review').textContent = n ? `Review ${n} due` : pool().some(l => !prog[l.id]) ? 'Learn a new line' : 'Practise ahead';
}

/* ---------- input ---------- */
const canPlay = () => S.ply < S.line.plies.length && (S.mode === 'learn' || (!S.done && myTurn()));
$('board').addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-sq]'); if (!b || e.button || !canPlay()) return;
  const sq = b.dataset.sq, p = game().get(sq), turn = S.line.plies[S.ply].color;
  if (p?.color !== turn) return;                    // a click on a target is handled on click
  const was = S.sel === sq, w = b.offsetWidth;
  S.sel = sq; S.bad = null; board();
  dragging = { sq, was, x: e.clientX, y: e.clientY, w, id: e.pointerId, img: null };
});
addEventListener('pointermove', e => {
  const d = dragging; if (!d || e.pointerId !== d.id) return;
  if (!d.img) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return; d.img = cell(d.sq)?.querySelector('img'); if (!d.img) return; d.img.className = 'drag'; d.img.style.width = d.img.style.height = d.w + 'px'; }
  d.img.style.left = e.clientX - d.w / 2 + 'px'; d.img.style.top = e.clientY - d.w / 2 + 'px';
});
let ate = false;
addEventListener('pointerup', e => {
  const d = dragging; if (!d || e.pointerId !== d.id) return;
  ate = true; setTimeout(() => ate = false);
  if (d.img) {
    const to = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.sq)?.dataset.sq;
    if (to && to !== d.sq) tryMove(d.sq, to); else { S.sel = null; board(); }
  } else if (d.was) { S.sel = null; board(); }
  dragging = null;
});
addEventListener('pointercancel', () => { if (dragging) { dragging = null; S.sel = null; board(); } });
$('board').addEventListener('click', e => {
  if (ate) return;
  const sq = e.target.closest('[data-sq]')?.dataset.sq; if (!sq || !canPlay()) return;
  const own = game().get(sq)?.color === S.line.plies[S.ply].color;
  if (S.sel && !own) return tryMove(S.sel, sq);
  S.sel = own && S.sel !== sq ? sq : null; board();
});
$('board').addEventListener('keydown', e => {
  const k = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key); if (k < 0) return;
  e.preventDefault(); e.stopPropagation();
  const o = order(), i = o.indexOf(e.target.dataset.sq), j = i + [-1, 1, -8, 8][k];
  if (o[j] && !(k < 2 && (i >> 3) !== (j >> 3))) { e.target.tabIndex = -1; cell(o[j]).tabIndex = 0; cell(o[j]).focus(); }
});
const free = () => S.mode === 'learn' || S.done;
addEventListener('keydown', e => {
  if (!free() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'ArrowRight') step(S.ply + 1); if (e.key === 'ArrowLeft') step(S.ply - 1);
});
$('first').onclick = () => step(0); $('prev').onclick = () => step(S.ply - 1);
$('next').onclick = () => step(S.ply + 1); $('last').onclick = () => step(S.line.plies.length, false);
$('flip').onclick = () => { S.flip = !S.flip; board(); };
$('review').onclick = startReview;
$('tlearn').onclick = () => open(S.line.id, 'learn'); $('tprac').onclick = () => open(S.line.id, 'practice');
$('moves').onclick = e => { const p = e.target.dataset.ply; if (p && free()) step(+p, false); };
$('acts').onclick = e => {
  const a = e.target.dataset.a; if (!a) return;
  if (a === 'hint') hint();
  if (a === 'next') step(S.ply + 1);
  if (a === 'learn') open(S.line.id, 'learn');
  if (a === 'again') { const q = S.queue; if (q && S.done && S.missed.length) q.pop(); open(S.line.id, 'practice', q ? { queue: q } : {}); }
  if (a === 'queue') { const q = S.queue, id = q.shift(); open(id, 'practice', { queue: q }); }
  if (a === 'after') { $('lib').scrollIntoView(); S.queue = null; coach(); }
  if (a === 'another') { const P = pool(), i = P.indexOf(S.line), n = [...P.slice(i + 1), ...P.slice(0, Math.max(i, 0))].find(l => !prog[l.id]) || P[(i + 1) % P.length]; open(n.id, prog[n.id] ? 'practice' : 'learn'); }
};
$('filter').onclick = e => { if ('f' in e.target.dataset) { S.filter = e.target.dataset.f; library(); } };
$('cards').onclick = e => { const id = e.target.closest('[data-op]')?.dataset.op; if (id) { const l = firstOf(id); open(l, isDue(LINES[l]) ? 'practice' : 'learn'); $('stage').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }); } };
$('lib').addEventListener('click', e => {
  const d = e.target.dataset;
  if (d.add) { const x = prefs().extra; prefs({ extra: x.includes(d.add) ? x.filter(i => i !== d.add) : [...x, d.add] }); return rebuild(player); }
  if ('all' in d) { showAll = !showAll; return library(); }
  if (d.learn) open(d.learn, 'learn', { ply: +d.at || 0, scroll: 1 });
  if (d.prac) open(d.prac, 'practice', { scroll: 1 });
});

/* ---------- start; a new version of the page keeps your place ---------- */
function start(d) {
  const url = new URLSearchParams(location.search);
  usePlayer(window.claude ? null : savedPlayer());
  const first = LINES[url.get('line')] || LINES[d?.line] || pool().find(l => !prog[l.id]) || pool()[0];
  const at = url.has('line') ? +url.get('at') || 0 : d?.mode === 'learn' ? d.ply : 0;
  open(first.id, d?.mode === 'practice' ? 'practice' : 'learn', { ply: Math.max(0, Math.min(at, first.plies.length)) });
  if (d?.filter) S.filter = d.filter;
  library(); reviewButton(); connect();
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ line: S.line.id, mode: S.mode, ply: S.ply, filter: S.filter }));
hot?.ready ? hot.ready(start) : start(hot?.data);
