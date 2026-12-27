// One Stockfish worker (UCI). Searches run one at a time.
export const ENGINES = {
  lite: { file: 'engine/stockfish-19-lite-single.js', workers: 4 },
  full: { file: 'engine/stockfish-19-single.js', workers: 2 }, // ~99 MB: fewer copies in memory
};

export class Engine {
  constructor(kind = 'lite') {
    this.worker = new Worker(ENGINES[kind].file);
    this.listener = null;
    this.worker.onmessage = (e) => this.listener?.(String(e.data));
    this.queue = Promise.resolve();
    this.ready = this.#until('uciok', 'uci').then(() => {
      this.send('setoption name MultiPV value 3');
      this.send('setoption name Hash value 32');
      return this.#until('readyok', 'isready');
    });
  }
  send(cmd) { this.worker.postMessage(cmd); }
  #until(token, cmd) {
    return new Promise((res) => {
      this.listener = (l) => { if (l.startsWith(token)) res(); };
      this.send(cmd);
    });
  }
  // Returns { depth, lines: [{cp, mate, pv}] } from the side to move.
  analyse(fen, depth, onInfo) {
    const run = async () => {
      await this.ready;
      return new Promise((resolve) => {
        const lines = [];
        let reached = 0;
        this.listener = (l) => {
          if (l.startsWith('info ') && l.includes(' pv ') && !/(lower|upper)bound/.test(l)) {
            const d = Number(/ depth (\d+)/.exec(l)[1]);
            const k = Number(/ multipv (\d+)/.exec(l)?.[1] ?? 1) - 1;
            const score = / score (cp|mate) (-?\d+)/.exec(l);
            const pv = l.split(' pv ')[1].trim().split(' ');
            lines[k] = { [score[1]]: Number(score[2]), pv };
            reached = d;
            onInfo?.({ depth: d, lines });
          } else if (l.startsWith('bestmove')) {
            resolve({ depth: reached, lines });
          }
        };
        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}`);
      });
    };
    return (this.queue = this.queue.then(run));
  }
  stop() { this.send('stop'); }
  quit() { this.worker.terminate(); }
}
