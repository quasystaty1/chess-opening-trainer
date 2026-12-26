// Turns openings.js into checked lines: "e4 {why} e5 Nf3" becomes a list of moves and positions.
import { Chess } from './chess.js';
import { OPENINGS } from './openings.js';

export const LINES = {};
for (const op of OPENINGS) for (const l of op.lines) {
  const g = new Chess();
  l.op = op;
  l.plies = [];
  l.fens = [g.fen()];
  for (const t of l.moves.match(/\{[^}]*\}|\S+/g)) {
    if (t[0] === '{') { l.plies.at(-1).note = t.slice(1, -1); continue; }
    const m = g.move(t);
    l.plies.push({ san: m.san, from: m.from, to: m.to, color: m.color });
    l.fens.push(g.fen());
  }
  LINES[l.id] = l;
}
export const ALL = Object.values(LINES);
export { OPENINGS };
