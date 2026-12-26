import { Chess } from './chess.js';
import { LINES } from './lines.js';
import { analyse, savedPlayer, settle, stat, pct, gameUrl, timeText, inPeriod, classOf, TIMES, MAINS } from './player.js';
import { mountSetup, playerBar, wantsChange } from './setup.js';
import { compareFormats, insights, repeated, moves, isClear } from './insights.js';
import { Engine } from './engine.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CLASS = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid and classical' };
const sign = d => { const p = Math.round(d * 100); return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p); };
const num = i => `${(i >> 1) + 1}${i % 2 ? '…' : '.'}`;
let player = null, series = [], changing = wantsChange();

function show(p) {
  player = p;
  $('data').hidden = !p;
  $('who').textContent = p ? `${p.name}’s chess data` : 'Player data';
  if (!p || changing) return mountSetup($('setup'), q => { changing = false; show(q); }, p);
  const f = settle(p), a = analyse(p, f), period = inPeriod(p, f);
  playerBar($('setup'), p, a.games.length, { page: ['index.html', 'Open your trainer'], change: show });
  const vs = s => s.n ? `${sign(s.diff)} against ${pct(s.exp)} expected` : 'No games';
  $('tiles').innerHTML = [['Games', a.games.length.toLocaleString(), timeText(f)], ['Score', a.all.n ? pct(a.all.score) : '–', vs(a.all)], ['As White', a.white.n ? pct(a.white.score) : '–', vs(a.white)], ['As Black', a.black.n ? pct(a.black.score) : '–', vs(a.black)]]
    .map(([t, b, s]) => `<div><span>${t}</span><b>${b}</b><span>${esc(s)}</span></div>`).join('');

  $('classes').innerHTML = Object.keys(TIMES).map(c => {
    const l = period.filter(g => classOf(g) === c), s = stat(l), k = l.filter(g => g.k), t = k.filter(g => g.k[0] !== null && g.k[1] !== null), on = MAINS[f.main].of.includes(c);
    if (!s.n) return '';
    const habit = k.length < 25 ? 'Too few games to judge clock habits.' : `Well behind on time at move 20 in ${pct(t.filter(g => g.k[0] < g.k[1] - .1).length / (t.length || 1))} of games that get there. In time trouble in ${pct(k.filter(g => g.k[2] < .1).length / k.length)}.`;
    return `<article${on ? ' class="on"' : ''}><h3>${TIMES[c]}</h3><p class="s">${on ? 'Training for this' : 'For comparison'}</p><dl><div><dt>Rating</dt><dd>${l[0].a}</dd></div><div><dt>Games</dt><dd>${s.n.toLocaleString()}</dd></div><div><dt>Score</dt><dd>${pct(s.score)}</dd></div><div><dt>Against expected</dt><dd>${sign(s.diff)}</dd></div></dl><p class="s">${habit}</p></article>`;
  }).join('');
  $('expl').textContent = `Score counts a draw as half. The bar shows points above or below what the two ratings predict, for ${timeText(f)}. Where it says so, thin openings borrow games from the closest format, which count for less. Paler bars have under 50 games, so read those as hints.`;
  const side = (title, keys) => `<div><h3>${title}</h3>${keys.map(k => a.slots[k]).filter(Boolean).map(s => {
    const big = s.fams.filter(x => x.n >= 5), small = s.fams.filter(x => x.n < 5).reduce((n, x) => n + x.n, 0);
    return `<h4>${esc(s.title.replace(/^(White|Black), /, '').replace(/^./, c => c.toUpperCase()))}</h4>${big.map(x => bar(x.name, x)).join('')}${small ? `<p class="s">${small} more ${small === 1 ? 'game' : 'games'} in rarer choices.</p>` : ''}`;
  }).join('') || '<p>No games in this format.</p>'}</div>`;
  $('opens').innerHTML = side('White', ['e5', 'c5', 'e6', 'other', 'd4', 'first']) + side('Black', ['be4', 'bd4', 'bother']);

  look(a, f);
  $('leakp').textContent = a.leaks.length ? 'Positions that come up often, where the move played is not the one the trainer teaches. Red is the move played, yellow is the taught move. A different move isn’t always a mistake, so check the score.' : 'Nothing stands out. Either the games follow the lines, or there are too few games here to tell.';
  spots();
  rating(period);
  $('across').innerHTML = across(period, f);
}
const READ = {
  weak: ['Weak in fast and slow games', 'Most likely the opening itself, or how well you know it. Study this first.'],
  fast: ['Weaker in fast games only', 'Most likely speed or habit. Drill the lines until the moves come quickly, and keep the opening.'],
  slow: ['Weaker in slow games only', 'Most likely opponents have time to find the right reply. Check the line itself.'],
  good: ['Strong in fast and slow games', 'This one works for you. Keep playing it.'],
};
function across(period, f) {
  const { rows, tested } = compareFormats(period);
  if (!tested) return '<p>No opening has 25 games in both fast and slow formats yet. Try a longer period.</p>';
  const text = Object.keys(READ).map(k => { const l = rows.filter(r => r.kind === k); return l.length ? `<article><h3>${READ[k][0]}</h3><p>${READ[k][1]}</p>${l.map(pair).join('')}</article>` : ''; }).join('');
  const rest = rows.filter(r => !r.kind);
  return text + (rest.length ? `<article class="rest"><h3>No clear pattern</h3><p>With this many games, chance alone could give these results.</p><div>${rest.map(pair).join('')}</div></article>` : '');
}
const pair = r => `<div class="pair"><h4>${esc(r.name)}, as ${r.w ? 'White' : 'Black'}</h4>${bar('Fast', r.fast)}${bar('Slow', r.slow)}</div>`;
let now = null;                                   // what is on screen, for the engine check
const games = l => l.filter(g => /^\w+$/.test(g.i || '')).slice(0, 3).map((g, i) => `<a href="${gameUrl(player.site, g)}" target="_blank" rel="noopener">game ${i + 1}</a>`).join(', ');
const see = l => { const t = games(l); return t ? `<p class="s">See ${t}.</p>` : ''; };
const study = (line, ply) => `<a class="btn" href="index.html?line=${line}&at=${ply}">Study this position</a>`;
function verdict(k) {
  const v = checked.get(k.fen + k.san); if (!v) return '';
  return `<p class="v ${v.drop >= 7 ? 'badv' : ''}">Engine: ${v.drop >= 7 ? `${loses(v)}. Best was ${esc(v.best)}` : v.drop >= 4 ? 'slightly worse than the best move' : 'a fine move, just a different one'}.</p>`;
}
function spots() {
  $('spots').innerHTML = now.a.leaks.slice(0, 8).map(k => `<div class="spot">${mini(k)}<p><strong>${num(k.ply)} ${esc(k.san)}</strong> in ${k.n} of ${k.total} games. The trainer teaches <strong>${esc(k.want.join(' or '))}</strong>.</p><p class="s">${esc(LINES[k.line].op.name)}. ${pct(k.score)} score, ${sign(k.diff)} against expected.${k.lent ? ` ${k.lent} of these games are from other formats.` : ''}</p>${verdict(k)}${study(k.line, k.ply)}</div>`).join('');
}
function look(a, f) {
  const x = insights(a.games, a);
  now = { a, x };
  halt();
  const ready = !x.old;
  for (const id of ['traps', 'more']) $(id).hidden = !ready;
  $('errors').hidden = !a.games.length;
  $('found').innerHTML = ''; $('cstate').textContent = '';
  if (!ready) {
    $('tasks').innerHTML = '<p>These games were read before this part existed. Read them again to see what to work on.</p><button id="reread" class="sun">Read latest games</button>';
    $('reread').onclick = () => $('again').click();
    return;
  }
  $('tasks').innerHTML = x.todo.length ? x.todo.map(t => `<article><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>${t.act ? `<a class="btn" href="${t.act.href}"${t.act.out ? ' target="_blank" rel="noopener"' : ''}>${esc(t.act.text)}</a>` : ''}</article>`).join('') : `<p>Nothing stands out from ${a.games.length} games. Try a longer period, or run the engine check below.</p>`;
  $('trapp').textContent = x.traps.length ? `You lose ${x.quick} of ${a.games.length} games within 20 moves. These starts lead to it far more often than that.` : `You lose ${x.quick} of ${a.games.length} games within 20 moves. No single opening position explains them.`;
  $('traplist').innerHTML = x.traps.map(t => `<div class="spot">${mini({ fen: t.fen, san: '', want: [''], ply: t.ms.length, flip: !t.w })}<p><strong>${esc(moves(t.ms))}</strong></p><p>${t.hits.length} of ${t.all} games lost within 20 moves.</p>${see(t.hits)}${t.line ? study(t.line, t.ply) : ''}</div>`).join('');
  const block = (title, rows, note) => { const l = rows.filter(r => r.n >= 10); return l.length ? `<div><h3>${title}</h3>${l.map(r => bar(r.name, r, !isClear(r))).join('')}<p class="s">${note}</p></div>` : ''; };
  const late = x.length[3], behind = x.clock[0], low = x.low, clear = r => isClear(r) && r.z < 0;
  const ends = x.lost >= 10 ? `Losses end by ${x.ends.map(e => `${e.name.toLowerCase()} ${pct(e.lost / x.lost)}`).join(', ')}.` : '';
  $('pairs').innerHTML = block('How long the game lasts', x.length, `${clear(late) ? 'Long games cost you points, so endgame practice should pay off.' : clear(x.length[0]) ? 'Short games cost you points, so the opening is the place to work.' : 'Game length makes no clear difference.'} ${ends}`)
    + block('The clock at move 20', x.clock, `${clear(behind) ? 'Falling behind on time goes with losing. Try to keep half your time for after move 20.' : 'No clear cost from falling behind.'} Well behind means by a tenth of the starting time or more.`)
    + block('Time trouble', [low], clear(low) ? `It happens in ${pct(low.n / a.games.length)} of your games. Decide faster in positions you know.` : 'You handle it about as well as the rest of your games.')
    + block('Within a session', x.session, x.session.some(clear) ? 'A break at the weak point is worth trying.' : 'No sign that losing streaks or long sessions hurt you.') || '<p>Too few games to say.</p>';
}

/* ---------- the engine check, on request ---------- */
const checked = new Map();                        // position and move, to what the engine thinks of it
let run = null;
const loses = v => v.mate ? 'allows a forced mate' : v.cp >= 150 ? `gives away about ${Math.round(v.cp / 100)} pawns` : 'gives away about a pawn';
const chance = cp => 100 / (1 + Math.exp(-.00368208 * cp));
function halt() { if (run) { run.stop = true; run.engine.end(); run = null; } $('check').hidden = false; $('halt').hidden = $('cbar').hidden = true; }
$('halt').onclick = () => { halt(); results(true); };
$('check').onclick = async () => {
  const list = repeated(now.a.games, 200), me = run = { stop: false, engine: new Engine() };
  $('check').hidden = true; $('halt').hidden = $('cbar').hidden = false; $('cbar').value = 0; $('cstate').textContent = 'Loading the engine.';
  try {
    const evals = new Map(), ask = async (fen, ms) => { const k = fen + ms; if (!evals.has(k)) evals.set(k, await me.engine.eval(fen, ms)); return evals.get(k); };
    const judge = async (x, ms) => {
      const a = await ask(x.fen, ms), b = await ask(x.after, ms), drop = chance(a.cp) - chance(-b.cp);
      let best = ''; try { best = new Chess(x.fen).move({ from: a.move.slice(0, 2), to: a.move.slice(2, 4), promotion: a.move[4] || 'q' }).san; } catch {}
      return { drop: best === x.san ? 0 : drop, cp: a.cp + b.cp, best, mate: b.mate > 0 };
    };
    for (let i = 0; i < list.length; i++) {
      if (me.stop) return;
      const x = list[i], key = x.fen + x.san;
      if (!checked.has(key)) { let v = await judge(x, 100); if (v.drop >= 5 && !me.stop) v = await judge(x, 700); if (me.stop) return; checked.set(key, v); }
      $('cbar').value = (i + 1) / list.length; $('cstate').textContent = `Checked ${i + 1} of ${list.length} positions.`;
    }
    halt(); results(false);
  } catch { if (me.stop) return; halt(); $('cstate').textContent = 'The engine could not start in this browser.'; }
};
function results(part) {
  const all = repeated(now.a.games, 200).filter(x => checked.has(x.fen + x.san)), bad = all.map(x => ({ ...x, v: checked.get(x.fen + x.san) })).filter(x => x.v.drop >= 7 && x.v.best).sort((a, b) => b.v.drop * b.list.length - a.v.drop * a.list.length);
  $('cstate').textContent = `${bad.length ? `Found ${bad.length} real ${bad.length === 1 ? 'mistake' : 'mistakes'}` : 'Found no real mistakes'} in ${all.length} repeated moves${part ? ', stopped early' : ''}.${bad.length > 8 ? ' Here are the 8 that cost most.' : ''}`;
  $('found').innerHTML = bad.slice(0, 8).map(x => {
    const s = stat(x.list), from = Object.values(LINES).find(l => l.op.side === (x.w ? 'w' : 'b') && l.fens[x.ply] === x.fen && l.plies[x.ply]);
    return `<div class="spot">${mini({ fen: x.fen, san: x.san, want: [x.v.best], ply: x.ply })}<p><strong>${num(x.ply)} ${esc(x.san)}</strong> ${loses(x.v)}. Better: <strong>${esc(x.v.best)}</strong>.</p><p class="s">After ${esc(moves(x.ms))}. Played in ${s.n} games, ${pct(s.score)} score${s.diff > .05 ? ', so opponents rarely punish it yet' : ''}.</p>${see(x.list)}${from ? study(from.id, x.ply) : ''}</div>`;
  }).join('');
  spots();
}
function bar(name, s, faint = s.n < 50) {
  const p = Math.round(s.diff * 100), w = Math.min(Math.abs(p), 30) / 30 * 36;
  return `<div class="row3" title="${esc(name)}: ${pct(s.score)} scored, ${pct(s.exp)} expected, ${s.n} games"><div><strong>${esc(name)}</strong><span>${s.basis || `${s.n} ${s.n === 1 ? 'game' : 'games'}`}, ${pct(s.score)}</span></div><div class="dv">${p ? `<i class="${p > 0 ? 'u' : 'n'}${faint ? ' thin' : ''}" style="width:${w}%"></i>` : ''}<b style="${p >= 0 ? 'left' : 'right'}:calc(50% + ${w}% + 6px)">${sign(s.diff)}</b></div></div>`;
}
function mini(k) {
  const g = new Chess(k.fen), flip = k.flip ?? g.turn() === 'b';
  const at = s => { const x = s.charCodeAt(0) - 97, y = 8 - s[1]; return flip ? [7 - x, 7 - y] : [x, y]; };
  const img = g.board().flat().filter(Boolean).map(p => { const [x, y] = at(p.square); return `<img alt="" src="pieces/${p.color}${p.type.toUpperCase()}.svg" style="left:${x * 12.5}%;top:${y * 12.5}%">`; }).join('');
  const len = san => { try { const m = new Chess(k.fen).move(san), [a, b] = at(m.from), [c, d] = at(m.to); return Math.hypot(c - a, d - b); } catch { return 0; } };
  const arrow = (san, col) => {
    let m; try { m = new Chess(k.fen).move(san); } catch { return ''; }
    const [a, b] = at(m.from), [c, d] = at(m.to), L = Math.hypot(c - a, d - b), u = (c - a) / L, v = (d - b) / L, X = c + .5, Y = d + .5, ex = X - u * .4, ey = Y - v * .4;
    return `<path fill="${col}" stroke="#24121f" stroke-width=".03" d="M${a + .5 - v * .08} ${b + .5 + u * .08}L${ex - v * .08} ${ey + u * .08}L${ex - v * .22} ${ey + u * .22}L${X} ${Y}L${ex + v * .22} ${ey - u * .22}L${ex + v * .08} ${ey - u * .08}L${a + .5 + v * .08} ${b + .5 - u * .08}Z"/>`;
  };
  return `<div class="mini" role="img" aria-label="${k.san ? `Position before ${num(k.ply)} ${esc(k.san)}` : 'Position after these moves'}">${img}<svg viewBox="0 0 8 8">${[[k.san, '#d8382f'], [k.want[0], '#f5b52e']].map(a => ({ a, L: len(a[0]) })).sort((x, y) => y.L - x.L).map(x => arrow(...x.a)).join('')}</svg></div>`;
}

/* ---------- rating chart: the last rating of each week, per format ---------- */
const DAY = 864e5, when = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
let geo = null;
function rating(games) {                           // every format, always: each has its own line
  series = Object.keys(CLASS).map(c => {
    const by = {};
    for (const g of [...games].reverse()) if (g.c === c) by[Math.floor(g.t / DAY / 7)] = { t: g.t, v: g.a };
    return { c, pts: Object.values(by).sort((x, y) => x.t - y.t) };
  }).filter(s => s.pts.length);
  $('key').innerHTML = series.map(s => `<span><i style="background:var(--c-${s.c})"></i>${CLASS[s.c]}, now ${s.pts.at(-1).v}</span>`).join('');
  $('rate').hidden = !series.length;
  const months = {};
  for (const s of series) for (const p of s.pts) { const d = new Date(p.t); (months[d.getFullYear() * 12 + d.getMonth()] ??= {})[s.c] = p.v; }
  $('table').innerHTML = `<table><thead><tr><th>Month</th>${series.map(s => `<th>${s.c[0].toUpperCase() + s.c.slice(1)}</th>`).join('')}</tr></thead><tbody>${Object.keys(months).sort((a, b) => b - a).map(k => `<tr><td>${new Date(Math.floor(k / 12), k % 12).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</td>${series.map(s => `<td>${months[k][s.c] ?? '–'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  draw();
}
function draw() {
  const svg = $('plot'), W = svg.clientWidth, H = 300;
  if (!W || !series.length) return;
  const all = series.flatMap(s => s.pts), t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t), t0 + DAY);
  const lo0 = Math.min(...all.map(p => p.v)), hi0 = Math.max(...all.map(p => p.v)), st = [25, 50, 100, 200, 500].find(s => (hi0 - lo0) / s <= 5) || 500;
  const lo = Math.floor(lo0 / st) * st, hi = Math.max(lo + st, Math.ceil(hi0 / st) * st), L = 44, R = 10, B = 28, T = 8;
  const x = t => L + (t - t0) / (t1 - t0) * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  let h = '';
  for (let v = lo; v <= hi; v += st) h += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 5}" text-anchor="end">${v}</text>`;
  const d = new Date(t0); d.setDate(1); d.setHours(0, 0, 0, 0);
  const every = Math.max(1, Math.ceil((t1 - t0) / DAY / 30 / (W / 80)));
  const long = t1 - t0 > 550 * DAY;
  for (let i = 0; i < 400; i++) { d.setMonth(d.getMonth() + 1); if (+d > t1) break; if (i % every === 0 && x(+d) < W - 34) h += `<text x="${x(+d)}" y="${H - 6}" text-anchor="middle">${d.toLocaleDateString(undefined, long ? { month: 'short', year: '2-digit' } : { month: 'short' })}</text>`; }
  for (const s of series) h += s.pts.length > 1 ? `<path fill="none" stroke="var(--c-${s.c})" stroke-width="2" stroke-linejoin="round" d="M${s.pts.map(p => `${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('L')}"/>` : `<circle r="4" cx="${x(s.pts[0].t)}" cy="${y(s.pts[0].v)}" fill="var(--c-${s.c})"/>`;
  svg.innerHTML = h + '<g id="cross"></g>';
  geo = { x, y, t0, t1, L, R, W, H, B, T };
}
$('plot').addEventListener('pointermove', e => {
  if (!geo) return;
  const px = e.clientX - $('plot').getBoundingClientRect().left, t = geo.t0 + (px - geo.L) / (geo.W - geo.L - geo.R) * (geo.t1 - geo.t0);
  const near = series.map(s => ({ c: s.c, p: s.pts.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a) })).filter(n => Math.abs(n.p.t - t) < Math.max(21 * DAY, (geo.t1 - geo.t0) / 20));
  if (!near.length) return leave();
  const at = near.reduce((a, b) => Math.abs(b.p.t - t) < Math.abs(a.p.t - t) ? b : a).p.t, X = geo.x(at);
  $('cross').innerHTML = `<line x1="${X}" x2="${X}" y1="${geo.T}" y2="${geo.H - geo.B}" stroke="var(--soft)"/>` + near.map(n => `<circle r="5" cx="${geo.x(n.p.t)}" cy="${geo.y(n.p.v)}" fill="var(--c-${n.c})" stroke="var(--bg)" stroke-width="2"/>`).join('');
  const tip = $('tip'); tip.hidden = false;
  tip.innerHTML = `${when(at)}<br>${near.map(n => `${CLASS[n.c]}: <b>${n.p.v}</b>`).join('<br>')}`;
  tip.style.left = Math.max(0, Math.min(X + 12, geo.W - tip.offsetWidth)) + 'px';
  if (X + 12 + tip.offsetWidth > geo.W) tip.style.left = Math.max(0, X - 12 - tip.offsetWidth) + 'px';
});
function leave() { $('tip').hidden = true; const c = $('cross'); if (c) c.innerHTML = ''; }
$('plot').addEventListener('pointerleave', leave);
const ro = new ResizeObserver(draw); ro.observe($('plot'));

show(savedPlayer());
