// ハタケ無双 / Farm Fortress — 強さの計算（1か所）。docs/design.md B-9, B-10
// ①レベルの表（Lv1〜TABLE_LEVELS）→ ②進化の倍率（Lv6〜）→ ③Lv7 以降の伸び → ④全体の強化
// （⑤風車は設置物の攻撃間隔だけ。攻撃側で dt にかける）
import * as C from './config.js';

const TABLE_LEVELS = C.TABLE_LEVELS;
const EVO_LEVEL = C.EVO_LEVEL;

// 全体の強化（game.passiveLv）の効き目。kind ごと・group ごと
// [passive の名前, 1段あたりの係数, 下限/上限]
const PASSIVE = {
  weapon: {
    power: ['w_power', (n) => Math.pow(1.1, n)],
    interval: ['w_haste', (n) => Math.max(0.35, Math.pow(0.93, n))],
    area: ['w_area', (n) => Math.min(2.5, 1 + 0.1 * n)],
    amount: ['w_amount', (n) => n],
  },
  building: {
    power: ['b_power', (n) => Math.pow(1.1, n)],
    interval: ['b_haste', (n) => Math.max(0.35, Math.pow(0.93, n))],
    area: ['b_range', (n) => Math.min(2.2, 1 + 0.08 * n)],
    amount: ['b_multi', (n) => n],
    hp: ['b_hp', (n) => 1 + 0.2 * n],
  },
};

function table(def, field, lv) {
  const v = def[field];
  if (v === undefined) return 0;
  if (!Array.isArray(v)) return v;
  const i = (lv > TABLE_LEVELS ? TABLE_LEVELS : lv) - 1;
  return v[i < 0 ? 0 : i];
}

// 進化のあとの伸び（Lv7 から。n = Lv - 6）
function growth(kind, n) {
  switch (kind) {
    case 'power':
    case 'hp':
    case 'heal':
      return Math.pow(1.12, n);
    case 'area':
      return Math.min(1.6, 1 + 0.03 * n);
    case 'interval':
      return Math.max(0.5, Math.pow(0.97, n));
    case 'rate':
      return 1 / Math.max(0.5, Math.pow(0.97, n));
    default:
      return 1;
  }
}

// 弾の数は 4 レベルごとに +1（Lv10、14、18…）
function extraCount(n) {
  return n >= 4 ? Math.floor(n / 4) : 0;
}

export function levelOf(game, group, key) {
  const lv = group === 'weapon' ? game.weapons[key] : game.buildingLv[key];
  return lv > 0 ? lv : 1;
}

export function stat(game, group, key, field) {
  const def = group === 'weapon' ? C.WEAPONS[key] : C.BUILDINGS[key];
  const kind = C.FIELD_KIND[field] || 'none';
  const lv = levelOf(game, group, key);
  let v = table(def, field, lv);
  const evo = def.evo;
  if (lv >= EVO_LEVEL && evo) {
    if (evo.mul && evo.mul[field] !== undefined) v *= evo.mul[field];
    if (evo.add && evo.add[field] !== undefined) v += evo.add[field];
  }
  if (lv > EVO_LEVEL) {
    const n = lv - EVO_LEVEL;
    v *= growth(kind, n);
    if (kind === 'amount') v += extraCount(n);
  }
  const P = PASSIVE[group];
  const pl = game.passiveLv;
  if (P && pl) {
    const p = P[kind === 'rate' ? 'interval' : kind];
    if (p) {
      const n = pl[p[0]] || 0;
      if (n > 0) {
        const m = p[1](n);
        if (kind === 'amount') v += m;
        else if (kind === 'rate') v /= m;
        else v *= m;
      }
    }
  }
  return kind === 'amount' || kind === 'hp' ? Math.round(v) : v;
}

// 進化の特別な効果（flag）が効いているか
export function hasFlag(game, group, key, flag) {
  const def = group === 'weapon' ? C.WEAPONS[key] : C.BUILDINGS[key];
  const lv = group === 'weapon' ? game.weapons[key] : game.buildingLv[key];
  return lv >= EVO_LEVEL && !!def.evo && def.evo.flag === flag;
}

// 設置物の射程（効く範囲）。射程の表示用。無いものは 0
// kind：attack（攻撃）/ heal（井戸）/ boost（風車）/ gather（村民の家）/ blast（カボチャ爆弾の爆発）
const RANGE_FIELD = {
  scarecrow: ['range', 'attack'],
  corn_turret: ['range', 'attack'],
  chili_tree: ['range', 'attack'],
  beehive: ['range', 'attack'],
  sprinkler: ['r', 'attack'],
  pumpkin_bomb: ['r', 'blast'],
  well: ['range', 'heal'],
  windmill: ['range', 'boost'],
  villager_house: ['range', 'gather'],
};
export function buildingRange(game, type) {
  const f = RANGE_FIELD[type];
  if (!f) return null;
  return { r: stat(game, 'building', type, f[0]), kind: f[1] };
}
