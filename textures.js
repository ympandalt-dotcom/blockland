// Texture atlas. If textures/atlas.png exists (128x32, 8x2 tiles of 16px, tile order in README)
// it is used. Otherwise a simple built-in fallback atlas is drawn so the game always runs.

import { ATLAS_COLS, ATLAS_ROWS, TILE, T, BLOCKS } from './blocks.js';

function mulberry32(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const c8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const col = (r, g, b, a = 1) => `rgba(${c8(r)},${c8(g)},${c8(b)},${a})`;
function dot(ctx, ox, oy, x, y, color) { ctx.fillStyle = color; ctx.fillRect(ox + x, oy + y, 1, 1); }
function fill(ctx, ox, oy, rand, base, spread) {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = (rand() - 0.5) * 2 * spread;
      dot(ctx, ox, oy, x, y, col(base[0] + n, base[1] + n, base[2] + n));
    }
  }
}

const paint = {};
paint[T.DIRT] = (ctx, ox, oy, rand) => {
  fill(ctx, ox, oy, rand, [120, 88, 60], 12);
  for (let i = 0; i < 8; i++) dot(ctx, ox, oy, (rand() * TILE) | 0, (rand() * TILE) | 0, col(92, 66, 46));
};
paint[T.GRASS_TOP] = (ctx, ox, oy, rand) => fill(ctx, ox, oy, rand, [84, 150, 62], 14);
paint[T.GRASS_SIDE] = (ctx, ox, oy, rand) => {
  paint[T.DIRT](ctx, ox, oy, rand);
  for (let x = 0; x < TILE; x++) {
    const depth = 3 + ((rand() * 3) | 0);
    for (let y = 0; y < depth; y++) { const n = (rand() - 0.5) * 24; dot(ctx, ox, oy, x, y, col(84 + n, 150 + n, 62 + n)); }
  }
};
paint[T.STONE] = (ctx, ox, oy, rand) => {
  fill(ctx, ox, oy, rand, [128, 128, 132], 10);
  for (let i = 0; i < 10; i++) dot(ctx, ox, oy, (rand() * TILE) | 0, (rand() * TILE) | 0, col(100, 100, 104));
};
paint[T.SAND] = (ctx, ox, oy, rand) => fill(ctx, ox, oy, rand, [214, 200, 150], 8);
paint[T.LOG_SIDE] = (ctx, ox, oy, rand) => {
  for (let x = 0; x < TILE; x++) {
    const bias = (rand() - 0.5) * 24;
    for (let y = 0; y < TILE; y++) {
      const n = bias + (rand() - 0.5) * 8;
      dot(ctx, ox, oy, x, y, col(100 + n, 76 + n, 48 + n));
    }
  }
};
paint[T.LOG_TOP] = (ctx, ox, oy, rand) => {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      const n = (rand() - 0.5) * 8;
      if (d > 6.5) dot(ctx, ox, oy, x, y, col(100 + n, 76 + n, 48 + n));
      else if (Math.floor(d) % 2) dot(ctx, ox, oy, x, y, col(176 + n, 142 + n, 90 + n));
      else dot(ctx, ox, oy, x, y, col(150 + n, 116 + n, 70 + n));
    }
  }
};
paint[T.LEAVES] = (ctx, ox, oy, rand) => {
  fill(ctx, ox, oy, rand, [46, 118, 44], 24);
  for (let i = 0; i < 24; i++) dot(ctx, ox, oy, (rand() * TILE) | 0, (rand() * TILE) | 0, col(26, 84, 32));
};
paint[T.PLANKS] = (ctx, ox, oy, rand) => {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const seam = (Math.floor(y / 4) * 5 + 3) % TILE;
      const dark = y % 4 === 3 || x === seam;
      const n = (rand() - 0.5) * 10;
      dot(ctx, ox, oy, x, y, dark ? col(138 + n, 104 + n, 60 + n) : col(180 + n, 142 + n, 88 + n));
    }
  }
};
paint[T.GLASS] = (ctx, ox, oy) => {
  ctx.clearRect(ox, oy, TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const edge = x === 0 || y === 0 || x === TILE - 1 || y === TILE - 1;
      if (edge) dot(ctx, ox, oy, x, y, col(200, 230, 245, 0.9));
      else dot(ctx, ox, oy, x, y, col(170, 210, 235, 0.18));
    }
  }
  [[3, 10], [4, 9], [5, 8], [9, 13], [10, 12]].forEach(([x, y]) => dot(ctx, ox, oy, x, y, col(255, 255, 255, 0.7)));
};
paint[T.BRICK] = (ctx, ox, oy, rand) => {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const row = Math.floor(y / 4), xo = (x + (row % 2) * 4) % 8;
      const n = (rand() - 0.5) * 12;
      if (y % 4 === 3 || xo === 7) dot(ctx, ox, oy, x, y, col(186, 180, 168));
      else dot(ctx, ox, oy, x, y, col(148 + n, 68 + n, 52 + n));
    }
  }
};
paint[T.COBBLE] = (ctx, ox, oy, rand) => {
  const pts = [];
  for (let i = 0; i < 7; i++) pts.push({ x: rand() * TILE, y: rand() * TILE, v: (rand() - 0.5) * 40 });
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let d1 = 1e9, d2 = 1e9, v = 0;
      for (const p of pts) {
        for (let sx = -1; sx <= 1; sx++) {
          for (let sy = -1; sy <= 1; sy++) {
            const d = Math.hypot(x + 0.5 - (p.x + sx * TILE), y + 0.5 - (p.y + sy * TILE));
            if (d < d1) { d2 = d1; d1 = d; v = p.v; } else if (d < d2) d2 = d;
          }
        }
      }
      if (d2 - d1 < 1.2) dot(ctx, ox, oy, x, y, col(78, 78, 84));
      else { const g = 122 + v + (rand() - 0.5) * 10; dot(ctx, ox, oy, x, y, col(g, g, g + 4)); }
    }
  }
};
paint[T.SNOW] = (ctx, ox, oy, rand) => {
  fill(ctx, ox, oy, rand, [240, 244, 250], 6);
  for (let i = 0; i < 8; i++) dot(ctx, ox, oy, (rand() * TILE) | 0, (rand() * TILE) | 0, col(214, 226, 242));
};

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * ATLAS_COLS;
  canvas.height = TILE * ATLAS_ROWS;
  const ctx = canvas.getContext('2d');
  for (const [tile, fn] of Object.entries(paint)) {
    const t = Number(tile);
    fn(ctx, (t % ATLAS_COLS) * TILE, Math.floor(t / ATLAS_COLS) * TILE, mulberry32(9000 + t * 77));
  }
  return canvas;
}

// Prefer the user's own atlas image when present and correctly sized.
export async function loadAtlas() {
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = 'textures/atlas.png';
    });
    if (img.width === TILE * ATLAS_COLS && img.height === TILE * ATLAS_ROWS) return img;
    console.warn('textures/atlas.png must be ' + TILE * ATLAS_COLS + 'x' + TILE * ATLAS_ROWS + ' px; using fallback.');
  } catch (e) { /* no custom atlas */ }
  return buildAtlas();
}

// Small isometric cube icon for the hotbar.
export function blockIcon(atlas, id, size = 40) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  cv.style.width = cv.style.height = size + 'px';
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  const b = BLOCKS[id], S = size, h = S / 2 / TILE, q = S / 4 / TILE;
  const face = (tile, m, shade) => {
    const sx = (tile % ATLAS_COLS) * TILE, sy = Math.floor(tile / ATLAS_COLS) * TILE;
    g.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    g.drawImage(atlas, sx, sy, TILE, TILE, 0, 0, TILE, TILE);
    if (shade) { g.fillStyle = `rgba(0,0,0,${shade})`; g.fillRect(0, 0, TILE, TILE); }
  };
  face(b.top, [h, q, h, -q, 0, S / 4], 0);
  face(b.side, [h, q, 0, h, 0, S / 4], 0.22);
  face(b.side, [h, -q, 0, h, S / 2, S / 2], 0.4);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return cv;
}
