// A small wrapper around Stockfish, run in a worker so the page stays responsive.
export class Engine {
  constructor() {
    this.w = new Worker('engine/stockfish-18-lite-single.js');
    this.ready = new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('slow')), 60000);
      this.w.onerror = e => { clearTimeout(t); no(e); this.fail?.(e); };
      this.w.onmessage = e => { const s = String(e.data); if (s.startsWith('readyok')) { clearTimeout(t); ok(); } else this.line?.(s); };
    });
    this.w.postMessage('uci'); this.w.postMessage('isready');
  }
  // cp is from the side to move; mate counts moves, positive when the side to move gives it
  async eval(fen, ms) {
    await this.ready;
    return new Promise((ok, no) => {
      let cp = 0, mate = 0;
      this.fail = no;
      this.line = s => {
        const m = s.match(/ score (cp|mate) (-?\d+)/);
        if (m && !/bound/.test(s)) { mate = m[1] === 'mate' ? +m[2] : 0; cp = mate ? Math.sign(mate) * 2000 : m[1] === 'mate' ? -2000 : Math.max(-2000, Math.min(2000, +m[2])); }
        if (s.startsWith('bestmove')) { this.line = null; ok({ cp, mate, move: s.split(' ')[1] }); }
      };
      this.w.postMessage('position fen ' + fen); this.w.postMessage('go movetime ' + ms);
    });
  }
  end() { this.w.terminate(); }
}
