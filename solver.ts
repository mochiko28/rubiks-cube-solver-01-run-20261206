const fs = require('fs');

const { assembleKernel, layout, pages, terminalUpdate, terminalUpdateBytes } = require('./kernel.js');

const memory = new WebAssembly.Memory({initial: pages, maximum: pages});
const linear = memory.buffer;
const wasm = new WebAssembly.Instance(new WebAssembly.Module(assembleKernel()), {'': {m: memory}}).exports;
const arrayTypes = {1: Uint8Array, 2: Uint16Array, 4: Uint32Array};
const shared = Object.fromEntries(Object.entries(layout).map(([name, [base, width, count]]) =>
  [name, new arrayTypes[width](linear, base, count)]));
const rightMapBase = layout.MAPS[0];
const rightMapStride = 14568;
const make = (n, f=i => i) => Array.from({length:n}, (_, i) => f(i));
const counts = shared.COUNTS;
for (let i = 1; i < counts.length; i++) counts[i] = counts[i>>1]+(i&1);

const low = x => 31 - Math.clz32(x & -x);
const faces = 'URFDLB';
const slots = ['01<.:N(LW*U3EB7CT@I]RK9[','-2/;+M)VH8DAFSJ\\?4=QZOX6'].map((s,k) =>
  s.match(k ? /../g : /.../g).map(w => [...w].map(c => c.charCodeAt()-40)));
const names = slots.map(part => part.map(slot => slot.map(i => i/9|0)));
const faceSet = name => name.reduce((mask,f) => mask|1<<f,0);
const ids = names.map(part => {
  const map = [];
  part.forEach((name,i) => { map[faceSet(name)] = i; });
  return map;
});
function parse(text) {
  return slots.map((part,k) => part.map(slot => {
    const name = slot.map(i => faces.indexOf(text[i])), p = ids[k][faceSet(name)];
    return p*4+name.indexOf(names[k][p][0]);
  }));
}

function apply(a,b,k) {
  const base = 3-k;
  return b.map(v => {
    const x = a[v>>2];
    return (x&-4) + ((x&3)+(v&3))%base;
  });
}
function multiply(a,b) {
  return b.map((part,k) => apply(a[k],part,k));
}
const all = make(18), face = all.map(m => m/3|0), inv = all.map(m => m+2-2*(m%3));
const second = all.filter(m => face[m]%3 === 0 || m%3 === 1);
const secondIndex = Uint8Array.from(all,m => second.indexOf(m));
const secondFace = Uint8Array.from(second,m => face[m]);
const masksOf = list => list.reduce((a,m) => a | 1<<m, 0);
const legal = make(7, p => all.filter(m => p === 6 || face[m] !== p && face[m] !== p-3));
const allowed = legal.map(masksOf), g1 = masksOf(second);
const allowedSecond = Uint16Array.from(allowed,mask =>
  second.reduce((bits,m,j) => bits | (mask>>>m&1)<<j,0));

function invert(a) {
  return a.map((part,k) => {
    const b = 3-k, out = [];
    part.forEach((v,i) => { out[v>>2] = i*4+(b-(v&3))%b; });
    return out;
  });
}

function symmetry(map,flip) {
  const parts = names.map((ns,k) => {
    const p = [], s = [];
    ns.forEach((n,i) => {
      const image = n.map(f => map[f]);
      p[i] = ids[k][faceSet(image)];
      s[i] = ns[p[i]].indexOf(image[0]);
    });
    return [p,s];
  });
  return [parts,all.map(m => 3*map[face[m]]+(flip ? inv[m] : m)%3)];
}

const [axis, turnAxis] = symmetry([1,2,0,4,5,3]);
function rotate(a, rotation=axis) {
  return a.map((part,k) => {
    const b = 3-k, [p,s] = rotation[k], out = [];
    part.forEach((v,i) => {
      const j = v>>2;
      out[p[i]] = p[j]*4+((v&3)+s[i]-s[j]+b)%b;
    });
    return out;
  });
}

// U cycles slots 0–3 for both corners and edges. The half turn around R/L
// yields D, and the diagonal rotation yields the other faces in URFDLB order.
const quarterU = [8,12].map(n => make(n,i => 4*(i < 4 ? (i+3)%4 : i)));
const moves = [];
for (let q of [quarterU,rotate(quarterU,symmetry([3,1,5,0,4,2])[0])]) {
  for (let i = 0; i < 3; i++, q = rotate(q)) {
    const h = multiply(q,q);
    moves.push(q,h,multiply(h,q));
  }
}

function orient(a,b) {
  let x = 0;
  for (let i = a.length-2; i >= 0; i--) x = x*b+(a[i]&3);
  return x;
}
function unor(x,b,n) {
  let sum = 0;
  const a = make(n-1, () => {
    const d = x%b;
    x = (x-d)/b;
    sum += d;
    return d;
  });
  a.push((b-sum%b)%b);
  return a;
}
function rank(a,start=0,n=a.length) {
  let bits = 0, code = 0;
  for (let i = 0; i < n; i++) {
    const p = a[start+i];
    code = code*(i+1)+counts[bits>>>p];
    bits |= 1<<p;
  }
  return code;
}
function unrank(x,n) {
  const a = [];
  let bits = (1<<n)-1;
  for (let i = n-1; i >= 0; i--) {
    let skip = i-x%(i+1), b = bits;
    x = x/(i+1)|0;
    while (skip--) b &= b-1;
    a[i] = low(b);
    bits ^= b & -b;
  }
  return a;
}
const subsets = make(4096).filter(x => counts[x] === 4);
const subsetIndex = new Uint16Array(4096);
subsets.forEach((x,i) => { subsetIndex[x] = i; });
function subset(a, min) {
  return subsetIndex[a.reduce((x,v,i) => x | (+(v>=min)<<i),0)];
}

// Generate a coordinate transition table from its representative and action.
function table(n, decode, transition, choices=all, result=new Uint16Array(n*choices.length)) {
  const width = choices.length;
  for (let i = 0; i < n; i++) {
    const a = decode(i), row = i*width;
    for (let j = 0; j < width; j++) {
      const m = choices[j];
      result[row+j] = transition(a,moves[m],m);
    }
  }
  return result;
}
function orientations(k,a,b) {
  const base = 3-k;
  const move = b[k];
  let code = 0;
  for (let i = move.length-2; i >= 0; i--) {
    const v = move[i];
    code = code*base + (a[v>>2]+(v&3))%base;
  }
  return code;
}
const T = table(2187,i => unor(i,3,8), (a,b) => orientations(0,a,b),all,shared.T);
const F = table(2048,i => unor(i,2,12),(a,b) => orientations(1,a,b));
const permutation = part => part.map(v => v>>2);
const movePerms = moves.map(cube => cube.map(permutation));
function maskRank(mask,perm,n=perm.length) {
  let x = 0;
  for (let i = 0; i < n; i++) x |= (mask>>perm[i]&1)<<i;
  return subsetIndex[x];
}
function masks(n,k,choices) {
  return table(n,i => subsets[i],(a,_,m) => maskRank(a,movePerms[m][k],n === 70 ? 8 : 12),choices);
}
// Store packed edge transitions directly into their shared views.
const flipMoves = shared.F, sliceMoves = shared.S;
F.forEach((value,i) => { flipMoves[i] = value << 12; });
masks(495,1).forEach((value,i) => { sliceMoves[i] = value << 23; });
function perms(n,k,start,choices,destination) {
  return table(n === 4 ? 24 : 40320, i => unrank(i,n), (a,b) => {
    const p = b[k];
    let used = 0, code = 0;
    for (let i = 0; i < n; i++) {
      const v = a[(p[i+start]>>2)-start];
      code = code*(i+1)+counts[used>>>v];
      used |= 1<<v;
    }
    return code;
  },choices,destination);
}
const C = perms(8,0,0,all,shared.C), E = perms(8,1,0,second,shared.E), P = perms(4,1,8,second,shared.P);
const cornerSecond = shared.C2;
for (let i = 0; i < 40320; i++) {
  for (let j = 0; j < 10; j++) cornerSecond[i*10+j] = C[i*18+second[j]];
}
function inverseRank(n,result) {
  for (let i = 0; i < result.length; i++) {
  const a = [];
  unrank(i,n).forEach((v,j) => { a[v] = j; });
    result[i] = rank(a);
  }
  return result;
}
const IP = inverseRank(8,shared.IP), IS = inverseRank(4,shared.IS);
const top = shared.TOP;
for (let i = 0; i < top.length; i++) {
  const p = unrank(i,8);
  let mask = 0;
  for (let j = 0; j < 8; j++) mask |= (p[j]>>>2)<<j;
  top[i] = 69-subsetIndex[mask];
}

function pair(a,b,width,dist) {
  // These small temporary action tables occupy phase-one scratch after its queue.
  if (b.buffer !== linear) {
    const scratch = new Uint16Array(linear, 12_000_000, b.length);
    scratch.set(b);
    b = scratch;
  }
  dist.fill(255);
  wasm.pair_distances(a.byteOffset,b.byteOffset,dist.byteOffset,width);
  return dist;
}
const cs = pair(cornerSecond,P,24,shared.CS), es = pair(E,P,24,shared.ES);
const cj = pair(cornerSecond,masks(70,1,second),70,shared.CJ), ej = pair(E,masks(70,0,second),70,shared.EJ);
pair(cornerSecond,new Uint16Array(10),1,shared.CD);

const sym = make(16,i => {
  const b = 1+(i>>3);
  const map = [0,b,3-b].map((f,j) => f+(i>>j&1)*3);
  return symmetry([...map,...map.map(f => (f+3)%6)],counts[i]&1);
});
const sm = shared.SM;
sm.set(sym.flatMap(s => s[1]));
const undo = make(16,k => k&8 ? (k&9)|(k&2)<<1|(k&4)>>1 : k);
const st = shared.ST;
{
  const twistDigits = make(2187,t => unor(t,3,8));
  for (let k = 0; k < 16; k++) {
    const [[p]] = sym[k][0], sign = 1-2*(counts[k]&1);
    const weight = p.map(i => i === 7 ? 0 : 3**i);
    const offset = k*2187;
    for (let t = 0; t < 2187; t++) {
      const digits = twistDigits[t];
      let code = 0;
      for (let j = 0; j < 8; j++) code += weight[j]*((3+sign*digits[j])%3);
      st[offset+t] = code;
    }
  }
}
function permute(x,p) {
  let y = 0;
  for (let i = 0; i < p.length; i++) y |= (x>>i&1)<<p[i];
  return y;
}
const classes = shared.CLASSES.fill(0xffffffff);
const reps = [], fixes = [];
{
  const sf = sym.map(([[,[p]]]) => Uint16Array.from(make(2048,i => permute(i | (counts[i]&1)<<11,p)&2047)));
  const ss = sym.map(([[,[p]]],k) => Uint32Array.from(subsets,mask => {
    const next = permute(mask,p);
    return subsetIndex[next]*2048 ^ (k&8 ? (next^3840)&2047 : 0);
  }));
  for (let x = 0; x < classes.length; x++) {
    if (classes[x] !== 0xffffffff) continue;
    const row = reps.push(x)-1;
    let mask = 0;
    for (let k = 0; k < 16; k++) {
      const y = ss[k][x>>11]^sf[k][x&2047];
      classes[y] = (row*2187<<4)+undo[k];
      if (k && y === x) mask |= 1<<k;
    }
    fixes.push(mask);
  }
}
const home = 494<<23;
const depthLimit = 9;
const phaseCodes = shared.PC.subarray(0,reps.length*2187);
const phaseDepth = code => code*205>>>12;

function buildPhaseOne() {
  if (reps.length > shared.FIXES.length) throw Error('Phase-one class allocation exceeded');
  phaseCodes.fill(255);
  const cornerMoves = shared.CORNER_BFS;
  for (let k = 0; k < 16; k++) {
    for (let m = 0; m < 18; m++) {
      const off = (k*18+m)*2187;
      for (let t = 0; t < 2187; t++) cornerMoves[off+t] = st[k*2187+T[t*18+m]];
    }
  }

  const cornerSym = sym.map(s => s[0][0][0]);
  for (let a = 0; a < 16; a++) {
    for (let b = 0; b < 16; b++) {
      shared.COMPOSED[a*16+b] = cornerSym.findIndex(c => c.every((v,j) => v === cornerSym[a][cornerSym[b][j]]));
    }
  }
  for (let r = 0; r < reps.length; r++) {
    for (let m = 0; m < 18; m++) shared.TRANSITIONS[r*18+m] = classes[moved(reps[r]<<12,m)>>>12];
  }

  for (let i = 0; i < shared.CANON.length; i++) {
    const turn = (i/192|0)*18+(i/64|0)%3*6;
    let row = 0;
    for (let mask = i&63; mask; mask &= mask-1) row |= 1<<sm[turn+low(mask)];
    shared.CANON[i] = row;
  }
  shared.FIXES.set(fixes);
  shared.INV.set(inv);
  shared.UNDO.set(undo);
  // Unseen states acquire this move. A second distinct reducer marks a tie.
  // Shallower depths, existing ties, and repeated moves keep their code.
  const updates = new Uint8Array(linear, terminalUpdate, terminalUpdateBytes);
  for (let move = 0; move < 18; move++) {
    const code = 180 + move, row = move * 256;
    for (let old = 0; old < 255; old++) {
      updates[row + old] = old >= 180 && old < 198 && old !== code ? 198 : old;
    }
    updates[row + 255] = code;
  }
  wasm.build_phase_one(reps.length);
  updates.fill(0);
}

function key(x) {
  const c = classes[x>>>12];
  return (c>>>4)+st[(c&15)*2187+(x&4095)];
}
function phaseCode(x) {
  return phaseCodes[key(x)];
}
function moved(x,m) {
  return T[(x&4095)*18+m] | flipMoves[(x>>>12&2047)*18+m] | sliceMoves[(x>>>23)*18+m];
}
function pack(t,f,s) {
  return t | f<<12 | s<<23;
}
function coords(a) {
  return pack(orient(a[0],3),orient(a[1],2),subset(a[1],32));
}
const reducing = wasm.reducers;
buildPhaseOne();

const path = shared.PATH;
const searchCap = 235_000_000;
const rescueCap = Math.round(searchCap*70/100);
const probeCap = Math.round(searchCap*3/130);
// The charged count is cap - remainingWork, including across cap changes.
let remainingWork = searchCap, cap = searchCap;
function setCap(next) {
  remainingWork += next-cap;
  cap = next;
}

function phaseTwo(c,e,p,d,last,at) {
  const end = wasm.seed_two(c,e,p,d,at,remainingWork);
  remainingWork = wasm.work_left();
  return end;
}

// A six-move premove word fits in thirty bits, with the first move highest.
const axisTurnOne = Uint8Array.from(turnAxis);
const axisTurnTwo = Uint8Array.from(turnAxis,m => turnAxis[m]);
const turns = [all,axisTurnOne,axisTurnTwo];
shared.FACE.set(face);
shared.SECOND.set(second);
shared.SECOND_FACE.set(secondFace);
shared.SECOND_INDEX.set(secondIndex);
shared.LEGAL.set(allowed);
shared.LEGAL2.set(allowedSecond);
shared.ROT1.set(axisTurnOne);
shared.ROT2.set(axisTurnTwo);
shared.PRE1[0] = home;
shared.PRE2[0] = home;
let nextMap;

function edgeRanks(part) {
  const p = permutation(part);
  return [rank(p.slice(0,8)),rank(p.slice(8))];
}
const cornerRank = a => rank(permutation(a[0]));
function makeViews(root) {
  const views = [];
  for (let i = 0; i < 2; i++) {
    let a = i ? invert(root) : root;
    for (let k = 0; k < 3; k++, a = rotate(a)) {
      views.push({cube:a, x:coords(a), c:cornerRank(a), k, inverse:i, maps:null});
    }
  }
  return views;
}
// Bit-pack all eight corner orientations for the right action. The
// phase-one coordinate itself still uses the seven base-three digits.
const twists = new Uint16Array(2187);
for (let i = 0; i < 2187; i++) {
  let x = i, sum = 0, word = 0;
  for (let j = 0; j < 7; j++) {
    const trit = x%3;
    word |= trit<<(j*2);
    x = x/3|0;
    sum += trit;
  }
  twists[i] = word | ((24-sum)%3)<<14;
}
function rightMaps(view) {
  if (view.maps) return view.maps;
  const [corners,edges] = view.cube, perm = permutation(edges);
  const address = rightMapBase + nextMap++*rightMapStride;
  const t = new Uint16Array(linear,address,2187), f = new Uint32Array(linear,address+4376,2048);
  const s = new Uint32Array(linear,address+12568,495);
  for (let i = 0; i < 2187; i++) {
    let n = 0;
    for (let j = 6; j >= 0; j--) {
      const p = corners[j];
      n = 3*n+((twists[i] >>> (p>>1&~1)&3)+(p&3))%3;
    }
    t[i] = n;
  }
  for (let i = 0; i < 2048; i++) {
    const x = i | (counts[i]&1)<<11;
    let n = 0;
    for (let j = 0; j < 11; j++) {
      const p = edges[j];
      n |= ((x >>> (p>>2) ^ p)&1)<<j;
    }
    f[i] = n<<12;
  }
  for (let i = 0; i < 495; i++) s[i] = maskRank(subsets[i],perm)<<23;
  return view.maps = address;
}
function normalize(route) {
  const result = [];
  for (let i = 0; i < route.length;) {
    const k = face[route[i]]%3;
    let a = 0, b = 0;
    do {
      const m = route[i++];
      if (face[m] < 3) a += m%3+1;
      else b += m%3+1;
    } while (i < route.length && face[route[i]]%3 === k);
    if (a%4) result.push(k*3+a%4-1);
    if (b%4) result.push((k+3)*3+b%4-1);
  }
  return result;
}
function answer(view, end, w, b, alt) {
  const route = Array.from(path.subarray(0,end));
  for (let i = b-1; i >= 0; i--) {
    const m = w>>>(i*5)&31;
    route.push(alt && i === b-1 ? inv[m] : m);
  }
  const undoTurns = turns[(3-view.k)%3];
  const result = route.map(m => undoTurns[m]);
  return normalize(view.inverse ? result.reverse().map(m => inv[m]) : result);
}

// Slots for all three axes share the kernel's coordinate space.
shared.EDGE_MOVES.set(movePerms.flatMap(move => {
  const perm = move[1];
  const changed = all.slice(0,12).filter(i => perm[i] !== i);
  return [...changed,...changed.map(i => perm[i])];
}));

function split(views,i,a,b,limit,upto) {
  const target = limit-b;
  if (a > target && !upto) return;
  const d = Math.min(a,target), extra = Math.max(0,d-8), margin = target-d;
  const cross = d > 5 && 5+margin <= depthLimit;
  const v = views[i];
  let axis1, axis2;
  if (cross) {
    axis1 = views[i-v.k+(v.k+1)%3];
    axis2 = views[i-v.k+(v.k+2)%3];
  }
  const maps1 = cross && b ? rightMaps(axis1) : 0;
  const maps2 = cross && b ? rightMaps(axis2) : 0;
  const maps = rightMaps(v);
  for (let j = 0; j < 12; j++) shared.ROOT_EDGE[j] = v.cube[1][j]>>2;
  const found = wasm.split(v.x,v.c,b,target,upto,cross,axis1?.x ?? 0,axis2?.x ?? 0,
    maps,maps1,maps2,extra,d-extra,margin,remainingWork);
  remainingWork = wasm.work_left();
  return found < 0 ? null : answer(v,found&63,wasm.word_used(),b,found&64);
}

function seed(v,limit) {
  const route = [];
  function enter(x,last,left) {
    if (!left) {
      let r = phaseCode(x);
      if (r >= 9*20) return false;
      while (r) {
        const mask = reducing(x,r-phaseDepth(r)*20);
        const m = low(mask&allowed[last] || mask);
        route.push(m);
        x = moved(x,m);
        last = face[m];
        remainingWork--;
        r = phaseCode(x);
      }
      return true;
    }
    for (const m of legal[last]) {
      route.push(m);
      if (enter(moved(x,m),face[m],left-1)) return true;
      route.pop();
    }
    return false;
  }
  for (let d = 0; !enter(v.x,6,d); d++);
  let x = v.cube;
  route.forEach(m => { x = multiply(x,moves[m]); });
  const c = cornerRank(x), [e,p] = edgeRanks(x[1]);
  path.set(route);
  for (let d = Math.max(cs[c*24+p],es[e*24+p],cj[c*70+top[e]],ej[e*70+top[c]]); d+route.length <= limit; d++) {
    const end = phaseTwo(c,e,p,d,6,route.length);
    if (end >= 0) return answer(v,end,0,0,false);
  }
}
function solve(jobs) {
  nextMap = 0;
  setCap(searchCap);
  for (const job of jobs) {
    job.closed = [];
    job.views = makeViews(job.cube);
    job.lower = Math.max(...job.views.map(v => Math.min(depthLimit+1,phaseDepth(phaseCode(v.x)))));
    for (const v of job.views) {
      // A seed can charge up to eight greedy phase-one moves before phase two.
      if (remainingWork < 8) break;
      const route = seed(v,job.answer ? job.answer.length-1 : 48);
      if (route) job.answer = route;
    }
    if (!job.answer) throw Error('Search budget exhausted during seeding');
  }

  function search(job,a,b,upto,s,bound) {
    for (let i = 0; i < 6 && remainingWork > 0; i++) {
      if (job.closed[s]>>i&1) continue;
      const route = split(job.views,i,a,b,bound,upto);
      if (route) {
        job.answer = route;
        break;
      }
      if (remainingWork > 0) job.closed[s] |= 1<<i;
    }
  }
  function advance(a,b,upto,s,min) {
    const active = jobs.filter(j => j.answer.length >= min && j.answer.length > j.lower)
      .sort((l,r) => r.answer.length-l.answer.length);
    for (const job of active) {
      search(job,a,b,upto,s,Math.min(18,job.answer.length-1));
    }
  }
  function wave(k,min) {
    const promote = k === 14 && min === 18;
    for (let slot = Math.min(k-8,6); slot >= 0; slot--) {
      if (!promote && k === 14 && slot === 6 || promote && slot === 1) continue;
      const b = promote && slot === 6 ? 1 : slot;
      const shortWindow = k === 12 && b === 4 || k === 14 && b === 0 && min === 18;
      const gate = shortWindow ? 16 : min;
      advance(k-b,b,k-b===8,k*8+b,gate);
    }
    // Skip the low-yield six-premove search for 17-move incumbents.
    if (k === 12 || k === 13) advance(k-5,k-7,true,k*8+7,k === 13 ? Math.max(min,18) : min);
  }
  // Limit the early pass to one sixth of the total cap after seeding.
  setCap(Math.round(searchCap/6));
  for (let k = 8; k <= 11 && remainingWork > 0; k++) wave(k,14);
  // An early hit can leave its window open at a shorter target.
  for (const job of jobs) {
    if (job.answer.length === 16 && job.answer.length > job.lower) {
      search(job,8,2,true,10*8+2,15);
    }
  }
  if (remainingWork > 0) wave(12,17);
  setCap(searchCap);

  // Give every long incumbent a separate work allowance before deep windows.
  // A 19-move probe can accept an improvement the normal 18-move search rejects.
  for (const job of jobs) {
    if (job.answer.length <= 19) continue;
    setCap(Math.min(rescueCap,cap-remainingWork+probeCap));
    for (let k = 11; k <= 13 && job.answer.length > 19 && remainingWork > 0; k++) {
      for (let b = 0; b <= Math.min(k-8,5) && job.answer.length > 19 && remainingWork > 0; b++) {
        search(job,k-b,b,k-b===8,k*8+b+160,19);
      }
    }
  }

  setCap(rescueCap);
  for (let k = 13; k <= 14 && remainingWork > 0; k++) wave(k,19);
  setCap(searchCap);
  for (let k = 13; k <= 18 && remainingWork > 0; k++) wave(k,k === 13 ? 17 : 18);
}

const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const jobs = fs.readdirSync(input).sort().map(id => ({id,cube:parse(fs.readFileSync(input+'/'+id+'/cube.txt','utf8'))}));
solve(jobs);
for (const {id,answer:moves} of jobs) {
  const dir = output+'/'+id;
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(dir+'/solution.txt',moves.map(m => faces[face[m]]+['','2',"'"][m%3]).join(' ')+'\n');
}
