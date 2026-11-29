// ハタケ無双 / Farm Fortress — 村民（村民の家に住んで、経験値の粒を集めて家へ持ち帰る）
// ・家（villager_house）1軒に村民が1人。家の近く（range）の粒だけを集める。
// ・持てる量（carry）まで拾うか、粒がなくなったら家へ戻って経験値に変える（農家が拾うのと同じ gainXp）。
// ・敵に触れられると HP が減り、倒されると運んでいた粒をその場に落として、一定時間で家から復活する。
import * as C from './config.js';
import { stat } from './stats.js';

const TILE = C.TILE;
const R = 4; // 壁との当たり（円）
const BK = 'villager_house';
const _mv = { x: 0, y: 0, hitX: false, hitY: false };
let _dmgSum = 0;
let _tick = 0;

function contactCb(e) {
  if (e.dead) return;
  _dmgSum += e.def.dmg * 0.5 * _tick;
}

export function initVillager(game, s) {
  s.data = {
    alive: true,
    x: s.x,
    y: s.y + TILE * 0.9,
    hp: stat(game, 'building', BK, 'vhp'),
    maxHp: stat(game, 'building', BK, 'vhp'),
    carry: 0,
    state: 'idle', // idle / seek / home
    tgt: null,
    wait: 0.6,
    scanT: 0,
    stuckT: 0,
    hurtT: 0,
    respawn: 0,
    flip: false,
    walkT: 0,
    moving: false,
  };
}

// 家がなくなった（壊れた・撤去した）：運んでいた粒を落とす
export function onHouseRemoved(game, s) {
  const d = s.data;
  if (d && d.alive && d.carry > 0) game.dropGemsAt(d.x, d.y, d.carry);
  if (d) d.alive = false;
}

function findGem(game, s, d, range) {
  const list = game.gems;
  const r2 = range * range;
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (q.magnet) continue; // 農家が吸い寄せている粒は取らない
    const hx = q.x - s.x;
    const hy = q.y - s.y;
    if (hx * hx + hy * hy > r2) continue;
    const dx = q.x - d.x;
    const dy = q.y - d.y;
    const dd = dx * dx + dy * dy;
    if (dd < bd) {
      bd = dd;
      best = q;
    }
  }
  return best;
}

function step(game, d, tx, ty, speed, dt) {
  const dx = tx - d.x;
  const dy = ty - d.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 0.5) return dist;
  const k = Math.min(speed * dt, dist) / dist;
  const ox = d.x;
  const oy = d.y;
  game.grid.moveCircle(d.x, d.y, dx * k, dy * k, R, _mv);
  d.x = _mv.x;
  d.y = _mv.y;
  const moved = Math.hypot(d.x - ox, d.y - oy);
  d.moving = moved > 0.01;
  if (dx > 0.5) d.flip = false;
  else if (dx < -0.5) d.flip = true;
  d.walkT += dt * 8;
  // 壁に引っかかったとき
  if (moved < speed * dt * 0.25) d.stuckT += dt;
  else d.stuckT = 0;
  return dist;
}

export function updateVillager(game, A, s, dt) {
  const d = s.data;
  if (!d) return;
  if (!d.alive) {
    d.respawn -= dt;
    if (d.respawn <= 0) {
      d.alive = true;
      d.x = s.x;
      d.y = s.y + TILE * 0.9;
      d.maxHp = stat(game, 'building', BK, 'vhp');
      d.hp = d.maxHp;
      d.carry = 0;
      d.state = 'idle';
      d.wait = 0.5;
      d.tgt = null;
      game.fx.effect('poof', d.x, d.y, 8, 0.3);
    }
    return;
  }
  d.moving = false;
  if (d.hurtT > 0) d.hurtT -= dt;

  // 敵に触れられるとダメージ
  d.scanT -= dt;
  if (d.scanT <= 0) {
    _tick = 0.2 - d.scanT;
    d.scanT = 0.2;
    _dmgSum = 0;
    game.enemyHash.forEach(d.x, d.y, 10, contactCb);
    if (_dmgSum > 0) {
      d.hp -= _dmgSum;
      d.hurtT = 0.2;
      if (d.hp <= 0) {
        // やられた：運んでいた粒を落として、しばらくして家から復活
        if (d.carry > 0) game.dropGemsAt(d.x, d.y, d.carry);
        d.carry = 0;
        d.alive = false;
        d.respawn = stat(game, 'building', BK, 'respawn');
        game.fx.burst(d.x, d.y - 4, 8, { colors: ['#ffffff', '#ffd0a0', '#e08a2e'], speed: 60, life: 0.4, size: 1 });
        game.sfx('enemy_die');
        return;
      }
    }
  }

  const speed = stat(game, 'building', BK, 'speed');
  const carryMax = stat(game, 'building', BK, 'carry');
  const range = stat(game, 'building', BK, 'range');

  if (d.state === 'idle') {
    d.wait -= dt;
    if (d.wait <= 0) {
      d.tgt = findGem(game, s, d, range);
      if (d.tgt) {
        d.state = 'seek';
        d.stuckT = 0;
      } else if (d.carry > 0) d.state = 'home';
      else d.wait = 0.35;
    }
    return;
  }

  if (d.state === 'seek') {
    const q = d.tgt;
    // 目当ての粒がなくなった（農家が拾った・吸い寄せられた）
    if (!q || q.magnet || game.gems.indexOf(q) < 0) {
      d.tgt = findGem(game, s, d, range);
      if (!d.tgt) d.state = d.carry > 0 ? 'home' : 'idle';
      return;
    }
    const dist = step(game, d, q.x, q.y, speed, dt);
    if (dist < 6) {
      const i = game.gems.indexOf(q);
      if (i >= 0) {
        game.gems[i] = game.gems[game.gems.length - 1];
        game.gems.pop();
        d.carry += q.v;
        game.fx.burst(d.x, d.y - 6, 2, { colors: ['#ffffff', '#7dff9b'], speed: 30, life: 0.2, size: 1 });
      }
      d.tgt = null;
      if (d.carry >= carryMax) d.state = 'home';
      else {
        d.tgt = findGem(game, s, d, range);
        if (!d.tgt) d.state = 'home';
      }
    } else if (d.stuckT > 1.2) {
      d.tgt = null;
      d.state = 'home';
    }
    return;
  }

  // home：家へ戻って経験値に変える
  const hx = s.x;
  const hy = s.y + TILE * 0.9;
  const dist = step(game, d, hx, hy, speed, dt);
  if (dist < 8 || d.stuckT > 1.5) {
    if (dist >= 8) {
      // 引っかかったまま動けない：家のそばへ戻す
      d.x = hx;
      d.y = hy;
    }
    if (d.carry > 0) {
      const n = d.carry;
      d.carry = 0;
      if (game.addXp(n)) game.events.push({ type: 'levelup' });
      game.fx.text(s.x, s.y - 18, '+' + n + ' XP', '#7dff9b');
      game.fx.burst(s.x, s.y - 6, 5, { colors: ['#7dff9b', '#ffffff'], speed: 45, life: 0.3, size: 1 });
      game.sfx('gem', { pitch: 6 });
    }
    d.state = 'idle';
    d.wait = 0.3;
    d.stuckT = 0;
  }
}
