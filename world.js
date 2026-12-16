// Voxel world: terrain generation, chunk storage, meshing, raycasting and collision.
// Pure logic (no DOM, no Three.js) so it can be tested in Node.

import {
  AIR, GRASS, DIRT, STONE, SAND, LOG, LEAVES, GLASS, SNOW,
  BLOCKS, tileRect, isOpaque,
} from './blocks.js';

export const CS = 16;          // chunk width/depth in blocks
export const CH = 64;          // world height in blocks
export const SEA_LEVEL = 19;   // at or below this the surface is sand
export const SNOW_LINE = 37;   // at or above this the surface is snow
const LAYER = CS * CS;

export const chunkKey = (cx, cz) => (cx & 0xffff) * 65536 + (cz & 0xffff);

// ---------- noise ----------
function hash2(x, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x, z, seed) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const a = hash2(xi, zi, seed), b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed), d = hash2(xi + 1, zi + 1, seed);
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, z, seed) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < 4; o++) {
    sum += amp * vnoise(x * freq, z * freq, seed + o * 101);
    norm += amp; amp *= 0.5; freq *= 2;
  }
  return sum / norm;
}

function scanMaxY(data) {
  for (let y = CH - 1; y >= 0; y--) {
    const base = y * LAYER;
    for (let i = 0; i < LAYER; i++) if (data[base + i] !== AIR) return y;
  }
  return 0;
}

// ---------- world ----------
export class World {
  constructor(seed = 1337) {
    this.seed = seed | 0;
    this.chunks = new Map();   // key -> { cx, cz, data, maxY }
    this.edits = new Map();    // key -> { cx, cz, blocks: Map(index -> id) }
    this.dirty = new Map();    // key -> [cx, cz] chunks that need a re-mesh
    this._lastKey = -1;
    this._last = null;
  }

  heightAt(x, z) {
    const s = this.seed;
    const n = fbm(x * 0.011, z * 0.011, s);
    const d = fbm(x * 0.07, z * 0.07, s + 7) - 0.5;
    const h = Math.floor(25 + (n - 0.5) * 80 + d * 5);
    return Math.max(3, Math.min(CH - 12, h));
  }

  getChunk(cx, cz) {
    const key = chunkKey(cx, cz);
    if (this._last && this._lastKey === key) return this._last;
    let c = this.chunks.get(key);
    if (!c) {
      c = this._generate(cx, cz);
      this.chunks.set(key, c);
    }
    this._lastKey = key;
    this._last = c;
    return c;
  }

  unloadChunk(cx, cz) {
    const key = chunkKey(cx, cz);
    this.chunks.delete(key);
    this.dirty.delete(key);
    this._last = null;
    this._lastKey = -1;
  }

  _generate(cx, cz) {
    const data = new Uint8Array(CS * CS * CH);
    const ox = cx * CS, oz = cz * CS;

    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        const h = this.heightAt(ox + x, oz + z);
        const beach = h <= SEA_LEVEL, snowy = h >= SNOW_LINE;
        for (let y = 0; y <= h; y++) {
          let id = STONE;
          if (y === h) id = beach ? SAND : snowy ? SNOW : GRASS;
          else if (y >= h - 3) id = beach ? SAND : snowy ? STONE : DIRT;
          data[x + z * CS + y * LAYER] = id;
        }
      }
    }

    // Trees: decided per world column so neighbouring chunks agree about overhanging leaves.
    const put = (wx, wy, wz, id, onlyAir) => {
      const lx = wx - ox, lz = wz - oz;
      if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || wy < 0 || wy >= CH) return;
      const i = lx + lz * CS + wy * LAYER;
      if (onlyAir && data[i] !== AIR) return;
      data[i] = id;
    };
    for (let wx = ox - 2; wx < ox + CS + 2; wx++) {
      for (let wz = oz - 2; wz < oz + CS + 2; wz++) {
        if (hash2(wx, wz, this.seed + 99) >= 0.011) continue;
        const h = this.heightAt(wx, wz);
        if (h <= SEA_LEVEL || h >= SNOW_LINE) continue;
        const th = 4 + Math.floor(hash2(wx, wz, this.seed + 5) * 3);
        for (let dy = th - 2; dy <= th + 1; dy++) {
          const r = dy >= th ? 1 : 2;
          for (let dx = -r; dx <= r; dx++) {
            for (let dz = -r; dz <= r; dz++) {
              const corner = Math.abs(dx) === r && Math.abs(dz) === r;
              if (corner && (r === 2 || dy === th + 1)) continue;
              put(wx + dx, h + dy, wz + dz, LEAVES, true);
            }
          }
        }
        for (let dy = 1; dy <= th; dy++) put(wx, h + dy, wz, LOG, false);
      }
    }

    // Re-apply the player's edits for this chunk.
    const ed = this.edits.get(chunkKey(cx, cz));
    if (ed) for (const [i, id] of ed.blocks) data[i] = id;

    return { cx, cz, data, maxY: scanMaxY(data) };
  }

  getBlock(x, y, z) {
    if (y < 0) return STONE;        // solid floor: no bottom faces, can't fall out
    if (y >= CH) return AIR;
    const c = this.getChunk(x >> 4, z >> 4);
    return c.data[(x & 15) + (z & 15) * CS + y * LAYER];
  }

  markDirty(cx, cz) { this.dirty.set(chunkKey(cx, cz), [cx, cz]); }

  setBlock(x, y, z, id) {
    if (y < 0 || y >= CH) return false;
    const cx = x >> 4, cz = z >> 4, lx = x & 15, lz = z & 15;
    const c = this.getChunk(cx, cz);
    const i = lx + lz * CS + y * LAYER;
    if (c.data[i] === id) return false;
    c.data[i] = id;
    if (id !== AIR) { if (y > c.maxY) c.maxY = y; }
    else if (y === c.maxY) c.maxY = scanMaxY(c.data);

    const key = chunkKey(cx, cz);
    let ed = this.edits.get(key);
    if (!ed) { ed = { cx, cz, blocks: new Map() }; this.edits.set(key, ed); }
    ed.blocks.set(i, id);

    this.markDirty(cx, cz);
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === CS - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === CS - 1) this.markDirty(cx, cz + 1);
    return true;
  }

  exportEdits() {
    const out = [];
    for (const ed of this.edits.values()) out.push({ cx: ed.cx, cz: ed.cz, b: [...ed.blocks] });
    return out;
  }

  importEdits(list) {
    for (const e of list || []) {
      this.edits.set(chunkKey(e.cx, e.cz), { cx: e.cx, cz: e.cz, blocks: new Map(e.b) });
    }
  }
}

// Y of the highest non-air block in a column.
export function surfaceY(world, x, z) {
  for (let y = CH - 1; y >= 0; y--) if (world.getBlock(x, y, z) !== AIR) return y;
  return 0;
}

// ---------- meshing ----------
// Corners are listed counter-clockwise as seen from outside the face.
const FACES = [
  { dir: [0, 1, 0],  kind: 'top',    shade: 1.0,  c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { dir: [0, -1, 0], kind: 'bottom', shade: 0.55, c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [1, 0, 0],  kind: 'side',   shade: 0.82, c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { dir: [-1, 0, 0], kind: 'side',   shade: 0.82, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 0, 1],  kind: 'side',   shade: 0.7,  c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], kind: 'side',   shade: 0.7,  c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];
for (const f of FACES) {
  f.axis = f.dir.findIndex((v) => v !== 0);
  f.t = [0, 1, 2].filter((a) => a !== f.axis);
}

const AO_LEVELS = [0.5, 0.7, 0.86, 1.0];
const CORNER_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
const newBuf = () => ({ pos: [], uv: [], col: [], idx: [] });

function emitFace(world, buf, face, id, wx, y, wz, lx, lz, useAO) {
  const tile = BLOCKS[id][face.kind];
  const [u0, v0, u1, v1] = tileRect(tile);
  const base = buf.pos.length / 3;
  const ao = [3, 3, 3, 3];
  const [a1, a2] = face.t;
  const bx = wx + face.dir[0], by = y + face.dir[1], bz = wz + face.dir[2];

  for (let k = 0; k < 4; k++) {
    const c = face.c[k];
    buf.pos.push(lx + c[0], y + c[1], lz + c[2]);
    const uv = CORNER_UV[k];
    buf.uv.push(uv[0] ? u1 : u0, uv[1] ? v1 : v0);

    let level = 3;
    if (useAO) {
      const s1 = c[a1] ? 1 : -1, s2 = c[a2] ? 1 : -1;
      const p1 = [bx, by, bz], p2 = [bx, by, bz], p3 = [bx, by, bz];
      p1[a1] += s1;
      p2[a2] += s2;
      p3[a1] += s1; p3[a2] += s2;
      const e1 = isOpaque(world.getBlock(p1[0], p1[1], p1[2])) ? 1 : 0;
      const e2 = isOpaque(world.getBlock(p2[0], p2[1], p2[2])) ? 1 : 0;
      const e3 = isOpaque(world.getBlock(p3[0], p3[1], p3[2])) ? 1 : 0;
      level = e1 && e2 ? 0 : 3 - (e1 + e2 + e3);
    }
    ao[k] = level;
    const b = face.shade * AO_LEVELS[level];
    buf.col.push(b, b, b);
  }

  // Split the quad along the diagonal joining the brighter pair to avoid AO artefacts.
  if (ao[0] + ao[2] < ao[1] + ao[3]) {
    buf.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  } else {
    buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function finish(buf) {
  return {
    positions: Float32Array.from(buf.pos),
    uvs: Float32Array.from(buf.uv),
    colors: Float32Array.from(buf.col),
    indices: Uint32Array.from(buf.idx),
  };
}

// Build geometry (in chunk-local coordinates) for one chunk.
export function meshChunk(world, cx, cz) {
  const chunk = world.getChunk(cx, cz);
  const data = chunk.data;
  const ox = cx * CS, oz = cz * CS;
  const opaque = newBuf(), glass = newBuf();

  for (let y = 0; y <= chunk.maxY; y++) {
    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        const id = data[x + z * CS + y * LAYER];
        if (id === AIR) continue;
        const isGlass = id === GLASS;
        const buf = isGlass ? glass : opaque;
        const wx = ox + x, wz = oz + z;
        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nid = world.getBlock(wx + face.dir[0], y + face.dir[1], wz + face.dir[2]);
          if (isOpaque(nid) || (isGlass && nid === GLASS)) continue;
          emitFace(world, buf, face, id, wx, y, wz, x, z, !isGlass);
        }
      }
    }
  }
  return { opaque: finish(opaque), glass: finish(glass) };
}

// ---------- raycast (Amanatides & Woo voxel traversal) ----------
export function raycast(world, ox, oy, oz, dx, dy, dz, maxDist = 6) {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tx = dx > 0 ? (x + 1 - ox) / dx : dx < 0 ? (ox - x) / -dx : Infinity;
  let ty = dy > 0 ? (y + 1 - oy) / dy : dy < 0 ? (oy - y) / -dy : Infinity;
  let tz = dz > 0 ? (z + 1 - oz) / dz : dz < 0 ? (oz - z) / -dz : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;

  while (t <= maxDist) {
    if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; nx = -sx; ny = 0; nz = 0; }
    else if (ty < tz) { y += sy; t = ty; ty += tdy; nx = 0; ny = -sy; nz = 0; }
    else { z += sz; t = tz; tz += tdz; nx = 0; ny = 0; nz = -sz; }
    if (t > maxDist) break;
    const id = world.getBlock(x, y, z);
    if (id !== AIR) return { x, y, z, id, nx, ny, nz, t };
  }
  return null;
}

// ---------- collision ----------
// Does the player's box (feet at px,py,pz; half-width w; height h) overlap a solid block?
export function collides(world, px, py, pz, w = 0.3, h = 1.8) {
  const x0 = Math.floor(px - w), x1 = Math.floor(px + w);
  const y0 = Math.floor(py), y1 = Math.floor(py + h);
  const z0 = Math.floor(pz - w), z1 = Math.floor(pz + w);
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (world.getBlock(x, y, z) !== AIR) return true;
      }
    }
  }
  return false;
}
