import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const faces = 'URFDLB';
const corners = ['URF','UFL','ULB','UBR','DFR','DLF','DBL','DRB'];
const edges = ['UR','UF','UL','UB','DR','DF','DL','DB','FR','FL','BL','BR'];
const cornerFacelets = [[8,9,20],[6,18,38],[0,36,47],[2,45,11],[29,26,15],[27,44,24],[33,53,42],[35,17,51]];
const edgeFacelets = [[5,10],[7,19],[3,37],[1,46],[32,16],[28,25],[30,43],[34,52],[23,12],[21,41],[50,39],[48,14]];
const identity = n => Array.from({length:n}, (_,i) => i);

function parse(s) {
  const cube = [];
  for (const [names, slots] of [[corners,cornerFacelets],[edges,edgeFacelets]]) {
    const p = [], o = [];
    for (const slot of slots) {
      const colors = slot.map(i => s[i]).join('');
      const piece = names.findIndex(name => (colors + colors).includes(name));
      p.push(piece);
      o.push((colors + colors).indexOf(names[piece]));
    }
    cube.push(p, o);
  }
  return cube;
}

const quarter = [
  ['30124567','00000000','3012456789ab','000000000000'],
  ['41207563','20011002','8123b56749a0','000000000000'],
  ['15230467','12002100','0923486715ab','010001001100'],
  ['01235674','00000000','0123567489ab','000000000000'],
  ['02634157','01200210','01a34597826b','000000000000'],
  ['01374526','00120021','012b456a8937','000100010011']
].map(parts => parts.map(s => [...s].map(c => parseInt(c,16))));

function multiply(a,b) {
  return [a[0],a[2]].flatMap((p,k) => {
    const j = k * 2, n = 3 - k;
    return [b[j].map(i => p[i]), b[j].map((i,t) => (a[j+1][i] + b[j+1][t]) % n)];
  });
}
const moves = quarter.flatMap(q => {
  const half = multiply(q,q);
  return [q,half,multiply(half,q)];
});
const legal = identity(6).map(last => identity(18).filter(m => {
  const face = m / 3 | 0;
  return face !== last && face !== last - 3;
}));
// The root has no preceding face.
legal[6] = identity(18);

function rotations(names, map) {
  const mapped = names.map(name => [...name].map(c => faces[map[faces.indexOf(c)]]).join(''));
  const position = mapped.map(s => names.findIndex(name => [...name].every(c => s.includes(c))));
  const shift = mapped.map((s,i) => names[position[i]].indexOf(s[0]));
  const sign = mapped[0][1] === names[position[0]][(shift[0]+1)%names[0].length] ? 1 : -1;
  return [position, shift, sign];
}
const axis = [1,2,0,4,5,3];
const axisMoves = identity(18).map(m => axis[m / 3 | 0] * 3 + m % 3);
const cornerAxis = rotations(corners,axis), edgeAxis = rotations(edges,axis);
function rotate(cube) {
  const result = [[],[],[],[]];
  for (const [k,[p,shift]] of [[0,cornerAxis],[2,edgeAxis]]) {
    const n = 3 - k / 2;
    for (let i = 0; i < p.length; i++) {
      const piece = cube[k][i];
      result[k][p[i]] = p[piece];
      result[k+1][p[i]] = (cube[k+1][i] + shift[i] - shift[piece] + n) % n;
    }
  }
  return result;
}

function orient(o, base) {
  let code = 0;
  for (let i = o.length-2; i >= 0; i--) code = code * base + o[i];
  return code;
}
function unor(value, n, base) {
  const a = [];
  let sum = 0;
  for (let i = 0; i < n-1; i++) {
    const d = value % base;
    a.push(d);
    sum += d;
    value = (value-d) / base;
  }
  a.push((base - sum % base) % base);
  return a;
}
function rank(p) {
  let code = 0;
  for (let i = 1; i < p.length; i++) {
    let d = 0;
    for (let j = 0; j < i; j++) d += +(p[j] > p[i]);
    code = code * (i+1) + d;
  }
  return code;
}
function unrank(code,n) {
  const p = new Array(n), unused = identity(n);
  for (let i = n-1; i >= 0; i--) {
    const d = code % (i+1);
    code = (code-d) / (i+1);
    p[i] = unused.splice(i-d,1)[0];
  }
  return p;
}

const masks = identity(4096).filter(x => {
  let n = 0;
  for (; x; x &= x-1) n++;
  return n === 4;
});
const maskIndex = new Uint16Array(4096);
masks.forEach((mask,i) => maskIndex[mask] = i);
function slice(ep) {
  let mask = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) mask |= 1 << i;
  return maskIndex[mask];
}
const homeSlice = 494;
const all = identity(18);
const phase2 = [0,1,2,4,7,9,10,11,13,16];
const legal2 = legal.map(list => list.filter(m => phase2.includes(m)));

function moveTable(size, get, allowed = all) {
  const table = new Uint16Array(size * 18);
  for (let i = 0; i < size; i++) {
    const next = get(i);
    for (const m of allowed) table[i*18+m] = next(moves[m]);
  }
  return table;
}
function orientationTable(n,base,k) {
  return moveTable(base ** (n-1), i => {
    const o = unor(i,n,base);
    return m => orient(m[k].map((p,j) => (o[p] + m[k+1][j]) % base),base);
  });
}
const twist = orientationTable(8,3,0);
const flip = orientationTable(12,2,2);
const sl = moveTable(495, i => m => {
  let mask = 0;
  for (let j = 0; j < 12; j++) mask |= (masks[i] >> m[2][j] & 1) << j;
  return maskIndex[mask];
});
function permTable(n,size,k,start,allowed) {
  return moveTable(size, i => {
    const p = unrank(i,n);
    return m => rank(p.map((_,j) => p[m[k][j+start]-start]));
  },allowed);
}
const cp = permTable(8,40320,0,0,all);
const ep = permTable(8,40320,2,0,phase2);
const sp = permTable(4,24,2,8,phase2);

function distances(rows, cols, start, allowed, transition, stabilizers) {
  const dist = new Uint8Array(rows * cols).fill(255);
  const queue = new Uint32Array(dist.length);
  let head = 0, tail = 1;
  queue[0] = start;
  dist[start] = 0;
  while (head < tail) {
    const state = queue[head++], row = (state / cols | 0) * 18;
    const col = (state % cols) * 18, depth = dist[state] + 1;
    for (const m of allowed) {
      const next = transition(row+m,col+m);
      if (dist[next] === 255) {
        dist[next] = depth;
        queue[tail++] = next;
        const syms = stabilizers?.[next / cols | 0];
        if (syms) {
          const left = next - next % cols, right = next % cols;
          for (const sym of syms) {
            const alias = left + symTwist[sym*2187+right];
            if (dist[alias] === 255) {
              dist[alias] = depth;
              queue[tail++] = alias;
            }
          }
        }
      }
    }
  }
  return dist;
}
const twistSlice = distances(2187,495,homeSlice,all,(a,b) => twist[a]*495+sl[b]);
const flipSlice = distances(2048,495,homeSlice,all,(a,b) => flip[a]*495+sl[b]);
const cornerSlice = distances(40320,24,0,phase2,(a,b) => cp[a]*24+sp[b]);
const edgeSlice = distances(40320,24,0,phase2,(a,b) => ep[a]*24+sp[b]);

const topMasks = masks.filter(mask => mask < 256);
const topIndex = new Uint8Array(256);
topMasks.forEach((mask,i) => topIndex[mask] = i);
const topRank = Uint8Array.from(identity(40320), x => {
  let mask = 0;
  unrank(x,8).forEach((p,i) => { if (p < 4) mask |= 1<<i; });
  return topIndex[mask];
});
function topTable(k) {
  return moveTable(70,i => m => {
    let next = 0;
    for (let j = 0; j < 8; j++) next |= ((topMasks[i]>>m[k][j])&1)<<j;
    return topIndex[next];
  },phase2);
}
const cornerTop = topTable(0), edgeTop = topTable(2);
const cornerJoint = distances(40320,70,0,phase2,(a,b) => cp[a]*70+edgeTop[b]);
const edgeJoint = distances(40320,70,0,phase2,(a,b) => ep[a]*70+cornerTop[b]);

const p2Mask = (1<<21)-1;
const p2Keys = new Float64Array(p2Mask+1);
const p2Routes = new Uint8Array(p2Mask+1);
function p2Index(p,e,s) {
  const key = (p*40320+e)*24+s+1;
  let hash = Math.imul(p*24+s,0x7feb352d)^Math.imul(e,0x9e3779b1);
  hash = Math.imul(hash ^ hash>>>15,0x85ebca77);
  let slot = (hash ^ hash>>>16)&p2Mask;
  while (p2Keys[slot] && p2Keys[slot] !== key) slot = (slot+1)&p2Mask;
  return slot;
}
function buildP2Tail() {
  const queue = new Uint32Array(p2Mask+1);
  const home = p2Index(0,0,0);
  queue[0] = home;
  p2Keys[home] = 1;
  let used = 1;
  for (let i = 0; i < used; i++) {
    const slot = queue[i], depth = p2Routes[slot]>>4;
    if (depth === 8) return 8;
    if (used > 1_400_000) return depth;
    const x = p2Keys[slot]-1, s = x%24, y = (x-s)/24, e = y%40320, p = (y-e)/40320;
    for (let j = 0; j < phase2.length; j++) {
      const m = phase2[j], a = cp[p*18+m], b = ep[e*18+m], c = sp[s*18+m];
      const next = p2Index(a,b,c);
      if (p2Keys[next]) continue;
      p2Keys[next] = (a*40320+b)*24+c+1;
      p2Routes[next] = ((depth+1)<<4) | j;
      queue[used++] = next;
    }
  }
  return 8;
}
const p2Tail = buildP2Tail();
function phase2H(p,e,s) {
  return Math.max(cornerSlice[p*24+s],edgeSlice[e*24+s],
    cornerJoint[p*70+topRank[e]],edgeJoint[e*70+topRank[p]]);
}
let phase2End = 0;

// Quotient the complete corner state by the 16 symmetries preserving the U/D axis.
const cornerSym = [], edgeSym = [];
for (let b = 1; b < 3; b++) {
  for (let bits = 0; bits < 8; bits++) {
    const map = [0,b,3-b].map((f,i) => f + (bits >> i & 1)*3);
    map.push(...map.map(f => (f+3)%6));
    cornerSym.push(rotations(corners,map));
    edgeSym.push(rotations(edges,map));
  }
}
const permClass = new Uint16Array(40320);
const permSym = new Uint8Array(40320);
const representatives = [], cornerStabilizers = [];
const invSym = cornerSym.map(([p]) => cornerSym.findIndex(([q]) => p.every((j,i) => q[j] === i)));
const symTwist = new Uint16Array(16*2187);
for (let s = 0; s < 16; s++) {
  const [p,,sign] = cornerSym[s];
  for (let t = 0; t < 2187; t++) {
    const o = unor(t,8,3), out = [];
    for (let i = 0; i < 8; i++) out[p[i]] = (3 + sign * o[i]) % 3;
    symTwist[s*2187+t] = orient(out,3);
  }
}
permClass.fill(65535);
for (let i = 0; i < 40320; i++) {
  if (permClass[i] !== 65535) continue;
  const row = representatives.push(i)-1, p = unrank(i,8);
  for (let s = 0; s < 16; s++) {
    const [q] = cornerSym[s], out = [];
    for (let j = 0; j < 8; j++) out[q[j]] = q[p[j]];
    const r = rank(out);
    if (s && r === i) (cornerStabilizers[row] ??= []).push(s);
    permClass[r] = row;
    permSym[r] = invSym[s];
  }
}
const cornerRow = new Uint32Array(representatives.length*18);
const cornerSymRow = new Uint16Array(cornerRow.length);
for (let i = 0; i < representatives.length; i++) {
  for (const m of all) {
    const p = cp[representatives[i]*18+m];
    cornerRow[i*18+m] = permClass[p]*2187;
    cornerSymRow[i*18+m] = permSym[p]*2187;
  }
}
const cornerDist = distances(representatives.length,2187,0,all,
  (a,b) => cornerRow[a]+symTwist[cornerSymRow[a]+twist[b]],cornerStabilizers);
function cornerH(p,t) {
  return cornerDist[permClass[p]*2187+symTwist[permSym[p]*2187+t]];
}

// Pair edge flip and slice placement before quotienting by the same symmetries.
const phaseRep = [], phaseStabilizers = [];
const fsClass = new Uint32Array(495*2048).fill(0xffffffff);
const permuteBits = (mask,p) => {
  let out = 0;
  for (let i = 0; i < 12; i++) out |= (mask >> i & 1) << p[i];
  return out;
};
const symFlip = edgeSym.map(([p]) => {
  const arr = new Uint16Array(2048);
  for (let i = 0; i < 2048; i++) {
    let parity = i;
    parity ^= parity >> 8;
    parity ^= parity >> 4;
    parity ^= parity >> 2;
    parity ^= parity >> 1;
    arr[i] = permuteBits(i | ((parity&1)<<11),p) & 2047;
  }
  return arr;
});
const symSlice = edgeSym.map(([p,shift]) => {
  const arr = new Uint32Array(495);
  for (let i = 0; i < 495; i++) {
    const mask = masks[i], next = permuteBits(mask,p);
    const delta = shift[8] ? (next ^ 3840) & 2047 : 0;
    arr[i] = (maskIndex[next] << 11) | delta;
  }
  return arr;
});
for (let x = 0; x < fsClass.length; x++) {
  if (fsClass[x] !== 0xffffffff) continue;
  const row = phaseRep.push(x)-1, s = x >> 11, f = x & 2047;
  for (let k = 0; k < 16; k++) {
    const y = symSlice[k][s] ^ symFlip[k][f];
    fsClass[y] = row*16 + invSym[k];
    if (k && x === y) (phaseStabilizers[row] ??= []).push(k);
  }
}
const fsRows = new Uint32Array(phaseRep.length*18);
const fsSyms = new Uint32Array(fsRows.length);
const phaseTwist = new Uint16Array(18*16*2187);
for (let m = 0; m < 18; m++) for (let s = 0; s < 16; s++) {
  for (let t = 0; t < 2187; t++) phaseTwist[(m*16+s)*2187+t] = symTwist[s*2187+twist[t*18+m]];
}
for (let i = 0; i < phaseRep.length; i++) {
  const x = phaseRep[i];
  for (const m of all) {
    const v = fsClass[(sl[(x>>11)*18+m] << 11) | flip[(x&2047)*18+m]];
    fsRows[i*18+m] = (v>>4)*2187;
    fsSyms[i*18+m] = (m*16+(v&15))*2187;
  }
}
const phaseDepth = 10;
function buildPhase() {
  const dist = new Uint8Array(phaseRep.length*2187);
  const home = fsClass[homeSlice<<11]>>4;
  dist[home*2187] = 1;
  const active = new Uint8Array(phaseRep.length);
  active[home] = 1;
  const angles = new Uint16Array(2187);
  for (let depth = 1; depth < 10; depth++) {
    for (let row = 0, start = 0; row < phaseRep.length; row++, start += 2187) {
      if (active[row] < depth) continue;
      let count = 0;
      for (let t = 0; t < 2187; t++) if (dist[start+t] === depth) angles[count++] = t;
      for (let m = 0; m < 18; m++) {
        const move = row*18+m, target = fsRows[move], symmetry = fsSyms[move];
        const targetRow = target/2187|0, syms = phaseStabilizers[targetRow];
        for (let j = 0; j < count; j++) {
          const t = phaseTwist[symmetry+angles[j]];
          if (dist[target+t]) continue;
          dist[target+t] = depth+1;
          active[targetRow] = depth+1;
          if (syms) for (const k of syms) dist[target+symTwist[k*2187+t]] = depth+1;
        }
      }
    }
  }
  // At the last layer most unknown states have a known neighbor. Walk the
  // outstanding twists one destination row at a time to keep accesses local.
  for (let row = 0, start = 0; row < phaseRep.length; row++, start += 2187) {
    let count = 0;
    for (let t = 0; t < 2187; t++) if (!dist[start+t]) angles[count++] = t;
    for (let m = 0; m < 18 && count; m++) {
      const move = row*18+m, target = fsRows[move], symmetry = fsSyms[move];
      let next = 0;
      for (let j = 0; j < count; j++) {
        const t = angles[j];
        if (dist[target+phaseTwist[symmetry+t]] === 10) dist[start+t] = 11;
        else angles[next++] = t;
      }
      count = next;
    }
  }
  return dist;
}
const phaseDist = buildPhase();
function fullH(t,f,s) {
  const x = fsClass[(s<<11)|f];
  return (phaseDist[(x>>4)*2187+symTwist[(x&15)*2187+t]] || phaseDepth+2)-1;
}

function phase1H(t,f,s) {
  return Math.max(twistSlice[t*495+s],flipSlice[f*495+s]);
}
function coords(cube) {
  return [orient(cube[1],3), orient(cube[3],2), slice(cube[2])];
}

const optimalNodeBudget = 14_000_000;
let nodes = 0, limit = Infinity;
const path = new Uint8Array(40);
function secondPhase(p,e,s,d,last,at) {
  if (++nodes >= limit) return false;
  if (phase2H(p,e,s) > d) return false;
  if (d <= p2Tail) {
    let slot = p2Index(p,e,s);
    if (!p2Keys[slot] || p2Routes[slot]>>4 > d) return false;
    while (p || e || s) {
      const m = inverseMove(phase2[p2Routes[slot]&15]);
      path[at++] = m;
      p = cp[p*18+m]; e = ep[e*18+m]; s = sp[s*18+m];
      slot = p2Index(p,e,s);
    }
    phase2End = at;
    return true;
  }
  for (const m of legal2[last]) {
    path[at] = m;
    if (secondPhase(cp[p*18+m],ep[e*18+m],sp[s*18+m],d-1,m/3|0,at+1)) return true;
    if (nodes >= limit) break;
  }
  return false;
}
function firstPhase(t,f,s,d,last,at) {
  nodes++;
  if (phase1H(t,f,s) > d) return false;
  if (d === 0) return true;
  for (const m of legal[last]) {
    path[at] = m;
    if (firstPhase(twist[t*18+m],flip[f*18+m],sl[s*18+m],d-1,m/3|0,at+1)) return true;
  }
  return false;
}
function fallback(cube) {
  const [t,f,s] = coords(cube);
  let a = phase1H(t,f,s);
  while (!firstPhase(t,f,s,a,6,0)) a++;
  for (let j = 0; j < a; j++) cube = multiply(cube,moves[path[j]]);
  const p = rank(cube[0]), e = rank(cube[2].slice(0,8)), k = rank(cube[2].slice(8));
  let b = phase2H(p,e,k);
  while (!secondPhase(p,e,k,b,6,a)) b++;
  return path.slice(0,phase2End);
}

// Edge groups track the positions and orientations of three named edges each.
function edgeCode(a,b,c) { return (a*24+b)*24+c; }
const edgeNext = new Uint16Array(24**3*18);
const edgeInverse = moves.map(m => {
  const inToOut = [];
  for (let j = 0; j < 12; j++) inToOut[m[2][j]] = j;
  return identity(24).map(i => {
    const j = inToOut[i>>1];
    return 2*j + ((i&1)^m[3][j]);
  });
});
for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) for (let c = 0; c < 24; c++) {
  const x = edgeCode(a,b,c)*18;
  for (const m of all) {
    const q = edgeInverse[m];
    edgeNext[x+m] = edgeCode(q[a],q[b],q[c]);
  }
}
const edgeHome = identity(4).map(i => edgeCode(6*i,6*i+2,6*i+4));
function edgeGroups(cube) {
  const inv = [];
  for (let i = 0; i < 12; i++) inv[cube[2][i]] = 2*i + cube[3][i];
  return identity(4).map(i => edgeCode(...inv.slice(i*3,i*3+3)));
}

const axes = [
  [[identity(8),Array(8).fill(0)],[identity(12),Array(12).fill(0)]],
  [cornerAxis,edgeAxis],
  [rotations(corners,axis.map(f => axis[f])),rotations(edges,axis.map(f => axis[f]))]
];
// The inverse's edge coordinates are unions of contributions from four disjoint groups.
const inverseEdgeCoords = axes.map(([, [p,shift]]) => identity(4).map(group => {
  const table = new Uint32Array(24**3);
  const bits = identity(3).map(i => identity(24).map(code => {
    const j = group*3+i, piece = code>>1;
    const ori = (code&1) ^ shift[j] ^ shift[piece];
    return ((ori << p[j]) & 2047) | (p[piece]>=8 ? 1 << (p[j]+11) : 0);
  }));
  for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) for (let c = 0; c < 24; c++) {
    table[edgeCode(a,b,c)] = bits[0][a] | bits[1][b] | bits[2][c];
  }
  return table;
}));
const [invE0,invE1,invE2] = inverseEdgeCoords;
// Sum three nonoverlapping corner blocks to get all inverse twist coordinates.
const invLow = new Float64Array(40320*81), invHigh = new Float64Array(40320*27);
const invLast = new Float64Array(40320*3), lastTwist = new Uint8Array(2187);
const digits = identity(2187).map(i => unor(i,8,3));
for (let t = 0; t < 2187; t++) lastTwist[t] = digits[t][7];
for (let p = 0; p < 40320; p++) {
  const pieces = unrank(p,8);
  const parts = pieces.map((piece,i) => identity(3).map(o => {
    let packed = 0;
    for (let a = 0; a < 3; a++) {
      const [pos,shift] = axes[a][0], j = pos[piece];
      if (j !== 7) packed += ((shift[piece]-shift[i]-o+6)%3) * 3**j * 4096**a;
    }
    return packed;
  }));
  for (let k = 0; k < 81; k++) {
    const o = digits[k];
    invLow[p*81+k] = parts[0][o[0]]+parts[1][o[1]]+parts[2][o[2]]+parts[3][o[3]];
  }
  for (let k = 0; k < 27; k++) {
    const o = digits[k];
    invHigh[p*27+k] = parts[4][o[0]]+parts[5][o[1]]+parts[6][o[2]];
  }
  for (let k = 0; k < 3; k++) invLast[p*3+k] = parts[7][k];
}
function inverseH(table,t,a,b,c,e) {
  const x = table[0][a]|table[1][b]|table[2][c]|table[3][e];
  return fullH(t,x&2047,maskIndex[x>>11]);
}
const phase2Masks = [0,1,2].map(a => all.reduce((mask,m) =>
  mask | ((m%3 === 1 || (m/3|0)%3 === (3-a)%3) ? 1<<m : 0),0));
const FOUND = 1, BUDGET = 2;
function search(p,t,f,s,u,g,j,v,h,k,e0,e1,e2,e3,d,last,at,blocked) {
  if (!d) {
    return e0 === edgeHome[0] && e1 === edgeHome[1] && e2 === edgeHome[2] && e3 === edgeHome[3] ? FOUND : 0;
  }
  d--;
  for (const m of legal[last]) {
    if (blocked >> m & 1) continue;
    if (++nodes >= limit) return BUDGET;
    const tn = twist[t*18+m], fn = flip[f*18+m], sn = sl[s*18+m];
    const f0 = fullH(tn,fn,sn);
    if (f0 > d) continue;
    const pn = cp[p*18+m];
    if (cornerH(pn,tn) > d) continue;
    const n = axisMoves[m], r = axisMoves[n];
    const un = twist[u*18+n], gn = flip[g*18+n], jn = sl[j*18+n];
    const f1 = fullH(un,gn,jn);
    if (f1 > d) continue;
    const vn = twist[v*18+r], hn = flip[h*18+r], kn = sl[k*18+r];
    const f2 = fullH(vn,hn,kn);
    // A shortest path at a tight phase-one bound cannot end in that axis’s subgroup.
    if (f2 > d || (d && f0 === d && f1 === d && f2 === d)) continue;
    const a = edgeNext[e0*18+m], b = edgeNext[e1*18+m], c = edgeNext[e2*18+m], e = edgeNext[e3*18+m];
    // Inverse bounds constrain the first move by the same subgroup argument.
    let mask = 0;
    if (d <= phaseDepth+1) {
      const packed = invLow[pn*81+tn%81] + invHigh[pn*27+(tn/81|0)] + invLast[pn*3+lastTwist[tn]];
      const h0 = inverseH(invE0,packed&4095,a,b,c,e);
      if (h0 > d) continue;
      const h1 = inverseH(invE1,packed>>12&4095,a,b,c,e);
      if (h1 > d) continue;
      const h2 = inverseH(invE2,packed/16777216|0,a,b,c,e);
      if (h2 > d) continue;
      mask = (h0===d ? phase2Masks[0] : 0) | (h1===d ? phase2Masks[1] : 0) | (h2===d ? phase2Masks[2] : 0);
    }
    path[at] = m;
    const status = search(pn,tn,fn,sn,un,gn,jn,vn,hn,kn,a,b,c,e,d,m/3|0,at+1,mask);
    if (status) return status;
  }
  return 0;
}

function invert(cube) {
  const out = [[],[],[],[]];
  for (const k of [0,2]) {
    const base = 3-k/2;
    for (let i = 0; i < cube[k].length; i++) {
      const piece = cube[k][i];
      out[k][piece] = i;
      out[k+1][piece] = (base-cube[k+1][i])%base;
    }
  }
  return out;
}
function roots(cube) {
  const p = rank(cube[0]), [t,f,s] = coords(cube), rotated = rotate(cube);
  const [u,g,j] = coords(rotated), [v,h,k] = coords(rotate(rotated));
  return { state: [p,t,f,s,u,g,j,v,h,k,...edgeGroups(cube)],
    lower: Math.max(cornerH(p,t),fullH(t,f,s),fullH(u,g,j),fullH(v,h,k)) };
}

// Probe phase-two entries across both directions, axes, and one premove.
// A premove acts at the solved end and is appended to the resulting sequence.
function phase2Ranks(a,b,c,e) {
  const out = new Uint8Array(12);
  let piece = 0;
  for (const group of [a,b,c,e]) {
    out[(group/576|0)>>1] = piece++;
    out[(group/24%24|0)>>1] = piece++;
    out[(group%24)>>1] = piece++;
  }
  return [rank(out.subarray(0,8)),rank(out.subarray(8))];
}
function probePhase(t,f,s,p,a,b,c,e,d,last,at,best,maxDepth) {
  if (!d) {
    const [ep,sp] = phase2Ranks(a,b,c,e);
    const bound = Math.min(best[0].length-1-at,maxDepth-at);
    const lower = phase2H(p,ep,sp);
    if (lower > bound) return false;
    const remaining = limit;
    limit = Math.min(limit,nodes+2_000);
    for (let b = lower; b <= bound; b++) {
      if (secondPhase(p,ep,sp,b,6,at)) {
        best[0] = path.slice(0,phase2End);
        break;
      }
      if (nodes >= limit) break;
    }
    limit = remaining;
    return nodes >= limit;
  }
  const base = d-1;
  for (const m of legal[last]) {
    if (++nodes >= limit) return true;
    if (!base && at && phase2.includes(m)) continue;
    const nt = twist[t*18+m], nf = flip[f*18+m], ns = sl[s*18+m];
    if (fullH(nt,nf,ns) > base) continue;
    path[at] = m;
    if (probePhase(nt,nf,ns,cp[p*18+m],edgeNext[a*18+m],edgeNext[b*18+m],
      edgeNext[c*18+m],edgeNext[e*18+m],base,m/3|0,at+1,best,maxDepth)) return true;
  }
  return false;
}
const undoAxis = all.map(m => axisMoves.indexOf(m));
const inverseMove = m => (m/3|0)*3+2-m%3;
const premoves = [-1,0,2,3,5,6,8,9,11,12,14,15,17];
function normalize(answer) {
  const path = [];
  for (const m of answer) {
    const prev = path.at(-1);
    if ((prev/3|0) === (m/3|0) && prev !== undefined) {
      path.pop();
      const power = (prev%3+m%3+2)%4;
      if (power) path.push((m/3|0)*3+power-1);
    } else path.push(m);
  }
  return Uint8Array.from(path);
}
function improve(cube,answer) {
  const candidates = [];
  for (const inverse of [false,true]) {
    let root = inverse ? invert(cube) : cube;
    for (let a = 0; a < 3; a++, root = rotate(root)) {
      for (const premove of premoves) {
        // U/D premoves are redundant in this frame for subgroup entry.
        if (premove >= 0 && phase2.includes(premove)) continue;
        const start = premove < 0 ? root : multiply(moves[premove],root);
        const [t,f,s] = coords(start);
        candidates.push({inverse,a,premove,first:fullH(t,f,s),
          state:[t,f,s,rank(start[0]),...edgeGroups(start)]});
      }
    }
  }
  candidates.sort((a,b) => a.first+(a.premove>=0)-b.first-(b.premove>=0));
  for (let offset = 0; offset < 5; offset++) {
    for (const {inverse,a,premove,state,first} of candidates) {
      const d = first + offset;
      if (d > 14) continue;
      const local = [new Uint8Array(answer.length-(premove>=0))];
      const initial = local[0];
      limit = nodes+(premove < 0 ? 95_000 : 15_000);
      probePhase(...state,d,6,0,local,21-(premove>=0));
      if (local[0] === initial) continue;
      let proposal = premove < 0 ? local[0] : normalize([...local[0],premove]);
      for (let j = 0; j < a; j++) proposal = proposal.map(m => undoAxis[m]);
      if (inverse) proposal = proposal.reverse().map(inverseMove);
      if (proposal.length < answer.length) answer = proposal;
    }
  }
  return answer;
}

console.error('cube-ready');
const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(input).sort();
const jobs = ids.map(id => {
  const cube = parse(readFileSync(join(input,id,'cube.txt'),'utf8').trim());
  limit = Infinity;
  const answer = normalize(improve(cube,normalize(fallback(cube))));
  return {id,answer,...roots(cube),proven:false};
});
jobs.sort((a,b) => a.answer.length-b.answer.length || a.lower-b.lower);
// Search the same threshold across the set before investing in deeper proofs.
const firstDepth = Math.min(...jobs.map(job => job.lower));
limit = nodes+optimalNodeBudget;
outer: for (let d = firstDepth; d <= 18; d++) {
  for (const job of jobs) {
    if (job.proven || d < job.lower) continue;
    if (d >= job.answer.length) {
      job.proven = true;
      continue;
    }
    const status = search(...job.state,d,6,0,0);
    if (status === BUDGET) break outer;
    if (status === FOUND) {
      job.answer = path.slice(0,d);
      job.proven = true;
    } else if (d+1 === job.answer.length) job.proven = true;
  }
}
let fallbacks = 0;
for (const {id,answer,proven} of jobs.sort((a,b) => a.id.localeCompare(b.id))) {
  fallbacks += +!proven;
  const text = Array.from(answer, m => faces[m/3|0]+['','2',"'"][m%3]).join(' ');
  mkdirSync(join(output,id),{recursive:true});
  writeFileSync(join(output,id,'solution.txt'),text+'\n');
}
console.error('cube-stats '+JSON.stringify({nodes,fallback:fallbacks}));
