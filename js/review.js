// Classification des coups et précision. Fonctions pures (aucun accès au DOM).
import { Chess } from '../vendor/chess.js';

export const CLASSES = {
  brilliant:  { label: 'Brillant',    icon: '!!', color: '#1baca6' },
  great:      { label: 'Très bon',    icon: '!',  color: '#5c8bb0' },
  best:       { label: 'Meilleur',    icon: '★',  color: '#81b64c' },
  excellent:  { label: 'Excellent',   icon: '✓',  color: '#96bc4b' },
  good:       { label: 'Bon',         icon: '·',  color: '#95b776' },
  book:       { label: 'Théorie',     icon: '≡',  color: '#a88865' },
  forced:     { label: 'Forcé',       icon: '→',  color: '#8b8987' },
  inaccuracy: { label: 'Imprécision', icon: '?!', color: '#f7c631' },
  miss:       { label: 'Occasion manquée', icon: '✕', color: '#ff7769' },
  mistake:    { label: 'Erreur',      icon: '?',  color: '#ffa459' },
  blunder:    { label: 'Gaffe',       icon: '??', color: '#fa412d' },
};

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const epd = (fen) => fen.split(' ').slice(0, 3).join(' ');

// Score moteur (camp au trait) -> { cp, mate } du point de vue des Blancs.
export function whiteScore(line, turn) {
  const s = turn === 'w' ? 1 : -1;
  if (line.mate !== undefined) return { mate: s * line.mate };
  return { cp: s * line.cp };
}

// Probabilité de gain des Blancs, en %.
export function winPct(score) {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, score.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

// Évaluation d'une position terminée (mat ou nulle), sinon null.
export function terminalScore(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { mate: c.turn() === 'w' ? -0.5 : 0.5 };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0 };
  return null;
}

export function formatScore(score) {
  if (!score) return '';
  if (score.mate !== undefined) {
    if (Math.abs(score.mate) < 1) return score.mate > 0 ? '1-0' : '0-1';
    return (score.mate > 0 ? '' : '-') + 'M' + Math.abs(score.mate);
  }
  return (score.cp > 0 ? '+' : '') + (score.cp / 100).toFixed(2);
}

// Gain matériel net que le camp au trait peut obtenir en échangeant sur `square`.
function exchange(chess, square) {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!captures.length) return 0;
  captures.sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  const m = captures[0];
  chess.move(m);
  const gain = VALUE[m.captured] - exchange(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

// Le coup laisse-t-il volontairement une pièce (pas un pion) en prise ?
export function isSacrifice(move) {
  if (move.promotion) return false;
  const after = new Chess(move.after);
  const won = move.captured ? VALUE[move.captured] : 0;
  return after.moves({ verbose: true }).some((m) =>
    m.captured && m.captured !== 'p' && m.captured !== 'k' && exchange(after, m.to) - won >= 1);
}

/**
 * moves  : history({verbose:true}) de chess.js
 * evals  : une entrée par position (moves.length + 1) : { score (Blancs), lines }
 * book   : dictionnaire EPD -> nom d'ouverture
 */
export function review(moves, evals, book) {
  let inBook = true;
  let opening = '';
  const out = [];
  moves.forEach((move, i) => {
    const before = evals[i];
    const after = evals[i + 1];
    const white = move.color === 'w';
    const pov = (s) => (white ? winPct(s) : 100 - winPct(s));
    const winBefore = pov(before.score);
    const winAfter = pov(after.score);
    const played = move.from + move.to + (move.promotion ?? '');
    const best = before.lines[0]?.pv[0];
    const isBest = played === best;
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);

    const key = epd(move.after);
    inBook = inBook && key in book;
    if (inBook && book[key]) opening = book[key];

    let cls;
    const legal = new Chess(move.before).moves().length;
    const second = before.lines[1];
    const gap = second ? winBefore - pov(whiteScore(second, move.color)) : 0;
    const prev = moves[i - 1];
    const recapture = prev?.captured && prev.to === move.to;

    if (inBook) cls = 'book';
    else if (legal === 1) cls = 'forced';
    else if (loss <= 2 && winAfter >= 45 && winBefore <= 97 && isSacrifice(move)) cls = 'brilliant';
    else if (isBest && gap >= 12 && !recapture && winAfter >= 30 && pov(whiteScore(second, move.color)) <= 90) cls = 'great';
    else if (isBest) cls = 'best';
    else if (loss <= 2) cls = 'excellent';
    else if (loss <= 5) cls = 'good';
    else {
      const gift = i > 0 && ['mistake', 'blunder'].includes(out[i - 1].cls);
      const startBeforeGift = i > 0 ? pov(evals[i - 1].score) : 50;
      if (gift && loss >= 10 && winAfter >= startBeforeGift - 5) cls = 'miss';
      else if (loss <= 10) cls = 'inaccuracy';
      else if (loss <= 20) cls = 'mistake';
      else cls = 'blunder';
    }

    const accuracy = inBook || legal === 1 ? 100
      : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    out.push({ cls, loss, accuracy, best, color: move.color });
  });

  const accuracyOf = (color) => {
    const a = out.filter((m) => m.color === color).map((m) => m.accuracy);
    if (!a.length) return null;
    const mean = a.reduce((s, x) => s + x, 0) / a.length;
    const harmonic = a.length / a.reduce((s, x) => s + 1 / Math.max(x, 1), 0);
    return (mean + harmonic) / 2;
  };
  return { moves: out, accuracy: { w: accuracyOf('w'), b: accuracyOf('b') }, opening };
}
