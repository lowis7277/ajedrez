import { Chess } from './lib/chess.js';
import { explain, describe } from './explain.js';
import { recognize, learn } from './vision.js';
import { OPINFO } from './openings.js';

/* ================= utilidades ================= */
const $ = (s) => document.querySelector(s);
const FILES = 'abcdefgh';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = (id) => `<svg><use href="#i-${id}"/></svg>`;
const COACH = '<img src="pieces/bN.svg" alt="">';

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
const CLS = {
  book:       { name: 'Libro',        phrase: 'es teoría',             icon: 'L' },
  brilliant:  { name: 'Genial',       phrase: '¡es genial!',           icon: '!!' },
  great:      { name: 'Gran jugada',  phrase: '¡es una gran jugada!',  icon: '!' },
  best:       { name: 'Mejor',        phrase: 'es la mejor',           icon: '★' },
  excellent:  { name: 'Excelente',    phrase: 'es excelente',          icon: '+' },
  good:       { name: 'Buena',        phrase: 'es buena',              icon: '✓' },
  inaccuracy: { name: 'Imprecisión',  phrase: 'es una imprecisión',    icon: '?!' },
  mistake:    { name: 'Error',        phrase: 'es un error',           icon: '?' },
  miss:       { name: 'Omisión',      phrase: 'es una omisión',        icon: '×' },
  blunder:    { name: 'Error grave',  phrase: 'es un error grave',     icon: '??' },
};
/* Qué significa cada cosa (se abre tocando el símbolo, la precisión, etc.) */
const GLOSS = {
  brilliant: 'Un sacrificio de material que funciona: entregás una pieza y la posición queda igual de buena o mejor. Son difíciles de ver y no son la única jugada razonable.',
  great: 'La única jugada buena de la posición, o la que cambia el rumbo de la partida: cualquier otra era bastante peor.',
  best: 'La jugada que más le gusta al motor en esa posición.',
  excellent: 'Casi tan buena como la mejor: no perdés prácticamente nada.',
  good: 'Una jugada correcta, aunque había algo un poco mejor.',
  book: 'Una jugada conocida de la teoría de aperturas. No se evalúa: es lo que se juega en esa posición.',
  inaccuracy: 'Pierde algo de ventaja, pero sin consecuencias graves. Había una jugada claramente mejor.',
  mistake: 'Empeora bastante tu posición: le das al rival una oportunidad real.',
  miss: 'El rival se había equivocado y no lo aprovechaste: había una jugada que ganaba ventaja y se te pasó.',
  blunder: 'Pierde mucho de golpe: material importante, la partida o un mate.',
};
const GLOSS_X = {
  accuracy: ['Precisión', 'Qué tan cerca estuvieron tus jugadas de las del motor, de 0 a 100. Se calcula con cuánto bajó tu probabilidad de ganar en cada jugada: si nunca bajó, es 100. Arriba de 90 es muy bueno; entre 70 y 80 es una partida normal de club.'],
  level: ['Nivel estimado', 'Una estimación aproximada de la fuerza con la que jugaste esta partida, según tu precisión. Varía mucho de una partida a otra: tomalo como referencia, no como tu rating.'],
  key: ['Momentos clave', 'Las jugadas que más cambiaron la partida: errores, omisiones y jugadas geniales o muy buenas. Si sabemos quién sos, se muestran solo las tuyas.'],
  phases: ['Fases de la partida', 'La apertura llega hasta que se sale de la teoría (o la jugada 10). El final empieza cuando queda poco material, sin contar peones. Cada fase recibe el símbolo según tu precisión en ella.'],
  winpct: ['Probabilidad de ganar', 'El motor no solo dice quién está mejor: lo pasa a una probabilidad de ganar (de 0 a 100 %) según la evaluación. Cada jugada se clasifica según cuánto bajó esa probabilidad respecto de la mejor jugada.'],
};
const CLS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
const KEY = new Set(['brilliant', 'great', 'mistake', 'miss', 'blunder']);
const NAG = { brilliant: '!!', great: '!', inaccuracy: '?!', mistake: '?', miss: '?', blunder: '??' };
const icon = (cls) => CLS[cls].icon;
const mi = (cls, extra = '') => `<span class="mi c-${cls} ${extra}">${icon(cls)}</span>`;
function clsByLoss(loss) {
  return loss <= 2 ? 'excellent' : loss <= 5 ? 'good' : loss <= 10 ? 'inaccuracy' : loss <= 20 ? 'mistake' : 'blunder';
}

/* ================= ajustes y almacenamiento ================= */
const LS = { settings: 'ajedrez.settings', game: 'ajedrez.game', cache: 'ajedrez.cache', history: 'ajedrez.history', srs: 'ajedrez.srs', installHint: 'ajedrez.installHint', ccUser: 'ajedrez.ccUser', lastBot: 'ajedrez.lastBot', rep: 'ajedrez.rep', streak: 'ajedrez.streak' };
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
    // se guardan las posiciones de la partida actual (y de la línea principal si hay variante)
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
  me: null,          // color del usuario (partidas importadas o contra la compu)
  headers: null,     // datos de la partida importada { White, Black, WhiteElo, BlackElo, Result, Date, Link }
  resigned: null,    // color que abandonó
  main: null,        // línea principal guardada mientras se explora una variante
  retry: null, preview: null, edit: null, trainer: null,
  reviewing: false,  // recorriendo la revisión (momentos clave)
  hint: null,        // pista contra la compu
  expand: false,     // "ver más" de la explicación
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
  if (state.resigned) return state.resigned === 'w' ? '0-1' : '1-0';
  const c = new Chess(fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? '0-1' : '1-0';
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isDrawByFiftyMoves() || (g && g.isThreefoldRepetition())) return '1/2-1/2';
  if (state.headers && state.headers.Result && state.headers.Result !== '*') return state.headers.Result;
  return '*';
}
const isOver = () => gameResult(state.fens[state.fens.length - 1], state.game) !== '*';

function snapshot() {
  return { id: state.id, created: state.created, startFen: state.startFen, moves: state.main ? state.main.moves : ucisOf(state.moves), flipped: state.flipped,
    mode: state.mode, bot: state.bot, me: state.me, headers: state.headers, resigned: state.resigned };
}
function saveGame() {
  if (state.mode === 'trainer') return; // el entrenamiento no pisa la partida guardada
  store(LS.game, { ...snapshot(), variation: state.main ? { base: state.main.base, moves: ucisOf(state.moves) } : null });
  saveHistory();
}

/* ================= historial ================= */
function saveHistory() {
  if (state.mode === 'trainer') return;
  const ucis = state.main ? state.main.moves : ucisOf(state.moves);
  if (!ucis.length) return;
  const L = state.main ? buildLine(state.startFen, ucis) : { fens: state.fens, g: state.game };
  const hist = load(LS.history, []);
  const acc = state.main ? (hist.find((h) => h.id === state.id) || {}).acc : accuracies();
  const entry = { ...snapshot(), updated: Date.now(), opening: openingNameOf(L.fens, L.fens.length - 1), result: gameResult(L.fens[L.fens.length - 1], L.g), acc };
  const i = hist.findIndex((h) => h.id === state.id);
  if (i >= 0) hist[i] = entry; else hist.unshift(entry);
  hist.sort((a, b) => b.updated - a.updated);
  store(LS.history, hist.slice(0, 200));
}

/* ================= libro de aperturas ================= */
let book = null;
fetch('book.json').then((r) => r.json()).then((b) => { book = b; refresh(); }).catch(() => {});
const bookIdx = (fen) => (book ? book.pos[fnv(epd(fen))] : undefined);
function openingNameOf(fens, v) {
  if (!book) return '';
  for (let i = Math.min(v, fens.length - 1); i >= 0; i--) { const k = bookIdx(fens[i]); if (k !== undefined && k >= 0) return book.names[k]; }
  return '';
}
const openingName = (v) => openingNameOf(state.fens, v);
const opShort = (n) => {
  if (!n) return '';
  const s = n.slice(4); const i = s.indexOf(':');
  const fam = i < 0 ? s : s.slice(0, i);
  const es = (OPINFO[fam] && OPINFO[fam].es) || (typeof ES !== 'undefined' && ES[fam]);
  return es ? es + (i < 0 ? '' : s.slice(i)) : s;
};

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
  /* Jugada de la compu con un nivel de dificultad */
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
try { engine = new Engine(ENGINE_URL, 2); } catch { setTimeout(() => setStatus('Tu navegador no soporta el motor'), 0); }
let botEngine = null;
const LEVELS = [
  null,
  { elo: '~600', skill: 0, depth: 1, time: 50 },
  { elo: '~900', skill: 2, depth: 2, time: 80 },
  { elo: '~1100', skill: 5, depth: 4, time: 150 },
  { elo: '~1300', skill: 8, depth: 6, time: 250 },
  { elo: '~1500', skill: 11, depth: 8, time: 400 },
  { elo: '~1800', skill: 14, depth: 11, time: 700 },
  { elo: '~2100', skill: 17, depth: 14, time: 1000 },
  { elo: '2600+', skill: 20, depth: 18, time: 1500 },
];

function terminalResult(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { depth: 99, best: null, lines: [{ mate: 0, pv: [] }], terminal: 'mate' };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { depth: 99, best: null, lines: [{ cp: 0, pv: [] }], terminal: 'draw' };
  return null;
}
function getAn(fen) {
  const k = epd(fen); const a = cache.get(k);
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
  for (let i = 0; i <= n; i++) order.push(i);
  for (const i of order) if (i >= 0 && i <= n && !getAn(state.fens[i])) return state.fens[i];
  return null;
}
const analyzedCount = () => state.fens.filter((f) => getAn(f)).length;
async function pump() {
  if (pumping || !engine || engine.failed) return;
  pumping = true;
  let did = false;
  try {
    for (;;) {
      const fen = nextNeeded(); if (!fen) break;
      did = true;
      const t0 = performance.now();
      const res = await engine.analyze(fen, settings.depth, (info) => {
        if (BV && epd(BV.fen) === epd(fen) && info.depth >= 6) { live = { fen, ...info }; renderEval(); }
      });
      cache.set(epd(fen), res); live = null; saveCacheSoon();
      adaptDepth(performance.now() - t0);
      refresh();
    }
  } catch (e) { console.error(e); }
  pumping = false;
  if (did) { saveHistory(); refresh(); }
}
const times = [];
function adaptDepth(ms) {
  if (!settings.autoDepth) return;
  times.push(ms); if (times.length > 3) times.shift();
  if (times.length < 3) return;
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  if (avg > 2000 && settings.depth > 10) { settings.depth -= 1; times.length = 0; saveSettings(); }
  else if (avg < 700 && settings.depth < 18) { settings.depth += 1; times.length = 0; saveSettings(); }
}
function setStatus(t) { const s = $('#status'); if (s) s.textContent = t; }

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

function classifyMove(mv, fenBefore, fenAfter, A, B, prev, prevMv) {
  const winBest = winPct(A.lines[0]);
  let winPlayed = 100 - winPct(B.lines[0]);
  const isBest = A.best === mv.uci;
  if (isBest) winPlayed = Math.max(winPlayed, winBest);
  else if (A.lines[1] && A.lines[1].pv[0] === mv.uci) winPlayed = winPct(A.lines[1]);
  const loss = Math.max(0, winBest - winPlayed);
  const legal = new Chess(fenBefore).moves().length;
  let cls = isBest || legal === 1 ? 'best' : clsByLoss(loss);
  if ((cls === 'mistake' || cls === 'blunder') && prev && (prev.cls === 'mistake' || prev.cls === 'blunder') && winPlayed > 30) cls = 'miss';
  if (legal > 1 && loss <= 2 && winPlayed >= 45 && winBest <= 95 && isSacrifice(fenAfter, mv)) cls = 'brilliant';
  else if (isBest && legal > 1 && A.lines[1] && winPlayed >= 40) {
    const second = winPct(A.lines[1]);
    const recapture = mv.captured && prevMv && prevMv.captured && prevMv.to === mv.to;
    if (winBest - second >= 12 && second <= 55 && !recapture && !mv.san.endsWith('#')) cls = 'great';
  }
  return { cls, loss, best: A.best, winBest, winPlayed };
}

const clsMemo = new Map();
function classifyAll() {
  const out = [null];
  if (state.mode === 'trainer') return out.concat(state.moves.map(() => null));
  let inBook = state.startFen === START_FEN;
  for (let i = 1; i < state.fens.length; i++) {
    const mv = state.moves[i - 1];
    const A = getAn(state.fens[i - 1]), B = getAn(state.fens[i]);
    inBook = inBook && bookIdx(state.fens[i]) !== undefined;
    if (inBook) { out.push({ cls: 'book', loss: 0, best: A && A.best }); continue; }
    if (!A || !B || !A.lines[0]) { out.push(null); continue; }
    const key = epd(state.fens[i - 1]) + mv.uci + (out[i - 1] ? out[i - 1].cls : '') + A.depth + B.depth;
    let r = clsMemo.get(key);
    if (!r) { r = classifyMove(mv, state.fens[i - 1], state.fens[i], A, B, out[i - 1], state.moves[i - 2]); clsMemo.set(key, r); }
    out.push(r);
  }
  return out;
}
const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
const avg = (a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null);
function accuracies(from = 1, to = Infinity) {
  const acc = { w: [], b: [] };
  state.moves.forEach((m, i) => { const v = i + 1; const r = results[v]; if (v >= from && v <= to && r && r.cls !== 'book') acc[m.color].push(moveAccuracy(r.loss)); });
  return { w: avg(acc.w), b: avg(acc.b) };
}
/* Nivel aproximado según la precisión (orientativo) */
function accToElo(a) {
  const P = [[0, 100], [40, 300], [50, 500], [60, 750], [70, 1050], [75, 1250], [80, 1450], [85, 1700], [90, 2000], [94, 2300], [97, 2600], [100, 2900]];
  for (let i = 1; i < P.length; i++) if (a <= P[i][0]) { const [x0, y0] = P[i - 1], [x1, y1] = P[i]; return Math.round((y0 + (a - x0) / (x1 - x0) * (y1 - y0)) / 50) * 50; }
  return 2900;
}

function uciToSan(fen, uci) {
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; }
}
function evalText(fen, an) {
  if (!an || !an.lines[0]) return null;
  const l = an.lines[0]; const white = fen.split(' ')[1] === 'w';
  if (an.terminal === 'mate') return { txt: white ? '0-1' : '1-0', w: !white };
  if (an.terminal === 'draw') return { txt: '½', w: true };
  if (l.mate != null) { const m = white ? l.mate : -l.mate; return { txt: (m > 0 ? 'M' : '-M') + Math.abs(m), w: m > 0 }; }
  const cp = (white ? l.cp : -l.cp) / 100;
  return { txt: (cp > 0 ? '+' : '') + cp.toFixed(cp >= 10 || cp <= -10 ? 0 : 1), w: cp >= 0 };
}
/* Una línea del motor en notación con números de jugada */
function lineHtml(fen, ucis, n = 8) {
  const c = new Chess(fen); let s = ''; let first = true;
  for (const u of (ucis || []).slice(0, n)) {
    let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    const num = c.moveNumber() - (m.color === 'b' ? 1 : 0);
    if (m.color === 'w') s += `${num}.`; else if (first) s += `${num}…`;
    s += (first ? `<b>${figHtml(m.san)}</b>` : figHtml(m.san)) + ' ';
    first = false;
  }
  return s.trim();
}

const explCache = new Map();
function explainMove(v) {
  const res = results[v]; if (!res) return null;
  const mv = state.moves[v - 1];
  const key = epd(state.fens[v - 1]) + mv.uci + res.cls + (state.moves[v - 2] ? state.moves[v - 2].uci : '');
  if (explCache.has(key)) return explCache.get(key);
  let e = null;
  try {
    e = explain({ fenBefore: state.fens[v - 1], fenAfter: state.fens[v], mv, res, A: getAn(state.fens[v - 1]), B: getAn(state.fens[v]),
      opening: (() => { const n = openingName(v); return n ? n.slice(0, 4) + opShort(n) : n; })(), ply: v, prevMove: state.moves[v - 2] }, fmt);
  } catch (err) { console.error(err); }
  explCache.set(key, e);
  return e;
}

/* ================= navegación entre secciones ================= */
const VIEWS = { home: '#vHome', board: '#vBoard', review: '#vReview', openings: '#vOpenings', opening: '#vOpening', games: '#vGames' };
let curView = 'home';
function show(v, fromPop = false) {
  if (!VIEWS[v]) v = 'home';
  if (curView === 'board' && v !== 'board') { state.retry = null; state.preview = null; if (state.edit) { state.edit = null; $('#editPanel').hidden = true; } }
  const changed = curView !== v;
  curView = v;
  for (const [k, sel] of Object.entries(VIEWS)) $(sel).classList.toggle('on', k === v);
  if (changed && !reduceMotion.matches) {
    const el = $(VIEWS[v]);
    el.classList.remove('in-fwd', 'in-back'); el.offsetWidth;
    el.classList.add(fromPop ? 'in-back' : 'in-fwd');
    el.addEventListener('animationend', () => el.classList.remove('in-fwd', 'in-back'), { once: true });
  }
  document.body.classList.toggle('v-board', v === 'board');
  const navKey = v === 'review' ? 'games' : v === 'opening' ? 'openings' : v;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.go === navKey));
  if (!fromPop) history.pushState({ v }, '');
  refresh();
  const el = $(VIEWS[v]); if (el.classList.contains('page')) el.scrollTop = 0;
}
window.addEventListener('popstate', (e) => {
  const v = (e.state && e.state.v) || 'home';
  if (curView === 'board' && state.trainer) exitTrainer(true);
  if (curView === 'board') state.reviewing = false;
  show(v, true);
});
/* Vuelve a dibujar lo que se está viendo */
function refresh() {
  if (curView === 'board') render();
  else {
    results = classifyAll();
    if (curView === 'home') renderHome();
    else if (curView === 'review') renderReview();
    else if (curView === 'openings') renderOpenings();
    else if (curView === 'opening') renderOpening();
    else if (curView === 'games') renderHistory();
    pump();
  }
}
$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-go]'); if (!b) return;
  const go = b.dataset.go;
  if (go === 'board') { if (state.trainer) exitTrainer(true); state.reviewing = false; }
  show(go);
});

/* ================= render del tablero ================= */
let results = [null];

function sqXY(sq) {
  const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
  return state.flipped ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
}
function sqFromXY(x, y) { return state.flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y); }

const botLive = () => state.mode === 'bot' && !isOver() && !state.main;

/* Qué se ve en el tablero según el modo actual */
function boardView() {
  if (state.edit) return { fen: editFen(), last: null, badge: null, arrows: [], interactive: 'edit' };
  if (state.preview) {
    const p = state.preview;
    const nxt = p.moves[p.k];
    return { fen: p.fens[p.k], last: p.k ? p.moves[p.k - 1] : null, badge: null, arrows: nxt ? [[nxt.from, nxt.to, '#7FB6FF']] : [], interactive: false };
  }
  if (state.retry) {
    const r = state.retry;
    const arrows = r.status === 'solution' && r.best ? [[r.best.slice(0, 2), r.best.slice(2, 4), '#5DAE3E']] : [];
    if (r.attempt) return { fen: r.afterFen, last: r.attempt, badge: r.result ? r.result.cls : null, arrows, interactive: false };
    return { fen: r.fen, last: null, badge: null, arrows, interactive: r.status === 'waiting' };
  }
  const v = state.view;
  const res = results[v];
  const arrows = [];
  if (state.trainer) {
    if (state.trainer.hint) arrows.push([state.trainer.hint.slice(0, 2), state.trainer.hint.slice(2, 4), '#F5B83D']);
  } else if (botLive()) {
    if (state.hint && state.hint.fen === state.fens[v]) arrows.push([state.hint.uci.slice(0, 2), state.hint.uci.slice(2, 4), '#F5B83D']);
  } else if ((settings.arrows || state.reviewing) && res && BAD.has(res.cls) && res.best) arrows.push([res.best.slice(0, 2), res.best.slice(2, 4), '#5DAE3E']);
  return { fen: state.fens[v], last: v > 0 ? state.moves[v - 1] : null, badge: res && !botLive() ? res.cls : null, arrows, interactive: true };
}
let BV = null;

let fbKey = '';
function render(anim) {
  results = classifyAll();
  BV = boardView();
  const hideEval = !settings.evalBar || state.mode === 'trainer' || !!state.edit || botLive();
  document.body.classList.toggle('noEval', hideEval);
  document.body.classList.toggle('editing', !!state.edit);
  document.body.classList.remove('replaying');
  renderBoard(anim); renderEval(); renderBanner(); renderFeedback(); renderMoves(); renderTitle(); renderPlayers(); renderControls();
  const fk = [state.view, state.moves.length, !!state.preview, state.retry && state.retry.status, !!state.edit, state.trainer && state.trainer.msg && state.trainer.msg.san].join('|');
  if (fk !== fbKey && !reduceMotion.matches) { const fb = $('#feedback'); fb.classList.remove('enter'); fb.offsetWidth; fb.classList.add('enter'); }
  fbKey = fk;
  pump();
  maybeBotMove();
}

function placement(fen) {
  const map = {}; const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, i) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { map[FILES[f] + (8 - i)] = { color: ch === ch.toUpperCase() ? 'w' : 'b', type: ch.toLowerCase() }; f++; } } });
  return map;
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let prevPlace = null, lastBadgeKey = '', lastCheckKey = '';
let animUntil = 0, deferT = 0, lastBoardFen = '', lastSel = null;
function renderBoard(anim, ms = 190) {
  const { fen, last, badge, arrows } = BV;
  /* Si llega un redibujado (p. ej. terminó un análisis) mientras una pieza se está moviendo, lo posterga para no cortar la animación */
  const now = performance.now();
  if (!anim && now < animUntil && fen === lastBoardFen && state.selected === lastSel) {
    clearTimeout(deferT); deferT = setTimeout(() => { if (curView === 'board' && BV) renderBoard(); }, animUntil - now + 10);
    return;
  }
  clearTimeout(deferT);
  if (anim) animUntil = now + ms * 1.7;
  lastBoardFen = fen; lastSel = state.selected;
  let c = null; if (!state.edit) { try { c = new Chess(fen); } catch {} }
  const pieces = placement(fen);
  const dests = new Map();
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
    if (last && badge && sq === last.to) {
      const key = fen + badge, pop = key !== lastBadgeKey; lastBadgeKey = key;
      inner += `<div class="badge c-${badge}${pop ? ' pop' : ''}"${pop && anim && anim !== 'drop' ? ` style="animation-delay:${ms * .6 | 0}ms"` : ''}>${icon(badge)}</div>`;
    }
    if (sq === checkSq) { const key = fen; if (key !== lastCheckKey) { lastCheckKey = key; cl.push('pulse'); } }
    html += `<div class="${cl.join(' ')}" data-sq="${sq}">${inner}</div>`;
  }
  $('#squares').innerHTML = html;
  $('#arrowLayer').innerHTML = arrows.map(([a, b, col]) => arrowSvg(a, b, col, .85)).join('');
  if (!badge) lastBadgeKey = '';
  if (!checkSq) lastCheckKey = '';
  if (anim && prevPlace && !reduceMotion.matches) animateDiff(prevPlace, pieces, ms, anim === 'drop');
  prevPlace = pieces;
}

/* Anima el paso entre dos posiciones cualesquiera: las piezas que cambian de casilla se deslizan,
   las capturadas se desvanecen y las que aparecen (coronación, volver atrás una captura) entran suaves. */
const same = (p, q) => p && q && p.color === q.color && p.type === q.type;
function animateDiff(a, b, ms, drop) {
  const gone = Object.keys(a).filter((s) => !same(a[s], b[s]));
  const came = Object.keys(b).filter((s) => !same(a[s], b[s]));
  if (!gone.length && !came.length) return;
  if (gone.length + came.length > 28) return;
  const dist = (s, t) => Math.hypot(s.charCodeAt(0) - t.charCodeAt(0), s[1] - t[1]);
  const used = new Set(), pairs = [], born = [];
  const match = (test) => {
    for (const t of came) {
      if (pairs.some((p) => p[1] === t)) continue;
      let best = null, bd = 99;
      for (const s of gone) if (!used.has(s) && test(a[s], b[t]) && dist(s, t) < bd) { bd = dist(s, t); best = s; }
      if (best) { used.add(best); pairs.push([best, t]); }
    }
  };
  match(same);
  match((p, q) => p.color === q.color && (p.type === 'p' || q.type === 'p')); // coronación (o deshacerla)
  for (const t of came) if (!pairs.some((p) => p[1] === t)) born.push(t);
  const sqs = $('#squares'), ease = 'cubic-bezier(.25,.8,.35,1)';
  if (!drop) for (const [from, to] of pairs) {
    const img = sqs.querySelector(`img[data-sq="${to}"]`); if (!img) continue;
    const p = sqXY(from), q = sqXY(to);
    img.classList.add('anim');
    img.animate([{ transform: `translate(${(p.x - q.x) * 100}%, ${(p.y - q.y) * 100}%)` }, { transform: 'none' }], { duration: ms, easing: ease })
      .onfinish = () => img.classList.remove('anim');
  }
  for (const s of gone) {
    if (used.has(s)) continue;
    const cell = sqs.querySelector(`.sq[data-sq="${s}"]`); if (!cell) continue;
    const g = document.createElement('img');
    g.src = `pieces/${a[s].color}${a[s].type.toUpperCase()}.svg`; g.className = 'fading'; g.alt = '';
    cell.insertBefore(g, cell.querySelector('img'));
    g.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.85)' }], { duration: ms * 1.1, delay: drop ? 0 : ms * .45, easing: 'ease-out', fill: 'both' }).onfinish = () => g.remove();
  }
  for (const t of born) {
    const img = sqs.querySelector(`img[data-sq="${t}"]`); if (!img) continue;
    img.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: ms * 1.2, delay: ms * .3, easing: ease, fill: 'backwards' });
  }
}

/* Nombres de los jugadores */
function playerName(color, short) {
  const h = state.headers;
  if (h && (h.White || h.Black)) {
    const n = color === 'w' ? h.White : h.Black, e = color === 'w' ? h.WhiteElo : h.BlackElo;
    return short ? n || '?' : `<span class="nm">${esc(n || '?')}</span>${e ? `<span class="elo">${esc(e)}</span>` : ''}`;
  }
  if (state.mode === 'bot' && state.bot) return color === state.bot.color ? `Compu · nivel ${state.bot.level}` : 'Vos';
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
  if (!BV) return;
  const fen = BV.fen;
  let an = state.edit ? null : getAn(fen);
  let depth = an ? an.depth : null;
  if (!an && live && epd(live.fen) === epd(fen)) { an = { lines: [live.line] }; depth = live.depth; }
  $('#evalBar').classList.toggle('flipped', state.flipped);
  const pill = $('#evalPill');
  if (!an) { pill.textContent = '…'; pill.className = ''; $('#evalLine').innerHTML = '<span class="small">Analizando…</span>'; $('#evalDepth').textContent = ''; return; }
  const white = fen.split(' ')[1] === 'w';
  let w = winPct(an.lines[0]); if (!white) w = 100 - w;
  if (an.terminal === 'mate') w = white ? 0 : 100;
  if (an.terminal === 'draw') w = 50;
  $('#evalFill').style.width = w + '%';
  const e = evalText(fen, an);
  if (e) { pill.textContent = e.txt; pill.className = e.w ? '' : 'b'; }
  $('#evalLine').innerHTML = an.terminal ? (an.terminal === 'mate' ? 'Jaque mate' : 'Tablas') : lineHtml(fen, an.lines[0].pv, 7);
  $('#evalDepth').textContent = depth && depth < 90 ? `prof. ${depth}` : '';
}

function renderTitle() {
  let t = 'Análisis', s = '';
  const op = state.preview || state.retry ? '' : opShort(openingName(state.view));
  if (state.edit) { t = 'Armar una posición'; s = 'Tocá las casillas para poner piezas'; }
  else if (state.trainer) { t = famLabel(state.trainer.title.split(':')[0].trim()); s = (state.trainer.learn ? 'Lección' : 'Práctica') + (op ? ' · ' + op : ''); }
  else {
    if (state.headers && (state.headers.White || state.headers.Black)) t = `${playerName('w', true)} vs ${playerName('b', true)}`;
    else if (state.mode === 'bot') t = `Contra la compu · nivel ${state.bot.level}`;
    if (state.reviewing) s = 'Revisión' + (op ? ' · ' + op : '');
    else s = op || (state.view === 0 && state.startFen === START_FEN ? 'Posición inicial' : '');
  }
  $('#bTitle').textContent = t; $('#bSub').textContent = s;
}

/* Franja de estado: variante, entrenamiento, revisión */
function renderBanner() {
  const b = $('#banner');
  let h = '';
  if (state.edit || state.preview || state.retry) h = '';
  else if (state.trainer) {
    const t = state.trainer;
    const p = trainerProgress(t);
    h = `<span class="bt">${t.learn ? 'Aprender' : 'Practicar'} · ${p.learned} de ${p.total} líneas aprendidas</span><span class="pg"><i style="width:${p.total ? p.learned / p.total * 100 : 0}%"></i></span>`;
  } else if (state.main) {
    h = `<span class="bt">Variante desde la jugada ${Math.floor(state.main.base / 2) + 1}</span><button data-b="varBack">Volver a la partida</button><button data-b="varKeep">Conservar</button>`;
  } else if (state.reviewing) {
    const ms = keyMoments(); const k = ms.indexOf(state.view);
    h = k >= 0 ? `<span class="bt"><b>Momento clave ${k + 1} de ${ms.length}</b></span>` : `<span class="bt">Jugada ${Math.ceil(state.view / 2) || 0} de ${Math.ceil(state.moves.length / 2)} · ${ms.length} momentos clave</span>`;
    h += '<button data-b="summary">Resumen</button>';
  }
  b.innerHTML = h; b.hidden = !h;
}

function gameOverText(fen, atEnd) {
  if (atEnd && state.resigned) return state.me && state.resigned === state.me ? 'Abandonaste' : `Abandonan ${state.resigned === 'w' ? 'blancas' : 'negras'}`;
  const c = new Chess(fen);
  if (c.isCheckmate()) {
    const winner = c.turn() === 'w' ? 'b' : 'w';
    if (state.me) return winner === state.me ? '¡Jaque mate, ganaste!' : 'Jaque mate, perdiste';
    return `Jaque mate · ganan ${winner === 'w' ? 'blancas' : 'negras'}`;
  }
  if (c.isStalemate()) return 'Tablas por ahogado';
  if (c.isInsufficientMaterial()) return 'Tablas por material insuficiente';
  if (atEnd && state.game && state.game.isThreefoldRepetition()) return 'Tablas por triple repetición';
  if (c.isDrawByFiftyMoves()) return 'Tablas por la regla de 50 jugadas';
  if (atEnd && state.headers && state.headers.Result && state.headers.Result !== '*') {
    const r = state.headers.Result;
    if (r === '1/2-1/2') return 'Terminó en tablas';
    const wWon = r === '1-0';
    if (state.me) return (wWon === (state.me === 'w')) ? 'Ganaste' : 'Perdiste';
    return wWon ? 'Ganan blancas' : 'Ganan negras';
  }
  return '';
}

const ownMove = (mv) => !state.me || mv.color === state.me;
function renderFeedback() {
  const fb = $('#feedback');
  if (state.edit) { fb.innerHTML = ''; return; }
  if (state.preview) return renderPreviewFeedback(fb);
  if (state.retry) return renderRetryFeedback(fb);
  if (state.trainer) return renderTrainerFeedback(fb);
  const v = state.view;
  const over = gameOverText(state.fens[v], v === state.moves.length);

  if (botLive()) {
    const c = new Chess(state.fens[v]);
    const mv = state.moves[v - 1];
    const mine = c.turn() !== state.bot.color;
    const txt = botThinking ? 'La compu está pensando…' : mine ? 'Te toca.' : '';
    fb.innerHTML = `<div class="fb-ic coach">${COACH}</div><div class="fb-tx"><div class="fb-h"><span class="ttl">${mv ? `${fmt(mv.san)}` : 'Empieza la partida'}</span></div>
      <div class="fb-p">${txt} La evaluación y la revisión aparecen al terminar.</div></div>`;
    return;
  }
  if (v === 0) {
    const custom = state.startFen !== START_FEN && state.mode !== 'bot';
    const msg = state.mode === 'bot' ? 'Empieza la partida.' : custom ? `Posición cargada · ${new Chess(state.startFen).turn() === 'w' ? 'mueven blancas' : 'mueven negras'}` : 'Mové una pieza para empezar.';
    const sub = custom ? 'Arriba tenés la evaluación y la mejor línea. Mové una pieza para seguir analizando.' : 'Cada jugada se analiza y se explica con Stockfish, en tu dispositivo.';
    fb.innerHTML = `<div class="fb-ic coach">${COACH}</div><div class="fb-tx"><div class="fb-h"><span class="ttl">${msg}</span></div><div class="fb-p">${sub}</div></div>`;
    return;
  }
  const mv = state.moves[v - 1];
  const res = results[v];
  const num = state.fens[v - 1].split(' ')[5] + (mv.color === 'w' ? '.' : '…');
  const e = evalText(state.fens[v], getAn(state.fens[v]));
  const evHtml = e ? `<span class="ev ${e.w ? 'w' : ''}">${e.txt}</span>` : '';
  const left = state.reviewing ? `<div class="fb-ic coach">${COACH}</div>` : res ? `<button class="fb-ic c-${res.cls}" data-info="${res.cls}" data-v="${v}" aria-label="Qué significa">${icon(res.cls)}</button>` : '<div class="fb-ic c-pending">…</div>';
  if (!res) {
    fb.innerHTML = `${left}<div class="fb-tx"><div class="fb-h"><span class="ttl">${num} ${fmt(mv.san)}</span>${evHtml}</div><div class="fb-p">${over || 'Analizando la jugada…'}</div></div>`;
    return;
  }
  const ex = explainMove(v);
  let p = ex ? ex.short : '';
  if (over) p = `<b>${over}.</b> ` + (over.includes('mate') ? '' : p);
  const more = ex && ex.more && !over.includes('mate') ? ex.more : '';
  const acts = [];
  if (BAD.has(res.cls) && res.best && ownMove(mv) && !state.reviewing) acts.push(`<button data-a="retry" class="act prim">${ic('retry')}Reintentar</button>`);
  if (ex && ex.line && ex.line.length && !state.reviewing) acts.push(`<button data-a="line" class="act">${ic('next')}${ex.lineLabel}</button>`);
  if (over && v === state.moves.length && !state.reviewing && state.moves.length >= 6) acts.push(`<button data-a="review" class="act prim">${ic('chart')}Ver la revisión</button>`);
  const mark = state.reviewing ? mi(res.cls) + ' ' : '';
  fb.innerHTML = `${left}<div class="fb-tx">
    <div class="fb-h"><span class="ttl">${mark}${num} ${fmt(mv.san)} <button class="t-${res.cls} infolink" data-info="${res.cls}" data-v="${v}">${CLS[res.cls].phrase}</button></span>${evHtml}</div>
    <div class="fb-p">${p}</div>
    ${more ? (state.expand ? `<div class="fb-more">${more}</div>` : '<button class="morebtn" data-a="more">Ver más</button>') : ''}
    ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>`;
}

function renderMoves() {
  if (state.edit) { $('#moves').innerHTML = ''; return; }
  let h = '';
  const varFrom = state.main ? state.main.base : Infinity;
  const hideCls = state.mode === 'trainer' || botLive();
  for (let i = 0; i < state.moves.length; i++) {
    const m = state.moves[i];
    const n = state.fens[i].split(' ')[5];
    const res = results[i + 1];
    const mk = hideCls ? '' : res ? mi(res.cls) : '<span class="mi pending"></span>';
    const cell = `<span class="mv ${state.view === i + 1 ? 'cur' : ''} ${i >= varFrom ? 'var' : ''}" data-i="${i + 1}">${mk}<span>${figHtml(m.san)}</span></span>`;
    if (m.color === 'w') h += `<div class="mp"><span class="mn">${n}.</span>${cell}`;
    else if (i === 0) h += `<div class="mp"><span class="mn">${n}.</span><span class="mv">…</span>${cell}</div>`;
    else h += `${cell}</div>`;
  }
  if (state.moves.length && state.moves[state.moves.length - 1].color === 'w') h += '</div>';
  const el = $('#moves');
  el.innerHTML = h;
  const cur = el.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

/* Botones de abajo, según el modo */
function renderControls() {
  const B = (c, icn, label, cls = '', dis = false) => `<button data-c="${c}" class="${cls}" ${dis ? 'disabled' : ''} aria-label="${label}">${ic(icn)}${cls.includes('nav') ? '' : `<span>${label}</span>`}</button>`;
  let h = '';
  const atStart = state.view === 0, atEnd = state.view === state.moves.length;
  if (state.edit) h = '';
  else if (state.preview) {
    const p = state.preview;
    h = B('pvPrev', 'back', 'Anterior', 'nav', p.k === 0) + B('pvNext', 'next', 'Siguiente', 'nav', p.k === p.moves.length) + B('pvClose', 'x', 'Cerrar');
  } else if (state.retry) {
    h = B('flip', 'flip', 'Girar') + B('solution', 'bulb', 'Solución', 'hi') + B('retryExit', 'back', 'Volver');
  } else if (state.trainer) {
    const t = state.trainer;
    h = B('flip', 'flip', 'Girar') + B('trHint', 'bulb', 'Pista', 'hi', t.learn || t.done || t.busy) + B('trRepeat', 'retry', 'Repetir') + B('trNext', 'skip', 'Siguiente');
  } else if (state.reviewing) {
    const res = results[state.view];
    const bad = res && BAD.has(res.cls) && res.best && ownMove(state.moves[state.view - 1]);
    const ms = keyMoments();
    const nextK = ms.find((k) => k > state.view);
    h = B('prev', 'back', 'Anterior', 'nav', atStart) + B('next', 'next', 'Siguiente', 'nav', atEnd)
      + B('retry', 'retry', 'Reintentar', '', !bad) + B('best', 'bulb', 'Ver mejor', 'hi', !(res && res.best && res.cls !== 'best'))
      + B('nextKey', 'skip', nextK ? 'Momento' : 'Resumen', 'prim');
  } else if (botLive()) {
    h = B('hint', 'bulb', 'Pista', 'hi', botThinking) + B('undo', 'undo', 'Deshacer', '', !state.moves.length || botThinking) + B('flip', 'flip', 'Girar') + B('resign', 'x', 'Abandonar', '', state.moves.length < 1);
  } else {
    h = B('flip', 'flip', 'Girar') + B('undo', 'undo', 'Deshacer', '', !state.moves.length) + B('summary', 'chart', 'Revisión', 'hi', state.moves.length < 2)
      + B('prev', 'back', 'Anterior', 'nav', atStart) + B('next', 'next', 'Siguiente', 'nav', atEnd);
  }
  const el = $('#controls');
  el.innerHTML = h;
  el.style.gridTemplateColumns = `repeat(${Math.max(1, el.children.length)}, minmax(0, 1fr))`;
  el.hidden = !h;
}

/* ================= sonido ================= */
let actx = null;
function audio() {
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'triangle', vol = .18, delay = 0, to = .6) {
  if (!settings.sound) return;
  try {
    const a = audio(), t = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * to, t + dur);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + .02);
  } catch {}
}
/* Golpe de pieza de madera: ruido corto filtrado + un "toc" grave */
let noiseBuf = null;
function knock(freq = 1500, vol = .55, delay = 0, dur = .07, body = true) {
  if (!settings.sound) return;
  try {
    const a = audio(), t = a.currentTime + delay;
    if (!noiseBuf) {
      noiseBuf = a.createBuffer(1, a.sampleRate * .15 | 0, a.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    }
    const n = a.createBufferSource(); n.buffer = noiseBuf; n.playbackRate.value = .9 + Math.random() * .2;
    const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq * (.95 + Math.random() * .1); f.Q.value = 1.4;
    const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    n.connect(f).connect(g).connect(a.destination); n.start(t); n.stop(t + dur + .02);
    if (body) {
      const o = a.createOscillator(), og = a.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(80, t + dur * 1.4);
      og.gain.setValueAtTime(vol * .7, t); og.gain.exponentialRampToValueAtTime(.0001, t + dur * 1.4);
      o.connect(og).connect(a.destination); o.start(t); o.stop(t + dur * 1.5);
    }
  } catch {}
}
function moveSound(m, c, quiet) {
  if (quiet) { knock(m.captured ? 2300 : 1600, m.captured ? .32 : .22, 0, .045, false); return; }
  if (c.isCheckmate()) { knock(2200, .6); knock(1100, .5, .05); [523, 659, 784, 1047].forEach((f, i) => tone(f, .5, 'sine', .07, .12 + i * .07, 1)); return; }
  if (m.captured) { knock(2600, .7, 0, .05); knock(1200, .5, .035, .07); }
  else if (m.san.startsWith('O-O')) { knock(1500, .5); knock(1350, .45, .11); }
  else knock();
  if (m.promotion) tone(660, .22, 'sine', .09, .05, 1.5);
  if (c.inCheck()) { tone(1320, .16, 'sine', .08, .03, 1); tone(1760, .2, 'sine', .05, .09, 1); }
  else if (c.isGameOver()) [392, 523].forEach((f, i) => tone(f, .45, 'sine', .07, .1 + i * .1, 1));
}
function moveHaptic(m, c) {
  if (c.isCheckmate()) buzz([25, 60, 25, 60, 45]);
  else if (c.inCheck()) buzz([14, 45, 14]);
  else if (m.captured) buzz(22);
  else buzz(8);
}
const okSound = () => { tone(784, .12, 'sine', .12, 0, 1); tone(1175, .22, 'sine', .12, .09, 1); };
const errSound = () => { tone(196, .22, 'triangle', .14, 0, .8); };
const buzz = (p) => { if (settings.vibrate && navigator.vibrate) navigator.vibrate(p); };

/* ================= jugadas ================= */
function makeMove(from, to, promotion, doAnim = true, byBot = false) {
  if (state.retry) return retryMove(from, to, promotion, doAnim);
  if (state.trainer && !byBot) return trainerUserMove(from, to, promotion, doAnim);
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
  if (state.main && state.moves.length <= state.main.moves.length && ucisOf(state.moves).every((u, i) => u === state.main.moves[i])) {
    const view = state.view; rebuild(state.startFen, state.main.moves); state.view = view; state.main = null;
  }
  state.selected = null; state.hint = null; state.expand = false;
  const cAfter = new Chess(state.fens[state.view]);
  moveSound(m, cAfter); if (!byBot) moveHaptic(m, cAfter);
  saveGame(); render(doAnim ? true : 'drop');
  watchForBlunder(state.view);
  return true;
}

function watchForBlunder(idx) {
  const id = state.id;
  const check = () => {
    if (idx !== state.moves.length || id !== state.id || state.mode === 'trainer' || botLive()) return;
    const r = results[idx];
    if (!r) return setTimeout(check, 300);
    if (r.cls === 'blunder' && ownMove(state.moves[idx - 1])) buzz([70, 50, 70]);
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

function canMovePiece(p, c) {
  if (!p || p.color !== c.turn() || c.isGameOver()) return false;
  if (BV.interactive !== true) return false;
  if (state.mode === 'bot' && !state.main && state.view === state.moves.length && p.color === state.bot.color) return false;
  if (state.mode === 'bot' && (botThinking || state.resigned) && !state.main) return false;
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
function legalFrom(sq) { return new Chess(currentFen()).moves({ square: sq, verbose: true }).map((m) => m.to); }
boardEl.addEventListener('pointerdown', (e) => {
  if (!$('#promo').hidden) return;
  if (document.body.classList.contains('replaying')) { playTok++; document.body.classList.remove('replaying'); render(); return; }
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
    if (drag.touch) buzz(5);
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
  const sq = e ? squareAt(e.clientX, e.clientY) : null;
  if (d.moved) {
    boardEl.querySelector('.sq.hover')?.classList.remove('hover');
    if (sq && sq !== d.from && legalFrom(d.from).includes(sq)) { d.ghost?.remove(); tryMove(d.from, sq, false); return; }
    snapBack(d);
  } else if (d.wasSelected) { state.selected = null; renderBoard(); }
}
/* Pieza soltada en una casilla no válida: vuelve volando a su lugar */
function snapBack(d) {
  const g = d.ghost, cell = boardEl.querySelector(`.sq[data-sq="${d.from}"]`);
  if (!g || !cell || reduceMotion.matches) { g?.remove(); renderBoard(); return; }
  const r = cell.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const tf = getComputedStyle(g).transform;
  g.animate([{ left: g.style.left, top: g.style.top, transform: tf }, { left: cx + 'px', top: cy + 'px', transform: 'translate(-50%, -50%)' }],
    { duration: 170, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' }).onfinish = () => { g.remove(); renderBoard(); };
}
boardEl.addEventListener('pointerup', endDrag);
boardEl.addEventListener('pointercancel', () => endDrag(null));
boardEl.addEventListener('contextmenu', (e) => e.preventDefault());

/* ================= contra la compu ================= */
let botThinking = false;
async function maybeBotMove() {
  if (state.mode !== 'bot' || !state.bot || state.main || state.retry || state.preview || state.edit || botThinking || state.resigned) return;
  if (state.view !== state.moves.length || curView !== 'board') return;
  const fen = state.fens[state.view];
  const c = new Chess(fen);
  if (c.turn() !== state.bot.color || c.isGameOver() || state.game.isThreefoldRepetition()) return;
  botThinking = true; renderPlayers(); renderFeedback(); renderControls();
  const id = state.id, n = state.moves.length, t0 = performance.now();
  try {
    botEngine = botEngine || new Engine(ENGINE_URL, 1);
    const uci = await botEngine.play(fen, LEVELS[state.bot.level]);
    const wait = 450 - (performance.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    botThinking = false;
    if (uci && id === state.id && n === state.moves.length && !state.main && state.mode === 'bot' && state.view === state.moves.length && !state.retry && !state.preview) makeMove(uci.slice(0, 2), uci.slice(2, 4), uci[4], true, true);
    else render();
  } catch (e) { console.error(e); botThinking = false; render(); }
}
async function botHint() {
  const fen = state.fens[state.view];
  setStatus('Buscando una pista…');
  const a = await analyzeNow(fen);
  setStatus('');
  if (a && a.best && state.fens[state.view] === fen) { state.hint = { fen, uci: a.best }; render(); }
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
  state.retry = { idx: v, fen: state.fens[v - 1], best: res.best, played: state.moves[v - 1], status: 'waiting', tries: 0, reviewing: state.reviewing };
  state.selected = null; render();
}
async function retryMove(from, to, promotion, doAnim = true) {
  const r = state.retry;
  const c = new Chess(r.fen);
  let m; try { m = c.move({ from, to, promotion }); } catch { return false; }
  r.attempt = moveRec(m); r.afterFen = c.fen(); r.status = 'checking'; r.result = null; r.tries++;
  state.selected = null; moveSound(m, c); moveHaptic(m, c); render(doAnim ? true : 'drop');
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
  const side = new Chess(r.fen).turn() === 'w' ? 'blancas' : 'negras';
  const bestSan = uciToSan(r.fen, r.best);
  let left = `<div class="fb-ic coach">${COACH}</div>`, h = '', p = '', acts = '';
  if (r.status === 'waiting') {
    h = 'Reintentá'; p = `Buscá algo mejor que ${fmt(r.played.san)} para las ${side}.`;
  } else if (r.status === 'checking') {
    h = `${fmt(r.attempt.san)}`; p = 'Analizando…';
  } else if (r.status === 'correct') {
    left = `<div class="fb-ic c-${r.result.cls}">${icon(r.result.cls)}</div>`;
    h = `¡Bien! ${fmt(r.attempt.san)} <span class="t-${r.result.cls}">${CLS[r.result.cls].phrase}</span>`;
    p = r.attempt.uci !== r.best ? `La del motor era ${fmt(bestSan)}.` : 'Era justo la jugada del motor.';
    acts = `<button data-a="retryLine" class="act">${ic('next')}Ver cómo sigue</button><button data-a="retryExit" class="act prim">Seguir</button>`;
  } else if (r.status === 'wrong') {
    left = `<div class="fb-ic c-${r.result.cls}">${icon(r.result.cls)}</div>`;
    h = `${fmt(r.attempt.san)} <span class="t-${r.result.cls}">${CLS[r.result.cls].phrase}</span>`;
    p = 'Todavía no. Probá otra vez.';
    acts = `<button data-a="retryAgain" class="act prim">${ic('retry')}Otra vez</button>`;
  } else if (r.status === 'solution') {
    left = `<div class="fb-ic c-best">${icon('best')}</div>`;
    h = `La mejor era ${fmt(bestSan)}`; p = 'Mirá la flecha verde.';
    acts = `<button data-a="retryLine" class="act">${ic('next')}Ver la línea</button><button data-a="retryExit" class="act prim">Seguir</button>`;
  }
  fb.innerHTML = `${left}<div class="fb-tx"><div class="fb-h"><span class="ttl">${h}</span></div><div class="fb-p">${p}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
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
  p.k = k; if (d > 0) moveSound(p.moves[k - 1], new Chess(p.fens[k])); render(true);
}
function renderPreviewFeedback(fb) {
  const p = state.preview;
  let seq = '';
  p.moves.forEach((m, i) => {
    const n = p.fens[i].split(' ')[5];
    if (m.color === 'w') seq += `<span class="pn">${n}.</span>`; else if (i === 0) seq += `<span class="pn">${n}…</span>`;
    seq += `<span class="pm ${i === p.k - 1 ? 'cur' : ''}" data-k="${i + 1}">${figHtml(m.san)}</span> `;
  });
  // explicación corta de la jugada que se acaba de ver en la línea
  let why = 'Tocá ▶ o una jugada para avanzar.';
  if (p.k > 0) {
    const m = p.moves[p.k - 1];
    let d = [];
    try { d = describe(p.fens[p.k - 1], m, { fmt, ply: p.k }); } catch {}
    const c = new Chess(p.fens[p.k]);
    const txt = c.isCheckmate() ? '¡Jaque mate!' : d[0] || (m.captured ? 'Cambia material.' : 'Mejora la posición.');
    why = `<b class="san">${figHtml(m.san)}</b>: ${txt}`;
  }
  const e = p.k > 0 ? evalText(p.fens[p.k], getAn(p.fens[p.k])) : null;
  fb.innerHTML = `<div class="fb-ic coach">${COACH}</div><div class="fb-tx"><div class="fb-h"><span class="ttl">${esc(p.label)}</span>${e ? `<span class="ev ${e.w ? 'w' : ''}">${e.txt}</span>` : ''}</div><div class="pseq">${seq}</div><div class="fb-p pwhy">${why}</div></div>`;
}

/* ================= editor de posición ================= */
const PAL = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
function startEditor(fromFen, preset = null) {
  if (state.trainer) exitTrainer(true);
  state.reviewing = false;
  let board = {}, turn = 'w';
  if (preset) { board = { ...preset.board }; turn = preset.turn; }
  else {
    const c = new Chess(fromFen || START_FEN);
    for (const row of c.board()) for (const p of row) if (p) board[p.square] = p.color + p.type.toUpperCase();
    turn = c.turn();
  }
  state.edit = { board, turn, tool: 'wP', image: preset && preset.image || null };
  renderEdImage();
  $('#edMsg').textContent = state.edit.image ? 'Así leí la captura. Compará con la imagen, corregí lo que haga falta y tocá Listo.' : 'Elegí una pieza y tocá las casillas. Tocá una pieza igual para sacarla.';
  state.preview = null; state.retry = null; state.selected = null;
  $('#editPanel').hidden = false;
  renderPalette();
  if (curView !== 'board') show('board'); else render();
}
function renderPalette() {
  const ed = state.edit;
  $('#palette').innerHTML = PAL.map((p) => `<button data-t="${p}" class="${ed.tool === p ? 'on' : ''}"><img src="pieces/${p}.svg" alt=""></button>`).join('')
    + `<button data-t="x" class="erase ${ed.tool === 'x' ? 'on' : ''}" aria-label="Borrar">⌫</button>`;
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
function editFen() { return boardFen(state.edit.board, state.edit.turn); }
function boardFen(board, turn) {
  const ed = { board, turn }; const rows = [];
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
function editValidate(fen, ed = state.edit) {
  const vals = Object.values(ed.board);
  if (vals.filter((p) => p === 'wK').length !== 1) return 'Falta el rey blanco.';
  if (vals.filter((p) => p === 'bK').length !== 1) return 'Falta el rey negro.';
  for (const [sq, p] of Object.entries(ed.board)) if (p[1] === 'P' && (sq[1] === '1' || sq[1] === '8')) return 'No puede haber peones en la primera ni en la última fila.';
  try { new Chess(fen); } catch { return 'Posición inválida.'; }
  const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w';
  try { if (new Chess(f.join(' ')).inCheck()) return `El rey de las ${ed.turn === 'w' ? 'negras' : 'blancas'} está en jaque, pero les toca a las ${ed.turn === 'w' ? 'blancas' : 'negras'}.`; } catch {}
  return null;
}
$('#palette').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; state.edit.tool = b.dataset.t; renderPalette(); });
$('#edTurn').onclick = () => { state.edit.turn = state.edit.turn === 'w' ? 'b' : 'w'; renderPalette(); render(); };
$('#edClear').onclick = () => { state.edit.board = {}; render(); };
$('#edStart').onclick = () => { const t = state.edit.tool; startEditor(START_FEN); state.edit.tool = t; renderPalette(); };
$('#edCancel').onclick = () => { state.edit = null; $('#editPanel').hidden = true; renderEdImage(); render(); };
$('#edRotate').onclick = () => {
  // la captura estaba al revés: dar vuelta la posición (a1 ↔ h8)
  const ed = state.edit, nb = {}, ns = {};
  const rot = (sq) => FILES[7 - FILES.indexOf(sq[0])] + (9 - +sq[1]);
  for (const [sq, p] of Object.entries(ed.board)) nb[rot(sq)] = p;
  if (ed.image) { for (const [sq, v] of Object.entries(ed.image.samples)) ns[rot(sq)] = v; ed.image.samples = ns; }
  ed.board = nb; state.flipped = !state.flipped; render();
};
function renderEdImage() {
  const box = $('#edImg'), im = state.edit && state.edit.image;
  $('#edRotate').hidden = !im;
  box.hidden = !im;
  box.innerHTML = im ? `<img src="${im.url}" alt="Captura importada">` : '';
}
$('#gImg').onclick = pickImage;
$('#edImg').onclick = () => $('#edImg').classList.toggle('big');

/* ================= importar una captura de pantalla ================= */
async function importImage(blob) {
  if (!blob || !/^image\//.test(blob.type)) return false;
  toast('Leyendo la captura…');
  let r = null;
  try { r = await recognize(blob); } catch (e) { console.error(e); }
  if (!r) { toast('No encontré un tablero en la imagen. Probá con una captura donde se vea entero.'); return false; }
  if (curView !== 'board') show('board');
  state.flipped = r.flipped;
  let url;
  try {
    const c = r.crop, bmp = await createImageBitmap(blob, c.x, c.y, c.w, c.h);
    const cv = document.createElement('canvas'); cv.width = Math.min(600, bmp.width); cv.height = cv.width * bmp.height / bmp.width;
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    url = URL.createObjectURL(await new Promise((res) => cv.toBlob(res)));
  } catch { url = URL.createObjectURL(blob); }
  const preset = { board: r.board, turn: r.turn, image: { url, samples: r.samples } };
  const fen = boardFen(r.board, r.turn);
  if (editValidate(fen, { board: r.board, turn: r.turn })) { startEditor(null, preset); return true; }
  // posición válida: directo al análisis, con la opción de corregirla
  if (state.edit) { state.edit = null; $('#editPanel').hidden = true; renderEdImage(); }
  newGame({ mode: 'free', startFen: fen, flipped: r.flipped });
  render();
  toast(`Posición de la captura · ${r.turn === 'w' ? 'mueven blancas' : 'mueven negras'}`, { label: 'Corregir', fn: () => { const f = state.flipped; startEditor(null, preset); state.flipped = f; render(); } });
  return true;
}
function pickImage() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => inp.files[0] && importImage(inp.files[0]);
  inp.click();
}
/* Pegar (Ctrl+V): una imagen, un PGN, un FEN o un link de chess.com */
document.addEventListener('paste', (e) => {
  const items = [...(e.clipboardData?.items || [])];
  const img = items.find((i) => i.type.startsWith('image/'));
  if (img) { e.preventDefault(); importImage(img.getAsFile()); return; }
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const txt = (e.clipboardData?.getData('text') || '').trim(); if (!txt) return;
  if (importText(txt)) e.preventDefault();
});
let lastPaste = 0;
document.addEventListener('paste', () => { lastPaste = Date.now(); }, true);
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'v' || e.repeat) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const t0 = Date.now();
  setTimeout(async () => {
    if (lastPaste >= t0 || !navigator.clipboard || !navigator.clipboard.read) return;
    try {
      for (const it of await navigator.clipboard.read()) {
        const type = it.types.find((x) => x.startsWith('image/'));
        if (type) { importImage(await it.getType(type)); return; }
      }
      const txt = await navigator.clipboard.readText(); if (txt) importText(txt.trim());
    } catch {}
  }, 200);
});
document.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('image/'));
  if (f) { e.preventDefault(); importImage(f); }
});
function importText(txt) {
  if (ccLink(txt)) { show('games'); $('#ccUser').value = ccLink(txt)[0]; ccSearch(ccLink(txt)[0]); return true; }
  if (/^\s*([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+(\s|$)/.test(txt)) {
    try { const c = new Chess(txt.split(/\s+/).length < 4 ? txt.split(/\s+/)[0] + ' w - - 0 1' : txt); newGame({ mode: 'free', startFen: c.fen() }); show('board'); toast('Posición cargada'); return true; } catch { return false; }
  }
  if (/\d+\.\s*\S/.test(txt) && importPgn(txt.includes('[') ? txt.slice(txt.indexOf('[')) : txt)) { toast('Partida importada'); return true; }
  return false;
}
$('#edDone').onclick = () => {
  const fen = editFen();
  const err = editValidate(fen);
  if (err) { $('#edMsg').innerHTML = `<span class="err">${err}</span>`; errSound(); return; }
  if (state.edit.image) {
    // aprender cómo se ven las piezas de esta captura para leer mejor las próximas
    const smp = state.edit.image.samples;
    learn(Object.entries(state.edit.board).filter(([sq]) => smp[sq]).map(([sq, p]) => ({ t: p[1], vec: smp[sq] })));
    URL.revokeObjectURL(state.edit.image.url);
  }
  state.edit = null; $('#editPanel').hidden = true; renderEdImage();
  newGame({ mode: 'free', startFen: fen });
  render();
};

/* ================= partidas: nueva, cargar ================= */
function resetModes() {
  state.main = null; state.retry = null; state.preview = null; state.selected = null; state.reviewing = false; state.hint = null; state.expand = false;
  explCache.clear(); live = null;
}
function newGame({ mode = 'free', startFen = START_FEN, bot = null, flipped, me = null, headers = null } = {}) {
  if (state.trainer) exitTrainer(false);
  saveHistory();
  state.id = newId(); state.created = Date.now();
  state.mode = mode; state.bot = bot; state.me = me ?? (bot ? (bot.color === 'w' ? 'b' : 'w') : null); state.headers = headers; state.resigned = null;
  resetModes();
  rebuild(startFen, []);
  state.flipped = flipped ?? (state.me === 'b');
  saveGame();
}
function loadGame(h) {
  if (state.trainer) exitTrainer(false);
  saveHistory();
  state.id = h.id; state.created = h.created || Date.now(); state.mode = h.mode === 'bot' ? 'bot' : 'free'; state.bot = h.bot || null;
  state.me = h.me || null; state.headers = h.headers || null; state.resigned = h.resigned || null;
  resetModes();
  rebuild(h.startFen || START_FEN, h.moves || []);
  state.flipped = !!h.flipped;
  if (h.variation && h.variation.moves) {
    state.main = { moves: ucisOf(state.moves), fens: state.fens.slice(), base: h.variation.base };
    rebuild(state.startFen, h.variation.moves);
  }
  saveGame();
}

/* ================= revisión ================= */
/* Momentos clave: errores serios y jugadas geniales (las tuyas si se sabe qué color jugaste) */
function keyMoments() {
  const out = [];
  results.forEach((r, v) => {
    if (!r || !v || !KEY.has(r.cls)) return;
    if (state.me && state.moves[v - 1].color !== state.me) return;
    out.push({ v, w: r.cls === 'brilliant' || r.cls === 'great' ? 15 : r.loss });
  });
  return out.sort((a, b) => b.w - a.w).slice(0, 8).map((x) => x.v).sort((a, b) => a - b);
}
function nonPawnMaterial(fen) { let s = 0; for (const ch of fen.split(' ')[0]) { const t = ch.toLowerCase(); if ('nbrq'.includes(t)) s += VAL[t]; } return s; }
/* Fases: apertura (teoría + primeras jugadas), medio juego, final (poco material) */
function phases() {
  const n = state.moves.length;
  let lastBook = 0; results.forEach((r, v) => { if (r && r.cls === 'book') lastBook = v; });
  let eStart = n + 1;
  for (let v = 1; v <= n; v++) if (nonPawnMaterial(state.fens[v]) <= 26) { eStart = v; break; }
  const oEnd = Math.min(Math.max(lastBook, Math.min(n, 20)), eStart - 1);
  return [[1, oEnd], [oEnd + 1, eStart - 1], [eStart, n]];
}
function gradeOf(from, to, color) {
  if (from > to) return null;
  let book = 0; const acc = [];
  for (let v = from; v <= to; v++) {
    const r = results[v]; const m = state.moves[v - 1];
    if (!r || m.color !== color) continue;
    if (r.cls === 'book') book++; else acc.push(moveAccuracy(r.loss));
  }
  if (!acc.length) return book ? 'book' : null;
  const a = avg(acc);
  return a >= 88 ? 'best' : a >= 78 ? 'excellent' : a >= 68 ? 'good' : a >= 55 ? 'inaccuracy' : a >= 40 ? 'mistake' : 'blunder';
}
function coachSummary(acc) {
  const me = state.me;
  const n = state.moves.length;
  const res = gameResult(state.fens[n], state.game);
  const parts = [];
  const qual = (a) => (a == null ? '' : a >= 90 ? 'muy preciso' : a >= 80 ? 'bien' : a >= 70 ? 'correcto, con algunos errores' : 'con varios errores');
  if (me) {
    const won = res === (me === 'w' ? '1-0' : '0-1'), lost = res === (me === 'w' ? '0-1' : '1-0');
    const a = acc[me];
    const start = won ? 'Ganaste' : lost ? 'Perdiste' : res === '1/2-1/2' ? 'Tablas' : 'Partida en curso';
    parts.push(a != null ? `${start}, y jugaste ${qual(a)}.` : `${start}.`);
  } else if (acc.w != null && acc.b != null) {
    parts.push(acc.w > acc.b + 5 ? 'Blancas jugaron mejor esta partida.' : acc.b > acc.w + 5 ? 'Negras jugaron mejor esta partida.' : 'Partida pareja en precisión.');
  }
  // fases
  const ph = phases(); const names = ['la apertura', 'el medio juego', 'el final'];
  const col = me || 'w';
  const scores = ph.map(([a, b]) => { const x = []; for (let v = a; v <= b; v++) { const r = results[v]; if (r && r.cls !== 'book' && state.moves[v - 1].color === col) x.push(moveAccuracy(r.loss)); } return x.length >= 3 ? avg(x) : null; });
  const valid = scores.map((s, i) => [s, i]).filter(([s]) => s != null);
  if (me && valid.length >= 2) {
    valid.sort((a, b) => b[0] - a[0]);
    parts.push(`Tu mejor fase fue ${names[valid[0][1]]}; ${valid[valid.length - 1][0] < 70 ? `en ${names[valid[valid.length - 1][1]]} se te complicó` : `en ${names[valid[valid.length - 1][1]]} bajaste un poco`}.`);
  }
  // momento de quiebre
  let worst = null;
  results.forEach((r, v) => { if (r && v && BAD.has(r.cls) && (!me || state.moves[v - 1].color === me) && (!worst || r.loss > worst.r.loss)) worst = { v, r }; });
  if (worst && worst.r.loss >= 10) {
    const m = state.moves[worst.v - 1];
    parts.push(`El punto de quiebre fue ${state.fens[worst.v - 1].split(' ')[5]}${m.color === 'w' ? '.' : '…'}${fmt(m.san)}${NAG[worst.r.cls] || ''}.`);
  } else if (n > 10) parts.push(me ? 'No cometiste errores graves.' : 'No hubo errores graves.');
  const ms = keyMoments().length;
  if (ms) parts.push(`Veamos ${ms === 1 ? 'el momento clave' : `${ms} momentos clave`}.`);
  return parts.join(' ');
}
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
  const ms = new Set(keyMoments());
  const COL = { blunder: '#D93C42', mistake: '#E07A28', miss: '#D8603F', brilliant: '#22B5A6', great: '#4C7FE0', inaccuracy: '#D9A520' };
  results.forEach((r, i) => { if (r && COL[r.cls] && (ms.has(i) || r.cls === 'blunder')) dots += `<circle cx="${P[i][0].toFixed(1)}" cy="${P[i][1].toFixed(1)}" r="3.6" fill="${COL[r.cls]}" />`; });
  return `<svg class="graph" id="graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Gráfico de la evaluación. Tocá para ir a una jugada.">
    <rect width="${W}" height="${H}" fill="#3A3E47"/>
    <polygon points="0,${H} ${line} ${W},${H}" fill="#E9ECF1"/>
    <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#9AA1AE" stroke-width=".6" stroke-dasharray="3 3"/>
    ${dots}</svg>`;
}
function renderReview() {
  const body = $('#reviewBody');
  const n = state.moves.length;
  $('#rSub').textContent = state.headers && (state.headers.White || state.headers.Black) ? `${playerName('w', true)} vs ${playerName('b', true)}` : opShort(openingName(n));
  if (n < 2) { body.innerHTML = '<p class="small">Todavía no hay jugadas para revisar.</p>'; return; }
  const total = state.fens.length, done = analyzedCount();
  const pending = state.moves.filter((_, i) => !results[i + 1]).length;
  const acc = accuracies();
  let h = '';
  if (pending) {
    h += `<div class="card"><div class="big">Analizando la partida…</div><div class="small" style="margin:4px 0 10px">${done} de ${total} posiciones · profundidad ${settings.depth}. Podés esperar acá o seguir usando la app.</div><div class="prog"><i style="width:${(done / total * 100).toFixed(0)}%"></i></div></div>`;
  }
  h += `<div class="coachrow"><span class="avatar">${COACH}</span><p class="bubble">${pending ? 'Estoy revisando tu partida jugada por jugada. En un momento te cuento cómo te fue.' : coachSummary(acc)}</p></div>`;
  const who = (c) => (state.me === c ? 'Vos' : esc(playerName(c, true)));
  const accCard = (c) => `<div class="${state.me === c ? 'me' : ''}"><span class="who"><span class="sw ${c}" style="width:12px;height:12px;border-radius:3px;border:1px solid #5A5F6A;background:${c === 'w' ? '#ECEEF2' : '#0E0F12'}"></span>${who(c)}</span>
    <span class="n">${acc[c] ?? '—'}</span><span class="small">${acc[c] != null && nMoves(c) >= 10 ? `<button class="infolink" data-info="accuracy">precisión</button> · <button class="infolink" data-info="level">nivel estimado ~${accToElo(acc[c])}</button>` : '<button class="infolink" data-info="accuracy">precisión</button>'}</span></div>`;
  const nMoves = (c) => state.moves.filter((m, i) => m.color === c && results[i + 1] && results[i + 1].cls !== 'book').length;
  h += `<div class="accs">${accCard('w')}${accCard('b')}</div>`;
  h += `<div class="gcard">${evalGraph()}</div>`;
  const ms = keyMoments();
  if (ms.length && !pending) {
    h += `<div class="sechd"><span>Momentos clave</span><button class="infobtn" data-info="key" aria-label="Qué son">?</button></div><div class="krow">${ms.map((v) => { const m = state.moves[v - 1]; const r = results[v]; return `<button class="kchip" data-k="${v}">${mi(r.cls)}${state.fens[v - 1].split(' ')[5]}${m.color === 'w' ? '.' : '…'} ${figHtml(m.san)}</button>`; }).join('')}</div>`;
  }
  h += `<div class="rbtns">${ms.length ? `<button class="btn primary wide" data-r="start">Ver momentos clave</button>` : ''}<button class="btn wide" data-r="walk">Jugada por jugada</button></div>`;
  // tabla de clasificaciones
  const cnt = { w: {}, b: {} };
  state.moves.forEach((m, i) => { const r = results[i + 1]; if (r) cnt[m.color][r.cls] = (cnt[m.color][r.cls] || 0) + 1; });
  h += `<div class="ctable"><div class="hd"><span style="flex:1"></span><span class="n">${who('w')}</span><span class="n">${who('b')}</span></div>`;
  for (const k of CLS_ORDER) {
    const a = cnt.w[k] || 0, b = cnt.b[k] || 0;
    h += `<div class="r ${a + b ? '' : 'zero'}" data-info="${k}">${mi(k)}<span class="nm">${CLS[k].name}</span><span class="n ${a ? 'h t-' + k : ''}">${a}</span><span class="n ${b ? 'h t-' + k : ''}">${b}</span></div>`;
  }
  h += '<div class="small tip">Tocá una fila para ver qué significa.</div></div>';
  // fases
  const ph = phases();
  const cell = (g) => `<span class="g">${g ? mi(g) : '<span class="small">—</span>'}</span>`;
  h += `<div class="phases" data-info="phases"><span></span><span class="ph">Apertura</span><span class="ph">Medio juego</span><span class="ph">Final</span>`;
  for (const c of ['w', 'b']) h += `<span class="who">${who(c)}</span>${ph.map(([a, b]) => cell(gradeOf(a, b, c))).join('')}`;
  h += '</div>';
  h += `<p class="small">El nivel estimado es orientativo: sale de la precisión de las jugadas.</p>`;
  body.innerHTML = h;
}
$('#reviewBody').addEventListener('click', (e) => {
  const g = e.target.closest('#graph');
  if (g) { const r = g.getBoundingClientRect(); enterReview(Math.round((e.clientX - r.left) / r.width * state.moves.length)); return; }
  const k = e.target.closest('[data-k]'); if (k) { enterReview(+k.dataset.k); return; }
  const b = e.target.closest('[data-r]'); if (!b) return;
  if (b.dataset.r === 'start') enterReview(keyMoments()[0] || 1);
  else enterReview(1);
});
function enterReview(v) {
  if (state.main) variationBack();
  state.reviewing = true; state.retry = null; state.preview = null; state.expand = false;
  v = Math.max(0, Math.min(state.moves.length, v));
  const replay = v > 1 && !reduceMotion.matches;
  state.view = replay ? 0 : v;
  show('board');
  if (replay) setTimeout(() => playTo(v), 260);
}
function openReview() {
  if (state.trainer) exitTrainer(true);
  state.reviewing = false;
  show('review');
}
$('#rBack').onclick = () => history.back();

/* ================= inicio ================= */
function miniBoard(fen, last, flipped) {
  const P = placement(fen); let h = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const sq = flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y);
    const f = FILES.indexOf(sq[0]), r = +sq[1];
    const p = P[sq];
    h += `<div class="${(f + r) % 2 === 0 ? 'l' : 'd'}${last && (sq === last.from || sq === last.to) ? ' h' : ''}">${p ? `<img src="pieces/${p.color}${p.type.toUpperCase()}.svg" alt="">` : ''}</div>`;
  }
  return `<div class="mini" aria-hidden="true">${h}</div>`;
}
function srsStats() {
  const srs = load(LS.srs, {}); const now = Date.now();
  const due = {}; let nDue = 0, learned = 0;
  const R = repGet(), useRep = R.w.length + R.b.length > 0;
  for (const [k, r] of Object.entries(srs)) {
    const title = k.split('|')[0], color = k.split('|')[1];
    if (useRep && !R[color].includes(title.split(':')[0].trim())) { if (r.box >= 2) learned++; continue; }
    if (r.box >= 2) learned++;
    if (r.due <= now) { nDue++; const id = title + '|' + color; due[id] = (due[id] || 0) + 1; }
  }
  const top = Object.entries(due).sort((a, b) => b[1] - a[1]);
  return { nDue, learned, top };
}
function dueCard(s) {
  if (!s.nDue) return '';
  const names = [...new Set(s.top.map(([id]) => id.split('|')[0].split(':')[0]))].slice(0, 2).join(' · ');
  return `<button class="card due" data-due="1"><span class="ico">${ic('clock')}</span><span class="grow"><b class="big">Repaso de hoy · ${s.nDue} ${s.nDue === 1 ? 'línea' : 'líneas'}</b><span class="small">${esc(names)}</span></span>${ic('next')}</button>`;
}
function renderHome() {
  const n = state.moves.length;
  let cont = '';
  if (n || state.startFen !== START_FEN) {
    const title = state.headers && (state.headers.White || state.headers.Black) ? `${esc(playerName('w', true))} vs ${esc(playerName('b', true))}` : state.mode === 'bot' ? `Contra la compu · nivel ${state.bot.level}` : 'Análisis';
    const turn = new Chess(state.fens[n]).turn();
    const sub = `${esc(opShort(openingName(n))) || 'Posición propia'} · jugada ${Math.ceil(n / 2) || 1}${state.mode === 'bot' && !isOver() ? (turn === state.bot.color ? ' · le toca a la compu' : ' · te toca') : ''}`;
    cont = `<div class="card cont">${miniBoard(state.fens[n], state.moves[n - 1], state.flipped)}<div class="tx"><span class="kicker">Seguí donde dejaste</span><span class="big">${title}</span><span class="small">${sub}</span>
      <div style="display:flex;gap:8px;margin-top:4px"><button class="btn primary" data-home="continue">Seguir</button>${n >= 6 ? '<button class="btn" data-home="review">Revisión</button>' : ''}</div></div></div>`;
  }
  $('#homeCont').innerHTML = cont;
  const s = srsStats();
  $('#homeDue').innerHTML = dueCard(s);
  const st = streakNow();
  $('#homeOpProg').textContent = (st ? `Racha de ${st} ${st === 1 ? 'día' : 'días'} · ` : '') + (s.learned ? `${s.learned} ${s.learned === 1 ? 'línea aprendida' : 'líneas aprendidas'}` : 'Aprendé la teoría');
  const last = load(LS.history, []).find((h) => h.id !== state.id && h.acc && (h.acc.w != null || h.acc.b != null));
  if (last) {
    const a = last.me ? last.acc[last.me] : (last.acc.w ?? last.acc.b);
    $('#homeLast').innerHTML = `<button class="card" data-hist="${last.id}"><span class="bigacc">${a ?? '—'}</span><span class="grow"><b>${esc(histTitle(last))}</b><span class="small">${esc(histSub(last))}</span></span>${ic('next')}</button>`;
  } else $('#homeLast').innerHTML = '';
}
$('#vHome').addEventListener('click', (e) => {
  const d = e.target.closest('[data-due]'); if (d) { startDue(); return; }
  const hh = e.target.closest('[data-hist]'); if (hh) { openHist(hh.dataset.hist); return; }
  const b = e.target.closest('[data-home]'); if (!b) return;
  const a = b.dataset.home;
  if (a === 'continue') { state.reviewing = false; show('board'); }
  else if (a === 'review') openReview();
  else if (a === 'free') { newGame({ mode: 'free' }); show('board'); }
  else if (a === 'import') { show('games'); setTimeout(() => $('#ccUser').focus(), 50); }
  else if (a === 'openings') show('openings');
  else if (a === 'games') show('games');
});
$('#homeSettings').onclick = () => openSettings();

/* ================= partidas guardadas ================= */
function resultFor(h) {
  const r = h.result;
  if (!r || r === '*') return { t: '…', c: '' };
  if (r === '1/2-1/2') return { t: '½', c: '' };
  if (h.me) { const won = (r === '1-0') === (h.me === 'w'); return won ? { t: 'G', c: 'win' } : { t: 'P', c: 'loss' }; }
  return { t: r === '1-0' ? '1-0' : '0-1', c: '' };
}
function histTitle(h) {
  if (h.headers && (h.headers.White || h.headers.Black)) return `${h.headers.White || '?'} vs ${h.headers.Black || '?'}`;
  if (h.mode === 'bot' && h.bot) return `Contra la compu · nivel ${h.bot.level}`;
  return h.opening ? h.opening.slice(4) : (h.startFen && h.startFen !== START_FEN ? 'Posición propia' : 'Análisis');
}
function histSub(h) {
  const d = new Date(h.updated);
  const when = d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
  const op = h.headers && h.opening ? ' · ' + h.opening.slice(4).split(':')[0] : '';
  return `${when}${op} · ${Math.ceil(h.moves.length / 2)} jugadas`;
}
function renderHistory() {
  const hist = load(LS.history, []);
  if (!hist.length) { $('#historyList').innerHTML = '<p class="small">Todavía no hay partidas. Se guardan solas mientras analizás o jugás.</p>'; return; }
  $('#historyList').innerHTML = '<div class="grow2">' + hist.map((h) => {
    const r = resultFor(h);
    const a = h.acc ? (h.me ? h.acc[h.me] : null) : null;
    const accTxt = a != null ? `<span class="acc">${a}</span>` : h.acc && (h.acc.w != null || h.acc.b != null) ? `<span class="small">${h.acc.w ?? '—'} / ${h.acc.b ?? '—'}</span>` : '';
    return `<div class="gitem ${h.id === state.id ? 'curg' : ''}" data-id="${h.id}" role="button" tabindex="0"><span class="res ${r.c}">${r.t}</span>
      <span class="grow"><b>${esc(histTitle(h))}</b><span class="small">${esc(histSub(h))}</span></span>${accTxt}
      <button class="del" data-del="${h.id}" aria-label="Borrar partida">${ic('trash')}</button></div>`;
  }).join('') + '</div>';
}
function openHist(id) {
  const h = load(LS.history, []).find((x) => x.id === id); if (!h) return;
  loadGame(h);
  if (h.moves.length >= 6 && (h.result !== '*' || h.headers)) openReview();
  else { state.reviewing = false; show('board'); }
}
$('#historyList').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    if (!confirm('¿Borrar esta partida?')) return;
    store(LS.history, load(LS.history, []).filter((h) => h.id !== del.dataset.del));
    renderHistory(); return;
  }
  const it = e.target.closest('.gitem'); if (it) openHist(it.dataset.id);
});
$('#gPgn').onclick = () => openPgn(true);

/* ================= importar de chess.com ================= */
let ccGames = [];
const ccLink = (s) => s.match(/chess\.com\/(?:[a-z]{2}\/)?(?:analysis\/)?game\/(live|daily)\/(\d+)/i);
async function ccFetch(url) {
  const r = await fetch(url);
  if (r.status === 404) throw new Error('notfound');
  if (!r.ok) throw new Error('http');
  return r.json();
}
async function ccLoadGames(user, months = 2) {
  const arch = await ccFetch(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`);
  const list = (arch.archives || []).slice(-months).reverse();
  let games = [];
  for (const u of list) { const m = await ccFetch(u); games = games.concat((m.games || []).filter((g) => g.rules === 'chess' && g.pgn)); if (games.length >= 30 && months <= 2) break; }
  return games.sort((a, b) => b.end_time - a.end_time);
}
async function ccSearch(input) {
  const msg = $('#ccMsg');
  input = input.trim(); if (!input) return;
  if (!navigator.onLine) { msg.innerHTML = '<span class="err">Sin conexión.</span> Para traer partidas de chess.com hace falta internet (o pegá el PGN).'; return; }
  const link = ccLink(input);
  let user = link ? load(LS.ccUser, '') : input.replace(/^@/, '').toLowerCase();
  if (link && !user) { msg.innerHTML = 'Para abrir un link, primero buscá tu usuario de chess.com una vez (así encuentro la partida).'; return; }
  if (!/^[a-z0-9_-]{2,30}$/i.test(user)) { msg.innerHTML = '<span class="err">Ese usuario no parece válido.</span>'; return; }
  msg.textContent = link ? 'Buscando la partida…' : `Buscando las partidas de ${user}…`;
  $('#ccList').innerHTML = '';
  try {
    const games = await ccLoadGames(user, link ? 6 : 2);
    store(LS.ccUser, user);
    if (link) {
      const g = games.find((x) => x.url && x.url.endsWith('/' + link[2]));
      if (!g) { msg.innerHTML = 'No encontré esa partida entre las últimas de tu usuario. Probá con el PGN: en chess.com, <b>Compartir → PGN</b>.'; return; }
      importCc(g, user); return;
    }
    ccGames = games.slice(0, 40);
    if (!ccGames.length) { msg.textContent = 'No encontré partidas recientes de ese usuario.'; return; }
    msg.textContent = `Últimas partidas de ${user}. Tocá una para revisarla.`;
    $('#ccList').innerHTML = '<div class="grow2">' + ccGames.map((g, i) => {
      const meW = g.white.username.toLowerCase() === user;
      const me = meW ? g.white : g.black, op = meW ? g.black : g.white;
      const r = me.result === 'win' ? { t: 'G', c: 'win' } : ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(me.result) ? { t: '½', c: '' } : { t: 'P', c: 'loss' };
      const d = new Date(g.end_time * 1000).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
      const tc = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rápida', daily: 'Diaria' }[g.time_class] || g.time_class;
      return `<button class="gitem" data-cc="${i}"><span class="res ${r.c}">${r.t}</span><span class="grow"><b>vs ${esc(op.username)} (${op.rating})</b><span class="small">${d} · ${tc} · con ${meW ? 'blancas' : 'negras'}</span></span>${ic('next')}</button>`;
    }).join('') + '</div>';
  } catch (e) {
    msg.innerHTML = e.message === 'notfound' ? '<span class="err">No existe ese usuario en chess.com.</span>' : '<span class="err">No pude conectarme con chess.com.</span> Probá de nuevo o pegá el PGN.';
  }
}
function importCc(g, user) {
  const meW = g.white.username.toLowerCase() === user.toLowerCase();
  const ok = importPgn(g.pgn, { me: meW ? 'w' : 'b', link: g.url });
  if (!ok) $('#ccMsg').innerHTML = '<span class="err">No pude leer esa partida.</span>';
}
$('#ccForm').addEventListener('submit', (e) => { e.preventDefault(); ccSearch($('#ccUser').value); });
$('#ccList').addEventListener('click', (e) => { const b = e.target.closest('[data-cc]'); if (b) importCc(ccGames[+b.dataset.cc], load(LS.ccUser, '')); });
{ const u = load(LS.ccUser, ''); if (u) $('#ccUser').value = u; }

/* Importa un PGN y abre la revisión */
function importPgn(txt, opts = {}) {
  const c = new Chess();
  try { c.loadPgn(txt.trim()); } catch (err) { return false; }
  const hdr = c.getHeaders();
  const hist = c.history({ verbose: true });
  if (!hist.length) return false;
  const pick = ['White', 'Black', 'WhiteElo', 'BlackElo', 'Result', 'Date', 'Event', 'TimeControl'];
  const headers = {}; for (const k of pick) if (hdr[k] && hdr[k] !== '?' && hdr[k] !== '-') headers[k] = hdr[k];
  if (opts.link || hdr.Link) headers.Link = opts.link || hdr.Link;
  let me = opts.me || null;
  const u = load(LS.ccUser, '');
  if (!me && u) { if ((hdr.White || '').toLowerCase() === u) me = 'w'; else if ((hdr.Black || '').toLowerCase() === u) me = 'b'; }
  const hasNames = headers.White || headers.Black;
  newGame({ mode: 'free', startFen: hdr.FEN || START_FEN, me, headers: hasNames || headers.Result ? headers : null, flipped: me === 'b' });
  rebuild(state.startFen, hist.map((m) => m.from + m.to + (m.promotion || '')));
  state.view = 0;
  saveGame();
  openReview();
  return true;
}

/* ================= aperturas ================= */
const ALIAS = { siciliana: 'sicilian', italiana: 'italian', española: 'ruy lopez', espanola: 'ruy lopez', francesa: 'french', inglesa: 'english', escandinava: 'scandinavian', holandesa: 'dutch', eslava: 'slav', india: 'indian', dama: "queen's", rey: "king's", 'caro': 'caro-kann', 'caro-kann': 'caro-kann', escocesa: 'scotch', vienesa: 'vienna', petrov: 'petrov', alekhine: 'alekhine', pirc: 'pirc', moderna: 'modern', londres: 'london', gambito: 'gambit', defensa: 'defense', apertura: 'opening', catalana: 'catalan', benoni: 'benoni', grunfeld: 'grünfeld', nimzoindia: 'nimzo-indian', nimzo: 'nimzo', budapest: 'budapest', evans: 'evans', rusa: 'russian', polaca: 'polish', holandés: 'dutch' };
var ES = { 'Sicilian Defense': 'Siciliana', 'Italian Game': 'Italiana', 'Ruy Lopez': 'Española (Ruy López)', 'French Defense': 'Francesa', 'Caro-Kann Defense': 'Caro-Kann', "Queen's Gambit Declined": 'Gambito de dama rehusado', "Queen's Gambit Accepted": 'Gambito de dama aceptado', 'English Opening': 'Inglesa', 'Scandinavian Defense': 'Escandinava', 'Slav Defense': 'Eslava', "King's Indian Defense": 'India de rey', 'Nimzo-Indian Defense': 'Nimzoindia', 'Dutch Defense': 'Holandesa', 'Scotch Game': 'Escocesa', 'Vienna Game': 'Vienesa', 'Petrov\'s Defense': 'Petrov', 'Alekhine Defense': 'Alekhine', 'Pirc Defense': 'Pirc', 'Modern Defense': 'Moderna', 'Grünfeld Defense': 'Grünfeld', 'Catalan Opening': 'Catalana', "King's Gambit Accepted": 'Gambito de rey aceptado', "King's Gambit Declined": 'Gambito de rey rehusado', 'London System': 'Sistema Londres', "Queen's Indian Defense": 'India de dama', 'Benoni Defense': 'Benoni', 'Four Knights Game': 'Cuatro caballos', 'Philidor Defense': 'Philidor', 'Two Knights Defense': 'Dos caballos' };
const famLabel = (n) => (OPINFO[n] && OPINFO[n].es) || ES[n] || n;
let FAM = null, FAMLEAVES = new Map();
function families() {
  const fam = new Map();
  book.lines.forEach(([ni], idx) => {
    const name = book.names[ni].slice(4); const f = name.split(':')[0].trim();
    if (!fam.has(f)) fam.set(f, []);
    fam.get(f).push(idx);
  });
  return fam;
}
const defaultColor = (name) => (/defen[cs]e|counter|gambit declined|refused/i.test(name) ? 'b' : 'w');
function famLeaves(name) { if (!FAMLEAVES.has(name)) FAMLEAVES.set(name, buildTree(FAM.get(name)).leaves.length); return FAMLEAVES.get(name); }
let opFilter = 'all';
function renderOpenings() {
  const s = srsStats();
  $('#opDue').innerHTML = dueCard(s);
  if (!book) { $('#opList').innerHTML = '<p class="small">Cargando el libro de aperturas…</p>'; return; }
  FAM = FAM || families();
  const q = $('#opSearch').value.trim().toLowerCase();
  let terms = q ? q.split(/\s+/).map((w) => ALIAS[w] || w) : [];
  if (q && ALIAS[q]) terms = [ALIAS[q]];
  const srs = load(LS.srs, {});
  const prog = {};
  for (const [k, r] of Object.entries(srs)) { const f = k.split('|')[0].split(':')[0].trim(); prog[f] = prog[f] || { seen: 0, learned: 0 }; prog[f].seen++; if (r.box >= 2) prog[f].learned++; }
  let list = [...FAM.entries()].filter(([name]) => terms.every((w) => name.toLowerCase().includes(w) || famLabel(name).toLowerCase().includes(w)));
  if (opFilter === 'w' || opFilter === 'b') list = list.filter(([n]) => defaultColor(n) === opFilter);
  if (opFilter === 'prog') list = list.filter(([n]) => prog[n]);
  list.sort((a, b) => (prog[b[0]] ? 1 : 0) - (prog[a[0]] ? 1 : 0) || b[1].length - a[1].length);
  list = list.slice(0, 60);
  const R = repGet(); const repFams = [...new Set([...R.w, ...R.b])];
  let top = '';
  if (!q && opFilter === 'all' && repFams.length) {
    top = `<h2 class="sec">Mi repertorio</h2>` + repFams.map((name) => { const p = prog[name]; const tot = famLeaves(name); const pct = p ? Math.min(100, p.learned / tot * 100) : 0;
      return `<button class="orow rep" data-f="${esc(name)}"><span class="sw ${R.w.includes(name) ? 'w' : 'b'}"></span><span class="grow"><span class="top"><span class="nm">${ic('star')}${esc(famLabel(name))}</span><span class="small">${p ? p.learned : 0}/${tot}</span></span><span class="pgb"><i style="width:${pct}%"></i></span></span></button>`; }).join('') + `<h2 class="sec">Todas</h2>`;
    list = list.filter(([n]) => !repFams.includes(n));
  }
  $('#opList').innerHTML = top + list.map(([name, idxs]) => {
    const p = prog[name]; const tot = famLeaves(name);
    const pct = p ? Math.min(100, p.learned / tot * 100) : 0;
    return `<button class="orow" data-f="${esc(name)}"><span class="sw ${defaultColor(name)}"></span><span class="grow"><span class="top"><span class="nm">${esc(famLabel(name))}</span><span class="small">${p ? `${p.learned}/${tot}` : `${tot} líneas`}</span></span>
      ${famLabel(name) !== name ? `<span class="small">${esc(name)}</span>` : ''}${p ? `<span class="pgb"><i style="width:${pct}%"></i></span>` : ''}</span></button>`;
  }).join('') || (top ? '' : '<p class="small">No encontré aperturas con ese nombre. Probá en inglés (ej. "sicilian", "french").</p>');
}
$('#opSearch').addEventListener('input', renderOpenings);
$('#opChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]'); if (!b) return;
  opFilter = b.dataset.f;
  document.querySelectorAll('#opChips .chip').forEach((c) => c.classList.toggle('on', c === b));
  renderOpenings();
});
$('#opList').addEventListener('click', (e) => { const b = e.target.closest('.orow'); if (b) openTrainerFor(b.dataset.f); });
$('#vOpenings').addEventListener('click', (e) => { if (e.target.closest('[data-due]')) startDue(); });

/* ================= entrenador de aperturas ================= */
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
function pickLeaf(t, under, preferNew = false) {
  const srs = load(LS.srs, {}); const now = Date.now();
  const pool = under ? t.leaves.filter((l) => l.path.length >= under.path.length && under.path.every((u, i) => l.path[i] === u)) : t.leaves;
  const info = pool.map((l) => ({ l, r: srs[t.keyBase + l.path.join(' ')] }));
  const due = info.filter((x) => x.r && x.r.due <= now).sort((a, b) => a.r.due - b.r.due);
  const fresh = info.filter((x) => !x.r);
  if (preferNew && fresh.length) return fresh[0].l;
  if (due.length) return due[0].l;
  if (fresh.length) return fresh[Math.floor(Math.random() * Math.min(3, fresh.length))].l;
  info.sort((a, b) => a.r.due - b.r.due);
  return info[0].l;
}
function idxsForTitle(title) {
  FAM = FAM || families();
  const [fam, v] = title.split(':').map((x) => x && x.trim());
  const all = FAM.get(fam) || [];
  return v ? all.filter((i) => book.names[book.lines[i][0]].slice(4).split(':')[1]?.split(',')[0].trim() === v) : all;
}
function startTrainer(title, lineIdxs, color, learn, target = null) {
  if (!lineIdxs.length) return;
  if (!state.trainer) state.saved = { ...snapshot() };
  saveGame();
  const { root, leaves } = buildTree(lineIdxs);
  state.trainer = { title, color, learn, baseLearn: learn, root, leaves, keyBase: trainerKeyBase(title.split(':')[0].trim(), color), node: root, target: null, errors: 0, done: false, msg: null, hint: null, busy: false, first: true };
  state.mode = 'trainer'; state.main = null; state.retry = null; state.preview = null; state.bot = null; state.reviewing = false; state.headers = null; state.me = null; state.resigned = null;
  state.flipped = color === 'b';
  trainerNextLine(target ? state.trainer.leaves.find((l) => l.path.join(' ') === target) : null);
  if (curView !== 'board') show('board');
}
function startDue() {
  if (!book) return;
  const s = srsStats(); if (!s.top.length) return;
  const [title, color] = s.top[0][0].split('|');
  startTrainer(title, idxsForTitle(title), color, false);
}
function trainerNextLine(target) {
  const t = state.trainer;
  if (!target) t.learn = t.baseLearn;
  t.target = target || pickLeaf(t, null, t.learn); t.node = t.root; t.errors = 0; t.done = false; t.msg = null; t.hint = null;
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
      makeMove(u.slice(0, 2), u.slice(2, 4), u[4], true, true);
      t.busy = false;
      trainerContinue();
    }, 500);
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
    if (u !== trainerExpected(t)) t.target = pickLeaf(t, child);
    t.node = child; t.msg = { ok: true, san: m.san };
    state.game.move({ from, to, promotion });
    state.moves.push(moveRec(m)); state.fens.push(state.game.fen()); state.view = state.moves.length;
    moveSound(m, c); moveHaptic(m, c); render(doAnim ? true : 'drop');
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
  if (t.learn && t.errors === 0) r.box = Math.min(r.box, 1);
  r.due = Date.now() + SRS_INT[r.box];
  srs[key] = r; store(LS.srs, srs);
  t.streak = bumpStreak();
  if (t.errors === 0) { okSound(); if (!t.learn) celebrate(); }
  render();
  if (t.learn && t.errors === 0) setTimeout(() => { if (state.trainer === t && t.done && t.learn) { t.learn = false; trainerNextLine(t.target); } }, 1600);
}
function renderTrainerFeedback(fb) {
  const t = state.trainer;
  const lineName = t.target.name || (openingName(state.view) || '');
  let left = `<div class="fb-ic c-book">${icon('book')}</div>`, h = '', p = '', acts = '';
  if (t.done) {
    left = t.errors === 0 ? `<div class="fb-ic c-best">✓</div>` : `<div class="fb-ic c-inaccuracy">!</div>`;
    const days = Math.round(SRS_INT[(load(LS.srs, {})[t.keyBase + t.target.path.join(' ')] || {}).box || 0] / 864e5);
    const info = OPINFO[t.title.split(':')[0].trim()];
    const plan = info && info[t.color] && info[t.color][0];
    if (t.learn) {
      h = t.errors === 0 ? '¡Bien! Ahora jugala vos, sin ayuda' : 'Línea vista. Ahora probala sin ayuda';
      p = '';
      acts = `<button data-a="trPractice" class="act prim">Jugarla sin ayuda</button><button data-a="trNext" class="act">Otra línea</button>`;
    } else {
      h = t.errors === 0 ? '¡Línea aprendida, sin errores!' : `Línea completa con ${t.errors} error${t.errors > 1 ? 'es' : ''}`;
      p = days >= 1 ? `Vuelve a aparecer en ${days} ${days === 1 ? 'día' : 'días'}.` : 'La repasamos de nuevo en un rato.';
      if (t.streak && t.streak.n > 1) p += ` <b class="streak">${ic('flame')}Racha de ${t.streak.n} días</b>`;
      acts = `<button data-a="trNext" class="act prim">Siguiente línea</button>`;
    }
    if (plan) p += `<div class="fb-more"><b>Plan desde acá:</b> ${esc(plan)}</div>`;
  } else if (t.msg && !t.msg.ok) {
    left = `<div class="fb-ic c-mistake">×</div>`;
    h = `${fmt(t.msg.san)} no es la teoría acá`; p = `Jugá ${fmt(t.msg.exp)} (flecha).`;
  } else if (t.busy || !trainerExpected(t)) {
    h = 'Tu rival juega la teoría…'; p = esc(opShort(openingName(state.view)));
  } else {
    const exp = trainerExpected(t);
    const idea = (() => { try { const r = explain({ fenBefore: state.fens[state.view], fenAfter: (() => { const c = new Chess(state.fens[state.view]); c.move({ from: exp.slice(0, 2), to: exp.slice(2, 4), promotion: exp[4] }); return c.fen(); })(), mv: (() => { const c = new Chess(state.fens[state.view]); return moveRec(c.move({ from: exp.slice(0, 2), to: exp.slice(2, 4), promotion: exp[4] })); })(), res: { cls: 'book' }, opening: '', ply: state.view }, fmt); return r ? r.more : ''; } catch { return ''; } })();
    if (t.learn) {
      h = `Jugá ${fmt(uciToSan(state.fens[state.view], exp))}`; p = idea || 'Seguí la flecha.';
      const info = OPINFO[t.title.split(':')[0].trim()];
      if (info && state.view <= 1) p = `<div class="fb-more"><b>La idea:</b> ${esc(info.idea)}</div>` + p;
    }
    else { h = t.msg && t.msg.ok ? `✓ ${fmt(t.msg.san)}. ¿Y ahora?` : '¿Cuál es la jugada de la teoría?'; p = esc(opShort(openingName(state.view))) || 'Mové en el tablero. Si dudás, pedí una pista.'; }
  }
  fb.innerHTML = `${left}<div class="fb-tx"><div class="fb-h"><span class="ttl">${h}</span></div><div class="fb-p">${p}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
}
function exitTrainer(restore = true) {
  const s = state.saved; state.trainer = null; state.saved = null;
  state.mode = 'free';
  if (restore && s) {
    state.id = s.id; state.created = s.created; state.mode = s.mode === 'bot' ? 'bot' : 'free'; state.bot = s.bot;
    state.me = s.me || null; state.headers = s.headers || null; state.resigned = s.resigned || null;
    rebuild(s.startFen, s.moves);
    state.flipped = s.flipped;
  }
}

/* ================= página de una apertura: idea, planes, variantes, repertorio ================= */
const repGet = () => Object.assign({ w: [], b: [] }, load(LS.rep, {}));
function repToggle(fam, c) {
  const R = repGet(); const i = R[c].indexOf(fam);
  if (i >= 0) R[c].splice(i, 1); else R[c].push(fam);
  store(LS.rep, R); return i < 0;
}
const today = (d = new Date()) => d.toLocaleDateString('sv');
function bumpStreak() {
  const s = load(LS.streak, { day: null, n: 0 }), d = today();
  if (s.day === d) return s;
  s.n = s.day === today(new Date(Date.now() - 864e5)) ? s.n + 1 : 1; s.day = d;
  store(LS.streak, s); return s;
}
function streakNow() { const s = load(LS.streak, { day: null, n: 0 }); return s.day === today() || s.day === today(new Date(Date.now() - 864e5)) ? s.n : 0; }
function celebrate() {
  if (reduceMotion.matches) return;
  const box = document.createElement('div'); box.className = 'confetti';
  const cols = ['#F5B83D', '#5DAE3E', '#7FB6FF', '#E5534B', '#ECEEF2', '#26C2A3'];
  for (let i = 0; i < 46; i++) {
    const p = document.createElement('i');
    p.style.left = 50 + (Math.random() - .5) * 30 + '%'; p.style.background = cols[i % cols.length];
    p.style.setProperty('--dx', (Math.random() - .5) * 120 + 'vw'); p.style.setProperty('--dy', 40 + Math.random() * 60 + 'vh');
    p.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg'); p.style.animationDelay = Math.random() * .15 + 's';
    box.appendChild(p);
  }
  $('#boardArea').appendChild(box);
  buzz([15, 40, 15]);
  setTimeout(() => box.remove(), 1800);
}

let op = { fam: null, color: 'w', open: null };
function openTrainerFor(name) {
  FAM = FAM || families();
  const R = repGet();
  op = { fam: name, color: R.b.includes(name) && !R.w.includes(name) ? 'b' : R.w.includes(name) ? 'w' : defaultColor(name), open: null };
  show('opening');
}
const varName = (leaf) => { const n = (leaf.name || '').slice(4); return n.includes(':') ? n.split(':')[1].split(',')[0].trim() : 'Línea principal'; };
const leafSan = (path, max = 99) => { const c = new Chess(); const out = []; for (const u of path.slice(0, max)) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); out.push((m.color === 'w' ? `${Math.ceil(out.length / 2) + 1}.` : '') + figHtml(m.san)); } return out.join(' '); };
function renderOpening() {
  if (!book) { $('#oBody').innerHTML = '<p class="small">Cargando el libro de aperturas…</p>'; return; }
  const fam = op.fam, c = op.color, info = OPINFO[fam];
  const idxs = FAM.get(fam) || [];
  const { leaves } = buildTree(idxs);
  const srs = load(LS.srs, {}), now = Date.now(), kb = trainerKeyBase(fam, c);
  const st = (l) => { const r = srs[kb + l.path.join(' ')]; return !r ? 'new' : r.due <= now ? 'due' : r.box >= 2 ? 'ok' : 'seen'; };
  const counts = { new: 0, due: 0, ok: 0, seen: 0 }; leaves.forEach((l) => counts[st(l)]++);
  const learned = counts.ok, total = leaves.length;
  $('#oTitle').textContent = famLabel(fam);
  $('#oSub').textContent = famLabel(fam) !== fam ? fam : `${total} líneas`;
  // posición característica: la línea más corta de la familia
  const shortest = idxs.map((i) => book.lines[i][1].split(' ')).sort((a, b) => a.length - b.length)[0] || [];
  const cc = new Chess(); let lastMv = null; for (const u of shortest) lastMv = moveRec(cc.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
  const inRep = repGet()[c].includes(fam);
  const pct = total ? learned / total * 100 : 0;
  const stk = streakNow();
  let h = `<div class="card ohero">${miniBoard(cc.fen(), lastMv, c === 'b')}<div class="tx">
      <span class="small">${leafSan(shortest)}</span>
      <p>${esc(info ? info.idea : 'Una apertura de la base de teoría. Elegí una variante abajo para aprenderla jugada por jugada.')}</p>
      <div class="seg oseg" id="oColor"><button data-c="w" class="${c === 'w' ? 'on' : ''}">Con blancas</button><button data-c="b" class="${c === 'b' ? 'on' : ''}">Con negras</button></div>
      <button class="btn repbtn ${inRep ? 'on' : ''}" data-o="rep">${ic('star')}${inRep ? 'En tu repertorio' : 'Agregar a mi repertorio'}</button>
    </div></div>`;
  h += `<div class="card oprog"><div class="ring" style="--p:${pct}"><span>${learned}<small>/${total}</small></span></div><div class="grow">
      <b>${learned ? `${learned} ${learned === 1 ? 'línea aprendida' : 'líneas aprendidas'}` : 'Todavía no empezaste'}</b>
      <span class="small">${counts.due ? `${counts.due} para repasar hoy · ` : ''}${counts.new} sin ver${stk ? ` · <span class="streak">${ic('flame')}${stk} ${stk === 1 ? 'día' : 'días'}</span>` : ''}</span>
      <div class="obtns">${counts.new ? `<button class="btn primary" data-o="learn">${learned || counts.seen ? 'Aprender una línea nueva' : 'Empezar la primera lección'}</button>` : ''}${counts.due || counts.ok || counts.seen ? `<button class="btn ${counts.new ? '' : 'primary'}" data-o="practice">${counts.due ? `Repasar (${counts.due})` : 'Practicar'}</button>` : ''}</div>
    </div></div>`;
  if (info) {
    const plans = info[c] || [];
    h += `<div class="card oplan"><b>Planes con ${c === 'w' ? 'blancas' : 'negras'}</b><ul>${plans.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>${info.trap ? `<div class="trap"><b>Ojo:</b> ${esc(info.trap)}</div>` : ''}</div>`;
  }
  // variantes
  const groups = new Map();
  for (const l of leaves) { const v = varName(l); if (!groups.has(v)) groups.set(v, []); groups.get(v).push(l); }
  const list = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  h += `<h2 class="sec">Variantes</h2><div class="vlist">`;
  for (const [v, ls] of list) {
    const ok = ls.filter((l) => st(l) === 'ok').length, due = ls.filter((l) => st(l) === 'due').length;
    const open = op.open === v;
    h += `<div class="vgrp ${open ? 'open' : ''}"><button class="vrow" data-v="${esc(v)}"><span class="grow"><span class="nm">${esc(v)}</span><span class="small">${ls.length} ${ls.length === 1 ? 'línea' : 'líneas'} · ${ok} aprendidas${due ? ` · <span class="t-inaccuracy">${due} para repasar</span>` : ''}</span><span class="pgb"><i style="width:${ok / ls.length * 100}%"></i></span></span>${ic('next')}</button>`;
    if (open) {
      h += `<div class="vbody"><div class="obtns"><button class="btn primary" data-o="vlearn">Aprender esta variante</button><button class="btn" data-o="vpractice">Practicarla</button></div>`;
      h += ls.slice(0, 60).map((l) => { const s2 = st(l); return `<button class="lrow" data-line="${l.path.join(' ')}"><span class="dot ${s2}"></span><span class="grow"><span class="small">${esc((l.name || '').slice(4).split(':').slice(1).join(':').trim() || famLabel(fam))}</span><span class="mvs">${leafSan(l.path)}</span></span></button>`; }).join('');
      h += '</div>';
    }
    h += '</div>';
  }
  h += '</div>';
  $('#oBody').innerHTML = h;
}
$('#oBack').onclick = () => history.back();
$('#oBody').addEventListener('click', (e) => {
  const col = e.target.closest('#oColor [data-c]'); if (col) { op.color = col.dataset.c; renderOpening(); return; }
  const v = e.target.closest('.vrow'); if (v) { op.open = op.open === v.dataset.v ? null : v.dataset.v; renderOpening(); return; }
  const line = e.target.closest('[data-line]');
  const idxs = FAM.get(op.fam) || [];
  if (line) { startTrainer(op.fam, idxs, op.color, true, line.dataset.line); return; }
  const b = e.target.closest('[data-o]'); if (!b) return;
  const a = b.dataset.o;
  if (a === 'rep') { const on = repToggle(op.fam, op.color); toast(on ? 'Agregada a tu repertorio: el repaso diario se enfoca en ella' : 'Sacada de tu repertorio'); renderOpening(); }
  else if (a === 'learn' || a === 'practice') startTrainer(op.fam, idxs, op.color, a === 'learn');
  else if (a === 'vlearn' || a === 'vpractice') {
    const sub = idxs.filter((i) => { const n = book.names[book.lines[i][0]].slice(4); return (n.includes(':') ? n.split(':')[1].split(',')[0].trim() : 'Línea principal') === op.open; });
    startTrainer(op.fam, sub.length ? sub : idxs, op.color, a === 'vlearn');
  }
});

/* ================= acciones del panel ================= */
$('#feedback').addEventListener('click', (e) => {
  const pm = e.target.closest('.pm[data-k]');
  if (pm && state.preview) { const k = +pm.dataset.k; const d = k - state.preview.k; if (d) previewStep(d); return; }
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const a = b.dataset.a;
  if (a === 'retry') startRetry(state.view);
  else if (a === 'more') { state.expand = true; renderFeedback(); }
  else if (a === 'line') { const ex = explainMove(state.view); if (ex && ex.line) startPreview(ex.lineFen, ex.line, ex.lineLabel === 'Ver la mejor' ? 'La mejor línea' : 'Cómo sigue'); }
  else if (a === 'review') openReview();
  else if (a === 'retryAgain') { const r = state.retry; r.status = 'waiting'; r.attempt = null; r.result = null; render(); }
  else if (a === 'retryExit') { state.retry = null; render(); }
  else if (a === 'retryLine') {
    const r = state.retry;
    if (r.status === 'correct') { const B = getAn(r.afterFen); if (B && B.lines[0]) startPreview(r.afterFen, B.lines[0].pv, 'Cómo sigue'); }
    else { const A = getAn(r.fen); if (A && A.lines[0]) startPreview(r.fen, A.lines[0].pv, 'La mejor línea'); }
  }
  else if (a === 'trNext') trainerNextLine();
  else if (a === 'trPractice') { state.trainer.learn = false; trainerNextLine(state.trainer.target); }
});
$('#banner').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-b]'); if (!b) return;
  if (b.dataset.b === 'varBack') variationBack();
  else if (b.dataset.b === 'varKeep') variationKeep();
  else if (b.dataset.b === 'summary') openReview();
});
$('#controls').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-c]'); if (!b || b.disabled) return;
  const c = b.dataset.c;
  if (c !== 'nextKey' && c !== 'prev' && c !== 'next') { playTok++; document.body.classList.remove('replaying'); }
  if (c === 'flip') { state.flipped = !state.flipped; saveGame(); render(); }
  else if (c === 'undo') undo();
  else if (c === 'prev') goto(state.view - 1);
  else if (c === 'next') goto(state.view + 1);
  else if (c === 'summary') openReview();
  else if (c === 'pvPrev') previewStep(-1);
  else if (c === 'pvNext') previewStep(1);
  else if (c === 'pvClose') { state.preview = null; render(); }
  else if (c === 'solution') { const r = state.retry; r.status = 'solution'; r.attempt = null; r.result = null; render(); }
  else if (c === 'retryExit') { state.retry = null; render(); }
  else if (c === 'trHint') { const t = state.trainer; t.hint = trainerExpected(t); t.errors++; render(); }
  else if (c === 'trRepeat') trainerNextLine(state.trainer.target);
  else if (c === 'trNext') trainerNextLine();
  else if (c === 'retry') startRetry(state.view);
  else if (c === 'best') { const A = getAn(state.fens[state.view - 1]); if (A && A.lines[0]) startPreview(state.fens[state.view - 1], A.lines[0].pv, 'La mejor línea'); }
  else if (c === 'nextKey') { const k = keyMoments().find((x) => x > state.view); if (k) playTo(k); else openReview(); }
  else if (c === 'hint') botHint();
  else if (c === 'resign') { if (confirm('¿Abandonar la partida?')) { state.resigned = state.me || 'w'; saveGame(); render(); } }
});

/* ================= qué significa: explicaciones al tocar ================= */
function openInfo(key, v) {
  let title, body, ico = '';
  if (CLS[key]) {
    title = CLS[key].name; ico = `<span class="mi c-${key} big">${icon(key)}</span>`;
    body = `<p>${GLOSS[key]}</p>`;
    const r = v ? results[v] : null;
    if (r && r.cls === key && key !== 'book' && r.winBest != null) {
      const mv = state.moves[v - 1];
      const who = ownMove(mv) && state.me ? 'tu' : 'la';
      body += `<div class="wpbox"><div><span class="small">Con la mejor jugada</span><b>${r.winBest.toFixed(0)}%</b></div><div><span class="small">Con ${figHtml(mv.san)}</span><b>${r.winPlayed.toFixed(0)}%</b></div></div>
        <p class="small">Probabilidad de ganar para ${mv.color === 'w' ? 'las blancas' : 'las negras'}. ${r.loss >= .5 ? `Esta jugada bajó ${who} chance ${r.loss.toFixed(0)} puntos respecto de la mejor.` : 'No perdió nada respecto de la mejor.'} <button class="infolink" data-info="winpct">¿Cómo se calcula?</button></p>`;
    }
    body += `<div class="glist">${CLS_ORDER.filter((k) => k !== key).map((k) => `<button data-info="${k}">${mi(k)}<span>${CLS[k].name}</span></button>`).join('')}</div>`;
  } else if (GLOSS_X[key]) { [title, body] = GLOSS_X[key]; body = `<p>${body}</p>`; }
  else return;
  $('#infoBody').innerHTML = `<div class="ihd">${ico}<h2>${title}</h2></div>${body}`;
  const d = $('#dlgInfo'); if (!d.open) d.showModal();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-info]'); if (!b) return;
  e.stopPropagation();
  openInfo(b.dataset.info, b.dataset.v ? +b.dataset.v : null);
}, true);

/* ================= botones ================= */
function goto(v) {
  if (state.preview) return;
  playTok++; document.body.classList.remove('replaying');
  v = Math.max(0, Math.min(state.moves.length, v));
  if (v === state.view) return;
  if (v === state.view + 1) moveSound(state.moves[v - 1], new Chess(state.fens[v]));
  else if (v < state.view) knock(1300, .25, 0, .05, false);
  state.view = v; state.selected = null; state.expand = false; live = null; render(true);
}
/* Avanza hasta la jugada v mostrando cada jugada intermedia con una animación rápida (como al saltar a un momento clave) */
let playTok = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function playTo(v) {
  if (state.preview) return;
  v = Math.max(0, Math.min(state.moves.length, v));
  const n = v - state.view;
  if (n <= 1 || reduceMotion.matches) { goto(v); return; }
  const tok = ++playTok;
  const step = Math.max(45, Math.min(130, 2600 / n)) | 0;
  state.selected = null; state.expand = false; live = null;
  document.body.classList.add('replaying');
  while (state.view < v - 1) {
    state.view++;
    BV = boardView(); BV.arrows = []; BV.badge = null;
    renderBoard(true, step * .85 | 0); renderMoves(); renderBanner(); renderEval();
    moveSound(state.moves[state.view - 1], null, true);
    await sleep(step);
    if (tok !== playTok || curView !== 'board') return;
  }
  await sleep(80);
  if (tok !== playTok) return;
  document.body.classList.remove('replaying');
  state.view = v; moveSound(state.moves[v - 1], new Chess(state.fens[v]));
  render(true);
}
function undo() {
  if (!state.moves.length || state.retry || state.trainer) return;
  let n = 1;
  if (state.mode === 'bot' && !state.main) {
    const lastColor = state.moves[state.moves.length - 1].color;
    if (lastColor === state.bot.color && state.moves.length >= 2) n = 2;
  }
  const last = state.moves[state.moves.length - 1], atEnd = state.view === state.moves.length;
  state.resigned = null;
  rebuild(state.startFen, ucisOf(state.moves.slice(0, -n)));
  if (state.main && state.moves.length <= state.main.base) { variationBack(); return; }
  state.selected = null; state.hint = null; saveGame(); render(atEnd ? true : null);
}
$('#moves').addEventListener('click', (e) => { const m = e.target.closest('.mv[data-i]'); if (m && !state.retry && !state.edit && !state.trainer && !state.preview) goto(+m.dataset.i); });
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || curView !== 'board' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); state.preview ? previewStep(-1) : (!state.trainer && !state.retry && goto(state.view - 1)); }
  if (e.key === 'ArrowRight') { e.preventDefault(); state.preview ? previewStep(1) : (!state.trainer && !state.retry && goto(state.view + 1)); }
  if (e.key === 'Home' && !state.trainer) goto(0);
  if (e.key === 'End' && !state.trainer) goto(state.moves.length);
  if (e.key === 'f') { state.flipped = !state.flipped; render(); }
});
$('#bBack').onclick = () => {
  if (state.edit) { state.edit = null; $('#editPanel').hidden = true; render(); return; }
  if (state.preview) { state.preview = null; render(); return; }
  if (state.retry) { state.retry = null; render(); return; }
  history.back();
};

document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
});

/* Menú "Más" */
$('#bMore').onclick = () => { $('#miInstall').hidden = isStandalone(); $('#dlgMore').showModal(); };
$('#dlgMore').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  $('#dlgMore').close();
  const a = b.dataset.act;
  if (a === 'new') { newGame({ mode: 'free' }); render(); }
  else if (a === 'bot') openBot();
  else if (a === 'edit') startEditor(state.fens[state.view]);
  else if (a === 'image') pickImage();
  else if (a === 'review') openReview();
  else if (a === 'flip') { state.flipped = !state.flipped; saveGame(); render(); }
  else if (a === 'pgn') openPgn();
  else if (a === 'settings') openSettings();
  else if (a === 'install') doInstall();
});

/* Contra la compu */
const botLevelTxt = () => { const v = +$('#botLevel').value; $('#botLevelTxt').textContent = `${v} de 8 · ${LEVELS[v].elo}`; };
$('#botLevel').addEventListener('input', botLevelTxt);
{ const last = load(LS.lastBot, null); if (last) { $('#botLevel').value = last.level; $('#botColor').value = last.pick || 'w'; } }
function openBot() { botLevelTxt(); $('#dlgBot').showModal(); }
$('#newBot').onclick = () => {
  const pick = $('#botColor').value;
  const me = pick === 'r' ? (Math.random() < .5 ? 'w' : 'b') : pick;
  const level = +$('#botLevel').value;
  store(LS.lastBot, { level, pick });
  const fromPos = $('#botFromPos').checked;
  const fen = fromPos ? state.fens[state.view] : START_FEN;
  $('#dlgBot').close();
  newGame({ mode: 'bot', bot: { color: me === 'w' ? 'b' : 'w', level }, startFen: fen });
  if (curView !== 'board') show('board'); else render();
};

/* Ajustes */
const binds = { setEval: 'evalBar', setArrows: 'arrows', setDots: 'dots', setCoords: 'coords', setSound: 'sound', setVibrate: 'vibrate' };
const autoInfo = () => { $('#autoInfo').textContent = settings.autoDepth ? `Ahora usa profundidad ${settings.depth}, según la velocidad de este dispositivo.` : ''; };
function openSettings() {
  $('#setDepth').value = settings.autoDepth ? 'auto' : String(settings.depth);
  if (!$('#setDepth').value) $('#setDepth').value = '15';
  autoInfo();
  for (const [id, k] of Object.entries(binds)) $('#' + id).checked = settings[k];
  $('#dlgSettings').showModal();
}
$('#setDepth').onchange = (e) => {
  const v = e.target.value;
  if (v === 'auto') settings.autoDepth = true; else { settings.autoDepth = false; settings.depth = +v; }
  autoInfo(); saveSettings(); refresh();
};
for (const [id, k] of Object.entries(binds)) $('#' + id).onchange = (e) => { settings[k] = e.target.checked; saveSettings(); refresh(); };

/* PGN */
function exportPgn() {
  const d = new Date();
  const result = gameResult(state.fens[state.fens.length - 1], state.game);
  const head = {
    Event: state.headers?.Event || (state.mode === 'bot' ? 'Partida contra la compu' : 'Análisis'), Site: 'Ajedrez PWA',
    Date: state.headers?.Date || `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
    White: playerName('w', true), Black: playerName('b', true), Result: result,
  };
  const op = openingName(state.moves.length); if (op) { head.ECO = op.slice(0, 3); head.Opening = op.slice(4); }
  if (state.startFen !== START_FEN) { head.SetUp = '1'; head.FEN = state.startFen; }
  const s = Object.entries(head).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join('\n') + '\n\n';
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
function openPgn(empty) {
  $('#pgnText').value = empty ? '' : exportPgn();
  $('#pgnMsg').textContent = empty ? 'Pegá el PGN de la partida (en chess.com: Compartir → PGN → Copiar).' : 'Para importar, pegá una partida en el cuadro y tocá "Importar lo pegado".';
  $('#dlgPgn').showModal();
}
$('#pgnCopy').onclick = async () => {
  const t = $('#pgnText');
  try { await navigator.clipboard.writeText(t.value); $('#pgnMsg').textContent = 'Copiado.'; }
  catch { t.select(); document.execCommand('copy'); $('#pgnMsg').textContent = 'Copiado.'; }
};
$('#pgnImport').onclick = () => {
  const txt = $('#pgnText').value.trim();
  if (ccLink(txt)) { $('#dlgPgn').close(); show('games'); $('#ccUser').value = txt; ccSearch(txt); return; }
  if (!importPgn(txt)) { $('#pgnMsg').innerHTML = '<span class="err">No pude leer ese PGN.</span> Revisá que esté completo.'; return; }
  $('#dlgPgn').close();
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
  let h;
  if (/iPhone|iPad|iPod/.test(ua)) h = `<ol><li>Abrí esta página en <b>Safari</b>.</li><li>Tocá <b>Compartir</b> (el cuadrado con la flecha).</li><li>Elegí <b>"Agregar a inicio"</b>.</li></ol>`;
  else if (navigator.brave) h = `<ol><li>Tocá el menú <b>⋮</b> de Brave.</li><li>Elegí <b>"Instalar app"</b> o <b>"Agregar a la pantalla de inicio"</b>.</li><li>Si te da a elegir, tocá <b>"Instalar"</b> (no "acceso directo").</li></ol>`;
  else if (!/Android|Mobile/.test(ua)) h = `<ol><li>En Chrome o Edge, buscá el ícono de <b>instalar</b> a la derecha de la barra de direcciones.</li><li>O abrí el menú <b>⋮</b> y elegí <b>"Instalar Ajedrez"</b>.</li></ol>`;
  else h = `<ol><li>Tocá el menú <b>⋮</b> del navegador.</li><li>Elegí <b>"Instalar app"</b> o <b>"Agregar a la pantalla de inicio"</b>.</li></ol><p class="small">Si abriste el link desde WhatsApp o Instagram, primero abrilo en Chrome.</p>`;
  $('#installBody').innerHTML = h + '<p class="small">Instalada funciona sin internet, y en Android aparece en "Compartir" de la app de chess.com para importar partidas.</p>';
  $('#dlgInstall').showModal();
}
function showInstallHint() {
  if (isStandalone() || load(LS.installHint, null) || $('#installHint') || sessionStorage.getItem('hintShown')) return;
  sessionStorage.setItem('hintShown', '1');
  const d = document.createElement('div'); d.id = 'installHint';
  d.innerHTML = `<span>Instalá la app para usarla sin internet</span><button class="primary" data-i="go">Instalar</button><button data-i="no" aria-label="Cerrar">✕</button>`;
  d.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.i === 'go') doInstall(); else store(LS.installHint, 'dismissed');
    d.remove();
  };
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 12000);
}
function toast(t, action = null) {
  $('#toast')?.remove();
  const d = document.createElement('div'); d.id = 'toast'; d.textContent = t; document.body.appendChild(d);
  if (action) {
    const b = document.createElement('button'); b.textContent = action.label;
    b.onclick = () => { d.remove(); action.fn(); };
    d.appendChild(b);
  }
  setTimeout(() => d.remove(), action ? 7000 : 3500);
}

/* ================= inicio ================= */
{
  const g = load(LS.game, null);
  if (g) {
    state.id = g.id || newId(); state.created = g.created || Date.now();
    state.mode = g.mode === 'bot' && g.bot ? 'bot' : 'free'; state.bot = g.bot || null;
    state.me = g.me || (g.mode === 'bot' && g.bot ? (g.bot.color === 'w' ? 'b' : 'w') : null);
    state.headers = g.headers || null; state.resigned = g.resigned || null;
    rebuild(g.startFen || START_FEN, g.moves || []); state.flipped = !!g.flipped;
    if (g.variation && g.variation.moves) {
      state.main = { moves: ucisOf(state.moves), fens: state.fens.slice(), base: g.variation.base };
      rebuild(state.startFen, g.variation.moves);
    }
  } else rebuild(START_FEN, []);
}
history.replaceState({ v: 'home' }, '');
show('home', true);

/* Partidas compartidas desde otra app (chess.com → Compartir → Ajedrez) */
{
  const p = new URLSearchParams(location.search);
  const shared = [p.get('title'), p.get('text'), p.get('url')].filter(Boolean).join('\n');
  if (p.has('shared') && 'caches' in window) {
    // lo compartido llegó por POST: el service worker lo dejó guardado
    history.replaceState({ v: 'home' }, '', location.pathname);
    (async () => {
      const c = await caches.open('ajedrez-share');
      const img = await c.match('share-image'), txt = await c.match('share-text');
      await c.delete('share-image'); await c.delete('share-text');
      if (img) importImage(await img.blob());
      else if (txt) { const t = await txt.text(); if (!importText(t)) toast('No encontré una partida en lo que compartiste'); }
    })();
  } else if (shared) {
    history.replaceState({ v: 'home' }, '', location.pathname);
    if (!importText(shared)) toast('No encontré una partida en lo que compartiste');
  }
}
setTimeout(() => { if (!isStandalone() && !load(LS.installHint, null) && /Android|iPhone|iPad/.test(navigator.userAgent)) showInstallHint(); }, 4000);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
}
