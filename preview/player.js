// Reads a player's public games from chess.com or lichess and works out what to teach them.
// Everything runs in the visitor's browser. Nothing is sent anywhere except the game requests.
import { Chess } from './chess.js';
import { ALL, OPENINGS } from './lines.js';

const PLIES = 20;            // how much of each game is kept
const KEEP = 6000;           // most games kept in the browser
export const SITES = { chesscom: 'Chess.com', lichess: 'Lichess' };
export const TIMES = { long: '5 minutes and longer', bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid and classical', all: 'All time controls' };
const TIME_TEXT = { long: 'games of 5 minutes or longer', bullet: 'bullet games', blitz: 'blitz games', rapid: 'rapid and classical games', all: 'games' };
export const timeText = f => TIME_TEXT[f];
export const inTime = (g, f) => f === 'all' || (f === 'long' ? g.s >= 300 : g.c === f);

const sleep = ms => new Promise(r => setTimeout(r, ms));
export class PlayerError extends Error {}

/* ---------- reading games. A kept game: t time, w played white, r result, a own rating, b opponent rating, c class, s base seconds, m moves ---------- */
async function get(url, opt) {
  for (let i = 0; ; i++) {
    let res = null;
    try { res = await fetch(url, opt); } catch (e) { if (opt?.signal?.aborted) throw e; }
    if (res?.ok) return res;
    if (res?.status === 404 || res?.status === 410) throw new PlayerError('missing');
    if (i >= 2) throw new PlayerError(res?.status === 429 ? 'busy' : 'network');
    await sleep(res?.status === 429 ? 20000 : 1500 * (i + 1));
  }
}
export function pgnMoves(pgn) {
  return pgn.slice(pgn.lastIndexOf(']\n') + 1).replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ')
    .trim().split(/\s+/).filter(x => !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(x)).slice(0, PLIES).map(x => x.replace(/[?!]+$/, ''));
}
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
export function fromChesscom(g, user) {
  if (g.rules !== 'chess' || g.time_class === 'daily' || !g.pgn || /\[SetUp "1"\]/.test(g.pgn)) return null;
  const w = g.white.username.toLowerCase() === user, me = w ? g.white : g.black, op = w ? g.black : g.white;
  const m = pgnMoves(g.pgn);
  if (m.length < 4) return null;
  return { t: g.end_time * 1000, w: +w, r: me.result === 'win' ? 1 : DRAWS.has(me.result) ? .5 : 0, a: me.rating, b: op.rating, c: g.time_class, s: parseInt(g.time_control) || 0, m: m.join(' ') };
}
export function fromLichess(g, user) {
  if (g.variant !== 'standard' || !g.moves || !g.players?.white?.user || !g.players?.black?.user) return null;
  const w = g.players.white.user.id === user, me = w ? g.players.white : g.players.black, op = w ? g.players.black : g.players.white;
  const m = g.moves.split(' ').slice(0, PLIES);
  if (m.length < 4 || !me.rating || !op.rating) return null;
  const c = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'rapid' }[g.speed];
  return c ? { t: g.createdAt, w: +w, r: !g.winner ? .5 : (g.winner === 'white') === w ? 1 : 0, a: me.rating, b: op.rating, c, s: g.clock?.initial || 0, m: m.join(' ') } : null;
}
export async function loadPlayer(site, name, tell = () => {}, signal) {
  const user = name.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(user)) throw new PlayerError('name');
  const games = [];
  const yearAgo = new Date(); yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  if (site === 'chesscom') {
    const { archives } = await (await get(`https://api.chess.com/pub/player/${user}/games/archives`, { signal })).json();
    const from = yearAgo.getFullYear() * 12 + yearAgo.getMonth();
    const months = archives.filter(u => { const [y, m] = u.split('/').slice(-2); return y * 12 + +m - 1 >= from; }).reverse();
    for (let i = 0; i < months.length && games.length < KEEP; i++) {      // one request at a time, as the site asks
      tell(i / months.length, games.length);
      const { games: list } = await (await get(months[i], { signal })).json();
      for (const g of list.reverse()) { const x = fromChesscom(g, user); if (x && x.t >= +yearAgo) games.push(x); }
    }
  } else {
    const max = 1000;
    const res = await get(`https://lichess.org/api/games/user/${user}?since=${+yearAgo}&max=${max}&perfType=ultraBullet,bullet,blitz,rapid,classical`, { headers: { Accept: 'application/x-ndjson' }, signal });
    const read = res.body.getReader(), dec = new TextDecoder();
    let buf = '', seen = 0;
    for (;;) {
      const { done, value } = await read.read();
      buf += done ? '\n' : dec.decode(value, { stream: true });
      const rows = buf.split('\n'); buf = rows.pop();
      for (const row of rows) if (row.trim()) { seen++; const x = fromLichess(JSON.parse(row), user); if (x) games.push(x); }
      tell(Math.min(1, seen / max), games.length);
      if (done) break;
    }
  }
  return { v: 1, site, user, name: name.trim(), at: Date.now(), games: games.sort((x, y) => y.t - x.t).slice(0, KEEP) };
}

/* ---------- keeping the player in this browser ---------- */
const KEY = 'opening-trainer-player';
export function savedPlayer() { try { const p = JSON.parse(localStorage.getItem(KEY)); return p?.v === 1 ? p : null; } catch { return null; } }
export function savePlayer(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); }
  catch { try { localStorage.setItem(KEY, JSON.stringify({ ...p, games: p.games.slice(0, 1500) })); } catch {} }
}
export function forgetPlayer() { try { localStorage.removeItem(KEY); localStorage.removeItem(PREFS); } catch {} }
const PREFS = 'opening-trainer-player-prefs';
export function prefs(change) {
  let p = { time: 'long', extra: [] };
  try { p = { ...p, ...JSON.parse(localStorage.getItem(PREFS)) }; } catch {}
  if (!(p.time in TIMES)) p.time = 'long';
  if (change) { p = { ...p, ...change }; try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch {} }
  return p;
}

/* ---------- naming openings from the moves ---------- */
// Each entry: [key, name, id in openings.js or null when there are no lines yet]
const F = (key, name, lib = null) => ({ key, name, lib });
const NONE = F('?', 'Early move choice');
function whiteFamily(m) {
  const [w1, b1, w2, b2, w3] = m, ws = m.filter((_, i) => i % 2 === 0).slice(0, 5);
  if (w1 === 'e4') {
    if (b1 === 'e5') {
      if (w2 === 'Nc3') return ['e5', F('vienna', 'Vienna Game', 'vienna')];
      if (w2 === 'f4') return ['e5', F('kg', 'King’s Gambit')];
      if (w2 === 'Bc4') return ['e5', F('bishop', 'Bishop’s Opening')];
      if (w2 === 'd4') return ['e5', F('centre', 'Centre Game')];
      if (w2 === 'Qh5' || w2 === 'Qf3') return ['e5', F('queen', 'Early queen attack')];
      if (w2 === 'Nf3') {
        if (b2 !== 'Nc6') return ['e5', NONE];
        return ['e5', { Bc4: F('italian', 'Italian Game', 'italian'), Bb5: F('ruy', 'Ruy Lopez', 'ruy'), d4: F('scotch', 'Scotch Game', 'scotch'), Nc3: F('knights', 'Three or Four Knights'), c3: F('ponziani', 'Ponziani Opening') }[w3] || F('nf3', 'Other lines after 2.Nf3')];
      }
      return ['e5', F('e5other', 'Other second moves')];
    }
    if (b1 === 'c5') return ['c5', { c3: F('alapin', 'Alapin Sicilian', 'alapin'), Nf3: ws.includes('d4') ? F('opensic', 'Open Sicilian', 'opensic') : F('nf3sic', 'Sicilian with 2.Nf3, no early d4'), Nc3: F('closed', 'Closed Sicilian'), Bc4: F('bowdler', 'Sicilian with 2.Bc4'), d4: F('morra', 'Smith-Morra Gambit') }[w2] || F('sicother', 'Other lines against the Sicilian')];
    if (b1 === 'e6') return ['e6', w2 === 'd4' && b2 === 'd5' ? ({ e5: F('french', 'French Advance', 'french'), exd5: F('frex', 'French Exchange'), Nc3: F('frnc3', 'French with 3.Nc3'), Nd2: F('frnd2', 'French Tarrasch') }[w3] || F('frother', 'Other lines against the French')) : F('fr-' + w2, `French with 2.${w2}`)];
    return ['other', F('otherw', 'Lines against other replies', 'otherw')];
  }
  if (w1 === 'd4') {
    const c = ws.indexOf('c4'), b = ws.indexOf('Bf4');
    if (b > 0 && (c < 0 || b < c)) return ['d4', ws[1] === 'Nc3' ? F('jobava', 'Jobava London') : F('london', 'London System', 'london')];
    if (c > 0) return ['d4', F('qg', 'Queen’s Gambit and c4 lines', 'qg')];
    return ['d4', F('d4other', 'Other queen’s pawn setups')];
  }
  return ['first', F('w-' + w1, { c4: 'English Opening', Nf3: 'Réti, 1.Nf3', b3: 'Larsen, 1.b3', f4: 'Bird, 1.f4', g3: '1.g3', b4: 'Orangutan, 1.b4' }[w1] || '1.' + w1)];
}
function blackFamily(m) {
  const [w1, b1] = m, bs = m.filter((_, i) => i % 2).slice(0, 5);
  if (w1 === 'e4') return ['be4', { e5: F('open', 'Classical 1…e5', 'open'), c5: F('sicb', 'Sicilian', 'sicb'), c6: F('caro', 'Caro-Kann', 'caro'), e6: F('frenchb', 'French', 'frenchb'), d5: F('scandib', 'Scandinavian', 'scandib'), d6: F('pirc', 'Pirc and 1…d6'), g6: F('modern', 'Modern, 1…g6'), Nf6: F('alekhine', 'Alekhine'), Nc6: F('nimzowitsch', 'Nimzowitsch, 1…Nc6'), b6: F('owen', 'Owen, 1…b6') }[b1] || F('b-' + b1, '1…' + b1)];
  if (w1 === 'd4') {
    if (bs[0] === 'f5' || (bs.slice(0, 2).includes('f5') && bs.includes('e6'))) return ['bd4', F('dutch', 'Dutch', 'dutch')];
    const d5 = bs.indexOf('d5'), g6 = bs.indexOf('g6'), c6 = bs.indexOf('c6'), e6 = bs.indexOf('e6');
    if (g6 >= 0 && g6 < 3 && (d5 < 0 || d5 > g6)) return ['bd4', d5 > 0 ? F('grunfeld', 'Grünfeld') : F('kid', 'King’s Indian', 'kid')];
    if (d5 >= 0 && bs.includes('dxc4') && bs.indexOf('dxc4') === d5 + 1) return ['bd4', F('qga', 'Queen’s Gambit Accepted')];
    if (d5 >= 0 && c6 >= 0 && (e6 < 0 || c6 < e6)) return ['bd4', F('slav', 'Slav', 'slav')];
    if (d5 >= 0 && e6 >= 0) return ['bd4', F('qgd', 'Queen’s Gambit Declined', 'qgd')];
    if (d5 >= 0) return ['bd4', F('d5', 'Other …d5 setups')];
    if (bs.indexOf('c5') >= 0 && bs.indexOf('c5') < 3) return ['bd4', F('benoni', 'Benoni and Benko')];
    if (e6 >= 0) return ['bd4', F('nimzo', 'Nimzo and Queen’s Indian')];
    return ['bd4', F('d4b', 'Other defences')];
  }
  return ['bother', F('b-flank', 'Replies to 1.c4, 1.Nf3 and others')];
}
export const family = g => (g.w ? whiteFamily : blackFamily)(g.m.split(' '));
export const expected = g => 1 / (1 + 10 ** ((g.b - g.a) / 400));

/* ---------- positions, shared between games that start alike ---------- */
const cut = fen => fen.split(' ').slice(0, 4).join(' ');
const tree = { fen: new Chess().fen(), next: {} };
tree.key = cut(tree.fen);
function walk(moves) {
  const out = [tree];
  let n = tree;
  for (const san of moves) {
    if (!(san in n.next)) {
      const g = new Chess(n.fen);
      try { const m = g.move(san); const fen = g.fen(); n.next[san] = { fen, key: cut(fen), san: m.san, next: {} }; } catch { n.next[san] = null; }
    }
    if (!(n = n.next[san])) break;
    out.push(n);
  }
  return out;
}
for (const l of ALL) l.keys = l.fens.map(cut);
const LINE_OP = Object.fromEntries(ALL.map(l => [l.id, l.op.id]));

/* ---------- the plan: keep, repair, replace ---------- */
const SLOTS = {
  e5: ['White, against 1…e5', ['vienna', 'italian', 'scotch', 'ruy']], c5: ['White, against the Sicilian', ['alapin', 'opensic']],
  e6: ['White, against the French', ['french']], other: ['White, against other replies', ['otherw']], d4: ['White, after 1.d4', ['london', 'qg']],
  first: ['White, first move', []], be4: ['Black, against 1.e4', ['open', 'caro', 'sicb', 'frenchb', 'scandib']], bd4: ['Black, against 1.d4', ['slav', 'qgd', 'kid', 'dutch']], bother: ['Black, against everything else', []],
};
const DEFAULT = { e5: 'italian', c5: 'alapin', e6: 'french', other: 'otherw', d4: 'london', be4: 'open', bd4: 'qgd' };
const SWAP = { e5: { italian: 'scotch' }, c5: { alapin: 'opensic' }, d4: { london: 'qg' } };
const FIT = { bd4: { caro: 'slav', scandib: 'slav', frenchb: 'qgd', open: 'qgd', sicb: 'kid' }, be4: { slav: 'caro', qgd: 'frenchb', kid: 'sicb', dutch: 'frenchb' } };
const opName = id => OPENINGS.find(o => o.id === id).name;
const stat = list => {
  const n = list.length, score = n ? list.reduce((s, g) => s + g.r, 0) / n : 0, exp = n ? list.reduce((s, g) => s + expected(g), 0) / n : 0;
  return { n, score, exp, diff: score - exp, sure: (score - exp) * n / (n + 30) };       // small samples are pulled towards zero
};
export { stat };
const group = (list, f) => { const o = {}; for (const x of list) (o[f(x)] ??= []).push(x); return o; };
export const pct = x => Math.round(x * 100) + '%';
export const points = d => { const p = Math.round(d * 100); return p === 0 ? 'level with what the ratings predict' : `${Math.abs(p)} ${Math.abs(p) === 1 ? 'point' : 'points'} ${p > 0 ? 'above' : 'below'} what the ratings predict`; };

export function analyse(player, time = 'long', extra = []) {
  const games = player.games.filter(g => inTime(g, time)).map(g => { const [slot, fam] = family(g); return { ...g, slot, fam }; });
  const slots = {};
  for (const [key, list] of Object.entries(group(games, g => g.slot))) {
    const known = list.filter(g => g.fam !== NONE);
    slots[key] = { key, title: SLOTS[key][0], ...stat(list), fams: Object.values(group(known, g => g.fam.key)).map(l => ({ ...l[0].fam, ...stat(l) })).sort((a, b) => b.n - a.n) };
  }
  const white = games.filter(g => g.w), black = games.filter(g => !g.w);
  const e4 = white.filter(g => g.m.startsWith('e4 ')).length, d4 = white.filter(g => g.m.startsWith('d4 ')).length, rest = white.length - e4 - d4;
  const use = [];
  const big = n => n >= 10 && n >= white.length * .25;
  if (white.length < 10 || e4 >= Math.max(d4, rest) || big(e4)) use.push('e5', 'c5', 'e6', 'other');
  if (white.length >= 10 && (d4 > Math.max(e4, rest) || big(d4))) use.push('d4');
  if (white.length >= 10 && (rest > Math.max(e4, d4) || big(rest))) use.push('first');
  use.push('be4', 'bd4');
  if ((slots.bother?.n || 0) >= 10) use.push('bother');

  const plan = {};
  const decide = key => {
    const s = slots[key] || { key, title: SLOTS[key][0], n: 0, fams: [], diff: 0, sure: 0 }, offer = SLOTS[key][1], main = s.fams[0];
    const p = { slot: key, title: s.title, n: s.n, main, op: null, verdict: '', text: '' };
    const partner = plan[key === 'bd4' ? 'be4' : 'bd4']?.op, fit = FIT[key]?.[partner];
    const fresh = not => [fit, SWAP[key]?.[not], DEFAULT[key], ...offer].find(x => x && x !== not);
    if (key === 'first' || key === 'bother') return Object.assign(p, { verdict: 'none', text: `${s.n} games${main && key === 'first' ? `, mostly ${main.name}` : ''}, ${pct(s.score)}, ${points(s.diff)}. There are no lines for ${key === 'first' ? 'this first move' : 'these openings'} here yet.`, alt: key === 'first' && !use.includes('d4') ? 'london' : null });
    if (key === 'other') return Object.assign(p, { op: 'otherw', verdict: s.n < 10 ? 'start' : s.sure <= -.015 ? 'repair' : 'keep', text: s.n < 10 ? `Only ${s.n} games here, so treat these lines as a starting point.` : `You score ${pct(s.score)} in ${s.n} games, ${points(s.diff)}.` });
    if (s.n < 10 || !main) {
      const op = main?.lib || fresh();
      return Object.assign(p, { op, verdict: 'start', text: `Only ${s.n} ${s.n === 1 ? 'game' : 'games'} here, too few to judge. The ${opName(op)} is a sound place to start.` });
    }
    const facts = `${main.name}, your main choice: ${pct(main.score)} in ${main.n} games, ${points(main.diff)}.`, thin = main.n < 50 ? ' That is a small sample, so take it as a hint.' : '';
    const better = s.fams.find(f => f !== main && f.lib && f.n >= 10 && f.sure > main.sure + .02 && f.sure > -.015);
    const bad = main.sure <= (main.lib ? -.04 : -.03);
    if (bad && (better || fresh(main.lib))) {
      const op = better?.lib || fresh(main.lib);
      if (op !== main.lib) return Object.assign(p, { op, verdict: 'replace', text: `${facts} ${better ? `You already do better with the ${better.name}: ${pct(better.score)} in ${better.n} games.` : fit === op && partner ? `The ${opName(op)} is worth trying because it leads to positions like your ${opName(partner)}.` : `The ${opName(op)} is worth trying instead. That is a suggestion, not something your games prove.`}${thin}` });
    }
    if (!main.lib) return Object.assign(p, { verdict: 'none', alt: fresh(), text: `${facts} ${bad ? 'It is worth a closer look, but' : 'Keep it.'} ${bad ? 'there' : 'There'} are no lines for it here yet.${thin}` });
    return Object.assign(p, { op: main.lib, verdict: main.sure <= -.015 ? 'repair' : 'keep', text: `${facts}${thin}` });
  };
  // the stronger black side is settled first, so the other can be matched to it
  const order = (slots.be4?.sure ?? 0) >= (slots.bd4?.sure ?? 0) || !slots.bd4 ? ['be4', 'bd4'] : ['bd4', 'be4'];
  for (const k of [...order, ...use.filter(k => !order.includes(k))]) plan[k] = decide(k);
  const list = use.map(k => plan[k]);
  for (const p of list) if (p.alt) p.added = extra.includes(p.alt);
  const set = [...new Set(list.map(p => p.op || (p.added && p.alt)).filter(Boolean))];
  if (['italian', 'ruy', 'scotch'].includes(plan.e5?.op)) set.splice(set.indexOf(plan.e5.op) + 1, 0, 'nf3other');

  /* where the games leave the lines that are being kept or repaired */
  const kept = new Set(list.filter(p => p.op && p.verdict !== 'replace').map(p => p.op));
  if (set.includes('nf3other') && kept.has(plan.e5.op)) kept.add('nf3other');
  const book = { w: {}, b: {} };
  for (const l of ALL) if (kept.has(l.op.id)) l.plies.forEach((m, i) => { if (m.color === l.op.side) (book[l.op.side][l.keys[i]] ??= []).push({ line: l, ply: i, san: m.san }); });
  const inSet = ALL.filter(l => set.includes(l.op.id)), ends = { w: {}, b: {} };
  for (const l of inSet) l.keys.forEach((k, i) => { if (i > 1) (ends[l.op.side][k] ??= []).push(l.id); });
  const seen = {}, reached = {};
  for (const g of games) {
    const side = g.w ? 'w' : 'b', path = walk(g.m.split(' '));
    let deep = null;
    path.forEach(n => { if (ends[side][n.key]) deep = ends[side][n.key]; });
    for (const id of deep || []) reached[id] = (reached[id] || 0) + 1;
    for (let i = side === 'w' ? 0 : 1; i < path.length - 1; i += 2) {
      const opts = book[side][path[i].key];
      if (!opts) continue;
      const x = seen[side + path[i].key] ??= { side, opts, fen: path[i].fen, ply: i, total: 0, by: {} };
      x.total++;
      const san = path[i + 1].san;
      if (!opts.some(o => o.san === san)) { (x.by[san] ??= []).push(g); break; }
    }
  }
  const leaks = [];
  for (const x of Object.values(seen)) for (const [san, l] of Object.entries(x.by)) {
    if (l.length < 4 || l.length < x.total * .25 || x.ply < 2) continue;
    const { line, ply } = x.opts[0];
    leaks.push({ san, want: [...new Set(x.opts.map(o => o.san))], line: line.id, ply, fen: x.fen, total: x.total, ...stat(l) });
  }
  leaks.sort((a, b) => b.n * (.1 - b.sure) - a.n * (.1 - a.sure));
  const rank = { replace: 0, repair: 1, start: 2, keep: 3 }, vOf = id => list.find(p => p.op === id)?.verdict || (id === 'nf3other' ? plan.e5.verdict : 'start');
  const extraOf = {};
  for (const k of leaks) extraOf[k.line] = (extraOf[k.line] || 0) + k.n;
  const isNew = id => vOf(LINE_OP[id]) === 'replace' || vOf(LINE_OP[id]) === 'start';
  const weight = id => isNew(id) ? 0 : (reached[id] || 0) + 3 * (extraOf[id] || 0);
  const ids = inSet.map(l => l.id).sort((a, b) => weight(b) - weight(a));
  const ops = [...set].sort((a, b) => rank[vOf(a)] - rank[vOf(b)]);
  return { games, white: stat(white), black: stat(black), all: stat(games), slots, plan: list, set, ops, order: ids, leaks: leaks.slice(0, 12), reached };
}
