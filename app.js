import { Chess } from './lib/chess.js';

/* ================= utilidades ================= */
const $ = (s) => document.querySelector(s);
const FILES = 'abcdefgh';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const FIG = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
const fig = (san) => san.replace(/^([KQRBN])/, (m) => FIG[m]).replace(/=([QRBN])/, (_, p) => '=' + FIG[p]);

// En la notación se usan siempre las piezas blancas: se leen mejor sobre el fondo oscuro
const figHtml = (san) => san
  .replace(/^([KQRBN])/, (m) => `<img class="fig" src="pieces/w${m}.svg" alt="${m}">`)
  .replace(/=([QRBN])/, (_, m) => `=<img class="fig" src="pieces/w${m}.svg" alt="${m}">`);

function fnv(s) { let a = 0x811c9dc5; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619) >>> 0; } return a.toString(36); }

/* Probabilidad de ganar (0-100) desde el punto de vista del bando que mueve */
function winPct(line) {
  if (!line) return 50;
  if (line.mate != null) return line.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, line.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/* ================= clasificaciones ================= */
const SVG = {
  star: '<svg viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/></svg>',
  thumb: '<svg viewBox="0 0 24 24"><path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/></svg>',
  check: '<svg class="st" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  x: '<svg class="st" viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M21 5c-1.11-.35-2.33-.5-3.5-.5-1.95 0-4.05.4-5.5 1.5-1.45-1.1-3.55-1.5-5.5-1.5S2.45 4.9 1 6v14.65c0 .25.25.5.5.5.1 0 .15-.05.25-.05C3.1 20.45 5.05 20 6.5 20c1.95 0 4.05.4 5.5 1.5 1.35-.85 3.8-1.5 5.5-1.5 1.65 0 3.35.3 4.75 1.05.1.05.15.05.25.05.25 0 .5-.25.5-.5V6c-.6-.45-1.25-.75-2-1zm0 13.5c-1.1-.35-2.3-.5-3.5-.5-1.7 0-4.15.65-5.5 1.5V8c1.35-.85 3.8-1.5 5.5-1.5 1.2 0 2.4.15 3.5.5v11.5z"/></svg>',
};
const CLS = {
  book:       { name: 'Libro',        phrase: 'es una jugada de libro', icon: SVG.book },
  brilliant:  { name: 'Genial',       phrase: '¡es genial!',            icon: '!!' },
  great:      { name: 'Gran jugada',  phrase: '¡es una gran jugada!',   icon: '!' },
  best:       { name: 'Mejor',        phrase: 'es la mejor jugada',     icon: SVG.star },
  excellent:  { name: 'Excelente',    phrase: 'es excelente',           icon: SVG.thumb },
  good:       { name: 'Buena',        phrase: 'es buena',               icon: SVG.check },
  inaccuracy: { name: 'Imprecisión',  phrase: 'es una imprecisión',     icon: '?!' },
  mistake:    { name: 'Error',        phrase: 'es un error',            icon: '?' },
  miss:       { name: 'Omisión',      phrase: 'es una omisión',         icon: SVG.x },
  blunder:    { name: 'Error grave',  phrase: 'es un error grave',      icon: '??' },
};
const CLS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
const NAG = { brilliant: '!!', great: '!', inaccuracy: '?!', mistake: '?', miss: '?', blunder: '??' };

/* ================= ajustes y almacenamiento ================= */
const LS = { settings: 'ajedrez.settings', game: 'ajedrez.game', cache: 'ajedrez.cache' };
const settings = Object.assign(
  { depth: 14, autoDepth: true, evalBar: true, arrows: true, dots: true, coords: true, sound: true, vibrate: true },
  JSON.parse(localStorage.getItem(LS.settings) || '{}'));
const saveSettings = () => localStorage.setItem(LS.settings, JSON.stringify(settings));

let cache = new Map(Object.entries(JSON.parse(localStorage.getItem(LS.cache) || '{}')));
let cacheTimer = 0;
function saveCacheSoon() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    // solo se guardan las posiciones de la partida actual
    const keep = {};
    for (const f of state.fens) { const k = epd(f); if (cache.has(k)) keep[k] = cache.get(k); }
    try { localStorage.setItem(LS.cache, JSON.stringify(keep)); } catch {}
  }, 400);
}

/* ================= estado de la partida ================= */
const state = { startFen: START_FEN, moves: [], fens: [START_FEN], view: 0, flipped: false, selected: null, game: null };

function rebuild(startFen, ucis) {
  const g = new Chess(startFen);
  state.startFen = g.fen(); state.moves = []; state.fens = [g.fen()];
  for (const u of ucis) {
    let m;
    try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    state.moves.push(moveRec(m)); state.fens.push(g.fen());
  }
  state.game = g; state.view = state.moves.length;
}
const moveRec = (m) => ({ uci: m.from + m.to + (m.promotion || ''), san: m.san, from: m.from, to: m.to, color: m.color, piece: m.piece, captured: m.captured, promotion: m.promotion });
function saveGame() {
  localStorage.setItem(LS.game, JSON.stringify({ startFen: state.startFen, moves: state.moves.map((m) => m.uci), flipped: state.flipped }));
}
{
  const g = JSON.parse(localStorage.getItem(LS.game) || 'null');
  if (g) { rebuild(g.startFen || START_FEN, g.moves || []); state.flipped = !!g.flipped; }
  else rebuild(START_FEN, []);
}

/* ================= libro de aperturas ================= */
let book = null;
fetch('book.json').then((r) => r.json()).then((b) => { book = b; render(); }).catch(() => {});
const bookIdx = (fen) => (book ? book.pos[fnv(epd(fen))] : undefined);

/* ================= motor ================= */
class Engine {
  constructor(url) {
    this.listeners = new Set();
    this.w = new Worker(url);
    this.w.onmessage = (e) => { const l = String(e.data); for (const f of [...this.listeners]) f(l); };
    this.w.onerror = () => { this.failed = true; setStatus('No se pudo cargar el motor'); };
    this.ready = this.init();
  }
  send(c) { this.w.postMessage(c); }
  waitFor(pred, onLine) {
    return new Promise((res) => {
      const f = (l) => { onLine && onLine(l); if (pred(l)) { this.listeners.delete(f); res(l); } };
      this.listeners.add(f);
    });
  }
  async init() {
    this.send('uci'); await this.waitFor((l) => l === 'uciok');
    this.send('setoption name Hash value 32');
    this.send('setoption name MultiPV value 2');
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
  }
  async analyze(fen, depth, onInfo) {
    await this.ready;
    const lines = [];
    const turn = fen.split(' ')[1];
    const parse = (l) => {
      if (!l.startsWith('info ') || !l.includes(' pv ') || l.includes('bound')) return;
      const t = l.split(' ');
      const g = (k) => { const i = t.indexOf(k); return i < 0 ? null : t[i + 1]; };
      const d = +g('depth'); const mpv = +(g('multipv') || 1);
      const si = t.indexOf('score'); const type = t[si + 1]; const v = +t[si + 2];
      const pv = t.slice(t.indexOf('pv') + 1, t.indexOf('pv') + 9);
      lines[mpv - 1] = type === 'mate' ? { d, mate: v, pv } : { d, cp: v, pv };
      if (mpv === 1 && onInfo) onInfo({ depth: d, line: lines[0], turn });
    };
    this.send('ucinewgame'); // resultados reproducibles: mismo análisis para la misma posición
    this.send('position fen ' + fen);
    this.send('go depth ' + depth);
    const bm = await this.waitFor((l) => l.startsWith('bestmove'), parse);
    const best = bm.split(' ')[1];
    const out = lines.filter(Boolean).map((x) => (x.mate != null ? { mate: x.mate, pv: x.pv } : { cp: x.cp, pv: x.pv }));
    if (out[0] && best && best !== '(none)' && out[0].pv[0] !== best) out[0].pv = [best];
    return { depth, best: best === '(none)' ? null : best, lines: out };
  }
}

let engine = null;
try { engine = new Engine('engine/stockfish-18-lite-single.js'); } catch { setStatus('Tu navegador no soporta el motor'); }

/* Posiciones terminales: no hace falta el motor */
function terminalResult(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { depth: 99, best: null, lines: [{ mate: 0, pv: [] }], terminal: 'mate' };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { depth: 99, best: null, lines: [{ cp: 0, pv: [] }], terminal: 'draw' };
  return null;
}
function getAn(fen) {
  const k = epd(fen); const a = cache.get(k);
  // en modo automático sirve cualquier análisis razonable; en manual se exige la profundidad elegida
  if (a && a.depth >= (settings.autoDepth ? 10 : settings.depth)) return a;
  const t = terminalResult(fen); if (t) { cache.set(k, t); return t; }
  return null;
}

let live = null; // info parcial de la posición mostrada
let pumping = false;
function nextNeeded() {
  const n = state.fens.length - 1, v = state.view;
  const order = [v, v - 1, n, n - 1];
  for (let i = n; i >= 0; i--) order.push(i);
  for (const i of order) if (i >= 0 && i <= n && !getAn(state.fens[i])) return state.fens[i];
  return null;
}
async function pump() {
  if (pumping || !engine || engine.failed) return;
  pumping = true;
  try {
    for (;;) {
      const fen = nextNeeded(); if (!fen) break;
      const total = state.fens.length; const done = state.fens.filter((f) => getAn(f)).length;
      setStatus(`Analizando… (${done}/${total} posiciones, profundidad ${settings.depth})`);
      const t0 = performance.now();
      const res = await engine.analyze(fen, settings.depth, (info) => {
        if (epd(state.fens[state.view]) === epd(fen) && info.depth >= 6) { live = { fen, ...info }; renderEval(); }
      });
      cache.set(epd(fen), res); live = null; saveCacheSoon();
      adaptDepth(performance.now() - t0);
      render();
    }
  } catch (e) { console.error(e); }
  pumping = false;
  setStatus('');
}
/* Modo automático: ajusta la profundidad para que cada análisis tarde ~0,7–2 s en este dispositivo */
const times = [];
function adaptDepth(ms) {
  if (!settings.autoDepth) return;
  times.push(ms); if (times.length > 3) times.shift();
  if (times.length < 3) return;
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  if (avg > 2000 && settings.depth > 10) { settings.depth -= 1; times.length = 0; saveSettings(); }
  else if (avg < 700 && settings.depth < 18) { settings.depth += 1; times.length = 0; saveSettings(); }
}
function setStatus(t) { $('#status').textContent = t; }

/* ================= clasificación de jugadas ================= */
function isSacrifice(fenAfter, mv) {
  if (mv.piece === 'p' || mv.piece === 'k' || mv.promotion) return false;
  const c = new Chess(fenAfter);
  const opp = c.turn();
  let minAtt = Infinity;
  for (const m of c.moves({ verbose: true })) if (m.to === mv.to && m.captured) minAtt = Math.min(minAtt, VAL[m.piece]);
  if (minAtt === Infinity) return false;
  const defended = c.isAttacked(mv.to, opp === 'w' ? 'b' : 'w');
  const net = (mv.captured ? VAL[mv.captured] : 0) - VAL[mv.piece] + (defended ? minAtt : 0);
  return net <= -2;
}

/* Devuelve un arreglo [null, r1, r2, ...] con el resultado de cada jugada (o null si falta análisis) */
function classifyAll() {
  const out = [null];
  let inBook = true;
  for (let i = 1; i < state.fens.length; i++) {
    const mv = state.moves[i - 1];
    const A = getAn(state.fens[i - 1]), B = getAn(state.fens[i]);
    const bk = bookIdx(state.fens[i]);
    inBook = inBook && bk !== undefined;
    if (inBook) { out.push({ cls: 'book', loss: 0, best: A && A.best }); continue; }
    if (!A || !B || !A.lines[0]) { out.push(null); continue; }
    const winBest = winPct(A.lines[0]);
    let winPlayed = 100 - winPct(B.lines[0]);
    const isBest = A.best === mv.uci;
    if (isBest) winPlayed = Math.max(winPlayed, winBest);
    // si la jugada es la 2ª línea del motor, usar esa evaluación (misma búsqueda, más coherente)
    else if (A.lines[1] && A.lines[1].pv[0] === mv.uci) winPlayed = winPct(A.lines[1]);
    const loss = Math.max(0, winBest - winPlayed);
    const legal = new Chess(state.fens[i - 1]).moves().length;
    let cls;
    if (isBest || legal === 1) cls = 'best';
    else if (loss <= 2) cls = 'excellent';
    else if (loss <= 5) cls = 'good';
    else if (loss <= 10) cls = 'inaccuracy';
    else if (loss <= 20) cls = 'mistake';
    else cls = 'blunder';

    const prev = out[i - 1];
    if ((cls === 'mistake' || cls === 'blunder') && prev && (prev.cls === 'mistake' || prev.cls === 'blunder') && winPlayed > 30) cls = 'miss';

    if (legal > 1 && loss <= 2 && winPlayed >= 45 && winBest <= 95 && isSacrifice(state.fens[i], mv)) cls = 'brilliant';
    else if (isBest && legal > 1 && A.lines[1] && winPlayed >= 40) {
      // "gran jugada": la única que mantiene el resultado; la segunda mejor deja la posición pareja o peor
      const second = winPct(A.lines[1]);
      const prevMv = state.moves[i - 2];
      const recapture = mv.captured && prevMv && prevMv.captured && prevMv.to === mv.to;
      const mates = mv.san.endsWith('#');
      if (winBest - second >= 12 && second <= 55 && !recapture && !mates) cls = 'great';
    }
    out.push({ cls, loss, best: A.best, winBest, winPlayed });
  }
  return out;
}
const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

function uciToSan(fen, uci) {
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; }
}
function evalText(fen, an) {
  if (!an || !an.lines[0]) return null;
  const l = an.lines[0]; const white = fen.split(' ')[1] === 'w';
  if (an.terminal === 'mate') return { txt: white ? '0-1' : '1-0', w: !white };
  if (l.mate != null) { const m = white ? l.mate : -l.mate; return { txt: (m > 0 ? 'M' : '-M') + Math.abs(m), w: m > 0 }; }
  const cp = (white ? l.cp : -l.cp) / 100;
  return { txt: (cp > 0 ? '+' : '') + cp.toFixed(cp >= 10 || cp <= -10 ? 0 : 1), w: cp >= 0 };
}

/* ================= render ================= */
const icon = (cls) => CLS[cls].icon;
let results = [null];

function sqXY(sq) {
  const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
  return state.flipped ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
}
function sqFromXY(x, y) {
  return state.flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y);
}

function render(anim) {
  results = classifyAll();
  document.body.classList.toggle('noEval', !settings.evalBar);
  $('#tgEval').setAttribute('aria-pressed', settings.evalBar);
  $('#tgArrows').setAttribute('aria-pressed', settings.arrows);
  renderBoard(anim); renderEval(); renderFeedback(); renderMoves(); renderOpening(); renderPlayers();
  $('#btnUndo').disabled = state.moves.length === 0;
  $('#btnPrev').disabled = state.view === 0;
  $('#btnNext').disabled = state.view === state.moves.length;
  pump();
}

function renderBoard(anim) {
  const fen = state.fens[state.view];
  const c = new Chess(fen);
  const last = state.view > 0 ? state.moves[state.view - 1] : null;
  const res = results[state.view];
  let dests = new Map();
  if (state.selected) for (const m of c.moves({ square: state.selected, verbose: true })) dests.set(m.to, !!m.captured || m.flags.includes('e'));
  const checkSq = c.inCheck() ? findKing(c, c.turn()) : null;
  let html = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const sq = sqFromXY(x, y);
    const f = FILES.indexOf(sq[0]), r = +sq[1];
    const cl = ['sq', (f + r) % 2 === 0 ? 'l' : 'd'];
    if (last && (sq === last.from || sq === last.to)) cl.push('last');
    if (sq === state.selected) cl.push('sel');
    if (sq === checkSq) cl.push('check');
    if (settings.dots && dests.has(sq)) cl.push(dests.get(sq) ? 'ring' : 'dot');
    let inner = '';
    const p = c.get(sq);
    if (p) inner += `<img src="pieces/${p.color}${p.type.toUpperCase()}.svg" alt="" draggable="false" data-sq="${sq}">`;
    if (settings.coords) {
      if (x === 0) inner += `<span class="coord r">${sq[1]}</span>`;
      if (y === 7) inner += `<span class="coord f">${sq[0]}</span>`;
    }
    if (last && res && sq === last.to) inner += `<div class="badge c-${res.cls}">${icon(res.cls)}</div>`;
    html += `<div class="${cl.join(' ')}" data-sq="${sq}">${inner}</div>`;
  }
  $('#squares').innerHTML = html;
  renderArrows(res);
  if (anim) animate(anim);
}

/* Desliza la(s) pieza(s) desde la casilla de origen */
function animate(list) {
  for (const [from, to] of list) {
    const img = $('#squares').querySelector(`img[data-sq="${to}"]`); if (!img) continue;
    const a = sqXY(from), b = sqXY(to);
    img.style.transform = `translate(${(a.x - b.x) * 100}%, ${(a.y - b.y) * 100}%)`;
    img.getBoundingClientRect();
    img.classList.add('anim');
    img.style.transform = '';
    img.addEventListener('transitionend', () => img.classList.remove('anim'), { once: true });
  }
}
function animOf(m, reverse) {
  if (!m) return null;
  const list = [[m.from, m.to]];
  if (m.san.startsWith('O-O')) {
    const r = m.from[1], long = m.san.startsWith('O-O-O');
    list.push(long ? ['a' + r, 'd' + r] : ['h' + r, 'f' + r]);
  }
  return reverse ? list.map(([a, b]) => [b, a]) : list;
}

/* Barras de jugador: turno, piezas capturadas y ventaja de material */
function renderPlayers() {
  const c = new Chess(state.fens[state.view]);
  const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  let mat = { w: 0, b: 0 };
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') { have[p.color][p.type]++; mat[p.color] += VAL[p.type]; }
  const bar = (color) => {
    const opp = color === 'w' ? 'b' : 'w';
    let caps = '', first = true;
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const n = Math.max(0, START[t] - have[opp][t]);
      for (let i = 0; i < n; i++) { caps += `<img src="pieces/${opp}${t.toUpperCase()}.svg" alt="" class="${i === 0 && !first ? 'gap' : ''}">`; }
      if (n) first = false;
    }
    const d = mat[color] - mat[opp];
    const name = color === 'w' ? 'Blancas' : 'Negras';
    return { html: `<span class="who"><span class="sw ${color}"></span>${name}</span><span class="caps">${caps}</span>${d > 0 ? `<span class="adv">+${d}</span>` : ''}`, turn: c.turn() === color && !c.isGameOver() };
  };
  const top = state.flipped ? 'w' : 'b', bot = state.flipped ? 'b' : 'w';
  for (const [id, col] of [['#pTop', top], ['#pBot', bot]]) {
    const r = bar(col); const el = $(id);
    el.innerHTML = r.html; el.classList.toggle('turn', r.turn);
  }
}
function findKing(c, color) {
  for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return null;
}

function arrowSvg(from, to, color, op) {
  const a = sqXY(from), b = sqXY(to);
  const x1 = a.x + .5, y1 = a.y + .5, x2 = b.x + .5, y2 = b.y + .5;
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len, px = -uy, py = ux;
  const w = .11, hw = .27, hl = .42, start = .2;
  const sx = x1 + ux * start, sy = y1 + uy * start;
  const ex = x2 - ux * hl, ey = y2 - uy * hl;
  const pts = [
    [sx + px * w, sy + py * w], [ex + px * w, ey + py * w], [ex + px * hw, ey + py * hw], [x2, y2],
    [ex - px * hw, ey - py * hw], [ex - px * w, ey - py * w], [sx - px * w, sy - py * w]];
  return `<polygon points="${pts.map((p) => p.map((n) => n.toFixed(3)).join(',')).join(' ')}" fill="${color}" opacity="${op}"/>`;
}
function renderArrows(res) {
  let h = '';
  if (settings.arrows && res && BAD.has(res.cls) && res.best) {
    h += arrowSvg(res.best.slice(0, 2), res.best.slice(2, 4), '#81b64c', .85);
  }
  $('#arrowLayer').innerHTML = h;
}

function renderEval() {
  const fen = state.fens[state.view];
  let an = getAn(fen);
  if (!an && live && epd(live.fen) === epd(fen)) an = { lines: [live.line] };
  const bar = $('#evalBar'), fill = $('#evalFill'), txt = $('#evalText');
  bar.classList.toggle('flipped', state.flipped);
  if (!an) return;
  const white = fen.split(' ')[1] === 'w';
  let w = winPct(an.lines[0]); if (!white) w = 100 - w;
  if (an.terminal === 'mate') w = white ? 0 : 100;
  if (an.terminal === 'draw') w = 50;
  fill.style.height = w + '%';
  const e = evalText(fen, an);
  if (e) {
    txt.textContent = e.txt.replace('+', '');
    // el texto va del lado del bando que está mejor
    const whiteSideBottom = !state.flipped;
    const atBottom = e.w ? whiteSideBottom : !whiteSideBottom;
    txt.className = atBottom ? 'bottom' : 'top';
    txt.style.color = e.w ? '#403d39' : '#fff';
  }
}

function renderFeedback() {
  const fb = $('#feedback');
  const v = state.view;
  const c = new Chess(state.fens[v]);
  let over = '';
  if (c.isCheckmate()) over = `Jaque mate · ganan ${c.turn() === 'w' ? 'negras' : 'blancas'}`;
  else if (c.isStalemate()) over = 'Tablas por ahogado';
  else if (c.isInsufficientMaterial()) over = 'Tablas por material insuficiente';
  else if (v === state.moves.length && state.game.isThreefoldRepetition()) over = 'Tablas por triple repetición';
  else if (c.isDrawByFiftyMoves()) over = 'Tablas por la regla de 50 jugadas';

  if (v === 0) {
    fb.innerHTML = `<div class="txt">Mové una pieza para empezar. Jugás con ambos colores.<div class="sub">Cada jugada se analiza con Stockfish en el teléfono.</div></div>`;
    return;
  }
  const mv = state.moves[v - 1];
  const res = results[v];
  const num = state.fens[v - 1].split(' ')[5] + (mv.color === 'w' ? '.' : '…');
  const an = getAn(state.fens[v]);
  const e = evalText(state.fens[v], an);
  const evHtml = e ? `<span class="ev ${e.w ? 'w' : ''}">${e.txt}</span>` : '';
  if (!res) {
    fb.innerHTML = `<div class="ic pending" style="background:#3a3734">…</div><div class="txt">${num} ${figHtml(mv.san, mv.color)}<div class="sub">${over || 'Analizando la jugada…'}</div></div>${evHtml}`;
    return;
  }
  let sub = '';
  if (res.cls !== 'book' && res.cls !== 'best' && res.cls !== 'brilliant' && res.cls !== 'great' && res.best && res.best !== mv.uci) {
    sub = `La mejor era <b>${figHtml(uciToSan(state.fens[v - 1], res.best), mv.color)}</b>`;
  } else if (res.cls === 'book') {
    const name = openingName(v);
    sub = name ? name : 'Teoría de aperturas';
  }
  if (over) sub = over + (sub ? ' · ' + sub : '');
  fb.innerHTML = `<div class="ic c-${res.cls}">${icon(res.cls)}</div>
    <div class="txt"><b>${num} ${figHtml(mv.san, mv.color)}</b> <span class="t-${res.cls}">${CLS[res.cls].phrase}</span><div class="sub">${sub}</div></div>${evHtml}`;
}

function renderMoves() {
  let h = '';
  for (let i = 0; i < state.moves.length; i++) {
    const m = state.moves[i];
    const n = state.fens[i].split(' ')[5];
    const res = results[i + 1];
    const mi = res ? `<span class="mi c-${res.cls}">${icon(res.cls)}</span>` : '<span class="mi pending"></span>';
    const cell = `<span class="mv ${state.view === i + 1 ? 'cur' : ''}" data-i="${i + 1}">${mi}<span class="ellipsis">${figHtml(m.san, m.color)}</span></span>`;
    if (m.color === 'w') h += `<div class="mp"><span class="mn">${n}.</span>${cell}</div>`;
    else if (i === 0) h += `<div class="mp"><span class="mn">${n}.</span><span class="mv">…</span></div><div class="mp">${cell}</div>`;
    else h += `<div class="mp">${cell}</div>`;
  }
  const el = $('#moves');
  el.innerHTML = h;
  const cur = el.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}

function openingName(v) {
  if (!book) return '';
  for (let i = v; i >= 0; i--) { const k = bookIdx(state.fens[i]); if (k !== undefined && k >= 0) return book.names[k]; }
  return '';
}
function renderOpening() {
  const n = openingName(state.view);
  $('#opening').innerHTML = n ? `<b>${n.slice(0, 3)}</b> ${n.slice(4)}` : (state.view === 0 ? 'Posición inicial' : '');
}

/* ================= sonido ================= */
let actx = null;
function tone(freq, dur, type = 'triangle', vol = .18, delay = 0) {
  if (!settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime + delay;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * .6, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
  } catch {}
}
function moveSound(m, c) {
  if (c.isCheckmate()) { tone(660, .15); tone(880, .3, 'sine', .2, .12); }
  else if (c.inCheck()) tone(900, .14, 'square', .08);
  else if (m.captured) tone(260, .12, 'square', .1);
  else tone(520, .07);
}

/* ================= interacción con el tablero ================= */
function makeMove(from, to, promotion, doAnim = true) {
  // si se está viendo una posición anterior, se corta la partida desde ahí
  if (state.view < state.moves.length) rebuild(state.startFen, state.moves.slice(0, state.view).map((m) => m.uci));
  let m;
  try { m = state.game.move({ from, to, promotion }); } catch { return false; }
  state.moves.push(moveRec(m)); state.fens.push(state.game.fen()); state.view = state.moves.length;
  state.selected = null;
  moveSound(m, state.game);
  saveGame(); render(doAnim ? animOf(state.moves[state.moves.length - 1]) : null);
  watchForBlunder(state.view);
  return true;
}

function watchForBlunder(idx) {
  // vibrar cuando la jugada recién hecha queda clasificada como error grave
  const check = () => {
    if (idx !== state.moves.length) return;
    const r = results[idx];
    if (!r) return setTimeout(check, 300);
    if (r.cls === 'blunder' && settings.vibrate && navigator.vibrate) navigator.vibrate([70, 50, 70]);
  };
  setTimeout(check, 300);
}

function needsPromotion(from, to) {
  const c = new Chess(state.fens[state.view]);
  return c.moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion);
}
function tryMove(from, to, doAnim = true) {
  if (needsPromotion(from, to)) return askPromotion(from, to);
  makeMove(from, to, undefined, doAnim);
}
function askPromotion(from, to) {
  const color = new Chess(state.fens[state.view]).turn();
  const box = $('#promo');
  box.innerHTML = ['q', 'r', 'b', 'n'].map((p) => `<button data-p="${p}"><img src="pieces/${color}${p.toUpperCase()}.svg" alt=""></button>`).join('');
  box.hidden = false;
  box.onclick = (e) => {
    const b = e.target.closest('button'); box.hidden = true;
    if (b) makeMove(from, to, b.dataset.p, false); else { state.selected = null; render(); }
  };
}

const boardEl = $('#board');
let drag = null;
function squareAt(cx, cy) {
  const r = $('#squares').getBoundingClientRect();
  const x = Math.floor((cx - r.left) / (r.width / 8)), y = Math.floor((cy - r.top) / (r.height / 8));
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  return sqFromXY(x, y);
}
function legalFrom(sq) {
  const c = new Chess(state.fens[state.view]);
  return c.moves({ square: sq, verbose: true }).map((m) => m.to);
}
boardEl.addEventListener('pointerdown', (e) => {
  if (!$('#promo').hidden) return;
  const sq = squareAt(e.clientX, e.clientY); if (!sq) return;
  const c = new Chess(state.fens[state.view]);
  if (state.selected && state.selected !== sq && legalFrom(state.selected).includes(sq)) { tryMove(state.selected, sq); return; }
  const p = c.get(sq);
  if (p && p.color === c.turn() && !c.isGameOver()) {
    const wasSelected = state.selected === sq;
    state.selected = sq; renderBoard();
    drag = { from: sq, x: e.clientX, y: e.clientY, moved: false, wasSelected, touch: e.pointerType === 'touch', img: `pieces/${p.color}${p.type.toUpperCase()}.svg` };
    boardEl.setPointerCapture(e.pointerId);
  } else { state.selected = null; renderBoard(); }
});
boardEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
  if (!drag.moved) {
    drag.moved = true;
    const g = document.createElement('img'); g.id = 'ghost'; g.src = drag.img; if (drag.touch) g.classList.add('touch'); document.body.appendChild(g); drag.ghost = g;
    const orig = boardEl.querySelector(`img[data-sq="${drag.from}"]`); if (orig) orig.classList.add('ghosted');
  }
  drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
  // marcar la casilla sobre la que se va a soltar
  const over = squareAt(e.clientX, e.clientY);
  if (over !== drag.over) {
    boardEl.querySelector('.sq.hover')?.classList.remove('hover');
    if (over) boardEl.querySelector(`.sq[data-sq="${over}"]`)?.classList.add('hover');
    drag.over = over;
  }
});
function endDrag(e) {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.ghost) d.ghost.remove();
  const sq = e ? squareAt(e.clientX, e.clientY) : null;
  if (d.moved) {
    if (sq && sq !== d.from && legalFrom(d.from).includes(sq)) { tryMove(d.from, sq, false); return; }
    renderBoard();
  } else if (d.wasSelected) { state.selected = null; renderBoard(); }
}
boardEl.addEventListener('pointerup', endDrag);
boardEl.addEventListener('pointercancel', () => endDrag(null));
boardEl.addEventListener('contextmenu', (e) => e.preventDefault());

/* ================= botones ================= */
function goto(v) {
  v = Math.max(0, Math.min(state.moves.length, v));
  const anim = v === state.view + 1 ? animOf(state.moves[v - 1]) : v === state.view - 1 ? animOf(state.moves[v], true) : null;
  state.view = v; state.selected = null; live = null; render(anim);
}
$('#btnUndo').onclick = () => {
  if (!state.moves.length) return;
  const last = state.moves[state.moves.length - 1], atEnd = state.view === state.moves.length;
  rebuild(state.startFen, state.moves.slice(0, -1).map((m) => m.uci));
  state.selected = null; saveGame(); render(atEnd ? animOf(last, true) : null);
};
$('#btnPrev').onclick = () => goto(state.view - 1);
$('#btnNext').onclick = () => goto(state.view + 1);
$('#btnFlip').onclick = () => { state.flipped = !state.flipped; saveGame(); render(); };
$('#btnReset').onclick = () => {
  if (state.moves.length && !confirm('¿Empezar una partida nueva desde la posición inicial?')) return;
  rebuild(START_FEN, []); state.selected = null; saveGame(); render();
};
$('#moves').addEventListener('click', (e) => { const m = e.target.closest('.mv[data-i]'); if (m) goto(+m.dataset.i); });
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft') goto(state.view - 1);
  if (e.key === 'ArrowRight') goto(state.view + 1);
});

$('#tgEval').onclick = () => { settings.evalBar = !settings.evalBar; saveSettings(); render(); };
$('#tgArrows').onclick = () => { settings.arrows = !settings.arrows; saveSettings(); render(); };

document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
});

/* ajustes */
const binds = { setEval: 'evalBar', setArrows: 'arrows', setDots: 'dots', setCoords: 'coords', setSound: 'sound', setVibrate: 'vibrate' };
$('#btnSettings').onclick = () => {
  $('#setDepth').value = settings.autoDepth ? 'auto' : String(settings.depth);
  if (!$('#setDepth').value) { $('#setDepth').value = '15'; }
  $('#autoInfo').textContent = settings.autoDepth ? `Ahora usa profundidad ${settings.depth}, ajustada a la velocidad de este dispositivo.` : '';
  for (const [id, k] of Object.entries(binds)) $('#' + id).checked = settings[k];
  $('#dlgSettings').showModal();
};
$('#setDepth').onchange = (e) => {
  const v = e.target.value;
  if (v === 'auto') { settings.autoDepth = true; } else { settings.autoDepth = false; settings.depth = +v; }
  $('#autoInfo').textContent = settings.autoDepth ? `Ahora usa profundidad ${settings.depth}, ajustada a la velocidad de este dispositivo.` : '';
  saveSettings(); render();
};
for (const [id, k] of Object.entries(binds)) $('#' + id).onchange = (e) => { settings[k] = e.target.checked; saveSettings(); render(); };

/* PGN */
function exportPgn() {
  const d = new Date();
  const c = new Chess(state.fens[state.fens.length - 1]);
  let result = '*';
  if (c.isCheckmate()) result = c.turn() === 'w' ? '0-1' : '1-0';
  else if (c.isDraw() || (state.game && state.game.isThreefoldRepetition())) result = '1/2-1/2';
  const head = {
    Event: 'Análisis', Site: 'Ajedrez PWA', Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
    White: 'Blancas', Black: 'Negras', Result: result,
  };
  const op = openingName(state.moves.length); if (op) { head.ECO = op.slice(0, 3); head.Opening = op.slice(4); }
  if (state.startFen !== START_FEN) { head.SetUp = '1'; head.FEN = state.startFen; }
  let s = Object.entries(head).map(([k, v]) => `[${k} "${v}"]`).join('\n') + '\n\n';
  const blackFirst = state.startFen.split(' ')[1] === 'b';
  const fullmove0 = +state.startFen.split(' ')[5] || 1;
  const parts = [];
  state.moves.forEach((m, i) => {
    const num = fullmove0 + Math.floor((i + (blackFirst ? 1 : 0)) / 2);
    if (m.color === 'w') parts.push(num + '.');
    else if (i === 0) parts.push(num + '...');
    const r = results[i + 1];
    parts.push(m.san + (r && NAG[r.cls] ? NAG[r.cls] : ''));
    if (r) {
      let cm = CLS[r.cls].name;
      if (BAD.has(r.cls) && r.best) cm += '. Mejor: ' + uciToSan(state.fens[i], r.best);
      parts.push(`{${cm}}`);
    }
  });
  parts.push(result);
  // cortar líneas a ~80 caracteres
  let line = '', outp = '';
  for (const p of parts) { if ((line + ' ' + p).length > 80) { outp += line.trim() + '\n'; line = ''; } line += ' ' + p; }
  return s + outp + line.trim() + '\n';
}
$('#btnPgn').onclick = () => { $('#pgnText').value = exportPgn(); $('#pgnMsg').textContent = 'Para importar, pegá una partida en el cuadro y tocá "Importar lo pegado".'; $('#dlgPgn').showModal(); };
$('#pgnCopy').onclick = async () => {
  const t = $('#pgnText');
  try { await navigator.clipboard.writeText(t.value); $('#pgnMsg').textContent = 'Copiado al portapapeles.'; }
  catch { t.select(); document.execCommand('copy'); $('#pgnMsg').textContent = 'Copiado.'; }
};
$('#pgnImport').onclick = () => {
  const txt = $('#pgnText').value.trim();
  const c = new Chess();
  try { c.loadPgn(txt); } catch (err) { $('#pgnMsg').textContent = 'No pude leer ese PGN: ' + (err.message || err); return; }
  const hdr = c.getHeaders();
  const hist = c.history({ verbose: true });
  rebuild(hdr.FEN || START_FEN, hist.map((m) => m.from + m.to + (m.promotion || '')));
  state.selected = null; saveGame(); render();
  $('#dlgPgn').close();
};

/* Resumen */
function evalGraph() {
  const n = state.fens.length - 1; if (n < 1) return '';
  const W = 300, H = 96;
  const pts = state.fens.map((f, i) => {
    const an = getAn(f); if (!an) return null;
    let w = winPct(an.lines[0]); if (f.split(' ')[1] === 'b') w = 100 - w;
    if (an.terminal === 'mate') w = f.split(' ')[1] === 'w' ? 0 : 100;
    return [i * W / n, H - w * H / 100];
  });
  let last = [0, H / 2]; const P = pts.map((p) => (last = p || last));
  const line = P.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' ');
  let dots = '';
  results.forEach((r, i) => { if (r && (r.cls === 'blunder' || r.cls === 'mistake' || r.cls === 'miss' || r.cls === 'brilliant' || r.cls === 'great')) {
    dots += `<circle cx="${P[i][0].toFixed(1)}" cy="${P[i][1].toFixed(1)}" r="3.2" class="gd c-${r.cls}" />`; } });
  const cur = (state.view * W / n).toFixed(1);
  return `<svg class="graph" id="graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <polygon points="0,${H} ${line} ${W},${H}" fill="#f0efe9"/>
    <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-width=".6" stroke-dasharray="3 3"/>
    <line x1="${cur}" y1="0" x2="${cur}" y2="${H}" stroke="#81b64c" stroke-width="1.5"/>
    ${dots}</svg><p class="small" style="margin:-6px 0 10px">Tocá el gráfico para ir a esa jugada.</p>`;
}
$('#summaryBody').addEventListener('click', (e) => {
  const g = e.target.closest('#graph'); if (!g) return;
  const r = g.getBoundingClientRect();
  const n = state.fens.length - 1;
  goto(Math.round((e.clientX - r.left) / r.width * n));
  $('#dlgSummary').close();
});
$('#btnSummary').onclick = () => {
  const cnt = { w: {}, b: {} }, acc = { w: [], b: [] };
  let pending = 0;
  state.moves.forEach((m, i) => {
    const r = results[i + 1];
    if (!r) { pending++; return; }
    cnt[m.color][r.cls] = (cnt[m.color][r.cls] || 0) + 1;
    if (r.cls !== 'book') acc[m.color].push(moveAccuracy(r.loss));
  });
  const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '—');
  let h = `<div class="acc"><div class="w"><div class="n">${avg(acc.w)}</div><div class="l">Precisión blancas</div></div>
           <div class="b"><div class="n">${avg(acc.b)}</div><div class="l">Precisión negras</div></div></div>`;
  h += evalGraph();
  h += '<table class="cls"><tr><td></td><td class="num">♔</td><td class="num">♚</td></tr>';
  for (const k of CLS_ORDER) {
    h += `<tr><td><span class="mi c-${k}">${icon(k)}</span><span class="t-${k}">${CLS[k].name}</span></td><td class="num">${cnt.w[k] || 0}</td><td class="num">${cnt.b[k] || 0}</td></tr>`;
  }
  h += '</table>';
  if (pending) h += `<p class="small">Todavía faltan analizar ${pending} jugada(s).</p>`;
  if (!state.moves.length) h = '<p>Todavía no hay jugadas.</p>';
  $('#summaryBody').innerHTML = h;
  $('#dlgSummary').showModal();
};

/* ================= inicio ================= */
render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // cuando se instala una versión nueva de la app, recargar para usarla
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
}
