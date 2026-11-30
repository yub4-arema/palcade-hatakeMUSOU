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
  vhp: 'hp',
  pickup: 'area',
  puddleDps: 'power', puddleR: 'area', orbitR: 'area', splashR: 'area',
};
export const BREAK_COST = 9; // 流れ場 B で設置物のマスを通る重さ（壊せば通れる）
export const MAX_ENEMIES = 500;
export const ENEMY_COUNT_MUL = 1.5; // 敵の湧く数（強さは変えない）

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
// 粒がこの数を超えたら、それ以降の経験値は1つの赤い粒（gem_red）にまとめてためる（ヴァンサバ式）
export const GEM_LIMIT = 200;

// レベルアップに必要な経験値（このレベルから次へ）
export function xpToNext(level) {
  return Math.round(3 + 1.5 * level + 0.22 * level * level);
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
// 難易度（ひとり用）。pace は時間の進み方（敵の増え方・強くなり方の曲線を前後にずらす）
// 2026-11-30：全体を一段上げた（かんたん＝以前のふつう、ふつう＝以前のむずかしい、むずかしいはさらに上）
export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const DIFFICULTY = {
  easy: { pace: 1, hp: 1, rate: 1, wave: 1, boss: 1 },
  normal: { pace: 1.2, hp: 1.35, rate: 1.4, wave: 1.35, boss: 1.3 },
  hard: { pace: 1.4, hp: 1.75, rate: 1.9, wave: 1.75, boss: 1.65 },
};
export function hpMul(t, D = DIFFICULTY.normal) {
  const u = t * D.pace;
  const m = 1 + u / 360 + (u > 180 ? (u - 180) / 480 : 0);
  const base = u > 600 ? m + Math.pow((u - 600) / 165, 1.45) : m;
  return 1 + (base - 1) * D.hp;
}
export function spawnRate(t, D = DIFFICULTY.normal) {
  // 序盤はゆるやかに始めて、中盤〜10分以降にしっかり増える
  const u = t * D.pace;
  const base = 0.22 + u * 0.0042;
  const early = u < 90 ? 0.65 + (u / 90) * 0.35 : 1;
  const rate = base * early;
  return (u > 600 ? rate + (u - 600) * 0.007 : rate) * ENEMY_COUNT_MUL * D.rate;
}
export const SPAWN = {
  firstAt: 5, // 最初のイノシシ
  ring: 26, // 畑の中心からの湧く距離（マス）
  ringJitter: 4,
  ringTurn: 0.08, // 湧く角度が回る速さ（ラジアン/秒）
  waveFirst: 75,
  waveEvery: 90, // 大群の波
  waveCount: (k, D = DIFFICULTY.normal) => Math.round((7 + k * 5) * ENEMY_COUNT_MUL * D.wave),
  bossFirst: 300,
  bossEvery: 300, // 波(75+90k)と重ならない時刻（300k）
  bossHp: (k, D = DIFFICULTY.normal) => (1 + k * 0.6) * D.boss,
};

// ---- 農家の武器（Lv1〜5。配列の添字 = Lv-1） ----
export const WEAPONS = {
  hoe: { sprite: 'hoe', start: true, dmg: [10, 13, 17, 22, 28], r: [32, 37, 42, 48, 55], cd: [1.0, 0.92, 0.84, 0.76, 0.68], knock: [110, 120, 130, 145, 160],
    evo: { mul: { dmg: 2, r: 1.4 }, flag: 'shockwave' } },
  sickle: { sprite: 'sickle', dmg: [10, 13, 17, 22, 28], count: [1, 1, 2, 2, 3], range: [80, 90, 100, 110, 120], cd: [2.4, 2.2, 2.0, 1.8, 1.6], speed: 170, hitCd: 0.5,
    evo: { mul: { dmg: 1.8 }, add: { count: 2 }, flag: 'orbit' } },
  seedgun: { sprite: 'seed', dmg: [4, 5, 6, 8, 10], rate: [4, 5, 6, 7, 9], range: [100, 110, 120, 130, 140], count: [1, 1, 1, 2, 2], speed: 220, spread: 0.18,
    evo: { mul: { rate: 2, dmg: 1.5 }, add: { count: 1 } } },
  pitchfork: { sprite: 'pitchfork', dmg: [15, 20, 26, 33, 42], cd: [1.6, 1.5, 1.4, 1.2, 1.0], length: [70, 80, 90, 100, 115], count: [1, 1, 2, 2, 3], speed: 260, spread: 0.22, knock: 40,
    evo: { mul: { dmg: 2, length: 1.6 }, add: { count: 2 }, flag: 'thunder' } },
  fertilizer: { sprite: 'fertilizer', dmg: [22, 29, 38, 48, 60], r: [26, 30, 34, 38, 44], cd: [3.2, 3.0, 2.8, 2.5, 2.2], count: [1, 1, 1, 2, 3], range: 110, fuse: 0.7,
    evo: { mul: { dmg: 2, r: 1.6 }, add: { count: 2 } } },
  // ---- 第2段階で足した武器 ----
  tomato: { sprite: 'tomato', dmg: [8, 10, 13, 16, 20], puddleDps: [6, 8, 10, 13, 16], puddleR: [16, 18, 20, 23, 26], puddleDur: [2.5, 2.8, 3.1, 3.5, 4], cd: [2.2, 2.0, 1.8, 1.6, 1.4], count: [1, 1, 2, 2, 3], range: 120, fuse: 0.6,
    evo: { mul: { puddleR: 1.5, puddleDur: 1.5 }, add: { count: 3 } } },
  sunflower: { sprite: 'petal', dmg: [6, 8, 10, 13, 16], count: [2, 3, 3, 4, 5], orbitR: [24, 26, 28, 30, 34], spin: 3.2, hitCd: 0.4,
    evo: { mul: { dmg: 1.8, orbitR: 1.3 }, add: { count: 4 }, flag: 'petalShot' } },
  chili: { sprite: 'chili', dmg: [9, 12, 15, 19, 24], length: [40, 46, 52, 58, 66], angle: 0.9, cd: [1.4, 1.3, 1.2, 1.1, 1.0],
    evo: { mul: { dmg: 2, length: 1.5, angle: 1.5 }, flag: 'burn' } },
  thunder: { sprite: 'watering_can', dmg: [18, 24, 31, 39, 48], count: [1, 1, 2, 2, 3], cd: [2.6, 2.4, 2.2, 2.0, 1.7], range: 150, splashR: 12,
    evo: { mul: { dmg: 1.8, cd: 0.6 }, add: { count: 3 } } },
};
// 武器の並び（HUD・3択の順）
export const WEAPON_ORDER = ['hoe', 'sickle', 'seedgun', 'pitchfork', 'fertilizer', 'tomato', 'sunflower', 'chili', 'thunder'];

// ---- 設置物（Lv は種類ごとに共通。強化すると置いてある物にも効く） ----
// solid: 敵と農家が通れない壁。コストは一定（置いた数に関係なし）
export const BUILDINGS = {
  wood_fence: { sprite: 'wood_fence', evoSprite: 'evo_wood_fence', cost: 2, solid: true, hp: [32, 42, 54, 68, 84], start: true,
    evo: { mul: { hp: 3 }, flag: 'thornsBack' } },
  scarecrow: { sprite: 'scarecrow', evoSprite: 'evo_scarecrow', cost: 10, solid: true, hp: [75, 95, 115, 140, 170], start: true, dmg: [5, 7, 9, 12, 15], rate: [1.6, 1.85, 2.1, 2.4, 2.8], range: [100, 112, 124, 136, 150], speed: 200, count: 1, spread: 0.2,
    evo: { mul: { dmg: 2, range: 1.3 }, add: { count: 2 } } },
  sprinkler: { sprite: 'sprinkler', evoSprite: 'evo_sprinkler', cost: 16, solid: true, hp: [50, 60, 72, 86, 100], dmg: [3, 4, 5, 6, 8], interval: [1.2, 1.1, 1.0, 0.9, 0.8], r: [34, 38, 42, 46, 52], knock: 90, knockCd: 1.0,
    evo: { mul: { r: 1.6, dmg: 2, knock: 1.5 } } },
  beehive: { sprite: 'beehive', evoSprite: 'evo_beehive', cost: 24, solid: true, hp: [50, 60, 72, 86, 100], beeMax: [2, 3, 4, 5, 6], spawnEvery: [3.0, 2.6, 2.2, 1.8, 1.5], beeDmg: [3, 4, 5, 6, 8], beeSpeed: 90, range: 110,
    evo: { mul: { beeMax: 2, beeDmg: 2 }, flag: 'queen' } },
  well: { sprite: 'well', evoSprite: 'evo_well', cost: 20, solid: true, hp: [60, 75, 90, 110, 135], healFarmer: [3, 4, 5, 6, 8], healField: [0.6, 0.9, 1.2, 1.6, 2.0], range: [48, 56, 64, 72, 80],
    evo: { mul: { healFarmer: 2.5, healField: 2.5, range: 1.5 }, flag: 'healStructs' } },
  thorns: { sprite: 'thorns', evoSprite: 'evo_thorns', cost: 6, solid: false, hp: [40, 55, 70, 90, 110], dps: [5, 6, 8, 10, 13], slow: [0.55, 0.5, 0.45, 0.4, 0.35], wearPerEnemy: 1.0,
    evo: { mul: { dps: 2.5, slow: 0.7, wearPerEnemy: 0.2 } } },
  pumpkin_bomb: { sprite: 'pumpkin_bomb', evoSprite: 'evo_pumpkin_bomb', cost: 8, solid: false, hp: [10, 10, 10, 10, 10], trigger: 22, r: [34, 38, 42, 46, 52], dmg: [40, 55, 70, 90, 115],
    evo: { mul: { r: 1.5, dmg: 2 }, flag: 'chain' } },
  // ---- 第2段階で足した設置物 ----
  corn_turret: { sprite: 'corn_turret', evoSprite: 'evo_corn_turret', cost: 18, solid: true, hp: [70, 85, 100, 120, 145], dmg: [20, 27, 35, 45, 58], rate: [0.5, 0.55, 0.6, 0.7, 0.8], range: [170, 185, 200, 215, 235], speed: 260, count: 1, spread: 0.2,
    evo: { mul: { dmg: 2 }, flag: 'pop' } },
  chili_tree: { sprite: 'chili_tree', evoSprite: 'evo_chili_tree', cost: 22, solid: true, hp: [60, 72, 86, 100, 120], dmg: [25, 33, 42, 53, 66], r: [24, 27, 30, 33, 37], cd: [3.0, 2.8, 2.6, 2.3, 2.0], count: [1, 1, 1, 2, 2], range: 140, fuse: 0.8,
    evo: { mul: { r: 1.4 }, add: { count: 2 }, flag: 'firefloor' } },
  // ---- 村民（経験値の粒を集めて家へ持ち帰る） ----
  villager_house: { sprite: 'villager_house', cost: 14, solid: true, hp: [50, 60, 72, 86, 100], speed: [38, 44, 50, 56, 64], pickup: [40, 42, 45, 48, 52], range: [160, 190, 220, 250, 280], vhp: [30, 40, 52, 66, 82], respawn: [20, 17, 14, 11, 8] },
  windmill: { sprite: 'windmill', evoSprite: 'evo_windmill', cost: 20, solid: true, hp: [60, 72, 86, 100, 120], boost: [0.20, 0.27, 0.35, 0.44, 0.55], range: [40, 46, 52, 58, 66],
    evo: { mul: { boost: 1.6, range: 1.5 }, flag: 'gust' } },
};
// 置ける順（Q/E で選ぶときの並び）。解放した物だけがこの順で並ぶ
export const BUILD_ORDER = ['scarecrow', 'wood_fence', 'sprinkler', 'beehive', 'well', 'thorns', 'pumpkin_bomb', 'corn_turret', 'chili_tree', 'windmill', 'villager_house'];

// 設置物が敵に叩かれて壊れる／農家強化など、3択に出る農家・畑の強化
export const FARMER_UPGRADES = ['speed', 'magnet', 'vigor']; // group 'farmer'（上限なし）
export const FIELD_UPGRADES = ['vigor']; // group 'field'

// 全体の強化（上限なし。効き目は stats.js）
export const WEAPON_PASSIVES = ['w_power', 'w_haste', 'w_area', 'w_amount', 'w_xp'];
export const BUILDING_PASSIVES = ['b_power', 'b_haste', 'b_range', 'b_multi', 'b_hp'];
export const XP_PER_BUMPER = 0.1; // 豊作 1 段 = 経験値 +10%

// 設置物の値段（今のレベルで決まる。置いた数では変わらない）
export function buildCostAt(type, lv) {
  const base = BUILDINGS[type].cost;
  let c = base * (1 + 0.25 * (lv - 1));
  if (lv >= EVO_LEVEL) c *= 1.3;
  return Math.max(1, Math.round(c));
}

export const CHOICES = 3;

// ---- 手ざわり ----
export const FEEL = {
  hitstopKill: 0.03,
  hitstopGap: 0.35, // 撃破の一瞬止めは、この秒数に1回まで
  hitstopHeat: 3, // 直近（約0.4秒）でこれ以上倒していたら一瞬止めをしない
  shakeHurt: 3,
  shakeBoom: 4,
  shakeStructBreak: 2,
  maxParticles: 400,
  maxFloaters: 40,
};

// ランキングモード：全員同じ乱数の種（敵の湧き方・3択の中身が同じ）
export const RANKING_SEED = 20261129;
export const RANKING_TOP = 100; // ランキング盤に出す人数
export const RANKING_FETCH = [10000, 1000, 100]; // 順位を正確に出すため、全員分を読みにいく（受け付けられた最初の数）
export const RANKING_MAX_SEC = 3 * 60 * 60; // これを超える記録は送らない
