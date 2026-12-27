import { Chessground } from '../vendor/chessground/chessground.js';
import { Chess } from '../vendor/chess.js';
import { Engine } from './engine.js';
import { CLASSES, review, whiteScore, winPct, formatScore, terminalScore } from './review.js';
import { chessCom, lichess } from './sources.js';

const $ = (id) => document.getElementById(id);
const START = new Chess().fen();

const state = {
  start: START, moves: [], headers: {}, ply: 0,
  evals: [], result: null,
  variation: [],          // coups joués à la main à partir de la position `ply`
  orientation: 'white', run: 0,
};
let book = {};
fetch('data/openings.json').then((r) => r.json()).then((b) => { book = b; }).catch(() => {});

const ground = Chessground($('board'), {
  movable: { free: false, color: 'both', events: { after: onBoardMove } },
  animation: { duration: 180 },
});
let explorer = new Engine();
let pool = [];

const currentFen = () => state.variation.at(-1)?.after ?? (state.ply ? state.moves[state.ply - 1].after : state.start);

// ---------- Affichage ----------
function el(tag, text, attrs = {}) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  Object.assign(n, attrs);
  return n;
}

function sanLine(fen, pv, max = 8) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    const no = c.moveNumber(), turn = c.turn();
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    out.push((turn === 'w' ? `${no}. ` : out.length ? '' : `${no}… `) + m.san);
  }
  return out.join(' ');
}

function setEval(score) {
  const pct = score ? winPct(score) : 50;
  $('evalfill').style.height = `${pct}%`;
  $('evaltext').textContent = formatScore(score).replace('+', '');
}

function arrow(uci, brush = 'green') {
  return uci ? [{ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush }] : [];
}

function render() {
  const fen = currentFen();
  const chess = new Chess(fen);
  const dests = new Map();
  for (const m of chess.moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    dests.get(m.from).push(m.to);
  }
  const last = state.variation.at(-1) ?? state.moves[state.ply - 1];
  const turnColor = chess.turn() === 'w' ? 'white' : 'black';
  ground.set({
    fen, turnColor, orientation: state.orientation, check: chess.inCheck(),
    lastMove: last ? [last.from, last.to] : undefined,
    movable: { dests },
  });
  ground.setAutoShapes([]);
  $('evalbar').classList.toggle('flipped', state.orientation === 'black');
  renderPlayers();
  renderDetail();
  renderBadge();
  renderMoves();
  drawGraph();
}

function renderPlayers() {
  const h = state.headers;
  const name = (c) => {
    const [who, elo] = c === 'white' ? [h.White, h.WhiteElo] : [h.Black, h.BlackElo];
    const label = who && who !== '?' ? who : c === 'white' ? 'Blancs' : 'Noirs';
    return elo && elo !== '?' ? `${label} (${elo})` : label;
  };
  $('top').textContent = name(state.orientation === 'white' ? 'black' : 'white');
  $('bottom').textContent = name(state.orientation);
}

function renderBadge() {
  const badge = $('badge');
  const r = !state.variation.length && state.result?.moves[state.ply - 1];
  badge.hidden = !r;
  if (!r) return;
  const sq = state.moves[state.ply - 1].to;
  let x = sq.charCodeAt(0) - 97, y = 8 - Number(sq[1]);
  if (state.orientation === 'black') { x = 7 - x; y = 7 - y; }
  const c = CLASSES[r.cls];
  Object.assign(badge.style, { left: `${Math.min((x + 0.92) * 12.5, 97)}%`, top: `${Math.max((y + 0.08) * 12.5, 3)}%`, background: c.color });
  badge.textContent = c.icon;
}

function renderDetail() {
  const box = $('detail');
  box.replaceChildren();
  const fen = currentFen();
  const stored = !state.variation.length && state.evals[state.ply];
  const r = !state.variation.length && state.result?.moves[state.ply - 1];
  if (r) {
    const move = state.moves[state.ply - 1];
    const c = CLASSES[r.cls];
    box.append(el('strong', `${c.icon} ${move.san} — ${c.label}`));
    box.lastChild.style.color = c.color;
    const bestUci = r.best;
    const playedUci = move.from + move.to + (move.promotion ?? '');
    if (bestUci && bestUci !== playedUci && !['book', 'forced'].includes(r.cls)) {
      box.append(el('div', `Il fallait jouer : ${sanLine(move.before, state.evals[state.ply - 1].lines[0].pv)}`, { className: 'line' }));
      ground.setAutoShapes(arrow(bestUci, 'blue'));
    }
  }
  const info = el('div', '', { className: 'line' });
  box.append(info);

  const show = (score, pv) => {
    setEval(score);
    info.textContent = `${formatScore(score)}  ${pv ? sanLine(fen, pv) : ''}`;
  };
  if (state.variation.length) {
    const back = el('button', '↩ Revenir à la partie', { onclick: () => go(state.ply) });
    box.prepend(el('div', `Variante : ${state.variation.map((m) => m.san).join(' ')}`), back);
  }
  explorer.stop();
  const token = (renderDetail.token = (renderDetail.token ?? 0) + 1);
  const over = terminalScore(fen);
  if (over) return show(over);
  if (stored) {
    show(stored.score, stored.lines[0]?.pv);
    if (stored.lines[0]) ground.setAutoShapes([...ground.state.drawable.autoShapes, ...arrow(stored.lines[0].pv[0])]);
    return;
  }
  if (analysing) return;
  const turn = fen.split(' ')[1];
  explorer.analyse(fen, 22, ({ depth, lines }) => {
    if (token !== renderDetail.token || !lines[0]) return;
    show(whiteScore(lines[0], turn), lines[0].pv);
    if (depth >= 8) ground.setAutoShapes(arrow(lines[0].pv[0]));
  });
}

function renderMoves() {
  const box = $('moves');
  box.replaceChildren();
  if (!state.moves.length) return;
  let no = Number(state.start.split(' ')[5]);
  state.moves.forEach((m, i) => {
    if (m.color === 'w' || i === 0) {
      box.append(el('span', `${no}.`, { className: 'num' }));
      if (m.color === 'b') box.append(el('span'));
    }
    const b = el('button', undefined, { onclick: () => go(i + 1) });
    const cls = state.result && CLASSES[state.result.moves[i].cls];
    if (cls) {
      const tag = el('span', cls.icon, { className: 'tag', title: cls.label });
      tag.style.color = cls.color;
      b.append(tag, ' ');
    }
    b.append(m.san);
    if (state.ply === i + 1) b.className = 'active';
    box.append(b);
    if (m.color === 'b') no++;
  });
  const active = box.querySelector('.active');
  if (active) box.scrollTop = active.offsetTop - box.offsetTop - box.clientHeight / 2;
}

function renderSummary() {
  const box = $('summary');
  box.hidden = !state.result;
  box.replaceChildren();
  if (!state.result) return;
  const { accuracy, moves, opening } = state.result;
  const table = el('table');
  const row = (cells, color) => {
    const tr = el('tr');
    cells.forEach((c) => tr.append(el('td', String(c))));
    if (color) tr.firstChild.style.color = color;
    table.append(tr);
    return tr;
  };
  row(['', 'Blancs', 'Noirs']);
  const acc = row(['Précision', accuracy.w?.toFixed(1) ?? '–', accuracy.b?.toFixed(1) ?? '–']);
  acc.className = 'acc';
  for (const [key, c] of Object.entries(CLASSES)) {
    const n = (color) => moves.filter((m) => m.color === color && m.cls === key).length;
    if (n('w') + n('b')) row([`${c.icon}  ${c.label}`, n('w'), n('b')], c.color);
  }
  if (opening) box.append(el('div', opening, { className: 'line' }));
  box.append(table);
}

function drawGraph() {
  const cv = $('graph');
  const w = (cv.width = cv.clientWidth), h = cv.height;
  const g = cv.getContext('2d');
  const n = state.moves.length;
  if (!n || !state.evals[0]) return;
  const x = (i) => (i / n) * w;
  const y = (i) => h - (winPct(state.evals[i].score) / 100) * h;
  g.fillStyle = '#f1f1f1';
  g.beginPath(); g.moveTo(0, h);
  let end = 0;
  while (end <= n && state.evals[end]) { g.lineTo(x(end), y(end)); end++; }
  g.lineTo(x(end - 1), h); g.fill();
  g.fillStyle = '#8886'; g.fillRect(0, h / 2, w, 1);
  state.result?.moves.forEach((m, i) => {
    if (!['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(m.cls)) return;
    g.fillStyle = CLASSES[m.cls].color;
    g.beginPath(); g.arc(x(i + 1), Math.min(h - 4, Math.max(4, y(i + 1))), 4, 0, 7); g.fill();
  });
  g.fillStyle = '#81b64c'; g.fillRect(Math.min(x(state.ply), w - 2), 0, 2, h);
}

// ---------- Navigation ----------
function go(ply) {
  state.ply = Math.max(0, Math.min(state.moves.length, ply));
  state.variation = [];
  render();
}
function step(delta) {
  if (delta < 0 && state.variation.length) { state.variation.pop(); return render(); }
  go(state.ply + delta);
}
function onBoardMove(from, to) {
  const chess = new Chess(currentFen());
  const move = chess.move({ from, to, promotion: 'q' });
  const next = state.moves[state.ply];
  if (!state.variation.length && next && next.lan === move.lan) return go(state.ply + 1);
  state.variation.push(move);
  render();
}

// ---------- Analyse ----------
let analysing = false;

function loadGame(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true });
  if (!moves.length) throw new Error('Aucun coup trouvé dans ce PGN.');
  const headers = chess.getHeaders();
  if (/960|fischer|crazyhouse|atomic|horde|antichess|racing|three|king of/i.test(headers.Variant ?? ''))
    throw new Error('Variante non prise en charge (échecs classiques uniquement).');
  Object.assign(state, { start: moves[0].before, moves, headers, ply: 0, evals: [], result: null, variation: [] });
}

async function analyseGame() {
  const text = $('pgn').value.trim();
  if (!text) return status('Colle un PGN ou choisis une partie.');
  const run = ++state.run;
  pool.forEach((e) => e.quit());
  pool = [];
  try { loadGame(text); } catch (e) { return status(`PGN illisible : ${e.message}`); }

  const depth = Number($('depth').value);
  const fens = [state.start, ...state.moves.map((m) => m.after)];
  const cacheKey = `review:${depth}:${fens.length}:${hash(fens.join('|'))}`;
  analysing = true;
  renderSummary();
  render();

  let evals = readCache(cacheKey);
  if (!evals) {
    evals = new Array(fens.length);
    state.evals = evals;
    let next = 0, done = 0;
    const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, fens.length));
    pool = Array.from({ length: size }, () => new Engine());
    $('progress').hidden = false;
    await Promise.all(pool.map(async (engine) => {
      while (next < fens.length && run === state.run) {
        const i = next++;
        const over = terminalScore(fens[i]);
        if (over) evals[i] = { score: over, lines: [] };
        else {
          const { lines } = await engine.analyse(fens[i], depth);
          if (run !== state.run) return;
          evals[i] = { score: whiteScore(lines[0], fens[i].split(' ')[1]), lines: lines.map((l) => ({ ...l, pv: l.pv.slice(0, 10) })) };
        }
        $('progress').value = ++done / fens.length;
        status(`Analyse : ${done} / ${fens.length} positions`);
        drawGraph();
      }
    }));
    if (run !== state.run) return;
    pool.forEach((e) => e.quit());
    pool = [];
    writeCache(cacheKey, evals);
  }
  analysing = false;
  state.evals = evals;
  state.result = review(state.moves, evals, book);
  $('progress').hidden = true;
  status('Analyse terminée. Utilise ← → pour parcourir la partie.');
  renderSummary();
  go(0);
}

const status = (t) => { $('status').textContent = t; };
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i); return (h >>> 0).toString(36); };
function readCache(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function writeCache(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); }
  catch { try { Object.keys(localStorage).filter((x) => x.startsWith('review:')).forEach((x) => localStorage.removeItem(x)); } catch {} }
}

// ---------- Contrôles ----------
$('analyse').onclick = analyseGame;
$('first').onclick = () => go(0);
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('last').onclick = () => go(state.moves.length);
const flip = () => { state.orientation = state.orientation === 'white' ? 'black' : 'white'; render(); };
$('flip').onclick = flip;
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  const actions = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), ArrowUp: () => go(0), ArrowDown: () => go(state.moves.length), f: flip };
  if (actions[e.key]) { e.preventDefault(); actions[e.key](); }
});
$('graph').onclick = (e) => go(Math.round((e.offsetX / $('graph').clientWidth) * state.moves.length));
$('file').onchange = async (e) => {
  const file = e.target.files[0];
  if (file) showGames(splitPgn(await file.text()).map((pgn) => ({ pgn })));
};
window.addEventListener('resize', drawGraph);

const splitPgn = (text) => text.split(/\n\s*\n(?=\[)/).map((s) => s.trim()).filter(Boolean);
const tag = (pgn, name) => new RegExp(`\\[${name} "([^"]*)"`).exec(pgn)?.[1] ?? '?';

function showGames(games, me) {
  $('games').replaceChildren(...games.map((g) => {
    const li = el('li');
    const label = `${tag(g.pgn, 'White')} – ${tag(g.pgn, 'Black')}  ${tag(g.pgn, 'Result')}` +
      (g.date ? ` · ${g.type} · ${g.date.toLocaleDateString('fr-FR')}` : '');
    li.append(el('button', label, { onclick: () => {
      $('pgn').value = g.pgn;
      state.orientation = me && tag(g.pgn, 'Black').toLowerCase() === me.toLowerCase() ? 'black' : 'white';
      analyseGame();
    } }));
    return li;
  }));
  if (games.length === 1) $('pgn').value = games[0].pgn;
  status(`${games.length} partie(s) : clique sur une pour l'analyser.`);
}

async function loadUser() {
  const user = $('user').value.trim();
  if (!user) return;
  const site = $('site').value;
  status('Chargement…');
  try {
    const games = await (site === 'chesscom' ? chessCom : lichess)(user);
    if (!games.length) return status('Aucune partie trouvée.');
    showGames(games, user);
    writeCache('user', { site, user });
  } catch (e) { status(e.message); }
}
$('load').onclick = loadUser;
$('user').onkeydown = (e) => { if (e.key === 'Enter') loadUser(); };
const saved = readCache('user');
if (saved) { $('site').value = saved.site; $('user').value = saved.user; }

render();
