// Rubik's Cube solver for make.fun's rubiks-cube-solver-01. Kociemba's two-phase algorithm with an exact,
// symmetry-reduced phase-1 distance table (flip-slice classes under 16 symmetries x twist), searched from six views
// (three axes, cube and inverse) under one shared length bound, pruned on total length by all three axes.
// Every search is budgeted by counted nodes, never the clock, so two runs write the same bytes. MIT licence.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const BUDGET = Number(process.env.SOLVER_BUDGET ?? 0) || 190_000_000;
const MAXD = 8;
const log = process.env.SOLVER_LOG ? (s) => process.stderr.write(s + '\n') : () => {};
const T0 = process.env.SOLVER_LOG ? Date.now() : 0;

// ---- cubies: corners URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR
const id = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
function mul(a, b) { // apply a, then b; corner orientations >= 3 mark mirror images
  const r = { cp: [], co: [], ep: [], eo: [] };
  for (let i = 0; i < 8; i++) {
    const j = b.cp[i], x = a.co[j], y = b.co[i]; let o;
    if (x < 3 && y < 3) o = (x + y) % 3; else if (x < 3) { o = x + y; if (o >= 6) o -= 3; } else if (y < 3) { o = x - y; if (o < 3) o += 3; } else { o = x - y; if (o < 0) o += 3; }
    r.cp[i] = a.cp[j]; r.co[i] = o;
  }
  for (let i = 0; i < 12; i++) { r.ep[i] = a.ep[b.ep[i]]; r.eo[i] = a.eo[b.ep[i]] ^ b.eo[i]; }
  return r;
}
function inv(a) {
  const r = id();
  for (let i = 0; i < 8; i++) { r.cp[a.cp[i]] = i; r.co[a.cp[i]] = (3 - a.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[a.ep[i]] = i; r.eo[a.ep[i]] = a.eo[i]; }
  return r;
}
const eq = (a, b) => ['cp', 'co', 'ep', 'eo'].every((k) => a[k].every((v, i) => v === b[k][i]));
const BASIC = [
  [[3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], 0],
  [[4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], 0],
  [[1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], 0x0f22],
  [[0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], 0],
  [[0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], 0],
  [[0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], 0xc88],
].map(([cp, co, ep, eo]) => ({ cp, co, ep, eo: ep.map((_, i) => (eo >> i) & 1) }));
// F flips UF DF FR FL (bits 1 5 8 9 -> 0x322); B flips UB DB BL BR (bits 3 7 10 11 -> 0xc88)
BASIC[2].eo = [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0];
const MOVES = []; // m = 3 * face + turns - 1, faces U R F D L B
for (let f = 0; f < 6; f++) { let c = id(); for (let k = 0; k < 3; k++) MOVES.push(c = mul(c, BASIC[f])); }
const NAME = []; for (const f of 'URFDLB') for (const s of ['', '2', "'"]) NAME.push(f + s);

// ---- facelets
const fl = (f, n) => 9 * 'URFDLB'.indexOf(f) + n - 1;
const CF = ['U9R1F3', 'U7F1L3', 'U1L1B3', 'U3B1R3', 'D3F9R7', 'D1L9F7', 'D7B9L7', 'D9R9B7'].map((s) => [0, 2, 4].map((i) => fl(s[i], +s[i + 1])));
const EF = ['U6R2', 'U8F2', 'U4L2', 'U2B2', 'D6R8', 'D2F8', 'D4L8', 'D8B8', 'F6R4', 'F4L6', 'B6L4', 'B4R6'].map((s) => [0, 2].map((i) => fl(s[i], +s[i + 1])));
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'], EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function fromFacelets(s) {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  const c = id();
  for (let i = 0; i < 8; i++) {
    let o = 0; while (o < 3 && s[CF[i][o]] !== 'U' && s[CF[i][o]] !== 'D') o++;
    const j = CC.findIndex((n) => n[1] === s[CF[i][(o + 1) % 3]] && n[2] === s[CF[i][(o + 2) % 3]]);
    if (o === 3 || j < 0) return null;
    c.cp[i] = j; c.co[i] = o;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]]; let j = EC.indexOf(a + b), o = 0;
    if (j < 0) { j = EC.indexOf(b + a); o = 1; }
    if (j < 0) return null;
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// ---- coordinates
const twistOf = (c) => { let t = 0; for (let i = 0; i < 7; i++) t = 3 * t + c.co[i]; return t; };
const flipOf = (c) => { let t = 0; for (let i = 0; i < 11; i++) t = 2 * t + c.eo[i]; return t; };
const Cnk = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r; };
const SLICE_OF_MASK = new Int16Array(4096), MASK_OF_SLICE = new Int16Array(495);
for (let mk = 0; mk < 4096; mk++) {
  let a = 0, x = 0, n = 0;
  for (let j = 11; j >= 0; j--) if ((mk >> j) & 1) { a += Cnk(11 - j, x + 1); x++; n++; }
  if (n === 4) { SLICE_OF_MASK[mk] = a; MASK_OF_SLICE[a] = mk; }
}
const sliceOf = (c) => { let mk = 0; for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) mk |= 1 << i; return SLICE_OF_MASK[mk]; };
const rank = (a) => { let r = 0; for (let i = 0; i < a.length; i++) { let s = 0; for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) s++; r = r * (a.length - i) + s; } return r; };
function unrank(r, n) {
  const d = []; for (let i = n - 1; i >= 0; i--) { d[i] = r % (n - i); r = Math.floor(r / (n - i)); }
  const left = [...Array(n).keys()]; return d.map((k) => left.splice(k, 1)[0]);
}
const cpOf = (c) => rank(c.cp), udOf = (c) => rank(c.ep.slice(0, 8)), spOf = (c) => rank(c.ep.slice(8).map((e) => e - 8));
const S0 = sliceOf(id());

// move tables
const twistMv = new Uint16Array(2187 * 18), flipMv = new Uint16Array(2048 * 18), sliceMv = new Uint16Array(495 * 18);
{
  const co = [], eo = [];
  for (let t = 0; t < 2187; t++) {
    let x = t, s = 0; for (let i = 6; i >= 0; i--) { co[i] = x % 3; s += co[i]; x = (x / 3) | 0; } co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < 18; m++) { const M = MOVES[m]; let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + ((co[M.cp[i]] + M.co[i]) % 3); twistMv[t * 18 + m] = v; }
  }
  for (let f = 0; f < 2048; f++) {
    let p = 0; for (let i = 10; i >= 0; i--) { eo[i] = (f >> (10 - i)) & 1; p ^= eo[i]; } eo[11] = p;
    for (let m = 0; m < 18; m++) { const M = MOVES[m]; let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + (eo[M.ep[i]] ^ M.eo[i]); flipMv[f * 18 + m] = v; }
  }
  for (let s = 0; s < 495; s++) {
    const mk = MASK_OF_SLICE[s];
    for (let m = 0; m < 18; m++) { const M = MOVES[m]; let n = 0; for (let i = 0; i < 12; i++) if ((mk >> M.ep[i]) & 1) n |= 1 << i; sliceMv[s * 18 + m] = SLICE_OF_MASK[n]; }
  }
}
const P2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const P2OK = new Uint8Array(18); for (const m of P2) P2OK[m] = 1;
const cpMv = new Uint16Array(40320 * 10), udMv = new Uint16Array(40320 * 10), spMv = new Uint8Array(24 * 10);
for (let r = 0; r < 40320; r++) {
  const p = unrank(r, 8);
  for (let k = 0; k < 10; k++) { const M = MOVES[P2[k]]; cpMv[r * 10 + k] = rank(M.cp.map((j) => p[j])); udMv[r * 10 + k] = rank(M.ep.slice(0, 8).map((j) => p[j])); }
}
for (let r = 0; r < 24; r++) { const p = unrank(r, 4); for (let k = 0; k < 10; k++) spMv[r * 10 + k] = rank(MOVES[P2[k]].ep.slice(8).map((j) => p[j - 8])); }
function prune(tA, nA, tB, nB) { // phase-2 table over (b, a): b * nA + a, breadth first from 0
  const d = new Int8Array(nA * nB).fill(-1), q = new Int32Array(nA * nB); let h = 0, t = 0; d[0] = 0; q[t++] = 0;
  while (h < t) { const v = q[h++], a = v % nA, b = (v - a) / nA; for (let k = 0; k < 10; k++) { const w = tB[b * 10 + k] * nA + tA[a * 10 + k]; if (d[w] < 0) { d[w] = d[v] + 1; q[t++] = w; } } }
  return d;
}
const pCS = prune(spMv, 24, cpMv, 40320), pES = prune(spMv, 24, udMv, 40320);

// ---- the 16 symmetries that keep the UD axis, flip-slice classes and the phase-1 table
const SYM = [];
{
  const F2 = { cp: [5, 4, 7, 6, 1, 0, 3, 2], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [6, 5, 4, 7, 2, 1, 0, 3, 9, 8, 11, 10], eo: Array(12).fill(0) };
  const U4 = { cp: [3, 0, 1, 2, 7, 4, 5, 6], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 7, 4, 5, 6, 11, 8, 9, 10], eo: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1] };
  const LR2 = { cp: [1, 0, 3, 2, 5, 4, 7, 6], co: [3, 3, 3, 3, 3, 3, 3, 3], ep: [2, 1, 0, 3, 6, 5, 4, 7, 9, 8, 11, 10], eo: Array(12).fill(0) };
  let c = id(); for (let f = 0; f < 2; f++) { for (let u = 0; u < 4; u++) { for (let l = 0; l < 2; l++) { SYM.push(c); c = mul(c, LR2); } c = mul(c, U4); } c = mul(c, F2); }
}
const SINV = SYM.map((s) => SYM.findIndex((t) => eq(mul(s, t), id())));
const conj = (s, c) => mul(mul(SYM[s], c), SYM[SINV[s]]);
const TC = new Uint16Array(2187 * 16); // twist of S c S^-1
{
  const c = id();
  for (let t = 0; t < 2187; t++) {
    let x = t, s = 0; for (let i = 6; i >= 0; i--) { c.co[i] = x % 3; s += c.co[i]; x = (x / 3) | 0; } c.co[7] = (3 - (s % 3)) % 3;
    for (let k = 0; k < 16; k++) TC[t * 16 + k] = twistOf(conj(k, c));
  }
}
const CS = new Int32Array(495 * 2048).fill(-1); // raw slice*2048+flip -> class*16 + sym taking it to the class representative
const REP = [], STAB = [];
for (let raw = 0; raw < 495 * 2048; raw++) {
  if (CS[raw] >= 0) continue;
  const ci = REP.length, mk = MASK_OF_SLICE[(raw / 2048) | 0], c = id(); REP.push(raw);
  for (let i = 0, a = 8, b = 0; i < 12; i++) c.ep[i] = (mk >> i) & 1 ? a++ : b++;
  let f = raw & 2047, p = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = f & 1; p ^= f & 1; f >>= 1; } c.eo[11] = p;
  const st = [];
  for (let s = 0; s < 16; s++) {
    const d = conj(s, c), r2 = sliceOf(d) * 2048 + flipOf(d);
    if (r2 === raw && s) st.push(s);
    if (CS[r2] < 0) CS[r2] = ci * 16 + SINV[s];
  }
  STAB.push(st);
}
const NC = REP.length;
let P1 = new Uint8Array(NC * 2187).fill(MAXD + 1);
{
  const U = MAXD + 1, TT = new Uint16Array(18 * 16 * 2187);
  for (let m = 0; m < 18; m++) for (let s = 0; s < 16; s++) for (let t = 0; t < 2187; t++) TT[(m * 16 + s) * 2187 + t] = TC[twistMv[t * 18 + m] * 16 + s];
  const c0 = CS[S0 * 2048] >> 4; P1[c0 * 2187] = 0; for (const s of STAB[c0]) P1[c0 * 2187 + TC[s]] = 0;
  let mark = new Uint8Array(NC); mark[c0] = 1; const ts = new Int32Array(2187);
  for (let d = 0; d < MAXD; d++) {
    const nmark = new Uint8Array(NC);
    for (let c = 0; c < NC; c++) {
      if (!mark[c]) continue;
      let n = 0; const base = c * 2187;
      for (let t = 0; t < 2187; t++) if (P1[base + t] === d) ts[n++] = t;
      const sl = (REP[c] / 2048) | 0, f = REP[c] & 2047;
      for (let m = 0; m < 18; m++) {
        const x = CS[sliceMv[sl * 18 + m] * 2048 + flipMv[f * 18 + m]], b2 = (x >> 4) * 2187, tb = (m * 16 + (x & 15)) * 2187, st = STAB[x >> 4];
        let hit = 0;
        for (let i = 0; i < n; i++) {
          const t2 = TT[tb + ts[i]]; if (P1[b2 + t2] !== U) continue;
          P1[b2 + t2] = d + 1; hit = 1;
          for (const s of st) { const e = b2 + TC[t2 * 16 + s]; if (P1[e] === U) P1[e] = d + 1; }
        }
        if (hit) nmark[x >> 4] = 1;
      }
    }
    mark = nmark;
  }
}
// pack to depth mod 3, 2 bits an entry: a child's depth is its parent's -1, 0 or +1, told apart by the residue
const Q = new Uint8Array((NC * 2187 + 3) >> 2);
{ const R = new Uint8Array(16); for (let v = 0; v < 16; v++) R[v] = v % 3; const L = P1.length; for (let i = 0, j = 0; i < L; i += 4, j++) Q[j] = R[P1[i]] | (R[P1[i + 1]] << 2) | (R[P1[i + 2]] << 4) | (R[P1[i + 3]] << 6); }
P1 = null;
const hm = (t, f, s) => { const x = CS[s * 2048 + f], i = (x >> 4) * 2187 + TC[t * 16 + (x & 15)]; return (Q[i >> 2] >> ((i & 3) << 1)) & 3; };
const DEC = new Int8Array(40); for (let h = 0; h <= MAXD + 1; h++) for (let c = 0; c < 3; c++) { const b = h - 1; DEC[h * 3 + c] = b + ((c - ((b % 3) + 3) % 3 + 3) % 3); }
function h1(t, f, s) { // exact (capped) depth by walking down to the subgroup
  let n = 0;
  for (;;) {
    if (!t && !f && s === S0) return n;
    const want = (hm(t, f, s) + 2) % 3; let m = 0;
    for (; m < 18; m++) if (hm(twistMv[t * 18 + m], flipMv[f * 18 + m], sliceMv[s * 18 + m]) === want) break;
    if (m === 18) return n + MAXD + 1;
    t = twistMv[t * 18 + m]; f = flipMv[f * 18 + m]; s = sliceMv[s * 18 + m]; n++;
  }
}

// ---- three axes: the URF-diagonal rotation
const S3 = { cp: [0, 4, 5, 1, 3, 7, 6, 2], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], eo: [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1] };
const S3P = [id(), S3, mul(S3, S3)], S3I = S3P.map(inv);
const CM = S3P.map((S, k) => MOVES.map((M) => MOVES.findIndex((X) => eq(X, mul(mul(S3I[k], M), S))))); // move m seen from axis k
const BACK = CM.map((cm) => { const b = []; cm.forEach((j, m) => { b[j] = m; }); return b; });
log(`tables ${Date.now() - T0} ms`);

// ---- search
// the path cube as cubie arrays per axis (40 bytes each: cp co ep eo), for the inverse cube's bounds and phase-2 entry
const X = new Int8Array(41 * 40);
function setX(c) { for (let i = 0; i < 8; i++) { X[i] = c.cp[i]; X[8 + i] = c.co[i]; } for (let i = 0; i < 12; i++) { X[16 + i] = c.ep[i]; X[28 + i] = c.eo[i]; } }
function stepX(pos, m) { { const M = MOVES[m], o = pos * 40, n = o + 40, mc = M.cp, mo = M.co, me = M.ep, mf = M.eo;
  for (let i = 0; i < 8; i++) { const j = mc[i]; X[n + i] = X[o + j]; const v = X[o + 8 + j] + mo[i]; X[n + 8 + i] = v >= 3 ? v - 3 : v; }
  for (let i = 0; i < 12; i++) { const j = me[i]; X[n + 16 + i] = X[o + 16 + j]; X[n + 28 + i] = X[o + 28 + j] ^ mf[i]; } } }
let nodes = 0, limit = 0, best = 99, bestSeq = null, view = null;
const path = new Int8Array(40);
function p2(cp, ud, sp, depth, lf, pos) {
  if (depth === 0) { if (cp || ud || sp) return false; record(pos); return true; }
  for (let k = 0; k < 10; k++) {
    const m = P2[k], f = (m / 3) | 0;
    if (f === lf || f + 3 === lf) continue;
    nodes++;
    const a = cpMv[cp * 10 + k], b = udMv[ud * 10 + k], c = spMv[sp * 10 + k];
    if (pCS[a * 24 + c] >= depth || pES[b * 24 + c] >= depth) continue;
    path[pos] = m;
    if (p2(a, b, c, depth - 1, f, pos + 1)) return true;
  }
  return false;
}
function record(len) {
  const seq = []; for (let i = 0; i < len; i++) seq.push(BACK[view.k][path[i]]);
  bestSeq = view.inverse ? seq.reverse().map((m) => 3 * ((m / 3) | 0) + 2 - (m % 3)) : seq; best = len;
}
function p1(tw, fp, sl, hp, togo, lf, pos) {
  if (togo === 0) {
    if (tw || fp || sl !== S0 || (pos > 0 && P2OK[path[pos - 1]])) return false;
    const room = best - 1 - pos; if (room < 0) return false;
    const o = pos * 40, cp = rank(X.subarray(o, o + 8)), ud = rank(X.subarray(o + 16, o + 24)), sp = rank([X[o + 24] - 8, X[o + 25] - 8, X[o + 26] - 8, X[o + 27] - 8]), h = Math.max(pCS[cp * 24 + sp], pES[ud * 24 + sp]);
    for (let d = h; d <= room; d++) if (p2(cp, ud, sp, d, lf, pos)) break;
    return nodes > limit;
  }
  const t1 = togo - 1, q = pos + 1;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lf || f + 3 === lf) continue;
    nodes++;
    const ntw = twistMv[tw * 18 + m], nfp = flipMv[fp * 18 + m], nsl = sliceMv[sl * 18 + m];
    const h = DEC[hp * 3 + hm(ntw, nfp, nsl)]; if (h > t1 || q + h >= best) continue;
    stepX(pos, m);
    path[pos] = m;
    if (p1(ntw, nfp, nsl, h, t1, f, q)) return true;
  }
  return nodes > limit;
}
function coords(c) { return [twistOf(c), flipOf(c), sliceOf(c)]; }
function solve(cube, budget) {
  nodes = 0; best = 31; bestSeq = null;
  const views = [];
  for (let k = 0; k < 3; k++) {
    const c = mul(mul(S3I[k], cube), S3P[k]);
    for (const inverse of [false, true]) {
      const v = inverse ? inv(c) : c;
      const st = coords(v); st.push(h1(...st)); views.push({ cube: v, k, inverse, st });
    }
  }
  const lb = Math.max(...views.map((v) => v.st[3]));
  limit = budget;
  for (let d1 = 0; d1 < best && best > Math.max(14, lb) && nodes <= limit; d1++) {
    for (const v of views) {
      if (nodes > limit || best <= Math.max(14, lb)) break;
      if (v.st[3] > d1) continue;
      view = v; setX(v.cube); p1(...v.st, d1, -1, 0);
    }
  }
  if (!bestSeq) { limit = Infinity; view = views[0]; setX(view.cube); for (let d1 = 0; d1 <= 20 && !bestSeq; d1++) p1(...view.st, d1, -1, 0); }
  return bestSeq;
}

const ids = readdirSync(I).sort();
let left = BUDGET;
for (let n = 0; n < ids.length; n++) {
  const name = ids[n];
  let out = '';
  try {
    const cube = fromFacelets(readFileSync(join(I, name, 'cube.txt'), 'utf8').trim());
    if (cube) {
      const seq = solve(cube, Math.floor(left / (ids.length - n)));
      left = Math.max(0, left - nodes);
      let c = cube; for (const m of seq) c = mul(c, MOVES[m]);
      if (eq(c, id())) out = seq.map((m) => NAME[m]).join(' ');
      log(`${name} ${seq.length} moves, ${nodes} nodes, ${Date.now() - T0} ms`);
    }
  } catch (e) { log(String(e)); }
  mkdirSync(join(O, name), { recursive: true });
  writeFileSync(join(O, name, 'solution.txt'), out + '\n');
}
