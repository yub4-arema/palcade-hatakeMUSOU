// ハタケ無双 / Farm Fortress — 描画
//
// ・内部の小さな canvas（view.w × view.h ドット）に描き、整数倍に拡大して貼る（にじまない拡大）。
// ・地面（草・森・畑の土・飾りの柵・飾り）は 1920×1920 のオフスクリーンへ一度だけ焼き、毎フレームは 1 回の drawImage。
// ・Y ソートは「行ごとの連結リスト」（カウンティングソート）。毎フレームの new・配列生成をしない。
// ・文字（ダメージ数字）だけは拡大後のデバイス解像度で描く（ドットフォントを細かく出すため）。
// ・effects は game.effects の {kind,x,y,r,t,dur,rot,color}（u = t/dur）を 1 つずつ描く。更新は arsenal 側。
//
// 公開 API: createRenderer(canvas, sprites) → { resize, view, draw, camera, rebake }
import * as C from './config.js';
import { buildingRange } from './stats.js';

const { TILE, MAP_W, MAP_H, FOREST, FIELD } = C;
const MAP_PW = MAP_W * TILE;
const MAP_PH = MAP_H * TILE;
const BG = '#24511f'; // マップの外（画面がマップより大きいとき）

// ---- 見た目の定数 ----
const SHADOW_COLOR = 'rgba(22, 52, 30, 0.34)';
const LIFT_SHOT = 5; // 弾は体の高さ（足元より少し上）に描く
const CULL_X = 24; // 画面の外へどれだけはみ出しても描くか（横）
const CULL_TOP = 10; // 足元がこれより上なら体は全部画面の上
const CULL_BOTTOM = 40; // 足元が画面の下端からこれ以内なら体の一部が見える
const ROW_PAD = 12; // Y ソートの行番号の下駄
const CAM_FOLLOW = 7; // カメラ追従の速さ（大きいほど速い）
const CLOUD_TILE = 384;
const CROP_ROWS = 4; // 畑のうね（作物の行）。行と行の間は土のまま
const CROP_TYPES = ['crop_cabbage', 'crop_carrot', 'crop_pumpkin', 'crop_carrot'];
// トウモロコシ砲台の砲身の向き（sprites.js の CORN_DIRS と同じ順）
const CORN_DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const GEM_COLORS = { gem_s: '#7dff9b', gem_m: '#7cc8ff', gem_l: '#df9cff', gem_red: '#ff6a5a' };

// ---- 小さな道具 ----
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const easeOut = (u) => 1 - (1 - u) * (1 - u);
const mod = (a, n) => ((a % n) + n) % n;

/** 整数ドットの楕円（塗り）を現在のパスへ足す。行ごとの矩形 */
function ellipsePath(ctx, cx, cy, rx, ry) {
  for (let dy = -ry; dy <= ry; dy++) {
    const k = dy / (ry + 0.5);
    const hw = Math.floor(rx * Math.sqrt(Math.max(0, 1 - k * k)) + 0.5);
    ctx.rect(cx - hw, cy + dy, hw * 2 + 1, 1);
  }
}

/** 整数ドットの円（塗り）。幅が同じ行はまとめて 1 つの矩形にする */
function discPath(ctx, cx, cy, r) {
  const R = Math.max(0, Math.round(r));
  let runStart = -R;
  let prev = -1;
  for (let dy = -R; dy <= R + 1; dy++) {
    const hw = dy <= R ? Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) + 0.5) : -2;
    if (hw !== prev) {
      if (prev >= 0) ctx.rect(cx - prev, cy + runStart, prev * 2 + 1, dy - runStart);
      runStart = dy;
      prev = hw;
    }
  }
}

/** 整数ドットの輪（外半径 ro、内半径 ri）。 */
function ringPath(ctx, cx, cy, ro, ri) {
  if (ro < 1) return;
  if (ri < 0) ri = 0;
  for (let dy = -ro; dy <= ro; dy++) {
    const oh = Math.floor(Math.sqrt(Math.max(0, ro * ro - dy * dy)) + 0.5);
    if (Math.abs(dy) < ri) {
      const ih = Math.floor(Math.sqrt(Math.max(0, ri * ri - dy * dy)));
      const w = oh - ih;
      if (w > 0) {
        ctx.rect(cx - oh, cy + dy, w, 1);
        ctx.rect(cx + ih + 1, cy + dy, w, 1);
      }
    } else {
      ctx.rect(cx - oh, cy + dy, oh * 2 + 1, 1);
    }
  }
}

/** 点の塊（size 1 / 2 / 3=十字） */
function dotPath(ctx, x, y, size) {
  if (size >= 3) {
    ctx.rect(x - 1, y, 3, 1);
    ctx.rect(x, y - 1, 1, 3);
  } else if (size === 2) ctx.rect(x, y, 2, 2);
  else ctx.rect(x, y, 1, 1);
}

// 足元の影の行の幅（rx ごとに一度だけ作る）
const shadowRows = [];
function shadowTable(rx) {
  let t = shadowRows[rx];
  if (t) return t;
  const ry = Math.max(1, Math.round(rx * 0.4));
  t = new Int16Array(ry * 2 + 1);
  for (let dy = -ry; dy <= ry; dy++) {
    const k = dy / (ry + 0.5);
    t[dy + ry] = Math.floor(rx * Math.sqrt(Math.max(0, 1 - k * k)) + 0.5);
  }
  shadowRows[rx] = t;
  return t;
}
function shadowPath(ctx, cx, cy, rx) {
  rx = Math.max(1, Math.min(40, Math.round(rx)));
  const t = shadowTable(rx);
  const ry = (t.length - 1) >> 1;
  for (let i = 0; i < t.length; i++) {
    const hw = t[i];
    ctx.rect(cx - hw, cy + i - ry, hw * 2 + 1, 1);
  }
}

// ============================================================
export function createRenderer(canvas, sprites) {
  const ctxMain = canvas.getContext('2d', { alpha: false });
  const buf = document.createElement('canvas');
  buf.width = 1;
  buf.height = 1;
  const ctx = buf.getContext('2d', { alpha: false });

  const view = { w: 480, h: 270, scale: 1 };
  const camera = { x: 0, y: 0 };
  let camX = 0; // なめらかに追う（小数）
  let camY = 0;
  let camSnap = true;
  let lastNow = 0;
  let lastGame = null;
  let dcx = 0; // 実際に描く左上（整数、画面揺れ込み）
  let dcy = 0;

  // 地面
  let ground = null;
  let groundDirty = true;
  // 雲の影
  let cloud = null;
  // 作物
  const crops = [];
  let cropCount = 0;
  // 仮の game（タイトルの見せ場面）
  let titleGame = null;

  // スプライトの描画オプション（使い回す）
  const O = { flip: false, alpha: 1, rot: 0, anchor: 'foot', scale: 1, flash: 0 };
  const sizeCache = {};

  // 遅く光る・ゆっくり薄くなる系で使う一時の色
  let lastFill = '';
  let curGame = null;
  let curNow = 0;
  const FLAME_COLORS = ['#fff7c2', '#ffd23f', '#ff9d3a', '#e8431f'];

  function spr(c, name, frame, x, y, flip, alpha, flash, scale, anchor, rot) {
    O.flip = flip;
    O.alpha = alpha;
    O.flash = flash;
    O.scale = scale;
    O.anchor = anchor;
    O.rot = rot;
    sprites.draw(c, name, frame, x, y, O);
  }

  function spriteH(name) {
    let h = sizeCache[name];
    if (h === undefined) {
      const s = sprites.size(name);
      h = s ? s.h : 16;
      sizeCache[name] = h;
    }
    return h;
  }
  function spriteW(name) {
    const key = name + ':w';
    let w = sizeCache[key];
    if (w === undefined) {
      const s = sprites.size(name);
      w = s ? s.w : 16;
      sizeCache[key] = w;
    }
    return w;
  }

  function fill(c, color) {
    if (color !== lastFill) {
      c.fillStyle = color;
      lastFill = color;
    }
  }

  // ----------------------------------------------------------
  // 地面の焼き込み
  // ----------------------------------------------------------
  function tilePattern(g, name) {
    const tc = document.createElement('canvas');
    tc.width = TILE;
    tc.height = TILE;
    const t = tc.getContext('2d');
    t.imageSmoothingEnabled = false;
    spr(t, name, 0, 0, 0, false, 1, 0, 1, 'tl', 0);
    return g.createPattern(tc, 'repeat');
  }

  function bakeGround() {
    if (!ground) {
      ground = document.createElement('canvas');
      ground.width = MAP_PW;
      ground.height = MAP_PH;
    }
    const g = ground.getContext('2d');
    g.imageSmoothingEnabled = false;
    const rnd = mulberry32(0x7a7a31);

    // 草
    g.fillStyle = tilePattern(g, 'grass_tile');
    g.fillRect(0, 0, MAP_PW, MAP_PH);

    // 草のむら（広い範囲のうっすらした濃淡。タイルの繰り返しを目立たなくする）
    for (let i = 0; i < 520; i++) {
      const cx = Math.floor(rnd() * MAP_PW);
      const cy = Math.floor(rnd() * MAP_PH);
      const rx = 5 + Math.floor(rnd() * 16);
      const ry = Math.max(3, Math.round(rx * (0.4 + rnd() * 0.3)));
      const dark = rnd() < 0.55;
      g.fillStyle = dark ? 'rgba(18, 96, 52, 0.075)' : 'rgba(210, 255, 120, 0.085)';
      g.beginPath();
      ellipsePath(g, cx, cy, rx, ry);
      g.fill();
    }

    // 森（外周）
    const fp = tilePattern(g, 'forest_tile');
    g.fillStyle = fp;
    const F = FOREST * TILE;
    g.fillRect(0, 0, MAP_PW, F);
    g.fillRect(0, MAP_PH - F, MAP_PW, F);
    g.fillRect(0, F, F, MAP_PH - F * 2);
    g.fillRect(MAP_PW - F, F, F, MAP_PH - F * 2);
    // 森の縁の濃い影（草がわ）
    const shade = [0.34, 0.22, 0.13, 0.07];
    for (let k = 0; k < shade.length; k++) {
      g.fillStyle = 'rgba(8, 40, 22, ' + shade[k] + ')';
      const o = F + k * 2;
      const len = MAP_PW - F * 2;
      g.fillRect(F, o, len, 2);
      g.fillRect(F, MAP_PH - o - 2, len, 2);
      g.fillRect(o, F + k * 2 + 2, 2, MAP_PH - F * 2 - (k * 2 + 2) * 2);
      g.fillRect(MAP_PW - o - 2, F + k * 2 + 2, 2, MAP_PH - F * 2 - (k * 2 + 2) * 2);
    }

    // 畑の土
    const fx = FIELD.x0 * TILE;
    const fy = FIELD.y0 * TILE;
    const fw = FIELD.w * TILE;
    const fh = FIELD.h * TILE;
    const soil = tilePattern(g, 'soil_tile');
    g.fillStyle = soil;
    g.fillRect(fx, fy, fw, fh);
    // うね（作物の行の間を少し暗く）
    g.fillStyle = 'rgba(70, 36, 14, 0.2)';
    for (let j = 1; j < FIELD.h; j += 2) g.fillRect(fx, fy + j * TILE, fw, TILE);

    // 飾りの柵（畑のまわり 1 マス外。各辺の真ん中 2 マスは出入り口として空ける）
    const x0 = FIELD.x0 - 1;
    const y0 = FIELD.y0 - 1;
    const x1 = FIELD.x0 + FIELD.w;
    const y1 = FIELD.y0 + FIELD.h;
    const gateA = FIELD.w / 2 - 1;
    const gateB = FIELD.w / 2;
    for (let i = 0; i < FIELD.w; i++) {
      const tx = FIELD.x0 + i;
      for (const ty of [y0, y1]) {
        if (i === gateA || i === gateB) {
          g.fillStyle = soil;
          g.fillRect(tx * TILE, ty * TILE, TILE, TILE);
        } else spr(g, 'field_fence_h', 0, tx * TILE, ty * TILE, false, 1, 0, 1, 'tl', 0);
      }
    }
    for (let j = 0; j < FIELD.h; j++) {
      const ty = FIELD.y0 + j;
      for (const tx of [x0, x1]) {
        if (j === gateA || j === gateB) {
          g.fillStyle = soil;
          g.fillRect(tx * TILE, ty * TILE, TILE, TILE);
        } else spr(g, 'field_fence_v', 0, tx * TILE, ty * TILE, false, 1, 0, 1, 'tl', 0);
      }
    }
    // 角は右・下へ伸びる絵を回して使う
    const HP = Math.PI / 2;
    spr(g, 'field_fence_corner', 0, x0 * TILE, y0 * TILE, false, 1, 0, 1, 'tl', 0);
    spr(g, 'field_fence_corner', 0, x1 * TILE, y0 * TILE, false, 1, 0, 1, 'tl', HP);
    spr(g, 'field_fence_corner', 0, x1 * TILE, y1 * TILE, false, 1, 0, 1, 'tl', HP * 2);
    spr(g, 'field_fence_corner', 0, x0 * TILE, y1 * TILE, false, 1, 0, 1, 'tl', HP * 3);

    // 飾り（花が多め、岩・切り株・茂みは少し）。畑と柵の近くは避ける
    const DECOR = ['decor_flower', 'decor_flower', 'decor_flower', 'decor_bush', 'decor_rock', 'decor_stump'];
    for (let ty = FOREST; ty < MAP_H - FOREST; ty++) {
      for (let tx = FOREST; tx < MAP_W - FOREST; tx++) {
        const r = rnd();
        if (r > 0.042) continue;
        if (tx >= x0 - 2 && tx <= x1 + 2 && ty >= y0 - 2 && ty <= y1 + 2) continue;
        const kind = DECOR[Math.floor(rnd() * DECOR.length)];
        const jx = Math.floor(rnd() * 9) - 4;
        const jy = Math.floor(rnd() * 9) - 4;
        spr(g, kind, 0, tx * TILE + jx, ty * TILE + jy, false, 1, 0, 1, 'tl', 0);
      }
    }

    groundDirty = false;
  }

  // 作物の並び（決まった乱数で、荒らされる順番を作る）
  function buildCrops() {
    crops.length = 0;
    const rnd = mulberry32(0x51ce);
    for (let j = 0; j < FIELD.h; j += 2) {
      const name = CROP_TYPES[(j / 2) % CROP_ROWS];
      for (let i = 0; i < FIELD.w; i++) {
        crops.push({ x: (FIELD.x0 + i) * TILE, y: (FIELD.y0 + j) * TILE, name, rank: 0, key: rnd() });
      }
    }
    const order = crops.slice().sort((a, b) => a.key - b.key);
    for (let i = 0; i < order.length; i++) order[i].rank = i;
    cropCount = crops.length;
  }

  // 雲の影（ふちが階段状のうすい影。つなぎ目なく繰り返せる）
  function buildCloud() {
    cloud = document.createElement('canvas');
    cloud.width = CLOUD_TILE;
    cloud.height = CLOUD_TILE;
    const g = cloud.getContext('2d');
    const rnd = mulberry32(0xc10d);
    const blobs = [
      [0.18, 0.2, 70, 34],
      [0.62, 0.34, 54, 26],
      [0.34, 0.7, 62, 30],
      [0.84, 0.78, 46, 22],
      [0.9, 0.12, 36, 18],
    ];
    for (let b = 0; b < blobs.length; b++) {
      const bx = blobs[b][0] * CLOUD_TILE;
      const by = blobs[b][1] * CLOUD_TILE;
      const rx = blobs[b][2];
      const ry = blobs[b][3];
      for (let layer = 0; layer < 4; layer++) {
        const k = 1 - layer * 0.2;
        g.fillStyle = 'rgba(16, 58, 70, 0.045)';
        g.beginPath();
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            ellipsePath(g, Math.round(bx + ox * CLOUD_TILE), Math.round(by + oy * CLOUD_TILE), Math.round(rx * k), Math.round(ry * k));
            // ふちに小さなこぶ
            for (let m = 0; m < 3; m++) {
              const a = rnd() * 6.283;
              ellipsePath(
                g,
                Math.round(bx + ox * CLOUD_TILE + Math.cos(a) * rx * 0.6 * k),
                Math.round(by + oy * CLOUD_TILE + Math.sin(a) * ry * 0.6 * k),
                Math.round(rx * 0.4 * k),
                Math.round(ry * 0.5 * k)
              );
            }
          }
        }
        g.fill();
      }
    }
  }

  // タイトル用の仮の game（形は contract の game と同じ。必要な分だけ）
  function buildTitleGame() {
    const boarDef = C.ENEMIES.boar;
    const enemies = [];
    const bands = [-112, -100, -122, 104, 118, 96];
    const speeds = [11, -9, 7, -12, 8, -6];
    for (let i = 0; i < bands.length; i++) {
      enemies.push({
        id: i + 1,
        def: boarDef,
        x: 0,
        y: FIELD.y0 * TILE + FIELD.h * TILE * 0.5 + bands[i],
        animT: i * 0.37,
        flip: speeds[i] < 0,
        hitT: 0,
        slowT: 0,
        dead: false,
        boss: false,
        hp: 1,
        maxHp: 1,
        _speed: speeds[i],
        _phase: i * 97,
      });
    }
    titleGame = {
      t: 0,
      farmer: {
        x: C.FIELD_CX + 2,
        y: C.FIELD_CY + 6,
        face: { x: 1, y: 0 },
        moving: false,
        walkT: 0,
        hurtT: 0,
        invulnT: 0,
        flip: false,
      },
      fieldHp: 1,
      fieldMaxHp: 1,
      fieldHurtT: 0,
      enemies,
      projectiles: [],
      gems: [],
      particles: [],
      floaters: [],
      effects: [],
      structures: [],
      puddles: [],
      weapons: {},
      buildingLv: {},
      arsenal: null,
      placeTarget: null,
      cam: { shake: 0 },
    };
  }

  // ----------------------------------------------------------
  // リサイズ
  // ----------------------------------------------------------
  let rowHead = new Int32Array(8);

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth || window.innerWidth || 1;
    const ch = canvas.clientHeight || window.innerHeight || 1;
    const devW = Math.max(1, Math.round(cw * dpr));
    const devH = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== devW) canvas.width = devW;
    if (canvas.height !== devH) canvas.height = devH;
    const scale = Math.max(1, Math.floor(Math.min(devW, devH) / C.VIEW_BASE));
    view.scale = scale;
    view.w = Math.max(1, Math.ceil(devW / scale));
    view.h = Math.max(1, Math.ceil(devH / scale));
    if (buf.width !== view.w) buf.width = view.w;
    if (buf.height !== view.h) buf.height = view.h;
    ctxMain.imageSmoothingEnabled = false;
    ctx.imageSmoothingEnabled = false;
    const rows = view.h + ROW_PAD + CULL_BOTTOM + 8;
    if (rowHead.length < rows) rowHead = new Int32Array(rows);
    camSnap = true;
  }

  function rebake() {
    groundDirty = true;
    bakeGround();
  }

  // ----------------------------------------------------------
  // カメラ
  // ----------------------------------------------------------
  function clampAxis(v, viewSize, mapSize) {
    if (mapSize <= viewSize) return (mapSize - viewSize) / 2;
    return clamp(v, 0, mapSize - viewSize);
  }

  function updateCamera(game, now, isTitle) {
    const dt = clamp(now - lastNow, 0, 0.1);
    lastNow = now;
    let tx;
    let ty;
    if (isTitle) {
      tx = C.FIELD_CX - view.w / 2;
      ty = C.FIELD_CY - view.h / 2;
      camSnap = true;
    } else {
      tx = game.farmer.x - view.w / 2;
      ty = game.farmer.y - 6 - view.h / 2;
    }
    if (camSnap || game !== lastGame) {
      camX = tx;
      camY = ty;
      camSnap = false;
    } else {
      const k = 1 - Math.exp(-dt * CAM_FOLLOW);
      camX += (tx - camX) * k;
      camY += (ty - camY) * k;
    }
    lastGame = game;
    camX = clampAxis(camX, view.w, MAP_PW);
    camY = clampAxis(camY, view.h, MAP_PH);
    camera.x = Math.round(camX);
    camera.y = Math.round(camY);
    // 画面揺れ（整数ドット）
    let sx = 0;
    let sy = 0;
    const sh = game.cam ? game.cam.shake : 0;
    if (sh > 0.2) {
      sx = Math.round(Math.sin(now * 91.7) * sh);
      sy = Math.round(Math.sin(now * 77.3 + 1.7) * sh);
    }
    dcx = camera.x + sx;
    dcy = camera.y + sy;
  }

  // ----------------------------------------------------------
  // タイトルの動き
  // ----------------------------------------------------------
  const BUTTERFLY_COLORS = ['#ffffff', '#ffd23f', '#ff8ad0', '#8fd8ff'];

  function updateTitle(now) {
    const g = titleGame;
    const W = view.w + 90;
    for (let i = 0; i < g.enemies.length; i++) {
      const e = g.enemies[i];
      e.x = camera.x - 45 + mod(e._phase + e._speed * now, W);
      e.animT = now * 5 + i * 0.7;
      e.flip = e._speed < 0;
    }
    const f = g.farmer;
    f.flip = mod(Math.floor(now / 4.5), 2) === 1;
    f.face.x = f.flip ? -1 : 1;
  }

  // ----------------------------------------------------------
  // Y ソートの入れ物
  // ----------------------------------------------------------
  const K_STRUCT = 1;
  const K_ENEMY = 2;
  const K_FARMER = 3;
  const K_VILLAGER = 4;
  let itCap = 1024;
  let itRef = new Array(itCap);
  let itKind = new Uint8Array(itCap);
  let itNext = new Int32Array(itCap);
  let itN = 0;

  function pushItem(kind, ref, footY) {
    const row = Math.floor(footY - dcy) + ROW_PAD;
    if (row < 0 || row >= rowHead.length) return;
    if (itN === itCap) {
      itCap *= 2;
      itRef.length = itCap;
      const k2 = new Uint8Array(itCap);
      k2.set(itKind);
      itKind = k2;
      const n2 = new Int32Array(itCap);
      n2.set(itNext);
      itNext = n2;
    }
    itRef[itN] = ref;
    itKind[itN] = kind;
    itNext[itN] = rowHead[row];
    rowHead[row] = itN;
    itN++;
  }

  // ----------------------------------------------------------
  // 描画部品
  // ----------------------------------------------------------
  const scratch = document.createElement('canvas');
  scratch.width = 96;
  scratch.height = 80;
  const sctx = scratch.getContext('2d');
  sctx.imageSmoothingEnabled = false;

  function visible(x, y) {
    const dx = x - dcx;
    const dy = y - dcy;
    return dx > -CULL_X && dx < view.w + CULL_X && dy > -CULL_TOP && dy < view.h + CULL_BOTTOM;
  }

  function structFootY(s) {
    return s.y + TILE / 2;
  }

  function structFrame(s, now) {
    if (s.type === 'wood_fence') return s.hp < s.maxHp * 0.5 ? 1 : 0;
    if (s.type === 'pumpkin_bomb') return s.flash ? ((now * 10) | 0) & 1 : 0;
    return 0;
  }

  // 進化したものは evo_ の絵に替える
  function structSprite(def, type) {
    if (def.evoSprite && curGame && (curGame.buildingLv[type] || 0) >= C.EVO_LEVEL && sprites.has(def.evoSprite)) return def.evoSprite;
    return def.sprite;
  }
  function weaponSprite(key) {
    const lv = curGame && curGame.weapons ? curGame.weapons[key] || 0 : 0;
    if (lv >= C.EVO_LEVEL && sprites.has('evo_' + key)) return 'evo_' + key;
    return key;
  }

  function drawStruct(c, s, now) {
    const def = C.BUILDINGS[s.type];
    if (!def) return;
    const flash = s.hitT > 0 || (s.flash && s.type !== 'pumpkin_bomb') ? 1 : 0;
    const frame = structFrame(s, now);
    const name = structSprite(def, s.type);
    const cool = s.type === 'pumpkin_bomb' && s.data && s.data.cool > 0;
    const alpha = cool ? 0.35 : 1;
    if (s.type === 'corn_turret') {
      // 台座＋砲身（8方向。撃った瞬間は少し後ろへ下がる）
      const evo = name === 'evo_corn_turret';
      const foot = s.y + TILE / 2;
      spr(c, evo ? 'evo_corn_base' : 'corn_base', 0, s.x, foot, false, alpha, flash, 1, 'foot', 0);
      const dir = s.aimDir || 0;
      const kick = s.recoil > 0 ? Math.round(s.recoil * 2.5) : 0;
      const d = CORN_DIRS[dir];
      spr(c, evo ? 'evo_corn_barrel' : 'corn_barrel', dir, s.x - d[0] * kick, foot - 11 - d[1] * kick, false, alpha, flash, 1, 'center', 0);
      return;
    }
    if (def.solid) spr(c, name, frame, s.x, s.y + TILE / 2, false, alpha, flash, 1, 'foot', 0);
    else spr(c, name, frame, s.x, s.y, false, alpha, flash, 1, 'center', 0);
    if (s.type === 'windmill') {
      // 羽根は別の絵を回す（真ん中が回転の中心）
      const bn = name === 'evo_windmill' ? 'evo_windmill_blades' : 'windmill_blades';
      const spin = s.data && s.data.spin !== undefined ? s.data.spin : now * 2.4;
      spr(c, bn, 0, s.x, s.y + TILE / 2 - spriteH(name) + 7, false, 1, flash, 1, 'center', spin);
    }
  }

  function drawEnemy(e, now) {
    const def = e.def;
    const sc = def.scale || 1;
    const frames = def.frames || 2;
    const frame = (e.animT | 0) % frames;
    const flash = e.hitT > 0 ? 1 : 0;
    const lift = def.flyer ? 6 + Math.round(Math.sin(now * 6 + (e.id || 0)) * 1.2) : 0;
    const y = e.y - lift;
    if (e.slowT > 0) {
      // 薄い水色味（小さな作業用 canvas に描いて、色を重ねてから貼る）
      sctx.clearRect(0, 0, 96, 80);
      spr(sctx, def.sprite, frame, 48, 64, e.flip, 1, flash, sc, 'foot', 0);
      sctx.globalCompositeOperation = 'source-atop';
      sctx.fillStyle = 'rgba(120, 200, 255, 0.4)';
      sctx.fillRect(0, 0, 96, 80);
      sctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(scratch, Math.round(e.x) - 48, Math.round(y) - 64);
    } else {
      spr(ctx, def.sprite, frame, e.x, y, e.flip, 1, flash, sc, 'foot', 0);
    }
  }

  function drawVillager(d) {
    const frame = d.moving ? (d.walkT | 0) & 1 : 0;
    const blink = d.hurtT > 0 && ((curNow * 18) | 0) % 2 === 1;
    spr(ctx, 'villager', frame, d.x, d.y, d.flip, blink ? 0.3 : 1, d.hurtT > 0 ? 0.4 : 0, 1, 'foot', 0);
    // 粒を吸い込んだ瞬間は白く光る
    if (d.absorbT > 0) spr(ctx, 'villager', frame, d.x, d.y, d.flip, d.absorbT / 0.16 * 0.7, 1, 1, 'foot', 0);
    if (d.hp < d.maxHp) hpBar(d.x, d.y - 20, 10, d.hp / d.maxHp);
  }

  function drawFarmer(f, now) {
    const blink = (f.hurtT > 0 || f.invulnT > 0) && ((now * 18) | 0) % 2 === 1;
    const frame = f.moving ? (f.walkT | 0) & 1 : 0;
    const absorbFlash = f.absorbT > 0 ? Math.min(0.45, f.absorbT * 2.5) : 0;
    spr(ctx, 'player', frame, f.x, f.y, f.flip, blink ? 0.3 : 1, absorbFlash, 1, 'foot', 0);
    const g = curGame;
    const A = g && g.arsenal;
    if (A && g.weapons) {
      // ひまわり：農家のそばに浮かぶ花と、回る花びら
      if (g.weapons.sunflower > 0) {
        spr(ctx, 'sunflower', 0, f.x, f.y - 24 + Math.round(Math.sin(now * 3)), false, 1, 0, 1, 'center', now * 1.2);
        const pn = weaponSprite('sunflower') === 'evo_sunflower' ? 'petal' : 'petal';
        for (let i = 0; i < A.sunN; i++) spr(ctx, pn, 0, A.sunX[i], A.sunY[i], false, 1, 0, 1, 'center', A.sunAng * 2 + i);
      }
      // 雷雲：農家の上に浮かぶ
      if (g.weapons.thunder > 0) spr(ctx, 'rain_cloud', A.cloudT > 0 ? 1 : 0, f.x, f.y - 36 + Math.round(Math.sin(now * 2)), false, 1, 0, 1, 'center', 0);
    }
  }

  function hpBar(cx, top, w, ratio) {
    const x = Math.round(cx - w / 2);
    const y = Math.round(top);
    ctx.fillStyle = '#1b1620';
    ctx.fillRect(x - 1, y - 1, w + 2, 4);
    ctx.fillStyle = '#5a2a2a';
    ctx.fillRect(x, y, w, 2);
    const r = clamp(ratio, 0, 1);
    ctx.fillStyle = r > 0.5 ? '#6fe36b' : r > 0.25 ? '#ffd23f' : '#ff5a4d';
    const fw = r > 0 ? Math.max(1, Math.round(w * r)) : 0;
    if (fw > 0) ctx.fillRect(x, y, fw, 2);
    lastFill = '';
  }

  // ---- effects ----
  function fxSwing(fx, u, game) {
    let cx = fx.x;
    let cy = fx.y - 4;
    const f = game.farmer;
    if (f) {
      // 農家の近くで始まった振りは、農家について動く
      if (fx._ox === undefined) {
        const ox = fx.x - f.x;
        const oy = fx.y - f.y;
        fx._ox = Math.abs(ox) < 12 && Math.abs(oy) < 12 ? ox : null;
        fx._oy = oy;
      }
      if (fx._ox !== null) {
        cx = f.x + fx._ox;
        cy = f.y + fx._oy - 4;
      }
    }
    cx = Math.round(cx);
    cy = Math.round(cy);
    const r = fx.r;
    const head = (fx.rot || 0) + easeOut(u * 0.9 + 0.1) * 6.2832;
    const life = u < 0.7 ? 1 : (1 - u) / 0.3;
    const L = 2.3 * (1 - u * 0.55);
    const n = Math.min(110, Math.max(12, Math.ceil(L * r * 0.9)));
    const base = fx.color;
    const buckets = [
      [0, 0.18, base || '#ffffff', 3, 1],
      [0.18, 0.5, base || '#fff3a0', 2, 0.85],
      [0.5, 1, base || '#ffd23f', 1, 0.6],
    ];
    for (let b = 0; b < 3; b++) {
      const bk = buckets[b];
      const i0 = Math.floor(bk[0] * n);
      const i1 = Math.floor(bk[1] * n);
      ctx.globalAlpha = life * bk[4];
      ctx.fillStyle = bk[2];
      ctx.beginPath();
      const t = bk[3];
      for (let i = i0; i < i1; i++) {
        const a = head - (i / n) * L;
        const px = Math.round(cx + Math.cos(a) * r);
        const py = Math.round(cy + Math.sin(a) * r);
        if (t === 3) {
          ctx.rect(px - 1, py - 1, 2, 2);
          ctx.rect(px, py, 1, 1);
        } else if (t === 2) ctx.rect(px, py, 2, 1);
        else ctx.rect(px, py, 1, 1);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (u < 0.92) {
      spr(ctx, weaponSprite('hoe'), 0, cx + Math.cos(head) * r * 0.72, cy + Math.sin(head) * r * 0.72, false, life, 0, 1, 'center', head);
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function fxRing(fx, u) {
    const cx = Math.round(fx.x);
    const cy = Math.round(fx.y);
    const R = Math.round(fx.r * easeOut(u));
    const a = 1 - u * u;
    // うしろの薄い輪
    ctx.globalAlpha = a * 0.5;
    ctx.fillStyle = '#5fb8ff';
    ctx.beginPath();
    ringPath(ctx, cx, cy, Math.round(R * 0.8), Math.round(R * 0.8) - 1);
    ctx.fill();
    // 主の輪
    ctx.globalAlpha = a;
    ctx.fillStyle = fx.color || '#8fd8ff';
    ctx.beginPath();
    ringPath(ctx, cx, cy, R, R - (u < 0.55 ? 2 : 1));
    ctx.fill();
    if (u < 0.5) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ringPath(ctx, cx, cy, R, R - 1);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function fxExplosion(fx, u) {
    const cx = Math.round(fx.x);
    const cy = Math.round(fx.y);
    const e = easeOut(u);
    const R = fx.r * (0.3 + 0.7 * e);
    const a = u < 0.5 ? 1 : 1 - (u - 0.5) / 0.5;
    ctx.globalAlpha = a;
    ctx.fillStyle = fx.color || '#e8501a';
    ctx.beginPath();
    discPath(ctx, cx, cy, R);
    ctx.fill();
    ctx.fillStyle = '#ff9a2e';
    ctx.beginPath();
    discPath(ctx, cx, cy, R * 0.82);
    ctx.fill();
    ctx.fillStyle = '#ffe45e';
    ctx.beginPath();
    discPath(ctx, cx, cy, R * 0.58 * (1 - u * 0.5));
    ctx.fill();
    if (u < 0.65) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      discPath(ctx, cx, cy, fx.r * 0.34 * (1 - u / 0.65));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function fxPoof(fx, u) {
    const cx = fx.x;
    const cy = fx.y;
    const e = easeOut(u);
    const a = 1 - u * u;
    ctx.globalAlpha = a;
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass === 0 ? '#ffffff' : '#d4dee8';
      ctx.beginPath();
      for (let k = pass; k < 7; k += 2) {
        const ang = k * 0.9 + (fx.rot || 0);
        const d = fx.r * e * (0.55 + ((k * 37) % 10) / 22);
        const rho = 2.8 * (1 - u * 0.5) - (k % 3) * 0.4;
        const px = Math.round(cx + Math.cos(ang) * d);
        const py = Math.round(cy + Math.sin(ang) * d * 0.7 - u * 4);
        dotPath(ctx, px, py, rho >= 2.2 ? 3 : rho >= 1.4 ? 2 : 1);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function fxHeal(fx, u) {
    const cx = Math.round(fx.x);
    const cy = Math.round(fx.y);
    for (let k = 0; k < 3; k++) {
      const ui = clamp((u - k * 0.12) / 0.76, 0, 1);
      if (ui <= 0 || ui >= 1) continue;
      const x = cx + (k === 0 ? -5 : k === 1 ? 1 : 6);
      const y = Math.round(cy - 4 - ui * 15 - k * 2);
      ctx.globalAlpha = Math.sin(ui * Math.PI);
      ctx.fillStyle = '#1f7a3a';
      ctx.fillRect(x - 3, y - 1, 7, 3);
      ctx.fillRect(x - 1, y - 3, 3, 7);
      ctx.fillStyle = fx.color || '#7dff7a';
      ctx.fillRect(x - 2, y, 5, 1);
      ctx.fillRect(x, y - 2, 1, 5);
      ctx.fillStyle = '#e8ffe0';
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function fxSpark(fx, u) {
    const cx = fx.x;
    const cy = fx.y;
    const e = easeOut(u);
    ctx.globalAlpha = 1 - u;
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass === 0 ? fx.color || '#fff6a0' : '#ffffff';
      ctx.beginPath();
      for (let k = pass; k < 6; k += 2) {
        const ang = k * 1.0472 + (fx.rot || 0);
        const d = fx.r * (0.2 + 0.8 * e);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        ctx.rect(Math.round(cx + ca * d), Math.round(cy + sa * d), 1, 1);
        if (u < 0.6) ctx.rect(Math.round(cx + ca * d * 0.6), Math.round(cy + sa * d * 0.6), 1, 1);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  const SPLASH_COLORS = ['#8fd8ff', '#ffffff', '#5fb8ff'];
  function fxSplash(fx, u) {
    const cx = fx.x;
    const cy = fx.y;
    const r = fx.r;
    ctx.globalAlpha = 1 - u * u;
    for (let pass = 0; pass < 3; pass++) {
      ctx.fillStyle = pass === 0 && fx.color ? fx.color : SPLASH_COLORS[pass];
      ctx.beginPath();
      for (let k = pass; k < 9; k += 3) {
        const ang = -2.7 + (k / 8) * 2.25 + (fx.rot || 0) * 0.2;
        const v = r * 2.5 * (0.65 + ((k * 7) % 5) / 14);
        const px = Math.round(cx + Math.cos(ang) * v * u);
        const py = Math.round(cy + Math.sin(ang) * v * u + r * 2.2 * u * u);
        ctx.rect(px, py, u < 0.55 ? 2 : 1, u < 0.55 ? 2 : 1);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  // 扇形の火
  function fxFlame(fx, u) {
    const cx = Math.round(fx.x);
    const cy = Math.round(fx.y);
    const half = (fx.arc || 0.9) * 0.5;
    const a = fx.rot || 0;
    const reach = easeOut(Math.min(1, u * 1.6));
    const n = Math.round(fx.r * 0.9 * (fx.big ? 1.4 : 1));
    ctx.globalAlpha = u < 0.6 ? 1 : (1 - u) / 0.4;
    for (let c = 0; c < FLAME_COLORS.length; c++) {
      ctx.fillStyle = FLAME_COLORS[c];
      ctx.beginPath();
      for (let k = c; k < n; k += FLAME_COLORS.length) {
        const h = ((k * 2654435761) >>> 0) / 4294967296;
        const h2 = ((k * 40503 + 17) >>> 0) % 1000 / 1000;
        const d = fx.r * reach * (0.25 + 0.75 * h) * (1 - c * 0.08);
        const ang = a + (h2 - 0.5) * 2 * half;
        const sz = d < fx.r * 0.5 ? 1 : 2;
        ctx.rect(Math.round(cx + Math.cos(ang) * d), Math.round(cy + Math.sin(ang) * d - u * 3), sz, sz);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  // 雲から落ちる雷（ギザギザの線）
  function fxLightning(fx, u) {
    const tx = Math.round(fx.x);
    const ty = Math.round(fx.y);
    const sx = Math.round(fx.sx !== undefined ? fx.sx : fx.x);
    const sy = Math.round(fx.sy !== undefined ? fx.sy : fx.y - 34);
    const segs = 6;
    ctx.globalAlpha = u < 0.5 ? 1 : (1 - u) / 0.5;
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass === 0 ? '#ffe45e' : '#ffffff';
      ctx.beginPath();
      let px = sx;
      let py = sy;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const nx = Math.round(sx + (tx - sx) * t + (i < segs ? (((i * 7 + sx) % 7) - 3) : 0));
        const ny = Math.round(sy + (ty - sy) * t);
        const steps = Math.max(Math.abs(nx - px), Math.abs(ny - py));
        for (let k = 0; k <= steps; k++) {
          const q = steps > 0 ? k / steps : 0;
          const x = Math.round(px + (nx - px) * q);
          const y = Math.round(py + (ny - py) * q);
          if (pass === 0) ctx.rect(x - 1, y, 3, 1);
          else ctx.rect(x, y, 1, 1);
        }
        px = nx;
        py = ny;
      }
      ctx.fill();
    }
    if (fx.r > 0 && u < 0.6) {
      ctx.globalAlpha = 0.5 * (1 - u / 0.6);
      ctx.fillStyle = '#fff7a0';
      ctx.beginPath();
      ringPath(ctx, tx, ty, Math.round(fx.r * (0.5 + u)), Math.max(0, Math.round(fx.r * (0.5 + u)) - 1));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function fxAbsorb(fx, u, game) {
    const f = game && game.farmer;
    const cx = Math.round(f ? f.x : fx.x);
    const cy = Math.round((f ? f.y : fx.y) - 6);
    const e = easeOut(u);
    const R = Math.max(2, Math.round(fx.r * (1 - e * 0.85)));
    const a = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
    ctx.globalAlpha = a * 0.85;
    ctx.fillStyle = fx.color || '#7dff9b';
    ctx.beginPath();
    ringPath(ctx, cx, cy, R, Math.max(0, R - 1));
    ctx.fill();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    const d = fx.r * (1 - e);
    for (let k = 0; k < 4; k++) {
      const ang = (fx.rot || 0) + k * 1.5708;
      const px = Math.round(cx + Math.cos(ang) * d);
      const py = Math.round(cy + Math.sin(ang) * d);
      ctx.rect(px, py, 1, 1);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
    lastFill = '';
  }

  function drawEffect(fx, game) {
    const dur = fx.dur > 0 ? fx.dur : 0.3;
    const u = clamp(fx.t / dur, 0, 1);
    switch (fx.kind) {
      case 'swing':
        fxSwing(fx, u, game);
        break;
      case 'ring':
        fxRing(fx, u);
        break;
      case 'explosion':
        fxExplosion(fx, u);
        break;
      case 'poof':
        fxPoof(fx, u);
        break;
      case 'heal':
        fxHeal(fx, u);
        break;
      case 'spark':
        fxSpark(fx, u);
        break;
      case 'splash':
        fxSplash(fx, u);
        break;
      case 'absorb':
        fxAbsorb(fx, u, game);
        break;
      case 'flame':
        fxFlame(fx, u);
        break;
      case 'lightning':
        fxLightning(fx, u);
        break;
      default:
        break;
    }
  }

  // ---- projectile ----
  function drawProjectile(p, now) {
    const lift = LIFT_SHOT;
    switch (p.kind) {
      case 'seed':
        spr(ctx, 'seed', 0, p.x, p.y - lift, false, 1, 0, 1, 'center', 0);
        break;
      case 'sickle':
        spr(ctx, weaponSprite('sickle'), 0, p.x, p.y - lift, false, 1, 0, 1, 'center', p.rot !== undefined ? p.rot : p.t * 18);
        break;
      case 'pitchfork': {
        const ang = p.vx !== 0 || p.vy !== 0 ? Math.atan2(p.vy, p.vx) : p.rot || 0;
        spr(ctx, weaponSprite('pitchfork'), 0, p.x, p.y - lift, false, 1, 0, 1, 'center', ang);
        break;
      }
      case 'bomb':
        spr(ctx, weaponSprite('fertilizer'), 0, p.x, p.y - (p.z || 0), false, 1, 0, 1, 'center', p.rot !== undefined && p.rot !== 0 ? p.rot : p.t * 7);
        break;
      case 'tomato':
        spr(ctx, 'tomato', 0, p.x, p.y - (p.z || 0), false, 1, 0, 1, 'center', p.t * 6);
        break;
      case 'fruit':
        spr(ctx, 'chili_fruit', 0, p.x, p.y - (p.z || 0), false, 1, 0, 1, 'center', p.t * 6);
        break;
      case 'kernel':
        spr(ctx, 'corn_kernel', 0, p.x, p.y - lift, false, 1, 0, 1, 'center', Math.atan2(p.dy, p.dx));
        break;
      case 'bee': {
        const bob = Math.round(Math.sin(now * 9 + p.x * 0.3) * 1);
        if (p.fl === 2) spr(ctx, 'queen_bee', ((now * 14) | 0) & 1, p.x, p.y - lift - 1 + bob, p.vx < 0, 1, 0, 1, 'center', 0);
        else spr(ctx, 'bee', ((now * 14) | 0) & 1, p.x, p.y - lift - 1 + bob, p.vx < 0, 1, 0, 1, 'center', 0);
        break;
      }
      default:
        break;
    }
  }

  // ---- 影（1 本のパスにまとめて 1 回で塗る。重なっても濃くならない） ----
  function shadowPass(game) {
    ctx.beginPath();
    const gems = game.gems;
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (!visible(g.x, g.y + 4)) continue;
      shadowPath(ctx, Math.round(g.x), Math.round(g.y + 2), Math.max(1, spriteW(g.sprite) * 0.38 - (g.z || 0) * 0.12));
    }
    const es = game.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || !visible(e.x, e.y)) continue;
      const def = e.def;
      const rx = spriteW(def.sprite) * (def.scale || 1) * (def.flyer ? 0.3 : 0.42);
      shadowPath(ctx, Math.round(e.x), Math.round(e.y - 1), rx);
    }
    const ss = game.structures;
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      const def = C.BUILDINGS[s.type];
      if (!def || !def.solid || !visible(s.x, s.y + TILE / 2)) continue;
      shadowPath(ctx, Math.round(s.x), Math.round(s.y + TILE / 2 - 1), 7);
    }
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      if (s.type === 'villager_house' && s.data && s.data.alive && visible(s.data.x, s.data.y)) shadowPath(ctx, Math.round(s.data.x), Math.round(s.data.y - 1), 4);
    }
    const f = game.farmer;
    shadowPath(ctx, Math.round(f.x), Math.round(f.y - 1), 5);
    const ps = game.projectiles;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (!visible(p.x, p.y)) continue;
      if (p.kind === 'bomb' || p.kind === 'tomato' || p.kind === 'fruit') shadowPath(ctx, Math.round(p.x), Math.round(p.y), Math.max(2, 4 - (p.z || 0) / 14));
      else if (p.kind === 'bee') shadowPath(ctx, Math.round(p.x), Math.round(p.y), 2);
      else if (p.kind === 'sickle' || p.kind === 'pitchfork' || p.kind === 'kernel') shadowPath(ctx, Math.round(p.x), Math.round(p.y), 3);
    }
    ctx.fillStyle = SHADOW_COLOR;
    ctx.fill();
    lastFill = '';
  }

  // ---- 射程の輪 ----
  const RANGE_COLORS = { attack: '#ffe45e', blast: '#ff8a3a', heal: '#7dff9b', boost: '#8fd8ff', gather: '#ffffff' };
  function drawRangeRing(cx, cy, r, kind, now, strong) {
    const col = RANGE_COLORS[kind] || '#ffffff';
    // 中はうっすら塗る
    ctx.globalAlpha = strong ? 0.14 : 0.1;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 6.2832);
    ctx.fill();
    // 縁は点線（ゆっくり回る）。明るい草の上でも見えるよう、1 ドット下に濃い影をつける
    const n = Math.max(24, Math.round((6.2832 * r) / 3));
    const off = (now * 0.35) % (6.2832 / n);
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = pass === 0 ? 0.35 : strong ? 1 : 0.8;
      ctx.fillStyle = pass === 0 ? '#2b1a2f' : col;
      for (let i = 0; i < n; i++) {
        if (i % 4 === 3) continue;
        const a = (i / n) * 6.2832 + off;
        ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r) + (pass === 0 ? 1 : 0), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
    lastFill = '';
  }
  function drawRangeHint(game, now) {
    const aim = game.aim;
    if (!game.grid || !aim) return;
    // 置いてある物にカーソル（スマホはタップ）を合わせたとき：その物の射程
    if (aim.on) {
      const s = game.grid.structAt(Math.floor(aim.x / TILE), Math.floor(aim.y / TILE));
      if (s) {
        const rg = buildingRange(game, s.type);
        if (rg && rg.r > 0) drawRangeRing(s.x, s.y, rg.r, rg.kind, now, true);
        return;
      }
    }
    // 置く前：選んでいる物を置くマスでの射程
    const pt = game.placeTarget;
    if (!pt || pt.none) return;
    const rg = buildingRange(game, pt.type);
    if (rg && rg.r > 0) drawRangeRing((pt.tx + 0.5) * TILE, (pt.ty + 0.5) * TILE, rg.r, rg.kind, now, false);
  }

  // ---- 置く場所の枠とプレビュー ----
  function drawPlaceTarget(pt, now) {
    if (pt.none) return;
    // 置ける範囲（農家のまわり）をうっすら
    const R = C.PLACE_RANGE;
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#ffffff';
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R) continue;
        ctx.fillRect((pt.fx + dx) * TILE + 1, (pt.fy + dy) * TILE + 1, TILE - 2, TILE - 2);
      }
    }
    // 範囲の外周に細い線
    ctx.globalAlpha = 0.45;
    const ins = (dx, dy) => dx * dx + dy * dy <= R * R;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (!ins(dx, dy)) continue;
        const x0 = (pt.fx + dx) * TILE;
        const y0 = (pt.fy + dy) * TILE;
        if (!ins(dx, dy - 1)) ctx.fillRect(x0, y0, TILE, 1);
        if (!ins(dx, dy + 1)) ctx.fillRect(x0, y0 + TILE - 1, TILE, 1);
        if (!ins(dx - 1, dy)) ctx.fillRect(x0, y0, 1, TILE);
        if (!ins(dx + 1, dy)) ctx.fillRect(x0 + TILE - 1, y0, 1, TILE);
      }
    }
    ctx.globalAlpha = 1;
    const x = pt.tx * TILE;
    const y = pt.ty * TILE;
    const pulse = 0.5 + 0.5 * Math.sin(now * 9);
    const ok = pt.ok;
    const def = C.BUILDINGS[pt.type];
    // 半透明のプレビュー
    if (def) {
      const lift = ok && pulse > 0.5 ? 1 : 0;
      const a = ok ? 0.6 : 0.3;
      if (def.solid) spr(ctx, def.sprite, 0, x + TILE / 2, y + TILE - lift, false, a, 0, 1, 'foot', 0);
      else spr(ctx, def.sprite, 0, x + TILE / 2, y + TILE / 2 - lift, false, a, 0, 1, 'center', 0);
    }
    // 枠
    ctx.globalAlpha = 0.14 + 0.1 * pulse;
    ctx.fillStyle = ok ? '#ffffff' : '#ff3b30';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.globalAlpha = 0.55 + 0.45 * pulse;
    ctx.fillStyle = ok ? (pulse > 0.5 ? '#ffe45e' : '#ffffff') : pulse > 0.5 ? '#ff5a4d' : '#ff2a1f';
    ctx.fillRect(x, y, TILE, 1);
    ctx.fillRect(x, y + TILE - 1, TILE, 1);
    ctx.fillRect(x, y + 1, 1, TILE - 2);
    ctx.fillRect(x + TILE - 1, y + 1, 1, TILE - 2);
    ctx.globalAlpha = 1;
    // 四隅を強調
    ctx.fillStyle = ok ? '#ffffff' : '#ffb0a8';
    ctx.fillRect(x, y, 3, 2);
    ctx.fillRect(x, y, 2, 3);
    ctx.fillRect(x + TILE - 3, y, 3, 2);
    ctx.fillRect(x + TILE - 2, y, 2, 3);
    ctx.fillRect(x, y + TILE - 2, 3, 2);
    ctx.fillRect(x, y + TILE - 3, 2, 3);
    ctx.fillRect(x + TILE - 3, y + TILE - 2, 3, 2);
    ctx.fillRect(x + TILE - 2, y + TILE - 3, 2, 3);
    lastFill = '';
  }

  // ----------------------------------------------------------
  // 本体
  // ----------------------------------------------------------
  function draw(gameIn, now) {
    if (!ground || groundDirty) bakeGround();
    if (!cloud) buildCloud();
    if (cropCount === 0) buildCrops();

    const isTitle = !gameIn;
    let game = gameIn;
    if (isTitle) {
      if (!titleGame) buildTitleGame();
      game = titleGame;
    }
    curGame = game;
    curNow = now;
    updateCamera(game, now, isTitle);
    if (isTitle) updateTitle(now);

    lastFill = '';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    // ---- 地面（1 回の drawImage。画面がマップからはみ出す分は背景色） ----
    const vw = view.w;
    const vh = view.h;
    const sx0 = Math.max(0, dcx);
    const sy0 = Math.max(0, dcy);
    const sx1 = Math.min(MAP_PW, dcx + vw);
    const sy1 = Math.min(MAP_PH, dcy + vh);
    if (sx0 > dcx || sy0 > dcy || sx1 < dcx + vw || sy1 < dcy + vh) {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, vw, vh);
      lastFill = '';
    }
    if (sx1 > sx0 && sy1 > sy0) ctx.drawImage(ground, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - dcx, sy0 - dcy, sx1 - sx0, sy1 - sy0);

    // 以降は世界座標で描く
    ctx.setTransform(1, 0, 0, 1, -dcx, -dcy);

    // ---- 畑の作物（荒らされ具合 = 1 - fieldHp/fieldMaxHp。決まった順に荒らされたコマへ） ----
    const ratio = game.fieldMaxHp > 0 ? clamp(game.fieldHp / game.fieldMaxHp, 0, 1) : 1;
    const ruined = Math.round((1 - ratio) * cropCount);
    for (let i = 0; i < cropCount; i++) {
      const c = crops[i];
      if (c.x + TILE < dcx || c.x > dcx + vw || c.y + TILE < dcy || c.y > dcy + vh) continue;
      spr(ctx, c.name, c.rank < ruined ? 1 : 0, c.x, c.y, false, 1, 0, 1, 'tl', 0);
    }
    if (game.fieldHurtT > 0) {
      // 畑に敵がいる間、土がうっすら赤く脈打つ
      ctx.globalAlpha = 0.07 + 0.05 * Math.sin(now * 14);
      ctx.fillStyle = '#ff3b30';
      ctx.fillRect(FIELD.x0 * TILE, FIELD.y0 * TILE, FIELD.w * TILE, FIELD.h * TILE);
      ctx.globalAlpha = 1;
      lastFill = '';
    }

    // ---- 平らな設置物（トゲ・カボチャ爆弾） ----
    const ss = game.structures;
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      const def = C.BUILDINGS[s.type];
      if (!def || def.solid || !visible(s.x, s.y + TILE / 2)) continue;
      drawStruct(ctx, s, now);
    }

    // ---- 雲の影（地面の上、立つものの下） ----
    {
      const ox = now * 6.5;
      const oy = now * 2.8;
      const startX = -mod(dcx - ox, CLOUD_TILE);
      const startY = -mod(dcy - oy, CLOUD_TILE);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let y = Math.floor(startY); y < vh; y += CLOUD_TILE) {
        for (let x = Math.floor(startX); x < vw; x += CLOUD_TILE) ctx.drawImage(cloud, x, y);
      }
      ctx.setTransform(1, 0, 0, 1, -dcx, -dcy);
    }

    // ---- 水たまり・火の床（地面の上） ----
    const pud = game.puddles;
    if (pud) {
      for (let i = 0; i < pud.length; i++) {
        const q = pud[i];
        if (!visible(q.x, q.y)) continue;
        const left = q.dur - q.t;
        const al = left < 0.6 ? Math.max(0, left / 0.6) : 1;
        if (q.kind === 0) {
          const sc = Math.max(0.5, q.r / 12);
          spr(ctx, 'tomato_puddle', 0, q.x, q.y, false, 0.9 * al, 0, sc, 'center', 0);
        } else {
          ctx.globalAlpha = 0.28 * al;
          ctx.fillStyle = '#ff5a1f';
          ctx.beginPath();
          ctx.ellipse(Math.round(q.x), Math.round(q.y), q.r, q.r * 0.7, 0, 0, 6.2832);
          ctx.fill();
          ctx.globalAlpha = al;
          ctx.fillStyle = FLAME_COLORS[((now * 9 + q.x) | 0) & 3];
          ctx.beginPath();
          for (let k = 0; k < 5; k++) {
            const a2 = k * 1.9 + q.x;
            const d = q.r * 0.7 * (0.3 + ((k * 37 + (now * 6) | 0) % 10) / 14);
            ctx.rect(Math.round(q.x + Math.cos(a2) * d), Math.round(q.y + Math.sin(a2) * d * 0.7 - ((now * 12 + k) % 3)), 2, 2);
          }
          ctx.fill();
          ctx.globalAlpha = 1;
          lastFill = '';
        }
      }
    }

    // ---- 影 ----
    shadowPass(game);

    // ---- 経験値の粒 ----
    const gems = game.gems;
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (!visible(g.x, g.y + 4)) continue;
      const lift = Math.round(g.z || 0);
      const gy = g.y - 1 - lift;
      if (g.magnet && g.magT >= 0.06) {
        let tx = (g.px !== undefined ? g.px : g.x) - g.x;
        let ty = (g.py !== undefined ? g.py : g.y) - g.y;
        const tl = Math.hypot(tx, ty);
        if (tl > 0.2) {
          const span = Math.min(13, tl * 2.5 + 3);
          tx = (tx / tl) * span;
          ty = (ty / tl) * span;
          const col = GEM_COLORS[g.sprite] || '#7dff9b';
          for (let k = 1; k <= 3; k++) {
            const u = k / 3;
            ctx.globalAlpha = 0.85 - k * 0.22;
            ctx.fillStyle = k === 1 ? '#ffffff' : col;
            const sz = k === 3 ? 1 : 2;
            ctx.fillRect(Math.round(g.x + tx * u - sz * 0.5), Math.round(gy + ty * u - sz * 0.5), sz, sz);
          }
          ctx.globalAlpha = 1;
          lastFill = '';
        }
      }
      const ph = g.x * 0.37 + g.y * 0.21;
      const bob = lift > 0 || g.magnet ? 0 : Math.round(Math.sin(now * 4 + ph));
      if (g.red) {
        // まとめの赤い粒：脈打つ光の輪（値が増えた瞬間は白く強く光る）
        const pulse = 0.5 + 0.5 * Math.sin(now * 5);
        const fl = g.flashT > 0 ? g.flashT / 0.25 : 0;
        ctx.globalAlpha = 0.22 + 0.18 * pulse + 0.4 * fl;
        ctx.fillStyle = fl > 0.3 ? '#ffffff' : '#ff6a5a';
        const rr = 9 + Math.round(pulse * 2 + fl * 3);
        ctx.beginPath();
        ctx.arc(Math.round(g.x), Math.round(gy + bob), rr, 0, 6.283);
        ctx.fill();
        ctx.globalAlpha = 1;
        lastFill = '';
      }
      const frame = g.magnet ? (((now * 16) | 0) & 1) : mod(now * 1.6 + ph, 1) < 0.22 ? 1 : 0;
      spr(ctx, g.sprite, frame, g.x, gy + bob, false, 1, 0, 1, 'center', 0);
    }

    // ---- Y ソート：立つ設置物・敵・農家 ----
    const rows = vh + ROW_PAD + CULL_BOTTOM + 8;
    if (rowHead.length < rows) rowHead = new Int32Array(rows);
    rowHead.fill(-1, 0, rows);
    itN = 0;
    pushItem(K_FARMER, game.farmer, game.farmer.y);
    const es = game.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || !visible(e.x, e.y)) continue;
      pushItem(K_ENEMY, e, e.y);
    }
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      const def = C.BUILDINGS[s.type];
      if (!def || !def.solid || !visible(s.x, s.y + TILE / 2)) continue;
      pushItem(K_STRUCT, s, structFootY(s));
      if (s.type === 'villager_house' && s.data && s.data.alive && visible(s.data.x, s.data.y)) pushItem(K_VILLAGER, s, s.data.y);
    }
    for (let row = 0; row < rows; row++) {
      let i = rowHead[row];
      while (i >= 0) {
        const kind = itKind[i];
        const ref = itRef[i];
        if (kind === K_ENEMY) drawEnemy(ref, now);
        else if (kind === K_STRUCT) drawStruct(ctx, ref, now);
        else if (kind === K_VILLAGER) drawVillager(ref.data);
        else drawFarmer(ref, now);
        i = itNext[i];
      }
    }
    // 参照を残さない
    for (let i = 0; i < itN; i++) itRef[i] = null;

    // ---- HP バー（ボスと傷んだ設置物） ----
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.boss || e.dead || !visible(e.x, e.y)) continue;
      const sc = e.def.scale || 1;
      hpBar(e.x, e.y - spriteH(e.def.sprite) * sc - 5, 26, e.hp / e.maxHp);
    }
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      if (s.hp >= s.maxHp || !visible(s.x, s.y + TILE / 2)) continue;
      const def = C.BUILDINGS[s.type];
      const top = def && def.solid ? s.y + TILE / 2 - spriteH(def.sprite) - 4 : s.y - 11;
      hpBar(s.x, top, 12, s.hp / s.maxHp);
    }

    // ---- 弾 ----
    const ps = game.projectiles;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (!visible(p.x, p.y)) continue;
      drawProjectile(p, now);
    }

    // ---- 効果 ----
    const fxs = game.effects;
    for (let i = 0; i < fxs.length; i++) {
      const fx = fxs[i];
      if (!visible(fx.x, fx.y + fx.r)) continue;
      drawEffect(fx, game);
    }

    // ---- 粒（整数ドットの四角。寿命の終わりで薄く） ----
    lastFill = '';
    const qs = game.particles;
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      if (!visible(q.x, q.y)) continue;
      const u = q.t / q.life;
      ctx.globalAlpha = u > 0.55 ? Math.max(0, 1 - (u - 0.55) / 0.45) : 1;
      fill(ctx, q.color);
      const sz = Math.max(1, Math.round(q.size));
      ctx.fillRect(Math.round(q.x - sz / 2), Math.round(q.y - sz / 2), sz, sz);
    }
    ctx.globalAlpha = 1;

    // ---- 射程（置く前のカーソル／置いてある物にカーソル） ----
    if (!isTitle) drawRangeHint(game, now);

    // ---- 置く場所 ----
    if (game.placeTarget) drawPlaceTarget(game.placeTarget, now);

    // ---- タイトルの蝶 ----
    if (isTitle) drawButterflies(now);

    // ---- 拡大して貼る ----
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sc = view.scale;
    ctxMain.imageSmoothingEnabled = false;
    ctxMain.drawImage(buf, 0, 0, vw, vh, 0, 0, vw * sc, vh * sc);

    // ---- ダメージ数字（デバイス解像度） ----
    const fls = game.floaters;
    if (fls.length > 0) {
      const fs = Math.max(8, Math.round(8 * sc));
      ctxMain.font = fs + 'px DotGothic16, "DotGothic16", monospace';
      ctxMain.textAlign = 'center';
      ctxMain.textBaseline = 'middle';
      ctxMain.lineJoin = 'round';
      ctxMain.lineWidth = Math.max(2, Math.round(sc * 1.6));
      ctxMain.strokeStyle = '#1b1620';
      for (let i = 0; i < fls.length; i++) {
        const fl = fls[i];
        const x = (Math.round(fl.x) - dcx) * sc;
        const y = (Math.round(fl.y) - dcy) * sc;
        if (x < -80 || y < -40 || x > vw * sc + 80 || y > vh * sc + 40) continue;
        const u = fl.t / fl.life;
        ctxMain.globalAlpha = u > 0.6 ? Math.max(0, 1 - (u - 0.6) / 0.4) : 1;
        ctxMain.strokeText(fl.text, x, y);
        ctxMain.fillStyle = fl.color;
        ctxMain.fillText(fl.text, x, y);
      }
      ctxMain.globalAlpha = 1;
    }
  }

  function drawButterflies(now) {
    for (let i = 0; i < 4; i++) {
      const t = now * (0.5 + i * 0.11) + i * 5.1;
      const cx = C.FIELD_CX + Math.sin(t * 0.7 + i) * (58 + i * 12);
      const cy = C.FIELD_CY + Math.sin(t * 0.9 + i * 2) * (46 + i * 8) - 6;
      const bx = Math.round(cx + Math.sin(t * 5) * 3);
      const by = Math.round(cy + Math.sin(t * 7) * 3);
      const open = (((now * 9 + i) | 0) & 1) === 0;
      ctx.fillStyle = BUTTERFLY_COLORS[i];
      if (open) {
        ctx.fillRect(bx - 2, by - 1, 2, 2);
        ctx.fillRect(bx + 1, by - 1, 2, 2);
      } else {
        ctx.fillRect(bx - 1, by - 1, 1, 2);
        ctx.fillRect(bx + 1, by - 1, 1, 2);
      }
      ctx.fillStyle = '#3a2a40';
      ctx.fillRect(bx, by - 1, 1, 2);
    }
    lastFill = '';
  }

  // 画像が差し替わる前でも、作成直後に一度焼いておく
  try {
    bakeGround();
  } catch (err) {
    groundDirty = true;
  }

  /** 画面（client）の座標 → ワールドのドット座標 */
  function screenToWorld(cx, cy, out) {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    out.x = camera.x + ((cx - r.left) * dpr) / view.scale;
    out.y = camera.y + ((cy - r.top) * dpr) / view.scale;
    return out;
  }

  return { resize, view, draw, camera, rebake, screenToWorld };
}
