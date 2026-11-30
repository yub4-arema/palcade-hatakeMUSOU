// ハタケ無双 / Farm Fortress — 村民（村民の家に住んで、家の近くの経験値の粒を集める）
// ・家（villager_house）1軒に村民が1人。家のまわり（range）の粒へ向かって歩き続ける。
// ・農家と同じように、近く（pickup）の粒を吸い寄せて、その場で経験値にする（家へ持ち帰らない）。
// ・敵に触れられると HP が減り、倒されると一定時間で家から復活する。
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
    state: 'idle', // idle / seek
    tgt: null,
    wait: 0.6,
    scanT: 0,
    pullT: 0,
    stuckT: 0,
    hurtT: 0,
    respawn: 0,
    flip: false,
    walkT: 0,
    moving: false,
    absorbT: 0,
    xpFloater: null,
  };
}

// 家がなくなった（壊れた・撤去した）：村民も消える（吸い寄せ中の粒はその場に止まる）
export function onHouseRemoved(game, s) {
  const d = s.data;
  if (d) d.alive = false;
}

function findGem(game, s, d, range) {
  const list = game.gems;
  const r2 = range * range;
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (q.magnet) continue; // 吸い寄せられている粒は目当てにしない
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

// 近くの粒を吸い寄せ始める（吸い寄せと経験値にするのは game.js の updateGems。農家と同じ動き）
function pullGems(game, d, pr) {
  const list = game.gems;
  const pr2 = pr * pr;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (q.magnet || q.t < q.delay) continue;
    const dx = d.x - q.x;
    const dy = d.y - 4 - q.y;
    if (dx * dx + dy * dy > pr2) continue;
    q.magnet = true;
    q.magT = 0;
    q.vx = 0;
    q.vy = 0;
    q.mag = d;
  }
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
      d.state = 'idle';
      d.wait = 0.5;
      d.tgt = null;
      game.fx.effect('poof', d.x, d.y, 8, 0.3);
    }
    return;
  }
  d.moving = false;
  if (d.hurtT > 0) d.hurtT -= dt;
  if (d.absorbT > 0) d.absorbT -= dt;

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
        // やられた：しばらくして家から復活
        d.alive = false;
        d.tgt = null;
        d.respawn = stat(game, 'building', BK, 'respawn');
        game.fx.burst(d.x, d.y - 4, 8, { colors: ['#ffffff', '#ffd0a0', '#e08a2e'], speed: 60, life: 0.4, size: 1 });
        game.sfx('enemy_die');
        return;
      }
    }
  }

  const speed = stat(game, 'building', BK, 'speed');
  const range = stat(game, 'building', BK, 'range');
  const pickup = stat(game, 'building', BK, 'pickup');

  // 近くの粒を吸い寄せる（0.1 秒ごと）
  d.pullT -= dt;
  if (d.pullT <= 0) {
    d.pullT = 0.1;
    pullGems(game, d, pickup);
  }

  if (d.state === 'idle') {
    d.wait -= dt;
    if (d.wait <= 0) {
      d.tgt = findGem(game, s, d, range);
      if (d.tgt) {
        d.state = 'seek';
        d.stuckT = 0;
      } else d.wait = 0.35;
    }
    // 粒がないときは家の前へ戻って待つ
    const hx = s.x;
    const hy = s.y + TILE * 0.9;
    if (Math.hypot(hx - d.x, hy - d.y) > 3) step(game, d, hx, hy, speed * 0.7, dt);
    return;
  }

  // seek：家の近くのいちばん近い粒へ向かう（吸い寄せの範囲に入れば勝手に寄ってくる）
  const q = d.tgt;
  if (!q || q.magnet || game.gems.indexOf(q) < 0) {
    d.tgt = findGem(game, s, d, range);
    if (!d.tgt) {
      d.state = 'idle';
      d.wait = 0.2;
    }
    return;
  }
  step(game, d, q.x, q.y, speed, dt);
  if (d.stuckT > 1.2) {
    // 壁に引っかかった：あきらめて家の前へ
    d.tgt = null;
    d.state = 'idle';
    d.wait = 0.8;
    d.stuckT = 0;
  }
}
