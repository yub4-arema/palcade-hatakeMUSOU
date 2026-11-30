// ハタケ無双 / Farm Fortress — 武器・設置物の攻撃・弾・効果の更新
//
// ・農家の武器（hoe / sickle / seedgun / pitchfork / fertilizer）は game.weapons に入っているものだけ撃つ。
// ・設置物（scarecrow / sprinkler / beehive / well / thorns / pumpkin_bomb）は game.structures を走査して動かす。
// ・game.projectiles は弾（kind: seed / sickle / pitchfork / bomb / bee）。プールして使い回す。
// ・game.effects の t を進めて、終わったものを入れ替え削除する（描くのは render.js）。
// ・毎フレームの new・クロージャ生成を避けるため、forEach に渡す関数はモジュール直下に置き、共有変数で値を渡す。
import * as C from './config.js';
import { stat, hasFlag } from './stats.js';
import { initVillager, updateVillager } from './villagers.js';

const { TILE } = C;
const MAX_PROJECTILES = 420; // これを超えると種・鎌・槍は出さない（弾の暴走を止める最後の砦）
const HIT_SLOTS = 32; // 貫通する弾が「もう当てた敵」を覚えておく数（ring）
const TAU = Math.PI * 2;
const STRUCT_Y_MUZZLE = 0;

// ---- 小さな道具 ----
function aliveF(e) {
  return !e.dead;
}

// ---- 弾のプール ----
function newProjectile() {
  return {
    kind: 'seed',
    x: 0,
    y: 0,
    z: 0,
    px: 0,
    py: 0,
    vx: 0,
    vy: 0,
    rot: 0,
    t: 0,
    life: 1,
    r: 3,
    dmg: 1,
    knock: 0,
    a: 0, // 汎用：鎌＝往路の時間／爆弾＝着地点まで／ハチ＝周回角
    b: 0, // 汎用：ハチ＝探し直しの待ち時間
    sx: 0, // 出した場所（鎌・爆弾）
    sy: 0,
    tx: 0, // 着地点（爆弾）
    ty: 0,
    dx: 0, // 向き（鎌・槍）
    dy: 0,
    noText: false,
    fl: 0, // 進化の印（鎌＝周回／槍＝雷／トウモロコシ＝はじける／実＝火の床／ハチ＝女王）
    o: 0, // 鎌の周回：回った角度
    oa: 0,
    orad: 0,
    ost: 0, // 鎌：0=往路 1=周回中 2=復路
    grp: '',
    key: '',
    owner: null,
    tgt: null,
    tid: 0,
    hitN: 0,
    hitIds: new Array(HIT_SLOTS).fill(0),
    hitT: new Array(HIT_SLOTS).fill(0),
  };
}

function spawnProjectile(game, kind) {
  const A = game.arsenal;
  const p = A.pool.pop() || newProjectile();
  p.kind = kind;
  p.z = 0;
  p.vx = 0;
  p.vy = 0;
  p.rot = 0;
  p.t = 0;
  p.life = 1;
  p.knock = 0;
  p.a = 0;
  p.b = 0;
  p.noText = false;
  p.fl = 0;
  p.o = 0;
  p.oa = 0;
  p.orad = 0;
  p.ost = 0;
  p.grp = '';
  p.key = '';
  p.owner = null;
  p.tgt = null;
  p.tid = 0;
  p.hitN = 0;
  game.projectiles.push(p);
  return p;
}

function freeProjectile(game, i) {
  const ps = game.projectiles;
  const p = ps[i];
  if (p.kind === 'bee' && p.owner && p.owner.data && p.owner.data.bees > 0) p.owner.data.bees--;
  if (p.kind === 'kernel' && p.fl === 1) {
    areaHit(game, p.x, p.y, 14, p.dmg * 0.5, 20);
    game.fx.effect('poof', p.x, p.y, 7, 0.25);
  }
  p.owner = null;
  p.tgt = null;
  ps[i] = ps[ps.length - 1];
  ps.pop();
  game.arsenal.pool.push(p);
}

function canShoot(game) {
  return game.projectiles.length < MAX_PROJECTILES;
}

// ---- 公開 ----
function lobState(cd) {
  return { cd, q: 0, qT: 0, bombN: 0, bombX: new Array(8).fill(0), bombY: new Array(8).fill(0) };
}

export function initArsenal(game) {
  game.arsenal = {
    pool: [],
    hoeCd: 0.4,
    hoeQ: 0,
    hoeQT: 0,
    shockT: -1,
    shockX: 0,
    shockY: 0,
    shockR: 0,
    shockDmg: 0,
    sickleCd: 0.8,
    sickleQ: 0,
    sickleQT: 0,
    sickleIdx: 0,
    sickleN: 1,
    seedAcc: 0,
    pitchCd: 0.6,
    fertS: lobState(1.0),
    tomS: lobState(0.8),
    sunAng: 0,
    sunN: 0,
    sunX: new Array(40).fill(0),
    sunY: new Array(40).fill(0),
    sunShotT: 1.5,
    chiliCd: 0.6,
    thunderCd: 1.2,
    cloudT: 0,
    windVer: -1,
    windN: -1,
    windLv: -1,
    windRange: -1,
    seedSfx: 0,
    seedText: 0,
    healFxT: 0,
    spikeT: 0,
    beeSfxT: 0,
  };
}

export function initStructure(game, s) {
  s.flash = false;
  s.boost = s.boost || 0;
  const stagger = ((s.id * 37) % 100) / 100;
  switch (s.type) {
    case 'scarecrow':
      s.cd = stagger * 0.2;
      s.data = {};
      break;
    case 'sprinkler':
      s.cd = stagger * 0.3;
      s.data = {};
      break;
    case 'beehive':
      s.cd = 0.8 + stagger * 0.6; // 置いてから少しして最初のハチ
      s.data = { bees: 0, orbit: stagger * TAU, made: 0 };
      break;
    case 'well':
      s.cd = stagger;
      s.data = { fxT: stagger * 1.5 };
      break;
    case 'thorns':
      s.cd = stagger * 0.1;
      s.data = { txtT: stagger * 0.5 };
      break;
    case 'pumpkin_bomb':
      s.cd = stagger * 0.05;
      s.data = { fuse: -1, cool: 0 };
      break;
    case 'corn_turret':
      s.cd = stagger * 0.3;
      s.data = {};
      break;
    case 'chili_tree':
      s.cd = 0.8 + stagger;
      s.data = lobState(0);
      break;
    case 'villager_house':
      initVillager(game, s);
      break;
    case 'windmill':
      s.cd = stagger;
      s.data = { spin: stagger * TAU, gustT: stagger * 2, windT: stagger };
      break;
    default:
      s.data = {};
  }
}

export function updateArsenal(game, dt) {
  if (!(dt > 0)) return;
  if (dt > 0.05) dt = 0.05;
  if (!game.arsenal) initArsenal(game);
  updateWeapons(game, dt);
  updateStructureAttacks(game, dt);
  updateProjectiles(game, dt);
  updatePuddles(game, dt);
  updateEffects(game, dt);
}

// ====================================================================
// 共有変数（forEach / nearest のコールバックへ値を渡す）
// ====================================================================
let G = null; // いま処理している game
const _opts = { kx: 0, ky: 0, knock: 0, noText: false };

// 射程内の「当たる」判定に使う：中心と半径
let _cx = 0;
let _cy = 0;
let _cr = 0;
let _dmg = 0;
let _knock = 0;

// 掃引（前の位置→いまの位置の線分）
let _sx0 = 0;
let _sy0 = 0;
let _sx1 = 0;
let _sy1 = 0;
let _pr = 0;
let _P = null; // 当てる弾
let _bestE = null;
let _bestT = 2;
let _hitAny = false;

// ====================================================================
// 農家の武器
// ====================================================================
function updateWeapons(game, dt) {
  const A = game.arsenal;
  const W = game.weapons;
  const f = game.farmer;
  G = game;
  if (W.hoe > 0) updateHoe(game, A, f, dt);
  if (W.sickle > 0) updateSickle(game, A, f, dt);
  if (W.seedgun > 0) updateSeedgun(game, A, f, dt);
  if (W.pitchfork > 0) updatePitchfork(game, A, f, dt);
  if (W.fertilizer > 0) updateLobWeapon(game, A, f, dt, A.fertS, 'fertilizer', 'bomb');
  if (W.tomato > 0) updateLobWeapon(game, A, f, dt, A.tomS, 'tomato', 'tomato');
  if (W.sunflower > 0) updateSunflower(game, A, f, dt);
  if (W.chili > 0) updateChili(game, A, f, dt);
  if (W.thunder > 0) updateThunder(game, A, f, dt);
  else A.cloudT = 0;
  if (A.cloudT > 0) A.cloudT -= dt;
  if (A.shockT > 0) {
    A.shockT -= dt;
    if (A.shockT <= 0) {
      areaHit(game, A.shockX, A.shockY, A.shockR, A.shockDmg, 90);
      game.fx.effect('ring', A.shockX, A.shockY, A.shockR, 0.35);
      game.fx.shake(2);
    }
  }
}

// ---- 鍬：全周を振る ----
function hoeNearFilter(e) {
  if (e.dead) return false;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r * 0.6;
  return dx * dx + dy * dy <= rr * rr;
}
function hoeHitCb(e) {
  if (e.dead) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r * 0.6;
  const d2 = dx * dx + dy * dy;
  if (d2 > rr * rr) return;
  const d = Math.sqrt(d2);
  if (d > 0.001) {
    _opts.kx = dx / d;
    _opts.ky = dy / d;
  } else {
    _opts.kx = 1;
    _opts.ky = 0;
  }
  _opts.knock = _knock;
  _opts.noText = false;
  G.hurtEnemy(e, _dmg, _opts);
  _hitAny = true;
}
function hoeSwing(game, A, f) {
  const WK = 'hoe';
  const r = stat(game, 'weapon', WK, 'r');
  _cx = f.x;
  _cy = f.y;
  _cr = r;
  _dmg = stat(game, 'weapon', WK, 'dmg');
  _knock = stat(game, 'weapon', WK, 'knock');
  _hitAny = false;
  game.enemyHash.forEach(f.x, f.y, r + 14, hoeHitCb);
  game.fx.effect('swing', f.x, f.y, r, 0.3, { rot: Math.atan2(f.face.y, f.face.x) - 0.6 });
  game.sfx('hoe');
  // 黄金の鍬：振ったあと衝撃波の輪がもう一度広がる
  if (hasFlag(game, 'weapon', WK, 'shockwave')) {
    A.shockT = 0.22;
    A.shockX = f.x;
    A.shockY = f.y;
    A.shockR = r * 1.35;
    A.shockDmg = _dmg * 0.5;
  }
}
function updateHoe(game, A, f, dt) {
  const WK = 'hoe';
  // 二刀流：追加の素振り
  if (A.hoeQ > 0) {
    A.hoeQT -= dt;
    if (A.hoeQT <= 0) {
      hoeSwing(game, A, f);
      A.hoeQ--;
      A.hoeQT = 0.16;
    }
  }
  A.hoeCd -= dt;
  if (A.hoeCd > 0) return;
  const r = stat(game, 'weapon', WK, 'r');
  _cx = f.x;
  _cy = f.y;
  _cr = r;
  // 円の中に敵がいるときだけ振る
  if (!game.enemyHash.nearest(f.x, f.y, r + 14, hoeNearFilter)) {
    A.hoeCd = 0.08;
    return;
  }
  hoeSwing(game, A, f);
  A.hoeCd = stat(game, 'weapon', WK, 'cd') + Math.max(A.hoeCd, -0.05);
  A.hoeQ = stat(game, 'weapon', WK, 'count');
  A.hoeQT = 0.16;
}

// ---- 鎌：向いている方向へ投げて戻ってくる ----
function updateSickle(game, A, f, dt) {
  const lv = game.weapons.sickle;
  const W = C.WEAPONS.sickle;
  const WK = 'sickle';
  if (A.sickleQ > 0) {
    A.sickleQT -= dt;
    if (A.sickleQT <= 0) {
      throwSickle(game, A, f, lv, W);
      A.sickleQ--;
      A.sickleQT = 0.13;
    }
    return;
  }
  A.sickleCd -= dt;
  if (A.sickleCd > 0) return;
  const range = stat(game, 'weapon', WK, 'range');
  if (!game.enemyHash.nearest(f.x, f.y, range + 30, aliveF)) {
    A.sickleCd = 0.12;
    return;
  }
  A.sickleN = stat(game, 'weapon', WK, 'count');
  A.sickleQ = A.sickleN;
  A.sickleIdx = 0;
  A.sickleQT = 0;
  A.sickleCd = stat(game, 'weapon', WK, 'cd') + Math.max(A.sickleCd, -0.05);
}
function throwSickle(game, A, f, lv, W) {
  const WK = 'sickle';
  if (!canShoot(game)) return;
  const n = A.sickleN;
  const i = A.sickleIdx++;
  // 中心からの角度のずれ（1本目は正面、2本目以降は左右へ交互に広げる）
  const side = n <= 1 ? 0 : (i - (n - 1) / 2) * 0.42;
  const base = Math.atan2(f.face.y, f.face.x);
  const ang = base + side;
  const range = stat(game, 'weapon', WK, 'range');
  const speed = W.speed;
  const p = spawnProjectile(game, 'sickle');
  p.x = f.x;
  p.y = f.y;
  p.px = f.x;
  p.py = f.y;
  p.sx = f.x;
  p.sy = f.y;
  p.dx = Math.cos(ang);
  p.dy = Math.sin(ang);
  p.r = 7;
  p.dmg = stat(game, 'weapon', WK, 'dmg');
  p.a = (range / speed) * 1.4; // 往路にかける時間
  p.life = p.a + 5; // 戻れなかったときの最大寿命
  p.b = range; // 往路の距離
  p.fl = hasFlag(game, 'weapon', WK, 'orbit') ? 1 : 0;
  p.rot = game.rand() * TAU;
  p.vx = p.dx * speed;
  p.vy = p.dy * speed;
  game.sfx('sickle');
}

// 鎌・槍の貫通判定（掃引の線分と敵の円）
function pierceCb(e) {
  if (e.dead) return;
  const ex = _sx1 - _sx0;
  const ey = _sy1 - _sy0;
  const l2 = ex * ex + ey * ey;
  let t = l2 > 1e-6 ? ((e.x - _sx0) * ex + (e.y - _sy0) * ey) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = _sx0 + ex * t - e.x;
  const qy = _sy0 + ey * t - e.y;
  const rr = _pr + e.r;
  if (qx * qx + qy * qy > rr * rr) return;
  const p = _P;
  // もう当てた敵か
  const n = p.hitN < HIT_SLOTS ? p.hitN : HIT_SLOTS;
  const ids = p.hitIds;
  for (let i = 0; i < n; i++) {
    if (ids[i] === e.id && p.hitT[i] > p.t) return;
  }
  const slot = p.hitN % HIT_SLOTS;
  ids[slot] = e.id;
  p.hitT[slot] = p.kind === 'sickle' ? p.t + C.WEAPONS.sickle.hitCd : Infinity;
  p.hitN++;
  const k = p.knock;
  if (k > 0) {
    _opts.kx = p.dx;
    _opts.ky = p.dy;
  } else {
    _opts.kx = 0;
    _opts.ky = 0;
  }
  _opts.knock = k;
  _opts.noText = false;
  G.hurtEnemy(e, p.dmg, _opts);
  G.fx.burst(e.x, e.y - 2, 2, { colors: ['#ffffff', '#ffe9a8'], speed: 45, life: 0.2, size: 1 });
  if (p.fl === 1 && p.kind === 'pitchfork' && !e.dead) {
    // 雷のトライデント：当たった敵に小さな雷
    _opts.knock = 0;
    _opts.noText = true;
    G.hurtEnemy(e, p.dmg * 0.3, _opts);
    G.fx.effect('lightning', e.x, e.y, 0, 0.22, { sx: e.x + (G.rand() - 0.5) * 8, sy: e.y - 34 });
  }
  _hitAny = true;
}

function updateSickleProjectile(game, p, dt) {
  const f = game.farmer;
  p.px = p.x;
  p.py = p.y;
  const speed = C.WEAPONS.sickle.speed;
  p.rot += 20 * dt;
  let done = false;
  if (p.t < p.a) {
    // 往路：だんだん遅くなって頂点で止まる
    const u = 1 - p.t / p.a;
    const v = ((2 * p.b) / p.a) * u;
    p.vx = p.dx * v;
    p.vy = p.dy * v;
  } else if (p.fl === 1 && p.ost < 2) {
    // 死神の大鎌：農家のまわりを1周してから戻る
    if (p.ost === 0) {
      p.ost = 1;
      p.oa = Math.atan2(p.y - f.y, p.x - f.x);
      p.orad = Math.min(Math.hypot(p.x - f.x, p.y - f.y), 64);
      p.o = 0;
    }
    p.o += 7.5 * dt;
    const ang = p.oa + p.o;
    p.x = f.x + Math.cos(ang) * p.orad;
    p.y = f.y + Math.sin(ang) * p.orad;
    if (p.o >= TAU) p.ost = 2;
    hitPierce(game, p, 7);
    return false;
  } else {
    // 復路：農家へ向かって加速
    const dx = f.x - p.x;
    const dy = f.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 7) done = true;
    else {
      const v = Math.min(speed * 1.5, speed * 0.4 + (p.t - p.a) * speed * 1.6);
      p.vx = (dx / d) * v;
      p.vy = (dy / d) * v;
      // 近づきすぎで 1 フレームに通り過ぎないよう
      if (v * dt > d) {
        p.x = f.x;
        p.y = f.y;
        done = true;
      }
    }
  }
  if (!done) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    hitPierce(game, p, 7);
  }
  return done;
}

function hitPierce(game, p, pr) {
  _P = p;
  _pr = pr;
  _sx0 = p.px;
  _sy0 = p.py;
  _sx1 = p.x;
  _sy1 = p.y;
  const mx = (_sx0 + _sx1) * 0.5;
  const my = (_sy0 + _sy1) * 0.5;
  const half = Math.hypot(_sx1 - _sx0, _sy1 - _sy0) * 0.5;
  game.enemyHash.forEach(mx, my, half + pr + 14, pierceCb);
}

// ---- 種マシンガン ----
function updateSeedgun(game, A, f, dt) {
  const lv = game.weapons.seedgun;
  const W = C.WEAPONS.seedgun;
  const WK = 'seedgun';
  const range = stat(game, 'weapon', WK, 'range');
  A.seedAcc += stat(game, 'weapon', WK, 'rate') * dt;
  if (A.seedAcc < 1) return;
  const e = game.enemyHash.nearest(f.x, f.y, range, aliveF);
  if (!e) {
    A.seedAcc = 1; // 敵がいないあいだは「次の1発」を溜めておくだけ
    return;
  }
  const dmg = stat(game, 'weapon', WK, 'dmg');
  const n = stat(game, 'weapon', WK, 'count');
  let shots = 0;
  while (A.seedAcc >= 1 && shots < 4) {
    A.seedAcc -= 1;
    shots++;
    fireSeeds(game, A, f.x, f.y, e.x, e.y, n, dmg, W.speed, W.spread, range);
  }
  if (A.seedAcc > 1) A.seedAcc = 1;
}

function fireSeeds(game, A, x, y, tx, ty, n, dmg, speed, spread, range) {
  if (!canShoot(game)) return;
  const dx = tx - x;
  const dy = ty - y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const base = Math.atan2(dy, dx) + (game.rand() - 0.5) * 0.06;
  for (let i = 0; i < n; i++) {
    const ang = base + (n > 1 ? (i - (n - 1) / 2) * spread : 0);
    const p = spawnProjectile(game, 'seed');
    p.x = x;
    p.y = y;
    p.px = x;
    p.py = y;
    p.vx = Math.cos(ang) * speed;
    p.vy = Math.sin(ang) * speed;
    p.r = 2;
    p.dmg = dmg;
    p.life = (range + 24) / speed;
    A.seedText++;
    p.noText = A.seedText % 3 !== 0;
  }
  A.seedSfx++;
  if (A.seedSfx % 3 === 0) game.sfx('seed');
  // 銃口の火花を少し
  if (A.seedSfx % 2 === 0) game.fx.burst(x + (dx / d) * 6, y + (dy / d) * 6 - 4, 1, { colors: ['#ffe9a8', '#ffffff'], speed: 25, life: 0.12, size: 1 });
}

// 種：掃引のうち最初に当たる敵
function seedCb(e) {
  if (e.dead) return;
  const ex = _sx1 - _sx0;
  const ey = _sy1 - _sy0;
  const l2 = ex * ex + ey * ey;
  let t = l2 > 1e-6 ? ((e.x - _sx0) * ex + (e.y - _sy0) * ey) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = _sx0 + ex * t - e.x;
  const qy = _sy0 + ey * t - e.y;
  const rr = _pr + e.r;
  if (qx * qx + qy * qy > rr * rr) return;
  if (t < _bestT) {
    _bestT = t;
    _bestE = e;
  }
}
function updateSeed(game, p, dt) {
  p.px = p.x;
  p.py = p.y;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  _sx0 = p.px;
  _sy0 = p.py;
  _sx1 = p.x;
  _sy1 = p.y;
  _pr = p.r;
  _bestE = null;
  _bestT = 2;
  const mx = (_sx0 + _sx1) * 0.5;
  const my = (_sy0 + _sy1) * 0.5;
  const half = Math.hypot(_sx1 - _sx0, _sy1 - _sy0) * 0.5;
  game.enemyHash.forEach(mx, my, half + _pr + 14, seedCb);
  if (_bestE) {
    const e = _bestE;
    const sp = Math.hypot(p.vx, p.vy) || 1;
    _opts.kx = p.vx / sp;
    _opts.ky = p.vy / sp;
    _opts.knock = 0;
    _opts.noText = p.noText;
    game.hurtEnemy(e, p.dmg, _opts);
    game.fx.burst(e.x, e.y - 2, 2, { colors: ['#ffe9a8', '#ffffff', '#c98b4e'], speed: 40, life: 0.18, size: 1 });
    return true;
  }
  return false;
}

// ---- ピッチフォーク：向いている方向へ突き抜ける ----
function updatePitchfork(game, A, f, dt) {
  A.pitchCd -= dt;
  if (A.pitchCd > 0) return;
  const lv = game.weapons.pitchfork;
  const W = C.WEAPONS.pitchfork;
  const WK = 'pitchfork';
  const len = stat(game, 'weapon', WK, 'length');
  if (!game.enemyHash.nearest(f.x, f.y, len + 24, aliveF)) {
    A.pitchCd = 0.1;
    return;
  }
  A.pitchCd = stat(game, 'weapon', WK, 'cd') + Math.max(A.pitchCd, -0.05);
  if (!canShoot(game)) return;
  const n = stat(game, 'weapon', WK, 'count');
  const base = Math.atan2(f.face.y, f.face.x);
  const dmg = stat(game, 'weapon', WK, 'dmg');
  for (let i = 0; i < n; i++) {
    const ang = base + (n > 1 ? (i - (n - 1) / 2) * W.spread : 0);
    const p = spawnProjectile(game, 'pitchfork');
    p.dx = Math.cos(ang);
    p.dy = Math.sin(ang);
    p.x = f.x + p.dx * 8;
    p.y = f.y + p.dy * 8;
    p.px = f.x;
    p.py = f.y;
    p.vx = p.dx * W.speed;
    p.vy = p.dy * W.speed;
    p.rot = ang;
    p.r = 4;
    p.dmg = dmg;
    p.knock = W.knock;
    p.fl = hasFlag(game, 'weapon', WK, 'thunder') ? 1 : 0;
    p.life = len / W.speed;
  }
  game.sfx('pitchfork');
}
function updatePitchforkProjectile(game, p, dt) {
  // 槍の体（うしろ 6 〜 さき 8）を線分として掃引する
  const dx = p.dx;
  const dy = p.dy;
  const x0 = p.x;
  const y0 = p.y;
  p.px = x0;
  p.py = y0;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  _P = p;
  _pr = p.r;
  _sx0 = x0 - dx * 6;
  _sy0 = y0 - dy * 6;
  _sx1 = p.x + dx * 8;
  _sy1 = p.y + dy * 8;
  const mx = (_sx0 + _sx1) * 0.5;
  const my = (_sy0 + _sy1) * 0.5;
  const half = Math.hypot(_sx1 - _sx0, _sy1 - _sy0) * 0.5;
  game.enemyHash.forEach(mx, my, half + _pr + 14, pierceCb);
}

// ---- 肥料ボム：敵の多いところへ放り投げる ----
const _cand = new Array(64);
let _candN = 0;
function candCb(e) {
  if (e.dead || _candN >= 64) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  if (dx * dx + dy * dy > _cr * _cr) return;
  _cand[_candN++] = e;
}
function updateLobWeapon(game, A, f, dt, S, WK, kind) {
  const W = C.WEAPONS[WK];
  if (S.q > 0) {
    S.qT -= dt;
    if (S.qT <= 0) {
      throwLob(game, A, S, f.x, f.y, 'weapon', WK, kind);
      S.q--;
      S.qT = 0.16;
    }
    return;
  }
  S.cd -= dt;
  if (S.cd > 0) return;
  if (!game.enemyHash.nearest(f.x, f.y, W.range, aliveF)) {
    S.cd = 0.12;
    return;
  }
  S.q = stat(game, 'weapon', WK, 'count');
  S.bombN = 0;
  S.qT = 0;
  S.cd = stat(game, 'weapon', WK, 'cd') + Math.max(S.cd, -0.05);
}
// 敵の多いところへ放り投げる（肥料ボム・トマト・とうがらしの実）
function throwLob(game, A, S, ox, oy, group, key, kind) {
  const D = group === 'weapon' ? C.WEAPONS[key] : C.BUILDINGS[key];
  const r = stat(game, group, key, kind === 'tomato' ? 'puddleR' : 'r');
  // 設置物（とうがらしの木）は見張り台の射程アップが効く
  const range = group === 'building' ? stat(game, group, key, 'range') : D.range;
  _cx = ox;
  _cy = oy;
  _cr = range;
  _candN = 0;
  game.enemyHash.forEach(ox, oy, range, candCb);
  if (_candN === 0) return;
  // 候補をまびいて、まわりの敵がいちばん多い敵を選ぶ
  const stride = _candN > 18 ? Math.ceil(_candN / 18) : 1;
  const start = (game.rand() * stride) | 0;
  let best = null;
  let bestScore = -1;
  const hr = r * 0.8;
  for (let k = start; k < _candN; k += stride) {
    const e = _cand[k];
    let score = game.enemyHash.countWithin(e.x, e.y, hr, aliveF) + (e.boss ? 4 : 0);
    // すでに決めた着地点と重ならないように
    for (let j = 0; j < S.bombN; j++) {
      const dx = e.x - S.bombX[j];
      const dy = e.y - S.bombY[j];
      if (dx * dx + dy * dy < hr * hr * 0.7) score -= 1000;
    }
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  if (!best || !canShoot(game)) return;
  const fuse = D.fuse;
  // 動いている敵には少し先を狙う
  let tx = best.x + (best.vx || 0) * fuse * 0.7;
  let ty = best.y + (best.vy || 0) * fuse * 0.7;
  if (bestScore < -500) {
    // 重ねるしかないときは少しずらす
    tx += (game.rand() - 0.5) * hr;
    ty += (game.rand() - 0.5) * hr;
  }
  if (S.bombN < S.bombX.length) {
    S.bombX[S.bombN] = tx;
    S.bombY[S.bombN] = ty;
    S.bombN++;
  }
  const p = spawnProjectile(game, kind);
  p.x = ox;
  p.y = oy;
  p.px = ox;
  p.py = oy;
  p.sx = ox;
  p.sy = oy;
  p.tx = tx;
  p.ty = ty;
  p.z = 4;
  p.r = r;
  p.dmg = stat(game, group, key, 'dmg');
  p.life = fuse;
  p.grp = group;
  p.key = key;
  p.rot = game.rand() * TAU;
  if (kind === 'tomato') {
    p.a = stat(game, group, key, 'puddleDps');
    p.b = stat(game, group, key, 'puddleDur');
  } else if (kind === 'fruit') p.fl = hasFlag(game, group, key, 'firefloor') ? 1 : 0;
  game.sfx(kind === 'tomato' ? 'tomato' : 'bomb_drop');
}

function updateBomb(game, p, dt) {
  const u = p.t >= p.life ? 1 : p.t / p.life;
  p.px = p.x;
  p.py = p.y;
  p.x = p.sx + (p.tx - p.sx) * u;
  p.y = p.sy + (p.ty - p.sy) * u;
  // 放物線：高さ 26 まで上がって落ちる（始まりは手の高さ 4）
  p.z = 4 + 4 * 26 * u * (1 - u) * 0.95 - 4 * u;
  if (p.z < 0) p.z = 0;
  p.rot += 7 * dt;
  if (p.t >= p.life) {
    if (p.kind === 'tomato') {
      areaHit(game, p.x, p.y, p.r * 0.8, p.dmg, 40);
      addPuddle(game, p.x, p.y, p.r, p.b, p.a, 0);
      game.fx.effect('splash', p.x, p.y, 6, 0.4, { color: '#ff4a3a' });
      game.fx.burst(p.x, p.y - 2, 8, { colors: ['#ff4a3a', '#c4261c', '#ffffff'], speed: 70, life: 0.4, size: 1, grav: 80 });
      game.fx.shake(1.5);
      game.sfx('splat');
    } else {
      explode(game, p.x, p.y, p.r, p.dmg, 60, p.grp === 'building');
      if (p.kind === 'fruit' && p.fl === 1) addPuddle(game, p.x, p.y, p.r * 0.8, 4, p.dmg * 0.3, 1);
    }
    return true;
  }
  return false;
}

// ---- 水たまり・火の床（kind 0 = トマトの汁（足も遅くなる）、1 = 火） ----
const MAX_PUDDLES = 60;
function addPuddle(game, x, y, r, dur, dps, kind) {
  const list = game.puddles;
  if (list.length >= MAX_PUDDLES) list.shift();
  list.push({ x, y, r, t: 0, dur, dps, kind, acc: 0 });
}
let _pudKind = 0;
function puddleCb(e) {
  if (e.dead) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r * 0.5;
  if (dx * dx + dy * dy > rr * rr) return;
  _opts.kx = 0;
  _opts.ky = 0;
  _opts.knock = 0;
  _opts.noText = true;
  G.hurtEnemy(e, _dmg, _opts);
  if (_pudKind === 0) G.slowEnemy(e, 0.75, 0.4);
}
function updatePuddles(game, dt) {
  const list = game.puddles;
  G = game;
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    q.t += dt;
    q.acc += dt;
    if (q.acc >= 0.25) {
      q.acc -= 0.25;
      _cx = q.x;
      _cy = q.y;
      _cr = q.r;
      _dmg = q.dps * 0.25;
      _pudKind = q.kind;
      game.enemyHash.forEach(q.x, q.y, q.r + 14, puddleCb);
    }
    if (q.t >= q.dur) {
      list[i] = list[list.length - 1];
      list.pop();
    }
  }
}

// ---- ひまわり：農家のまわりを回る花びら ----
function petalCb(e) {
  if (e.dead || e.sunT > G.t) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r;
  if (dx * dx + dy * dy > rr * rr) return;
  e.sunT = G.t + C.WEAPONS.sunflower.hitCd;
  const f = G.farmer;
  const fx = e.x - f.x;
  const fy = e.y - f.y;
  const d = Math.sqrt(fx * fx + fy * fy) || 1;
  _opts.kx = fx / d;
  _opts.ky = fy / d;
  _opts.knock = 40;
  _opts.noText = false;
  G.hurtEnemy(e, _dmg, _opts);
}
function updateSunflower(game, A, f, dt) {
  const WK = 'sunflower';
  G = game;
  let n = stat(game, 'weapon', WK, 'count');
  if (n > 40) n = 40;
  const R = stat(game, 'weapon', WK, 'orbitR');
  A.sunAng += C.WEAPONS.sunflower.spin * dt;
  A.sunN = n;
  _dmg = stat(game, 'weapon', WK, 'dmg');
  _cr = 5;
  for (let i = 0; i < n; i++) {
    const ang = A.sunAng + (i * TAU) / n;
    const px = f.x + Math.cos(ang) * R;
    const py = f.y - 4 + Math.sin(ang) * R * 0.85;
    A.sunX[i] = px;
    A.sunY[i] = py;
    _cx = px;
    _cy = py;
    game.enemyHash.forEach(px, py, 5 + 14, petalCb);
  }
  // 太陽の大輪：ときどき花びらを外へ飛ばす
  if (n > 0 && hasFlag(game, 'weapon', WK, 'petalShot')) {
    A.sunShotT -= dt;
    if (A.sunShotT <= 0) {
      const e = game.enemyHash.nearest(f.x, f.y, 170, aliveF);
      if (!e) A.sunShotT = 0.3;
      else {
        A.sunShotT = 1.6;
        fireSeeds(game, A, A.sunX[0], A.sunY[0], e.x, e.y, 3, _dmg * 1.2, 190, 0.3, 170);
      }
    }
  }
}

// ---- トウガラシ火炎：扇形に火を吐く ----
let _fireCos = 0;
let _fireSin = 0;
let _fireHalf = 0;
let _fireBurn = false;
function flameCb(e) {
  if (e.dead) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const d2 = dx * dx + dy * dy;
  const rr = _cr + e.r * 0.5;
  if (d2 > rr * rr) return;
  const d = Math.sqrt(d2);
  if (d > e.r + 2) {
    const c = (dx * _fireCos + dy * _fireSin) / d;
    if (c < _fireHalf) return;
  }
  _opts.kx = dx / (d || 1);
  _opts.ky = dy / (d || 1);
  _opts.knock = 25;
  _opts.noText = false;
  G.hurtEnemy(e, _dmg, _opts);
  if (_fireBurn && !e.dead) {
    e.burnT = 3;
    e.burnDps = _dmg * 0.35;
  }
}
function updateChili(game, A, f, dt) {
  const WK = 'chili';
  A.chiliCd -= dt;
  if (A.chiliCd > 0) return;
  const len = stat(game, 'weapon', WK, 'length');
  const e = game.enemyHash.nearest(f.x, f.y, len + 10, aliveF);
  if (!e) {
    A.chiliCd = 0.1;
    return;
  }
  G = game;
  const ang = Math.atan2(e.y - f.y, e.x - f.x);
  const width = stat(game, 'weapon', WK, 'angle');
  _cx = f.x;
  _cy = f.y - 2;
  _cr = len;
  _fireCos = Math.cos(ang);
  _fireSin = Math.sin(ang);
  _fireHalf = Math.cos(Math.min(3.0, width * 0.5));
  _dmg = stat(game, 'weapon', WK, 'dmg');
  _fireBurn = hasFlag(game, 'weapon', WK, 'burn');
  game.enemyHash.forEach(_cx, _cy, len + 14, flameCb);
  game.fx.effect('flame', _cx, _cy, len, 0.3, { rot: ang, arc: width, big: _fireBurn ? 1 : 0 });
  game.sfx('flame');
  A.chiliCd = stat(game, 'weapon', WK, 'cd') + Math.max(A.chiliCd, -0.05);
}

// ---- 雷雲じょうろ：射程内の敵にランダムで雷 ----
function updateThunder(game, A, f, dt) {
  const WK = 'thunder';
  A.thunderCd -= dt;
  if (A.thunderCd > 0) return;
  const D = C.WEAPONS.thunder;
  _cx = f.x;
  _cy = f.y;
  _cr = D.range;
  _candN = 0;
  game.enemyHash.forEach(f.x, f.y, D.range, candCb);
  if (_candN === 0) {
    A.thunderCd = 0.15;
    return;
  }
  const n = Math.min(stat(game, 'weapon', WK, 'count'), _candN);
  const dmg = stat(game, 'weapon', WK, 'dmg');
  const sr = stat(game, 'weapon', WK, 'splashR');
  for (let i = 0; i < n; i++) {
    const j = i + ((game.rand() * (_candN - i)) | 0);
    const e = _cand[j];
    _cand[j] = _cand[i];
    _cand[i] = e;
    if (e.dead) continue;
    const x = e.x;
    const y = e.y;
    areaHit(game, x, y, sr, dmg, 20);
    game.fx.effect('lightning', x, y, sr, 0.35, { sx: f.x + (game.rand() - 0.5) * 16, sy: f.y - 34 });
    game.fx.burst(x, y - 2, 5, { colors: ['#fff7a0', '#ffffff', '#8fd8ff'], speed: 70, life: 0.3, size: 1 });
  }
  A.cloudT = 0.3;
  game.fx.shake(1.5);
  game.sfx('thunder');
  A.thunderCd = stat(game, 'weapon', WK, 'cd') + Math.max(A.thunderCd, -0.05);
}

// ---- 範囲爆発（肥料ボム・カボチャ爆弾） ----
function boomCb(e) {
  if (e.dead) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r * 0.5;
  const d2 = dx * dx + dy * dy;
  if (d2 > rr * rr) return;
  const d = Math.sqrt(d2);
  if (d > 0.001) {
    _opts.kx = dx / d;
    _opts.ky = dy / d;
  } else {
    _opts.kx = 0;
    _opts.ky = 0;
  }
  _opts.knock = _knock;
  _opts.noText = false;
  G.hurtEnemy(e, _dmg, _opts);
}
function areaHit(game, x, y, r, dmg, knock) {
  G = game;
  _cx = x;
  _cy = y;
  _cr = r;
  _dmg = dmg;
  _knock = knock;
  game.enemyHash.forEach(x, y, r + 14, boomCb);
}
// quiet: 設置物の爆発（とうがらしの木・カボチャ爆弾）は画面を揺らさない（たくさん置くと揺れっぱなしになるため）
function explode(game, x, y, r, dmg, knock, quiet) {
  areaHit(game, x, y, r, dmg, knock);
  game.fx.effect('explosion', x, y, r, 0.45);
  game.fx.burst(x, y - 2, 10, { colors: ['#ffe45e', '#ff9d3a', '#8a5a2b', '#5b3a1a'], speed: 90, life: 0.5, size: 2, grav: 60 });
  if (!quiet) game.fx.shake(C.FEEL.shakeBoom);
  game.sfx('explode');
}

// ====================================================================
// 設置物
// ====================================================================
function updateStructureAttacks(game, dt) {
  const list = game.structures;
  const A = game.arsenal;
  G = game;
  if (A.healFxT > 0) A.healFxT -= dt;
  if (A.spikeT > 0) A.spikeT -= dt;
  // 後ろから回す（removeStructure が入れ替え削除をしても飛ばさない）
  if (A.windVer !== game.grid.version || A.windN !== list.length) refreshWindmills(game);
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    // 風車の効いている設置物は攻撃の時間が速く進む
    const sdt = s.boost > 0 ? dt * (1 + s.boost) : dt;
    switch (s.type) {
      case 'scarecrow':
        updateScarecrow(game, A, s, sdt);
        break;
      case 'sprinkler':
        updateSprinkler(game, A, s, sdt);
        break;
      case 'beehive':
        updateBeehive(game, A, s, sdt);
        break;
      case 'corn_turret':
        updateCornTurret(game, A, s, sdt);
        break;
      case 'chili_tree':
        updateChiliTree(game, A, s, sdt);
        break;
      case 'windmill':
        updateWindmill(game, A, s, dt);
        break;
      case 'villager_house':
        updateVillager(game, A, s, sdt);
        break;
      case 'well':
        updateWell(game, A, s, dt);
        break;
      case 'thorns':
        updateThorns(game, A, s, dt);
        break;
      case 'pumpkin_bomb':
        updatePumpkin(game, A, s, dt);
        break;
      default:
        break;
    }
  }
}

function lvOf(game, type) {
  const lv = game.buildingLv[type];
  return lv > 0 ? lv : 1;
}

// ---- かかし砲台 ----
function updateScarecrow(game, A, s, dt) {
  s.cd -= dt;
  if (s.cd > 0) return;
  const lv = lvOf(game, 'scarecrow');
  const B = C.BUILDINGS.scarecrow;
  const BK = 'scarecrow';
  const range = stat(game, 'building', BK, 'range');
  const e = game.enemyHash.nearest(s.x, s.y, range, aliveF);
  if (!e) {
    s.cd = 0.1 + (s.id % 5) * 0.01;
    return;
  }
  if (!canShoot(game)) {
    s.cd = 0.1;
    return;
  }
  s.cd += 1 / stat(game, 'building', BK, 'rate');
  if (s.cd < -0.05) s.cd = 0;
  fireSeeds(game, A, s.x, s.y + STRUCT_Y_MUZZLE, e.x, e.y, stat(game, 'building', BK, 'count'), stat(game, 'building', BK, 'dmg'), B.speed, B.spread, range);
}

// ---- スプリンクラー ----
function sprinklerCb(e) {
  if (e.dead) return;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r * 0.5;
  const d2 = dx * dx + dy * dy;
  if (d2 > rr * rr) return;
  const d = Math.sqrt(d2);
  if (d > 0.001) {
    _opts.kx = dx / d;
    _opts.ky = dy / d;
  } else {
    _opts.kx = 1;
    _opts.ky = 0;
  }
  if (e.knockCd <= 0 && !e.def.knockImmune) {
    _opts.knock = _knock;
    e.knockCd = C.BUILDINGS.sprinkler.knockCd;
  } else _opts.knock = 0;
  _opts.noText = false;
  G.hurtEnemy(e, _dmg, _opts);
}
function sprinklerNearFilter(e) {
  if (e.dead) return false;
  const dx = e.x - _cx;
  const dy = e.y - _cy;
  const rr = _cr + e.r * 0.5;
  return dx * dx + dy * dy <= rr * rr;
}
function updateSprinkler(game, A, s, dt) {
  s.cd -= dt;
  if (s.cd > 0) return;
  const lv = lvOf(game, 'sprinkler');
  const B = C.BUILDINGS.sprinkler;
  const BK = 'sprinkler';
  const r = stat(game, 'building', BK, 'r');
  _cx = s.x;
  _cy = s.y;
  _cr = r;
  if (!game.enemyHash.nearest(s.x, s.y, r + 8, sprinklerNearFilter)) {
    s.cd = 0.12 + (s.id % 5) * 0.01;
    return;
  }
  s.cd += stat(game, 'building', BK, 'interval');
  if (s.cd < 0) s.cd = 0;
  _dmg = stat(game, 'building', BK, 'dmg');
  _knock = stat(game, 'building', BK, 'knock');
  game.enemyHash.forEach(s.x, s.y, r + 14, sprinklerCb);
  game.fx.effect('ring', s.x, s.y + 2, r, 0.5);
  game.fx.burst(s.x, s.y, 3, { colors: ['#8fd8ff', '#ffffff'], speed: 50, life: 0.3, size: 1, grav: 80 });
  game.sfx('sprinkler');
}

// ---- ハチの巣 ----
function updateBeehive(game, A, s, dt) {
  const d = s.data;
  d.orbit += dt;
  if (s.cd > 0) s.cd -= dt;
  if (s.cd > 0 || d.bees >= stat(game, 'building', 'beehive', 'beeMax')) return;
  const lv = lvOf(game, 'beehive');
  const B = C.BUILDINGS.beehive;
  const BK = 'beehive';
  if (!game.enemyHash.nearest(s.x, s.y, stat(game, 'building', BK, 'range'), aliveF)) {
    s.cd = 0.2;
    return;
  }
  if (!canShoot(game)) return;
  s.cd = stat(game, 'building', BK, 'spawnEvery');
  d.bees++;
  d.made++;
  const queen = d.made % 6 === 0 && hasFlag(game, 'building', BK, 'queen');
  const p = spawnProjectile(game, 'bee');
  const a = game.rand() * TAU;
  p.x = s.x;
  p.y = s.y;
  p.px = s.x;
  p.py = s.y;
  p.vx = Math.cos(a) * B.beeSpeed * 0.5;
  p.vy = Math.sin(a) * B.beeSpeed * 0.5;
  p.r = 3;
  p.dmg = stat(game, 'building', BK, 'beeDmg') * (queen ? 5 : 1);
  p.fl = queen ? 2 : 0;
  p.r = queen ? 5 : 3;
  p.life = 1e9;
  p.owner = s;
  p.a = a;
  p.b = 0;
  p.tid = 0;
  if (A.beeSfxT <= 0) {
    game.sfx('bee');
    A.beeSfxT = 0.25;
  }
}

function updateBee(game, p, dt) {
  const s = p.owner;
  const B = C.BUILDINGS.beehive;
  const BK = 'beehive';
  // 巣がなくなったらハチも消える
  if (!s || game.grid.structAt(s.tx, s.ty) !== s) {
    game.fx.effect('poof', p.x, p.y, 5, 0.25);
    return true;
  }
  const hash = game.enemyHash;
  p.b -= dt;
  let target = p.tgt;
  if (p.b <= 0) {
    p.b = 0.2 + game.rand() * 0.1;
    target = hash.nearest(s.x, s.y, stat(game, 'building', BK, 'range'), aliveF);
    p.tid = target ? target.id : 0;
    p.tgt = target;
  }
  if (target && (target.dead || target.id !== p.tid)) {
    target = null;
    p.tid = 0;
    p.tgt = null;
    p.b = 0;
  }
  const beeSpeed = B.beeSpeed;
  let dvx;
  let dvy;
  if (target) {
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    // 当たり
    const rr = target.r + p.r;
    if (d <= rr) {
      _opts.kx = dx / d;
      _opts.ky = dy / d;
      _opts.knock = 0;
      _opts.noText = false;
      game.hurtEnemy(target, p.dmg, _opts);
      game.fx.burst(p.x, p.y - 3, 3, { colors: ['#ffe45e', '#ffffff', '#3a2a10'], speed: 45, life: 0.25, size: 1 });
      return true;
    }
    dvx = (dx / d) * beeSpeed * 1.25;
    dvy = (dy / d) * beeSpeed * 1.25;
  } else {
    // 巣のまわりを飛ぶ
    p.a += 2.4 * dt;
    const ox = s.x + Math.cos(p.a) * 15;
    const oy = s.y + Math.sin(p.a * 1.3) * 8 - 2;
    let dx = ox - p.x;
    let dy = oy - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const sp = Math.min(beeSpeed * 0.9, d * 5);
    if (d > 0.001) {
      dx /= d;
      dy /= d;
    }
    dvx = dx * sp;
    dvy = dy * sp;
  }
  // なめらかに向きを変える
  const k = Math.min(1, 7 * dt);
  p.vx += (dvx - p.vx) * k;
  p.vy += (dvy - p.vy) * k;
  p.px = p.x;
  p.py = p.y;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  return false;
}

// ---- 井戸 ----
function updateWell(game, A, s, dt) {
  const lv = lvOf(game, 'well');
  const B = C.BUILDINGS.well;
  const BK = 'well';
  const f = game.farmer;
  const d = s.data;
  d.fxT -= dt;
  const range = stat(game, 'building', BK, 'range');
  const dx = f.x - s.x;
  const dy = f.y - s.y;
  let healed = false;
  if (dx * dx + dy * dy <= range * range && f.hp < f.maxHp) {
    game.healFarmer(stat(game, 'building', BK, 'healFarmer') * dt);
    healed = true;
    if (d.fxT <= 0 && A.healFxT <= 0) {
      d.fxT = 1.3;
      A.healFxT = 0.5;
      game.fx.effect('heal', f.x, f.y, 8, 0.7);
      game.sfx('heal');
    }
  }
  if (hasFlag(game, 'building', BK, 'healStructs')) {
    d.structT = (d.structT || 0) - dt;
    if (d.structT <= 0) {
      d.structT = 0.5;
      const list = game.structures;
      const rr = range * range;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o.hp >= o.maxHp) continue;
        const ox = o.x - s.x;
        const oy = o.y - s.y;
        if (ox * ox + oy * oy <= rr) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.03);
      }
    }
  }
  if (game.fieldHp < game.fieldMaxHp && game.inField(s.x, s.y)) {
    game.healField(stat(game, 'building', BK, 'healField') * dt);
    if (!healed && d.fxT <= 0 && A.healFxT <= 0) {
      d.fxT = 2;
      A.healFxT = 0.5;
      game.fx.effect('heal', s.x, s.y - 4, 8, 0.7);
    }
  }
}

// ---- トゲの罠：重なっている間ダメージ＋足止め（0.1 秒ごとにまとめて） ----
const THORN_TICK = 0.1;
let _thS = null;
let _thN = 0;
let _thDmg = 0;
let _thSlow = 0;
let _thTextE = null;
function thornCb(e) {
  if (e.dead) return;
  // 敵の円とマス（正方形）の重なり
  const x0 = _thS.tx * TILE;
  const y0 = _thS.ty * TILE;
  const nx = e.x < x0 ? x0 : e.x > x0 + TILE ? x0 + TILE : e.x;
  const ny = e.y < y0 ? y0 : e.y > y0 + TILE ? y0 + TILE : e.y;
  const dx = e.x - nx;
  const dy = e.y - ny;
  const rr = e.r * 0.75;
  if (dx * dx + dy * dy >= rr * rr) return;
  _thN++;
  _opts.kx = 0;
  _opts.ky = 0;
  _opts.knock = 0;
  _opts.noText = true;
  G.hurtEnemy(e, _thDmg, _opts);
  G.slowEnemy(e, _thSlow, 0.4);
  if (!_thTextE) _thTextE = e;
}
function updateThorns(game, A, s, dt) {
  s.cd -= dt;
  if (s.cd > 0) return;
  const tick = THORN_TICK - s.cd; // ちょうど経った時間（遅れ込み）
  s.cd = THORN_TICK + (s.cd < -0.05 ? 0 : s.cd);
  const lv = lvOf(game, 'thorns');
  const B = C.BUILDINGS.thorns;
  const BK = 'thorns';
  const d = s.data;
  d.txtT -= tick;
  _thS = s;
  _thN = 0;
  _thTextE = null;
  _thDmg = stat(game, 'building', BK, 'dps') * tick;
  _thSlow = stat(game, 'building', BK, 'slow');
  game.enemyHash.forEach(s.x, s.y, TILE * 0.5 + 14, thornCb);
  if (_thN === 0) return;
  if (d.txtT <= 0 && _thTextE && !_thTextE.dead) {
    d.txtT = 0.5;
    game.fx.text(_thTextE.x, _thTextE.y - _thTextE.r - 4, String(Math.max(1, Math.round(stat(game, 'building', BK, 'dps') * 0.5))), '#9be38a');
  }
  if (A.spikeT <= 0) {
    A.spikeT = 0.3;
    game.sfx('spike');
  }
  s.hp -= stat(game, 'building', BK, 'wearPerEnemy') * _thN * tick;
  if (s.hp <= 0) {
    s.hp = 0;
    game.removeStructure(s, 'worn');
  }
}

// ---- カボチャ爆弾 ----
function pumpkinFilter(e) {
  return !e.dead;
}
function updatePumpkin(game, A, s, dt) {
  const d = s.data;
  const B = C.BUILDINGS.pumpkin_bomb;
  const BK = 'pumpkin_bomb';
  if (d.cool > 0) {
    d.cool -= dt;
    return;
  }
  if (d.fuse >= 0) {
    d.fuse -= dt;
    s.flash = true;
    if (d.fuse < 0) {
      const lv = lvOf(game, 'pumpkin_bomb');
      s.flash = false;
      if (hasFlag(game, 'building', BK, 'chain')) {
        // 連鎖カボチャ：消えずに5秒後にまた使える
        d.fuse = -1;
        d.cool = 5;
      } else game.removeStructure(s, 'used');
      explode(game, s.x, s.y, stat(game, 'building', BK, 'r'), stat(game, 'building', BK, 'dmg'), 80, true);
    }
    return;
  }
  s.cd -= dt;
  if (s.cd > 0) return;
  s.cd = 0.05;
  if (game.enemyHash.nearest(s.x, s.y, B.trigger, pumpkinFilter)) {
    d.fuse = 0.25;
    s.flash = true;
    game.sfx('bomb_drop');
  }
}

// ---- トウモロコシ砲台：いちばん体力の多い敵へ貫通弾 ----
let _hpBest = null;
function maxHpCb(e) {
  if (e.dead) return;
  if (!_hpBest || e.hp > _hpBest.hp) _hpBest = e;
}
// 向きの番号：0=右 1=右下 2=下 3=左下 4=左 5=左上 6=上 7=右上
function aimDir8(dx, dy) {
  const a = Math.atan2(dy, dx);
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}
function updateCornTurret(game, A, s, dt) {
  if (s.recoil > 0) s.recoil = Math.max(0, s.recoil - dt * 8);
  s.cd -= dt;
  if (s.cd > 0) return;
  const BK = 'corn_turret';
  const B = C.BUILDINGS.corn_turret;
  const range = stat(game, 'building', BK, 'range');
  _hpBest = null;
  game.enemyHash.forEach(s.x, s.y, range, maxHpCb);
  const e = _hpBest;
  _hpBest = null;
  if (!e || (e.x - s.x) * (e.x - s.x) + (e.y - s.y) * (e.y - s.y) > range * range) {
    s.cd = 0.12 + (s.id % 5) * 0.01;
    return;
  }
  // 砲身を狙う敵の方へ（8方向）
  s.aimDir = aimDir8(e.x - s.x, e.y - (s.y - 3));
  if (!canShoot(game)) {
    s.cd = 0.1;
    return;
  }
  s.cd += 1 / stat(game, 'building', BK, 'rate');
  if (s.cd < -0.05) s.cd = 0;
  const n = stat(game, 'building', BK, 'count');
  const dmg = stat(game, 'building', BK, 'dmg');
  const base = Math.atan2(e.y - (s.y - 3), e.x - s.x);
  const pop = hasFlag(game, 'building', BK, 'pop') ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const ang = base + (n > 1 ? (i - (n - 1) / 2) * B.spread : 0);
    const p = spawnProjectile(game, 'kernel');
    p.dx = Math.cos(ang);
    p.dy = Math.sin(ang);
    // 砲口から（砲身の軸は台座の少し上）
    p.x = s.x + p.dx * 9;
    p.y = s.y - 3 + p.dy * 9;
    p.px = p.x;
    p.py = p.y;
    p.vx = p.dx * B.speed;
    p.vy = p.dy * B.speed;
    p.rot = ang;
    p.r = 3;
    p.dmg = dmg;
    p.fl = pop;
    p.life = range / B.speed;
  }
  s.recoil = 1;
  game.fx.burst(s.x + Math.cos(base) * 10, s.y - 3 + Math.sin(base) * 10, 3, { colors: ['#ffe45e', '#ffffff'], speed: 35, life: 0.15, size: 1 });
  game.sfx('corn');
}

// ---- とうがらしの木：敵の多い所へ実を飛ばす ----
function updateChiliTree(game, A, s, dt) {
  const BK = 'chili_tree';
  const S = s.data;
  if (S.q > 0) {
    S.qT -= dt;
    if (S.qT <= 0) {
      throwLob(game, A, S, s.x, s.y - 10, 'building', BK, 'fruit');
      S.q--;
      S.qT = 0.2;
    }
    return;
  }
  s.cd -= dt;
  if (s.cd > 0) return;
  if (!game.enemyHash.nearest(s.x, s.y, stat(game, 'building', BK, 'range'), aliveF)) {
    s.cd = 0.15 + (s.id % 5) * 0.01;
    return;
  }
  S.q = stat(game, 'building', BK, 'count');
  S.bombN = 0;
  S.qT = 0;
  s.cd += stat(game, 'building', BK, 'cd');
  if (s.cd < 0) s.cd = 0;
}

// ---- 風車：まわりの設置物の攻撃を速くする ----
export function refreshWindmills(game) {
  const A = game.arsenal;
  const list = game.structures;
  if (!A) return;
  A.windVer = game.grid.version;
  A.windN = list.length;
  for (let i = 0; i < list.length; i++) list[i].boost = 0;
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (w.type !== 'windmill') continue;
    const range = stat(game, 'building', 'windmill', 'range');
    const b = stat(game, 'building', 'windmill', 'boost');
    const rr = range * range;
    for (let j = 0; j < list.length; j++) {
      const o = list[j];
      if (o.type === 'windmill') continue;
      const dx = o.x - w.x;
      const dy = o.y - w.y;
      if (dx * dx + dy * dy <= rr && b > o.boost) o.boost = b; // 重ならない：いちばん強いものだけ
    }
  }
}
let _gustX = 0;
let _gustY = 0;
let _gustR = 0;
function gustCb(e) {
  if (e.dead || e.def.knockImmune) return;
  const dx = e.x - _gustX;
  const dy = e.y - _gustY;
  const rr = _gustR + e.r;
  const d2 = dx * dx + dy * dy;
  if (d2 > rr * rr) return;
  const d = Math.sqrt(d2) || 1;
  e.kx += (dx / d) * 45;
  e.ky += (dy / d) * 45;
}
function updateWindmill(game, A, s, dt) {
  const d = s.data;
  const BK = 'windmill';
  d.spin += dt * 2.4;
  // 効いている設置物へ、ときどき風の粒
  d.windT -= dt;
  if (d.windT <= 0) {
    d.windT = 0.5;
    const range = stat(game, 'building', BK, 'range');
    const list = game.structures;
    let k = 0;
    for (let i = 0; i < list.length && k < 2; i++) {
      const o = list[i];
      if (o.boost > 0 && o !== s && (o.x - s.x) * (o.x - s.x) + (o.y - s.y) * (o.y - s.y) <= range * range && game.rand() < 0.35) {
        game.fx.burst(o.x, o.y - 6, 1, { colors: ['#e8f6ff', '#bfe3ff'], speed: 22, life: 0.45, size: 1 });
        k++;
      }
    }
  }
  if (hasFlag(game, 'building', BK, 'gust')) {
    d.gustT -= dt;
    if (d.gustT <= 0) {
      d.gustT = 2;
      _gustX = s.x;
      _gustY = s.y;
      _gustR = stat(game, 'building', BK, 'range');
      game.enemyHash.forEach(s.x, s.y, _gustR + 14, gustCb);
    }
  }
}

// ====================================================================
// 弾・効果の更新
// ====================================================================
function updateProjectiles(game, dt) {
  const A = game.arsenal;
  const ps = game.projectiles;
  G = game;
  if (A.beeSfxT > 0) A.beeSfxT -= dt;
  const mapW = C.MAP_W * TILE;
  const mapH = C.MAP_H * TILE;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.t += dt;
    let done = false;
    switch (p.kind) {
      case 'seed':
        done = updateSeed(game, p, dt);
        break;
      case 'sickle':
        done = updateSickleProjectile(game, p, dt);
        break;
      case 'pitchfork':
        updatePitchforkProjectile(game, p, dt);
        break;
      case 'bomb':
      case 'tomato':
      case 'fruit':
        done = updateBomb(game, p, dt);
        break;
      case 'kernel':
        updatePitchforkProjectile(game, p, dt);
        break;
      case 'bee':
        done = updateBee(game, p, dt);
        break;
      default:
        done = true;
    }
    if (!done) {
      if (p.t >= p.life && p.kind !== 'bomb' && p.kind !== 'tomato' && p.kind !== 'fruit') done = true;
      else if (!(p.x > -64 && p.x < mapW + 64 && p.y > -64 && p.y < mapH + 64)) done = true; // 範囲外・NaN
    }
    if (done) freeProjectile(game, i);
  }
}

function updateEffects(game, dt) {
  const fxs = game.effects;
  for (let i = fxs.length - 1; i >= 0; i--) {
    const fx = fxs[i];
    fx.t += dt;
    const dur = fx.dur > 0 ? fx.dur : 0.3;
    if (fx.t >= dur) {
      fxs[i] = fxs[fxs.length - 1];
      fxs.pop();
    }
  }
}
