// Block ids, atlas layout and helpers shared by the generator, mesher and renderer.

export const AIR = 0, GRASS = 1, DIRT = 2, STONE = 3, SAND = 4, LOG = 5, LEAVES = 6,
  PLANKS = 7, GLASS = 8, BRICK = 9, COBBLE = 10, SNOW = 11;

// The texture atlas is a grid of 16x16 tiles (8 columns x 2 rows = 128x32 px).
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 2;
export const TILE = 16;

// Tile indices, row-major from the top-left of the atlas.
export const T = {
  GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3, SAND: 4, LOG_SIDE: 5, LOG_TOP: 6,
  LEAVES: 7, PLANKS: 8, GLASS: 9, BRICK: 10, COBBLE: 11, SNOW: 12,
};

const uniform = (name, t) => ({ name, top: t, side: t, bottom: t });

export const BLOCKS = {
  [GRASS]: { name: 'Grass', top: T.GRASS_TOP, side: T.GRASS_SIDE, bottom: T.DIRT },
  [DIRT]: uniform('Dirt', T.DIRT),
  [STONE]: uniform('Stone', T.STONE),
  [SAND]: uniform('Sand', T.SAND),
  [LOG]: { name: 'Log', top: T.LOG_TOP, side: T.LOG_SIDE, bottom: T.LOG_TOP },
  [LEAVES]: uniform('Leaves', T.LEAVES),
  [PLANKS]: uniform('Planks', T.PLANKS),
  [GLASS]: uniform('Glass', T.GLASS),
  [BRICK]: uniform('Brick', T.BRICK),
  [COBBLE]: uniform('Cobble', T.COBBLE),
  [SNOW]: uniform('Snow', T.SNOW),
};

// Glass is the only see-through block; everything else hides the faces behind it.
export const isOpaque = (id) => id !== AIR && id !== GLASS;
export const isSolid = (id) => id !== AIR;

// UV rectangle [u0, v0, u1, v1] of a tile. v1 is the TOP edge of the tile image
// (canvas textures are flipped on upload). Inset slightly to avoid bleeding.
export function tileRect(tile) {
  const c = tile % ATLAS_COLS;
  const r = Math.floor(tile / ATLAS_COLS);
  const eu = 0.05 / (ATLAS_COLS * TILE);
  const ev = 0.05 / (ATLAS_ROWS * TILE);
  return [
    c / ATLAS_COLS + eu,
    1 - (r + 1) / ATLAS_ROWS + ev,
    (c + 1) / ATLAS_COLS - eu,
    1 - r / ATLAS_ROWS - ev,
  ];
}
