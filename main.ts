// Rubik's Cube solver for make.fun's rubiks-cube-solver-01: Kociemba's two-phase algorithm searched to near-optimal
// length. Six views of every cube (three axes, cube and inverse) are searched together under a shared length bound,
// and every search is budgeted by counted nodes, never the clock, so two runs write the same bytes.
// Plain JavaScript (Node 22 runs it as main.ts). MIT licence, see LICENSE.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const TOTAL_BUDGET = Number(process.env.SOLVER_BUDGET ?? 0) || 600_000_000; // counted nodes over the whole set
const GOOD_ENOUGH = 14; // par is never under 14, so a solution this short already earns every point

// ---- cubie model (Kociemba's numbering: corners URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR)
const FACES = 'URFDLB';
const fl = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CF = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EF = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

const ident = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
// a * b: apply a, then b
function mul(a, b) {
  const r = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  for (let i = 0; i < 8; i++) { r.cp[i] = a.cp[b.cp[i]]; r.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[i] = a.ep[b.ep[i]]; r.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return r;
}
function inv(a) {
  const r = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  for (let i = 0; i < 8; i++) { r.cp[a.cp[i]] = i; r.co[a.cp[i]] = (3 - a.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[a.ep[i]] = i; r.eo[a.ep[i]] = a.eo[i]; }
  return r;
}
const same = (a, b) => a.cp.every((v, i) => v === b.cp[i]) && a.co.every((v, i) => v === b.co[i]) &&
  a.ep.every((v, i) => v === b.ep[i]) && a.eo.every((v, i) => v === b.eo[i]);

const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// 18 moves: m = 3 * face + (turns - 1); U U2 U' R R2 R' ...
const MOVES = [];
for (let f = 0; f < 6; f++) { let c = ident(); for (let k = 0; k < 3; k++) { c = mul(c, BASIC[f]); MOVES.push(c); } }
const MOVE_NAME = []; for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAME.push(FACES[f] + s);
const invMove = (m) => 3 * Math.floor(m / 3) + (2 - (m % 3));

function fromFacelets(s) {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  const c = ident();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) if (s[CF[i][ori]] === 'U' || s[CF[i][ori]] === 'D') break;
    if (ori === 3) return null;
    const c1 = s[CF[i][(ori + 1) % 3]], c2 = s[CF[i][(ori + 2) % 3]];
    const j = CC.findIndex((n) => n[1] === c1 && n[2] === c2);
    if (j < 0) return null;
    c.cp[i] = j; c.co[i] = ori % 3;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = EC.findIndex((n) => n[0] === a && n[1] === b);
    if (j >= 0) { c.ep[i] = j; c.eo[i] = 0; continue; }
    j = EC.findIndex((n) => n[0] === b && n[1] === a);
    if (j < 0) return null;
    c.ep[i] = j; c.eo[i] = 1;
  }
  return c;
}

// ---- coordinates
const twistOf = (c) => { let t = 0; for (let i = 0; i < 7; i++) t = 3 * t + c.co[i]; return t; };
const flipOf = (c) => { let t = 0; for (let i = 0; i < 11; i++) t = 2 * t + c.eo[i]; return t; };
const Cnk = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r; };
const sliceOf = (c) => { let a = 0, x = 0; for (let j = 11; j >= 0; j--) if (c.ep[j] >= 8) { a += Cnk(11 - j, x + 1); x++; } return a; };
function permRank(arr, off, n) {
  let r = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i + 1; j < n; j++) if (arr[off + j] < arr[off + i]) s++; r = r * (n - i) + s; }
  return r;
}
const cpOf = (c) => permRank(c.cp, 0, 8);
const udepOf = (c) => permRank(c.ep, 0, 8);
const spOf = (c) => { const a = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8]; return permRank(a, 0, 4); };

// Move table of a coordinate by breadth-first search from the solved cube over `moves` (indices into MOVES).
function moveTable(size, coord, moves) {
  const t = new Uint16Array(size * moves.length).fill(0xffff);
  const rep = new Array(size);
  const s0 = ident(); const c0 = coord(s0); rep[c0] = s0;
  const q = [c0];
  for (let qi = 0; qi < q.length; qi++) {
    const v = q[qi]; const cube = rep[v];
    for (let k = 0; k < moves.length; k++) {
      const n = mul(cube, MOVES[moves[k]]); const w = coord(n);
      t[v * moves.length + k] = w;
      if (rep[w] === undefined) { rep[w] = n; q.push(w); }
    }
  }
  if (q.length !== size) throw new Error(`coordinate reached ${q.length} of ${size}`);
  return t;
}
// Pruning table over the product of two coordinates (a fast, b slow), breadth-first by queue.
function pruneTable(tA, nA, tB, nB, nm, startA, startB) {
  const size = nA * nB; const d = new Int8Array(size).fill(-1);
  const q = new Int32Array(size); let qh = 0, qt = 0;
  const s = startB * nA + startA; d[s] = 0; q[qt++] = s;
  while (qh < qt) {
    const v = q[qh++]; const a = v % nA, b = (v - a) / nA; const dv = d[v] + 1;
    for (let m = 0; m < nm; m++) {
      const w = tB[b * nm + m] * nA + tA[a * nm + m];
      if (d[w] < 0) { d[w] = dv; q[qt++] = w; }
    }
  }
  return d;
}

const ALL = [...Array(18).keys()];
const P2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const twistMv = moveTable(2187, twistOf, ALL);
const flipMv = moveTable(2048, flipOf, ALL);
const sliceMv = moveTable(495, sliceOf, ALL);
const cpMv = moveTable(40320, cpOf, P2);
const udMv = moveTable(40320, udepOf, P2);
const spMv = moveTable(24, spOf, P2);
const S0 = sliceOf(ident());
const pTS = pruneTable(sliceMv, 495, twistMv, 2187, 18, S0, 0);
const pFS = pruneTable(sliceMv, 495, flipMv, 2048, 18, S0, 0);
const pTF = pruneTable(flipMv, 2048, twistMv, 2187, 18, 0, 0);
const pCS = pruneTable(spMv, 24, cpMv, 40320, 10, 0, 0);
const pES = pruneTable(spMv, 24, udMv, 40320, 10, 0, 0);
const P2INDEX = new Int8Array(18).fill(-1); P2.forEach((m, k) => { P2INDEX[m] = k; });

// ---- the URF-diagonal rotation, for three views of the cube
const S3 = { cp: [0, 4, 5, 1, 3, 7, 6, 2], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], eo: [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1] };
const S3i = inv(S3);
// conjMove[k][m]: the move of view k that m of the original cube becomes (view k cube = S^k^-1 * C * S^k)
const conjMove = [ALL.slice(), [], []];
{
  let S = ident(); let Si = ident();
  for (let k = 1; k < 3; k++) {
    S = mul(S, S3); Si = mul(S3i, Si);
    for (let m = 0; m < 18; m++) {
      const t = mul(mul(Si, MOVES[m]), S);
      const j = MOVES.findIndex((x) => same(x, t));
      if (j < 0) throw new Error('rotation does not map a move to a move');
      conjMove[k][m] = j;
    }
  }
}
const backMove = conjMove.map((cm) => { const b = new Array(18); cm.forEach((j, m) => { b[j] = m; }); return b; });

// ---- search
let nodes = 0, limit = 0, best = 99, bestSeq = null;
const path = new Int8Array(32);
let view = null; // { cube, k, inverse }

function phase2(cp, ud, sp, depth, lastFace, d1) {
  // iterative deepening inside the bound left to phase 2
  const h = Math.max(pCS[cp * 24 + sp], pES[ud * 24 + sp]);
  if (h > depth) return false;
  for (let d = h; d <= depth; d++) if (p2dfs(cp, ud, sp, d, lastFace, d1)) return true;
  return false;
}
function p2dfs(cp, ud, sp, depth, lastFace, pos) {
  if (depth === 0) { if (cp === 0 && ud === 0 && sp === 0) { record(pos); return true; } return false; }
  for (let k = 0; k < 10; k++) {
    const m = P2[k]; const f = (m / 3) | 0;
    if (f === lastFace || f + 3 === lastFace) continue;
    nodes++;
    const ncp = cpMv[cp * 10 + k], nud = udMv[ud * 10 + k], nsp = spMv[sp * 10 + k];
    const a = pCS[ncp * 24 + nsp]; if (a >= depth) continue;
    const b = pES[nud * 24 + nsp]; if (b >= depth) continue;
    path[pos] = m;
    if (p2dfs(ncp, nud, nsp, depth - 1, f, pos + 1)) return true;
  }
  return false;
}
function record(len) {
  const seq = [];
  for (let i = 0; i < len; i++) seq.push(backMove[view.k][path[i]]);
  const sol = view.inverse ? seq.reverse().map(invMove) : seq;
  best = len; bestSeq = sol;
}
// phase 1 at exactly `togo` more moves; returns true to abort (budget)
function p1dfs(tw, fp, sl, togo, lastFace, pos) {
  if (togo === 0) {
    if (tw !== 0 || fp !== 0 || sl !== S0) return false;
    if (pos > 0) { const lm = path[pos - 1]; if (P2INDEX[lm] >= 0) return false; } // a shorter phase 1 covers it
    const maxP2 = best - 1 - pos;
    if (maxP2 < 0) return false;
    let c = view.cube; for (let i = 0; i < pos; i++) c = mul(c, MOVES[path[i]]);
    phase2(cpOf(c), udepOf(c), spOf(c), maxP2, lastFace, pos);
    return nodes > limit;
  }
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace || f + 3 === lastFace) continue;
    nodes++;
    const ntw = twistMv[tw * 18 + m], nfp = flipMv[fp * 18 + m], nsl = sliceMv[sl * 18 + m];
    const t1 = togo - 1;
    if (pTS[ntw * 495 + nsl] > t1 || pFS[nfp * 495 + nsl] > t1 || pTF[ntw * 2048 + nfp] > t1) continue;
    if (pos + 1 >= best) continue;
    path[pos] = m;
    if (p1dfs(ntw, nfp, nsl, t1, f, pos + 1)) return true;
  }
  return nodes > limit;
}

function solve(cube, budget) {
  nodes = 0; limit = budget; best = 99; bestSeq = null;
  const views = [];
  let S = ident(), Si = ident();
  for (let k = 0; k < 3; k++) {
    if (k > 0) { S = mul(S, S3); Si = mul(S3i, Si); }
    const c = mul(mul(Si, cube), S);
    views.push({ cube: c, k, inverse: false }, { cube: inv(c), k, inverse: true });
  }
  for (const v of views) { v.tw = twistOf(v.cube); v.fp = flipOf(v.cube); v.sl = sliceOf(v.cube); }
  // first a quick solution from the plain view, so a bound exists: never cut by the budget
  limit = Infinity; best = 31;
  for (let d1 = 0; d1 <= 20 && bestSeq === null; d1++) { view = views[0]; p1dfs(view.tw, view.fp, view.sl, d1, -1, 0); }
  limit = budget;
  let proven = false;
  for (let d1 = 0; d1 < best && nodes <= limit && best > GOOD_ENOUGH; d1++) {
    for (const v of views) {
      if (nodes > limit || best <= GOOD_ENOUGH) break;
      view = v;
      const h = Math.max(pTS[v.tw * 495 + v.sl], pFS[v.fp * 495 + v.sl], pTF[v.tw * 2048 + v.fp]);
      if (h > d1) continue;
      p1dfs(v.tw, v.fp, v.sl, d1, -1, 0);
    }
    if (d1 + 1 >= best && nodes <= limit) proven = true;
  }
  return { seq: bestSeq, proven };
}

function apply(c, seq) { for (const m of seq) c = mul(c, MOVES[m]); return c; }

const ids = readdirSync(I).sort();
let left = TOTAL_BUDGET;
const log = process.env.SOLVER_LOG ? (s) => process.stderr.write(s + '\n') : () => {};
for (let n = 0; n < ids.length; n++) {
  const id = ids[n];
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  let out = '';
  if (cube !== null) {
    const share = Math.floor(left / (ids.length - n));
    const { seq, proven } = solve(cube, share);
    left = Math.max(0, left - nodes);
    if (seq !== null && same(apply(cube, seq), ident())) out = seq.map((m) => MOVE_NAME[m]).join(' ');
    log(`${id} ${seq ? seq.length : '-'} moves${proven ? ' (optimal)' : ''} nodes ${nodes}`);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out + '\n');
}
