// Deterministic Middle-G1 Shifted Two-Phase Rubik's Cube Solver
// - Exact D4h-reduced FlipSlice x Twist (pFST, exact 0..9 + >=10, 70.45 MB, branchless)
// - Exact D4h-reduced CornerPerm x Twist (pCorner, exact 0..11, 6.05 MB)
// - Huge D4h-reduced Phase-2 CornerPerm x UDEdgePerm (pCPEP, exact 0..9 + >=10, 55.8 MB, branchless)
// - Exact Phase-2 CornerPerm x Slice2 (66 KB) + UDEdgePerm x Slice2 (968 KB)
// - Middle-G1 Shifted Two-Phase (S = A * G * B) across all 6 views (3 axes x fwd/inv)
// - Zero-closure module-level hot loops + compact Int32-packed buckets + prime-strided traversal
// - Deterministic 4-Wave Adaptive Global Budget across all instances (100% node-count based)
// Pure TypeScript (Node 22 erasable syntax), zero dependencies, zero wall-clock reads.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const f = (face: string, n: number) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie { cp: Int8Array; co: Int8Array; ep: Int8Array; eo: Int8Array; }
const makeCube = (cp?: number[], co?: number[], ep?: number[], eo?: number[]): Cubie => ({
  cp: Int8Array.from(cp ?? [0, 1, 2, 3, 4, 5, 6, 7]),
  co: Int8Array.from(co ?? [0, 0, 0, 0, 0, 0, 0, 0]),
  ep: Int8Array.from(ep ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
  eo: Int8Array.from(eo ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
});

const BASIC: Cubie[] = [
  makeCube([3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCube([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCube([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
  makeCube([0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCube([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCube([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]),
];

const MOVE_CUBIE: Cubie[] = [];
for (let fi = 0; fi < 6; fi++) {
  let cur = makeCube();
  const tmp = makeCube();
  for (let p = 0; p < 3; p++) {
    for (let i = 0; i < 8; i++) { const x = BASIC[fi].cp[i]; tmp.cp[i] = cur.cp[x]; tmp.co[i] = (cur.co[x] + BASIC[fi].co[i]) % 3; }
    for (let i = 0; i < 12; i++) { const x = BASIC[fi].ep[i]; tmp.ep[i] = cur.ep[x]; tmp.eo[i] = (cur.eo[x] + BASIC[fi].eo[i]) & 1; }
    cur = makeCube(Array.from(tmp.cp), Array.from(tmp.co), Array.from(tmp.ep), Array.from(tmp.eo));
    MOVE_CUBIE.push(cur);
  }
}

const AXES3D: [number[], number[], number[]][] = [
  [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
  [[1, 0, 0], [0, 0, -1], [0, -1, 0]],
  [[0, 0, 1], [1, 0, 0], [0, -1, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
  [[-1, 0, 0], [0, 0, 1], [0, -1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, -1, 0]],
];
const FACE_POS: [number[], number[]][] = [];
const FACE_IDX = new Map<string, number>();
const k3 = (n: number[], p: number[]) => `${n[0]},${n[1]},${n[2]}|${p[0]},${p[1]},${p[2]}`;
for (let fi = 0; fi < 6; fi++) {
  const [n, r, d] = AXES3D[fi];
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      const idx = fi * 9 + (row + 1) * 3 + (col + 1);
      const p = [n[0] * 2 + r[0] * col + d[0] * row, n[1] * 2 + r[1] * col + d[1] * row, n[2] * 2 + r[2] * col + d[2] * row];
      FACE_POS[idx] = [n, p];
      FACE_IDX.set(k3(n, p), idx);
    }
  }
}

function buildGeomOp(fn: (v: number[]) => number[]) {
  const perm = new Int8Array(54);
  for (let i = 0; i < 54; i++) { const [n, p] = FACE_POS[i]; perm[i] = FACE_IDX.get(k3(fn(n), fn(p)))!; }
  const faceMap = new Int8Array(6);
  for (let fi = 0; fi < 6; fi++) faceMap[fi] = (perm[fi * 9 + 4] / 9) | 0;
  return { perm, faceMap };
}

const ROT120_OP = buildGeomOp((v) => [v[1], v[2], v[0]]);
const INV_FACE120 = Int8Array.from([2, 0, 1, 5, 3, 4]);

function rotateFacelets(s: string): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[ROT120_OP.perm[i]] = FACES[ROT120_OP.faceMap[FACES.indexOf(s[i])]];
  return out.join('');
}

function cornerMul(a: Cubie, b: Cubie, out: Cubie) {
  for (let i = 0; i < 8; i++) { const x = b.cp[i]; out.cp[i] = a.cp[x]; out.co[i] = (a.co[x] + b.co[i]) % 3; }
}
function edgeMul(a: Cubie, b: Cubie, out: Cubie) {
  for (let i = 0; i < 12; i++) { const x = b.ep[i]; out.ep[i] = a.ep[x]; out.eo[i] = (a.eo[x] + b.eo[i]) & 1; }
}
function cubeMul(a: Cubie, b: Cubie, out: Cubie) {
  const acp = a.cp, aco = a.co, bcp = b.cp, bco = b.co, ocp = out.cp, oco = out.co;
  for (let i = 0; i < 8; i++) { const x = bcp[i]; ocp[i] = acp[x]; const s = aco[x] + bco[i]; oco[i] = s >= 3 ? s - 3 : s; }
  const aep = a.ep, aeo = a.eo, bep = b.ep, beo = b.eo, oep = out.ep, oeo = out.eo;
  for (let i = 0; i < 12; i++) { const x = bep[i]; oep[i] = aep[x]; oeo[i] = aeo[x] ^ beo[i]; }
}
function invertCube(a: Cubie): Cubie {
  const r = makeCube();
  for (let i = 0; i < 8; i++) { const c = a.cp[i]; r.cp[c] = i; r.co[c] = (3 - a.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const e = a.ep[i]; r.ep[e] = i; r.eo[e] = a.eo[i]; }
  return r;
}

function fromFacelets(s: string): Cubie {
  const c = makeCube();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const c0 = s[CORNER_FACELET[i][ori]], c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    c.cp[i] = CORNER_COLOR.findIndex((cc) => cc[0] === c0 && cc[1] === c1 && cc[2] === c2);
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function verifyMoves(start: Cubie, moves: number[]): boolean {
  const a = makeCube(Array.from(start.cp), Array.from(start.co), Array.from(start.ep), Array.from(start.eo));
  const b = makeCube();
  let cur = a, nxt = b;
  for (let i = 0; i < moves.length; i++) { cubeMul(cur, MOVE_CUBIE[moves[i]], nxt); const t = cur; cur = nxt; nxt = t; }
  return isSolved(cur);
}

const Cnk = (n: number, k: number): number => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) s = (s * i) / j;
  return s;
};
const fact = (n: number): number => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotL = (a: Int8Array, l: number, r: number) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotR = (a: Int8Array, l: number, r: number) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

function permCoord(corners: boolean, start: number, end: number, fromEnd = false) {
  const maxOur = end - start, maxB = fact(maxOur + 1), maxAll = corners ? 7 : 11;
  const our = new Int8Array(maxOur + 1);
  return {
    set(c: Cubie, index: number) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB, a = (index / maxB) | 0;
      const perm = corners ? c.cp : c.ep;
      perm.fill(-1);
      for (let j = 1; j <= maxOur; j++) { let k = b % (j + 1); b = (b / (j + 1)) | 0; while (k-- > 0) rotR(our, 0, j); }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) { const v = Cnk(maxAll - j, x + 1); if (a >= v) { perm[j] = our[maxOur - x]; a -= v; x--; } }
      } else {
        for (let j = maxAll; j >= 0; j--) { const v = Cnk(j, x + 1); if (a >= v) { perm[j] = our[x]; a -= v; x--; } }
      }
    },
    get(c: Cubie): number {
      const perm = corners ? c.cp : c.ep;
      our.fill(-1);
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) if (start <= perm[j] && perm[j] <= end) { a += Cnk(maxAll - j, x + 1); our[maxOur - x] = perm[j]; x++; }
      } else {
        for (let j = 0; j <= maxAll; j++) if (start <= perm[j] && perm[j] <= end) { a += Cnk(j, x + 1); our[x] = perm[j]; x++; }
      }
      for (let j = maxOur; j >= 0; j--) { let k = 0; while (our[j] !== start + j) { rotL(our, 0, j); k++; } b = (j + 1) * b + k; }
      return a * maxB + b;
    },
  };
}

function encodePerm8(p: Int8Array): number {
  let idx = 0;
  for (let i = 0; i < 7; i++) {
    const pi = p[i];
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (p[j] < pi) c++;
    idx = idx * (8 - i) + c;
  }
  return idx;
}
const FACT8 = [5040, 720, 120, 24, 6, 2, 1, 1];
function decodePerm8(idx: number, out: Int8Array) {
  let avail = 0xFF;
  for (let i = 0; i < 8; i++) {
    const fv = FACT8[i];
    let q = (idx / fv) | 0;
    idx -= q * fv;
    let b = 0;
    for (let k = 0; k < 8; k++) {
      if ((avail >> k) & 1) { if (q === 0) { b = k; break; } q--; }
    }
    out[i] = b; avail &= ~(1 << b);
  }
}

const getTwist = (c: Cubie) => { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; };
const setTwist = (c: Cubie, t: number) => {
  let p = 0;
  for (let i = 6; i >= 0; i--) { const o = t % 3; t = (t / 3) | 0; c.co[i] = o; p += o; }
  c.co[7] = (3 - (p % 3)) % 3;
};
const getFlip = (c: Cubie) => { let v = 0; for (let i = 0; i < 11; i++) v = (v << 1) | c.eo[i]; return v; };
const setFlip = (c: Cubie, fl: number) => {
  let p = 0;
  for (let i = 10; i >= 0; i--) { const o = fl & 1; fl >>= 1; c.eo[i] = o; p ^= o; }
  c.eo[11] = p;
};
const permParity = (p: Int8Array, n: number) => {
  let s = 0;
  for (let i = n - 1; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (p[j] > p[i]) s++;
  return s & 1;
};

const COORD_URtoUL = permCoord(false, 0, 2);
const COORD_UBtoDF = permCoord(false, 3, 5);
const COORD_URtoDF = permCoord(false, 0, 5);
const COORD_FRtoBR = permCoord(false, 8, 11, true);

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_PERM8 = 40320;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_SYM_FS = 64430;
const N_SYM_CP = 2768;

const MOVES2 = Int8Array.from([0, 1, 2, 4, 7, 9, 10, 11, 13, 16]);
const NON_MOVES2 = Int8Array.from([3, 5, 6, 8, 12, 14, 15, 17]);
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
const M2_FACE = Int8Array.from(Array.from(MOVES2, (m) => (m / 3) | 0));
const M1_FACE = Int8Array.from({ length: 18 }, (_, m) => (m / 3) | 0);

const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out: number[] = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => {
  const out: number[] = [];
  for (let k = 0; k < 10; k++) {
    const face = M2_FACE[k];
    if (last === 6 || (face !== last && face !== last - 3)) out.push(k);
  }
  return Int8Array.from(out);
});

let tTwist: Int16Array, tFlip: Int16Array, tFRtoBR: Int16Array, tSlice1: Int16Array, tSlice2: Uint8Array;
let tCP: Uint16Array, tCP2: Uint16Array, tEP2: Uint16Array;
let tURtoUL: Int16Array, tUBtoDF: Int16Array, tMerge: Int16Array;
let urtoDFToEP: Uint16Array, perm8Parity: Uint8Array, slice2Parity: Uint8Array;
let maskToSlice: Int16Array;

let symInv: Uint8Array, twistConj: Int16Array, epConj: Uint16Array, slice2Conj: Uint8Array;
let fsRawToSym: Int32Array, cpRawToSym: Int32Array;
let pFST: Uint8Array, pCorner: Uint8Array, pCP_Slice: Uint8Array, pEP_Slice: Uint8Array, pCPEP: Uint8Array;
const P_FST_DEPTH = 9;
const P_CPEP_DEPTH = 9;
let tablesReady = false;

function buildMoveTable16(corners: boolean, size: number, setFn: (c: Cubie, i: number) => void, getFn: (c: Cubie) => number): Int16Array {
  const tab = new Int16Array(size * 18);
  const c = makeCube(), tmp = makeCube();
  for (let i = 0; i < size; i++) {
    setFn(c, i);
    const base = i * 18;
    for (let j = 0; j < 6; j++) {
      const b = BASIC[j];
      for (let k = 0; k < 3; k++) {
        if (corners) { cornerMul(c, b, tmp); c.cp.set(tmp.cp); c.co.set(tmp.co); }
        else { edgeMul(c, b, tmp); c.ep.set(tmp.ep); c.eo.set(tmp.eo); }
        tab[base + j * 3 + k] = getFn(c);
      }
      if (corners) { cornerMul(c, b, tmp); c.cp.set(tmp.cp); c.co.set(tmp.co); }
      else { edgeMul(c, b, tmp); c.ep.set(tmp.ep); c.eo.set(tmp.eo); }
    }
  }
  return tab;
}

function initAllTables() {
  if (tablesReady) return;
  tablesReady = true;

  tTwist = buildMoveTable16(true, N_TWIST, setTwist, getTwist);
  tFlip = buildMoveTable16(false, N_FLIP, setFlip, getFlip);
  tFRtoBR = buildMoveTable16(false, N_FRtoBR, COORD_FRtoBR.set, COORD_FRtoBR.get);
  tSlice1 = new Int16Array(N_SLICE1 * 18);
  for (let s = 0; s < N_SLICE1; s++) for (let m = 0; m < 18; m++) tSlice1[s * 18 + m] = (tFRtoBR[s * 24 * 18 + m] / 24) | 0;
  tSlice2 = new Uint8Array(N_SLICE2 * 10);
  for (let s = 0; s < N_SLICE2; s++) for (let k = 0; k < 10; k++) tSlice2[s * 10 + k] = tFRtoBR[s * 18 + MOVES2[k]];

  tURtoUL = buildMoveTable16(false, N_URtoUL, COORD_URtoUL.set, COORD_URtoUL.get);
  tUBtoDF = buildMoveTable16(false, N_UBtoDF, COORD_UBtoDF.set, COORD_UBtoDF.get);
  tMerge = new Int16Array(336 * 336);
  const a = makeCube(), b = makeCube();
  for (let x = 0; x < 336; x++) {
    COORD_URtoUL.set(a, x);
    for (let y = 0; y < 336; y++) {
      COORD_UBtoDF.set(b, y);
      let ok = true;
      for (let i = 0; i < 8; i++) if (a.ep[i] !== -1) { if (b.ep[i] !== -1) { ok = false; break; } b.ep[i] = a.ep[i]; }
      tMerge[x * 336 + y] = ok ? COORD_URtoDF.get(b) : -1;
    }
  }

  tCP = new Uint16Array(N_PERM8 * 18);
  tCP2 = new Uint16Array(N_PERM8 * 10);
  tEP2 = new Uint16Array(N_PERM8 * 10);
  perm8Parity = new Uint8Array(N_PERM8);
  urtoDFToEP = new Uint16Array(N_PERM8);
  slice2Parity = new Uint8Array(N_SLICE2);

  const basicCP = BASIC.map((c) => c.cp);
  const p8 = new Int8Array(8), np8 = new Int8Array(8);
  const epFull = makeCube();
  for (let i = 8; i < 12; i++) epFull.ep[i] = i;

  for (let idx = 0; idx < N_PERM8; idx++) {
    decodePerm8(idx, p8);
    const par = permParity(p8, 8);
    perm8Parity[idx] = par;
    for (let i = 0; i < 8; i++) epFull.ep[i] = p8[i];
    urtoDFToEP[(COORD_URtoDF.get(epFull) << 1) | par] = idx;

    const base18 = idx * 18;
    for (let j = 0; j < 6; j++) {
      const bcp = basicCP[j];
      np8.set(p8);
      for (let k = 0; k < 3; k++) {
        const t0 = np8[bcp[0]], t1 = np8[bcp[1]], t2 = np8[bcp[2]], t3 = np8[bcp[3]];
        const t4 = np8[bcp[4]], t5 = np8[bcp[5]], t6 = np8[bcp[6]], t7 = np8[bcp[7]];
        np8[0] = t0; np8[1] = t1; np8[2] = t2; np8[3] = t3;
        np8[4] = t4; np8[5] = t5; np8[6] = t6; np8[7] = t7;
        tCP[base18 + j * 3 + k] = encodePerm8(np8);
      }
    }
    const base10 = idx * 10;
    for (let k = 0; k < 10; k++) {
      tCP2[base10 + k] = tCP[base18 + MOVES2[k]];
      const bep = MOVE_CUBIE[MOVES2[k]].ep;
      for (let i = 0; i < 8; i++) np8[i] = p8[bep[i]];
      tEP2[base10 + k] = encodePerm8(np8);
    }
  }
  for (let s = 0; s < N_SLICE2; s++) {
    COORD_FRtoBR.set(epFull, s);
    slice2Parity[s] = permParity(Int8Array.from([epFull.ep[8] - 8, epFull.ep[9] - 8, epFull.ep[10] - 8, epFull.ep[11] - 8]), 4);
  }

  // 16 D4h Symmetries
  const apply3D = (s: number, v: number[]): number[] => {
    let [x, y, z] = v;
    if (s & 1) x = -x;
    const u4 = (s >> 1) & 3;
    for (let k = 0; k < u4; k++) { const nx = z, nz = -x; x = nx; z = nz; }
    if (s >> 3) { x = -x; y = -y; }
    return [x, y, z];
  };
  const ops = Array.from({ length: 16 }, (_, s) => buildGeomOp((v) => apply3D(s, v)));
  const permToS = new Map<string, number>();
  for (let s = 0; s < 16; s++) permToS.set(ops[s].perm.join(','), s);
  symInv = new Uint8Array(16);
  const tmpP = new Int8Array(54);
  for (let s1 = 0; s1 < 16; s1++) {
    for (let s2 = 0; s2 < 16; s2++) {
      for (let i = 0; i < 54; i++) tmpP[i] = ops[s1].perm[ops[s2].perm[i]];
      if (permToS.get(tmpP.join(',')) === 0) symInv[s1] = s2;
    }
  }

  const cPermMap = Array.from({ length: 16 }, () => new Int8Array(8));
  const ePermMap = Array.from({ length: 16 }, () => new Int8Array(12));
  const eFlipXor = Array.from({ length: 16 }, () => new Int8Array(12));
  for (let s = 0; s < 16; s++) {
    const op = ops[s];
    for (let i = 0; i < 8; i++) {
      const f0 = op.perm[CORNER_FACELET[i][0]];
      for (let j = 0; j < 8; j++) if (CORNER_FACELET[j][0] === f0) { cPermMap[s][i] = j; break; }
    }
    for (let i = 0; i < 12; i++) {
      const f0 = op.perm[EDGE_FACELET[i][0]], f1 = op.perm[EDGE_FACELET[i][1]];
      for (let j = 0; j < 12; j++) {
        if (EDGE_FACELET[j][0] === f0 && EDGE_FACELET[j][1] === f1) { ePermMap[s][i] = j; eFlipXor[s][i] = 0; break; }
        if (EDGE_FACELET[j][0] === f1 && EDGE_FACELET[j][1] === f0) { ePermMap[s][i] = j; eFlipXor[s][i] = 1; break; }
      }
    }
  }

  twistConj = new Int16Array(N_TWIST * 16);
  const cTmp = makeCube(), cOut = makeCube();
  for (let tw = 0; tw < N_TWIST; tw++) {
    setTwist(cTmp, tw);
    const base = tw << 4;
    for (let s = 0; s < 16; s++) {
      const pm = cPermMap[s], mir = s & 1;
      for (let i = 0; i < 8; i++) { const o = cTmp.co[i]; cOut.co[pm[i]] = mir ? (o === 0 ? 0 : 3 - o) : o; }
      twistConj[base | s] = getTwist(cOut);
    }
  }

  slice2Conj = new Uint8Array(N_SLICE2 * 16);
  for (let sl = 0; sl < N_SLICE2; sl++) {
    COORD_FRtoBR.set(cTmp, sl);
    for (let s = 0; s < 16; s++) {
      const pm = ePermMap[s];
      cOut.ep.fill(-1);
      for (let i = 8; i < 12; i++) cOut.ep[pm[i]] = pm[cTmp.ep[i]];
      slice2Conj[(sl << 4) | s] = COORD_FRtoBR.get(cOut);
    }
  }

  epConj = new Uint16Array(N_PERM8 * 16);
  const cpConj = new Uint16Array(N_PERM8 * 16);
  for (let idx = 0; idx < N_PERM8; idx++) {
    decodePerm8(idx, p8);
    const base = idx << 4;
    for (let s = 0; s < 16; s++) {
      const cpm = cPermMap[s], epm = ePermMap[s];
      for (let i = 0; i < 8; i++) np8[cpm[i]] = cpm[p8[i]];
      cpConj[base | s] = encodePerm8(np8);
      for (let i = 0; i < 8; i++) np8[epm[i]] = epm[p8[i]];
      epConj[base | s] = encodePerm8(np8);
    }
  }

  cpRawToSym = new Int32Array(N_PERM8).fill(-1);
  const cpSymToRaw = new Uint16Array(N_SYM_CP);
  const cpSelfSym = new Uint16Array(N_SYM_CP);
  let cpClsCount = 0;
  for (let raw = 0; raw < N_PERM8; raw++) {
    if (cpRawToSym[raw] !== -1) continue;
    const cls = cpClsCount++;
    cpSymToRaw[cls] = raw;
    let ss = 0;
    const base = raw << 4;
    for (let s = 0; s < 16; s++) {
      const cRaw = cpConj[base | s];
      if (cRaw === raw) ss |= (1 << s);
      if (cpRawToSym[cRaw] === -1) cpRawToSym[cRaw] = (cls << 4) | symInv[s];
    }
    cpSelfSym[cls] = ss;
  }

  const cpSymMove18 = new Int32Array(N_SYM_CP * 18);
  const cpSymMove10 = new Int32Array(N_SYM_CP * 10);
  for (let cls = 0; cls < N_SYM_CP; cls++) {
    const raw = cpSymToRaw[cls];
    const b18 = raw * 18, dst18 = cls * 18, dst10 = cls * 10;
    for (let m = 0; m < 18; m++) cpSymMove18[dst18 + m] = cpRawToSym[tCP[b18 + m]];
    for (let k = 0; k < 10; k++) cpSymMove10[dst10 + k] = cpSymMove18[dst18 + MOVES2[k]];
  }

  // Exact pCorner (6.05 MB)
  const nCornerStates = N_SYM_CP * N_TWIST;
  pCorner = new Uint8Array(nCornerStates).fill(255);
  {
    const q = new Int32Array(nCornerStates);
    pCorner[0] = 0; q[0] = 0;
    let head = 0, tail = 1;
    while (head < tail && tail < nCornerStates) {
      const idx = q[head++];
      const nd = pCorner[idx] + 1;
      const tw = idx % N_TWIST, cls = (idx / N_TWIST) | 0;
      const bCls = cls * 18, bTw = tw * 18;
      for (let m = 0; m < 18; m++) {
        const mv = cpSymMove18[bCls + m];
        const nCls = mv >> 4;
        const nTw = twistConj[(tTwist[bTw + m] << 4) | (mv & 15)];
        const nIdx = nCls * N_TWIST + nTw;
        if (pCorner[nIdx] === 255) {
          pCorner[nIdx] = nd; q[tail++] = nIdx;
          const ss = cpSelfSym[nCls];
          if (ss > 1) {
            const twBase = nTw << 4;
            for (let k = 1; k < 16; k++) if ((ss >> k) & 1) {
              const sIdx = nCls * N_TWIST + twistConj[twBase | k];
              if (pCorner[sIdx] === 255) { pCorner[sIdx] = nd; q[tail++] = sIdx; }
            }
          }
        }
      }
    }
  }

  // Exact pCP_Slice (66 KB) & pEP_Slice (967 KB)
  pCP_Slice = new Uint8Array(N_SYM_CP * N_SLICE2).fill(255);
  {
    const q = new Int32Array(N_SYM_CP * N_SLICE2);
    pCP_Slice[0] = 0; q[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const idx = q[head++];
      const nd = pCP_Slice[idx] + 1;
      const sl = idx % N_SLICE2, cls = (idx / N_SLICE2) | 0;
      const bCls = cls * 10, bSl = sl * 10;
      for (let k = 0; k < 10; k++) {
        const mv = cpSymMove10[bCls + k];
        const nCls = mv >> 4;
        const nSl = slice2Conj[(tSlice2[bSl + k] << 4) | (mv & 15)];
        const nIdx = nCls * N_SLICE2 + nSl;
        if (pCP_Slice[nIdx] === 255) {
          pCP_Slice[nIdx] = nd; q[tail++] = nIdx;
          const ss = cpSelfSym[nCls];
          if (ss > 1) {
            const slBase = nSl << 4;
            for (let j = 1; j < 16; j++) if ((ss >> j) & 1) {
              const sIdx = nCls * N_SLICE2 + slice2Conj[slBase | j];
              if (pCP_Slice[sIdx] === 255) { pCP_Slice[sIdx] = nd; q[tail++] = sIdx; }
            }
          }
        }
      }
    }
  }
  pEP_Slice = new Uint8Array(N_PERM8 * N_SLICE2).fill(255);
  {
    const q = new Int32Array(N_PERM8 * N_SLICE2);
    pEP_Slice[0] = 0; q[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const idx = q[head++];
      const nd = pEP_Slice[idx] + 1;
      const sl = idx % N_SLICE2, ep = (idx / N_SLICE2) | 0;
      const bEp = ep * 10, bSl = sl * 10;
      for (let k = 0; k < 10; k++) {
        const nIdx = tEP2[bEp + k] * N_SLICE2 + tSlice2[bSl + k];
        if (pEP_Slice[nIdx] === 255) { pEP_Slice[nIdx] = nd; q[tail++] = nIdx; }
      }
    }
  }

  // pCPEP (55.8 MB, exact 0..9 + >=10, branchless)
  const totalCPEP = N_SYM_CP * N_PERM8;
  pCPEP = new Uint8Array((totalCPEP + 1) >> 1).fill(0xFF);
  {
    const getC = (idx: number) => ((idx & 1) ? (pCPEP[idx >> 1] >> 4) : (pCPEP[idx >> 1] & 15));
    const setC = (idx: number, val: number) => {
      const bi = idx >> 1;
      if (idx & 1) pCPEP[bi] = (pCPEP[bi] & 0x0F) | (val << 4);
      else pCPEP[bi] = (pCPEP[bi] & 0xF0) | val;
    };
    const q = new Int32Array(160000);
    setC(0, 0); q[0] = 0;
    let head = 0, tail = 1, depthEnd = 1;
    for (let d = 0; d < 9; d++) {
      const nd = d + 1;
      const pushNext = nd < 9;
      while (head < depthEnd) {
        const idx = q[head++];
        const ep = idx % N_PERM8, cls = (idx / N_PERM8) | 0;
        const bCls = cls * 10, bEp = ep * 10;
        for (let k = 0; k < 10; k++) {
          const mv = cpSymMove10[bCls + k];
          const nCls = mv >> 4;
          const nEp = epConj[(tEP2[bEp + k] << 4) | (mv & 15)];
          const nIdx = nCls * N_PERM8 + nEp;
          if (getC(nIdx) === 15) {
            setC(nIdx, nd);
            if (pushNext) q[tail++] = nIdx;
            const ss = cpSelfSym[nCls];
            if (ss > 1) {
              const epBase = nEp << 4;
              for (let j = 1; j < 16; j++) if ((ss >> j) & 1) {
                const sIdx = nCls * N_PERM8 + epConj[epBase | j];
                if (getC(sIdx) === 15) { setC(sIdx, nd); if (pushNext) q[tail++] = sIdx; }
              }
            }
          }
        }
      }
      depthEnd = tail;
    }
    const ceil = P_CPEP_DEPTH + 1;
    const nB = pCPEP.length;
    for (let bi = 0; bi < nB; bi++) {
      let v = pCPEP[bi];
      if ((v & 15) === 15) v = (v & 0xF0) | ceil;
      if ((v >> 4) === 15) v = (v & 0x0F) | (ceil << 4);
      pCPEP[bi] = v;
    }
  }

  // Exact FlipSliceSym x Twist (pFST, exact 0..9 + >=10, 70.45 MB, branchless)
  const sliceMask = new Int16Array(N_SLICE1);
  maskToSlice = new Int16Array(4096).fill(-1);
  for (let sl = 0; sl < N_SLICE1; sl++) {
    COORD_FRtoBR.set(cTmp, sl * 24);
    let m = 0;
    for (let i = 0; i < 12; i++) if (cTmp.ep[i] >= 8) m |= (1 << i);
    sliceMask[sl] = m; maskToSlice[m] = sl;
  }
  const sliceConj = new Int16Array(N_SLICE1 * 16);
  for (let sl = 0; sl < N_SLICE1; sl++) {
    const m = sliceMask[sl];
    for (let s = 0; s < 16; s++) {
      const pm = ePermMap[s];
      let nm = 0;
      for (let i = 0; i < 12; i++) if ((m >> i) & 1) nm |= (1 << pm[i]);
      sliceConj[(sl << 4) | s] = maskToSlice[nm];
    }
  }
  const pieceEBit = new Uint8Array(16);
  for (let s = 0; s < 16; s++) pieceEBit[s] = eFlipXor[s][8];

  const permFlip = Array.from({ length: 16 }, (_, s) => {
    const arr = new Int16Array(N_FLIP);
    const pm = ePermMap[s];
    const db = new Int8Array(12);
    for (let i = 0; i < 12; i++) db[i] = pm[i] < 11 ? (10 - pm[i]) : -1;
    for (let fl = 0; fl < N_FLIP; fl++) {
      let eo11 = 0, tv = fl;
      while (tv) { eo11 ^= tv & 1; tv >>= 1; }
      let nfl = 0;
      for (let i = 0; i < 11; i++) if ((fl >> (10 - i)) & 1) { const bi = db[i]; if (bi >= 0) nfl |= (1 << bi); }
      if (eo11) { const bi = db[11]; if (bi >= 0) nfl |= (1 << bi); }
      arr[fl] = nfl;
    }
    return arr;
  });
  const slXorFlip = new Int16Array(N_SLICE1);
  for (let sl = 0; sl < N_SLICE1; sl++) {
    const diff = sliceMask[sl] ^ 0xF00;
    let f11 = 0;
    for (let i = 0; i < 11; i++) if ((diff >> i) & 1) f11 |= (1 << (10 - i));
    slXorFlip[sl] = f11;
  }

  const totalFS = N_FLIP * N_SLICE1;
  fsRawToSym = new Int32Array(totalFS).fill(-1);
  const symToRaw = new Int32Array(N_SYM_FS);
  const selfSym = new Uint16Array(N_SYM_FS);
  let clsCount = 0;
  for (let raw = 0; raw < totalFS; raw++) {
    if (fsRawToSym[raw] !== -1) continue;
    const fl = (raw / N_SLICE1) | 0, sl = raw % N_SLICE1;
    const cls = clsCount++;
    symToRaw[cls] = raw;
    let ss = 0;
    for (let s = 0; s < 16; s++) {
      const nsl = sliceConj[(sl << 4) | s];
      const nfl = permFlip[s][pieceEBit[s] ? (fl ^ slXorFlip[sl]) : fl];
      const cRaw = nfl * N_SLICE1 + nsl;
      if (cRaw === raw) ss |= (1 << s);
      if (fsRawToSym[cRaw] === -1) fsRawToSym[cRaw] = (cls << 4) | symInv[s];
    }
    selfSym[cls] = ss;
  }

  const fsSymMove = new Int32Array(N_SYM_FS * 18);
  for (let cls = 0; cls < N_SYM_FS; cls++) {
    const raw = symToRaw[cls];
    const fl = (raw / N_SLICE1) | 0, sl = raw % N_SLICE1;
    const base = cls * 18, bFl = fl * 18, bSl = sl * 18;
    for (let m = 0; m < 18; m++) fsSymMove[base + m] = fsRawToSym[tFlip[bFl + m] * N_SLICE1 + tSlice1[bSl + m]];
  }

  const totalStates = N_SYM_FS * N_TWIST;
  pFST = new Uint8Array((totalStates + 1) >> 1).fill(0xFF);
  const getP = (idx: number) => ((idx & 1) ? (pFST[idx >> 1] >> 4) : (pFST[idx >> 1] & 15));
  const setP = (idx: number, val: number) => {
    const bi = idx >> 1;
    if (idx & 1) pFST[bi] = (pFST[bi] & 0x0F) | (val << 4);
    else pFST[bi] = (pFST[bi] & 0xF0) | val;
  };

  {
    const q = new Int32Array(1200000);
    setP(0, 0); q[0] = 0;
    let head = 0, tail = 1, depthEnd = 1;
    for (let d = 0; d < 8; d++) {
      const nd = d + 1;
      const pushNext = nd < 8;
      while (head < depthEnd) {
        const idx = q[head++];
        const tw = idx % N_TWIST, cls = (idx / N_TWIST) | 0;
        const bCls = cls * 18, bTw = tw * 18;
        for (let m = 0; m < 18; m++) {
          const mv = fsSymMove[bCls + m];
          const nCls = mv >> 4;
          const nTw = twistConj[(tTwist[bTw + m] << 4) | (mv & 15)];
          const nIdx = nCls * N_TWIST + nTw;
          if (getP(nIdx) === 15) {
            setP(nIdx, nd);
            if (pushNext) q[tail++] = nIdx;
            const ss = selfSym[nCls];
            if (ss > 1) {
              const twBase = nTw << 4;
              for (let k = 1; k < 16; k++) if ((ss >> k) & 1) {
                const sIdx = nCls * N_TWIST + twistConj[twBase | k];
                if (getP(sIdx) === 15) { setP(sIdx, nd); if (pushNext) q[tail++] = sIdx; }
              }
            }
          }
        }
      }
      depthEnd = tail;
    }
  }
  for (let cls = 0; cls < N_SYM_FS; cls++) {
    const baseIdx = cls * N_TWIST, bCls = cls * 18;
    for (let tw = 0; tw < N_TWIST; tw++) {
      const idx = baseIdx + tw;
      const val = (idx & 1) ? (pFST[idx >> 1] >> 4) : (pFST[idx >> 1] & 15);
      if (val !== 8) continue;
      const bTw = tw * 18;
      for (let m = 0; m < 18; m++) {
        const mv = fsSymMove[bCls + m];
        const nCls = mv >> 4;
        const nTw = twistConj[(tTwist[bTw + m] << 4) | (mv & 15)];
        const nIdx = nCls * N_TWIST + nTw;
        const cur = (nIdx & 1) ? (pFST[nIdx >> 1] >> 4) : (pFST[nIdx >> 1] & 15);
        if (cur === 15) {
          setP(nIdx, 9);
          const ss = selfSym[nCls];
          if (ss > 1) {
            const twBase = nTw << 4;
            for (let k = 1; k < 16; k++) if ((ss >> k) & 1) {
              const sIdx = nCls * N_TWIST + twistConj[twBase | k];
              if (getP(sIdx) === 15) setP(sIdx, 9);
            }
          }
        }
      }
    }
  }
  const ceil = P_FST_DEPTH + 1;
  const nB = pFST.length;
  for (let bi = 0; bi < nB; bi++) {
    let v = pFST[bi];
    if ((v & 15) === 15) v = (v & 0xF0) | ceil;
    if ((v >> 4) === 15) v = (v & 0x0F) | (ceil << 4);
    pFST[bi] = v;
  }
}

function hFST(fl: number, tw: number, sl: number): number {
  const packed = fsRawToSym[fl * N_SLICE1 + sl];
  const idx = (packed >> 4) * N_TWIST + twistConj[(tw << 4) | (packed & 15)];
  return (idx & 1) ? (pFST[idx >> 1] >> 4) : (pFST[idx >> 1] & 15);
}

function hCorner(cp: number, tw: number): number {
  const packed = cpRawToSym[cp];
  return pCorner[(packed >> 4) * N_TWIST + twistConj[(tw << 4) | (packed & 15)]];
}

function simplifyMoves(moves: number[]): number[] {
  const out = moves.slice();
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < out.length - 1; i++) {
      const f1 = (out[i] / 3) | 0, f2 = (out[i + 1] / 3) | 0;
      if (f1 === f2) {
        const p = ((out[i] % 3) + 1 + (out[i + 1] % 3) + 1) % 4;
        if (p === 0) out.splice(i, 2);
        else out.splice(i, 2, f1 * 3 + p - 1);
        changed = true;
        break;
      }
      if (f1 > f2 && f1 - f2 === 3) {
        const tmp = out[i]; out[i] = out[i + 1]; out[i + 1] = tmp;
        changed = true;
        break;
      }
    }
  }
  return out;
}

function unmapMoves(moves: number[], axis: number, inv: boolean): number[] {
  const out = moves.slice();
  if (inv) {
    out.reverse();
    for (let i = 0; i < out.length; i++) out[i] = ((out[i] / 3) | 0) * 3 + (2 - (out[i] % 3));
  }
  for (let a = 0; a < axis; a++) {
    for (let i = 0; i < out.length; i++) out[i] = INV_FACE120[(out[i] / 3) | 0] * 3 + (out[i] % 3);
  }
  return simplifyMoves(out);
}

class Int32Bucket {
  data: Int32Array;
  len = 0;
  constructor(cap = 64) { this.data = new Int32Array(cap); }
  push(v: number) {
    if (this.len === this.data.length) {
      const n = new Int32Array(this.data.length * 2);
      n.set(this.data);
      this.data = n;
    }
    this.data[this.len++] = v;
  }
}

function packCand(vi: number, dB: number, b0Idx: number, b1: number, b2: number, b3: number, b4: number): number {
  return vi | (dB << 3) | (b0Idx << 6) | (b1 << 9) | (b2 << 14) | (b3 << 19) | (b4 << 24);
}

// --- Zero-Allocation Module-Level Search Engine ---
const gPath = new Int8Array(40);
const gCpStack = new Uint16Array(32);
const gFrStack = new Int16Array(32);
const gU1Stack = new Int16Array(32);
const gU2Stack = new Int16Array(32);
const gCandBMoves = new Int8Array(6);
const gDecA = makeCube(), gDecB = makeCube(), gDecC = makeCube();

let gBest: number[] | null = null;
let gBestLen = 28;
let gOptLB = 0;
let gSpent = 0;
let gBudget = 0;
let gStop = false;
let gCurDB = 0;
let gCurTotalP1 = 0;
let gCurAxis = 0;
let gCurInv = false;
let gCurCPrime: Cubie = gDecC;
let gCpValid = 0;
let gFrValid = 0;
let gEdgeValid = -1;
let gStopOnLen = 0;

function gPhase2(depth: number, togo: number, cp: number, ep: number, sl: number, last: number): boolean {
  if (++gSpent > gBudget) { gStop = true; return false; }
  const pk = cpRawToSym[cp];
  const cls = pk >> 4, sInv = pk & 15;
  if (pCP_Slice[cls * N_SLICE2 + slice2Conj[(sl << 4) | sInv]] > togo) return false;
  if (pEP_Slice[ep * N_SLICE2 + sl] > togo) return false;
  if (togo <= P_CPEP_DEPTH) {
    const idx = cls * N_PERM8 + epConj[(ep << 4) | sInv];
    if (((idx & 1) ? (pCPEP[idx >> 1] >> 4) : (pCPEP[idx >> 1] & 15)) > togo) return false;
  }
  if (togo === 0) return cp === 0 && ep === 0 && sl === 0;
  const next = NEXT2[last];
  const bC = cp * 10, bE = ep * 10, bS = sl * 10;
  for (let k = 0; k < next.length; k++) {
    const m2 = next[k];
    gPath[depth] = MOVES2[m2];
    if (gPhase2(depth + 1, togo - 1, tCP2[bC + m2], tEP2[bE + m2], tSlice2[bS + m2], M2_FACE[m2])) return true;
    if (gStop) return false;
  }
  return false;
}

function gPhase2First(depth: number, togo: number, cp: number, ep: number, sl: number, lastFace: number): boolean {
  if (togo === 0) return cp === 0 && ep === 0 && sl === 0;
  const bC = cp * 10, bE = ep * 10, bS = sl * 10;
  for (let m2 = 0; m2 < 10; m2++) {
    const face = M2_FACE[m2];
    if (face === lastFace) continue;
    gPath[depth] = MOVES2[m2];
    if (gPhase2(depth + 1, togo - 1, tCP2[bC + m2], tEP2[bE + m2], tSlice2[bS + m2], face)) return true;
    if (gStop) return false;
  }
  return false;
}

function gStartPhase2(depth1: number) {
  const maxD2 = gBestLen - 1 - depth1 - gCurDB;
  if (maxD2 < 0) return;

  let cp = gCpStack[gCpValid];
  for (let i = gCpValid; i < depth1; i++) { cp = tCP[cp * 18 + gPath[i]]; gCpStack[i + 1] = cp; }
  gCpValid = depth1;

  let fr = gFrStack[gFrValid];
  for (let i = gFrValid; i < depth1; i++) { fr = tFRtoBR[fr * 18 + gPath[i]]; gFrStack[i + 1] = fr; }
  gFrValid = depth1;

  const pk = cpRawToSym[cp];
  const cls = pk >> 4, sInv = pk & 15;
  const dCS = pCP_Slice[cls * N_SLICE2 + slice2Conj[(fr << 4) | sInv]];
  if (dCS > maxD2) return;

  if (gEdgeValid < 0) {
    gU1Stack[0] = COORD_URtoUL.get(gCurCPrime);
    gU2Stack[0] = COORD_UBtoDF.get(gCurCPrime);
    gEdgeValid = 0;
  }
  let u1 = gU1Stack[gEdgeValid], u2 = gU2Stack[gEdgeValid];
  for (let i = gEdgeValid; i < depth1; i++) {
    const m = gPath[i];
    u1 = tURtoUL[u1 * 18 + m]; u2 = tUBtoDF[u2 * 18 + m];
    gU1Stack[i + 1] = u1; gU2Stack[i + 1] = u2;
  }
  gEdgeValid = depth1;

  const u6 = tMerge[u1 * 336 + u2];
  const ep = urtoDFToEP[(u6 << 1) | (perm8Parity[cp] ^ slice2Parity[fr])];
  const dES = pEP_Slice[ep * N_SLICE2 + fr];
  if (dES > maxD2) return;

  const cIdx = cls * N_PERM8 + epConj[(ep << 4) | sInv];
  const dCE = (cIdx & 1) ? (pCPEP[cIdx >> 1] >> 4) : (pCPEP[cIdx >> 1] & 15);
  if (dCE > maxD2) return;

  const d2min = Math.max(dCS, dES, dCE);
  const lastFace = depth1 === 0 ? 6 : (gPath[depth1 - 1] / 3) | 0;
  for (let d2 = d2min; d2 <= maxD2; d2++) {
    if (gPhase2First(depth1, d2, cp, ep, fr, lastFace)) {
      const full = Array.from(gPath.subarray(0, depth1 + d2));
      for (let j = 0; j < gCurDB; j++) full.push(gCandBMoves[j]);
      const unmapped = unmapMoves(full, gCurAxis, gCurInv);
      if (unmapped.length < gBestLen) {
        gBest = unmapped;
        gBestLen = unmapped.length;
        if (gBestLen <= gStopOnLen || gBestLen <= gOptLB) gStop = true;
      }
      return;
    }
    if (gStop) return;
  }
}

function gPhase1(depth: number, togo: number, last: number, fl: number, tw: number, sl: number) {
  if (++gSpent > gBudget) { gStop = true; return; }
  const pk = fsRawToSym[fl * N_SLICE1 + sl];
  const idx = (pk >> 4) * N_TWIST + twistConj[(tw << 4) | (pk & 15)];
  const h = (pFST[idx >> 1] >> ((idx & 1) << 2)) & 15;
  if (h > togo) return;

  const remMax = gBestLen - 1 - gCurDB - depth;
  if (remMax <= 9) {
    let cp = gCpStack[gCpValid];
    for (let i = gCpValid; i < depth; i++) { cp = tCP[cp * 18 + gPath[i]]; gCpStack[i + 1] = cp; }
    gCpValid = depth;
    if (hCorner(cp, tw) > remMax) return;
  }

  if (togo === 0) {
    if (h === 0 && (depth === 0 || !IN_MOVES2[gPath[depth - 1]])) gStartPhase2(depth);
    return;
  }

  const next = NEXT1[last];
  const nLen = next.length;
  const bFl = fl * 18, bTw = tw * 18, bSl = sl * 18;
  const nextDepth = depth + 1;
  if (togo === 1) {
    if (h === 0) return;
    for (let k = 0; k < nLen; k++) {
      const m = next[k];
      if (IN_MOVES2[m]) continue;
      if (tFlip[bFl + m] === 0 && tTwist[bTw + m] === 0 && tSlice1[bSl + m] === 0) {
        gPath[depth] = m;
        if (gCpValid > depth) gCpValid = depth;
        if (gFrValid > depth) gFrValid = depth;
        if (gEdgeValid > depth) gEdgeValid = depth;
        gStartPhase2(nextDepth);
        if (gStop || nextDepth + gCurDB >= gBestLen) return;
      }
    }
    return;
  }

  const nextTogo = togo - 1;
  for (let k = 0; k < nLen; k++) {
    const m = next[k];
    gPath[depth] = m;
    if (gCpValid > depth) gCpValid = depth;
    if (gFrValid > depth) gFrValid = depth;
    if (gEdgeValid > depth) gEdgeValid = depth;
    gPhase1(nextDepth, nextTogo, M1_FACE[m], tFlip[bFl + m], tTwist[bTw + m], tSlice1[bSl + m]);
    if (gStop || gCurTotalP1 >= gBestLen) return;
  }
}

const VIEW_AXIS = [0, 1, 2, 0, 1, 2];
const VIEW_INV = [false, false, false, true, true, true];

function runPackedCandidate(packed: number, totalP1: number, viewCubes: Cubie[]) {
  const vi = packed & 7;
  const dB = (packed >> 3) & 7;
  const dA = totalP1 - dB;
  if (totalP1 >= gBestLen || dA < 0) return;

  let cPrime: Cubie;
  if (dB === 0) {
    cPrime = viewCubes[vi];
  } else {
    const m0 = NON_MOVES2[(packed >> 6) & 7];
    gCandBMoves[0] = m0;
    const mc0 = MOVE_CUBIE[m0];
    gDecA.cp.set(mc0.cp); gDecA.co.set(mc0.co); gDecA.ep.set(mc0.ep); gDecA.eo.set(mc0.eo);
    let cur = gDecA, nxt = gDecB;
    if (dB > 1) { const m1 = (packed >> 9) & 31; gCandBMoves[1] = m1; cubeMul(cur, MOVE_CUBIE[m1], nxt); const t = cur; cur = nxt; nxt = t; }
    if (dB > 2) { const m2 = (packed >> 14) & 31; gCandBMoves[2] = m2; cubeMul(cur, MOVE_CUBIE[m2], nxt); const t = cur; cur = nxt; nxt = t; }
    if (dB > 3) { const m3 = (packed >> 19) & 31; gCandBMoves[3] = m3; cubeMul(cur, MOVE_CUBIE[m3], nxt); const t = cur; cur = nxt; nxt = t; }
    if (dB > 4) { const m4 = (packed >> 24) & 31; gCandBMoves[4] = m4; cubeMul(cur, MOVE_CUBIE[m4], nxt); const t = cur; cur = nxt; nxt = t; }
    cubeMul(cur, viewCubes[vi], gDecC);
    cPrime = gDecC;
  }

  const fr0 = COORD_FRtoBR.get(cPrime);
  const fl0 = getFlip(cPrime), tw0 = getTwist(cPrime), sl0 = (fr0 / 24) | 0;
  const cp0 = encodePerm8(cPrime.cp);

  if (hCorner(cp0, tw0) > gBestLen - 1 - dB) return;

  gCurDB = dB;
  gCurTotalP1 = totalP1;
  gCurAxis = VIEW_AXIS[vi];
  gCurInv = VIEW_INV[vi];
  gCurCPrime = cPrime;
  gCpStack[0] = cp0;
  gFrStack[0] = fr0;
  gCpValid = 0; gFrValid = 0; gEdgeValid = -1;

  gPhase1(0, dA, 6, fl0, tw0, sl0);
}

interface CubeTask {
  id: string;
  viewCubes: Cubie[];
  vH: number[];
  optLB: number;
  best: number[];
  bestLen: number;
  nodes: number;
  buckets5: Int32Bucket[][] | null;
  doneSet: Set<number>;
  sliceOff: Map<number, number>;
  db0Done: boolean;
}

function prepCube(id: string, facelets: string): CubeTask {
  const s0 = facelets, s1 = rotateFacelets(s0), s2 = rotateFacelets(s1);
  const c0 = fromFacelets(s0);
  if (isSolved(c0)) {
    return { id, viewCubes: [c0], vH: [0], optLB: 0, best: [], bestLen: 0, nodes: 0, buckets5: null, doneSet: new Set(), sliceOff: new Map(), db0Done: true };
  }
  const c1 = fromFacelets(s1), c2 = fromFacelets(s2);
  const viewCubes = [c0, c1, c2, invertCube(c0), invertCube(c1), invertCube(c2)];
  const vH = viewCubes.map((vc) => hFST(getFlip(vc), getTwist(vc), (COORD_FRtoBR.get(vc) / 24) | 0));
  const rootCorner = hCorner(encodePerm8(c0.cp), getTwist(c0));
  const optLB = Math.max(rootCorner, ...vH);
  return { id, viewCubes, vH, optLB, best: [], bestLen: 28, nodes: 0, buckets5: null, doneSet: new Set(), sliceOff: new Map(), db0Done: false };
}

function buildBuckets(task: CubeTask, maxDB: number, maxCandMinP1: number): Int32Bucket[][] {
  const buckets: Int32Bucket[][] = Array.from({ length: maxCandMinP1 + 1 }, (_, mp) =>
    Array.from({ length: maxDB + 1 }, (__, dB) => {
      if (mp === 14 && dB === 5) return new Int32Bucket(655360);
      if (mp === 14 && dB === 4) return new Int32Bucket(73728);
      if (mp === 13 && dB === 5) return new Int32Bucket(131072);
      if (mp === 13 && dB === 4) return new Int32Bucket(65536);
      return new Int32Bucket(64);
    })
  );
  const bCubes: Cubie[] = Array.from({ length: maxDB + 1 }, () => makeCube());
  const bPath = new Int8Array(6);

  for (let vi = 0; vi < 6; vi++) {
    if (task.vH[vi] <= maxCandMinP1) buckets[task.vH[vi]][0].push(packCand(vi, 0, 0, 0, 0, 0, 0));
  }

  const vcpArr = task.viewCubes.map((vc) => vc.cp);
  const vcoArr = task.viewCubes.map((vc) => vc.co);
  const vepArr = task.viewCubes.map((vc) => vc.ep);
  const veoArr = task.viewCubes.map((vc) => vc.eo);

  let curB0Idx = 0;
  const dfsB = (depth: number, lastFace: number) => {
    const mB = bCubes[depth];
    const bco = mB.co, bep = mB.ep, beo = mB.eo;
    const maxH = maxCandMinP1 - depth;

    for (let vi = 0; vi < 6; vi++) {
      const vcp = vcpArr[vi], vco = vcoArr[vi], vep = vepArr[vi], veo = veoArr[vi];
      let tw = 0;
      for (let i = 0; i < 7; i++) { let o = bco[vcp[i]] + vco[i]; if (o >= 3) o -= 3; tw = tw * 3 + o; }
      let fl = 0;
      for (let i = 0; i < 11; i++) fl = (fl << 1) | (beo[vep[i]] ^ veo[i]);
      let mask = 0;
      for (let i = 0; i < 12; i++) if (bep[vep[i]] >= 8) mask |= (1 << i);
      const sl = maskToSlice[mask];

      const h0 = hFST(fl, tw, sl);
      if (h0 <= maxH) {
        buckets[depth + h0][depth].push(packCand(
          vi, depth, curB0Idx,
          depth > 1 ? bPath[1] : 0,
          depth > 2 ? bPath[2] : 0,
          depth > 3 ? bPath[3] : 0,
          depth > 4 ? bPath[4] : 0
        ));
      }
    }

    if (depth >= maxDB) return;
    const next = NEXT1[lastFace];
    const dst = bCubes[depth + 1];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      bPath[depth] = m;
      cubeMul(mB, MOVE_CUBIE[m], dst);
      dfsB(depth + 1, (m / 3) | 0);
    }
  };

  if (maxDB >= 1) {
    for (let k = 0; k < NON_MOVES2.length; k++) {
      curB0Idx = k;
      const m = NON_MOVES2[k];
      bPath[0] = m;
      const mc = MOVE_CUBIE[m];
      bCubes[1].cp.set(mc.cp); bCubes[1].co.set(mc.co);
      bCubes[1].ep.set(mc.ep); bCubes[1].eo.set(mc.eo);
      dfsB(1, (m / 3) | 0);
    }
  }
  return buckets;
}

const BUCKET_STRIDE = 67;
function runSlices(
  task: CubeTask,
  buckets: Int32Bucket[][],
  slices: [number, number, number, number?][],
  budget: number,
  stopOnLen: number
) {
  if (task.bestLen <= task.optLB || task.bestLen <= stopOnLen || budget <= 0) return;
  gBest = task.bestLen < 28 ? task.best : null;
  gBestLen = task.bestLen;
  gOptLB = task.optLB;
  gSpent = 0;
  gBudget = budget;
  gStop = false;
  gStopOnLen = stopOnLen;

  for (let s = 0; s < slices.length && !gStop; s++) {
    const [totalP1, slack, dB, maxOffArg] = slices[s];
    if (totalP1 >= gBestLen) continue;
    const minP1 = totalP1 - slack;
    if (minP1 < 0 || minP1 >= buckets.length || dB >= buckets[minP1].length) continue;
    const key = (totalP1 << 8) | (slack << 4) | dB;
    if (task.doneSet.has(key)) continue;
    const bkt = buckets[minP1][dB];
    const len = bkt.len;
    if (len === 0) { task.doneSet.add(key); continue; }
    const arr = bkt.data;
    if (len <= 256) {
      for (let i = 0; i < len && !gStop; i++) runPackedCandidate(arr[i], totalP1, task.viewCubes);
      if (!gStop) task.doneSet.add(key);
    } else {
      const startOff = task.sliceOff.get(key) ?? 0;
      const endOff = maxOffArg !== undefined ? Math.min(BUCKET_STRIDE, maxOffArg) : BUCKET_STRIDE;
      if (startOff >= endOff) continue;
      for (let off = startOff; off < endOff && !gStop; off++) {
        for (let i = off; i < len && !gStop; i += BUCKET_STRIDE) {
          runPackedCandidate(arr[i], totalP1, task.viewCubes);
        }
        if (!gStop) task.sliceOff.set(key, off + 1);
      }
      if (!gStop && endOff >= BUCKET_STRIDE) task.doneSet.add(key);
    }
  }

  if (gBest) { task.best = gBest; task.bestLen = gBestLen; }
  task.nodes += gSpent;
}

function searchDB0Deep(task: CubeTask, budget: number, stopOnLen: number) {
  if (task.bestLen <= task.optLB || task.bestLen <= stopOnLen || budget <= 0 || task.db0Done) return;
  gBest = task.bestLen < 28 ? task.best : null;
  gBestLen = task.bestLen;
  gOptLB = task.optLB;
  gStopOnLen = stopOnLen;

  const perView = Math.floor(budget / 6);
  const vSpent = new Int32Array(6);
  const vDone = new Uint8Array(6);
  let totalSpent = 0;

  for (let d1 = 12; d1 <= 14 && d1 < gBestLen && gBestLen > stopOnLen && gBestLen > gOptLB; d1++) {
    let any = false;
    for (let vi = 0; vi < 6; vi++) {
      if (vDone[vi] || d1 < task.vH[vi] || d1 >= gBestLen || gBestLen <= stopOnLen || gBestLen <= gOptLB) continue;
      any = true;
      gSpent = vSpent[vi];
      gBudget = perView;
      gStop = false;
      runPackedCandidate(packCand(vi, 0, 0, 0, 0, 0, 0), d1, task.viewCubes);
      totalSpent += gSpent - vSpent[vi];
      vSpent[vi] = gSpent;
      if (gSpent >= perView) vDone[vi] = 1;
    }
    if (!any) break;
  }
  task.db0Done = true;
  if (gBest) { task.best = gBest; task.bestLen = gBestLen; }
  task.nodes += totalSpent;
}

function makePass1Slices(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let p1 = 0; p1 <= 12; p1++) {
    for (let sl = 0; sl <= Math.min(p1, 4); sl++) {
      for (let dB = 4; dB >= 0; dB--) out.push([p1, sl, dB]);
    }
  }
  return out;
}

function makeWave1Slices(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let p1 = 0; p1 <= 12; p1++) {
    for (let sl = 0; sl <= Math.min(p1, 1); sl++) out.push([p1, sl, 5]);
  }
  return out;
}

function makeRescue19Slices(): [number, number, number, number?][] {
  const out: [number, number, number, number?][] = [];
  out.push([13, 0, 5], [13, 1, 5], [13, 2, 5]);
  for (let sl = 2; sl <= 4; sl++) for (let dB = 5; dB >= 0; dB--) out.push([12, sl, dB]);
  out.push([13, 0, 4], [13, 1, 4]);
  for (let dB = 3; dB >= 0; dB--) out.push([13, 0, dB]);
  // Try first 24/67 strides of [14,0,5] early for 19->18 rescue!
  out.push([14, 0, 5, 24]);
  for (let dB = 3; dB >= 0; dB--) out.push([13, 1, dB]);
  out.push([14, 0, 5, 48]);
  return out;
}

function makeDeepSlices(): [number, number, number, number?][] {
  const out: [number, number, number, number?][] = [];
  out.push([13, 0, 5], [13, 1, 5], [13, 2, 5]);
  for (let sl = 2; sl <= 4; sl++) for (let dB = 5; dB >= 0; dB--) out.push([12, sl, dB]);
  out.push([13, 0, 4], [13, 1, 4]);
  for (let dB = 3; dB >= 0; dB--) out.push([13, 0, dB]);
  for (let dB = 3; dB >= 0; dB--) out.push([13, 1, dB]);
  out.push([14, 0, 5, 22]);
  for (let dB = 4; dB >= 0; dB--) out.push([13, 2, dB]);
  out.push([14, 0, 5, 45], [14, 1, 5, 22], [14, 0, 4, 22]);
  out.push([14, 0, 5], [14, 1, 5], [14, 0, 4]);
  return out;
}

const PASS1_SLICES = makePass1Slices();
const WAVE1_SLICES = makeWave1Slices();
const RESCUE19_SLICES = makeRescue19Slices();
const DEEP_SLICES = makeDeepSlices();

function solveAll(inputDir: string, outputDir: string) {
  const PASS1_BUDGET = 2000000;
  const PASS2_TOTAL = 115000000;

  initAllTables();

  const ids = readdirSync(inputDir).sort();
  const tasks = ids.map((id) => prepCube(id, readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim()));

  // Pass 1: Fast dB<=4 sweep (3M/cube, early stop <= 16)
  for (const task of tasks) {
    const b4 = buildBuckets(task, 4, 12);
    runSlices(task, b4, PASS1_SLICES, PASS1_BUDGET, 16);
    // Defensive fallback: guarantee a valid solution exists even on pathological distance-20 cubes
    if (task.bestLen >= 28 && task.optLB > 0) {
      gBest = null; gBestLen = 30; gOptLB = task.optLB; gSpent = 0; gBudget = 5000000; gStop = false; gStopOnLen = 24;
      for (let d1 = task.vH[0]; d1 <= 15 && !gStop; d1++) runPackedCandidate(packCand(0, 0, 0, 0, 0, 0, 0), d1, task.viewCubes);
      if (gBest) { task.best = gBest; task.bestLen = gBestLen; }
    }
  }

  let remBudget = PASS2_TOTAL;

  // Wave 1: Build dB=5 buckets ONCE (including p1=14 dB=5!) for >=17 cubes, run quick p1<=12 (sl<=1)
  for (const task of tasks) {
    if (task.bestLen < 17 || task.bestLen <= task.optLB || remBudget <= 0) continue;
    task.buckets5 = buildBuckets(task, 5, 14);
    const pre = task.nodes;
    runSlices(task, task.buckets5, WAVE1_SLICES, Math.min(remBudget, 2500000), 16);
    remBudget -= (task.nodes - pre);
  }

  // Wave 2A: Rescue >= 19 -> <= 18 via deep AGB including [14,0,5] (up to 48M each, stops immediately at 18!)
  const w19 = tasks.filter((t) => t.bestLen >= 19 && t.bestLen > t.optLB);
  for (let i = 0; i < w19.length && remBudget > 0; i++) {
    const task = w19[i];
    if (!task.buckets5) task.buckets5 = buildBuckets(task, 5, 14);
    const alloc = Math.min(48000000, Math.floor((remBudget * 0.75) / (w19.length - i)));
    const pre = task.nodes;
    runSlices(task, task.buckets5, RESCUE19_SLICES, alloc, 18);
    remBudget -= (task.nodes - pre);
  }

  // Wave 2B: Any cube STILL >= 19 gets interleaved dB=0 deep burst (up to 22M each -> reaches d1=14!)
  const still19 = tasks.filter((t) => t.bestLen >= 19 && t.bestLen > t.optLB);
  for (let i = 0; i < still19.length && remBudget > 0; i++) {
    const task = still19[i];
    const alloc = Math.min(22000000, Math.floor((remBudget * 0.6) / (still19.length - i)));
    const pre = task.nodes;
    searchDB0Deep(task, alloc, 18);
    remBudget -= (task.nodes - pre);
  }

  // Wave 3: Push ALL remaining >= 18 cubes down to <= 17 (prioritizing 19+ with 2x weight)
  const w18 = tasks.filter((t) => t.bestLen >= 18 && t.bestLen > t.optLB);
  w18.sort((a, b) => (b.bestLen - a.bestLen) || (a.id < b.id ? -1 : 1));
  for (let i = 0; i < w18.length && remBudget > 0; i++) {
    const task = w18[i];
    if (!task.buckets5) task.buckets5 = buildBuckets(task, 5, 14);
    let remW = 0;
    for (let j = i; j < w18.length; j++) remW += (w18[j].bestLen >= 19 ? 2 : 1);
    const myW = task.bestLen >= 19 ? 2 : 1;
    const alloc = Math.floor((remBudget * myW) / remW);
    const pre = task.nodes;
    runSlices(task, task.buckets5, DEEP_SLICES, alloc, 17);
    remBudget -= (task.nodes - pre);
  }

  // Wave 4: Spend any remaining budget chasing 17 -> 16!
  const w17 = tasks.filter((t) => t.bestLen === 17 && t.bestLen > t.optLB);
  for (let i = 0; i < w17.length && remBudget > 0; i++) {
    const task = w17[i];
    if (!task.buckets5) task.buckets5 = buildBuckets(task, 5, 14);
    const alloc = Math.floor(remBudget / (w17.length - i));
    const pre = task.nodes;
    runSlices(task, task.buckets5, DEEP_SLICES, alloc, 16);
    remBudget -= (task.nodes - pre);
  }

  for (const task of tasks) {
    task.buckets5 = null;
    if (!verifyMoves(task.viewCubes[0], task.best)) throw new Error(`Verification failed on ${task.id}`);
    mkdirSync(join(outputDir, task.id), { recursive: true });
    writeFileSync(join(outputDir, task.id, 'solution.txt'), task.best.map(moveName).join(' ') + '\n');
  }
}

const moveName = (m: number) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
solveAll(I, O);
