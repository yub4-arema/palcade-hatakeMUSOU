// 敵：湧き・進路・動き・壁をかじる。game.js から呼ばれる。
import * as C from './config.js';

const { TILE } = C;
const AGGRO = 56; // 農家がこの距離に入ると、ふつうの敵も農家を狙う
const STEER_EVERY = 2; // 進路は2フレームに1回（敵ごとにずらす）
const WIN_R = 12; // 農家まわりの経路の窓（マス）
const WIN = WIN_R * 2 + 1;

const _dir = { x: 0, y: 0 };
const _mv = { x: 0, y: 0, hitX: false, hitY: false };

// ---- 農家まわりの局所的な流れ場（壁を壊さず回り込む） ----
const farmerFlow = {
  dist: new Int16Array(WIN * WIN),
  queue: new Int16Array(WIN * WIN),
  tx: -999,
  ty: -999,
  version: -1,
};

export function updateFarmerFlow(game) {
  const f = game.farmer;
  const g = game.grid;
  const tx = Math.floor(f.x / TILE);
  const ty = Math.floor(f.y / TILE);
  if (tx === farmerFlow.tx && ty === farmerFlow.ty && g.version === farmerFlow.version) return;
  farmerFlow.tx = tx;
  farmerFlow.ty = ty;
  farmerFlow.version = g.version;
  const dist = farmerFlow.dist;
  dist.fill(-1);
  const q = farmerFlow.queue;
  let head = 0;
  let tail = 0;
  const c = WIN_R * WIN + WIN_R;
  dist[c] = 0;
  q[tail++] = c;
  while (head < tail) {
    const i = q[head++];
    const lx = i % WIN;
    const ly = (i - lx) / WIN;
    const d = dist[i];
    for (let k = 0; k < 8; k++) {
      const ox = NX[k];
      const oy = NY[k];
      const nx = lx + ox;
      const ny = ly + oy;
      if (nx < 0 || ny < 0 || nx >= WIN || ny >= WIN) continue;
      const ni = ny * WIN + nx;
      if (dist[ni] !== -1) continue;
      const wx = tx - WIN_R + nx;
      const wy = ty - WIN_R + ny;
      if (g.isSolid(wx, wy)) continue;
      if (ox !== 0 && oy !== 0) {
        if (g.isSolid(tx - WIN_R + lx + ox, ty - WIN_R + ly) || g.isSolid(tx - WIN_R + lx, ty - WIN_R + ly + oy)) continue;
      }
      dist[ni] = d + 1;
      q[tail++] = ni;
    }
  }
}
const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];

// 農家へ向かう方向。窓の外・届かないときは false
function farmerDir(game, e, out) {
  const g = game.grid;
  const tx = Math.floor(e.x / TILE);
  const ty = Math.floor(e.y / TILE);
  const lx = tx - (farmerFlow.tx - WIN_R);
  const ly = ty - (farmerFlow.ty - WIN_R);
  if (lx < 0 || ly < 0 || lx >= WIN || ly >= WIN) return false;
  const dist = farmerFlow.dist;
  const d0 = dist[ly * WIN + lx];
  if (d0 < 0) return false;
  if (d0 <= 1) {
    out.x = game.farmer.x - e.x;
    out.y = game.farmer.y - e.y;
    return normalize(out);
  }
  let best = d0;
  let bx = 0;
  let by = 0;
  for (let k = 0; k < 8; k++) {
    const ox = NX[k];
    const oy = NY[k];
    const nx = lx + ox;
    const ny = ly + oy;
    if (nx < 0 || ny < 0 || nx >= WIN || ny >= WIN) continue;
    const nd = dist[ny * WIN + nx];
    if (nd < 0 || nd >= best) continue;
    if (ox !== 0 && oy !== 0) {
      if (g.isSolid(tx + ox, ty) || g.isSolid(tx, ty + oy)) continue;
    }
    best = nd;
    bx = ox;
    by = oy;
  }
  if (bx === 0 && by === 0) return false;
  // 隣のマスの中心へ
  out.x = (tx + bx + 0.5) * TILE - e.x;
  out.y = (ty + by + 0.5) * TILE - e.y;
  return normalize(out);
}

function normalize(v) {
  const l = Math.hypot(v.x, v.y);
  if (l < 1e-6) {
    v.x = 0;
    v.y = 0;
    return false;
  }
  v.x /= l;
  v.y /= l;
  return true;
}

// ---- 生成 ----
export function makeEnemy(game, type, x, y, hpScale) {
  const def = C.ENEMIES[type];
  const e = game.enemyPool.pop() || {};
  e.id = ++game.nextId;
  e.type = type;
  e.def = def;
  e.x = x;
  e.y = y;
  e.vx = 0;
  e.vy = 0;
  e.kx = 0;
  e.ky = 0;
  e.dx = 0;
  e.dy = 0;
  e.r = def.r;
  e.wallR = def.wallR;
  e.maxHp = Math.max(1, Math.round(def.hp * hpScale));
  e.hp = e.maxHp;
  e.speed = def.speed * (0.92 + game.rand() * 0.16);
  e.slowT = 0;
  e.slowF = 1;
  e.hitT = 0;
  e.animT = game.rand() * 3;
  e.flip = false;
  e.atkT = 0;
  e.structT = 0;
  e.boss = !!def.boss;
  e.dead = false;
  e.inField = false;
  e.wander = game.rand() * 6.283;
  e.attackWalls = false;
  e.knockCd = 0;
  e.hpScale = hpScale;
  game.enemies.push(e);
  return e;
}

function pickType(game) {
  let total = 0;
  const t = game.t;
  for (const k in C.ENEMIES) {
    const d = C.ENEMIES[k];
    if (d.weight > 0 && t >= d.from) total += d.weight;
  }
  let r = game.rand() * total;
  for (const k in C.ENEMIES) {
    const d = C.ENEMIES[k];
    if (d.weight > 0 && t >= d.from) {
      r -= d.weight;
      if (r <= 0) return k;
    }
  }
  return 'boar';
}

function spawnPoint(game, ang, out) {
  const g = game.grid;
  const ring = C.SPAWN.ring + game.rand() * C.SPAWN.ringJitter;
  let rr = ring;
  for (let i = 0; i < 6; i++) {
    const x = C.FIELD_CX + Math.cos(ang) * rr * TILE;
    const y = C.FIELD_CY + Math.sin(ang) * rr * TILE;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (!g.isSolid(tx, ty)) {
      out.x = x;
      out.y = y;
      return;
    }
    rr -= 2;
  }
  out.x = C.FIELD_CX + Math.cos(ang) * 20 * TILE;
  out.y = C.FIELD_CY + Math.sin(ang) * 20 * TILE;
}

const _sp = { x: 0, y: 0 };

function spawnOne(game, type, ang, spread) {
  if (game.enemies.length >= C.MAX_ENEMIES) return null;
  spawnPoint(game, ang + (game.rand() - 0.5) * spread, _sp);
  return makeEnemy(game, type, _sp.x + (game.rand() - 0.5) * 10, _sp.y + (game.rand() - 0.5) * 10, C.hpMul(game.t));
}

export function updateSpawns(game, dt) {
  const t = game.t;
  const S = C.SPAWN;
  const sp = game.spawn;
  // 新しい敵の登場を知らせる
  for (const k in C.ENEMIES) {
    const d = C.ENEMIES[k];
    if (d.weight > 0 && d.from > 0 && t >= d.from && !sp.announced[k]) {
      sp.announced[k] = true;
      game.events.push({ type: 'newEnemy', enemy: k });
    }
  }
  if (t < S.firstAt) return;
  if (!sp.started) {
    sp.started = true;
    const a = game.rand() * 6.283;
    for (let i = 0; i < 3; i++) spawnOne(game, 'boar', a, 0.5);
  }
  sp.angle += S.ringTurn * dt;
  // ふだんの湧き
  sp.acc += C.spawnRate(t) * dt;
  while (sp.acc >= 1) {
    sp.acc -= 1;
    const a = sp.angle + (game.rand() - 0.5) * 2.4;
    spawnOne(game, pickType(game), a, 0.5);
  }
  // 大群の波
  if (t >= S.waveFirst + sp.wave * S.waveEvery) {
    const n = S.waveCount(sp.wave);
    const a = game.rand() * 6.283;
    for (let i = 0; i < n; i++) spawnOne(game, pickType(game), a, 0.7);
    sp.wave++;
    game.events.push({ type: 'wave', n: sp.wave });
  }
  // ボス
  if (t >= S.bossFirst + sp.boss * S.bossEvery) {
    const a = game.rand() * 6.283;
    spawnPoint(game, a, _sp);
    const k = sp.boss;
    makeEnemy(game, 'boss_boar', _sp.x, _sp.y, C.hpMul(t) * S.bossHp(k));
    sp.boss++;
    game.events.push({ type: 'boss', n: sp.boss });
  }
}

// ---- 動き ----
let sepX = 0;
let sepY = 0;
let sepSelf = null;
function sepCb(o) {
  if (o === sepSelf || o.dead) return;
  const dx = sepSelf.x - o.x;
  const dy = sepSelf.y - o.y;
  const rr = (sepSelf.r + o.r) * 0.9;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return;
  if (d2 < 0.0001) {
    sepX += (sepSelf.id % 2 ? 1 : -1) * 0.5;
    sepY += (sepSelf.id % 3 ? 1 : -1) * 0.5;
    return;
  }
  const d = Math.sqrt(d2);
  const w = (rr - d) / rr;
  sepX += (dx / d) * w;
  sepY += (dy / d) * w;
}

function steer(game, e) {
  const g = game.grid;
  const f = game.farmer;
  const def = e.def;
  e.attackWalls = false;
  const tx = Math.floor(e.x / TILE);
  const ty = Math.floor(e.y / TILE);
  const inField = game.inField(e.x, e.y);
  e.inField = inField;
  // 農家を狙う
  const aggro = def.chaseFarmer || AGGRO;
  const fx = f.x - e.x;
  const fy = f.y - e.y;
  if (fx * fx + fy * fy < aggro * aggro && f.hp > 0) {
    if (farmerDir(game, e, _dir)) {
      e.dx = _dir.x;
      e.dy = _dir.y;
      return;
    }
  }
  // 壁を壊す役：道があってもまっすぐ畑へ
  if (def.breaker && !inField) {
    _dir.x = C.FIELD_CX - e.x;
    _dir.y = C.FIELD_CY - e.y;
    if (normalize(_dir)) {
      e.dx = _dir.x;
      e.dy = _dir.y;
      e.attackWalls = true;
      return;
    }
  }
  if (inField) {
    // 畑の中：中心へ寄ってからうろうろ
    const cx = C.FIELD_CX - e.x;
    const cy = C.FIELD_CY - e.y;
    const d = Math.hypot(cx, cy);
    if (d > 22) {
      e.dx = cx / d;
      e.dy = cy / d;
    } else {
      e.wander += (game.rand() - 0.5) * 1.2;
      e.dx = Math.cos(e.wander) * 0.5;
      e.dy = Math.sin(e.wander) * 0.5;
    }
    return;
  }
  if (g.distA(tx, ty) !== Infinity && g.dirA(e.x, e.y, _dir)) {
    e.dx = _dir.x;
    e.dy = _dir.y;
    return;
  }
  // 道がない（囲まれている）：壊して通る
  if (g.dirB(e.x, e.y, _dir)) {
    e.dx = _dir.x;
    e.dy = _dir.y;
    e.attackWalls = true;
    return;
  }
  _dir.x = C.FIELD_CX - e.x;
  _dir.y = C.FIELD_CY - e.y;
  normalize(_dir);
  e.dx = _dir.x;
  e.dy = _dir.y;
  e.attackWalls = true;
}

// 進行方向の先にある solid の設置物（かじる相手）
function blockingStruct(game, e) {
  const g = game.grid;
  const sx = e.dx > 0.2 ? 1 : e.dx < -0.2 ? -1 : 0;
  const sy = e.dy > 0.2 ? 1 : e.dy < -0.2 ? -1 : 0;
  const reach = e.wallR + 2;
  const tx = Math.floor(e.x / TILE);
  const ty = Math.floor(e.y / TILE);
  let s = null;
  if (sx !== 0) {
    const t2 = Math.floor((e.x + sx * reach) / TILE);
    s = g.structAt(t2, ty);
    if (s && s.solid) return s;
  }
  if (sy !== 0) {
    const t2 = Math.floor((e.y + sy * reach) / TILE);
    s = g.structAt(tx, t2);
    if (s && s.solid) return s;
  }
  if (sx !== 0 && sy !== 0) {
    s = g.structAt(Math.floor((e.x + sx * reach) / TILE), Math.floor((e.y + sy * reach) / TILE));
    if (s && s.solid) return s;
  }
  return null;
}

export function updateEnemies(game, dt) {
  const list = game.enemies;
  const g = game.grid;
  const hash = game.enemyHash;
  let inField = 0;
  const frame = game.frame;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.dead) continue;
    if (((e.id + frame) % STEER_EVERY) === 0) steer(game, e);
    if (e.hitT > 0) e.hitT -= dt;
    if (e.atkT > 0) e.atkT -= dt;
    if (e.knockCd > 0) e.knockCd -= dt;
    let spd = e.speed;
    if (e.slowT > 0) {
      e.slowT -= dt;
      spd *= e.slowF;
      if (e.slowT <= 0) e.slowF = 1;
    }
    e.animT += dt * (e.def.animSpeed || 6) * (spd > 0 ? 1 : 0);
    // 近くの敵とぶつからないよう押し合う
    sepX = 0;
    sepY = 0;
    sepSelf = e;
    hash.forEach(e.x, e.y, e.r * 1.8, sepCb);
    let vx = e.dx * spd + sepX * spd * 0.8 + e.kx;
    let vy = e.dy * spd + sepY * spd * 0.8 + e.ky;
    // 押し返しの減衰
    const decay = Math.exp(-7 * dt);
    e.kx *= decay;
    e.ky *= decay;
    if (Math.abs(e.kx) < 1) e.kx = 0;
    if (Math.abs(e.ky) < 1) e.ky = 0;
    g.moveCircle(e.x, e.y, vx * dt, vy * dt, e.wallR, _mv);
    e.x = _mv.x;
    e.y = _mv.y;
    e.vx = vx;
    e.vy = vy;
    if (vx > 4) e.flip = false;
    else if (vx < -4) e.flip = true;
    if (e.attackWalls && (_mv.hitX || _mv.hitY || e.def.breaker)) {
      const s = blockingStruct(game, e);
      if (s) {
        e.structT += dt;
        game.hurtStructure(s, e.def.structDmg * dt, e);
      }
    }
    if (game.inField(e.x, e.y)) {
      e.inField = true;
      inField++;
    } else e.inField = false;
  }
  game.enemiesInField = inField;
}

// 農家との接触
let _hurtGame = null;
function contactCb(e) {
  if (e.dead || e.atkT > 0) return;
  const f = _hurtGame.farmer;
  const rr = e.r + f.r;
  const dx = e.x - f.x;
  const dy = e.y - f.y;
  if (dx * dx + dy * dy > rr * rr) return;
  e.atkT = 0.5;
  _hurtGame.hurtFarmer(e.def.dmg * 0.5, e);
}
export function updateContact(game) {
  const f = game.farmer;
  if (f.invulnT > 0) return;
  _hurtGame = game;
  game.enemyHash.forEach(f.x, f.y, f.r + 16, contactCb);
}
