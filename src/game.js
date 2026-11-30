// 1回のプレイの状態と更新
import * as C from './config.js';
import { Grid } from './grid.js';
import { stat, hasFlag } from './stats.js';
import { SpatialHash } from './spatial.js';
import { onHouseRemoved } from './villagers.js';
import { initArsenal, initStructure, updateArsenal, refreshWindmills } from './arsenal.js';
import { updateSpawns, updateEnemies, updateContact, updateFarmerFlow, makeEnemy } from './enemies.js';

const { TILE } = C;
const _mv = { x: 0, y: 0, hitX: false, hitY: false };

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame({ debug = false, seed = 12345, difficulty = 'normal' } = {}) {
  const rand = mulberry32(seed >>> 0);
  const game = {
    t: 0,
    diff: C.DIFFICULTY[difficulty] || C.DIFFICULTY.normal,
    frame: 0,
    over: false,
    gaveUp: false,
    overReason: null,
    debug,
    nextId: 0,
    rand,
    grid: new Grid(),
    farmer: {
      x: C.FIELD_CX,
      y: C.FIELD_CY + 20,
      vx: 0,
      vy: 0,
      r: C.FARMER.r,
      face: { x: 0, y: -1 },
      moving: false,
      walkT: 0,
      hp: C.FARMER.hp,
      maxHp: C.FARMER.hp,
      regen: 0,
      speed: C.FARMER.speed,
      pickupR: C.FARMER.pickup,
      hurtT: 0,
      invulnT: 0,
      absorbT: 0,
      flip: false,
    },
    fieldHp: C.FIELD_HP.hp,
    fieldMaxHp: C.FIELD_HP.hp,
    fieldRegen: 0,
    fieldHurtT: 0,
    enemiesInField: 0,
    enemies: [],
    enemyPool: [],
    enemyHash: new SpatialHash(24, C.MAP_W * TILE, C.MAP_H * TILE),
    projectiles: [],
    gems: [],
    redGem: null, // まとめ用の赤い粒（GEM_LIMIT を超えたとき）
    particles: [],
    particlePool: [],
    floaters: [],
    effects: [],
    puddles: [],
    structures: [],
    buildList: [],
    selected: 0,
    placeTarget: null,
    // 置く場所の狙い（ワールドのドット座標）。on=false なら未選択
    aim: { on: false, x: 0, y: 0 },
    weapons: {},
    buildingLv: {},
    farmerLv: { speed: 0, magnet: 0, vigor: 0 },
    passiveLv: { w_power: 0, w_haste: 0, w_area: 0, w_amount: 0, w_xp: 0, b_power: 0, b_haste: 0, b_range: 0, b_multi: 0, b_hp: 0 },
    xpFrac: 0,
    fieldLv: { vigor: 0 },
    xp: 0,
    level: 1,
    xpNext: C.xpToNext(1),
    cost: C.START.cost,
    pendingLevelUps: 0,
    stats: { kills: 0, built: 0, removed: 0, picked: 0, maxEnemies: 0 },
    cam: { shake: 0 },
    hitstop: 0,
    hitstopCool: 0, // 撃破の一瞬止めの間隔
    killHeat: 0, // 最近たくさん倒しているか（多いときは一瞬止めをしない）
    events: [],
    spawn: { acc: 0, angle: rand() * 6.283, started: false, wave: 0, boss: 0, announced: {} },
    gemCombo: 0,
    gemComboT: 0,
    gemFxCd: 0,
    xpFloater: null,
    enclosed: false,
    onSfx: null,
  };

  for (const w of C.START.weapons) game.weapons[w] = 1;
  for (const b of C.START.buildings) game.buildingLv[b] = 1;
  rebuildBuildList(game);

  // ---- 公開関数（arsenal などが使う） ----
  game.sfx = (name, opts) => {
    if (game.onSfx) game.onSfx(name, opts);
  };
  game.weaponLv = (key) => game.weapons[key] || 0;
  game.buildingLvOf = (type) => game.buildingLv[type] || 0;
  game.inField = (x, y) => {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    return tx >= C.FIELD.x0 && ty >= C.FIELD.y0 && tx < C.FIELD.x0 + C.FIELD.w && ty < C.FIELD.y0 + C.FIELD.h;
  };

  game.fx = {
    burst(x, y, n, o = {}) {
      const colors = o.colors || (o.color ? [o.color] : ['#fff']);
      const sp = o.speed || 60;
      const life = o.life || 0.4;
      const size = o.size || 1;
      for (let i = 0; i < n; i++) {
        if (game.particles.length >= C.FEEL.maxParticles) return;
        const q = game.particlePool.pop() || {};
        const a = rand() * 6.283;
        const s = sp * (0.3 + rand() * 0.7);
        q.x = x;
        q.y = y;
        q.vx = Math.cos(a) * s;
        q.vy = Math.sin(a) * s;
        q.t = 0;
        q.life = life * (0.6 + rand() * 0.6);
        q.size = size;
        q.color = colors[(rand() * colors.length) | 0];
        q.grav = o.grav || 0;
        game.particles.push(q);
      }
    },
    effect(kind, x, y, r, dur, extra) {
      const fx = { kind, x, y, r, t: 0, dur, rot: 0, color: null };
      if (extra) Object.assign(fx, extra);
      game.effects.push(fx);
      return fx;
    },
    shake(a) {
      if (a > game.cam.shake) game.cam.shake = a;
    },
    hitstop(s) {
      if (s > game.hitstop) game.hitstop = s;
    },
    text(x, y, str, color) {
      if (game.floaters.length >= C.FEEL.maxFloaters) return;
      game.floaters.push({ x, y, text: str, color: color || '#fff', t: 0, life: 0.7 });
    },
  };

  game.hurtEnemy = (e, dmg, opts) => {
    if (e.dead) return false;
    e.hp -= dmg;
    e.hitT = 0.09;
    if (opts && opts.knock && !e.def.knockImmune) {
      const k = opts.knock;
      e.kx += (opts.kx || 0) * k;
      e.ky += (opts.ky || 0) * k;
    }
    if (!opts || !opts.noText) game.fx.text(e.x, e.y - e.r - 4, String(Math.max(1, Math.round(dmg))), dmg >= 20 ? '#ffd23f' : '#ffffff');
    if (e.hp <= 0) {
      e.dead = true;
      return true;
    }
    game.sfx('hit');
    return false;
  };
  game.slowEnemy = (e, factor, time) => {
    if (factor < e.slowF || e.slowT <= 0) e.slowF = factor;
    if (time > e.slowT) e.slowT = time;
  };
  game.hurtStructure = (s, dmg, attacker) => {
    if (s.hp <= 0) return;
    // 鉄の柵：かじっている敵に少しダメージを返す
    if (attacker && !attacker.dead && s.type === 'wood_fence' && hasFlag(game, 'building', 'wood_fence', 'thornsBack')) {
      game.hurtEnemy(attacker, dmg * 0.8, _reflectOpts);
    }
    s.hp -= dmg;
    s.hitT = 0.1;
    if (s.hp <= 0) {
      s.hp = 0;
      game.removeStructure(s, 'broken');
    } else game.sfx('struct_hit');
  };
  game.removeStructure = (s, reason) => {
    const i = game.structures.indexOf(s);
    if (i < 0) return;
    if (s.type === 'villager_house') onHouseRemoved(game, s);
    game.structures[i] = game.structures[game.structures.length - 1];
    game.structures.pop();
    game.grid.remove(s);
    if (reason === 'broken') {
      game.fx.burst(s.x, s.y, 10, { colors: ['#c98b4e', '#8a5a2b', '#e8c27a'], speed: 70, life: 0.5, size: 2, grav: 120 });
      game.fx.shake(C.FEEL.shakeStructBreak);
      game.sfx('struct_break');
    } else if (reason === 'removed') {
      game.fx.effect('poof', s.x, s.y, 10, 0.3);
      game.sfx('remove');
    } else if (reason === 'worn') {
      game.fx.burst(s.x, s.y, 6, { colors: ['#8a8a8a', '#c9c9c9'], speed: 40, life: 0.4, size: 1 });
      game.sfx('struct_break');
    }
  };
  game.healFarmer = (n) => {
    const f = game.farmer;
    f.hp = Math.min(f.maxHp, f.hp + n);
  };
  game.healField = (n) => {
    game.fieldHp = Math.min(game.fieldMaxHp, game.fieldHp + n);
  };
  game.hurtFarmer = (dmg) => {
    const f = game.farmer;
    if (f.invulnT > 0 || game.over) return;
    f.hp -= dmg;
    f.invulnT = C.FARMER.hurtInvuln;
    f.hurtT = 0.2;
    game.fx.shake(C.FEEL.shakeHurt);
    game.fx.burst(f.x, f.y - 6, 6, { colors: ['#ff5a4d', '#ffd0c0'], speed: 60, life: 0.35, size: 1 });
    game.sfx('farmer_hurt');
    game.events.push({ type: 'hurt' });
  };

  game.refreshStructureHp = () => {
    for (const s of game.structures) {
      const lv = game.buildingLv[s.type] || 1;
      const nm = stat(game, 'building', s.type, 'hp');
      if (nm !== s.maxHp) {
        s.hp += nm - s.maxHp;
        s.maxHp = nm;
      }
    }
  };

  game.refreshWindmills = () => refreshWindmills(game);
  game.dropGemsAt = (x, y, v) => dropGems(game, x, y, v);
  game.addXp = (v) => gainXp(game, v);
  initArsenal(game);
  game.grid.updateFlow();
  return game;
}

export function rebuildBuildList(game) {
  const cur = game.buildList[game.selected];
  game.buildList = C.BUILD_ORDER.filter((b) => game.buildingLv[b] > 0);
  const i = game.buildList.indexOf(cur);
  game.selected = i >= 0 ? i : 0;
}

export function selectBuild(game, delta) {
  const n = game.buildList.length;
  if (n === 0) return;
  game.selected = (game.selected + delta + n * 4) % n;
}

export function selectBuildIndex(game, i) {
  if (i >= 0 && i < game.buildList.length) game.selected = i;
}

// ---- 置く・撤去 ----
// 設置物の今の値段（レベルで上がる）
export function buildCost(game, type) {
  return C.buildCostAt(type, game.buildingLv[type] || 1);
}

// 経験値を足す（豊作の強化で増える。端数はためて整数で足す）
export function gainXp(game, v) {
  const m = 1 + C.XP_PER_BUMPER * game.passiveLv.w_xp;
  game.xpFrac += v * m;
  const n = Math.floor(game.xpFrac);
  game.xpFrac -= n;
  game.xp += n;
  game.cost += n;
  game.stats.picked += v;
  let leveled = false;
  while (game.xp >= game.xpNext) {
    game.xp -= game.xpNext;
    game.level++;
    game.xpNext = C.xpToNext(game.level);
    game.pendingLevelUps++;
    leveled = true;
  }
  return leveled;
}

function computeTarget(game) {
  const f = game.farmer;
  const type = game.buildList[game.selected];
  const aim = game.aim;
  const fx = Math.floor(f.x / TILE);
  const fy = Math.floor(f.y / TILE);
  let tx = fx;
  let ty = fy;
  let none = !aim.on;
  if (!none) {
    // カーソル（タップ）のマス。農家から PLACE_RANGE マスより遠いときは、その方向で範囲の縁に寄せる
    let dx = Math.floor(aim.x / TILE) - fx;
    let dy = Math.floor(aim.y / TILE) - fy;
    const R = C.PLACE_RANGE;
    const l = Math.hypot(dx, dy);
    if (l > R) {
      let k = R / l;
      let nx = Math.round(dx * k);
      let ny = Math.round(dy * k);
      while (Math.hypot(nx, ny) > R + 1e-6) {
        k *= 0.95;
        nx = Math.round(dx * k);
        ny = Math.round(dy * k);
      }
      dx = nx;
      dy = ny;
    }
    tx = fx + dx;
    ty = fy + dy;
  }
  const g = game.grid;
  let ok = true;
  let reason = null;
  const def = C.BUILDINGS[type];
  if (none) {
    ok = false;
    reason = 'none';
  } else if (!g.inBounds(tx, ty) || g.isForest(tx, ty)) {
    ok = false;
    reason = 'forest';
  } else if (g.structAt(tx, ty)) {
    ok = false;
    reason = 'blocked';
  } else if (def.solid && Math.floor(f.x / TILE) === tx && Math.floor(f.y / TILE) === ty) {
    ok = false;
    reason = 'blocked';
  } else if (def.solid && enemyOnTile(game, tx, ty)) {
    ok = false;
    reason = 'blocked';
  } else if (game.cost < buildCost(game, type)) {
    ok = false;
    reason = 'cost';
  }
  const pt = game.placeTarget || (game.placeTarget = { tx, ty, type, ok, reason, none, fx, fy });
  pt.none = none;
  pt.fx = fx;
  pt.fy = fy;
  pt.tx = tx;
  pt.ty = ty;
  pt.type = type;
  pt.ok = ok;
  pt.reason = reason;
}

let _tileHit = false;
let _tileX = 0;
let _tileY = 0;
function tileEnemyCb(e) {
  if (!e.dead && Math.floor(e.x / TILE) === _tileX && Math.floor(e.y / TILE) === _tileY) _tileHit = true;
}
function enemyOnTile(game, tx, ty) {
  _tileHit = false;
  _tileX = tx;
  _tileY = ty;
  game.enemyHash.forEach((tx + 0.5) * TILE, (ty + 0.5) * TILE, TILE, tileEnemyCb);
  return _tileHit;
}

const _reflectOpts = { kx: 0, ky: 0, knock: 0, noText: true };

export function createStructure(game, type, tx, ty) {
  const def = C.BUILDINGS[type];
  const lv = game.buildingLv[type] || 1;
  const s = {
    id: ++game.nextId,
    type,
    tx,
    ty,
    x: (tx + 0.5) * TILE,
    y: (ty + 0.5) * TILE,
    hp: stat(game, 'building', type, 'hp'),
    maxHp: stat(game, 'building', type, 'hp'),
    solid: !!def.solid,
    cd: 0,
    anim: 0,
    hitT: 0,
    flash: false,
    data: {},
  };
  if (type === 'corn_turret') {
    // 最初は畑の外向き（8方向）
    const a = Math.atan2(s.y - C.FIELD_CY, s.x - C.FIELD_CX);
    s.aimDir = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
    s.recoil = 0;
  }
  game.structures.push(s);
  game.grid.place(s);
  initStructure(game, s);
  return s;
}

export function placeStructure(game) {
  if (game.over) return false;
  computeTarget(game);
  const pt = game.placeTarget;
  if (!pt.ok) {
    game.sfx('place_fail');
    return false;
  }
  const def = C.BUILDINGS[pt.type];
  game.cost -= buildCost(game, pt.type);
  const s = createStructure(game, pt.type, pt.tx, pt.ty);
  game.stats.built++;
  game.fx.effect('poof', s.x, s.y, 9, 0.3);
  game.fx.burst(s.x, s.y + 4, 4, { colors: ['#e8c27a', '#c98b4e'], speed: 30, life: 0.3, size: 1 });
  game.sfx('place');
  game.events.push({ type: 'placed', structure: s });
  return true;
}

export function removeFacing(game) {
  if (game.over) return false;
  computeTarget(game);
  const s = game.placeTarget.none ? null : game.grid.structAt(game.placeTarget.tx, game.placeTarget.ty);
  if (!s) {
    game.sfx('place_fail');
    return false;
  }
  game.cost += Math.floor(buildCost(game, s.type) / 2);
  game.removeStructure(s, 'removed');
  game.stats.removed++;
  return true;
}

// ---- レベルアップ ----
// kind: unlock（解放）/ upgrade（強化。上限なし）/ evolve（Lv5 → 進化）
// group: weapon / building / wpassive / bpassive / farmer / field
export function levelUpOptions(game) {
  const unlock = [];
  const evolve = [];
  const upgrade = [];
  const lvOptions = (group, key, lv, table) => {
    if (lv === 0) unlock.push({ id: group + ':' + key, kind: 'unlock', group, key, level: 1 });
    else if (lv === C.TABLE_LEVELS && table[key].evo) evolve.push({ id: group + ':' + key, kind: 'evolve', group, key, level: lv + 1 });
    else upgrade.push({ id: group + ':' + key, kind: 'upgrade', group, key, level: lv + 1 });
  };
  for (const k of C.WEAPON_ORDER) lvOptions('weapon', k, game.weapons[k] || 0, C.WEAPONS);
  for (const k of C.BUILD_ORDER) lvOptions('building', k, game.buildingLv[k] || 0, C.BUILDINGS);
  // 全体の強化は、対象を1つでも持っているときだけ
  if (Object.keys(game.weapons).length) {
    for (const k of C.WEAPON_PASSIVES) upgrade.push({ id: 'wpassive:' + k, kind: 'upgrade', group: 'wpassive', key: k, level: game.passiveLv[k] + 1 });
  }
  for (const k of C.BUILDING_PASSIVES) upgrade.push({ id: 'bpassive:' + k, kind: 'upgrade', group: 'bpassive', key: k, level: game.passiveLv[k] + 1 });
  for (const k of C.FARMER_UPGRADES) upgrade.push({ id: 'farmer:' + k, kind: 'upgrade', group: 'farmer', key: k, level: (game.farmerLv[k] || 0) + 1 });
  for (const k of C.FIELD_UPGRADES) upgrade.push({ id: 'field:' + k, kind: 'upgrade', group: 'field', key: k, level: (game.fieldLv[k] || 0) + 1 });

  const out = [];
  const pull = (arr) => {
    const i = Math.floor(game.rand() * arr.length);
    return arr.splice(i, 1)[0];
  };
  // 進化できるものがあれば必ず1つ、全部を解放するまでは解放も1つ（進化を優先）
  if (evolve.length) out.push(pull(evolve));
  if (unlock.length) out.push(pull(unlock));
  const rest = evolve.concat(unlock, upgrade);
  while (out.length < C.CHOICES && rest.length) {
    const i = Math.floor(game.rand() * rest.length);
    out.push(rest.splice(i, 1)[0]);
  }
  // 並びをばらす
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(game.rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function applyOption(game, opt) {
  const f = game.farmer;
  if (opt.group === 'weapon') {
    game.weapons[opt.key] = opt.level;
  } else if (opt.group === 'building') {
    game.buildingLv[opt.key] = opt.level;
    rebuildBuildList(game);
    game.refreshStructureHp();
    game.refreshWindmills();
  } else if (opt.group === 'wpassive' || opt.group === 'bpassive') {
    game.passiveLv[opt.key] = opt.level;
    if (opt.key === 'b_hp') game.refreshStructureHp();
    if (opt.key === 'b_range') game.refreshWindmills();
  } else if (opt.group === 'farmer') {
    game.farmerLv[opt.key] = opt.level;
    applyFarmerStats(game, true);
  } else if (opt.group === 'field') {
    game.fieldLv[opt.key] = opt.level;
    applyFarmerStats(game, true);
  }
  if (opt.kind === 'evolve') {
    game.sfx('evolve');
    game.events.push({ type: 'evolve', key: opt.key, group: opt.group });
    game.fx.shake(5);
    game.fx.burst(f.x, f.y - 6, 28, { colors: ['#ffe45e', '#fff7c2', '#ffffff', '#ffb300'], speed: 120, life: 0.8, size: 2 });
    game.fx.effect('ring', f.x, f.y, 70, 0.7);
  } else {
    game.sfx(opt.kind === 'unlock' ? 'unlock' : 'pick');
    game.fx.burst(f.x, f.y - 6, 10, { colors: ['#ffe45e', '#ffffff', '#7be36b'], speed: 70, life: 0.5, size: 1 });
  }
}

export function applyFarmerStats(game, heal) {
  const f = game.farmer;
  const L = game.farmerLv;
  const oldMax = f.maxHp;
  // 速さ・拾う範囲は上げるほど効き目が小さくなる（design B-10）
  f.speed = C.FARMER.speed * (1 + 0.6 * (1 - Math.pow(0.88, L.speed)));
  f.pickupR = C.FARMER.pickup + 120 * (1 - Math.pow(0.85, L.magnet));
  f.maxHp = C.FARMER.hp + C.FARMER.hpPerLv * L.vigor;
  f.regen = C.FARMER.regenPerLv * L.vigor;
  if (heal) f.hp += f.maxHp - oldMax;
  const oldF = game.fieldMaxHp;
  game.fieldMaxHp = C.FIELD_HP.hp + C.FIELD_HP.hpPerLv * game.fieldLv.vigor;
  game.fieldRegen = C.FIELD_HP.regenPerLv * game.fieldLv.vigor;
  if (heal) game.fieldHp += game.fieldMaxHp - oldF;
}

// ---- 更新 ----
// move: {x,y}（-1..1）
export function updateGame(game, dt, move) {
  if (game.over) return;
  game.frame++;
  game.cam.shake *= Math.exp(-9 * dt);
  if (game.hitstopCool > 0) game.hitstopCool -= dt;
  game.killHeat *= Math.exp(-2.5 * dt);
  if (game.cam.shake < 0.15) game.cam.shake = 0;
  if (game.hitstop > 0) {
    game.hitstop -= dt;
    updateParticles(game, dt);
    return;
  }
  game.t += dt;
  const f = game.farmer;
  const g = game.grid;

  // 農家
  let mx = move ? move.x : 0;
  let my = move ? move.y : 0;
  const ml = Math.hypot(mx, my);
  if (ml > 1) {
    mx /= ml;
    my /= ml;
  }
  f.moving = ml > 0.05;
  if (f.moving) {
    // 向き：大きいほうの軸（4方向）
    if (Math.abs(mx) > Math.abs(my) * 1.05) {
      f.face.x = mx > 0 ? 1 : -1;
      f.face.y = 0;
    } else if (Math.abs(my) > Math.abs(mx) * 1.05) {
      f.face.x = 0;
      f.face.y = my > 0 ? 1 : -1;
    }
    if (mx > 0.1) f.flip = false;
    else if (mx < -0.1) f.flip = true;
    f.walkT += dt * 8;
  }
  f.vx = mx * f.speed;
  f.vy = my * f.speed;
  g.moveCircle(f.x, f.y, f.vx * dt, f.vy * dt, f.r, _mv);
  f.x = _mv.x;
  f.y = _mv.y;
  if (f.hurtT > 0) f.hurtT -= dt;
  if (f.invulnT > 0) f.invulnT -= dt;
  if (f.absorbT > 0) f.absorbT -= dt;
  if (f.regen > 0) game.healFarmer(f.regen * dt);
  if (game.fieldRegen > 0) game.healField(game.fieldRegen * dt);
  if (game.fieldHurtT > 0) game.fieldHurtT -= dt;

  // 置く場所
  computeTarget(game);

  // 敵
  updateSpawns(game, dt);
  g.updateFlow();
  checkEnclosed(game);
  updateFarmerFlow(game);
  const hash = game.enemyHash;
  hash.clear();
  const en = game.enemies;
  for (let i = 0; i < en.length; i++) if (!en[i].dead) hash.insert(en[i]);
  updateEnemies(game, dt);
  updateContact(game);
  if (game.enemiesInField > 0) {
    game.fieldHp -= C.FIELD_HP.drainPerEnemy * game.enemiesInField * dt;
    game.fieldHurtT = 0.15;
    game.fieldAlarm = (game.fieldAlarm || 0) - dt;
    if (game.fieldAlarm <= 0) {
      game.fieldAlarm = 0.7;
      game.sfx('field_hurt');
    }
  }

  // 武器・設置物・弾
  hash.clear();
  for (let i = 0; i < en.length; i++) if (!en[i].dead) hash.insert(en[i]);
  updateArsenal(game, dt);

  // 倒れた敵・壊れた物の後始末
  cleanupEnemies(game);
  updateGems(game, dt);
  updateStructures(game, dt);
  updateParticles(game, dt);

  if (en.length > game.stats.maxEnemies) game.stats.maxEnemies = en.length;
  if (f.hp <= 0 || game.fieldHp <= 0) endGame(game, f.hp <= 0 ? 'farmer' : 'field');
}

export function endGame(game, reason, gaveUp = false) {
  if (game.over) return;
  game.over = true;
  game.overReason = reason;
  game.gaveUp = gaveUp;
  game.events.push({ type: 'gameover', reason, gaveUp });
}

function checkEnclosed(game) {
  const g = game.grid;
  if (game.enclosedVersion === g.version) return;
  game.enclosedVersion = g.version;
  // 畑から 20 マス離れた東西南北のどこにも壊さずには届かない = 囲まれている
  const cx = Math.floor(C.FIELD_CX / TILE);
  const cy = Math.floor(C.FIELD_CY / TILE);
  const pts = [[cx + 20, cy], [cx - 20, cy], [cx, cy + 20], [cx, cy - 20], [cx + 14, cy + 14], [cx - 14, cy - 14]];
  let enclosed = true;
  for (const [x, y] of pts) {
    if (g.distA(x, y) !== Infinity) {
      enclosed = false;
      break;
    }
  }
  if (enclosed && !game.enclosed) game.events.push({ type: 'enclosed' });
  game.enclosed = enclosed;
}

function gemColor(sprite) {
  if (sprite === 'gem_red') return '#ff6a5a';
  if (sprite === 'gem_l') return '#df9cff';
  if (sprite === 'gem_m') return '#7cc8ff';
  return '#7dff9b';
}

function newGem(game, x, y, v, sprite) {
  const a = game.rand() * 6.283;
  const sp = 28 + game.rand() * 34;
  const q = {
    x,
    y,
    px: x,
    py: y,
    vx: Math.cos(a) * sp,
    vy: Math.sin(a) * sp,
    z: 2,
    vz: 55 + game.rand() * 35,
    v,
    sprite,
    t: 0,
    delay: 0.2,
    magnet: false,
    magT: 0,
  };
  game.gems.push(q);
  return q;
}

// 粒が多すぎるとき（C.GEM_LIMIT 個以上）は、新しい経験値をすべて1つの赤い粒にためる（ヴァンサバ式）。
// 赤い粒は最初にできた場所にとどまり、拾われる（吸い寄せが始まる）までどんどん大きな値になる。
function addToRedGem(game, x, y, v) {
  const r = game.redGem;
  if (r && !r.magnet && game.gems.indexOf(r) >= 0) {
    r.v += v;
    r.flashT = 0.25;
    return;
  }
  const q = newGem(game, x, y, v, 'gem_red');
  q.red = true;
  q.flashT = 0.25;
  game.redGem = q;
}

function dropGems(game, x, y, xp) {
  if (xp <= 0) return;
  if (game.gems.length >= C.GEM_LIMIT) {
    addToRedGem(game, x, y, xp);
    return;
  }
  let rest = xp;
  for (const gdef of C.GEMS) {
    while (rest >= gdef.v) {
      if (game.gems.length >= C.GEM_LIMIT) {
        addToRedGem(game, x, y, rest);
        return;
      }
      rest -= gdef.v;
      newGem(game, x, y, gdef.v, gdef.sprite);
    }
  }
}

function cleanupEnemies(game) {
  const en = game.enemies;
  for (let i = en.length - 1; i >= 0; i--) {
    const e = en[i];
    if (!e.dead) continue;
    game.stats.kills++;
    dropGems(game, e.x, e.y, e.def.xp);
    if (e.boss) {
      game.fx.burst(e.x, e.y, 24, { colors: ['#ffe45e', '#ff9d3a', '#ffffff'], speed: 110, life: 0.8, size: 2 });
      game.fx.effect('explosion', e.x, e.y, 26, 0.5);
      game.fx.shake(6);
      game.fx.hitstop(0.08);
      game.sfx('enemy_die_big');
    } else {
      game.fx.burst(e.x, e.y - 3, 5, { colors: ['#ffffff', '#ffe9a8', '#ffb347'], speed: 55, life: 0.3, size: 1 });
      // 一瞬止め：まばらに倒したときだけ。大量に倒しているときは止めない（ガクガクするため）
      game.killHeat += 1;
      if (game.killHeat < C.FEEL.hitstopHeat && game.hitstopCool <= 0) {
        game.fx.hitstop(C.FEEL.hitstopKill);
        game.hitstopCool = C.FEEL.hitstopGap;
      }
      game.sfx(e.def.xp >= 3 ? 'enemy_die_big' : 'enemy_die');
    }
    if (e.def.split) {
      const sp = e.def.split;
      for (let k = 0; k < sp.n; k++) {
        const a = (k / sp.n) * 6.283 + game.rand();
        const c = makeEnemy(game, sp.type, e.x + Math.cos(a) * 6, e.y + Math.sin(a) * 6, e.hpScale);
        c.kx = Math.cos(a) * 90;
        c.ky = Math.sin(a) * 90;
      }
    }
    en[i] = en[en.length - 1];
    en.pop();
    game.enemyPool.push(e);
  }
}

// 「+N XP」の表示。owner（game＝農家 / 村民）ごとに、続けて拾った分をまとめる
function xpPopup(game, owner, x, y, v, col) {
  const xf = owner.xpFloater;
  if (xf && xf.t < 0.45 && game.floaters.includes(xf)) {
    xf.xpAmt += v;
    xf.text = '+' + xf.xpAmt + ' XP';
    xf.color = col;
    xf.x = x;
    xf.y = y;
    xf.t = 0;
    return;
  }
  if (game.floaters.length >= C.FEEL.maxFloaters + 4) game.floaters.shift();
  const nxf = { x, y, text: '+' + v + ' XP', color: col, t: 0, life: 0.75, xpAmt: v, owner };
  game.floaters.push(nxf);
  owner.xpFloater = nxf;
}

function updateGems(game, dt) {
  const f = game.farmer;
  const list = game.gems;
  const pr = f.pickupR;
  const pr2 = pr * pr;
  if (game.gemComboT > 0) {
    game.gemComboT -= dt;
    if (game.gemComboT <= 0) game.gemCombo = 0;
  }
  if (game.gemFxCd > 0) game.gemFxCd -= dt;
  let leveled = false;
  const damp = Math.exp(-7 * dt);
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    q.t += dt;
    if (q.flashT > 0) q.flashT -= dt;
    q.px = q.x;
    q.py = q.y;
    if (!q.magnet) {
      if (q.z > 0 || q.vz !== 0) {
        q.vz -= 260 * dt;
        q.z += q.vz * dt;
        if (q.z <= 0) {
          if (q.vz < -24) {
            q.z = 0;
            q.vz = -q.vz * 0.35;
          } else {
            q.z = 0;
            q.vz = 0;
          }
        }
      }
      if (q.vx !== 0 || q.vy !== 0) {
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.vx *= damp;
        q.vy *= damp;
        if (Math.abs(q.vx) < 0.5) q.vx = 0;
        if (Math.abs(q.vy) < 0.5) q.vy = 0;
      }
      const dx = f.x - q.x;
      const dy = f.y - 4 - q.y;
      const d2 = dx * dx + dy * dy;
      if (q.t >= q.delay && d2 < pr2) {
        q.magnet = true;
        q.magT = 0;
        q.vx = 0;
        q.vy = 0;
      }
    }
    if (q.magnet) {
      // 吸い寄せ先：農家、または村民（q.mag）。村民が倒れた・家が消えたら、その場に止まる
      const m = q.mag;
      if (m && !m.alive) {
        q.magnet = false;
        q.mag = null;
        q.magT = 0;
        continue;
      }
      const tx = m ? m.x : f.x;
      const ty = (m ? m.y : f.y) - 4;
      q.magT += dt;
      const dx = tx - q.x;
      const dy = ty - q.y;
      const d2 = dx * dx + dy * dy;
      const d = Math.sqrt(d2) || 1;
      if (q.magT < 0.07) {
        q.x -= (dx / d) * 32 * dt;
        q.y -= (dy / d) * 32 * dt;
        q.z += (5 - q.z) * Math.min(1, 14 * dt);
      } else {
        const sp = C.GEM_MAGNET_SPEED * (0.9 + Math.min(1.6, (q.magT - 0.07) * 4));
        const step = Math.min(d, sp * dt);
        q.x += (dx / d) * step;
        q.y += (dy / d) * step;
        q.z += (4 - q.z) * Math.min(1, 10 * dt);
        if (d < 7) {
          if (gainXp(game, q.v)) leveled = true;
          const col = gemColor(q.sprite);
          if (m) {
            // 村民が拾った
            m.absorbT = 0.16;
            game.fx.burst(m.x, m.y - 6, 3, { colors: [col, '#ffffff'], speed: 40, life: 0.25, size: 1 });
            game.sfx('gem', { pitch: 4 });
            xpPopup(game, m, m.x, m.y - 14, q.v, col);
          } else {
            game.gemCombo = Math.min(game.gemCombo + 1, 12);
            game.gemComboT = 0.5;
            game.sfx('gem', { pitch: game.gemCombo });
            f.absorbT = 0.16;
            game.fx.burst(f.x, f.y - 6, 4, { colors: [col, '#ffffff'], speed: 48, life: 0.28, size: 1 });
            if (game.gemFxCd <= 0) {
              game.gemFxCd = 0.09;
              game.fx.effect('absorb', f.x, f.y - 6, 13, 0.24, { color: col, rot: game.rand() * 1.57 });
            }
            xpPopup(game, game, f.x, f.y - 16, q.v, col);
          }
          if (q === game.redGem) game.redGem = null;
          list[i] = list[list.length - 1];
          list.pop();
        }
      }
    }
  }
  if (leveled) game.events.push({ type: 'levelup' });
}

function updateStructures(game, dt) {
  const list = game.structures;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.hitT > 0) s.hitT -= dt;
    s.anim += dt;
  }
}

function updateParticles(game, dt) {
  const ps = game.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const q = ps[i];
    q.t += dt;
    if (q.t >= q.life) {
      ps[i] = ps[ps.length - 1];
      ps.pop();
      game.particlePool.push(q);
      continue;
    }
    q.vy += q.grav * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    const k = Math.exp(-3 * dt);
    q.vx *= k;
    q.vy = q.grav ? q.vy : q.vy * k;
  }
  const fs = game.floaters;
  for (let i = fs.length - 1; i >= 0; i--) {
    const fl = fs[i];
    fl.t += dt;
    fl.y -= 18 * dt;
    if (fl.t >= fl.life) {
      if (fl.owner && fl.owner.xpFloater === fl) fl.owner.xpFloater = null;
      fs[i] = fs[fs.length - 1];
      fs.pop();
    }
  }
}

// ---- デバッグ（?debug=1、プレビューのときだけ） ----
export function debugAdvance(game, sec) {
  game.t += sec;
  // 過ぎた波・ボス・登場のお知らせは飛ばす（一度にまとめて湧いたり、バナーが重なったりしないように）
  const S = C.SPAWN;
  const sp = game.spawn;
  const t = game.t;
  sp.wave = Math.max(sp.wave, Math.max(0, Math.ceil((t - S.waveFirst) / S.waveEvery)));
  sp.boss = Math.max(sp.boss, Math.max(0, Math.ceil((t - S.bossFirst) / S.bossEvery)));
  for (const k in C.ENEMIES) {
    const d = C.ENEMIES[k];
    if (d.weight > 0 && d.from > 0 && t >= d.from) sp.announced[k] = true;
  }
}
export function debugXp(game, n) {
  if (gainXp(game, n)) game.events.push({ type: 'levelup' });
}
