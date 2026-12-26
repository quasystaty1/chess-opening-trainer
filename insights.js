// Patterns in a player's games that they can act on. A pattern is only called one when it is unlikely to be chance.
import { ALL, LINES } from './lines.js';
import { stat, walk, family, classOf } from './player.js';

const SD = .48;                                 // how much one game's score varies around what the ratings predict
export function compare(list, base) {           // z: how many standard errors away from the player's usual level
  const s = stat(list);
  return { ...s, z: s.n ? (s.diff - base) * Math.sqrt(s.n) / SD : 0, cost: -(s.diff - base) * s.n, list };
}
const row = (name, list, base) => ({ name, ...compare(list, base) });
const clear = (r, n = 25) => r.n >= n && Math.abs(r.z) >= 2;

export function insights(games, plan) {
  const base = stat(games).diff, old = games.some(g => g.n === undefined);
  if (old) return { old: true };
  const out = { base, todo: [] };

  /* how long the games last */
  const stage = [['Before move 20', 0, 40], ['Moves 20 to 30', 40, 60], ['Moves 30 to 40', 60, 80], ['After move 40', 80, 1e9]];
  out.length = stage.map(([name, a, b]) => row(name, games.filter(g => g.n >= a && g.n < b), base));
  const lost = games.filter(g => g.r === 0), won = games.filter(g => g.r === 1), count = (l, e) => l.filter(g => g.e === e).length;
  out.ends = [['Checkmate', 'm'], ['Resignation', 'r'], ['Time', 't']].map(([name, e]) => ({ name, lost: count(lost, e), won: count(won, e) }));
  out.lost = lost.length; out.won = won.length;

  /* the clock */
  const timed = games.filter(g => g.k && g.k[0] !== null && g.k[1] !== null);
  out.clock = [
    row('Well behind on time at move 20', timed.filter(g => g.k[0] < g.k[1] - .1), base),
    row('About level', timed.filter(g => Math.abs(g.k[0] - g.k[1]) <= .1), base),
    row('Well ahead', timed.filter(g => g.k[0] > g.k[1] + .1), base),
  ];
  const hasClock = games.filter(g => g.k);
  out.low = row('Under a tenth of your time left', hasClock.filter(g => g.k[2] < .1), base);
  out.timed = timed.length;

  /* sessions: games less than 30 minutes apart */
  const sess = { first: [], win: [], loss: [], late: [] };
  let prev = null, k = 0;
  for (const g of [...games].sort((a, b) => a.t - b.t)) {
    if (!prev || g.t - g.d * 1000 - prev.t > 18e5) { k = 1; sess.first.push(g); }
    else { k++; if (prev.r === 1) sess.win.push(g); if (prev.r === 0) sess.loss.push(g); if (k > 5) sess.late.push(g); }
    prev = g;
  }
  out.session = [['First game of a session', sess.first], ['Right after a win', sess.win], ['Right after a loss', sess.loss], ['Sixth game or later', sess.late]].map(([n, l]) => row(n, l, base));

  /* quick losses that start the same way */
  const quick = lost.filter(g => g.n <= 40), rate = quick.length / (games.length || 1), by = {};
  const seen = {};
  for (const g of games) {
    const ms = g.m.split(' ');
    for (let i = 4; i <= Math.min(14, ms.length); i++) (seen[g.w + ms.slice(0, i).join(' ')] ??= { all: 0, w: g.w, ms: ms.slice(0, i), hits: [] }).all++;
  }
  for (const g of quick) { const ms = g.m.split(' '); for (let i = 4; i <= Math.min(14, ms.length); i++) seen[g.w + ms.slice(0, i).join(' ')].hits.push(g); }
  const found = Object.values(seen).filter(x => x.hits.length >= 4).map(x => ({ ...x, z: (x.hits.length - x.all * rate) / Math.sqrt(x.all * rate * (1 - rate)) })).filter(x => x.z >= 2.5)
    .sort((a, b) => b.z - a.z || b.ms.length - a.ms.length);
  out.traps = [];
  for (const x of found) {
    if (out.traps.length === 4) break;
    if (out.traps.some(t => t.w === x.w && t.hits.filter(g => x.hits.includes(g)).length >= Math.min(t.hits.length, x.hits.length) / 2)) continue;
    const path = walk(x.ms), keys = path.map(p => p.key);
    let line = null, ply = 0;
    for (const l of ALL) if (l.op.side === (x.w ? 'w' : 'b')) l.keys.forEach((key, i) => { if (i > ply && keys.includes(key)) { line = l.id; ply = i; } });
    out.traps.push({ ...x, fen: path.at(-1).fen, line, ply, rate });
  }
  out.quick = quick.length; out.rate = rate;

  /* openings that cost the most */
  const fams = Object.values(plan.slots).flatMap(s => s.fams.map(f => ({ ...f, slot: s.key }))).map(f => ({ ...f, z: (f.diff - base) * Math.sqrt(f.w) / SD, cost: -(f.diff - base) * f.w })).filter(f => f.n >= 25 && f.cost > 0 && (f.z <= -1.6 || plan.plan.some(p => p.slot === f.slot && p.verdict === 'replace' && p.main.key === f.key))).sort((a, b) => b.cost - a.cost);

  /* the short list, by points lost, one of each kind */
  const add = (kind, cost, title, text, act) => out.todo.push({ kind, cost, title, text, act });
  const pts = c => Math.max(1, Math.round(c)), late = out.length[3], behind = out.clock[0], after = out.session[2], long = out.session[3];
  const top = LINES[plan.order.find(id => plan.reached[id])] || LINES[plan.order[0]];
  if (clear(late) && late.z < 0) add('long', late.cost, 'Win more of your long games', `Past move 40 you score ${say(late)}. That is about ${pts(late.cost)} points lost compared with your usual level.`, { href: 'https://lichess.org/practice', text: 'Practise endgames on lichess', out: true });
  if (clear(behind) && behind.z < 0 && top) add('clock', behind.cost, 'Play the opening faster', `In ${behind.n} of ${out.timed} games you are well behind on time by move 20. There you score ${gap(behind)}. Knowing your lines saves time early.`, { href: `index.html?line=${top.id}`, text: 'Study the line you meet most' });
  if (fams[0]) { const p = plan.plan.find(p => p.slot === fams[0].slot), l = p && plan.order.find(id => LINES[id].op.id === p.op); add('opening', fams[0].cost, p?.verdict === 'replace' ? `Replace the ${fams[0].name}` : `Repair the ${fams[0].name}`, `You score ${say(fams[0])}.${fams[0].basis ? ` That is ${fams[0].basis}.` : ''} No other opening costs you more points.`, l && { href: `index.html?line=${l}`, text: `Study the ${LINES[l].op.name}` }); }
  const trap = out.traps[0];
  if (trap) add('trap', trap.hits.length * .5, 'Stop one quick loss', `${trap.hits.length} of your ${trap.all} games that start ${moves(trap.ms)} were lost within 20 moves.`, { href: '#traps', text: 'See the position' });
  if (clear(after) && after.z < 0) add('tilt', after.cost, 'Pause after a loss', `In the game right after a loss you score ${say(after)}. A short break costs nothing.`, null);
  else if (clear(long) && long.z < 0) add('tilt', long.cost, 'Play shorter sessions', `From the sixth game on you score ${say(long)}.`, null);
  out.todo.sort((a, b) => b.cost - a.cost); out.todo = out.todo.slice(0, 3);
  return out;
}
const gap = s => `${Math.round(s.score * 100)}%, ${Math.abs(Math.round(s.diff * 100))} points below what the ratings predict`;
const say = s => { const p = Math.round(s.diff * 100); return `${Math.round(s.score * 100)}% in ${s.n} games, ${Math.abs(p)} ${Math.abs(p) === 1 ? 'point' : 'points'} ${p < 0 ? 'below' : 'above'} what the ratings predict`; };
export const moves = ms => ms.map((m, i) => (i % 2 ? '' : `${i / 2 + 1}.`) + m).join(' ');
export const isClear = clear;

/* the early moves a player repeats most, for the engine to check */
export function repeated(games, max = 40) {
  const at = {};
  for (const g of games) {
    const path = walk(g.m.split(' '));
    for (let i = g.w ? 2 : 3; i < Math.min(path.length - 1, 22); i += 2) {
      const x = at[g.w + path[i].key + path[i + 1].san] ??= { w: g.w, ply: i, fen: path[i].fen, after: path[i + 1].fen, san: path[i + 1].san, list: [], ms: path.slice(1, i + 1).map(p => p.san) };
      x.list.push(g);
    }
  }
  return Object.values(at).filter(x => x.list.length >= 4).sort((a, b) => b.list.length - a.list.length).slice(0, max);
}

/* one opening in fast and in slow games, each against the player's usual level there */
const FAST = ['bullet', 'short'], SURE = 2.33;           // about a 1 in 50 chance of a false alarm per opening
export function compareFormats(games) {
  const fast = games.filter(g => FAST.includes(classOf(g))), slow = games.filter(g => !FAST.includes(classOf(g)));
  const bf = stat(fast).diff, bs = stat(slow).diff, by = {};
  for (const [side, list] of [['fast', fast], ['slow', slow]]) for (const g of list) {
    const fam = family(g)[1]; if (fam.key === '?') continue;
    (by[g.w + fam.key] ??= { name: fam.name, w: g.w, fast: [], slow: [] })[side].push(g);
  }
  const rows = Object.values(by).filter(x => x.fast.length >= 25 && x.slow.length >= 25).map(x => {
    const a = compare(x.fast, bf), b = compare(x.slow, bs), da = a.diff - bf, db = b.diff - bs;
    const gap = (da - db) / (SD * Math.sqrt(1 / a.n + 1 / b.n)), both = (da * a.n + db * b.n) / (SD * Math.sqrt(a.n + b.n));
    const kind = gap <= -SURE && da < 0 ? 'fast' : gap >= SURE && db < 0 ? 'slow' : both <= -SURE && da < -.02 && db < -.02 ? 'weak' : both >= SURE && da > .02 && db > .02 ? 'good' : '';
    return { name: x.name, w: x.w, fast: a, slow: b, kind, both };
  }).sort((x, y) => x.both - y.both);
  return { rows, tested: rows.length };
}
