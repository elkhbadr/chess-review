// Clock data from the PGN: [%clk h:mm:ss] comments + the TimeControl header.
export function parseTimeControl(tc = '') {
  const m = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(tc); // daily games ("1/86400", "-") don't match
  return m ? { base: Number(m[1]), inc: Number(m[2] ?? 0) } : null;
}

// Returns, for each move, { left, spent } in seconds (null when unknown).
export function moveTimes(moves, comments, timeControl) {
  const byFen = new Map(comments.map((c) => [c.fen, c.comment]));
  const tc = parseTimeControl(timeControl);
  const previous = { w: tc?.base ?? null, b: tc?.base ?? null };
  return moves.map((move) => {
    const m = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(byFen.get(move.after) ?? '');
    const left = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
    const spent = tc && left !== null && previous[move.color] !== null
      ? Math.max(0, previous[move.color] + tc.inc - left) : null;
    previous[move.color] = left;
    return { left, spent };
  });
}

export function formatClock(s) {
  if (s === null || s === undefined) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  const ss = String(sec).padStart(2, '0');
  if (h) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return s < 20 ? `${m}:${(s % 60).toFixed(1).padStart(4, '0')}` : `${m}:${ss}`;
}

export function formatSpent(s) {
  if (s === null || s === undefined) return '';
  if (s < 60) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
}
