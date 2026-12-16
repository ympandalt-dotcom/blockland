// Blockland — renderer, controls, HUD and saving.

import * as THREE from 'three';
import { World, CS, meshChunk, raycast, collides, surfaceY } from './world.js';
import { AIR, GRASS, DIRT, STONE, SAND, LOG, LEAVES, PLANKS, GLASS, BRICK, COBBLE, SNOW, BLOCKS } from './blocks.js';
import { loadAtlas, blockIcon } from './textures.js';

if (!window.__vcGuard || window.__vcGuard.ok !== true) throw new Error('blocked');

const SAVE_KEY = 'blockland-save-v1';
const ALL = [GRASS, DIRT, STONE, COBBLE, SAND, PLANKS, LOG, LEAVES, GLASS, BRICK, SNOW];
const OPT_KEY = 'blockland-opts-v1';
let opts = { rd: 6, sens: matchMedia('(pointer: fine)').matches ? 1 : 0.5 };
try { Object.assign(opts, JSON.parse(localStorage.getItem(OPT_KEY) || '{}')); } catch (e) { /* ignore */ }
if (![4, 6, 8].includes(opts.rd)) opts.rd = 6;
if (!(opts.sens >= 0.1 && opts.sens <= 3)) opts.sens = 1;
const RD = opts.rd;                 // render distance in chunks
const W = 0.3, H = 1.8, EYE = 1.62; // player half-width, height, eye height
const $ = (id) => document.getElementById(id);

let saved = null;
try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { saved = null; }

const world = new World(saved && saved.seed != null ? saved.seed : Math.floor(Math.random() * 1e9));
if (saved && saved.edits) world.importEdits(saved.edits);

const DEFAULT_HOT = [GRASS, DIRT, STONE, COBBLE, SAND, PLANKS, LOG, GLASS, BRICK];
const HOTBAR = (saved && Array.isArray(saved.hot) && saved.hot.length === 9 && saved.hot.every((id) => ALL.includes(id))) ? saved.hot.slice() : DEFAULT_HOT.slice();
const mode = saved && saved.mode === 'survival' ? 'survival' : 'creative';
const survival = mode === 'survival';
let health = saved && Number.isFinite(saved.health) ? saved.health : 20;
const inv = (saved && saved.inv && typeof saved.inv === 'object') ? saved.inv : {};
if (survival) document.body.classList.add('survival');

const atlasSrc = await loadAtlas();

// ---------- renderer ----------
const SKY = 0x8ec5ef;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
$('game').appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, RD * CS * 0.55, RD * CS * 0.95);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 400);
camera.rotation.order = 'YXZ';

const tex = new THREE.Texture(atlasSrc);
tex.magFilter = tex.minFilter = THREE.NearestFilter;
tex.generateMipmaps = false;
tex.colorSpace = THREE.SRGBColorSpace;
tex.needsUpdate = true;
const matOpaque = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true });
const matGlass = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false });

const highlight = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
  new THREE.LineBasicMaterial({ color: 0x000000, fog: false }));
highlight.visible = false;
scene.add(highlight);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- chunk meshes ----------
const meshes = new Map(); // key -> { cx, cz, opaque, glass }
const keyOf = (cx, cz) => cx + ',' + cz;

function updateMesh(mesh, buf, mat, cx, cz, order) {
  if (!buf.indices.length) {
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    return null;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  g.setAttribute('color', new THREE.BufferAttribute(buf.colors, 3));
  g.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  g.computeBoundingSphere();
  if (mesh) { mesh.geometry.dispose(); mesh.geometry = g; return mesh; }
  mesh = new THREE.Mesh(g, mat);
  mesh.position.set(cx * CS, 0, cz * CS);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}

function applyMesh(cx, cz) {
  const m = meshChunk(world, cx, cz);
  const k = keyOf(cx, cz);
  let e = meshes.get(k);
  if (!e) { e = { cx, cz, opaque: null, glass: null }; meshes.set(k, e); }
  e.opaque = updateMesh(e.opaque, m.opaque, matOpaque, cx, cz, 0);
  e.glass = updateMesh(e.glass, m.glass, matGlass, cx, cz, 1);
}

function dropMesh(k, e) {
  for (const m of [e.opaque, e.glass]) if (m) { scene.remove(m); m.geometry.dispose(); }
  meshes.delete(k);
}

// Nearest-first offsets for chunk streaming.
const offsets = [];
for (let dx = -RD; dx <= RD; dx++) for (let dz = -RD; dz <= RD; dz++) if (dx * dx + dz * dz <= RD * RD) offsets.push([dx, dz]);
offsets.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]));

let lastPcx = null, lastPcz = null, queue = [];

function updateStreaming() {
  const pcx = Math.floor(player.x / CS), pcz = Math.floor(player.z / CS);
  if (pcx !== lastPcx || pcz !== lastPcz) {
    lastPcx = pcx; lastPcz = pcz;
    queue = offsets.map(([dx, dz]) => [pcx + dx, pcz + dz]).filter(([x, z]) => !meshes.has(keyOf(x, z)));
    for (const [k, e] of meshes) {
      if (Math.hypot(e.cx - pcx, e.cz - pcz) > RD + 2) dropMesh(k, e);
    }
    for (const c of world.chunks.values()) {
      if (Math.hypot(c.cx - pcx, c.cz - pcz) > RD + 3) world.unloadChunk(c.cx, c.cz);
    }
  }
  for (const [, [cx, cz]] of world.dirty) if (meshes.has(keyOf(cx, cz))) applyMesh(cx, cz);
  world.dirty.clear();

  let n = 0;
  while (queue.length && n < 2) {
    const [cx, cz] = queue.shift();
    if (!meshes.has(keyOf(cx, cz))) { applyMesh(cx, cz); n++; }
  }
}

// ---------- player ----------
const player = { x: 0.5, y: 40, z: 0.5, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: false, fly: false };
const sp = saved && saved.player;
if (sp && [sp.x, sp.y, sp.z].every(Number.isFinite)) {
  Object.assign(player, { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw || 0, pitch: sp.pitch || 0 });
} else {
  player.y = surfaceY(world, 0, 0) + 1;
}
for (let i = 0; i < 200 && collides(world, player.x, player.y, player.z, W, H); i++) player.y += 1;

{
  const pcx = Math.floor(player.x / CS), pcz = Math.floor(player.z / CS);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) applyMesh(pcx + dx, pcz + dz);
}

// ---------- HUD ----------
let sel = saved && Number.isInteger(saved.sel) ? ((saved.sel % 9) + 9) % 9 : 0;
const slots = [];
function refreshHotbar() {
  const hb = $('hotbar');
  hb.textContent = '';
  slots.length = 0;
  HOTBAR.forEach((id, i) => {
    const d = document.createElement('div');
    d.className = 'slot';
    d.title = BLOCKS[id].name;
    d.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); select(i); });
    d.appendChild(blockIcon(atlasSrc, id, 38));
    const n = document.createElement('span');
    n.textContent = i + 1;
    d.appendChild(n);
    if (survival) {
      const c = document.createElement('b');
      c.className = 'cnt';
      c.textContent = inv[id] || 0;
      d.appendChild(c);
    }
    hb.appendChild(d);
    slots.push(d);
  });
  slots.forEach((s, k) => s.classList.toggle('sel', k === sel));
}
function select(i) {
  sel = ((i % 9) + 9) % 9;
  slots.forEach((s, k) => s.classList.toggle('sel', k === sel));
}
function updateCounts() {
  if (!survival) return;
  slots.forEach((s, k) => { const c = s.querySelector('.cnt'); if (c) c.textContent = inv[HOTBAR[k]] || 0; });
  document.querySelectorAll('#baggrid b').forEach((c) => { c.textContent = inv[c.dataset.id] || 0; });
}
refreshHotbar();

const heartsEl = $('hearts');
function drawHearts() {
  if (!survival) { heartsEl.style.display = 'none'; return; }
  const full = Math.max(0, Math.ceil(health / 2));
  heartsEl.style.display = 'block';
  heartsEl.textContent = '\u2665'.repeat(full) + '\u2661'.repeat(10 - full);
}
drawHearts();

let toastT = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.style.opacity = 1;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.style.opacity = 0; }, 2200);
}
function hurt(n) {
  health -= n;
  if (health <= 0) {
    health = 20;
    for (const k in inv) delete inv[k];
    player.x = 0.5; player.z = 0.5; player.vx = player.vy = player.vz = 0;
    player.y = surfaceY(world, 0, 0) + 1;
    toast('You died. Back to spawn.');
    updateCounts();
  }
  drawHearts();
}

// Bag (block picker)
let bagOpen = false;
{
  const grid = $('baggrid');
  ALL.forEach((id) => {
    const b = document.createElement('button');
    b.className = 'bi';
    b.appendChild(blockIcon(atlasSrc, id, 40));
    const n = document.createElement('span');
    n.textContent = BLOCKS[id].name;
    b.appendChild(n);
    if (survival) { const c = document.createElement('b'); c.dataset.id = id; c.textContent = inv[id] || 0; b.appendChild(c); }
    b.addEventListener('click', () => { HOTBAR[sel] = id; refreshHotbar(); updateCounts(); });
    grid.appendChild(b);
  });
  if (survival) $('bagnote').textContent = 'Numbers are what you have collected. Tap a block to put it in the selected slot.';
}

// ---------- input ----------
const keys = {};
const touch = !matchMedia('(pointer: fine)').matches;
const joy = { x: 0, y: 0 };
let locked = false, lastSpace = 0;

addEventListener('keydown', (e) => {
  if (!locked) return;
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space') {
    const t = performance.now();
    if (!survival && t - lastSpace < 300) { player.fly = !player.fly; player.vy = 0; }
    lastSpace = t;
  }
  if (/^Digit[1-9]$/.test(e.code)) select(Number(e.code.slice(5)) - 1);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
function setBag(v) {
  bagOpen = v;
  $('bag').style.display = v ? 'flex' : 'none';
  if (v) { updateCounts(); if (!touch) document.exitPointerLock(); }
  else if (!touch) { try { canvas.requestPointerLock(); } catch (e) { /* ignore */ } }
}
addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && (locked || bagOpen)) setBag(!bagOpen); });
$('bagclose').addEventListener('click', () => setBag(false));
$('bagbtn').addEventListener('click', () => setBag(true));
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  player.yaw -= e.movementX * 0.0022 * opts.sens;
  player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - e.movementY * 0.0022 * opts.sens));
});
document.addEventListener('wheel', (e) => { if (locked) select(sel + (e.deltaY > 0 ? 1 : -1)); }, { passive: true });
document.addEventListener('contextmenu', (e) => e.preventDefault());

let target = null, held = -1, holdT = 0;
function act(button) {
  if (!target) return;
  if (button === 0) {
    if (survival) { inv[target.id] = (inv[target.id] || 0) + 1; updateCounts(); }
    world.setBlock(target.x, target.y, target.z, AIR);
  } else if (button === 2) {
    const pid = HOTBAR[sel];
    if (survival && !(inv[pid] > 0)) { toast('None left. Break some ' + BLOCKS[pid].name + '.'); return; }
    const px = target.x + target.nx, py = target.y + target.ny, pz = target.z + target.nz;
    if (world.getBlock(px, py, pz) !== AIR) return;
    world.setBlock(px, py, pz, pid);
    if (collides(world, player.x, player.y, player.z, W, H)) { world.setBlock(px, py, pz, AIR); return; }
    if (survival) { inv[pid]--; updateCounts(); }
  } else if (button === 1) {
    const i = HOTBAR.indexOf(target.id);
    if (i >= 0) select(i);
  }
}
document.addEventListener('mousedown', (e) => {
  if (!locked) return;
  e.preventDefault();
  act(e.button);
  held = e.button; holdT = 0.28;
});
document.addEventListener('mouseup', () => { held = -1; });

// ---------- menu / pointer lock ----------
const menu = $('menu'), playBtn = $('play');
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  menu.style.display = (locked || bagOpen) ? 'none' : 'flex';
  if (!locked) { for (const k in keys) keys[k] = false; held = -1; save(); }
});
playBtn.addEventListener('click', () => { try { canvas.requestPointerLock(); } catch (e) { /* ignore */ } });
const panels = { main: $('pmain'), new: $('pnew'), opt: $('popt') };
function showPanel(n) {
  for (const k in panels) panels[k].style.display = k === n ? (k === 'main' ? 'flex' : 'block') : 'none';
}
showPanel('main');
$('tileNew').addEventListener('click', () => showPanel('new'));
$('tileOpt').addEventListener('click', () => showPanel('opt'));
document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => showPanel('main')));
let newMode = 'survival';
const setNewMode = (m) => { newMode = m; $('mSurv').classList.toggle('on', m === 'survival'); $('mCre').classList.toggle('on', m === 'creative'); };
$('mSurv').addEventListener('click', () => setNewMode('survival'));
$('mCre').addEventListener('click', () => setNewMode('creative'));
$('dice').addEventListener('click', () => { $('seed').value = String(Math.floor(Math.random() * 1e9)); });
function seedFrom(s) {
  s = String(s).trim();
  if (!s) return Math.floor(Math.random() * 2147483647);
  if (/^-?\d{1,10}$/.test(s)) return parseInt(s, 10) | 0;
  let h = 0;
  for (const ch of s) h = (Math.imul(31, h) + ch.charCodeAt(0)) | 0;
  return h;
}
$('create').addEventListener('click', () => {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 2, seed: seedFrom($('seed').value), mode: newMode, health: 20, inv: {}, edits: [] }));
  } catch (e) { /* ignore */ }
  location.reload();
});
document.querySelectorAll('.rd').forEach((b) => {
  b.classList.toggle('on', Number(b.dataset.rd) === opts.rd);
  b.addEventListener('click', () => {
    opts.rd = Number(b.dataset.rd);
    try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch (e) { /* ignore */ }
    location.reload();
  });
});
{
  const sl = $('sens'), val = $('sensval');
  sl.value = opts.sens;
  val.textContent = opts.sens.toFixed(1) + 'x';
  sl.addEventListener('input', () => {
    opts.sens = Number(sl.value);
    val.textContent = opts.sens.toFixed(1) + 'x';
    try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch (e) { /* ignore */ }
  });
  sl.addEventListener('pointerdown', (e) => e.stopPropagation());
}
$('wipe').addEventListener('click', () => {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  location.reload();
});
if (!matchMedia('(pointer: fine)').matches) $('desktop-note').style.display = 'block';
$('status').textContent = 'Seed ' + world.seed + ' · ' + mode;
$('bagbtn').style.display = touch ? 'none' : 'block';
playBtn.disabled = false;

// ---------- saving ----------
function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: 2, seed: world.seed, mode, health, inv, hot: HOTBAR, edits: world.exportEdits(), sel,
      player: { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch },
    }));
  } catch (e) { /* storage full or blocked */ }
}
setInterval(save, 8000);
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ---------- physics ----------
function moveAxes(dx, dy, dz) {
  if (dx) {
    player.x += dx;
    if (collides(world, player.x, player.y, player.z, W, H)) {
      player.x = dx > 0 ? Math.floor(player.x + W) - W - 1e-3 : Math.floor(player.x - W) + 1 + W + 1e-3;
      player.vx = 0;
    }
  }
  if (dz) {
    player.z += dz;
    if (collides(world, player.x, player.y, player.z, W, H)) {
      player.z = dz > 0 ? Math.floor(player.z + W) - W - 1e-3 : Math.floor(player.z - W) + 1 + W + 1e-3;
      player.vz = 0;
    }
  }
  player.onGround = false;
  if (dy) {
    player.y += dy;
    if (collides(world, player.x, player.y, player.z, W, H)) {
      if (dy < 0) {
        if (survival && player.vy < -16) hurt(Math.floor((-player.vy - 16) / 3) + 2);
        player.y = Math.floor(player.y) + 1; player.onGround = true;
      }
      else player.y = Math.floor(player.y + H) - H - 1e-3;
      player.vy = 0;
    }
  }
}

function stepPhysics(dt) {
  const f = Math.max(-1, Math.min(1, (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joy.y));
  const r = Math.max(-1, Math.min(1, (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x));
  const shift = keys.ShiftLeft || keys.ShiftRight;
  const speed = player.fly ? 11 : shift ? 6.2 : 4.4;
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  let wx = r * cy - f * sy, wz = -r * sy - f * cy;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  const a = 1 - Math.exp(-(player.onGround || player.fly ? 16 : 4) * dt);
  player.vx += (wx * speed - player.vx) * a;
  player.vz += (wz * speed - player.vz) * a;

  if (player.fly) {
    const up = (keys.Space ? 1 : 0) - (shift ? 1 : 0);
    player.vy += (up * speed - player.vy) * (1 - Math.exp(-12 * dt));
  } else {
    player.vy = Math.max(player.vy - 28 * dt, -55);
    if (keys.Space && player.onGround) { player.vy = 8.6; player.onGround = false; }
  }
  moveAxes(player.vx * dt, player.vy * dt, player.vz * dt);
}

function physics(dt) {
  const sub = Math.max(1, Math.ceil(dt / (1 / 90)));
  for (let i = 0; i < sub; i++) stepPhysics(dt / sub);
}

// ---------- main loop ----------
function updateTarget() {
  const cp = Math.cos(player.pitch);
  target = raycast(world, player.x, player.y + EYE, player.z,
    -Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp, 6);
  highlight.visible = !!target;
  if (target) highlight.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
}

let last = performance.now(), fpsN = 0, fpsT = 0;
function frame(now) {
  
// ---------- touch controls ----------
if (touch) {
  const ui = $('touch'), stick = $('stick'), knob = $('knob'), look = $('look');
  const setPlaying = (v) => {
    locked = v;
    menu.style.display = v ? 'none' : 'flex';
    ui.style.display = v ? 'block' : 'none';
    if (!v) { joy.x = joy.y = 0; held = -1; save(); }
  };
  playBtn.addEventListener('click', () => setPlaying(true));
  $('tmenu').addEventListener('pointerdown', (e) => { e.preventDefault(); setPlaying(false); });

  let stickId = null, cx0 = 0, cy0 = 0;
  const R = 50;
  const moveStick = (e) => {
    let dx = e.clientX - cx0, dy = e.clientY - cy0;
    const l = Math.hypot(dx, dy);
    if (l > R) { dx *= R / l; dy *= R / l; }
    joy.x = dx / R; joy.y = dy / R;
    knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  };
  stick.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stickId = e.pointerId; stick.setPointerCapture(e.pointerId);
    const b = stick.getBoundingClientRect();
    cx0 = b.left + b.width / 2; cy0 = b.top + b.height / 2;
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null; joy.x = joy.y = 0; knob.style.transform = '';
  };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);

  let lookId = null, lx = 0, ly = 0;
  look.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lookId = e.pointerId; look.setPointerCapture(e.pointerId); lx = e.clientX; ly = e.clientY;
  });
  look.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    player.yaw -= (e.clientX - lx) * 0.006 * opts.sens;
    player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - (e.clientY - ly) * 0.006 * opts.sens));
    lx = e.clientX; ly = e.clientY;
  });
  const endLook = (e) => { if (e.pointerId === lookId) lookId = null; };
  look.addEventListener('pointerup', endLook);
  look.addEventListener('pointercancel', endLook);

  const hold = (id, btn) => {
    const el = $(id);
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); act(btn); held = btn; holdT = 0.28; });
    const up = () => { if (held === btn) held = -1; };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  hold('tbreak', 0);
  hold('tplace', 2);

  const jump = $('tjump');
  jump.addEventListener('pointerdown', (e) => { e.preventDefault(); jump.setPointerCapture(e.pointerId); keys.Space = true; });
  const jup = () => { keys.Space = false; };
  jump.addEventListener('pointerup', jup);
  jump.addEventListener('pointercancel', jup);
  $('tfly').addEventListener('pointerdown', (e) => { e.preventDefault(); if (!survival) { player.fly = !player.fly; player.vy = 0; } });
  $('tbag').addEventListener('pointerdown', (e) => { e.preventDefault(); setBag(true); });
  $('tdown').addEventListener('pointerdown', (e) => { e.preventDefault(); keys.ShiftLeft = true; });
  $('tdown').addEventListener('pointerup', () => { keys.ShiftLeft = false; });
  $('tdown').addEventListener('pointercancel', () => { keys.ShiftLeft = false; });
}

requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (locked) {
    physics(dt);
    if (held === 0 || held === 2) {
      holdT -= dt;
      if (holdT <= 0) { act(held); holdT = 0.16; }
    }
  }
  camera.position.set(player.x, player.y + EYE, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  updateTarget();
  updateStreaming();
  renderer.render(scene, camera);

  fpsN++; fpsT += dt;
  if (fpsT >= 0.5) {
    $('info').textContent = Math.round(fpsN / fpsT) + ' FPS · ' +
      player.x.toFixed(1) + ' ' + player.y.toFixed(1) + ' ' + player.z.toFixed(1) +
      (player.fly ? ' · flying' : '');
    fpsN = 0; fpsT = 0;
  }
}
requestAnimationFrame(frame);
