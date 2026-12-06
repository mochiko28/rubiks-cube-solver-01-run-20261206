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

function distances(wide,narrow,cols) {
  const dist = new Uint8Array(wide.length/18*cols).fill(255);
  const queue = new Uint32Array(dist.length);
  let tail = 1;
  dist[0] = 0;
  for (let head = 0; head < tail; head++) {
    const state = queue[head], row = (state/cols|0)*18;
    const col = state%cols*18, depth = dist[state]+1;
    for (const m of phase2) {
      const next = wide[row+m]*cols+narrow[col+m];
      if (dist[next] === 255) {
        dist[next] = depth;
        queue[tail++] = next;
      }
    }
  }
  return dist;
}
const cornerSlice = distances(cp,sp,24);
const edgeSlice = distances(ep,sp,24);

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
  return Math.max(cornerSlice[p*24+s],edgeSlice[e*24+s]);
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
// Assemble the integer kernels from symbolic WebAssembly instructions.
function wasmKernels(memory, addresses, functions) {
  function unsigned(n) {
    const bytes = [];
    while (n > 127) {
      bytes.push(n & 127 | 128);
      n >>>= 7;
    }
    return [...bytes,n];
  }
  function signed(n) {
    const bytes = [];
    while (n < -64 || n >= 64) {
      bytes.push(n & 127 | 128);
      n >>= 7;
    }
    return [...bytes,n & 127];
  }
  const vec = items => [...unsigned(items.length),...items.flat()];
  const section = (id,bytes) => [id,...unsigned(bytes.length),...bytes];
  const name = s => vec([...s].map(c => c.charCodeAt(0)));
  const simple = {
    end:11, else:5, ret:15, drop:26,
    eqz:69, eq:70, ne:71, lt:73, gt:75, le:77, ge:79,
    clz:103, ctz:104, pop:105, '+':106, '-':107, '*':108, '/':110,
    '%':112, '&':113, '|':114, '^':115, '<<':116, '>>':118,
    fadd:160, trunc64:177, wrap:167, shr64:136, ext64:173
  };
  const mem = {ld8:[45,0],ld16:[47,1],ld:[40,2],ldf:[43,3],st8:[58,0],st16:[59,1],st:[54,2]};
  const keys = Object.keys(functions);
  const types = [], bodies = [], exports = [];
  for (const [key,[params,locals,code]] of Object.entries(functions)) {
    const names = [...params.split(' ').filter(Boolean),...locals.split(' ').filter(Boolean)];
    const arity = params ? params.split(' ').length : 0;
    types.push([96,...vec(Array(arity).fill(127)),1,127]);
    exports.push([...name(key),0,...unsigned(exports.length)]);
    const wide = names.at(-1) === 'packed';
    const bytes = names.length === arity ? [0] : wide
      ? [2,...unsigned(names.length-arity-1),127,1,126]
      : [1,...unsigned(names.length-arity),127];
    for (const token of code.trim().split(/\s+/)) {
      const [op,offset] = token.split(':');
      const sigil = op[0], arg = op.slice(1);
      if (op in simple) bytes.push(simple[op]);
      else if (op in mem) bytes.push(...mem[op],...unsigned(addresses[offset] ?? 0));
      else if (op === 'block' || op === 'loop' || op === 'if') bytes.push({block:2,loop:3,if:4}[op],64);
      else if (op === 'br' || op === 'brif') bytes.push(op === 'br' ? 12 : 13,+offset);
      else if (sigil === '@') bytes.push(16,...unsigned(keys.indexOf(arg)));
      else if (sigil === '#') bytes.push(65,...signed(addresses[arg]));
      else if ('$=~'.includes(sigil)) {
        const i = names.indexOf(arg);
        if (i < 0) throw new Error('Unknown WebAssembly local '+arg);
        bytes.push({'$':32,'=':33,'~':34}[sigil],...unsigned(i));
      } else if (Number.isInteger(+op)) bytes.push(65,...signed(+op));
      else throw new Error('Unknown WebAssembly instruction '+op);
    }
    bytes.push(11);
    bodies.push([...unsigned(bytes.length),...bytes]);
  }
  return new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from([
    0,97,115,109,1,0,0,0,
    ...section(1,vec(types)),
    ...section(2,vec([[...name('w'),...name('mem'),2,0,0]])),
    ...section(3,vec(keys.map((_,i) => unsigned(i)))),
    ...section(7,vec(exports)), ...section(10,vec(bodies))
  ])),{w:{mem:memory}}).exports;
}

const kernelMemory = new WebAssembly.Memory({initial: 3584, maximum: 3584});
const kernelAddr = { counters:0, savedDepth:4, route:16, frames:64 };
let kernelEnd = 64+40*72;
function kernelTable(name, data, Type = data.constructor) {
  const length = typeof data === 'number' ? data : data.length;
  kernelEnd = (kernelEnd+7)&~7;
  const table = new Type(kernelMemory.buffer,kernelEnd,length);
  kernelAddr[name] = kernelEnd;
  kernelEnd += table.byteLength;
  if (typeof data !== 'number') table.set(data);
  return table;
}

function buildPattern(name, rows, syms, stabilizers, home, lastLayer, backwards) {
  const entries = rows.length/18;
  const dist = kernelTable(name,entries*2187,Uint8Array).fill(0);
  // Reuse the frontier scratch space once the pattern is complete.
  const restore = kernelEnd;
  kernelTable('rows',rows);
  kernelTable('turnSym',syms);
  kernelTable('angles',2187,Uint16Array);
  kernelTable('active',entries,Uint8Array).fill(0);
  kernelTable('fix',Uint16Array.from({length:entries},(_,i) =>
    stabilizers[i]?.reduce((mask,s) => mask|1<<s,0) ?? 0));
  kernelTable('bfsSym',symTwist);
  kernelTable('turns',phaseTwist);
  kernelAddr.entries = entries;
  const code = wasmKernels(kernelMemory,kernelAddr,{
    layer: ['depth backward','row start count t m offset target sym j next x fixes n written',`
      block loop
        $row #entries ge brif:1
        block
          $backward eqz if $row ld8:active $depth lt brif:1 end
          0 =count
          0 =t
          block loop
            $t 2187 ge brif:1
            $start $t + ld8:${name} =n
            $backward if
              $n eqz =n
            else
              $n $depth eq =n
            end
            $n if
              $count 1 << $t st16:angles
              $count 1 + =count
            end
            $t 1 + =t
            br:0
          end end
          0 =m
          block loop
            $m 18 ge $count eqz | brif:1
            $row 18 * $m + 2 << ~offset ld:rows =target
            $offset ld:turnSym =sym
            $target 2187 / =x
            $x 1 << ld16:fix =fixes
            0 =j
            0 =next
            block loop
              $j $count ge brif:1
              $j 1 << ld16:angles =t
              $sym $t + 1 << ld16:turns =n
              $target $n + ld8:${name} =offset
              $backward if
                $offset $depth eq if
                  $start $t + $depth 1 + st8:${name}
                  $written 1 + =written
                else
                  $next 1 << $t st16:angles
                  $next 1 + =next
                end
              else
                $offset eqz if
                  $target $n + $depth 1 + st8:${name}
                  $x $depth 1 + st8:active
                  $written 1 + =written
                  $fixes =t
                  block loop
                    $t eqz brif:1
                    $t ctz 2187 * $n + 1 << ld16:bfsSym $target + ~offset
                    ld8:${name} eqz if
                      $offset $depth 1 + st8:${name}
                      $written 1 + =written
                    end
                    $t $t 1 - & =t
                    br:0
                  end end
                end
              end
              $j 1 + =j
              br:0
            end end
            $backward if $next =count end
            $m 1 + =m
            br:0
          end end
        end
        $row 1 + =row
        $start 2187 + =start
        br:0
      end end
      $written
    `]
  });
  new Uint8Array(kernelMemory.buffer,kernelAddr.active,entries)[home] = 1;
  dist[home*2187] = 1;
  let seen = 1;
  for (let d = 1; d <= lastLayer && seen < dist.length; d++) {
    const backwardsLayer = d >= backwards;
    const added = code.layer(d,backwardsLayer);
    if (!added) break;
    seen += added;
  }
  kernelEnd = restore;
  return dist;
}

const cornerDist = buildPattern('corner',cornerRow,
  Uint32Array.from(cornerSymRow,(x,i) => x+(i%18)*16*2187),cornerStabilizers,0,15,10);
function cornerH(p,t) {
  return cornerDist[permClass[p]*2187+symTwist[permSym[p]*2187+t]]-1;
}
const phaseDist = packPhase(buildPattern('phase',fsRows,fsSyms,phaseStabilizers,fsClass[homeSlice<<11]>>4,10,10));
// Distances use one-based codes. Two-bit buckets cover <=8, 9, 10, and >=11.
function packPhase(raw) {
  const last = Math.ceil(raw.length/4);
  const hot = new Uint8Array(last);
  for (let i = 0; i < last; i++) {
    const j = i*4;
    const a = raw[j] || 12, b = raw[j+1] || 12, c = raw[j+2] || 12, d = raw[j+3] || 12;
    hot[i] = Math.max(0,a-9) | Math.max(0,b-9)<<2 | Math.max(0,c-9)<<4 | Math.max(0,d-9)<<6;
    raw[i*2] = a | b<<4;
    raw[i*2+1] = c | d<<4;
  }
  kernelEnd = kernelAddr.phase + last*2;
  kernelTable('packed',hot);
  return raw.subarray(0,last*2);
}
const sliceBits = Uint32Array.from(sl, s => s << 11);
for (let i = 0; i < fsClass.length; i++) fsClass[i] = (fsClass[i] >> 4) * 2187 * 16 + (fsClass[i] & 15);
function jointH(t,fs) {
  const x = fsClass[fs];
  const i = (x>>>4)+symTwist[(x&15)*2187+t];
  return phaseDist[i>>1] >> ((i&1)*4) & 15;
}
function fullH(t,f,s) {
  return jointH(t,(s<<11)|f)-1;
}

function coords(cube) {
  return [orient(cube[1],3), orient(cube[3],2), slice(cube[2])];
}

const optimalNodeBudget = 76_000_000;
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
  if (fullH(t,f,s) > d) return false;
  if (d === 0) return true;
  for (const m of legal[last]) {
    path[at] = m;
    if (firstPhase(twist[t*18+m],flip[f*18+m],sl[s*18+m],d-1,m/3|0,at+1)) return true;
  }
  return false;
}
function fallback(cube) {
  const [t,f,s] = coords(cube);
  let a = fullH(t,f,s);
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
for (let a = 0; a < axes.length; a++) {
  const [, [p,shift]] = axes[a];
  const table = kernelTable('inverse'+a,4*24**3,Uint32Array);
  for (let group = 0; group < 4; group++) {
    const bits = identity(3).map(i => identity(24).map(code => {
      const j = group*3+i, piece = code>>1;
      const ori = (code&1) ^ shift[j] ^ shift[piece];
      return ((ori << p[j]) & 2047) | (p[piece]>=8 ? 1 << (p[j]+11) : 0);
    }));
    const offset = group*24**3;
    for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) for (let c = 0; c < 24; c++) {
      table[offset+edgeCode(a,b,c)] = bits[0][a] | bits[1][b] | bits[2][c];
    }
  }
}
// Inverse twist contributions depend only on the pieces in each position block.
const invLow = kernelTable('low',4096*81,Float64Array);
const invHigh = kernelTable('high',512*27,Float64Array);
const invLast = kernelTable('last',8*3,Float64Array);
const inverseBlocks = kernelTable('parts',40320,Uint32Array);
const lastTwist = Uint8Array.from(identity(2187),t => unor(t,8,3)[7]);
const contribution = identity(8).map(i => identity(8).map(piece => identity(3).map(o => {
  let packed = 0;
  for (let a = 0; a < 3; a++) {
    const [pos,shift] = axes[a][0], j = pos[piece];
    if (j !== 7) packed += ((shift[piece]-shift[i]-o+6)%3) * 3**j * 4096**a;
  }
  return packed;
})));
const lowSeen = new Uint8Array(4096), highSeen = new Uint8Array(512);
const digits = identity(81).map(i => unor(i,8,3));
for (let p = 0; p < 40320; p++) {
  const q = unrank(p,8);
  const low = q[0] | q[1]<<3 | q[2]<<6 | q[3]<<9;
  const high = q[4] | q[5]<<3 | q[6]<<6;
  inverseBlocks[p] = low | high<<12 | q[7]<<21;
  if (!lowSeen[low]) {
    lowSeen[low] = 1;
    const a = contribution[0][q[0]], b = contribution[1][q[1]];
    const c = contribution[2][q[2]], d = contribution[3][q[3]];
    for (let k = 0; k < 81; k++) {
      const o = digits[k];
      invLow[low*81+k] = a[o[0]]+b[o[1]]+c[o[2]]+d[o[3]];
    }
  }
  if (!highSeen[high]) {
    highSeen[high] = 1;
    const a = contribution[4][q[4]], b = contribution[5][q[5]], c = contribution[6][q[6]];
    for (let k = 0; k < 27; k++) {
      const o = digits[k];
      invHigh[high*27+k] = a[o[0]]+b[o[1]]+c[o[2]];
    }
  }
}
for (let i = 0; i < 8; i++) invLast.set(contribution[7][i],i*3);
const phase2Masks = [0,1,2].map(a => all.reduce((mask,m) =>
  mask | ((m%3 === 1 || (m/3|0)%3 === (3-a)%3) ? 1<<m : 0),0));
const FOUND = 1, BUDGET = 2;
const legalMasks = legal.map(list => list.reduce((mask,m) => mask | 1<<m,0));
function makeOptimalSearch() {
  kernelTable('twist',twist);
  kernelTable('flip',flip);
  kernelTable('slice',sliceBits);
  kernelTable('cp',cp);
  kernelTable('edge',edgeNext);
  kernelTable('axis',Uint8Array.from(axisMoves));
  kernelTable('faces',Uint8Array.from(all,m => m/3|0));
  kernelTable('legal',Int32Array.from(legalMasks));
  kernelTable('cornerRow',Uint32Array.from(permClass,(r,p) => r*2187*16+permSym[p]));
  kernelTable('fs',fsClass);
  kernelTable('sym',symTwist);
  kernelTable('edgeMask',maskIndex);
  kernelTable('lastTwist',lastTwist);
  for (let i = 0; i < 3; i++) {
    kernelAddr['avoid'+i] = phase2Masks[i];
  }
  for (let i = 0; i < 4; i++) kernelAddr['home'+i] = edgeHome[i];
  const phase = (t,f,s,m,n) => `
    $${t} 18 * $${m} + 1 << ld16:twist =${t}n
    $${f} 18 * $${m} + 1 << ld16:flip =${f}n
    $${s} 18 * $${m} + 2 << ld:slice =${s}n
    $${t}n $${f}n $${s}n | $depth @joint ~${n} $depth gt brif:0
  `;
  const inverse = i => `
    $an 2 << ld:inverse${i}
    $bn 13824 + 2 << ld:inverse${i} |
    $cn 27648 + 2 << ld:inverse${i} |
    $en 41472 + 2 << ld:inverse${i} | =x
    ${['$lo 4095 &','$lo 12 >> 4095 &','$hi'][i]}
    $x 2047 & $x 11 >> 1 << ld16:edgeMask 11 << | $depth @joint
    ~h${i} $depth gt brif:0
  `;
  const args = 'p t f s u g j v h k a b c e d last at blocked';
  const save = remaining => `
    $at 72 * =x
    ${args.replace('d last at blocked','depth last at mask').split(' ').map((key,i) =>
      `$x ${i*4} + ${key === 'mask' ? remaining+' -1 ^' : '$'+key} st:frames`).join('\n    ')}
  `;
  const wasm = wasmKernels(kernelMemory, kernelAddr, {
    joint: ['t x depth','index',`
      $x 2 << ld:fs =x
      $x 4 >> $x 15 & 2187 * $t + 1 << ld16:sym + =index
      $depth 10 ge if
        $index 2 >> ld8:packed $index 3 & 1 << >> 3 & 9 + ret
      end
      $index 1 >> ld8:phase $index 1 & 2 << >> 15 &
    `],
    walk: [args,
      'moves m n r depth tn fn sn un gn jn vn hn kn f0 f1 f2 pn cr an bn cn en lo hi h0 h1 h2 mask x status packed',`
      $d eqz if
        $a #home0 eq $b #home1 eq & $c #home2 eq & $e #home3 eq & ret
      end
      $d =depth
      $d 1 - =d
      $last 2 << ld:legal $blocked -1 ^ & =moves
      block loop
        $moves eqz brif:1
        $moves ctz =m
        $moves $moves 1 - & =moves
        0 ld:counters 1 - ~r eqz if
          0 0 st:counters
          0 $at st:savedDepth
          ${save('$moves 1 $m << |')}
          2 ret
        end
        0 $r st:counters
        block
          ${phase('t','f','s','m','f0')}
          $p 18 * $m + 1 << ld16:cp ~pn 2 << ld:cornerRow =cr
          $cr 4 >> $cr 15 & 2187 * $tn + 1 << ld16:sym + ld8:corner $depth gt brif:0
          $m ld8:axis ~n ld8:axis =r
          ${phase('u','g','j','n','f1')}
          ${phase('v','h','k','r','f2')}
          $d 0 ne $f0 $depth eq & $f1 $depth eq & $f2 $depth eq & brif:0
          $a 18 * $m + 1 << ld16:edge =an
          $b 18 * $m + 1 << ld16:edge =bn
          $c 18 * $m + 1 << ld16:edge =cn
          $e 18 * $m + 1 << ld16:edge =en
          0 =mask
          $depth 12 le if
            $pn 2 << ld:parts =x
            $x 4095 & 81 * $tn 81 % + 3 << ldf:low
            $x 12 >> 511 & 27 * $tn 81 / + 3 << ldf:high fadd
            $x 21 >> 3 * $tn ld8:lastTwist + 3 << ldf:last fadd
            trunc64 ~packed wrap =lo
            $packed 24 ext64 shr64 wrap =hi
            ${inverse(0).replace('brif:0','brif:1')}
            ${inverse(1).replace('brif:0','brif:1')}
            ${inverse(2).replace('brif:0','brif:1')}
            $h0 $depth eq -1 * #avoid0 &
            $h1 $depth eq -1 * #avoid1 & |
            $h2 $depth eq -1 * #avoid2 & | =mask
          end
          $at $m st8:route
          $pn $tn $fn $sn 11 >> $un $gn $jn 11 >> $vn $hn $kn 11 >>
          $an $bn $cn $en $d $m ld8:faces $at 1 + $mask @walk ~status
          if
            $status 2 eq if ${save('$moves')} end
            $status ret
          end
        end
        br:0
      end end
      0
    `]
  });
  const counter = new Uint32Array(kernelMemory.buffer,kernelAddr.counters,1);
  const route = new Uint8Array(kernelMemory.buffer,kernelAddr.route,path.length);
  const savedDepth = new Uint32Array(kernelMemory.buffer, kernelAddr.savedDepth, 1);
  const frames = new Int32Array(kernelMemory.buffer, kernelAddr.frames, 40*18);
  // Saved frames resume at the first untested child, then unwind through older siblings.
  function run(stack, routePrefix) {
    if (nodes >= limit) return BUDGET;
    if (routePrefix) route.set(routePrefix);
    while (stack.length) {
      const state = stack.pop();
      const count = Math.min(0xffffffff,limit-nodes);
      counter[0] = count;
      const status = wasm.walk(...state);
      nodes += count-counter[0];
      if (status === FOUND) {
        path.set(route);
        return FOUND;
      }
      if (status === BUDGET) {
        for (let at = state[16]; at <= savedDepth[0]; at++) {
          const saved = frames.slice(at*18,at*18+18);
          if (saved[17] !== -1) stack.push(saved);
        }
        return BUDGET;
      }
    }
    return 0;
  }
  return {run, route};
}
const kernelSearch = makeOptimalSearch();
function search(...state) { return kernelSearch.run([state]); }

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

// Shorten a bounded window of a valid incumbent before considering whole-cube proofs.
function shorten(answer) {
  const solved = [identity(8),Array(8).fill(0),identity(12),Array(12).fill(0)];
  windows: for (let first = 0; first+8 <= answer.length; first++) {
    let cube = solved;
    for (let last = first; last < Math.min(first+14,answer.length); last++) {
      cube = multiply(cube,moves[answer[last]]);
      const width = last-first+1;
      if (width < 8) continue;
      const {state,lower} = roots(cube);
      limit = nodes+Math.min(60_000,350*(width-7)**3);
      for (let d = lower; d < width; d++) {
        const status = search(...state,d,6,0,0);
        if (status === BUDGET) break;
        if (status === FOUND) {
          answer = normalize([...answer.slice(0,first),...path.slice(0,d).reverse().map(inverseMove),
            ...answer.slice(last+1)]);
          first = Math.max(-1,first-4);
          continue windows;
        }
      }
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
  const incumbent = normalize(improve(cube,normalize(fallback(cube))));
  const answer = shorten(incumbent);
  return {id,answer,...roots(cube),proven:false,priority:incumbent.length-answer.length};
});
// Give each active threshold a turn before spending another slice on its proof.
const stop = nodes+optimalNodeBudget;
for (const job of jobs) {
  job.depth = job.lower;
  job.weight = 0;
  job.lastNodes = job.iterationNodes = 0;
}
for (;;) {
  if (nodes >= stop) break;
  let next, best = Infinity;
  for (const job of jobs) {
    if (job.proven || job.depth > 18) continue;
    if (job.depth >= job.answer.length) {
      job.proven = true;
      continue;
    }
    const cost = job.depth >= 16 ? 0.10*(Math.log2(job.lastNodes+1)-(4*job.depth-43)) : 0;
    const rank = job.depth+cost-0.48*(job.answer.length-job.depth+0.75*job.priority)+job.weight;
    if (rank < best) {
      next = job;
      best = rank;
    }
  }
  if (!next) break;
  const d = next.depth;
  next.stack ??= [[...next.state,d,6,0,0]];
  limit = Math.min(stop,nodes+(d < 16 ? 6_000_000 : 8_000_000));
  const before = nodes;
  const status = kernelSearch.run(next.stack,next.route);
  next.iterationNodes += nodes-before;
  if (status === BUDGET) {
    next.route = kernelSearch.route.slice();
    next.weight += 0.18;
    continue;
  }
  next.stack = next.route = undefined;
  next.weight = 0;
  next.lastNodes = next.iterationNodes;
  next.iterationNodes = 0;
  if (status === FOUND) next.answer = path.slice(0,d);
  next.depth++;
  if (status === FOUND || next.depth === next.answer.length) next.proven = true;
}
let fallbacks = 0;
for (const {id,answer,proven} of jobs.sort((a,b) => a.id.localeCompare(b.id))) {
  fallbacks += +!proven;
  const text = Array.from(answer, m => faces[m/3|0]+['','2',"'"][m%3]).join(' ');
  mkdirSync(join(output,id),{recursive:true});
  writeFileSync(join(output,id,'solution.txt'),text+'\n');
}
console.error('cube-stats '+JSON.stringify({nodes,fallback:fallbacks}));
