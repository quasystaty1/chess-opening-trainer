// Checks that every line in openings.js is legal and every id is unique.
import { Chess } from '../chess.js';
import { OPENINGS } from '../openings.js';

const ids = new Set();
let bad = 0;
for (const op of OPENINGS) for (const line of op.lines) {
  const g = new Chess();
  try {
    if (ids.has(line.id)) throw new Error('duplicate id');
    ids.add(line.id);
    for (const san of line.moves.replace(/\{[^}]*\}/g, ' ').trim().split(/\s+/)) g.move(san);
  } catch (e) { bad++; console.error(`${line.id}: ${e.message}`); }
}
console.log(`${ids.size} lines checked, ${bad} with problems`);
process.exit(bad ? 1 : 0);
