// Explicaciones de jugadas en castellano, generadas con reglas (sin internet).
// Detecta motivos tácticos (horquillas, clavadas, enfiladas, ataques descubiertos,
// piezas sobrecargadas o sin defensa, amenazas de mate) y algunas ideas de plan.
import { Chess } from './lib/chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' };
const ART = { p: 'el', n: 'el', b: 'el', r: 'la', q: 'la', k: 'el' };
const FILES = 'abcdefgh';
const SQUARES = [];
for (let r = 8; r >= 1; r--) for (const f of FILES) SQUARES.push(f + r);
const other = (c) => (c === 'w' ? 'b' : 'w');
const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

/* "el alfil de c4", "la dama" */
const el = (t, sq) => `${ART[t]} ${NAME[t]}${sq && t !== 'k' && t !== 'q' ? ' de ' + sq : ''}`;
const un = (t) => (t === 'q' ? 'la dama' : t === 'r' ? 'una torre' : 'un ' + NAME[t]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);

/* Verbos en presente (la jugada hecha) o en pretérito (la que había que hacer) */
const PAST = { gana: 'ganaba', ataca: 'atacaba', clava: 'clavaba', amenaza: 'amenazaba', enroca: 'enrocaba', desarrolla: 'desarrollaba',
  ocupa: 'ocupaba', da: 'daba', captura: 'capturaba', recupera: 'recuperaba', defiende: 'defendía', saca: 'sacaba', frena: 'frenaba',
  pone: 'ponía', avanza: 'avanzaba', corona: 'coronaba', activa: 'activaba', descubre: 'descubría', aprovecha: 'aprovechaba',
  lleva: 'llevaba', cambia: 'cambiaba', abre: 'abría', mete: 'metía' };

function pieces(c, color) {
  const out = [];
  for (const row of c.board()) for (const p of row) if (p && (!color || p.color === color)) out.push({ sq: p.square, type: p.type, color: p.color });
  return out;
}
function material(c, color) {
  let s = 0;
  for (const p of pieces(c, color)) if (p.type !== 'k') s += VAL[p.type];
  return s;
}
const balance = (c, me) => material(c, me) - material(c, other(me));

/* Juega una lista de jugadas UCI desde fen (como mucho n) */
function play(fen, ucis, n = 99) {
  const c = new Chess(fen); const moves = [];
  for (const u of (ucis || []).slice(0, n)) {
    try { moves.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); } catch { break; }
  }
  return { c, moves };
}

/* La misma posición, pero le toca a `color` (para buscar amenazas) */
function withTurn(c, color) {
  if (c.turn() === color) return c;
  if (c.inCheck()) return null;
  const f = c.fen().split(' ');
  f[1] = color; f[3] = '-';
  try { return new Chess(f.join(' ')); } catch { return null; }
}

/* Cuánto material pierde quien tiene la pieza de `sq` si se la atacan (estimación simple) */
function hangingValue(c, sq) {
  const p = c.get(sq); if (!p || p.type === 'k') return 0;
  const att = c.attackers(sq, other(p.color)); if (!att.length) return 0;
  const def = c.attackers(sq, p.color);
  const minAtt = Math.min(...att.map((s) => VAL[c.get(s).type]));
  if (!def.length) return VAL[p.type];
  return Math.max(0, VAL[p.type] - minAtt);
}
function hanging(c, color) {
  return pieces(c, color).map((p) => ({ ...p, loss: hangingValue(c, p.sq) })).filter((p) => p.loss >= 1).sort((a, b) => b.loss - a.loss);
}

/* Piezas que ataca la pieza de `sq` y que valen la pena (más valiosas o sin defensa) */
function juicyTargets(c, sq) {
  const me = c.get(sq); if (!me) return [];
  const out = [];
  for (const s of SQUARES) {
    const p = c.get(s);
    if (!p || p.color === me.color) continue;
    if (!c.attackers(s, me.color).includes(sq)) continue;
    const def = c.attackers(s, p.color).length > 0;
    if (p.type === 'k' || VAL[p.type] > VAL[me.type] || (!def && p.type !== 'p')) out.push({ sq: s, type: p.type });
  }
  return out;
}
function forkAt(c, sq) {
  const t = juicyTargets(c, sq).sort((a, b) => VAL[b.type] - VAL[a.type]);
  return t.length >= 2 ? t : null;
}

/* Clavadas y enfiladas que crean las piezas de largo alcance de `by` */
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
function lineMotifs(c, by, onlyFrom) {
  const out = [];
  for (const s of pieces(c, by)) {
    if (!DIRS[s.type] || (onlyFrom && s.sq !== onlyFrom)) continue;
    for (const [df, dr] of DIRS[s.type]) {
      let f = FILES.indexOf(s.sq[0]) + df, r = +s.sq[1] + dr, first = null;
      while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
        const sq = FILES[f] + r, p = c.get(sq);
        if (p) {
          if (p.color === by) break;
          if (!first) first = { sq, type: p.type };
          else {
            const back = { sq, type: p.type };
            if (back.type === 'k' || (VAL[back.type] > VAL[first.type] && VAL[back.type] > VAL[s.type])) {
              if (first.type !== 'k') out.push({ kind: 'pin', slider: s, front: first, back, abs: back.type === 'k' });
            } else if ((first.type === 'k' || VAL[first.type] > VAL[back.type]) && back.type !== 'p'
              && (VAL[back.type] >= VAL[s.type] || !c.attackers(sq, p.color).length)) {
              out.push({ kind: 'skewer', slider: s, front: first, back });
            }
            break;
          }
        }
        f += df; r += dr;
      }
    }
  }
  return out;
}

/* ¿`color` tendría mate en una si le tocara? Devuelve la jugada (SAN) */
function mateThreat(c, color) {
  const d = withTurn(c, color); if (!d) return null;
  for (const m of d.moves({ verbose: true })) {
    d.move(m);
    const mate = d.isCheckmate();
    d.undo();
    if (mate) return m.san;
  }
  return null;
}

/* Una pieza que defiende sola dos cosas atacadas */
function overloaded(c, color) {
  const by = new Map();
  for (const p of pieces(c, color)) {
    if (p.type === 'k') continue;
    const att = c.attackers(p.sq, other(color)); if (!att.length) continue;
    const def = c.attackers(p.sq, color); if (def.length !== 1) continue;
    const minAtt = Math.min(...att.map((s) => VAL[c.get(s).type]));
    if (minAtt > VAL[p.type]) continue; // no conviene capturarla aunque no la defienda
    const d = def[0];
    if (!by.has(d)) by.set(d, []);
    by.get(d).push(p);
  }
  for (const [d, ts] of by) if (ts.length >= 2) return { def: { sq: d, type: c.get(d).type }, targets: ts };
  return null;
}

/* Piezas de largo alcance que, al mover `mv`, pasan a atacar algo valioso */
function discovered(before, after, mv) {
  const me = mv.color;
  const b = before, a = after;
  const hits = [];
  for (const s of pieces(a, me)) {
    if (!DIRS[s.type] || s.sq === mv.to) continue;
    for (const t of juicyTargets(a, s.sq)) {
      if (!juicyTargets(b, s.sq).some((x) => x.sq === t.sq)) hits.push({ slider: s, target: t });
    }
  }
  return hits.length ? hits[0] : null;
}

function passedPawn(c, sq, color) {
  const f = FILES.indexOf(sq[0]), r = +sq[1];
  for (const p of pieces(c, other(color))) {
    if (p.type !== 'p') continue;
    const pf = FILES.indexOf(p.sq[0]), pr = +p.sq[1];
    if (Math.abs(pf - f) <= 1 && (color === 'w' ? pr > r : pr < r)) return false;
  }
  return true;
}
const endgame = (c) => material(c, 'w') + material(c, 'b') - pieces(c).filter((p) => p.type === 'p').length <= 26;

/**
 * Lo que hace una jugada, en frases ordenadas por importancia.
 * past=true: redactado como "lo que hacía" (para la jugada que había que jugar).
 */
function describe(fenBefore, mv, opts = {}) {
  const V = (v) => (opts.past ? PAST[v] || v : v);
  const F = opts.fmt || ((x) => x);
  const before = new Chess(fenBefore);
  const after = new Chess(fenBefore); after.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
  const me = mv.color, opp = other(me);
  const out = [];

  if (after.isCheckmate()) return [`${cap(V('da'))} jaque mate.`];
  if (opts.mateIn && opts.mateIn > 1) out.push(`${cap(V('lleva'))} a un mate en ${opts.mateIn}.`);

  // amenaza de mate (lo más importante después del mate)
  const mt = !after.inCheck() && mateThreat(after, me) && !mateThreat(before, me) ? mateThreat(after, me) : null;
  if (mt) out.push(`${cap(V('amenaza'))} mate con ${F(mt)}.`);

  // táctica
  const fork = forkAt(withTurn(after, me) || after, mv.to);
  if (fork) out.push(`Horquilla: ${opts.past ? 'atacaba' : 'ataca'} ${list(fork.map((t) => el(t.type, t.sq)))} a la vez.`);
  const lm = lineMotifs(after, me, mv.to)[0];
  if (lm && lm.kind === 'pin' && lm.front.type !== 'p') out.push(`${cap(V('clava'))} ${el(lm.front.type, lm.front.sq)} contra ${el(lm.back.type)}${lm.abs ? ': no se puede mover' : ''}.`);
  if (lm && lm.kind === 'skewer') out.push(`Enfilada (rayos X): ${opts.past ? 'atacaba' : 'ataca'} ${el(lm.front.type)} y detrás ${opts.past ? 'quedaba' : 'queda'} ${el(lm.back.type, lm.back.sq)}.`);
  const disc = discovered(before, after, mv);
  if (disc && !fork) out.push(after.inCheck() && disc.target.type === 'k'
    ? `${cap(V('da'))} jaque descubierto con ${el(disc.slider.type)}.`
    : `${cap(V('descubre'))} un ataque de ${el(disc.slider.type)} sobre ${el(disc.target.type, disc.target.sq)}.`);

  if (mv.captured) {
    const prev = opts.prevMove;
    if (prev && prev.captured && prev.to === mv.to) out.push(`${cap(V('recupera'))} ${el(mv.captured)}.`);
    else if (!before.attackers(mv.to, opp).length || VAL[mv.captured] > VAL[mv.piece]) out.push(`${cap(V('gana'))} ${el(mv.captured, mv.to)}.`);
    else out.push(VAL[mv.captured] === VAL[mv.piece] ? `${cap(V('cambia'))} piezas.` : `${cap(V('captura'))} ${el(mv.captured)}.`);
  }
  if (mv.promotion) out.push(`${cap(V('corona'))} ${un(mv.promotion)}.`);
  if (after.inCheck() && !fork && !(disc && disc.target.type === 'k')) out.push(`${cap(V('da'))} jaque.`);

  // amenazas que deja planteadas
  if (!after.inCheck()) {
    if (!mt && !fork) {
      const h = hanging(after, opp)[0];
      if (h && h.loss >= 2 && after.attackers(h.sq, me).includes(mv.to)) out.push(`${cap(V('amenaza'))} ${el(h.type, h.sq)}.`);
    }
  }

  // defensa
  const hb = hanging(before, me).filter((p) => p.loss >= 2);
  if (hb.some((p) => p.sq === mv.from) && !hangingValue(after, mv.to)) out.push(`${cap(V('saca'))} ${el(mv.piece)} del ataque.`);
  else {
    const saved = hb.find((p) => p.sq !== mv.from && after.get(p.sq) && !hangingValue(after, p.sq));
    if (saved && !mv.captured) out.push(`${cap(V('defiende'))} ${el(saved.type, saved.sq)}.`);
  }
  if (!before.inCheck() && mateThreat(before, opp) && !mateThreat(after, opp)) out.push(`${cap(V('frena'))} la amenaza de mate.`);

  // ideas de plan
  const ply = opts.ply || 0;
  if (mv.san.startsWith('O-O')) out.push(`${cap(V('pone'))} el rey a salvo y ${opts.past ? 'sumaba' : 'suma'} la torre al juego.`);
  else if ((mv.piece === 'n' || mv.piece === 'b') && (mv.from[1] === '1' || mv.from[1] === '8') && ply < 30) out.push(`${cap(V('desarrolla'))} ${el(mv.piece)}.`);
  else if (mv.piece === 'p' && ['d4', 'e4', 'd5', 'e5', 'c4', 'c5', 'f4', 'f5'].includes(mv.to) && ply < 20) out.push(`${cap(V('ocupa'))} el centro.`);
  if (mv.piece === 'r' && mv.from[0] !== mv.to[0]) {
    const pawns = pieces(after).filter((p) => p.type === 'p' && p.sq[0] === mv.to[0]);
    if (!pawns.length) out.push(`${cap(V('pone'))} la torre en la columna abierta.`);
    else if (!pawns.some((p) => p.color === me)) out.push(`${cap(V('pone'))} la torre en la columna semiabierta.`);
  }
  if (mv.piece === 'p' && !mv.promotion && passedPawn(after, mv.to, me)) {
    const rank = me === 'w' ? +mv.to[1] : 9 - +mv.to[1];
    if (rank >= 5) out.push(rank === 7 ? `${cap(V('avanza'))} el peón pasado: está a una casilla de coronar.` : `${cap(V('avanza'))} el peón pasado.`);
  }
  if (mv.piece === 'k' && !mv.san.startsWith('O-O') && endgame(before) && !before.inCheck()) {
    const center = (sq) => Math.abs(3.5 - FILES.indexOf(sq[0])) + Math.abs(4.5 - +sq[1]);
    if (center(mv.to) < center(mv.from)) out.push(`${cap(V('activa'))} el rey: en el final es una pieza más.`);
  }
  if (mv.piece === 'n' && !mv.captured) {
    const rank = me === 'w' ? +mv.to[1] : 9 - +mv.to[1];
    const f = FILES.indexOf(mv.to[0]);
    const safe = !pieces(after, opp).some((p) => p.type === 'p' && Math.abs(FILES.indexOf(p.sq[0]) - f) === 1 && (me === 'w' ? +p.sq[1] > +mv.to[1] : +p.sq[1] < +mv.to[1]));
    if (rank >= 5 && safe && after.attackers(mv.to, me).some((s) => after.get(s).type === 'p')) out.push(`${cap(V('mete'))} el caballo en un puesto avanzado: ningún peón lo puede echar.`);
  }
  return [...new Set(out)];
}

/**
 * ctx: { fenBefore, fenAfter, mv, res, A, B, opening, ply, prevMove }
 * fmt(san): HTML de una jugada (con figuras)
 * Devuelve { short, more, line, lineFen, lineLabel }
 */
export function explain(ctx, fmt) {
  const { fenBefore, fenAfter, mv, res, A, B } = ctx;
  if (!res) return null;
  const cls = res.cls;
  const me = mv.color, opp = other(me);
  const before = new Chess(fenBefore);
  const after = new Chess(fenAfter);
  const san = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return u; } };
  const mvOf = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return null; } };

  if (cls === 'book') {
    const idea = describe(fenBefore, mv, { ply: ctx.ply, fmt })[0];
    return { short: ctx.opening ? `Teoría: ${ctx.opening.slice(4)}.` : 'Jugada de teoría.', more: idea || '', line: null };
  }
  if (after.isCheckmate()) return { short: '¡Jaque mate!', more: '', line: null };

  const bestU = A && A.best;
  const bestSan = bestU ? san(fenBefore, bestU) : null;
  const bestMv = bestU ? mvOf(fenBefore, bestU) : null;
  const myMate = A && A.lines[0] && A.lines[0].mate > 0 ? A.lines[0].mate : null;
  const theirMate = B && B.lines[0] && B.lines[0].mate > 0 ? B.lines[0].mate : null;
  const bestLine = A && A.lines[0] ? A.lines[0].pv : null;

  /* ---------- jugadas malas: por qué está mal y qué era mejor ---------- */
  if (BAD.has(cls)) {
    let cause = '';
    const extra = [];
    const reply = B && B.lines[0] && B.lines[0].pv[0];
    const r0 = reply ? mvOf(fenAfter, reply) : null;

    if (theirMate) {
      cause = theirMate === 1 ? `Permite mate: ${fmt(san(fenAfter, reply))}.` : `Permite un mate en ${theirMate} que empieza con ${fmt(san(fenAfter, reply))}.`;
    } else if (r0) {
      const seq = play(fenAfter, B.lines[0].pv, 6);
      const delta = balance(seq.c, me) - balance(after, me);
      const afterR = play(fenAfter, [reply], 1).c;
      const fork = forkAt(afterR, r0.to);
      const lm = lineMotifs(afterR, opp, r0.to)[0];
      const disc = discovered(after, afterR, r0);
      const over = overloaded(after, me);
      if (delta <= -1) {
        if (r0.captured) {
          const victimSq = r0.to;
          const wasDefBy = before.get(victimSq) && before.attackers(victimSq, me).includes(mv.from) && victimSq !== mv.to;
          const wasHanging = before.get(victimSq) && hangingValue(before, victimSq) >= 1 && victimSq !== mv.to;
          const fem = ART[mv.piece] === 'la';
          if (victimSq === mv.to) cause = `${cap(el(mv.piece))} queda ${fem ? 'colgada' : 'colgado'} en ${mv.to}: ${fmt(r0.san)} ${fem ? 'la' : 'lo'} gana.`;
          else if (wasDefBy) cause = `Al mover ${el(mv.piece)}, ${el(r0.captured, victimSq)} queda sin defensa: ${fmt(r0.san)}.`;
          else if (wasHanging) cause = `No atiende la amenaza sobre ${el(r0.captured, victimSq)}: ${fmt(r0.san)}.`;
          else if (over && over.targets.some((t) => t.sq === victimSq)) cause = `${cap(el(over.def.type, over.def.sq))} no puede defender todo a la vez: ${fmt(r0.san)}.`;
          else cause = r0.captured === 'p' ? `Pierde un peón: ${fmt(r0.san)}.` : `${fmt(r0.san)} gana ${el(r0.captured, victimSq)}.`;
        } else if (fork) cause = `Permite una horquilla: ${fmt(r0.san)} ataca ${list(fork.map((t) => el(t.type)))} a la vez.`;
        else if (lm && lm.kind === 'pin') cause = `Permite una clavada: ${fmt(r0.san)} clava ${el(lm.front.type, lm.front.sq)} contra ${el(lm.back.type)}.`;
        else if (lm && lm.kind === 'skewer') cause = `Permite una enfilada: ${fmt(r0.san)} ataca ${el(lm.front.type)} y gana ${el(lm.back.type, lm.back.sq)}.`;
        else if (disc) cause = `Permite un ataque descubierto con ${fmt(r0.san)}.`;
        else if (over) cause = `${cap(el(over.def.type, over.def.sq))} queda sobrecargado: defiende ${list(over.targets.map((t) => el(t.type)))} a la vez.`;
        else if (afterR.inCheck()) cause = `Después de ${fmt(r0.san)} (jaque) perdés ${-delta >= 3 ? 'material' : 'un peón'}.`;
        else cause = `Después de ${fmt(r0.san)} perdés ${-delta >= 3 ? 'material' : 'un peón'}.`;
      } else if (mateThreat(after, opp)) {
        cause = `Deja una amenaza de mate: ${fmt(mateThreat(after, opp))}.`;
      }
    }

    // la mejor jugada y por qué
    let better = '';
    if (bestSan) {
      if (myMate) better = myMate === 1 ? `Había mate con ${fmt(bestSan)}.` : `Tenías mate en ${myMate} con ${fmt(bestSan)}.`;
      else if (bestMv) {
        const why = describe(fenBefore, bestMv, { past: true, ply: ctx.ply, prevMove: ctx.prevMove, fmt })[0];
        const seq = play(fenBefore, bestLine, 6);
        const gain = balance(seq.c, me) - balance(before, me);
        let w = why ? why.replace(/\.$/, '') : '';
        if (!w && gain >= 2) w = 'ganaba material';
        better = w ? `Mejor era ${fmt(bestSan)}: ${w.charAt(0).toLowerCase() + w.slice(1)}.` : `Mejor era ${fmt(bestSan)}.`;
      }
    }

    let short, more = '';
    if (cls === 'miss') {
      short = myMate ? `Se te escapó el mate: ${fmt(bestSan)}.` : `Se te escapó la oportunidad. ${better}`;
      more = cause;
    } else if (cause) { short = cause; more = better; }
    else {
      short = cls === 'inaccuracy' ? `Cede algo de ventaja. ${better}` : `${better || 'Empeora la posición.'}`;
      more = cls === 'inaccuracy' ? '' : 'La diferencia no es material: la otra jugada deja tus piezas mejor ubicadas.';
    }
    return { short, more, line: bestLine, lineFen: fenBefore, lineLabel: 'Ver la mejor' };
  }

  /* ---------- jugadas buenas: qué hace ---------- */
  const d = describe(fenBefore, mv, { fmt, ply: ctx.ply, prevMove: ctx.prevMove, mateIn: myMate && bestU === mv.uci ? myMate - 1 : 0 });
  let lead = '';
  if (cls === 'brilliant') lead = `Sacrificio de ${NAME[mv.piece]}${myMate ? ' que lleva al mate' : ' que tu rival no puede aprovechar'}.`;
  else if (cls === 'great') lead = (res.winPlayed || 50) >= 60 ? 'La única que mantiene la ventaja.' : 'La única que salva la posición.';
  const all = lead ? [lead, ...d] : d;
  if (!all.length) all.push({ best: 'La jugada más precisa.', excellent: 'Casi tan buena como la mejor.', good: 'Jugada correcta.' }[cls] || '');
  const short = all[0];
  const more = [];
  if (all[1]) more.push(all[1]);
  if ((cls === 'good' || cls === 'excellent') && bestSan && bestU !== mv.uci) more.push(`Algo más precisa era ${fmt(bestSan)}.`);
  const cont = B && B.lines[0] && B.lines[0].pv && B.lines[0].pv.length ? B.lines[0].pv : null;
  if (cls === 'good' || cls === 'excellent') return { short, more: more.join(' '), line: bestLine, lineFen: fenBefore, lineLabel: 'Ver la mejor' };
  return { short, more: more.join(' '), line: cont, lineFen: fenAfter, lineLabel: 'Ver cómo sigue' };
}

/* Mensaje del entrenador para el resumen de la partida */
export { describe };
