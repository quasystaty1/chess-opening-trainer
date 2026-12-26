import { Chess } from './chess.js';
import { LINES } from './lines.js';
import { analyse, savedPlayer, prefs, stat, pct, timeText, inPeriod, classOf, chosen, TIMES } from './player.js';
import { mountSetup, playerBar } from './setup.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CLASS = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid and classical' };
const sign = d => { const p = Math.round(d * 100); return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p); };
const num = i => `${(i >> 1) + 1}${i % 2 ? '…' : '.'}`;
let player = null, series = [];

function show(p) {
  player = p;
  $('data').hidden = !p;
  $('who').textContent = p ? `${p.name}’s chess data` : 'Player data';
  if (!p) return mountSetup($('setup'), show);
  const f = prefs(), a = analyse(p, f), period = inPeriod(p, f);
  playerBar($('setup'), p, a.games.length, { page: ['index.html', 'See the set'], change: show });
  const vs = s => s.n ? `${sign(s.diff)} against ${pct(s.exp)} expected` : 'No games';
  $('tiles').innerHTML = [['Games', a.games.length.toLocaleString(), timeText(f)], ['Score', a.all.n ? pct(a.all.score) : '–', vs(a.all)], ['As White', a.white.n ? pct(a.white.score) : '–', vs(a.white)], ['As Black', a.black.n ? pct(a.black.score) : '–', vs(a.black)]]
    .map(([t, b, s]) => `<div><span>${t}</span><b>${b}</b><span>${esc(s)}</span></div>`).join('');

  $('classes').innerHTML = Object.keys(TIMES).map(c => {
    const s = stat(period.filter(g => classOf(g) === c));
    return s.n ? bar(TIMES[c], s) : '';
  }).join('');
  $('expl').textContent = `Score counts a draw as half. The bar shows points above or below what the two ratings predict, for ${timeText(f)}. Paler bars have under 50 games, so read those as hints.`;
  const side = (title, keys) => `<div><h3>${title}</h3>${keys.map(k => a.slots[k]).filter(Boolean).map(s => {
    const big = s.fams.filter(x => x.n >= 5), small = s.fams.filter(x => x.n < 5).reduce((n, x) => n + x.n, 0);
    return `<h4>${esc(s.title.replace(/^(White|Black), /, '').replace(/^./, c => c.toUpperCase()))}</h4>${big.map(x => bar(x.name, x)).join('')}${small ? `<p class="s">${small} more ${small === 1 ? 'game' : 'games'} in rarer choices.</p>` : ''}`;
  }).join('') || '<p>No games in this time control.</p>'}</div>`;
  $('opens').innerHTML = side('White', ['e5', 'c5', 'e6', 'other', 'd4', 'first']) + side('Black', ['be4', 'bd4', 'bother']);

  $('leakp').textContent = a.leaks.length ? 'Positions that come up often, where the move played is not the one the trainer teaches. Red is the move played, yellow is the taught move. A different move isn’t always a mistake, so check the score.' : 'Nothing stands out. Either the games follow the lines, or there are too few games here to tell.';
  $('spots').innerHTML = a.leaks.slice(0, 8).map(k => `<div class="spot">${mini(k)}<p><strong>${num(k.ply)} ${esc(k.san)}</strong> in ${k.n} of ${k.total} games. The trainer teaches <strong>${esc(k.want.join(' or '))}</strong>.</p><p class="s">${esc(LINES[k.line].op.name)}. ${pct(k.score)} score, ${sign(k.diff)} against expected.</p><a class="btn" href="index.html?line=${k.line}&at=${k.ply}">Study this position</a></div>`).join('');
  rating(chosen(p, f));
}
function bar(name, s) {
  const p = Math.round(s.diff * 100), w = Math.min(Math.abs(p), 30) / 30 * 36;
  return `<div class="row3" title="${esc(name)}: ${pct(s.score)} scored, ${pct(s.exp)} expected, ${s.n} games"><div><strong>${esc(name)}</strong><span>${s.n} ${s.n === 1 ? 'game' : 'games'}, ${pct(s.score)}</span></div><div class="dv">${p ? `<i class="${p > 0 ? 'u' : 'n'}${s.n < 50 ? ' thin' : ''}" style="width:${w}%"></i>` : ''}<b style="${p >= 0 ? 'left' : 'right'}:calc(50% + ${w}% + 6px)">${sign(s.diff)}</b></div></div>`;
}
function mini(k) {
  const g = new Chess(k.fen), flip = g.turn() === 'b';
  const at = s => { const x = s.charCodeAt(0) - 97, y = 8 - s[1]; return flip ? [7 - x, 7 - y] : [x, y]; };
  const img = g.board().flat().filter(Boolean).map(p => { const [x, y] = at(p.square); return `<img alt="" src="pieces/${p.color}${p.type.toUpperCase()}.svg" style="left:${x * 12.5}%;top:${y * 12.5}%">`; }).join('');
  const len = san => { try { const m = new Chess(k.fen).move(san), [a, b] = at(m.from), [c, d] = at(m.to); return Math.hypot(c - a, d - b); } catch { return 0; } };
  const arrow = (san, col) => {
    let m; try { m = new Chess(k.fen).move(san); } catch { return ''; }
    const [a, b] = at(m.from), [c, d] = at(m.to), L = Math.hypot(c - a, d - b), u = (c - a) / L, v = (d - b) / L, X = c + .5, Y = d + .5, ex = X - u * .4, ey = Y - v * .4;
    return `<path fill="${col}" stroke="#24121f" stroke-width=".03" d="M${a + .5 - v * .08} ${b + .5 + u * .08}L${ex - v * .08} ${ey + u * .08}L${ex - v * .22} ${ey + u * .22}L${X} ${Y}L${ex + v * .22} ${ey - u * .22}L${ex + v * .08} ${ey - u * .08}L${a + .5 + v * .08} ${b + .5 - u * .08}Z"/>`;
  };
  return `<div class="mini" role="img" aria-label="Position before ${num(k.ply)} ${esc(k.san)}">${img}<svg viewBox="0 0 8 8">${[[k.san, '#d8382f'], [k.want[0], '#f5b52e']].map(a => ({ a, L: len(a[0]) })).sort((x, y) => y.L - x.L).map(x => arrow(...x.a)).join('')}</svg></div>`;
}

/* ---------- rating chart: the last rating of each week, per time control ---------- */
const DAY = 864e5, when = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
let geo = null;
function rating(games) {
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
