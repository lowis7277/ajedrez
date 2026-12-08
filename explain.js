// Explicaciones de jugadas en castellano, generadas con reglas (sin internet).
// Usa la posición, la jugada, la clasificación y las líneas del motor.
import { Chess } from './lib/chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const EL = { p: 'el peón', n: 'el caballo', b: 'el alfil', r: 'la torre', q: 'la dama', k: 'el rey' };
const UN = { p: 'un peón', n: 'un caballo', b: 'un alfil', r: 'una torre', q: 'la dama', k: 'el rey' };
const other = (c) => (c === 'w' ? 'b' : 'w');
const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

function material(c, color) {
  let s = 0;
  for (const row of c.board()) for (const p of row) if (p && p.color === color) s += VAL[p.type];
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

/* La misma posición pero con el turno del otro bando (para ver amenazas) */
function flipped(c) {
  const f = c.fen().split(' ');
  f[1] = other(f[1]); f[3] = '-';
  try { return new Chess(f.join(' ')); } catch { return null; }
}

/* Piezas rivales que ataca la pieza en `sq` (desde la posición c, con el turno de esa pieza) */
function targetsFrom(c, sq) {
  const out = [];
  for (const m of c.moves({ square: sq, verbose: true })) if (m.captured) out.push({ sq: m.to, type: m.captured });
  return out;
}

/* ¿Ataque doble? La pieza que acaba de mover ataca 2+ piezas valiosas (o da jaque y ataca otra) */
function forkAfter(cAfter, mv) {
  const f = flipped(cAfter); if (!f) return null;
  const t = targetsFrom(f, mv.to).filter((x) => x.type === 'k' || VAL[x.type] >= 3 || VAL[x.type] > VAL[mv.piece]);
  const check = cAfter.inCheck();
  const pieces = t.filter((x) => x.type !== 'k');
  if (pieces.length >= 2 || (check && pieces.length >= 1)) return { check, pieces };
  return null;
}

/* La mejor captura "gananciosa" disponible para el bando que mueve en c */
function bestWinningCapture(c) {
  let best = null;
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured) continue;
    const defended = c.isAttacked(m.to, other(c.turn()));
    const gain = VAL[m.captured] - (defended ? VAL[m.piece] : 0);
    if (gain >= 1 && (!best || gain > best.gain)) best = { gain, m };
  }
  return best;
}

const sqName = (sq) => sq;
const pts = (n) => (n === 1 ? '1 punto' : `${n} puntos`);

/**
 * ctx: { fenBefore, fenAfter, mv, res, A, B, opening, ply }
 * fmt(san): devuelve el HTML de una jugada (con figuras)
 * Devuelve { html, line, lineFen, lineLabel }
 */
export function explain(ctx, fmt) {
  const { fenBefore, fenAfter, mv, res, A, B } = ctx;
  if (!res) return null;
  const cls = res.cls;
  const me = mv.color;
  const after = new Chess(fenAfter);
  const san = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return u; } };

  if (cls === 'book') {
    return { html: ctx.opening ? `Jugada de teoría: <b>${ctx.opening.slice(4)}</b>.` : 'Jugada de teoría de aperturas.', line: null };
  }
  if (after.isCheckmate()) return { html: '¡Jaque mate! Fin de la partida.', line: null };

  const bestU = A && A.best;
  const bestSan = bestU ? san(fenBefore, bestU) : null;
  const myMate = A && A.lines[0] && A.lines[0].mate > 0 ? A.lines[0].mate : null;
  const theirMate = B && B.lines[0] && B.lines[0].mate > 0 ? B.lines[0].mate : null;
  const parts = [];

  if (BAD.has(cls)) {
    if (cls === 'miss') parts.push('Tu rival se había equivocado y no lo aprovechaste.');

    // ¿Qué tiene de malo la jugada?
    const reply = B && B.lines[0] && B.lines[0].pv[0];
    if (theirMate) {
      parts.push(theirMate === 1 ? `Permite mate inmediato con ${fmt(san(fenAfter, reply))}.` : `Permite un mate en ${theirMate}, empezando con ${fmt(san(fenAfter, reply))}.`);
    } else if (reply) {
      const before = balance(after, me);
      const seq = play(fenAfter, B.lines[0].pv, 6);
      const delta = balance(seq.c, me) - before;
      const r0 = seq.moves[0];
      const fork = r0 ? forkAfter(play(fenAfter, [reply], 1).c, r0) : null;
      if (r0 && r0.captured && delta <= -1 && VAL[r0.captured] >= 1) {
        parts.push(r0.captured === 'p'
          ? `Pierde un peón: ${fmt(r0.san)}.`
          : `Deja ${EL[r0.captured]} de ${sqName(r0.to)} sin protección suficiente: ${fmt(r0.san)} lo captura.`);
      } else if (fork && delta <= -2) {
        parts.push(`Permite un ataque doble con ${fmt(r0.san)}${fork.check ? ' (jaque)' : ''}.`);
      } else if (delta <= -2) {
        parts.push(`Después de ${fmt(r0.san)} perdés material (${pts(-delta)}).`);
      } else if (myMate) {
        // la pérdida es no haber visto el mate: lo dice la parte de abajo
      } else {
        parts.push(cls === 'inaccuracy' ? 'No es un error grave, pero cede algo de ventaja.' : `Le da a tu rival una buena jugada: ${fmt(r0 ? r0.san : san(fenAfter, reply))}.`);
      }
    }

    // ¿Qué era mejor?
    if (bestSan) {
      if (myMate) parts.push(myMate === 1 ? `Había mate con ${fmt(bestSan)}.` : `Tenías mate en ${myMate}, empezando con ${fmt(bestSan)}.`);
      else {
        const seq = play(fenBefore, A.lines[0].pv, 6);
        const gain = balance(seq.c, me) - balance(new Chess(fenBefore), me);
        const b0 = seq.moves[0];
        if (b0 && b0.captured && gain >= 1) parts.push(`${fmt(bestSan)} ganaba ${UN[b0.captured]}.`);
        else if (gain >= 2) parts.push(`${fmt(bestSan)} ganaba material.`);
        else if (b0 && forkAfter(play(fenBefore, [bestU], 1).c, b0)) parts.push(`${fmt(bestSan)} hacía un ataque doble.`);
        else parts.push(`Lo mejor era ${fmt(bestSan)}.`);
      }
    }
    return { html: parts.join(' '), line: A ? A.lines[0].pv : null, lineFen: fenBefore, lineLabel: 'Ver la mejor línea' };
  }

  // Jugadas buenas: qué hace la jugada
  if (cls === 'brilliant') {
    parts.push(`Sacrificás ${EL[mv.piece]}${myMate ? ' y eso lleva al mate' : ', pero tu rival no puede aprovecharlo'}.`);
  } else if (cls === 'great') {
    parts.push((res.winPlayed || 50) >= 60 ? 'Era la única jugada que mantenía la ventaja.' : 'Era la única jugada que salvaba la posición.');
  }

  const desc = [];
  if (myMate && bestU === mv.uci && myMate > 1) desc.push(`Sigue el ataque: mate en ${myMate - 1} más.`);
  if (mv.san.startsWith('O-O')) desc.push('Enroca y pone al rey a salvo.');
  if (mv.promotion) desc.push(`Corona ${mv.promotion === 'q' ? 'una dama' : EL[mv.promotion].replace('el ', 'un ').replace('la ', 'una ')}.`);
  if (mv.captured) {
    const prev = ctx.prevMove;
    if (prev && prev.captured && prev.to === mv.to) desc.push(`Recupera ${EL[mv.captured]}.`);
    else desc.push(`Captura ${EL[mv.captured]}.`);
  }
  const fork = forkAfter(after, mv);
  if (fork) desc.push(`Ataque doble: ${fork.check ? 'da jaque y ' : ''}ataca ${fork.pieces.map((x) => EL[x.type]).join(' y ')}.`);
  else if (after.inCheck()) desc.push('Da jaque.');
  if (!fork) {
    const f = flipped(after);
    const threat = f && bestWinningCapture(f);
    if (threat && threat.gain >= 2 && !after.inCheck()) desc.push(`Amenaza ${EL[threat.m.captured]} de ${threat.m.to}.`);
  }
  if (!desc.length && (mv.piece === 'n' || mv.piece === 'b') && (mv.from[1] === '1' || mv.from[1] === '8') && (ctx.ply || 0) < 24) desc.push(`Desarrolla ${EL[mv.piece]}.`);
  if (!desc.length && mv.piece === 'p' && ['d4', 'e4', 'd5', 'e5', 'c4', 'c5'].includes(mv.to) && (ctx.ply || 0) < 20) desc.push('Ocupa el centro.');
  if (!desc.length && !parts.length) {
    desc.push({ best: 'Es la jugada más precisa.', excellent: 'Casi tan buena como la mejor.', good: 'Es una jugada correcta.' }[cls] || '');
  }
  parts.push(...desc.slice(0, 2));
  if ((cls === 'good' || cls === 'excellent') && bestSan && bestU !== mv.uci) parts.push(`Algo más precisa era ${fmt(bestSan)}.`);

  const cont = B && B.lines[0] && B.lines[0].pv && B.lines[0].pv.length ? B.lines[0].pv : null;
  if (cls === 'good' || cls === 'excellent') return { html: parts.join(' '), line: A ? A.lines[0].pv : null, lineFen: fenBefore, lineLabel: 'Ver la mejor línea' };
  return { html: parts.join(' '), line: cont, lineFen: fenAfter, lineLabel: 'Ver cómo sigue' };
}
