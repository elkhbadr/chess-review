import { Chessground } from '../vendor/chessground/chessground.js';
import { Chess } from '../vendor/chess.js';
import { Engine, ENGINES } from './engine.js';
import { CLASSES, review, whiteScore, winPct, formatScore, terminalScore } from './review.js';
import { chesscom, lichess, MODES } from './sources.js';
import { moveTimes, parseTimeControl, formatClock, formatSpent } from './clock.js';

const $ = (id) => document.getElementById(id);
const START = new Chess().fen();

const state = {
  start: START, moves: [], headers: {}, ply: 0,
  evals: [], result: null, times: [],
  variation: [],          // coups joués à la main à partir de la position `ply`
  orientation: 'white', run: 0,
};
let book = {};
fetch('data/openings.json').then((r) => r.json()).then((b) => { book = b; }).catch(() => {});

const ground = Chessground($('board'), {
  movable: { free: false, color: 'both', events: { after: onBoardMove } },
  animation: { duration: 180 },
});
$('engine').value = localStorage.getItem('engine') === '"full"' ? 'full' : 'lite';
let explorer = new Engine($('engine').value);
let pool = [];

const currentFen = () => state.variation.at(-1)?.after ?? (state.ply ? state.moves[state.ply - 1].after : state.start);

// ---------- Rendering ----------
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
  const fill = (box, color) => {
    const c = color[0];
    const [who, elo] = c === 'w' ? [h.White, h.WhiteElo] : [h.Black, h.BlackElo];
    const name = who && who !== '?' ? who : c === 'w' ? 'White' : 'Black';
    // Remaining clock of this player at the current ply.
    let left = state.times.some((t) => t.left !== null) ? parseTimeControl(h.TimeControl)?.base ?? null : null;
    for (let i = 0; i < state.ply; i++) if (state.moves[i].color === c) left = state.times[i].left;
    const avatar = el('span', name[0].toUpperCase(), { className: `avatar ${color}` });
    const label = el('span', name, { className: 'name' });
    if (elo && elo !== '?') label.append(el('small', ` ${elo}`));
    box.replaceChildren(avatar, label);
    if (left !== null) {
      const toMove = currentFen().split(' ')[1] === c;
      box.append(el('span', formatClock(left), { className: `clock${toMove ? ' running' : ''}` }));
    }
  };
  fill($('top'), state.orientation === 'white' ? 'black' : 'white');
  fill($('bottom'), state.orientation);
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
    const head = el('div', undefined, { className: 'verdict' });
    head.append(dot(c), el('strong', `${move.san} is ${c.label.toLowerCase()}`));
    head.lastChild.style.color = c.color;
    const spent = state.times[state.ply - 1]?.spent;
    if (spent !== null && spent !== undefined) head.append(el('span', `⏱ ${formatSpent(spent)}`, { className: 'spent' }));
    box.append(head);
    const bestUci = r.best;
    const playedUci = move.from + move.to + (move.promotion ?? '');
    if (bestUci && bestUci !== playedUci && !['book', 'forced'].includes(r.cls)) {
      box.append(el('div', `Best was: ${sanLine(move.before, state.evals[state.ply - 1].lines[0].pv)}`, { className: 'line' }));
      ground.setAutoShapes(arrow(bestUci, 'blue'));
    }
  }
  if (!state.moves.length && !state.variation.length) box.append(el('div', 'Pick a game, or play moves on the board.'));
  const info = el('div', '', { className: 'lines' });
  box.append(info);
  const verdictArrows = [...ground.state.drawable.autoShapes];
  const turn = fen.split(' ')[1];

  // Evaluation bar, up to 3 engine lines and their arrows.
  const show = (lines, depth) => {
    setEval(whiteScore(lines[0], turn));
    info.replaceChildren(el('small', depth ? `Top moves · depth ${depth}` : 'Top moves'));
    lines.forEach((l) => {
      const row = el('button', undefined, { className: 'engine-line', title: 'Play this move', onclick: () => {
        onBoardMove(l.pv[0].slice(0, 2), l.pv[0].slice(2, 4), l.pv[0][4]);
      } });
      row.append(el('b', formatScore(whiteScore(l, turn))), el('span', sanLine(fen, l.pv)));
      info.append(row);
    });
    const brushes = ['green', 'paleGreen', 'paleGrey'];
    ground.setAutoShapes([...verdictArrows, ...lines.flatMap((l, i) => arrow(l.pv[0], brushes[i]))]);
  };

  explorer.stop();
  const token = (renderDetail.token = (renderDetail.token ?? 0) + 1);
  const over = terminalScore(fen);
  if (over) { setEval(over); info.textContent = formatScore(over); return; }
  if (stored?.lines?.length) return show(stored.lines);
  setEval(stored?.score);
  if (analysing) return;
  explorer.analyse(fen, 22, ({ depth, lines }) => {
    if (token === renderDetail.token && lines[0]) show(lines.filter(Boolean), depth);
  });
}

function dot(c) {
  const d = el('span', c.icon, { className: 'dot', title: c.label });
  d.style.background = c.color;
  return d;
}

function renderMoves() {
  const box = $('moves');
  box.replaceChildren();
  if (!state.moves.length) return;
  const longest = Math.max(1, ...state.times.map((t) => t.spent ?? 0));
  let no = Number(state.start.split(' ')[5]);
  state.moves.forEach((m, i) => {
    if (m.color === 'w' || i === 0) {
      box.append(el('span', `${no}.`, { className: 'num' }));
      if (m.color === 'b') box.append(el('span'));
    }
    const b = el('button', undefined, { onclick: () => go(i + 1), className: 'move' });
    const cls = state.result && CLASSES[state.result.moves[i].cls];
    if (cls) b.append(dot(cls));
    b.append(el('span', m.san, { className: 'san' }));
    const spent = state.times[i]?.spent;
    if (spent !== null && spent !== undefined) {
      const time = el('span', formatSpent(spent), { className: 'time' });
      time.style.setProperty('--w', `${(spent / longest) * 100}%`);
      b.append(time);
    }
    if (state.ply === i + 1) b.classList.add('active');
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
  if (opening) box.append(el('div', opening, { className: 'opening' }));

  const cards = el('div', undefined, { className: 'accuracy' });
  for (const [color, label] of [['w', 'White'], ['b', 'Black']]) {
    const card = el('div', undefined, { className: `card ${color}` });
    const elo = state.result.elo[color];
    card.append(el('small', `${label} accuracy`), el('b', accuracy[color]?.toFixed(1) ?? '–'),
      el('span', elo ? `≈ ${elo} Elo` : 'Elo: game too short', { className: 'elo', title: 'Rough estimate from centipawn loss and your rating' }));
    cards.append(card);
  }
  box.append(cards);

  const table = el('table');
  const row = (white, middle, black) => {
    const tr = el('tr');
    const cell = el('td');
    cell.append(...[middle].flat());
    tr.append(el('td', String(white)), cell, el('td', String(black)));
    table.append(tr);
  };
  for (const [key, c] of Object.entries(CLASSES)) {
    const n = (color) => moves.filter((m) => m.color === color && m.cls === key).length;
    if (n('w') + n('b')) row(n('w'), [dot(c), ` ${c.label}`], n('b'));
  }
  const spentBy = (color) => state.times.filter((t, i) => state.moves[i].color === color && t.spent !== null).map((t) => t.spent);
  const [w, b] = [spentBy('w'), spentBy('b')];
  if (w.length && b.length) {
    const avg = (a) => formatSpent(a.reduce((s, x) => s + x, 0) / a.length);
    row(avg(w), 'Average time per move', avg(b));
    row(formatSpent(Math.max(...w)), 'Longest think', formatSpent(Math.max(...b)));
  }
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
function onBoardMove(from, to, promotion) {
  const chess = new Chess(currentFen());
  const move = chess.move({ from, to, promotion: typeof promotion === 'string' ? promotion : 'q' });
  const next = state.moves[state.ply];
  if (!state.variation.length && next && next.lan === move.lan) return go(state.ply + 1);
  state.variation.push(move);
  render();
}

// ---------- Analysis ----------
let analysing = false;

function loadGame(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true });
  if (!moves.length) throw new Error('No moves found in this PGN.');
  const headers = chess.getHeaders();
  if (/960|fischer|crazyhouse|atomic|horde|antichess|racing|three|king of/i.test(headers.Variant ?? ''))
    throw new Error('Unsupported variant (standard chess only).');
  const times = moveTimes(moves, chess.getComments(), headers.TimeControl);
  Object.assign(state, { start: moves[0].before, moves, headers, times, ply: 0, evals: [], result: null, variation: [] });
}

async function analyseGame() {
  const text = $('pgn').value.trim();
  if (!text) return status('Paste a PGN or pick a game.');
  const run = ++state.run;
  pool.forEach((e) => e.quit());
  pool = [];
  try { loadGame(text); } catch (e) { return status(`Could not read PGN: ${e.message}`); }

  const depth = Number($('depth').value);
  const fens = [state.start, ...state.moves.map((m) => m.after)];
  const kind = $('engine').value;
  const cacheKey = `review:v2:${kind}:${depth}:${fens.length}:${hash(fens.join('|'))}`;
  analysing = true;
  if (kind === 'full') status('Loading the full engine (99 MB)…');
  showTab('review');
  renderSummary();
  render();

  let evals = readCache(cacheKey);
  if (!evals) {
    evals = new Array(fens.length);
    state.evals = evals;
    let next = 0, done = 0;
    const size = Math.max(1, Math.min(ENGINES[kind].workers, (navigator.hardwareConcurrency || 2) - 1, fens.length));
    pool = Array.from({ length: size }, () => new Engine(kind));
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
        status(`Analyzing: ${done} / ${fens.length} positions`);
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
  const rating = (v) => Number(v) || null;
  state.result = review(state.moves, evals, book, { w: rating(state.headers.WhiteElo), b: rating(state.headers.BlackElo) });
  $('progress').hidden = true;
  status('Analysis complete. Use ← → to step through the game.');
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

// ---------- Controls ----------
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
    const white = tag(g.pgn, 'White'), black = tag(g.pgn, 'Black'), result = tag(g.pgn, 'Result');
    const mine = me && (black.toLowerCase() === me.toLowerCase() ? 'black' : 'white');
    const outcome = !mine || result === '*' ? '' : result === '1/2-1/2' ? 'draw'
      : (result === '1-0') === (mine === 'white') ? 'win' : 'loss';
    const button = el('button', undefined, { className: `game ${outcome}`, onclick: () => {
      $('pgn').value = g.pgn;
      state.orientation = mine || 'white';
      analyseGame();
    } });
    const meta = [g.mode, tag(g.pgn, 'TimeControl'), g.date?.toLocaleDateString('en-GB')].filter((x) => x && x !== '?');
    button.append(el('span', `${white} – ${black}`), el('b', result), el('small', meta.join(' · ')));
    li.append(button);
    return li;
  }));
  if (games.length === 1) $('pgn').value = games[0].pgn;
  status(`${games.length} game(s): click one to analyze it.`);
}

async function loadUser() {
  const user = $('user').value.trim();
  if (!user) return;
  const site = $('site').value, mode = $('mode').value;
  status('Loading…');
  $('games').replaceChildren();
  try {
    const games = await (site === 'chesscom' ? chesscom : lichess)(user, mode, Number($('count').value));
    if (!games.length) return status('No games found for this mode.');
    showGames(games, user);
    writeCache('user', { site, user, mode });
  } catch (e) { status(e.message); }
}

function fillModes() {
  const options = [['', 'All modes'], ...MODES[$('site').value].map((m) => [m, m[0].toUpperCase() + m.slice(1)])];
  $('mode').replaceChildren(...options.map(([value, text]) => el('option', text, { value })));
}

function showTab(name) {
  for (const t of ['games', 'review']) {
    $(`view-${t}`).hidden = t !== name;
    $(`tab-${t}`).setAttribute('aria-selected', t === name);
  }
}

$('load').onclick = loadUser;
$('user').onkeydown = (e) => { if (e.key === 'Enter') loadUser(); };
$('site').onchange = fillModes;
$('mode').onchange = () => { if ($('user').value.trim()) loadUser(); };
$('tab-games').onclick = () => showTab('games');
$('tab-review').onclick = () => showTab('review');
const saved = readCache('user');
if (saved) { $('site').value = saved.site; $('user').value = saved.user; }
fillModes();
if (saved?.mode) $('mode').value = saved.mode;

$('engine').onchange = () => {
  writeCache('engine', $('engine').value);
  explorer.quit();
  explorer = new Engine($('engine').value);
  renderDetail();
};

render();
