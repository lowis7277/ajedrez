import { Chess } from './lib/chess.js';
import { explain } from './explain.js';

/* ================= utilidades ================= */
const $ = (s) => document.querySelector(s);
const FILES = 'abcdefgh';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// En la notación se usan siempre las piezas blancas: se leen mejor sobre el fondo oscuro
const figHtml = (san) => san
  .replace(/^([KQRBN])/, (m) => `<img class="fig" src="pieces/w${m}.svg" alt="${m}">`)
  .replace(/=([QRBN])/, (_, m) => `=<img class="fig" src="pieces/w${m}.svg" alt="${m}">`);
const fmt = (san) => `<b class="san">${figHtml(san)}</b>`;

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
const icon = (cls) => CLS[cls].icon;
function clsByLoss(loss) {
  return loss <= 2 ? 'excellent' : loss <= 5 ? 'good' : loss <= 10 ? 'inaccuracy' : loss <= 20 ? 'mistake' : 'blunder';
}

/* ================= ajustes y almacenamiento ================= */
const LS = { settings: 'ajedrez.settings', game: 'ajedrez.game', cache: 'ajedrez.cache', history: 'ajedrez.history', srs: 'ajedrez.srs', installHint: 'ajedrez.installHint' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const settings = Object.assign(
  { depth: 14, autoDepth: true, evalBar: true, arrows: true, dots: true, coords: true, sound: true, vibrate: true },
  load(LS.settings, {}));
const saveSettings = () => store(LS.settings, settings);

let cache = new Map(Object.entries(load(LS.cache, {})));
let cacheTimer = 0;
function saveCacheSoon() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    // solo se guardan las posiciones de la partida actual (y de la línea principal si hay variante)
    const keep = {};
    const fens = [...state.fens, ...(state.main ? state.main.fens : [])];
    for (const f of fens) { const k = epd(f); if (cache.has(k)) keep[k] = cache.get(k); }
    store(LS.cache, keep);
  }, 400);
}

/* ================= estado ================= */
const state = {
  id: newId(), created: Date.now(), startFen: START_FEN, moves: [], fens: [START_FEN], view: 0, flipped: false, selected: null, game: null,
  mode: 'free',      // 'free' | 'bot' | 'trainer'
  bot: null,         // { color, level }
  main: null,        // línea principal guardada mientras se explora una variante: { moves:[uci], fens:[], base }
  retry: null,       // reintento de una jugada
  preview: null,     // vista de una línea del motor
  edit: null,        // editor de posición
  trainer: null,     // entrenador de aperturas
};

const moveRec = (m) => ({ uci: m.from + m.to + (m.promotion || ''), san: m.san, from: m.from, to: m.to, color: m.color, piece: m.piece, captured: m.captured, promotion: m.promotion });
function buildLine(startFen, ucis) {
  const g = new Chess(startFen); const moves = [], fens = [g.fen()];
  for (const u of ucis) {
    let m; try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    moves.push(moveRec(m)); fens.push(g.fen());
  }
  return { g, moves, fens };
}
function rebuild(startFen, ucis) {
  const L = buildLine(startFen, ucis);
  state.startFen = L.fens[0]; state.moves = L.moves; state.fens = L.fens; state.game = L.g; state.view = L.moves.length;
}
const ucisOf = (moves) => moves.map((m) => m.uci);

function gameResult(fen, g) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? '0-1' : '1-0';
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isDrawByFiftyMoves() || (g && g.isThreefoldRepetition())) return '1/2-1/2';
  return '*';
}

function saveGame() {
  if (state.mode === 'trainer') return; // el entrenamiento no pisa la partida guardada
  const mainUcis = state.main ? state.main.moves : ucisOf(state.moves);
  store(LS.game, { id: state.id, created: state.created, startFen: state.startFen, moves: mainUcis, flipped: state.flipped, mode: state.mode, bot: state.bot,
    variation: state.main ? { base: state.main.base, moves: ucisOf(state.moves) } : null });
  saveHistory();
}

/* ================= historial ================= */
function saveHistory() {
  if (state.mode === 'trainer') return;
  const ucis = state.main ? state.main.moves : ucisOf(state.moves);
  if (!ucis.length) return;
  const L = state.main ? buildLine(state.startFen, ucis) : { fens: state.fens, g: state.game };
  const hist = load(LS.history, []);
  const acc = accuracies();
  const entry = {
    id: state.id, created: state.created, updated: Date.now(), startFen: state.startFen, moves: ucis,
    mode: state.mode, bot: state.bot, flipped: state.flipped,
    opening: openingNameOf(L.fens, L.fens.length - 1), result: gameResult(L.fens[L.fens.length - 1], L.g), acc,
  };
  const i = hist.findIndex((h) => h.id === state.id);
  if (i >= 0) hist[i] = entry; else hist.unshift(entry);
  hist.sort((a, b) => b.updated - a.updated);
  store(LS.history, hist.slice(0, 150));
}

/* ================= libro de aperturas ================= */
let book = null;
fetch('book.json').then((r) => r.json()).then((b) => { book = b; render(); }).catch(() => {});
const bookIdx = (fen) => (book ? book.pos[fnv(epd(fen))] : undefined);
function openingNameOf(fens, v) {
  if (!book) return '';
  for (let i = v; i >= 0; i--) { const k = bookIdx(fens[i]); if (k !== undefined && k >= 0) return book.names[k]; }
  return '';
}
const openingName = (v) => openingNameOf(state.fens, v);

/* ================= motor ================= */
class Engine {
  constructor(url, multipv) {
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.w = new Worker(url);
    this.w.onmessage = (e) => { const l = String(e.data); for (const f of [...this.listeners]) f(l); };
    this.w.onerror = () => { this.failed = true; setStatus('No se pudo cargar el motor'); };
    this.ready = this.init(multipv);
  }
  send(c) { this.w.postMessage(c); }
  waitFor(pred, onLine) {
    return new Promise((res) => {
      const f = (l) => { onLine && onLine(l); if (pred(l)) { this.listeners.delete(f); res(l); } };
      this.listeners.add(f);
    });
  }
  async init(multipv) {
    this.send('uci'); await this.waitFor((l) => l === 'uciok');
    this.send('setoption name Hash value 32');
    this.send('setoption name MultiPV value ' + multipv);
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
  }
  /* Las búsquedas se encolan: el motor atiende una por vez */
  run(job) { const p = this.queue.then(job, job); this.queue = p.catch(() => {}); return p; }
  analyze(fen, depth, onInfo) {
    return this.run(async () => {
      await this.ready;
      const lines = [];
      const parse = (l) => {
        if (!l.startsWith('info ') || !l.includes(' pv ') || l.includes('bound')) return;
        const t = l.split(' ');
        const g = (k) => { const i = t.indexOf(k); return i < 0 ? null : t[i + 1]; };
        const d = +g('depth'); const mpv = +(g('multipv') || 1);
        const si = t.indexOf('score'); const type = t[si + 1]; const v = +t[si + 2];
        const pv = t.slice(t.indexOf('pv') + 1, t.indexOf('pv') + 11);
        lines[mpv - 1] = type === 'mate' ? { d, mate: v, pv } : { d, cp: v, pv };
        if (mpv === 1 && onInfo) onInfo({ depth: d, line: lines[0] });
      };
      this.send('ucinewgame'); // resultados reproducibles: mismo análisis para la misma posición
      this.send('position fen ' + fen);
      this.send('go depth ' + depth);
      const bm = await this.waitFor((l) => l.startsWith('bestmove'), parse);
      const best = bm.split(' ')[1];
      const out = lines.filter(Boolean).map((x) => (x.mate != null ? { mate: x.mate, pv: x.pv } : { cp: x.cp, pv: x.pv }));
      if (out[0] && best && best !== '(none)' && out[0].pv[0] !== best) out[0].pv = [best];
      return { depth, best: best === '(none)' ? null : best, lines: out };
    });
  }
  /* Jugada del motor rival con un nivel de dificultad */
  play(fen, lv) {
    return this.run(async () => {
      await this.ready;
      this.send('setoption name Skill Level value ' + lv.skill);
      this.send('position fen ' + fen);
      this.send(`go depth ${lv.depth} movetime ${lv.time}`);
      const bm = await this.waitFor((l) => l.startsWith('bestmove'));
      const best = bm.split(' ')[1];
      return best && best !== '(none)' ? best : null;
    });
  }
}

const ENGINE_URL = 'engine/stockfish-18-lite-single.js';
let engine = null;
try { engine = new Engine(ENGINE_URL, 2); } catch { setStatus('Tu navegador no soporta el motor'); }
let botEngine = null; // se crea al jugar contra Stockfish
const LEVELS = [
  null,
  { name: 'Principiante', elo: '~600', skill: 0, depth: 1, time: 50 },
  { name: 'Novato', elo: '~900', skill: 2, depth: 2, time: 80 },
  { name: 'Aficionado', elo: '~1100', skill: 5, depth: 4, time: 150 },
  { name: 'Club', elo: '~1300', skill: 8, depth: 6, time: 250 },
  { name: 'Intermedio', elo: '~1500', skill: 11, depth: 8, time: 400 },
  { name: 'Avanzado', elo: '~1800', skill: 14, depth: 11, time: 700 },
  { name: 'Experto', elo: '~2100', skill: 17, depth: 14, time: 1000 },
  { name: 'Máximo', elo: '2600+', skill: 20, depth: 18, time: 1500 },
];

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
async function analyzeNow(fen) {
  const a = getAn(fen); if (a) return a;
  const res = await engine.analyze(fen, settings.depth);
  cache.set(epd(fen), res); saveCacheSoon();
  return res;
}

let live = null; // info parcial de la posición mostrada
let pumping = false;
function nextNeeded() {
  if (state.mode === 'trainer' || state.edit) return null;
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
  if (!botThinking) setStatus('');
  saveHistory();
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

/* Clasifica una jugada a partir de los análisis antes (A) y después (B) */
function classifyMove(mv, fenBefore, fenAfter, A, B, prev, prevMv) {
  const winBest = winPct(A.lines[0]);
  let winPlayed = 100 - winPct(B.lines[0]);
  const isBest = A.best === mv.uci;
  if (isBest) winPlayed = Math.max(winPlayed, winBest);
  // si la jugada es la 2ª línea del motor, usar esa evaluación (misma búsqueda, más coherente)
  else if (A.lines[1] && A.lines[1].pv[0] === mv.uci) winPlayed = winPct(A.lines[1]);
  const loss = Math.max(0, winBest - winPlayed);
  const legal = new Chess(fenBefore).moves().length;
  let cls = isBest || legal === 1 ? 'best' : clsByLoss(loss);
  if ((cls === 'mistake' || cls === 'blunder') && prev && (prev.cls === 'mistake' || prev.cls === 'blunder') && winPlayed > 30) cls = 'miss';
  if (legal > 1 && loss <= 2 && winPlayed >= 45 && winBest <= 95 && isSacrifice(fenAfter, mv)) cls = 'brilliant';
  else if (isBest && legal > 1 && A.lines[1] && winPlayed >= 40) {
    // "gran jugada": la única que mantiene el resultado; la segunda mejor deja la posición pareja o peor
    const second = winPct(A.lines[1]);
    const recapture = mv.captured && prevMv && prevMv.captured && prevMv.to === mv.to;
    if (winBest - second >= 12 && second <= 55 && !recapture && !mv.san.endsWith('#')) cls = 'great';
  }
  return { cls, loss, best: A.best, winBest, winPlayed };
}

/* Devuelve [null, r1, r2, ...] con el resultado de cada jugada (o null si falta análisis) */
function classifyAll() {
  const out = [null];
  if (state.mode === 'trainer') return out.concat(state.moves.map(() => null));
  let inBook = true;
  for (let i = 1; i < state.fens.length; i++) {
    const mv = state.moves[i - 1];
    const A = getAn(state.fens[i - 1]), B = getAn(state.fens[i]);
    inBook = inBook && bookIdx(state.fens[i]) !== undefined && state.startFen === START_FEN;
    if (inBook) { out.push({ cls: 'book', loss: 0, best: A && A.best }); continue; }
    if (!A || !B || !A.lines[0]) { out.push(null); continue; }
    out.push(classifyMove(mv, state.fens[i - 1], state.fens[i], A, B, out[i - 1], state.moves[i - 2]));
  }
  return out;
}
const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
function accuracies() {
  const acc = { w: [], b: [] };
  state.moves.forEach((m, i) => { const r = results[i + 1]; if (r && r.cls !== 'book') acc[m.color].push(moveAccuracy(r.loss)); });
  const avg = (a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null);
  return { w: avg(acc.w), b: avg(acc.b) };
}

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

/* Explicación de la jugada v (con caché) */
const explCache = new Map();
function explainMove(v) {
  const res = results[v]; if (!res) return null;
  const mv = state.moves[v - 1];
  const key = epd(state.fens[v - 1]) + mv.uci + res.cls + (state.moves[v - 2] ? state.moves[v - 2].uci : '');
  if (explCache.has(key)) return explCache.get(key);
  let e = null;
  try {
    e = explain({ fenBefore: state.fens[v - 1], fenAfter: state.fens[v], mv, res, A: getAn(state.fens[v - 1]), B: getAn(state.fens[v]),
      opening: openingName(v), ply: v, prevMove: state.moves[v - 2] }, fmt);
  } catch (err) { console.error(err); }
  explCache.set(key, e);
  return e;
}

/* ================= render ================= */
let results = [null];

function sqXY(sq) {
  const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
  return state.flipped ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
}
function sqFromXY(x, y) {
  return state.flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y);
}

/* Qué se ve en el tablero según el modo actual */
function boardView() {
  if (state.edit) return { fen: editFen(), last: null, badge: null, arrows: [], interactive: 'edit' };
  if (state.preview) {
    const p = state.preview;
    const nxt = p.moves[p.k];
    return { fen: p.fens[p.k], last: p.k ? p.moves[p.k - 1] : null, badge: null, arrows: nxt ? [[nxt.from, nxt.to, '#5b9bd5']] : [], interactive: false };
  }
  if (state.retry) {
    const r = state.retry;
    const arrows = r.status === 'solution' && r.best ? [[r.best.slice(0, 2), r.best.slice(2, 4), '#81b64c']] : [];
    if (r.attempt) return { fen: r.afterFen, last: r.attempt, badge: r.result ? r.result.cls : null, arrows, interactive: false };
    return { fen: r.fen, last: null, badge: null, arrows, interactive: r.status === 'waiting' };
  }
  const v = state.view;
  const res = results[v];
  const arrows = [];
  if (state.trainer) {
    const t = state.trainer;
    if (t.hint) arrows.push([t.hint.slice(0, 2), t.hint.slice(2, 4), '#5b9bd5']);
  } else if (settings.arrows && res && BAD.has(res.cls) && res.best) arrows.push([res.best.slice(0, 2), res.best.slice(2, 4), '#81b64c']);
  return { fen: state.fens[v], last: v > 0 ? state.moves[v - 1] : null, badge: res ? res.cls : null, arrows, interactive: true };
}
let BV = null;

function render(anim) {
  results = classifyAll();
  BV = boardView();
  document.body.classList.toggle('noEval', !settings.evalBar || state.mode === 'trainer' || !!state.edit);
  document.body.classList.toggle('editing', !!state.edit);
  $('#tgEval').setAttribute('aria-pressed', settings.evalBar);
  $('#tgArrows').setAttribute('aria-pressed', settings.arrows);
  renderBoard(anim); renderEval(); renderBanner(); renderFeedback(); renderMoves(); renderOpening(); renderPlayers();
  const locked = !!(state.retry || state.edit || state.trainer);
  $('#btnUndo').disabled = locked || state.moves.length === 0 || state.mode === 'trainer';
  $('#btnPrev').disabled = state.preview ? state.preview.k === 0 : locked || state.view === 0;
  $('#btnNext').disabled = state.preview ? state.preview.k === state.preview.moves.length : locked || state.view === state.moves.length;
  $('#btnSummary').disabled = state.mode === 'trainer';
  pump();
  maybeBotMove();
}

function placement(fen) {
  const map = {}; const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, i) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { map[FILES[f] + (8 - i)] = { color: ch === ch.toUpperCase() ? 'w' : 'b', type: ch.toLowerCase() }; f++; } } });
  return map;
}
function renderBoard(anim) {
  const { fen, last, badge, arrows } = BV;
  let c = null; if (!state.edit) { try { c = new Chess(fen); } catch {} }
  const pieces = placement(fen);
  let dests = new Map();
  if (c && state.selected && BV.interactive === true) for (const m of c.moves({ square: state.selected, verbose: true })) dests.set(m.to, !!m.captured || m.flags.includes('e'));
  const checkSq = c && c.inCheck() ? findKing(c, c.turn()) : null;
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
    const p = pieces[sq];
    if (p) inner += `<img src="pieces/${p.color}${p.type.toUpperCase()}.svg" alt="" draggable="false" data-sq="${sq}">`;
    if (settings.coords) {
      if (x === 0) inner += `<span class="coord r">${sq[1]}</span>`;
      if (y === 7) inner += `<span class="coord f">${sq[0]}</span>`;
    }
    if (last && badge && sq === last.to) inner += `<div class="badge c-${badge}">${icon(badge)}</div>`;
    html += `<div class="${cl.join(' ')}" data-sq="${sq}">${inner}</div>`;
  }
  $('#squares').innerHTML = html;
  $('#arrowLayer').innerHTML = arrows.map(([a, b, col]) => arrowSvg(a, b, col, .85)).join('');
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

/* Barras de jugador: nombre, turno, piezas capturadas y ventaja de material */
function playerName(color) {
  if (state.mode === 'bot' && state.bot) return color === state.bot.color ? `Stockfish · nivel ${state.bot.level}` : 'Vos';
  if (state.mode === 'trainer' && state.trainer) return color === state.trainer.color ? 'Vos' : 'Teoría';
  return color === 'w' ? 'Blancas' : 'Negras';
}
function renderPlayers() {
  const fen = BV.fen;
  let c; try { c = new Chess(fen); } catch { c = null; }
  const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  const mat = { w: 0, b: 0 };
  if (c) for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') { have[p.color][p.type]++; mat[p.color] += VAL[p.type]; }
  const bar = (color) => {
    const opp = color === 'w' ? 'b' : 'w';
    let caps = '', first = true;
    if (!state.edit) for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const n = Math.max(0, START[t] - have[opp][t]);
      for (let i = 0; i < n; i++) caps += `<img src="pieces/${opp}${t.toUpperCase()}.svg" alt="" class="${i === 0 && !first ? 'gap' : ''}">`;
      if (n) first = false;
    }
    const d = mat[color] - mat[opp];
    const turn = c && !state.edit && c.turn() === color && !c.isGameOver();
    const think = botThinking && state.bot && color === state.bot.color ? '<span class="think">pensando…</span>' : '';
    return { html: `<span class="who"><span class="sw ${color}"></span>${playerName(color)}</span>${think}<span class="caps">${caps}</span>${d > 0 && !state.edit ? `<span class="adv">+${d}</span>` : ''}`, turn };
  };
  const top = state.flipped ? 'w' : 'b', bot = state.flipped ? 'b' : 'w';
  for (const [id, col] of [['#pTop', top], ['#pBot', bot]]) {
    const r = bar(col); const el = $(id);
    el.innerHTML = r.html; el.classList.toggle('turn', !!r.turn);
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

function renderEval() {
  const fen = BV ? BV.fen : state.fens[state.view];
  let an = state.edit ? null : getAn(fen);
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
    const whiteSideBottom = !state.flipped;
    const atBottom = e.w ? whiteSideBottom : !whiteSideBottom;
    txt.className = atBottom ? 'bottom' : 'top';
    txt.style.color = e.w ? '#403d39' : '#fff';
  }
}

/* Franja de estado: variante, partida contra Stockfish, entrenamiento */
function renderBanner() {
  const b = $('#banner');
  let h = '';
  if (state.edit) h = '';
  else if (state.trainer) {
    const t = state.trainer;
    const p = trainerProgress(t);
    h = `<span class="bt">📚 <b>${esc(t.title)}</b> · ${t.learn ? 'Aprender' : 'Practicar'} · ${p.learned}/${p.total} aprendidas</span><button data-b="trExit">Salir</button>`;
  } else if (state.main) {
    h = `<span class="bt">🔀 Variante desde la jugada ${Math.floor(state.main.base / 2) + 1}</span><button data-b="varBack">Volver a la partida</button><button data-b="varKeep">Conservar</button>`;
  } else if (state.mode === 'bot') {
    const lv = LEVELS[state.bot.level];
    h = `<span class="bt">🤖 Contra Stockfish · nivel ${state.bot.level} (${lv.elo})</span>`;
  }
  b.innerHTML = h; b.hidden = !h;
}

function gameOverText(fen, atEnd) {
  const c = new Chess(fen);
  if (c.isCheckmate()) {
    const winner = c.turn() === 'w' ? 'b' : 'w';
    if (state.mode === 'bot' && state.bot) return winner === state.bot.color ? 'Jaque mate · ganó Stockfish' : '¡Jaque mate · ganaste!';
    return `Jaque mate · ganan ${winner === 'w' ? 'blancas' : 'negras'}`;
  }
  if (c.isStalemate()) return 'Tablas por ahogado';
  if (c.isInsufficientMaterial()) return 'Tablas por material insuficiente';
  if (atEnd && state.game && state.game.isThreefoldRepetition()) return 'Tablas por triple repetición';
  if (c.isDrawByFiftyMoves()) return 'Tablas por la regla de 50 jugadas';
  return '';
}

function renderFeedback() {
  const fb = $('#feedback');
  if (state.edit) { fb.innerHTML = ''; return; }
  if (state.preview) return renderPreviewFeedback(fb);
  if (state.retry) return renderRetryFeedback(fb);
  if (state.trainer) return renderTrainerFeedback(fb);
  const v = state.view;
  const over = gameOverText(state.fens[v], v === state.moves.length);

  if (v === 0) {
    const msg = state.mode === 'bot'
      ? (state.bot.color === new Chess(state.fens[0]).turn() ? 'Stockfish empieza.' : 'Te toca: hacé tu primera jugada.')
      : 'Mové una pieza para empezar. Jugás con ambos colores.';
    fb.innerHTML = `<div class="txt">${msg}<div class="sub">Cada jugada se analiza y se explica con Stockfish, sin internet.</div></div>`;
    return;
  }
  const mv = state.moves[v - 1];
  const res = results[v];
  const num = state.fens[v - 1].split(' ')[5] + (mv.color === 'w' ? '.' : '…');
  const e = evalText(state.fens[v], getAn(state.fens[v]));
  const evHtml = e ? `<span class="ev ${e.w ? 'w' : ''}">${e.txt}</span>` : '';
  if (!res) {
    fb.innerHTML = `<div class="ic pending">…</div><div class="txt">${num} ${figHtml(mv.san)}<div class="sub">${over || 'Analizando la jugada…'}</div></div>${evHtml}`;
    return;
  }
  const ex = explainMove(v);
  let sub = ex ? ex.html : '';
  if (over) sub = `<b>${over}</b>` + (sub && !over.includes('mate') ? ' ' + sub : '');
  const acts = [];
  if (BAD.has(res.cls) && res.best && !over && !(state.mode === 'bot' && state.bot && mv.color === state.bot.color)) acts.push('<button data-a="retry" class="act prim">↻ Reintentar</button>');
  if (ex && ex.line && ex.line.length) acts.push(`<button data-a="line" class="act">▶ ${ex.lineLabel}</button>`);
  fb.innerHTML = `<div class="ic c-${res.cls}">${icon(res.cls)}</div>
    <div class="txt"><b>${num} ${figHtml(mv.san)}</b> <span class="t-${res.cls}">${CLS[res.cls].phrase}</span>
    <div class="sub">${sub}</div>${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>${evHtml}`;
}

function renderMoves() {
  if (state.edit) { $('#moves').innerHTML = ''; return; }
  let h = '';
  const varFrom = state.main ? state.main.base : Infinity;
  for (let i = 0; i < state.moves.length; i++) {
    const m = state.moves[i];
    const n = state.fens[i].split(' ')[5];
    const res = results[i + 1];
    const mi = state.mode === 'trainer' ? '' : res ? `<span class="mi c-${res.cls}">${icon(res.cls)}</span>` : '<span class="mi pending"></span>';
    const cell = `<span class="mv ${state.view === i + 1 ? 'cur' : ''} ${i >= varFrom ? 'var' : ''}" data-i="${i + 1}">${mi}<span class="ellipsis">${figHtml(m.san)}</span></span>`;
    if (m.color === 'w') h += `<div class="mp"><span class="mn">${n}.</span>${cell}</div>`;
    else if (i === 0) h += `<div class="mp"><span class="mn">${n}.</span><span class="mv">…</span></div><div class="mp">${cell}</div>`;
    else h += `<div class="mp">${cell}</div>`;
  }
  const el = $('#moves');
  el.innerHTML = h;
  const cur = el.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}

function renderOpening() {
  if (state.edit) { $('#opening').textContent = 'Armando una posición'; return; }
  const n = state.preview || state.retry ? '' : openingName(state.view);
  $('#opening').innerHTML = n ? `<b>${n.slice(0, 3)}</b> ${esc(n.slice(4))}` : (state.view === 0 && state.startFen === START_FEN ? 'Posición inicial' : '');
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
const okSound = () => { tone(660, .09, 'sine', .15); tone(990, .16, 'sine', .15, .08); };
const errSound = () => { tone(220, .2, 'square', .08); };
const buzz = (p) => { if (settings.vibrate && navigator.vibrate) navigator.vibrate(p); };

/* ================= jugadas ================= */
function makeMove(from, to, promotion, doAnim = true, byBot = false) {
  if (state.retry) return retryMove(from, to, promotion);
  if (state.trainer && !byBot) return trainerUserMove(from, to, promotion, doAnim);
  // jugar desde una posición anterior: se abre una variante (la partida principal se guarda)
  if (state.view < state.moves.length) {
    if (state.mode !== 'trainer') {
      if (!state.main) state.main = { moves: ucisOf(state.moves), fens: state.fens.slice(), base: state.view };
      else if (state.view < state.main.base) state.main.base = state.view;
    }
    rebuild(state.startFen, ucisOf(state.moves.slice(0, state.view)));
  }
  let m;
  try { m = state.game.move({ from, to, promotion }); } catch { return false; }
  state.moves.push(moveRec(m)); state.fens.push(state.game.fen()); state.view = state.moves.length;
  // si la variante coincide otra vez con la partida principal, se vuelve a ella sola
  if (state.main && state.moves.length <= state.main.moves.length && ucisOf(state.moves).every((u, i) => u === state.main.moves[i])) {
    const view = state.view; rebuild(state.startFen, state.main.moves); state.view = view; state.main = null;
  }
  state.selected = null;
  moveSound(m, new Chess(state.fens[state.view]));
  saveGame(); render(doAnim ? animOf(m) : null);
  watchForBlunder(state.view);
  return true;
}

function watchForBlunder(idx) {
  const id = state.id;
  const check = () => {
    if (idx !== state.moves.length || id !== state.id || state.mode === 'trainer') return;
    const r = results[idx];
    if (!r) return setTimeout(check, 300);
    if (r.cls === 'blunder' && !(state.mode === 'bot' && state.moves[idx - 1].color === state.bot.color)) buzz([70, 50, 70]);
  };
  setTimeout(check, 300);
}

function currentFen() { return BV ? BV.fen : state.fens[state.view]; }
function needsPromotion(from, to) {
  const c = new Chess(currentFen());
  return c.moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion);
}
function tryMove(from, to, doAnim = true) {
  if (needsPromotion(from, to)) return askPromotion(from, to);
  makeMove(from, to, undefined, doAnim);
}
function askPromotion(from, to) {
  const color = new Chess(currentFen()).turn();
  const box = $('#promo');
  box.innerHTML = ['q', 'r', 'b', 'n'].map((p) => `<button data-p="${p}"><img src="pieces/${color}${p.toUpperCase()}.svg" alt=""></button>`).join('');
  box.hidden = false;
  box.onclick = (e) => {
    const b = e.target.closest('button'); box.hidden = true;
    if (b) makeMove(from, to, b.dataset.p, false); else { state.selected = null; render(); }
  };
}

/* ¿Puede el usuario mover esta pieza ahora? */
function canMovePiece(p, c) {
  if (!p || p.color !== c.turn() || c.isGameOver()) return false;
  if (BV.interactive !== true) return false;
  if (state.mode === 'bot' && !state.main && state.view === state.moves.length && p.color === state.bot.color) return false;
  if (state.mode === 'bot' && botThinking && !state.main) return false;
  if (state.trainer && (p.color !== state.trainer.color || state.trainer.done || state.trainer.busy)) return false;
  return true;
}

/* ================= tablero: tocar y arrastrar ================= */
const boardEl = $('#board');
let drag = null;
function squareAt(cx, cy) {
  const r = $('#squares').getBoundingClientRect();
  const x = Math.floor((cx - r.left) / (r.width / 8)), y = Math.floor((cy - r.top) / (r.height / 8));
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  return sqFromXY(x, y);
}
function legalFrom(sq) {
  const c = new Chess(currentFen());
  return c.moves({ square: sq, verbose: true }).map((m) => m.to);
}
boardEl.addEventListener('pointerdown', (e) => {
  if (!$('#promo').hidden) return;
  const sq = squareAt(e.clientX, e.clientY); if (!sq) return;
  if (state.edit) { editTap(sq); return; }
  if (BV.interactive !== true) return;
  const c = new Chess(currentFen());
  if (state.selected && state.selected !== sq && legalFrom(state.selected).includes(sq)) { tryMove(state.selected, sq); return; }
  const p = c.get(sq);
  if (canMovePiece(p, c)) {
    const wasSelected = state.selected === sq;
    state.selected = sq; renderBoard();
    drag = { from: sq, x: e.clientX, y: e.clientY, moved: false, wasSelected, touch: e.pointerType === 'touch', img: `pieces/${p.color}${p.type.toUpperCase()}.svg` };
    boardEl.setPointerCapture(e.pointerId);
  } else if (state.selected) { state.selected = null; renderBoard(); }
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

/* ================= contra Stockfish ================= */
let botThinking = false;
async function maybeBotMove() {
  if (state.mode !== 'bot' || !state.bot || state.main || state.retry || state.preview || state.edit || botThinking) return;
  if (state.view !== state.moves.length) return;
  const fen = state.fens[state.view];
  const c = new Chess(fen);
  if (c.turn() !== state.bot.color || c.isGameOver() || state.game.isThreefoldRepetition()) return;
  botThinking = true; renderPlayers();
  const id = state.id, n = state.moves.length, t0 = performance.now();
  try {
    botEngine = botEngine || new Engine(ENGINE_URL, 1);
    const uci = await botEngine.play(fen, LEVELS[state.bot.level]);
    const wait = 450 - (performance.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    botThinking = false;
    if (uci && id === state.id && n === state.moves.length && !state.main && state.mode === 'bot' && state.view === state.moves.length && !state.retry && !state.preview) makeMove(uci.slice(0, 2), uci.slice(2, 4), uci[4], true, true);
    else render();
  } catch (e) { console.error(e); botThinking = false; renderPlayers(); }
}

/* ================= variantes ================= */
function variationBack() {
  if (!state.main) return;
  const base = state.main.base;
  rebuild(state.startFen, state.main.moves); state.main = null; state.view = Math.min(base, state.moves.length);
  saveGame(); render();
}
function variationKeep() { state.main = null; saveGame(); render(); }

/* ================= reintentar ================= */
function startRetry(v) {
  const res = results[v]; if (!res) return;
  state.retry = { idx: v, fen: state.fens[v - 1], best: res.best, played: state.moves[v - 1], status: 'waiting', tries: 0 };
  state.selected = null; render();
}
async function retryMove(from, to, promotion) {
  const r = state.retry;
  const c = new Chess(r.fen);
  let m; try { m = c.move({ from, to, promotion }); } catch { return false; }
  r.attempt = moveRec(m); r.afterFen = c.fen(); r.status = 'checking'; r.result = null; r.tries++;
  state.selected = null; moveSound(m, c); render(animOf(m));
  const A = await analyzeNow(r.fen);
  const B = await analyzeNow(r.afterFen);
  if (state.retry !== r) return true;
  r.result = classifyMove(r.attempt, r.fen, r.afterFen, A, B, null, state.moves[r.idx - 2]);
  const ok = r.result.loss <= 3 || r.attempt.uci === r.best;
  r.status = ok ? 'correct' : 'wrong';
  if (ok) { okSound(); buzz(30); } else { errSound(); buzz([40, 40, 40]); }
  render();
  return true;
}
function renderRetryFeedback(fb) {
  const r = state.retry;
  const side = new Chess(r.fen).turn() === 'w' ? 'las blancas' : 'las negras';
  const bestSan = uciToSan(r.fen, r.best);
  let ic = '<div class="ic c-pending">↻</div>', txt = '', acts = '';
  if (r.status === 'waiting') {
    txt = `<b>Reintentá</b>: buscá una jugada mejor que ${fmt(r.played.san)} para ${side}.`;
    acts = `<button data-a="solution" class="act">💡 Ver solución</button><button data-a="retryExit" class="act">Volver</button>`;
  } else if (r.status === 'checking') {
    txt = `Analizando ${fmt(r.attempt.san)}…`;
  } else if (r.status === 'correct') {
    ic = `<div class="ic c-${r.result.cls}">${icon(r.result.cls)}</div>`;
    txt = `<b>¡Bien!</b> ${fmt(r.attempt.san)} <span class="t-${r.result.cls}">${CLS[r.result.cls].phrase}</span>.`
      + (r.attempt.uci !== r.best ? ` <span class="sub">La del motor era ${fmt(bestSan)}.</span>` : '');
    acts = `<button data-a="retryLine" class="act">▶ Ver cómo sigue</button><button data-a="retryExit" class="act prim">Volver a la partida</button>`;
  } else if (r.status === 'wrong') {
    ic = `<div class="ic c-${r.result.cls}">${icon(r.result.cls)}</div>`;
    txt = `${fmt(r.attempt.san)} <span class="t-${r.result.cls}">${CLS[r.result.cls].phrase}</span>. Todavía no: probá otra vez.`;
    acts = `<button data-a="retryAgain" class="act prim">↻ Probar otra vez</button><button data-a="solution" class="act">💡 Ver solución</button><button data-a="retryExit" class="act">Volver</button>`;
  } else if (r.status === 'solution') {
    ic = `<div class="ic c-best">${icon('best')}</div>`;
    txt = `La mejor era ${fmt(bestSan)} (flecha verde).`;
    acts = `<button data-a="retryLine" class="act">▶ Ver la mejor línea</button><button data-a="retryExit" class="act prim">Volver a la partida</button>`;
  }
  fb.innerHTML = `${ic}<div class="txt">${txt}<div class="acts">${acts}</div></div>`;
}

/* ================= ver una línea del motor ================= */
function startPreview(fen0, ucis, label) {
  const L = buildLine(fen0, ucis.slice(0, 10));
  if (!L.moves.length) return;
  state.preview = { fens: L.fens, moves: L.moves, k: 0, label };
  state.selected = null; render();
}
function previewStep(d) {
  const p = state.preview; if (!p) return;
  const k = Math.max(0, Math.min(p.moves.length, p.k + d)); if (k === p.k) return;
  const anim = d > 0 ? animOf(p.moves[k - 1]) : animOf(p.moves[k], true);
  p.k = k; if (d > 0) moveSound(p.moves[k - 1], new Chess(p.fens[k])); render(anim);
}
function renderPreviewFeedback(fb) {
  const p = state.preview;
  let seq = '';
  p.moves.forEach((m, i) => {
    const n = p.fens[i].split(' ')[5];
    if (m.color === 'w') seq += `<span class="pn">${n}.</span>`; else if (i === 0) seq += `<span class="pn">${n}…</span>`;
    seq += `<span class="pm ${i === p.k - 1 ? 'cur' : ''}" data-k="${i + 1}">${figHtml(m.san)}</span> `;
  });
  fb.innerHTML = `<div class="txt"><b>${p.label}</b> · tocá ▶ o una jugada
    <div class="pseq">${seq}</div>
    <div class="acts"><button data-a="pvPrev" class="act">◀</button><button data-a="pvNext" class="act prim">▶</button><button data-a="pvClose" class="act">✕ Cerrar</button></div></div>`;
}

/* ================= editor de posición ================= */
const PAL = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
function startEditor(fromFen) {
  const c = new Chess(fromFen || START_FEN);
  const board = {};
  for (const row of c.board()) for (const p of row) if (p) board[p.square] = p.color + p.type.toUpperCase();
  state.edit = { board, turn: c.turn(), tool: 'wP' };
  state.preview = null; state.retry = null; state.selected = null;
  $('#editPanel').hidden = false;
  renderPalette(); render();
}
function renderPalette() {
  const ed = state.edit;
  $('#palette').innerHTML = PAL.map((p) => `<button data-t="${p}" class="${ed.tool === p ? 'on' : ''}"><img src="pieces/${p}.svg" alt=""></button>`).join('')
    + `<button data-t="x" class="erase ${ed.tool === 'x' ? 'on' : ''}" title="Borrar">⌫</button>`;
  $('#edTurn').textContent = ed.turn === 'w' ? 'Mueven blancas' : 'Mueven negras';
}
function editTap(sq) {
  const ed = state.edit;
  if (ed.tool === 'x' || ed.board[sq] === ed.tool) delete ed.board[sq];
  else {
    if (ed.tool[1] === 'K') for (const s of Object.keys(ed.board)) if (ed.board[s] === ed.tool) delete ed.board[s];
    ed.board[sq] = ed.tool;
  }
  $('#edMsg').textContent = 'Elegí una pieza y tocá las casillas. Tocá una pieza igual para sacarla.';
  render();
}
function editFen() {
  const ed = state.edit; let rows = [];
  for (let r = 8; r >= 1; r--) {
    let row = '', empty = 0;
    for (const f of FILES) {
      const p = ed.board[f + r];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p[0] === 'w' ? p[1] : p[1].toLowerCase();
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const has = (sq, p) => ed.board[sq] === p;
  let cast = '';
  if (has('e1', 'wK')) { if (has('h1', 'wR')) cast += 'K'; if (has('a1', 'wR')) cast += 'Q'; }
  if (has('e8', 'bK')) { if (has('h8', 'bR')) cast += 'k'; if (has('a8', 'bR')) cast += 'q'; }
  return `${rows.join('/')} ${ed.turn} ${cast || '-'} - 0 1`;
}
function editValidate(fen) {
  const ed = state.edit;
  const vals = Object.values(ed.board);
  if (vals.filter((p) => p === 'wK').length !== 1) return 'Falta el rey blanco.';
  if (vals.filter((p) => p === 'bK').length !== 1) return 'Falta el rey negro.';
  for (const [sq, p] of Object.entries(ed.board)) if (p[1] === 'P' && (sq[1] === '1' || sq[1] === '8')) return 'No puede haber peones en la primera ni en la última fila.';
  let c; try { c = new Chess(fen); } catch (e) { return 'Posición inválida.'; }
  const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w';
  try { if (new Chess(f.join(' ')).inCheck()) return `El rey de las ${ed.turn === 'w' ? 'negras' : 'blancas'} está en jaque, pero les toca a las ${ed.turn === 'w' ? 'blancas' : 'negras'}.`; } catch {}
  if (!c.moves().length && !c.inCheck()) return null; // ahogado: válido igual
  return null;
}
$('#palette').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; state.edit.tool = b.dataset.t; renderPalette(); });
$('#edTurn').onclick = () => { state.edit.turn = state.edit.turn === 'w' ? 'b' : 'w'; renderPalette(); render(); };
$('#edClear').onclick = () => { state.edit.board = {}; render(); };
$('#edStart').onclick = () => { const t = state.edit.tool; startEditor(START_FEN); state.edit.tool = t; renderPalette(); };
$('#edCancel').onclick = () => { state.edit = null; $('#editPanel').hidden = true; render(); };
$('#edDone').onclick = () => {
  const fen = editFen();
  const err = editValidate(fen);
  if (err) { $('#edMsg').innerHTML = `<span class="err">${err}</span>`; errSound(); return; }
  state.edit = null; $('#editPanel').hidden = true;
  newGame({ mode: 'free', startFen: fen });
};

/* ================= partidas: nueva, cargar, historial ================= */
function newGame({ mode = 'free', startFen = START_FEN, bot = null, flipped } = {}) {
  if (state.trainer) exitTrainer(false);
  saveHistory();
  state.id = newId(); state.created = Date.now();
  state.mode = mode; state.bot = bot; state.main = null; state.retry = null; state.preview = null; state.selected = null;
  rebuild(startFen, []);
  state.flipped = flipped ?? (bot ? bot.color === 'b' : false);
  explCache.clear(); live = null;
  saveGame(); render();
}
function loadGame(h) {
  if (state.trainer) exitTrainer(false);
  saveHistory();
  state.id = h.id; state.created = h.created || Date.now(); state.mode = h.mode === 'bot' ? 'bot' : 'free'; state.bot = h.bot || null;
  state.main = null; state.retry = null; state.preview = null; state.selected = null;
  rebuild(h.startFen || START_FEN, h.moves || []);
  state.flipped = !!h.flipped;
  if (h.variation && h.variation.moves) {
    state.main = { moves: ucisOf(state.moves), fens: state.fens.slice(), base: h.variation.base };
    rebuild(state.startFen, h.variation.moves);
  }
  explCache.clear(); saveGame(); render();
}
function renderHistory() {
  const hist = load(LS.history, []);
  if (!hist.length) { $('#historyList').innerHTML = '<p class="small">Todavía no hay partidas guardadas. Se guardan solas mientras jugás.</p>'; return; }
  const resTxt = (h) => {
    if (h.mode === 'bot' && h.bot && h.result !== '*') {
      if (h.result === '1/2-1/2') return 'Tablas';
      const won = (h.result === '1-0') === (h.bot.color === 'b');
      return won ? 'Ganaste' : 'Perdiste';
    }
    return h.result === '*' ? 'En curso' : h.result;
  };
  $('#historyList').innerHTML = hist.map((h) => {
    const d = new Date(h.updated);
    const when = d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    const who = h.mode === 'bot' && h.bot ? `🤖 vs Stockfish nv. ${h.bot.level}` : '♟ Análisis';
    const acc = h.acc && (h.acc.w != null || h.acc.b != null) ? ` · ${h.acc.w ?? '—'} / ${h.acc.b ?? '—'}` : '';
    return `<div class="hitem ${h.id === state.id ? 'curg' : ''}" data-id="${h.id}">
      <div class="hmain"><b>${esc(h.opening ? h.opening.slice(4) : (h.startFen !== START_FEN ? 'Posición personalizada' : 'Sin apertura'))}</b>
      <span class="small">${when} · ${who} · ${Math.ceil(h.moves.length / 2)} jug. · ${resTxt(h)}${acc}</span></div>
      <button class="hdel" data-del="${h.id}" title="Borrar">🗑</button></div>`;
  }).join('');
}
$('#historyList').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    if (!confirm('¿Borrar esta partida?')) return;
    store(LS.history, load(LS.history, []).filter((h) => h.id !== del.dataset.del));
    renderHistory(); return;
  }
  const it = e.target.closest('.hitem'); if (!it) return;
  const h = load(LS.history, []).find((x) => x.id === it.dataset.id); if (!h) return;
  $('#dlgHistory').close(); loadGame(h);
});

/* ================= entrenador de aperturas ================= */
function families() {
  const fam = new Map();
  book.lines.forEach(([ni, u], idx) => {
    const name = book.names[ni].slice(4); const f = name.split(':')[0].trim();
    if (!fam.has(f)) fam.set(f, []);
    fam.get(f).push(idx);
  });
  return fam;
}
let FAM = null;
function trainerKeyBase(title, color) { return title + '|' + color + '|'; }
function buildTree(lineIdxs) {
  const root = { uci: null, children: new Map(), depth: 0, path: [] };
  for (const idx of lineIdxs) {
    const [ni, u] = book.lines[idx];
    let node = root;
    for (const m of u.split(' ')) {
      if (!node.children.has(m)) node.children.set(m, { uci: m, children: new Map(), depth: node.depth + 1, path: [...node.path, m], parent: node });
      node = node.children.get(m);
    }
    node.name = book.names[ni];
  }
  const leaves = [];
  const walk = (n) => { if (!n.children.size) leaves.push(n); else for (const c of n.children.values()) walk(c); };
  walk(root);
  return { root, leaves };
}
const SRS_INT = [0, 10 * 60e3, 24 * 3600e3, 3 * 24 * 3600e3, 7 * 24 * 3600e3, 21 * 24 * 3600e3];
function trainerProgress(t) {
  const srs = load(LS.srs, {});
  let learned = 0;
  for (const l of t.leaves) { const r = srs[t.keyBase + l.path.join(' ')]; if (r && r.box >= 2) learned++; }
  return { learned, total: t.leaves.length };
}
/* Elige la próxima línea: primero las que tocan repasar, después las nuevas, después la más próxima */
function pickLeaf(t, under) {
  const srs = load(LS.srs, {}); const now = Date.now();
  const pool = under ? t.leaves.filter((l) => l.path.length >= under.path.length && under.path.every((u, i) => l.path[i] === u)) : t.leaves;
  const info = pool.map((l) => ({ l, r: srs[t.keyBase + l.path.join(' ')] }));
  const due = info.filter((x) => x.r && x.r.due <= now).sort((a, b) => a.r.due - b.r.due);
  if (due.length) return due[0].l;
  const fresh = info.filter((x) => !x.r);
  if (fresh.length) return fresh[Math.floor(Math.random() * Math.min(3, fresh.length))].l;
  info.sort((a, b) => a.r.due - b.r.due);
  return info[0].l;
}
function startTrainer(title, lineIdxs, color, learn) {
  if (!state.trainer) state.saved = { id: state.id, created: state.created, startFen: state.startFen, moves: state.main ? state.main.moves : ucisOf(state.moves), flipped: state.flipped, mode: state.mode, bot: state.bot };
  saveGame();
  const { root, leaves } = buildTree(lineIdxs);
  state.trainer = { title, color, learn, root, leaves, keyBase: trainerKeyBase(title, color), node: root, target: null, errors: 0, done: false, msg: null, hint: null, busy: false };
  state.mode = 'trainer'; state.main = null; state.retry = null; state.preview = null; state.bot = null;
  state.flipped = color === 'b';
  trainerNextLine();
}
function trainerNextLine(target) {
  const t = state.trainer;
  t.target = target || pickLeaf(t); t.node = t.root; t.errors = 0; t.done = false; t.msg = null; t.hint = null;
  rebuild(START_FEN, []); state.selected = null;
  trainerContinue();
}
function trainerExpected(t) { return t.target.path[t.node.depth] || null; }
function trainerContinue() {
  const t = state.trainer;
  if (!t.node.children.size) return trainerComplete();
  const turn = new Chess(state.fens[state.view]).turn();
  if (turn !== t.color) {
    t.busy = true; t.hint = null; render();
    const id = t;
    setTimeout(() => {
      if (state.trainer !== id) return;
      const u = trainerExpected(t);
      t.node = t.node.children.get(u);
      makeMove(u.slice(0, 2), u.slice(2, 4), u[4], true, true); // sigue "ocupado" hasta decidir qué viene
      t.busy = false;
      trainerContinue();
    }, 550);
  } else {
    t.hint = t.learn ? trainerExpected(t) : null;
    render();
  }
}
function trainerUserMove(from, to, promotion, doAnim) {
  const t = state.trainer;
  const c = new Chess(state.fens[state.view]);
  let m; try { m = c.move({ from, to, promotion }); } catch { return false; }
  const u = m.from + m.to + (m.promotion || '');
  state.selected = null;
  if (t.node.children.has(u)) {
    const child = t.node.children.get(u);
    if (u !== trainerExpected(t)) t.target = pickLeaf(t, child); // otra jugada de teoría válida: seguimos esa rama
    t.node = child; t.msg = { ok: true, san: m.san };
    state.game.move({ from, to, promotion });
    state.moves.push(moveRec(m)); state.fens.push(state.game.fen()); state.view = state.moves.length;
    moveSound(m, c); render(doAnim ? animOf(m) : null);
    trainerContinue();
  } else {
    t.errors++;
    const exp = trainerExpected(t);
    t.msg = { ok: false, san: m.san, exp: uciToSan(state.fens[state.view], exp) };
    t.hint = exp;
    errSound(); buzz([40, 40, 40]); render();
  }
  return true;
}
function trainerComplete() {
  const t = state.trainer;
  t.done = true; t.hint = null;
  const srs = load(LS.srs, {});
  const key = t.keyBase + t.target.path.join(' ');
  const r = srs[key] || { box: 0, due: 0 };
  r.box = t.errors === 0 ? Math.min(5, r.box + 1) : Math.max(0, r.box - 1);
  if (t.learn && t.errors === 0) r.box = Math.min(r.box, 1); // en "Aprender" la línea queda vista, se aprende practicando
  r.due = Date.now() + SRS_INT[r.box];
  srs[key] = r; store(LS.srs, srs);
  if (t.errors === 0) okSound();
  render();
}
function renderTrainerFeedback(fb) {
  const t = state.trainer;
  const lineName = t.target.name || (openingName(state.view) || '');
  let ic = '<div class="ic c-book">' + SVG.book + '</div>', txt = '', acts = '';
  if (t.done) {
    ic = t.errors === 0 ? `<div class="ic c-best">${SVG.check}</div>` : `<div class="ic c-inaccuracy">!</div>`;
    const tip = t.learn ? ' · Cuando la tengas, pasá a <b>Practicar</b> para marcarla como aprendida.' : '';
    txt = `<b>Línea completada</b> ${t.errors === 0 ? 'sin errores 🎉' : `con ${t.errors} error${t.errors > 1 ? 'es' : ''}`}<div class="sub">${esc(lineName.slice(4))}${tip}</div>`;
    acts = `<button data-a="trNext" class="act prim">Siguiente línea ▶</button><button data-a="trRepeat" class="act">↻ Repetir</button>${t.learn ? '<button data-a="trPractice" class="act">Practicar</button>' : ''}`;
  } else if (t.msg && !t.msg.ok) {
    ic = `<div class="ic c-mistake">✗</div>`;
    txt = `${fmt(t.msg.san)} no es la jugada de teoría acá. Jugá ${fmt(t.msg.exp)} (flecha azul).`;
  } else if (t.busy || !trainerExpected(t)) {
    txt = `Tu rival juega la teoría…`;
  } else {
    const exp = trainerExpected(t);
    if (t.learn) txt = `Jugá ${fmt(uciToSan(state.fens[state.view], exp))} (flecha azul).`;
    else txt = t.msg && t.msg.ok ? `✓ ${fmt(t.msg.san)} correcto. ¿Y ahora?` : '¿Cuál es la jugada de teoría?';
    acts = t.learn ? '' : `<button data-a="trHint" class="act">💡 Pista</button>`;
  }
  const op = openingName(state.view);
  fb.innerHTML = `${ic}<div class="txt">${txt}${op && !t.done ? `<div class="sub">${esc(op.slice(4))}</div>` : ''}${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
}
function exitTrainer(restore = true) {
  const s = state.saved; state.trainer = null; state.saved = null;
  state.mode = 'free';
  if (restore && s) {
    state.id = s.id; state.created = s.created; state.mode = s.mode === 'bot' ? 'bot' : 'free'; state.bot = s.bot;
    rebuild(s.startFen, s.moves);
    state.flipped = s.flipped;
  }
  render();
}

/* Diálogo de selección */
function renderFamilies() {
  if (!book) { $('#trFamilies').innerHTML = '<p class="small">Cargando el libro…</p>'; return; }
  FAM = FAM || families();
  const q = $('#trSearch').value.trim().toLowerCase();
  const alias = { siciliana: 'sicilian', italiana: 'italian', española: 'ruy lopez', espanola: 'ruy lopez', francesa: 'french', inglesa: 'english', escandinava: 'scandinavian', holandesa: 'dutch', eslava: 'slav', india: 'indian', dama: "queen's", rey: "king's", 'caro kann': 'caro-kann', escocesa: 'scotch', vienesa: 'vienna', petrov: 'petrov', alekhine: 'alekhine', pirc: 'pirc', moderna: 'modern', londres: 'london', gambito: 'gambit', defensa: 'defense', apertura: 'opening' };
  let terms = q ? q.split(/\s+/).map((w) => alias[w] || w) : [];
  if (q && alias[q]) terms = [alias[q]];
  const list = [...FAM.entries()]
    .filter(([name]) => terms.every((w) => name.toLowerCase().includes(w)))
    .sort((a, b) => b[1].length - a[1].length).slice(0, 60);
  const srs = load(LS.srs, {});
  $('#trFamilies').innerHTML = list.map(([name, idxs]) => {
    const seen = Object.keys(srs).some((k) => k.startsWith(name));
    return `<button class="fam" data-f="${esc(name)}"><b>${esc(name)}</b><span class="small">${idxs.length} líneas${seen ? ' · en progreso' : ''}</span></button>`;
  }).join('') || '<p class="small">No encontré aperturas con ese nombre. Probá en inglés (ej. "sicilian", "french").</p>';
}
let trFamily = null;
function trSelectFamily(name) {
  trFamily = name;
  const idxs = FAM.get(name);
  const vars = new Map();
  for (const i of idxs) { const n = book.names[book.lines[i][0]].slice(4); const v = n.includes(':') ? n.split(':')[1].split(',')[0].trim() : ''; if (v) vars.set(v, (vars.get(v) || 0) + 1); }
  $('#trFamTitle').innerHTML = `<b>${esc(name)}</b> · ${idxs.length} líneas`;
  $('#trVariation').innerHTML = `<option value="">Todas las líneas</option>` + [...vars.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `<option value="${esc(v)}">${esc(v)} (${n})</option>`).join('');
  $('#trColor').value = /defen[cs]e|counter|gambit declined/i.test(name) ? 'b' : 'w';
  $('#trStep1').hidden = true; $('#trStep2').hidden = false;
  trUpdateProgress();
}
function trSelection() {
  const v = $('#trVariation').value;
  const idxs = FAM.get(trFamily).filter((i) => !v || book.names[book.lines[i][0]].slice(4).split(':')[1]?.split(',')[0].trim() === v);
  const title = trFamily + (v ? ': ' + v : '');
  return { title, idxs };
}
function trUpdateProgress() {
  const { title, idxs } = trSelection();
  const fake = { leaves: buildTree(idxs).leaves, keyBase: trainerKeyBase(title, $('#trColor').value) };
  const p = trainerProgress(fake);
  $('#trProgress').textContent = `${p.total} líneas para entrenar · ${p.learned} aprendidas.`;
}
$('#trSearch').addEventListener('input', renderFamilies);
$('#trFamilies').addEventListener('click', (e) => { const b = e.target.closest('.fam'); if (b) trSelectFamily(b.dataset.f); });
$('#trVariation').onchange = trUpdateProgress; $('#trColor').onchange = trUpdateProgress;
$('#trBack').onclick = () => { $('#trStep1').hidden = false; $('#trStep2').hidden = true; };
$('#trGo').onclick = () => {
  const { title, idxs } = trSelection();
  $('#dlgTrainer').close();
  startTrainer(title, idxs, $('#trColor').value, $('#trMode').value === 'learn');
};
function openTrainer() {
  $('#trStep1').hidden = false; $('#trStep2').hidden = true; $('#trSearch').value = '';
  renderFamilies(); $('#dlgTrainer').showModal();
}

/* ================= acciones de los paneles ================= */
$('#feedback').addEventListener('click', (e) => {
  const pm = e.target.closest('.pm[data-k]');
  if (pm && state.preview) { const k = +pm.dataset.k; const d = k - state.preview.k; if (d) previewStep(d); return; }
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const a = b.dataset.a;
  if (a === 'retry') startRetry(state.view);
  else if (a === 'line') { const ex = explainMove(state.view); if (ex && ex.line) startPreview(ex.lineFen, ex.line, ex.lineLabel.replace('Ver ', '').replace(/^./, (c) => c.toUpperCase())); }
  else if (a === 'solution') { const r = state.retry; r.status = 'solution'; r.attempt = null; r.result = null; render(); }
  else if (a === 'retryAgain') { const r = state.retry; r.status = 'waiting'; r.attempt = null; r.result = null; render(); }
  else if (a === 'retryExit') { state.retry = null; render(); }
  else if (a === 'retryLine') {
    const r = state.retry;
    if (r.status === 'correct') { const B = getAn(r.afterFen); if (B && B.lines[0]) startPreview(r.afterFen, B.lines[0].pv, 'Cómo sigue'); }
    else { const A = getAn(r.fen); if (A && A.lines[0]) startPreview(r.fen, A.lines[0].pv, 'Mejor línea'); }
  }
  else if (a === 'pvPrev') previewStep(-1);
  else if (a === 'pvNext') previewStep(1);
  else if (a === 'pvClose') { state.preview = null; render(); }
  else if (a === 'trNext') trainerNextLine();
  else if (a === 'trPractice') { state.trainer.learn = false; trainerNextLine(state.trainer.target); }
  else if (a === 'trRepeat') trainerNextLine(state.trainer.target);
  else if (a === 'trHint') { const t = state.trainer; t.hint = trainerExpected(t); t.errors++; render(); }
});
$('#banner').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-b]'); if (!b) return;
  if (b.dataset.b === 'varBack') variationBack();
  else if (b.dataset.b === 'varKeep') variationKeep();
  else if (b.dataset.b === 'trExit') exitTrainer(true);
});

/* ================= botones ================= */
function goto(v) {
  if (state.preview) return;
  v = Math.max(0, Math.min(state.moves.length, v));
  const anim = v === state.view + 1 ? animOf(state.moves[v - 1]) : v === state.view - 1 ? animOf(state.moves[v], true) : null;
  state.view = v; state.selected = null; live = null; render(anim);
}
$('#btnUndo').onclick = () => {
  if (!state.moves.length || state.retry || state.trainer) return;
  let n = 1;
  // contra Stockfish se deshace también su respuesta, para volver a tu turno
  if (state.mode === 'bot' && !state.main) {
    const lastColor = state.moves[state.moves.length - 1].color;
    if (lastColor === state.bot.color && state.moves.length >= 2) n = 2;
  }
  const last = state.moves[state.moves.length - 1], atEnd = state.view === state.moves.length;
  rebuild(state.startFen, ucisOf(state.moves.slice(0, -n)));
  if (state.main && state.moves.length <= state.main.base) { variationBack(); return; }
  state.selected = null; saveGame(); render(atEnd && n === 1 ? animOf(last, true) : null);
};
$('#btnPrev').onclick = () => (state.preview ? previewStep(-1) : goto(state.view - 1));
$('#btnNext').onclick = () => (state.preview ? previewStep(1) : goto(state.view + 1));
$('#btnFlip').onclick = () => { state.flipped = !state.flipped; saveGame(); render(); };
$('#btnNew').onclick = () => { $('#botLevel').dispatchEvent(new Event('input')); $('#dlgNew').showModal(); };
$('#moves').addEventListener('click', (e) => { const m = e.target.closest('.mv[data-i]'); if (m && !state.retry && !state.edit && !state.trainer) goto(+m.dataset.i); });
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft') $('#btnPrev').click();
  if (e.key === 'ArrowRight') $('#btnNext').click();
});

$('#tgEval').onclick = () => { settings.evalBar = !settings.evalBar; saveSettings(); render(); };
$('#tgArrows').onclick = () => { settings.arrows = !settings.arrows; saveSettings(); render(); };

document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
});

/* Nueva partida */
const botLevelTxt = () => { const l = LEVELS[+$('#botLevel').value]; $('#botLevelTxt').textContent = `${$('#botLevel').value} · ${l.name} (${l.elo})`; };
$('#botLevel').addEventListener('input', botLevelTxt);
{ const last = load('ajedrez.lastBot', null); if (last) { $('#botLevel').value = last.level; $('#botColor').value = last.pick || 'w'; } }
$('#newFree').onclick = () => { $('#dlgNew').close(); newGame({ mode: 'free' }); };
$('#newBot').onclick = () => {
  const pick = $('#botColor').value;
  const me = pick === 'r' ? (Math.random() < .5 ? 'w' : 'b') : pick;
  const level = +$('#botLevel').value;
  store('ajedrez.lastBot', { level, pick });
  const fromPos = $('#botFromPos').checked;
  $('#dlgNew').close();
  newGame({ mode: 'bot', bot: { color: me === 'w' ? 'b' : 'w', level }, startFen: fromPos ? state.fens[state.view] : START_FEN });
};
$('#newEdit').onclick = () => { $('#dlgNew').close(); startEditor(state.fens[state.view]); };
$('#newTrainer').onclick = () => { $('#dlgNew').close(); openTrainer(); };

/* Menú "Más" */
$('#btnMore').onclick = () => { $('#miInstall').hidden = isStandalone(); $('#dlgMore').showModal(); };
$('#dlgMore').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  $('#dlgMore').close();
  const a = b.dataset.act;
  if (a === 'history') { renderHistory(); $('#dlgHistory').showModal(); }
  else if (a === 'trainer') openTrainer();
  else if (a === 'edit') startEditor(state.fens[state.view]);
  else if (a === 'pgn') openPgn();
  else if (a === 'settings') openSettings();
  else if (a === 'install') doInstall();
});

/* ajustes */
const binds = { setEval: 'evalBar', setArrows: 'arrows', setDots: 'dots', setCoords: 'coords', setSound: 'sound', setVibrate: 'vibrate' };
function openSettings() {
  $('#setDepth').value = settings.autoDepth ? 'auto' : String(settings.depth);
  if (!$('#setDepth').value) { $('#setDepth').value = '15'; }
  $('#autoInfo').textContent = settings.autoDepth ? `Ahora usa profundidad ${settings.depth}, ajustada a la velocidad de este dispositivo.` : '';
  for (const [id, k] of Object.entries(binds)) $('#' + id).checked = settings[k];
  $('#dlgSettings').showModal();
}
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
  const result = gameResult(state.fens[state.fens.length - 1], state.game);
  const head = {
    Event: state.mode === 'bot' ? 'Partida contra Stockfish' : 'Análisis', Site: 'Ajedrez PWA',
    Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
    White: playerName('w'), Black: playerName('b'), Result: result,
  };
  const op = openingName(state.moves.length); if (op) { head.ECO = op.slice(0, 3); head.Opening = op.slice(4); }
  if (state.startFen !== START_FEN) { head.SetUp = '1'; head.FEN = state.startFen; }
  const s = Object.entries(head).map(([k, v]) => `[${k} "${v}"]`).join('\n') + '\n\n';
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
  let line = '', outp = '';
  for (const p of parts) { if ((line + ' ' + p).length > 80) { outp += line.trim() + '\n'; line = ''; } line += ' ' + p; }
  return s + outp + line.trim() + '\n';
}
function openPgn() { $('#pgnText').value = exportPgn(); $('#pgnMsg').textContent = 'Para importar, pegá una partida en el cuadro y tocá "Importar lo pegado".'; $('#dlgPgn').showModal(); }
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
  newGame({ mode: 'free', startFen: hdr.FEN || START_FEN, flipped: false });
  rebuild(state.startFen, hist.map((m) => m.from + m.to + (m.promotion || '')));
  saveGame(); render();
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
  goto(Math.round((e.clientX - r.left) / r.width * (state.fens.length - 1)));
  $('#dlgSummary').close();
});
$('#btnSummary').onclick = () => {
  const cnt = { w: {}, b: {} };
  let pending = 0;
  state.moves.forEach((m, i) => { const r = results[i + 1]; if (!r) { pending++; return; } cnt[m.color][r.cls] = (cnt[m.color][r.cls] || 0) + 1; });
  const acc = accuracies();
  let h = `<div class="acc"><div class="w"><div class="n">${acc.w ?? '—'}</div><div class="l">Precisión ${esc(playerName('w'))}</div></div>
           <div class="b"><div class="n">${acc.b ?? '—'}</div><div class="l">Precisión ${esc(playerName('b'))}</div></div></div>`;
  h += evalGraph();
  h += '<table class="cls"><tr><td></td><td class="num">♔</td><td class="num">♚</td></tr>';
  for (const k of CLS_ORDER) h += `<tr><td><span class="mi c-${k}">${icon(k)}</span><span class="t-${k}">${CLS[k].name}</span></td><td class="num">${cnt.w[k] || 0}</td><td class="num">${cnt.b[k] || 0}</td></tr>`;
  h += '</table>';
  if (pending) h += `<p class="small">Todavía faltan analizar ${pending} jugada(s).</p>`;
  if (!state.moves.length) h = '<p>Todavía no hay jugadas.</p>';
  $('#summaryBody').innerHTML = h;
  $('#dlgSummary').showModal();
};

/* ================= instalar ================= */
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; showInstallHint(); });
window.addEventListener('appinstalled', () => { installEvt = null; store(LS.installHint, 'done'); $('#installHint')?.remove(); });
async function doInstall() {
  if (installEvt) {
    installEvt.prompt();
    const r = await installEvt.userChoice.catch(() => null);
    if (r && r.outcome === 'accepted') { installEvt = null; $('#installHint')?.remove(); }
    return;
  }
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  let h;
  if (ios) h = `<ol><li>Abrí esta página en <b>Safari</b>.</li><li>Tocá el botón <b>Compartir</b> (el cuadrado con la flecha).</li><li>Elegí <b>"Agregar a inicio"</b>.</li></ol>`;
  else if (navigator.brave) h = `<ol><li>Tocá el menú <b>⋮</b> de Brave.</li><li>Elegí <b>"Instalar app"</b> o <b>"Agregar a la pantalla de inicio"</b>.</li><li>Si te da a elegir, tocá <b>"Instalar"</b> (no "acceso directo").</li></ol><p class="small">Si no aparece, recargá la página o instalala desde Chrome: funciona igual.</p>`;
  else h = `<ol><li>Tocá el menú <b>⋮</b> del navegador.</li><li>Elegí <b>"Instalar app"</b> o <b>"Agregar a la pantalla de inicio"</b>.</li></ol><p class="small">Si abriste el link desde WhatsApp o Instagram, primero abrilo en Chrome.</p>`;
  $('#installBody').innerHTML = h + '<p class="small">Una vez instalada funciona sin internet.</p>';
  $('#dlgInstall').showModal();
}
function showInstallHint() {
  if (isStandalone() || load(LS.installHint, null) || $('#installHint') || sessionStorage.getItem('hintShown')) return;
  sessionStorage.setItem('hintShown', '1');
  const d = document.createElement('div'); d.id = 'installHint';
  d.innerHTML = `<span>📲 Instalá la app para usarla sin internet</span><button class="primary" data-i="go">Instalar</button><button data-i="no">✕</button>`;
  d.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.i === 'go') doInstall(); else store(LS.installHint, 'dismissed');
    d.remove();
  };
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 12000); // no tapa la pantalla: se va solo
}

/* ================= inicio ================= */
{
  const g = load(LS.game, null);
  if (g) {
    state.id = g.id || newId(); state.created = g.created || Date.now();
    state.mode = g.mode === 'bot' && g.bot ? 'bot' : 'free'; state.bot = g.bot || null;
    rebuild(g.startFen || START_FEN, g.moves || []); state.flipped = !!g.flipped;
    if (g.variation && g.variation.moves) {
      state.main = { moves: ucisOf(state.moves), fens: state.fens.slice(), base: g.variation.base };
      rebuild(state.startFen, g.variation.moves);
    }
  } else rebuild(START_FEN, []);
}
render();
setTimeout(() => { if (!isStandalone() && !load(LS.installHint, null) && /Android|iPhone|iPad/.test(navigator.userAgent)) showInstallHint(); }, 4000);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
}
