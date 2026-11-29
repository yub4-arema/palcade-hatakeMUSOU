// ハタケ無双 / Farm Fortress — 数値はここだけ（docs/design.md B の提案値。遊んで調整する）
// 距離は「ドット」、時間は「秒」。1マス = 16 ドット。

export const TILE = 16;
export const MAP_W = 120;
export const MAP_H = 120;
export const FOREST = 4; // マップの外周4マスは通れない森
export const FIELD = { x0: 56, y0: 56, w: 8, h: 8 }; // 畑（マス）。柵の絵は飾り
export const FIELD_CX = (FIELD.x0 + FIELD.w / 2) * TILE; // 畑の中心（ドット）
export const FIELD_CY = (FIELD.y0 + FIELD.h / 2) * TILE;

export const VIEW_BASE = 270; // 画面の短い辺を何ドット相当で描くか
export const PLACE_RANGE = 3; // 置ける範囲：農家のいるマスから何マス以内（カーソルが外なら縁に寄せる）

export const START = { cost: 16, buildings: ['scarecrow', 'wood_fence'], weapons: ['hoe'] };
export const MAX_LEVEL = 5; // 武器・設置物・強化の最大レベル（第2段階の手順2で上限なしに変える）
export const TABLE_LEVELS = 5; // 配列の表の段数（Lv1〜5）
export const EVO_LEVEL = 6; // Lv6 = 進化
// 項目の種類（stats.js が進化・Lv7 以降・全体の強化のかけ方を決める）
export const FIELD_KIND = {
  dmg: 'power', beeDmg: 'power', dps: 'power',
  r: 'area', range: 'area', length: 'area',
  cd: 'interval', interval: 'interval', spawnEvery: 'interval',
  rate: 'rate',
  count: 'amount', beeMax: 'amount',
  hp: 'hp',
  healFarmer: 'heal', healField: 'heal',
};
export const BREAK_COST = 9; // 流れ場 B で設置物のマスを通る重さ（壊せば通れる）
export const MAX_ENEMIES = 500;

export const FARMER = {
  r: 5, // 設置物・森との当たり（円）
  hp: 120,
  speed: 66,
  pickup: 40, // 経験値の粒を引き寄せる半径
  hurtInvuln: 0.55, // 被弾後の無敵（秒）
  speedPerLv: 0.08, // 強化1段で +8%
  pickupPerLv: 14,
  hpPerLv: 25,
  regenPerLv: 0.5,
};

export const FIELD_HP = {
  hp: 240,
  drainPerEnemy: 1.0, // 畑の中の敵 1 体あたり毎秒
  hpPerLv: 40,
  regenPerLv: 0.5,
};

// 経験値の粒（値 → 見た目）
export const GEMS = [
  { v: 10, sprite: 'gem_l', r: 5 },
  { v: 3, sprite: 'gem_m', r: 4 },
  { v: 1, sprite: 'gem_s', r: 3 },
];
export const GEM_MAGNET_SPEED = 180;

// レベルアップに必要な経験値（このレベルから次へ）
export function xpToNext(level) {
  return 3 + 2 * level + Math.floor(level * level * 0.3);
}

// ---- 敵 ----
// r: 敵どうし・弾との当たり（円） wallR: 壁・森との当たり（1マス幅の通路を通れるよう 6.5 以下）
// dmg: 農家への接触ダメージ（毎秒）。structDmg: 設置物へ（毎秒）
// xp: 倒したとき落ちる経験値の合計。sprite は docs/image-requests.md の名前
export const ENEMIES = {
  boar: { sprite: 'boar', frames: 2, hp: 10, speed: 25, r: 6, wallR: 6, dmg: 8, structDmg: 5, xp: 1, from: 0, weight: 10, animSpeed: 6 },
  crow: { sprite: 'crow', frames: 2, hp: 5, speed: 48, r: 5, wallR: 5, dmg: 5, structDmg: 4, xp: 1, from: 120, weight: 5, animSpeed: 10, flyer: true },
  mole: { sprite: 'mole', frames: 2, hp: 42, speed: 17, r: 6, wallR: 6, dmg: 14, structDmg: 8, xp: 3, from: 240, weight: 4, animSpeed: 4 },
  beaver: { sprite: 'beaver', frames: 2, hp: 28, speed: 25, r: 6, wallR: 6, dmg: 8, structDmg: 22, xp: 3, from: 180, weight: 3, animSpeed: 6, breaker: true },
  turnip_ghost: { sprite: 'turnip_ghost', frames: 2, hp: 30, speed: 31, r: 6, wallR: 6, dmg: 12, structDmg: 6, xp: 3, from: 360, weight: 3, animSpeed: 4, chaseFarmer: 140 },
  turnip_small: { sprite: 'turnip_ghost', frames: 2, hp: 12, speed: 36, r: 5, wallR: 5, dmg: 8, structDmg: 4, xp: 1, from: 99999, weight: 0, animSpeed: 5, scale: 0.7, chaseFarmer: 100 },
  pumpkin_ghost: { sprite: 'pumpkin_ghost', frames: 2, hp: 130, speed: 18, r: 8, wallR: 6.5, dmg: 18, structDmg: 12, xp: 8, from: 540, weight: 2, animSpeed: 3, split: { type: 'turnip_small', n: 3 } },
  boss_boar: { sprite: 'boss_boar', frames: 2, hp: 700, speed: 22, r: 13, wallR: 6.5, dmg: 28, structDmg: 30, xp: 60, from: 99999, weight: 0, animSpeed: 4, boss: true, knockImmune: true },
};

// 敵の体力・数
export function hpMul(t) {
  const m = 1 + t / 360 + (t > 180 ? (t - 180) / 480 : 0);
  return t > 600 ? m + Math.pow((t - 600) / 165, 1.45) : m;
}
export function spawnRate(t) {
  // 序盤はゆるやかに始めて、中盤〜10分以降にしっかり増える
  const base = 0.22 + t * 0.0042;
  const early = t < 90 ? 0.65 + (t / 90) * 0.35 : 1;
  const rate = base * early;
  return t > 600 ? rate + (t - 600) * 0.007 : rate;
}
export const SPAWN = {
  firstAt: 5, // 最初のイノシシ
  ring: 26, // 畑の中心からの湧く距離（マス）
  ringJitter: 4,
  ringTurn: 0.08, // 湧く角度が回る速さ（ラジアン/秒）
  waveFirst: 75,
  waveEvery: 90, // 大群の波
  waveCount: (k) => 7 + k * 5,
  bossFirst: 300,
  bossEvery: 300, // 波(75+90k)と重ならない時刻（300k）
  bossHp: (k) => 1 + k * 0.6,
};

// ---- 農家の武器（Lv1〜5。配列の添字 = Lv-1） ----
export const WEAPONS = {
  hoe: { sprite: 'hoe', start: true, dmg: [10, 13, 17, 22, 28], r: [32, 37, 42, 48, 55], cd: [1.0, 0.92, 0.84, 0.76, 0.68], knock: [110, 120, 130, 145, 160] },
  sickle: { sprite: 'sickle', dmg: [10, 13, 17, 22, 28], count: [1, 1, 2, 2, 3], range: [80, 90, 100, 110, 120], cd: [2.4, 2.2, 2.0, 1.8, 1.6], speed: 170, hitCd: 0.5 },
  seedgun: { sprite: 'seed', dmg: [4, 5, 6, 8, 10], rate: [4, 5, 6, 7, 9], range: [100, 110, 120, 130, 140], count: [1, 1, 1, 2, 2], speed: 220, spread: 0.18 },
  pitchfork: { sprite: 'pitchfork', dmg: [15, 20, 26, 33, 42], cd: [1.6, 1.5, 1.4, 1.2, 1.0], length: [70, 80, 90, 100, 115], count: [1, 1, 2, 2, 3], speed: 260, spread: 0.22, knock: 40 },
  fertilizer: { sprite: 'fertilizer', dmg: [22, 29, 38, 48, 60], r: [26, 30, 34, 38, 44], cd: [3.2, 3.0, 2.8, 2.5, 2.2], count: [1, 1, 1, 2, 3], range: 110, fuse: 0.7 },
};

// ---- 設置物（Lv は種類ごとに共通。強化すると置いてある物にも効く） ----
// solid: 敵と農家が通れない壁。コストは一定（置いた数に関係なし）
export const BUILDINGS = {
  wood_fence: { sprite: 'wood_fence', cost: 2, solid: true, hp: [32, 42, 54, 68, 84], start: true },
  scarecrow: { sprite: 'scarecrow', cost: 10, solid: true, hp: [75, 95, 115, 140, 170], start: true, dmg: [5, 7, 9, 12, 15], rate: [1.6, 1.85, 2.1, 2.4, 2.8], range: [100, 112, 124, 136, 150], speed: 200 },
  sprinkler: { sprite: 'sprinkler', cost: 16, solid: true, hp: [50, 60, 72, 86, 100], dmg: [3, 4, 5, 6, 8], interval: [1.2, 1.1, 1.0, 0.9, 0.8], r: [34, 38, 42, 46, 52], knock: 90, knockCd: 1.0 },
  beehive: { sprite: 'beehive', cost: 24, solid: true, hp: [50, 60, 72, 86, 100], beeMax: [2, 3, 4, 5, 6], spawnEvery: [3.0, 2.6, 2.2, 1.8, 1.5], beeDmg: [3, 4, 5, 6, 8], beeSpeed: 90, range: 110 },
  well: { sprite: 'well', cost: 20, solid: true, hp: [60, 75, 90, 110, 135], healFarmer: [3, 4, 5, 6, 8], healField: [0.6, 0.9, 1.2, 1.6, 2.0], range: [48, 56, 64, 72, 80] },
  thorns: { sprite: 'thorns', cost: 6, solid: false, hp: [40, 55, 70, 90, 110], dps: [5, 6, 8, 10, 13], slow: [0.55, 0.5, 0.45, 0.4, 0.35], wearPerEnemy: 1.0 },
  pumpkin_bomb: { sprite: 'pumpkin_bomb', cost: 8, solid: false, hp: [10, 10, 10, 10, 10], trigger: 22, r: [34, 38, 42, 46, 52], dmg: [40, 55, 70, 90, 115] },
};
// 置ける順（Q/E で選ぶときの並び）。解放した物だけがこの順で並ぶ
export const BUILD_ORDER = ['scarecrow', 'wood_fence', 'sprinkler', 'beehive', 'well', 'thorns', 'pumpkin_bomb'];

// 設置物が敵に叩かれて壊れる／農家強化など、3択に出る農家・畑の強化
export const FARMER_UPGRADES = ['speed', 'magnet', 'vigor']; // group 'farmer'
export const FIELD_UPGRADES = ['vigor']; // group 'field'

export const CHOICES = 3;

// ---- 手ざわり ----
export const FEEL = {
  hitstopKill: 0.03,
  shakeHurt: 3,
  shakeBoom: 4,
  shakeStructBreak: 2,
  maxParticles: 400,
  maxFloaters: 40,
};
