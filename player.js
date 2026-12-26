// Reads a player's public games from chess.com or lichess and works out what to teach them.
// Everything runs in the visitor's browser. Nothing is sent anywhere except the game requests.
import { Chess } from './chess.js';
import { ALL, OPENINGS } from './lines.js';

const PLIES = 24;            // how much of each game is kept
const KEEP = 12000;          // most games kept in the browser
const LICHESS_MAX = 3000;    // lichess sends about 30 games a second, so this is the most we ask for
export const SITES = { chesscom: 'Chess.com', lichess: 'Lichess' };
// The four formats, from fastest to slowest. Each keeps its own numbers.
export const TIMES = { bullet: 'Bullet', short: 'Blitz under 5 min', blitz: 'Blitz, 5 min and up', rapid: 'Rapid and classical' };
const PACE = Object.keys(TIMES);
// What a player can train for. The first formats named are the main ones, and the rest are only for comparison.
export const MAINS = {
  slow: { name: '5-minute blitz and rapid', of: ['blitz', 'rapid'] }, rapid: { name: 'Rapid and classical', of: ['rapid'] }, blitz: { name: '5-minute blitz', of: ['blitz'] },
  short: { name: 'Blitz under 5 minutes', of: ['short'] }, allblitz: { name: 'Blitz of any length', of: ['short', 'blitz'] }, bullet: { name: 'Bullet', of: ['bullet'] },
};
export const PERIODS = { 1: 'Last month', 3: 'Last 3 months', 6: 'Last 6 months', 12: 'Last year', 0: 'All time' };
const TIME_TEXT = { bullet: 'bullet', short: 'short blitz', blitz: '5-minute blitz', rapid: 'rapid' };
const PERIOD_TEXT = { 1: 'from the last month', 3: 'from the last 3 months', 6: 'from the last 6 months', 12: 'from the last year', 0: 'from all time' };
const join = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l.at(-1);
const lower = t => t[0].toLowerCase() + t.slice(1);
export const timeText = f => `${lower(MAINS[f.main].name)} games`;
export const gamesText = f => `games ${PERIOD_TEXT[f.period]}, ${lower(MAINS[f.main].name)}`;
export const classOf = g => g.c === 'blitz' ? (g.s >= 300 ? 'blitz' : 'short') : g.c;
export function since(period) {
  if (!+period) return 0;
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - period); return +d;
}
export const chosen = (p, f) => { const from = since(f.period), of = MAINS[f.main].of; return p.games.filter(g => g.t >= from && of.includes(classOf(g))); };
export const inPeriod = (p, f) => { const from = since(f.period); return p.games.filter(g => g.t >= from); };
// The main format to suggest: slower games when there are enough of them, because openings are easier to learn there.
export function suggestMain(p, period) {
  const n = {}; for (const g of inPeriod(p, { period })) n[classOf(g)] = (n[classOf(g)] || 0) + 1;
  const { bullet = 0, short = 0, blitz = 0, rapid = 0 } = n;
  if (rapid >= 100 && rapid >= blitz) return { main: 'rapid', why: 'you play plenty of rapid, and openings are easiest to learn in slower games' };
  if (blitz + rapid >= 50) return blitz && rapid ? { main: 'slow', why: 'you have enough longer games, and openings are easiest to learn there' } : { main: blitz ? 'blitz' : 'rapid', why: 'you have enough longer games, and openings are easiest to learn there' };
  if (short + blitz >= 30 && short + blitz >= bullet / 4) return { main: blitz ? 'allblitz' : 'short', why: 'it is the slowest format you play often' };
  const top = PACE.reduce((a, b) => (n[b] || 0) > (n[a] || 0) ? b : a);
  return { main: top, why: 'it is what you play most' };
}
// Makes sure a main format is chosen for this player, and keeps it until they change it.
export function settle(p) {
  const f = prefs();
  if (f.main) return f;
  const s = suggestMain(p, f.period);
  return prefs({ main: s.main, why: s.why });
}
// true when the chosen period reaches further back than the games already read
export const needsMore = (p, f) => !p.full && !p.stopped && since(f.period) < p.from;

const sleep = ms => new Promise(r => setTimeout(r, ms));
export class PlayerError extends Error {}

/* ---------- reading games. A kept game: t time, w played white, r result, a own rating, b opponent rating, c class, s base seconds, m moves,
   i game id, n number of half-moves, d seconds the game took, e how it ended (m mate, r resigned, t time, x other),
   k clock as a share of the starting time: [own at move 20, opponent at move 20, own lowest], or 0 ---------- */
export const gameUrl = (site, g) => site === 'lichess' ? `https://lichess.org/${g.i}` : `https://www.chess.com/game/live/${g.i}`;
function clocks(own, opp, base) {
  if (!base || own.length < 10) return 0;
  const f = x => x === undefined ? null : Math.round(x / base * 100) / 100;
  return [f(own[19]), f(opp[19]), f(Math.min(...own))];
}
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
    .trim().split(/\s+/).filter(x => !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(x)).map(x => x.replace(/[?!]+$/, ''));
}
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
export function fromChesscom(g, user) {
  if (g.rules !== 'chess' || g.time_class === 'daily' || !g.pgn || /\[SetUp "1"\]/.test(g.pgn)) return null;
  const w = g.white.username.toLowerCase() === user, me = w ? g.white : g.black, op = w ? g.black : g.white;
  const m = pgnMoves(g.pgn);
  if (m.length < 4) return null;
  const clk = [...g.pgn.matchAll(/%clk (\d+):(\d+):([\d.]+)/g)].map(c => c[1] * 3600 + c[2] * 60 + +c[3]);
  const s = parseInt(g.time_control) || 0, end = me.result === 'win' ? op.result : me.result;
  const at = k => g.pgn.match(new RegExp(`\\[${k} "([^"]+)`))?.[1] || '', from = Date.parse(`${at('UTCDate').replaceAll('.', '-')}T${at('UTCTime')}Z`);
  return { i: g.url.split('/').pop(), n: m.length, d: from ? Math.max(0, Math.round(g.end_time - from / 1000)) : 0, e: { checkmated: 'm', resigned: 'r', timeout: 't' }[end] || 'x', k: clocks(clk.filter((_, i) => i % 2 === +!w), clk.filter((_, i) => i % 2 === +w), s), t: g.end_time * 1000, w: +w, r: me.result === 'win' ? 1 : DRAWS.has(me.result) ? .5 : 0, a: me.rating, b: op.rating, c: g.time_class, s, m: m.slice(0, PLIES).join(' ') };
}
export function fromLichess(g, user) {
  if (g.variant !== 'standard' || !g.moves || !g.players?.white?.user || !g.players?.black?.user) return null;
  const w = g.players.white.user.id === user, me = w ? g.players.white : g.players.black, op = w ? g.players.black : g.players.white;
  const m = g.moves.split(' '), clk = (g.clocks || []).map(x => x / 100);
  if (m.length < 4 || !me.rating || !op.rating) return null;
  const c = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'rapid' }[g.speed];
  return c ? { i: g.id, n: m.length, d: Math.max(0, Math.round((g.lastMoveAt - g.createdAt) / 1000)), e: { mate: 'm', resign: 'r', outoftime: 't' }[g.status] || 'x', k: clocks(clk.filter((_, i) => i % 2 === +!w), clk.filter((_, i) => i % 2 === +w), g.clock?.initial), t: g.lastMoveAt || g.createdAt, w: +w, r: !g.winner ? .5 : (g.winner === 'white') === w ? 1 : 0, a: me.rating, b: op.rating, c, s: g.clock?.initial || 0, m: m.slice(0, PLIES).join(' ') } : null;
}
// Reads games back to `from`. With `have`, reads only what is older than the games already there.
// Stopping early keeps what has been read so far.
export async function loadPlayer(site, name, { from = since(12), have = null, tell = () => {}, signal } = {}) {
  const user = name.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(user)) throw new PlayerError('name');
  const games = have ? [...have.games] : [], end = have ? have.from : Infinity;
  const p = { v: have?.v || 3, site, user, name: have?.name || name.trim(), at: have?.at || Date.now(), from, full: from === 0, stopped: false };
  let reached = have ? have.from : Date.now();
  try {
    if (site === 'chesscom') {
      const { archives } = await (await get(`https://api.chess.com/pub/player/${user}/games/archives`, { signal })).json();
      const months = archives.filter(u => { const [y, m] = u.split('/').slice(-2); return Date.UTC(y, +m, 1) + 864e5 > from && Date.UTC(y, m - 1, 1) - 864e5 < end; }).reverse();
      for (let i = 0; i < months.length; i++) {           // one request at a time, as the site asks
        if (games.length >= KEEP) { p.stopped = true; break; }
        tell(i / months.length, games.length);
        const { games: list } = await (await get(months[i], { signal })).json();
        for (const g of [...list].reverse()) { const x = fromChesscom(g, user); if (x && x.t >= from && x.t < end) games.push(x); }
        const [y, m] = months[i].split('/').slice(-2);
        reached = Math.min(reached, Math.max(from, Date.UTC(y, m - 1, 1)));
      }
    } else {
      const res = await get(`https://lichess.org/api/games/user/${user}?since=${Math.max(from, 1356998400000)}${have ? `&until=${end - 1}` : ''}&max=${LICHESS_MAX}&clocks=true&perfType=ultraBullet,bullet,blitz,rapid,classical`, { headers: { Accept: 'application/x-ndjson' }, signal });
      const read = res.body.getReader(), dec = new TextDecoder();
      let buf = '', seen = 0;
      for (;;) {
        const { done, value } = await read.read();
        buf += done ? '\n' : dec.decode(value, { stream: true });
        const rows = buf.split('\n'); buf = rows.pop();
        for (const row of rows) if (row.trim()) { seen++; const raw = JSON.parse(row), x = fromLichess(raw, user); reached = Math.min(reached, raw.createdAt); if (x) games.push(x); }
        tell(Math.min(1, seen / LICHESS_MAX), games.length);
        if (done) break;
      }
      if (seen >= LICHESS_MAX) p.stopped = true;
    }
  } catch (e) {
    if (!signal?.aborted && !(e instanceof PlayerError && games.length > (have?.games.length || 0))) throw e;
    p.stopped = true;                                      // stopped by the visitor, or the site gave up part way
  }
  if (p.stopped) { p.from = reached; p.full = false; }
  p.games = games.sort((x, y) => y.t - x.t);
  return p;
}

/* ---------- keeping the player in this browser ---------- */
const KEY = 'opening-trainer-player';
export function savedPlayer() { try { const p = JSON.parse(localStorage.getItem(KEY)); if (p?.v === 1) return { ...p, v: 2, from: since(12), full: false, stopped: false }; return p?.v >= 2 ? p : null; } catch { return null; } }
export function savePlayer(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); }
  catch { const games = p.games.slice(0, 4000); try { localStorage.setItem(KEY, JSON.stringify({ ...p, games, from: games.at(-1).t, full: false })); } catch {} }
}
export function forgetPlayer() { try { localStorage.removeItem(KEY); } catch {} }
const PREFS = 'opening-trainer-player-prefs';
export function prefs(change) {
  let p = { period: 12, main: null, why: '', extra: [] };
  try { p = { ...p, ...JSON.parse(localStorage.getItem(PREFS)) }; } catch {}
  if (!(p.period in PERIODS)) p.period = 12;
  if (!(p.main in MAINS)) {                                  // earlier versions kept a list of time controls
    const old = PACE.filter(t => p.times?.includes(t)).join();
    p.main = Object.keys(MAINS).find(k => MAINS[k].of.join() === old) || (old.includes('blitz,rapid') ? 'slow' : null);
  }
  delete p.times; delete p.time;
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
    if (b1 === 'c5') return ['c5', { c3: F('alapin', 'Alapin Sicilian', 'alapin'), Nf3: ws.includes('d4') ? F('opensic', 'Open Sicilian', 'opensic') : F('nf3sic', 'Sicilian with 2.Nf3, no early d4'), Nc3: F('closed', 'Closed Sicilian'), Bc4: F('bowdler', 'Sicilian with 2.Bc4', 'bowdler'), d4: F('morra', 'Smith-Morra Gambit') }[w2] || F('sicother', 'Other lines against the Sicilian')];
    if (b1 === 'e6') return ['e6', w2 === 'd4' && b2 === 'd5' ? ({ e5: F('french', 'French Advance', 'french'), exd5: F('frex', 'French Exchange'), Nc3: F('frnc3', 'French with Nc3', 'frnc3'), Nd2: F('frnd2', 'French Tarrasch') }[w3] || F('frother', 'Other lines against the French')) : w2 === 'Nc3' ? F('frnc3', 'French with Nc3', 'frnc3') : F('fr-' + w2, `French with 2.${w2}`)];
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
  return ['bother', F('flank', 'Replies to 1.c4, 1.Nf3 and others', 'flank')];
}
export const family = g => (g.w ? whiteFamily : blackFamily)(g.m.split(' '));
export const expected = g => 1 / (1 + 10 ** ((g.b - g.a) / 400));

/* ---------- positions, shared between games that start alike ---------- */
const cut = fen => fen.split(' ').slice(0, 4).join(' ');
export const tree = { fen: new Chess().fen(), next: {} };
tree.key = cut(tree.fen);
export function walk(moves) {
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
  e5: ['White, against 1…e5', ['vienna', 'italian', 'scotch', 'ruy']], c5: ['White, against the Sicilian', ['alapin', 'opensic', 'bowdler']],
  e6: ['White, against the French', ['french', 'frnc3']], other: ['White, against other replies', ['otherw']], d4: ['White, after 1.d4', ['london', 'qg']],
  first: ['White, first move', []], be4: ['Black, against 1.e4', ['open', 'caro', 'sicb', 'frenchb', 'scandib']], bd4: ['Black, against 1.d4', ['slav', 'qgd', 'kid', 'dutch']], bother: ['Black, against everything else', ['flank']],
};
const DEFAULT = { e5: 'italian', c5: 'alapin', e6: 'french', other: 'otherw', bother: 'flank', d4: 'london', be4: 'open', bd4: 'qgd' };
const SWAP = { e5: { italian: 'scotch' }, c5: { alapin: 'opensic' }, e6: { french: 'frnc3' }, d4: { london: 'qg' } };
const FIT = { bd4: { caro: 'slav', scandib: 'slav', frenchb: 'qgd', open: 'qgd', sicb: 'kid' }, be4: { slav: 'caro', qgd: 'frenchb', kid: 'sicb', dutch: 'frenchb' } };
const opName = id => OPENINGS.find(o => o.id === id).name;
const stat = list => {
  const n = list.length, w = list.reduce((s, g) => s + (g.q ?? 1), 0);         // q: a borrowed game counts for less than one
  const score = n ? list.reduce((s, g) => s + g.r * (g.q ?? 1), 0) / w : 0, exp = n ? list.reduce((s, g) => s + expected(g) * (g.q ?? 1), 0) / w : 0;
  return { n, w, score, exp, diff: score - exp, sure: (score - exp) * w / (w + 30) };       // small samples are pulled towards zero
};
export { stat };
const group = (list, f) => { const o = {}; for (const x of list) (o[f(x)] ??= []).push(x); return o; };
export const pct = x => Math.round(x * 100) + '%';
export const points = d => { const p = Math.round(d * 100); return p === 0 ? 'level with what the ratings predict' : `${Math.abs(p)} ${Math.abs(p) === 1 ? 'point' : 'points'} ${p > 0 ? 'above' : 'below'} what the ratings predict`; };

// "12 rapid and 80 5-minute blitz games" when formats are mixed, or nothing when all are from the main format
const basis = list => {
  if (!list.some(g => g.q)) return '';
  const n = group(list, classOf);
  return join(PACE.filter(c => n[c]).sort((a, b) => (n[a][0].q || 1) < (n[b][0].q || 1) ? 1 : -1).map(c => `${n[c].length} ${TIME_TEXT[c].replace('5-', 'five-')}`)) + ' games';
};
export function analyse(player, f) {
  const { extra } = f, main = MAINS[f.main].of, named = g => { const [slot, fam] = family(g); return { ...g, slot, fam }; };
  const games = chosen(player, f).map(named);
  /* Where the main format has too few games, borrow from the closest ones. A game one step away counts half, two steps a quarter. */
  const step = c => Math.min(...main.map(m => Math.abs(PACE.indexOf(m) - PACE.indexOf(c))));
  const near = PACE.filter(c => !main.includes(c) && step(c) <= 2).sort((a, b) => step(a) - step(b));
  const other = group(inPeriod(player, f).filter(g => near.includes(classOf(g))).map(g => ({ ...named(g), q: step(classOf(g)) === 1 ? .5 : .25 })), g => g.slot);
  const own = group(games, g => g.slot), slots = {}, used = [];
  for (const key of new Set([...Object.keys(own), ...Object.keys(other)])) {
    const list = [...(own[key] || [])];
    for (const c of near) if (stat(list).w < 30) list.push(...(other[key] || []).filter(g => classOf(g) === c));
    used.push(...list);
    const known = list.filter(g => g.fam !== NONE);
    slots[key] = { key, title: SLOTS[key][0], ...stat(list), own: (own[key] || []).length, basis: basis(list), fams: Object.values(group(known, g => g.fam.key)).map(l => ({ ...l[0].fam, ...stat(l), basis: basis(l) })).sort((a, b) => b.w - a.w) };
  }
  const white = games.filter(g => g.w), black = games.filter(g => !g.w), asWhite = white.length >= 10 ? white : used.filter(g => g.w), total = asWhite.length;
  const e4 = asWhite.filter(g => g.m.startsWith('e4 ')).length, d4 = asWhite.filter(g => g.m.startsWith('d4 ')).length, rest = total - e4 - d4;
  const use = [];
  const big = n => n >= 10 && n >= total * .25;
  if (total < 10 || e4 >= Math.max(d4, rest) || big(e4)) use.push('e5', 'c5', 'e6', 'other');
  if (total >= 10 && (d4 > Math.max(e4, rest) || big(d4))) use.push('d4');
  if (total >= 10 && (rest > Math.max(e4, d4) || big(rest))) use.push('first');
  use.push('be4', 'bd4');
  if ((slots.bother?.w || 0) >= 10) use.push('bother');

  const plan = {};
  const decide = key => {
    const s = slots[key] || { key, title: SLOTS[key][0], n: 0, w: 0, own: 0, basis: '', fams: [], diff: 0, sure: 0 }, offer = SLOTS[key][1], main = s.fams[0];
    const lent = b => b ? ` Based on ${b}, because you have too few in your main format. The others count for less.` : '';
    const p = { slot: key, title: s.title, n: s.n, main, op: null, verdict: '', text: '' };
    const partner = plan[key === 'bd4' ? 'be4' : 'bd4']?.op, fit = FIT[key]?.[partner];
    const fresh = not => [fit, SWAP[key]?.[not], DEFAULT[key], ...offer].find(x => x && x !== not);
    if (key === 'first') return Object.assign(p, { verdict: 'none', text: `${s.n} games${main ? `, mostly ${main.name}` : ''}, ${pct(s.score)}, ${points(s.diff)}. There are no lines for this first move here yet.`, alt: !use.includes('d4') ? 'london' : null });
    if (key === 'other' || key === 'bother') return Object.assign(p, { op: DEFAULT[key], verdict: s.w < 10 ? 'start' : s.sure <= -.015 ? 'repair' : 'keep', text: s.w < 10 ? `Only ${s.n} games here, so treat these lines as a starting point.` : `You score ${pct(s.score)} in ${s.n} games, ${points(s.diff)}.${lent(s.basis)}` });
    if (s.w < 10 || !main) {
      const op = main?.lib || fresh();
      return Object.assign(p, { op, verdict: 'start', text: `Only ${s.n} ${s.n === 1 ? 'game' : 'games'} here, too few to judge. The ${opName(op)} is a sound place to start.` });
    }
    const facts = `${main.name}, your main choice: ${pct(main.score)} in ${main.n} games, ${points(main.diff)}.${lent(main.basis)}`, thin = main.w < 50 && !main.basis ? ' That is a small sample, so take it as a hint.' : '';
    const better = s.fams.find(f => f !== main && f.lib && f.w >= 10 && f.sure > main.sure + .02 && f.sure > -.015);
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
  for (const p of list) {                                                    // a few words on why, for the banner
    const m = p.main, d = m && Math.round(m.diff * 100), s = slots[p.slot], all = s && (p.slot === 'other' || p.slot === 'bother') ? s : m;
    const res = all && `${pct(all.score)} in ${all.basis || `${all.n} games`}`, off = all && Math.round(all.diff * 100);
    p.short = p.verdict === 'start' ? `Only ${p.n} ${p.n === 1 ? 'game' : 'games'} so far` : p.verdict === 'replace' ? `Instead of the ${m.name}: ${res}, ${Math.abs(d)} below expected` : `${res}, ${off === 0 ? 'as expected' : `${Math.abs(off)} ${off > 0 ? 'above' : 'below'} expected`}`;
  }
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
  for (const g of used) {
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
      if (!opts.some(o => o.san === san)) {
        if (path.slice(i + 2).some(n => ends[side][n.key])) continue;      // same position by another move order
        (x.by[san] ??= []).push(g); break; }
    }
  }
  const leaks = [];
  for (const x of Object.values(seen)) for (const [san, l] of Object.entries(x.by)) {
    if (l.length < 4 || l.length < x.total * .25 || x.ply < 2) continue;                       // l and x.total include borrowed games
    const { line, ply } = x.opts[0];
    leaks.push({ san, want: [...new Set(x.opts.map(o => o.san))], line: line.id, ply, fen: x.fen, total: x.total, lent: l.filter(g => g.q).length, ...stat(l) });
  }
  leaks.sort((a, b) => b.n * (.1 - b.sure) - a.n * (.1 - a.sure));
  const rank = { replace: 0, repair: 1, start: 2, keep: 3 }, vOf = id => list.find(p => p.op === id)?.verdict || (id === 'nf3other' ? plan.e5.verdict : 'start');
  const extraOf = {};
  for (const k of leaks) extraOf[k.line] = (extraOf[k.line] || 0) + k.n;
  const isNew = id => vOf(LINE_OP[id]) === 'replace' || vOf(LINE_OP[id]) === 'start';
  const weight = id => isNew(id) ? 0 : (reached[id] || 0) + 3 * (extraOf[id] || 0);
  const ids = inSet.map(l => l.id).sort((a, b) => weight(b) - weight(a));
  const ops = [...set].sort((a, b) => rank[vOf(a)] - rank[vOf(b)]);
  return { games, white: stat(white), black: stat(black), all: stat(games), slots, plan: list, set, ops, order: ids, leaks: leaks.slice(0, 12), reached, borrowed: used.length - games.length };
}
