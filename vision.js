// Reconoce una posición a partir de una captura de pantalla de un tablero digital (pensado para chess.com).
// Todo corre en el dispositivo: busca la cuadrícula de 8x8 por sus colores alternados, separa cada pieza
// del fondo y la compara con siluetas conocidas (las de la app y las que el usuario fue corrigiendo).

const FILES = 'abcdefgh';
const N = 16; // resolución de la silueta
const LEARN_KEY = 'ajedrez.vision';

const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const luma = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

function imageData(src, maxW) {
  const s = Math.min(1, maxW / src.width);
  const w = Math.round(src.width * s), h = Math.round(src.height * s);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

/* Busca, línea por línea, ocho celdas seguidas del mismo largo con colores alternados.
   `get(i, j)` devuelve el color en la línea j, posición i; sirve para filas y columnas. */
function scanLines(get, len, lines, step) {
  const votes = new Map();
  const sample = (x0, L, j) => {
    let c0 = null;
    for (const t of [.3, .4, .5, .6, .7]) {
      const c = get(Math.round(x0 + t * L), j);
      if (!c0) c0 = c; else if (dist(c, c0) > 30) return null;
    }
    return c0;
  };
  for (let j = 0; j < lines; j += step) {
    // tramos de color parejo
    const runs = []; let start = 0, ref = get(0, j);
    for (let i = 1; i <= len; i++) {
      const c = i < len ? get(i, j) : null;
      if (!c || dist(c, ref) > 24) { runs.push([start, i - start]); start = i; ref = c; }
    }
    const minL = len / 22;
    for (let r = 0; r + 1 < runs.length; r++) {
      const [x, L] = runs[r], L2 = runs[r + 1][1];
      if (L < minL || Math.abs(L - L2) > Math.max(2, L * .08)) continue;
      const Lr = (L + L2) / 2;
      // probar ventanas de 8 celdas que incluyan estas dos
      for (let k = -6; k <= 0; k++) {
        const x0 = x + k * Lr;
        if (x0 < -2 || x0 + 8 * Lr > len + 2) continue;
        const cols = [];
        for (let f = 0; f < 8; f++) cols.push(sample(x0 + f * Lr, Lr, j));
        const A = cols[0] || cols[2] || cols[4], B = cols[1] || cols[3] || cols[5];
        if (!A || !B || dist(A, B) < 40) continue;
        let ok = 0;
        cols.forEach((c, f) => { if (c && dist(c, f % 2 ? B : A) < 30) ok++; });
        if (ok < 6) continue;
        const key = Math.round(x0 / 3) + ':' + Math.round(Lr);
        const v = votes.get(key) || { x0: 0, L: 0, n: 0, lines: [], cols: [] };
        v.x0 += x0; v.L += Lr; v.n++; v.lines.push([j, luma(A) > luma(B)]);
        v.cols.push(luma(A) > luma(B) ? [A, B] : [B, A]);
        votes.set(key, v);
      }
    }
  }
  let best = null;
  for (const v of votes.values()) if (!best || v.n > best.n) best = v;
  if (!best || best.n < 3) return null;
  // colores del tablero: la mediana (descarta las líneas del borde, mezcladas con lo de afuera)
  const med = (k) => [0, 1, 2].map((ch) => { const a = best.cols.map((c) => c[k][ch]).sort((x, y) => x - y); return a[a.length >> 1]; });
  return { x0: best.x0 / best.n, L: best.L / best.n, n: best.n, A: med(0), B: med(1), lines: best.lines };
}

function findBoard(img) {
  const { width: W, height: H, data } = img;
  const px = (x, y) => { x = Math.max(0, Math.min(W - 1, x)); y = Math.max(0, Math.min(H - 1, y)); const o = (y * W + x) * 4; return [data[o], data[o + 1], data[o + 2]]; };
  const rows = scanLines((i, j) => px(i, j), W, H, 1);
  if (!rows) return null;
  const xs = Math.max(0, Math.floor(rows.x0)), xe = Math.min(W, Math.ceil(rows.x0 + 8 * rows.L));
  const cols = scanLines((i, j) => px(j, i), H, xe, 1);
  let y0, L = rows.L;
  if (cols && Math.abs(cols.L - rows.L) < rows.L * .1 && cols.x0 >= 0) { y0 = cols.x0; L = (rows.L + cols.L) / 2; }
  else {
    // sin columnas limpias: ubicar la fila superior con la paridad de las filas encontradas
    let bestY = 0, bestS = -1;
    const ys = rows.lines.map((l) => l[0]);
    const lo = Math.min(...ys) - 8 * L, hi = Math.min(...ys);
    for (let y = Math.max(0, Math.floor(lo)); y <= hi; y++) {
      let s = 0;
      for (const [yy, firstLight] of rows.lines) {
        const r = Math.floor((yy - y) / L);
        if (r >= 0 && r < 8 && (r % 2 === 0) === firstLight) s++;
      }
      if (s > bestS) { bestS = s; bestY = y; }
    }
    y0 = bestY;
  }
  if (y0 + 8 * L > H + 3) return null;
  const light = luma(rows.A) > luma(rows.B) ? rows.A : rows.B;
  const dark = light === rows.A ? rows.B : rows.A;
  return { x0: rows.x0, y0, L, light, dark, px, W, H };
}

/* Silueta de lo que hay en una celda: todo lo que no se alcanza desde el borde con el color del fondo */
function cellShape(bd, fx, ry, img) {
  const { x0, y0, L } = bd;
  const S = Math.max(16, Math.round(L));
  const cx = x0 + fx * L, cy = y0 + ry * L;
  const In = L * .04, Li = L * .92; // un poco hacia adentro: los bordes se mezclan con la casilla vecina
  const get = (i, j) => bd.px(Math.round(cx + In + (i + .5) * Li / S), Math.round(cy + In + (j + .5) * Li / S));
  const col = new Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) col[j * S + i] = get(i, j);
  // fondo: el color más común en el borde interior de la celda
  const ring = [];
  const m = Math.max(1, Math.round(S * .05));
  for (let i = m; i < S - m; i++) { ring.push(col[m * S + i], col[(S - 1 - m) * S + i], col[i * S + m], col[i * S + S - 1 - m]); }
  let bg = ring[0], bc = 0;
  for (let k = 0; k < ring.length; k += 3) { let c = 0; for (const r of ring) if (dist(r, ring[k]) < 30) c++; if (c > bc) { bc = c; bg = ring[k]; } }
  // relleno desde los bordes
  const seen = new Uint8Array(S * S), stack = [];
  const push = (i, j) => { if (i < 0 || j < 0 || i >= S || j >= S) return; const k = j * S + i; if (seen[k] || dist(col[k], bg) > 48) return; seen[k] = 1; stack.push(k); };
  for (let i = 0; i < S; i++) { push(i, 0); push(i, S - 1); push(0, i); push(S - 1, i); }
  while (stack.length) { const k = stack.pop(), i = k % S, j = (k / S) | 0; push(i + 1, j); push(i - 1, j); push(i, j + 1); push(i, j - 1); }
  // descartar coordenadas impresas en las esquinas: componentes chicos pegados a una esquina
  const fg = new Uint8Array(S * S);
  for (let k = 0; k < S * S; k++) fg[k] = seen[k] ? 0 : 1;
  const comp = new Int32Array(S * S).fill(-1); const sizes = []; const touchesCorner = [];
  for (let k = 0; k < S * S; k++) {
    if (!fg[k] || comp[k] >= 0) continue;
    const id = sizes.length; let size = 0, minI = S, minJ = S, maxI = 0, maxJ = 0;
    const st = [k]; comp[k] = id;
    while (st.length) {
      const q = st.pop(), i = q % S, j = (q / S) | 0; size++;
      minI = Math.min(minI, i); maxI = Math.max(maxI, i); minJ = Math.min(minJ, j); maxJ = Math.max(maxJ, j);
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (a < 0 || b < 0 || a >= S || b >= S) continue;
        const r = b * S + a; if (fg[r] && comp[r] < 0) { comp[r] = id; st.push(r); }
      }
    }
    sizes.push(size);
    const small = (maxI - minI) < S * .32 && (maxJ - minJ) < S * .32;
    const corner = (minI < S * .3 || maxI > S * .7) && (minJ < S * .3 || maxJ > S * .7);
    touchesCorner.push(small && corner && size < S * S * .05);
  }
  // quedarse con la pieza: el componente más grande y los que se le parezcan en tamaño
  const big = Math.max(0, ...sizes);
  let total = 0;
  for (let k = 0; k < S * S; k++) if (fg[k] && (touchesCorner[comp[k]] || sizes[comp[k]] < big * .25)) fg[k] = 0; else if (fg[k]) total++;
  const frac = total / (S * S);
  if (frac < .07) return { empty: true, bg };
  // color de la pieza: brillo mediano de la silueta
  const ls = []; let minI = S, maxI = 0, minJ = S, maxJ = 0;
  for (let k = 0; k < S * S; k++) if (fg[k]) {
    ls.push(luma(col[k]));
    const i = k % S, j = (k / S) | 0; minI = Math.min(minI, i); maxI = Math.max(maxI, i); minJ = Math.min(minJ, j); maxJ = Math.max(maxJ, j);
  }
  ls.sort((a, b) => a - b);
  const med = ls[ls.length >> 1];
  return { empty: false, bg, color: med > 140 ? 'w' : 'b', vec: shapeVec(fg, S, minI, maxI, minJ, maxJ), frac };
}

/* Vector de forma: silueta encuadrada (sin deformar) en N×N + alto, ancho y área */
function shapeVec(fg, S, minI, maxI, minJ, maxJ) {
  const bw = maxI - minI + 1, bh = maxJ - minJ + 1, side = Math.max(bw, bh);
  const ox = minI - (side - bw) / 2, oy = minJ - (side - bh) / 2;
  const v = new Float32Array(N * N + 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    if (!fg[j * S + i]) continue;
    const a = Math.floor((i - ox) / side * N), b = Math.floor((j - oy) / side * N);
    if (a >= 0 && b >= 0 && a < N && b < N) v[b * N + a] += 1;
  }
  const cell = (side / N) ** 2;
  for (let k = 0; k < N * N; k++) v[k] = Math.min(1, v[k] / cell);
  v[N * N] = bh / S * 4; v[N * N + 1] = bw / S * 4;
  let area = 0; for (let k = 0; k < S * S; k++) area += fg[k]; v[N * N + 2] = area / (S * S) * 6;
  // asimetría izquierda-derecha (el caballo es la única pieza asimétrica)
  let asym = 0, tot = 0;
  for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { asym += Math.abs(v[b * N + a] - v[b * N + N - 1 - a]); tot += v[b * N + a]; }
  v[N * N + 3] = tot ? asym / tot * 14 : 0;
  return v;
}

/* Plantillas: siluetas de las piezas propias de la app, más las aprendidas */
let builtin = null;
async function builtinTemplates() {
  if (builtin) return builtin;
  builtin = [];
  const S = 96;
  for (const c of 'wb') for (const t of 'KQRBNP') {
    const im = new Image(); im.src = `pieces/${c}${t}.svg`;
    await im.decode().catch(() => {});
    const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#7f9f5f'; g.fillRect(0, 0, S, S);
    g.drawImage(im, S * .05, S * .05, S * .9, S * .9);
    const d = g.getImageData(0, 0, S, S);
    const bd = { x0: 0, y0: 0, L: S, px: (x, y) => { x = Math.max(0, Math.min(S - 1, x)); y = Math.max(0, Math.min(S - 1, y)); const o = (y * S + x) * 4; return [d.data[o], d.data[o + 1], d.data[o + 2]]; } };
    const r = cellShape(bd, 0, 0, d);
    if (!r.empty) builtin.push({ t, vec: r.vec, learned: false });
  }
  return builtin;
}
function learnedTemplates() {
  try { return (JSON.parse(localStorage.getItem(LEARN_KEY)) || []).map((x) => ({ t: x.t, vec: Float32Array.from(atob(x.v), (ch) => ch.charCodeAt(0) / 40), learned: true })); } catch { return []; }
}
export function learn(samples) {
  // samples: [{ t: 'K'|'Q'..., vec }]
  let list = []; try { list = JSON.parse(localStorage.getItem(LEARN_KEY)) || []; } catch {}
  for (const s of samples) {
    const v = btoa(String.fromCharCode(...Array.from(s.vec, (x) => Math.max(0, Math.min(255, Math.round(x * 40))))));
    list.push({ t: s.t, v });
  }
  // hasta 8 ejemplos por tipo, los más nuevos
  const by = {}; const out = [];
  for (let k = list.length - 1; k >= 0; k--) { const t = list[k].t; by[t] = (by[t] || 0) + 1; if (by[t] <= 8) out.unshift(list[k]); }
  try { localStorage.setItem(LEARN_KEY, JSON.stringify(out)); } catch {}
}

function scores(vec, temps) {
  const best = {};
  for (const tp of temps) {
    let d = 0; const a = tp.vec, n = N * N;
    for (let k = 0; k < n; k++) d += Math.abs(vec[k] - a[k]);
    d *= .5;
    const W = [7, 7, 8, 5]; // alto, ancho, área, asimetría
    for (let k = 0; k < 4; k++) d += W[k] * Math.abs(vec[n + k] - a[n + k]);
    if (tp.learned) d *= .7;
    if (best[tp.t] === undefined || d < best[tp.t]) best[tp.t] = d;
  }
  return best; // menor es mejor
}

/* Reconoce la posición. Devuelve { board: { e4: 'wP', ... }, flipped, turn, samples } o null */
export async function recognize(blob) {
  const bmp = await createImageBitmap(blob);
  const img = imageData(bmp, 900);
  const bd = findBoard(img);
  if (!bd) return null;
  const temps = [...(await builtinTemplates()), ...learnedTemplates()];
  const cells = [];
  const highlights = [];
  for (let ry = 0; ry < 8; ry++) for (let fx = 0; fx < 8; fx++) {
    const r = cellShape(bd, fx, ry, img);
    const expected = (fx + ry) % 2 === 0 ? bd.light : bd.dark;
    if (dist(r.bg, bd.light) > 36 && dist(r.bg, bd.dark) > 36) highlights.push([fx, ry]);
    if (r.empty) continue;
    const sc = scores(r.vec, temps);
    const ranked = Object.entries(sc).sort((a, b) => a[1] - b[1]);
    cells.push({ fx, ry, color: r.color, vec: r.vec, ranked, t: ranked[0][0], expected });
  }
  if (!cells.length) return null;
  // orientación: las blancas suelen estar abajo de quien sacó la captura
  const avgRow = (c) => { const l = cells.filter((x) => x.color === c); return l.length ? l.reduce((s, x) => s + x.ry, 0) / l.length : 3.5; };
  const kingRow = (c) => { const k = cells.find((x) => x.color === c && x.t === 'K'); return k ? k.ry : null; };
  let flipped = avgRow('w') < avgRow('b');
  const wk = kingRow('w'), bk = kingRow('b');
  if (wk !== null && bk !== null && Math.abs(avgRow('w') - avgRow('b')) < 1) flipped = wk < bk;
  const sqOf = (fx, ry) => flipped ? FILES[7 - fx] + (ry + 1) : FILES[fx] + (8 - ry);
  // reglas: un rey por bando, máximo 8 peones, 1 dama, 2 torres/alfiles/caballos (salvo coronaciones),
  // sin peones en la primera/última fila. Se asignan primero las piezas más claras.
  for (const c of 'wb') {
    const mine = cells.filter((x) => x.color === c);
    const cap = { K: 1, Q: 1, R: 2, B: 2, N: 2, P: 8 };
    const margin = (x) => (x.ranked[1] ? x.ranked[1][1] - x.ranked[0][1] : 99);
    for (const x of mine.slice().sort((p, q) => margin(q) - margin(p))) {
      const rank = +sqOf(x.fx, x.ry)[1];
      const ok = x.ranked.find(([t]) => cap[t] > 0 && !(t === 'P' && (rank === 1 || rank === 8)) && x.ranked[0][1] * 1.35 >= x.ranked.find((r) => r[0] === t)[1] - 0);
      const pick = ok ? ok[0] : x.ranked.find(([t]) => !(t === 'P' && (rank === 1 || rank === 8)) && t !== 'K')[0];
      x.t = pick; cap[pick]--;
    }
    if (mine.length && !mine.some((x) => x.t === 'K')) {
      const kCost = (x) => x.ranked.find((r) => r[0] === 'K')[1] - x.ranked[0][1];
      mine.slice().sort((p, q) => kCost(p) - kCost(q))[0].t = 'K';
    }
  }
  const board = {}; const samples = {};
  for (const x of cells) { const sq = sqOf(x.fx, x.ry); board[sq] = x.color + x.t; samples[sq] = x.vec; }
  // turno: si hay dos casillas resaltadas (última jugada), juega el otro bando
  let turn = flipped ? 'b' : 'w', lastMove = null;
  if (highlights.length === 2) {
    const occ = highlights.map(([fx, ry]) => board[sqOf(fx, ry)]).filter(Boolean);
    if (occ.length === 1) turn = occ[0][0] === 'w' ? 'b' : 'w';
    lastMove = highlights.map(([fx, ry]) => sqOf(fx, ry));
  }
  const k = bmp.width / img.width; // recorte del tablero en la imagen original, para mostrarlo al corregir
  const crop = { x: Math.max(0, bd.x0 * k), y: Math.max(0, bd.y0 * k), w: Math.min(bmp.width, 8 * bd.L * k), h: Math.min(bmp.height - bd.y0 * k, 8 * bd.L * k) };
  return { board, flipped, turn, samples, lastMove, crop };
}
