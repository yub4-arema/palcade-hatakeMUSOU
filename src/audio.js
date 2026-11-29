// ハタケ無双 / Farm Fortress — 音（Web Audio だけでコード合成。音源ファイルは使わない）
//
// 構成
//   voices(osc/noise) → sfxBus ─┐
//   song bus → musicBus ────────┼→ master(消音) → DynamicsCompressor → destination
//   jingle bus ─────────────────┘                        └→ AnalyserNode（levelDb 用）
// 主音量は作らない（Palcade がかける）。BGM は効果音の約 0.45 倍。
//
// BGM は 16 分音符のステップシーケンサ。setInterval で先読み（AHEAD 秒）しながら、
// AudioContext.currentTime で正確な時刻に音を積む。止まった音のノードは onended で切断する。

// ---------------------------------------------------------------------------
// 調整用の数値
// ---------------------------------------------------------------------------
const MUSIC_GAIN = 0.14; // BGM バス。音符の音量は大きめに書いてあり、実測で効果音の約 0.4〜0.5 倍の聞こえになる
const JINGLE_GAIN = 0.3; // ジングル（BGM より少し大きく）
const MASTER_GAIN = 0.8;
const MAX_VOICES = 24; // 効果音の同時発音数（1回の sfx 呼び出しを 1 と数える）
const MAX_VOICES_PRIORITY = 32; // 大事な音はもう少しだけ許す
const DEFAULT_GAP = 0.04; // 同じ名前の最短間隔（秒）
const TICK_MS = 30;
const AHEAD = 0.3; // 先読み（秒）

export const SFX_NAMES = [
  'ui_click', 'ui_move', 'pick', 'place', 'place_fail', 'remove', 'hoe', 'sickle', 'seed', 'pitchfork',
  'bomb_drop', 'explode', 'hit', 'enemy_die', 'enemy_die_big', 'gem', 'levelup', 'farmer_hurt', 'struct_hit',
  'struct_break', 'field_hurt', 'sprinkler', 'bee', 'heal', 'spike', 'boss_warn', 'wave_warn', 'gameover',
  'pause', 'resume', 'unlock', 'evolve', 'tomato', 'splat', 'petal', 'flame', 'thunder', 'corn',
];

// 名前ごとの最短間隔（秒）。書いていない名前は DEFAULT_GAP
const MIN_GAP = {
  hit: 0.05, enemy_die: 0.05, enemy_die_big: 0.07, seed: 0.05, gem: 0.035, struct_hit: 0.06, spike: 0.06,
  bee: 0.12, sprinkler: 0.2, field_hurt: 0.3, farmer_hurt: 0.12, explode: 0.08, hoe: 0.1, sickle: 0.1, pitchfork: 0.08,
  ui_click: 0.05, ui_move: 0.04, boss_warn: 1.0, wave_warn: 1.0, levelup: 0.5, gameover: 1.0, unlock: 0.3,
  evolve: 0.6, tomato: 0.12, splat: 0.07, flame: 0.15, thunder: 0.12, corn: 0.1,
};
// 名前ごとの音量補正（OfflineAudioContext で測ったピークをそろえた値）
const TRIM = {
  ui_click: 3.8, ui_move: 2.5, place_fail: 1.6, remove: 1.9, hoe: 2.3, sickle: 2.9, seed: 4.3, pitchfork: 2, bomb_drop: 1.7,
  hit: 2.2, enemy_die: 1.8, enemy_die_big: 1.1, gem: 1.2, levelup: 0.85, farmer_hurt: 4, struct_hit: 2.5, struct_break: 1.5,
  field_hurt: 1.3, sprinkler: 1.3, bee: 1.5, spike: 2.3, boss_warn: 0.7, wave_warn: 0.75, gameover: 0.9, pause: 1.3, resume: 1.3,
  unlock: 0.9, evolve: 0.8, tomato: 1.7, splat: 1.6, flame: 1.5, thunder: 1.2, corn: 3.2,
};
const PRIORITY = {
  levelup: 1, gameover: 1, boss_warn: 1, wave_warn: 1, explode: 1, unlock: 1, evolve: 1, farmer_hurt: 1, pick: 1, struct_break: 1,
};

// ---------------------------------------------------------------------------
// 音名・和音
// ---------------------------------------------------------------------------
const FREQ = new Float32Array(128);
for (let i = 0; i < 128; i++) FREQ[i] = 440 * Math.pow(2, (i - 69) / 12);

const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
function parseNote(s) {
  // 'g5' 'f#5' 'bb4' → MIDI 番号
  const pc = PC[s[0]];
  let i = 1;
  let acc = 0;
  if (s[i] === '#') { acc = 1; i++; } else if (s[i] === 'b') { acc = -1; i++; }
  return 12 * (parseInt(s.slice(i), 10) + 1) + pc + acc;
}

// 'Am' → { pc: 9, minor: true }
function parseChord(s) {
  return { pc: PC[s[0].toLowerCase()], minor: s.length > 1 && s[1] === 'm' };
}

// ---------------------------------------------------------------------------
// 曲のデータ
//  メロディは 1 小節 = 8 個の 8 分音符。'.' 休符、'-' 前の音を伸ばす
//  chords は 1 小節に 1 つ
// ---------------------------------------------------------------------------
// プレイ：ト長調 124 BPM、16 小節（G D Em C / G D C D / Em C G D / Am C D D）
const PLAY = {
  bpm: 124,
  chords: 'G D Em C G D C D Em C G D Am C D D',
  melody: [
    'g5 - b5 - d6 - b5 g5', 'f#5 - a5 - d6 - a5 f#5', 'e5 g5 b5 - a5 g5 e5 -', 'e5 g5 c6 - b5 a5 g5 -',
    'g5 - b5 - d6 - e6 d6', 'c6 - a5 - f#5 - a5 c6', 'b5 - g5 - e5 - g5 -', 'a5 - f#5 a5 d6 - c6 b5',
    'b5 - . b5 e6 - d6 b5', 'c6 - g5 - e6 - d6 c6', 'b5 - d6 - g6 - d6 b5', 'a5 - . a5 d6 - c6 a5',
    'a5 - c6 - e6 - c6 a5', 'g5 - c6 - e6 - d6 c6', 'd6 - c6 - a5 - f#5 a5', 'a5 - f#5 - a5 - d6 .',
  ],
};
// タイトル：ハ長調 112 BPM、16 小節（C Am F G / C Em F G / Am F C G / F Em Dm G）
const TITLE = {
  bpm: 112,
  chords: 'C Am F G C Em F G Am F C G F Em Dm G',
  melody: [
    'e5 - g5 - c6 - - .', 'a5 - - - c6 - b5 a5', 'f5 - a5 - c6 - a5 -', 'b5 - - - a5 - g5 -',
    'e6 - - - d6 - c6 -', 'b5 - - - g5 - e5 g5', 'a5 - c6 - a5 - f5 -', 'g5 - a5 - b5 - d6 -',
    'e5 - a5 - c6 - e6 -', 'c6 - a5 - f5 - a5 c6', 'e6 - - - c6 - g5 -', 'd6 - b5 - g5 - . .',
    'a5 - - - c6 - a5 -', 'g5 - b5 - e6 - d6 b5', 'd6 - c6 - a5 - f5 a5', 'b5 - a5 - g5 - . .',
  ],
};

// 曲ごとの設定。th_* は「この intensity 以上で鳴る」しきい値（2 = 鳴らない）
//   プレイ BGM は main が intensity = 経過秒/900 で上げるので、前半に層が出そろうように低めにしてある
const PLAY_CFG = {
  leadType: 'pulse25', leadVol: 0.2, leadAtt: 0.004, leadSus: 0.7, leadDec: 0.1,
  bassType: 'triangle', bassVol: 0.2,
  // 低音：偶数ステップごとの半音オフセット（-99 = 休み）
  bassPat: [0, -99, 12, -99, 7, -99, 12, -99, 0, -99, 12, -99, 7, -99, 12, -99],
  bassLen: 1.6,
  compSteps: [4, 12], compVol: 0.045, compType: 'pulse125', // 2・4 拍の和音「ちゃっ」
  arpPat: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 3, 2], arpEvery: 1, arpVol: 0.04, arpType: 'pulse125',
  th_hat: 0, th_comp: 0.05, th_bass: 0.1, th_kick: 0.2, th_snare: 0.3, th_arp: 0.42, th_hat16: 0.6, th_double: 0.8,
  kickVol: 0.35, snareVol: 0.16, hatVol: 0.05,
};
const TITLE_CFG = {
  leadType: 'triangle', leadVol: 0.2, leadAtt: 0.012, leadSus: 0.85, leadDec: 0.2,
  bassType: 'triangle', bassVol: 0.26,
  bassPat: [0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, -99, -99, -99, -99],
  bassLen: 6,
  pad: true, padVol: 0.035,
  arpPat: [0, 2, 1, 2, 0, 2, 1, 3, 0, 2, 1, 2, 0, 3, 1, 2], arpEvery: 2, arpVol: 0.035, arpType: 'pulse125',
  th_hat: 2, th_comp: 2, th_bass: 0, th_kick: 2, th_snare: 2, th_arp: 0, th_hat16: 2, th_double: 2,
  shaker: true, shakerVol: 0.03,
  kickVol: 0, snareVol: 0, hatVol: 0,
};

// ジングル（リザルト）：ト長調 126 BPM。[拍, MIDI, 長さ(拍)]
const JINGLE_BPM = 126;
const JINGLE_LEAD = [
  [0, 79, 0.5], [0.5, 79, 0.5], [1, 83, 1], [2, 86, 1], [3, 91, 1],
  [4, 88, 1], [5, 86, 0.5], [5.5, 84, 0.5], [6, 83, 1], [7, 81, 1],
  [8, 83, 0.5], [8.5, 84, 0.5], [9, 86, 1], [10, 88, 1], [11, 90, 1],
  [12, 91, 3.6],
];
// [拍, 低音 MIDI, 和音の根音 pc, 短調か, 長さ(拍)]
const JINGLE_CHORDS = [
  [0, 43, 7, false, 2], [2, 43, 7, false, 2], [4, 48, 0, false, 2], [6, 50, 2, false, 2],
  [8, 48, 0, false, 2], [10, 50, 2, false, 2], [12, 43, 7, false, 3.8],
];

// ---------------------------------------------------------------------------
// 曲の組み立て（最初に1回だけ）
// ---------------------------------------------------------------------------
function buildSong(def, cfg) {
  const bars = def.melody.length;
  const steps = bars * 16;
  const lead = new Uint8Array(steps);
  const leadLen = new Uint8Array(steps);
  for (let b = 0; b < bars; b++) {
    const toks = def.melody[b].split(/\s+/);
    let last = -1;
    for (let k = 0; k < 8; k++) {
      const step = b * 16 + k * 2;
      const tk = toks[k];
      if (tk === '-') {
        if (last >= 0) leadLen[last] += 2;
      } else if (tk === '.') {
        last = -1;
      } else {
        lead[step] = parseNote(tk);
        leadLen[step] = 2;
        last = step;
      }
    }
  }
  const chords = def.chords.split(/\s+/).map(parseChord);
  const arp = new Uint8Array(bars * 4);
  const stab = new Uint8Array(bars * 3);
  const bass = new Uint8Array(bars);
  for (let b = 0; b < bars; b++) {
    const c = chords[b];
    const third = c.minor ? 3 : 4;
    const ar = c.pc < 7 ? 72 + c.pc : 60 + c.pc; // アルペジオの根音
    arp[b * 4] = ar;
    arp[b * 4 + 1] = ar + third;
    arp[b * 4 + 2] = ar + 7;
    arp[b * 4 + 3] = ar + 12;
    const sr = c.pc < 6 ? 60 + c.pc : 48 + c.pc; // 和音（ちゃっ・パッド）の根音
    stab[b * 3] = sr;
    stab[b * 3 + 1] = sr + third;
    stab[b * 3 + 2] = sr + 7;
    bass[b] = 36 + c.pc + (c.pc < 4 ? 12 : 0);
  }
  return { cfg, steps, bars, sd: 60 / def.bpm / 4, lead, leadLen, arp, stab, bass };
}

// ---------------------------------------------------------------------------
// 本体
// ---------------------------------------------------------------------------
function freeVoice() {
  // onended で呼ばれる（this = 止まったノード）。つないだ先も切って、ノードが溜まらないようにする
  this.onended = null;
  try {
    this.disconnect();
    if (this._f) this._f.disconnect();
    if (this._g) this._g.disconnect();
  } catch (e) { /* 切断済み */ }
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * @param {{context?: BaseAudioContext, now?: () => number}} [opts] テスト用：context を渡すとそれを使う（now は sfx の発音時刻）
 */
export function createAudio(opts = {}) {
  const testMode = !!opts.context;
  const Ctor = typeof globalThis !== 'undefined' ? globalThis.AudioContext || globalThis.webkitAudioContext : null;
  const hasDoc = typeof document !== 'undefined' && typeof window !== 'undefined';

  let ctx = null;
  let master = null;
  let comp = null;
  let analyser = null;
  let sfxBus = null;
  let musicBus = null;
  let jingleBus = null;
  let noiseBuf = null;
  let waves = null; // { pulse25, pulse125 }
  let anaBuf = null;
  let tickTimer = 0;

  let unlocked = testMode;
  let muted = false;
  let paused = false;
  let intensity = 0;
  let wantMusic = null; // 欲しい BGM 名（ctx ができる前の指定も覚える）
  let cur = null; // 今鳴らしている曲 { name, song, bus, step, next }
  const retired = []; // フェードアウト中の曲バス { bus, at }
  const songs = {};
  let seed = 0x9e3779b9;

  // 効果音の管理
  const lastPlay = {};
  const ends = new Float64Array(64);
  let endIdx = 0;
  let lastEnd = 0;

  function rnd() {
    seed ^= seed << 13; seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5; seed >>>= 0;
    return seed / 4294967296;
  }

  // ---- 基本の音の部品 ----
  // 音程が滑るオシレータ（効果音用）
  function tone(dest, t, type, f0, f1, dur, vol, att) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    if (type === 'pulse25') o.setPeriodicWave(waves.pulse25);
    else if (type === 'pulse125') o.setPeriodicWave(waves.pulse125);
    else o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const a = att === undefined ? 0.004 : att;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
    o._g = g;
    o.onended = freeVoice;
    if (t + dur > lastEnd) lastEnd = t + dur;
  }

  // ノイズ（フィルタの周波数が滑る）
  function noise(dest, t, dur, vol, ftype, f0, f1, q, att) {
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = ftype;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    const a = att === undefined ? 0.003 : att;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, rnd() * 1.5);
    s.stop(t + dur + 0.02);
    s._f = f;
    s._g = g;
    s.onended = freeVoice;
    if (t + dur > lastEnd) lastEnd = t + dur;
  }

  // BGM の1音（立ち上がり→少し落ちて保つ→短い余韻）
  function note(dest, t, type, freq, dur, vol, att, sus, dec) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    if (type === 'pulse25') o.setPeriodicWave(waves.pulse25);
    else if (type === 'pulse125') o.setPeriodicWave(waves.pulse125);
    else o.type = type;
    o.frequency.setValueAtTime(freq, t);
    const gg = g.gain;
    gg.setValueAtTime(0, t);
    gg.linearRampToValueAtTime(vol, t + att);
    let holdAt = t + att;
    if (sus < 1 && dur > att + dec + 0.04) {
      gg.linearRampToValueAtTime(vol * sus, t + att + dec);
      holdAt = t + att + dec;
    }
    const relAt = Math.max(holdAt, t + dur - 0.03);
    gg.setValueAtTime(sus < 1 && holdAt > t + att ? vol * sus : vol, relAt);
    gg.linearRampToValueAtTime(0, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.01);
    o._g = g;
    o.onended = freeVoice;
  }

  function kick(dest, t, vol) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.18);
    o._g = g;
    o.onended = freeVoice;
  }
  function snare(dest, t, vol) {
    noise(dest, t, 0.11, vol, 'bandpass', 2300, 1700, 0.8, 0.002);
    tone(dest, t, 'triangle', 230, 150, 0.08, vol * 0.8, 0.002);
  }
  function hat(dest, t, vol, open) {
    noise(dest, t, open ? 0.1 : 0.03, vol, 'highpass', 7500, 7500, 0.7, 0.002);
  }

  // ---- 効果音 ----
  const GEM_SEMI = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21];
  let sj = 1; // 今の効果音のピッチ揺らぎ（±4%）
  let sv = 1; // 今の効果音の音量補正（TRIM）
  const T = (t, type, f0, f1, dur, vol, att) => tone(sfxBus, t, type, f0 * sj, f1 * sj, dur, vol * sv, att);
  const N = (t, dur, vol, ftype, f0, f1, q, att) => noise(sfxBus, t, dur, vol * sv, ftype, f0, f1, q, att);
  const TF = (t, type, f0, f1, dur, vol, att) => tone(sfxBus, t, type, f0, f1, dur, vol * sv, att); // 揺らぎなし

  const SFX = {
    ui_click(t) {
      T(t, 'square', 1100, 1500, 0.05, 0.1);
    },
    ui_move(t) {
      T(t, 'triangle', 700, 820, 0.05, 0.16);
    },
    pick(t) {
      TF(t, 'square', 784, 784, 0.07, 0.1);
      TF(t + 0.07, 'square', 1175, 1175, 0.14, 0.1);
      TF(t + 0.07, 'triangle', 2349, 2349, 0.1, 0.08);
    },
    place(t) {
      T(t, 'sine', 240, 75, 0.16, 0.55);
      N(t, 0.06, 0.2, 'lowpass', 1200, 300, 0.7);
    },
    place_fail(t) {
      T(t, 'square', 150, 105, 0.08, 0.12, 0.002);
      T(t + 0.09, 'square', 130, 90, 0.12, 0.12, 0.002);
    },
    remove(t) {
      N(t, 0.14, 0.2, 'bandpass', 2200, 500, 1.2);
      T(t, 'triangle', 420, 180, 0.12, 0.2);
    },
    hoe(t) {
      N(t, 0.14, 0.24, 'bandpass', 500, 1700, 1.6, 0.025);
      T(t, 'sine', 190, 95, 0.12, 0.22, 0.01);
    },
    sickle(t) {
      N(t, 0.16, 0.2, 'bandpass', 1500, 3800, 2, 0.03);
      T(t, 'triangle', 900, 500, 0.1, 0.08, 0.01);
    },
    seed(t) {
      T(t, 'square', 1500, 800, 0.045, 0.06, 0.002);
    },
    pitchfork(t) {
      T(t, 'triangle', 520, 240, 0.12, 0.2);
      N(t, 0.07, 0.18, 'highpass', 2500, 1200, 0.7);
    },
    bomb_drop(t) {
      T(t, 'sine', 900, 260, 0.18, 0.16, 0.01);
      TF(t + 0.19, 'square', 200, 160, 0.04, 0.08);
    },
    explode(t) {
      N(t, 0.7, 0.7, 'lowpass', 2200, 90, 0.7, 0.002);
      TF(t, 'sine', 130, 38, 0.5, 0.7, 0.002);
      N(t, 0.15, 0.4, 'bandpass', 900, 300, 0.8, 0.002);
    },
    hit(t) {
      T(t, 'triangle', 360, 170, 0.05, 0.2, 0.001);
      N(t, 0.025, 0.1, 'highpass', 2500, 2500, 0.7, 0.001);
    },
    enemy_die(t) {
      T(t, 'sine', 620, 230, 0.13, 0.32, 0.002);
      N(t, 0.04, 0.08, 'highpass', 3000, 3000, 0.7, 0.001);
    },
    enemy_die_big(t) {
      T(t, 'sine', 330, 85, 0.28, 0.5, 0.002);
      T(t, 'triangle', 500, 150, 0.2, 0.25, 0.002);
      N(t, 0.25, 0.28, 'lowpass', 2500, 300, 0.8, 0.002);
    },
    gem(t, o) {
      const p = o && o.pitch > 0 ? Math.min(12, o.pitch | 0) : 0;
      const f = 784 * Math.pow(2, GEM_SEMI[p] / 12) * (1 + (rnd() - 0.5) * 0.006);
      TF(t, 'square', f, f, 0.09, 0.07, 0.002);
      TF(t + 0.045, 'triangle', f * 2, f * 2, 0.16, 0.16, 0.002);
      TF(t + 0.045, 'sine', f * 3, f * 3, 0.1, 0.05, 0.002);
    },
    levelup(t) {
      const n = [72, 76, 79, 84, 88, 91];
      for (let i = 0; i < n.length; i++) {
        TF(t + i * 0.07, 'square', FREQ[n[i]], FREQ[n[i]], 0.12, 0.09, 0.003);
        TF(t + i * 0.07, 'triangle', FREQ[n[i] - 12], FREQ[n[i] - 12], 0.12, 0.14, 0.003);
      }
      const c = [84, 88, 91, 96];
      for (let i = 0; i < c.length; i++) TF(t + 0.42, 'triangle', FREQ[c[i]], FREQ[c[i]], 0.55, 0.1, 0.005);
      TF(t + 0.42, 'sine', FREQ[96], FREQ[96], 0.6, 0.05, 0.005);
    },
    farmer_hurt(t) {
      T(t, 'sawtooth', 340, 110, 0.22, 0.2);
      N(t, 0.12, 0.25, 'bandpass', 900, 300, 1);
    },
    struct_hit(t) {
      T(t, 'triangle', 210, 140, 0.07, 0.22, 0.001);
      N(t, 0.04, 0.16, 'bandpass', 1500, 900, 1.2, 0.001);
    },
    struct_break(t) {
      N(t, 0.3, 0.4, 'lowpass', 2800, 300, 0.8, 0.002);
      T(t, 'triangle', 280, 70, 0.22, 0.3, 0.002);
      N(t + 0.08, 0.1, 0.25, 'bandpass', 1800, 900, 1, 0.002);
      N(t + 0.16, 0.1, 0.2, 'bandpass', 1500, 700, 1, 0.002);
    },
    field_hurt(t) {
      TF(t, 'square', 196, 165, 0.1, 0.13);
      TF(t + 0.13, 'square', 165, 131, 0.16, 0.13);
    },
    sprinkler(t) {
      N(t, 0.35, 0.14, 'bandpass', 3500, 7000, 1, 0.05);
      T(t, 'sine', 900, 1800, 0.12, 0.07, 0.01);
      T(t + 0.08, 'sine', 1300, 2400, 0.1, 0.05, 0.01);
    },
    bee(t) {
      T(t, 'sawtooth', 200, 230, 0.14, 0.07, 0.02);
      T(t, 'sawtooth', 204, 236, 0.14, 0.07, 0.02);
    },
    heal(t) {
      TF(t, 'sine', 523, 784, 0.28, 0.2, 0.02);
      TF(t + 0.1, 'sine', 784, 1047, 0.3, 0.16, 0.02);
      TF(t + 0.2, 'triangle', 1568, 1568, 0.3, 0.08, 0.02);
    },
    spike(t) {
      T(t, 'square', 2000, 1100, 0.035, 0.1, 0.001);
      N(t, 0.02, 0.1, 'highpass', 4000, 4000, 0.7, 0.001);
    },
    boss_warn(t) {
      // 低いサイレン：ローパスをかけたのこぎり波が上下する
      const o = ctx.createOscillator();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      f.type = 'lowpass';
      f.frequency.value = 650;
      o.frequency.setValueAtTime(150, t);
      for (let i = 0; i < 2; i++) {
        o.frequency.linearRampToValueAtTime(235, t + 0.45 + i * 0.9);
        o.frequency.linearRampToValueAtTime(150, t + 0.9 + i * 0.9);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.28 * sv, t + 0.06);
      g.gain.setValueAtTime(0.28 * sv, t + 1.5);
      g.gain.linearRampToValueAtTime(0, t + 1.85);
      o.connect(f);
      f.connect(g);
      g.connect(sfxBus);
      o.start(t);
      o.stop(t + 1.9);
      o._f = f;
      o._g = g;
      o.onended = freeVoice;
      if (t + 1.9 > lastEnd) lastEnd = t + 1.9;
      TF(t, 'sine', 75, 75, 1.8, 0.3, 0.05);
    },
    wave_warn(t) {
      const hits = [0, 0.32, 0.52, 0.8];
      for (let i = 0; i < hits.length; i++) {
        const big = i === 3 ? 1.25 : 1;
        TF(t + hits[i], 'sine', 150, 52, 0.26, 0.6 * big, 0.002);
        N(t + hits[i], 0.15, 0.3 * big, 'lowpass', 800, 200, 0.8, 0.002);
      }
    },
    gameover(t) {
      const n = [494, 415, 330, 247];
      for (let i = 0; i < n.length; i++) {
        TF(t + i * 0.2, 'triangle', n[i], n[i], 0.3, 0.3, 0.005);
        TF(t + i * 0.2, 'square', n[i], n[i], 0.25, 0.07, 0.005);
      }
      TF(t + 0.8, 'triangle', 196, 98, 0.8, 0.3, 0.01);
      TF(t + 0.8, 'square', 196, 98, 0.7, 0.07, 0.01);
    },
    pause(t) {
      TF(t, 'triangle', 660, 500, 0.07, 0.2);
      TF(t + 0.07, 'triangle', 500, 330, 0.1, 0.2);
    },
    resume(t) {
      TF(t, 'triangle', 330, 500, 0.07, 0.2);
      TF(t + 0.07, 'triangle', 500, 660, 0.1, 0.2);
    },
    evolve(t) {
      // 金色のファンファーレ：上へ駆け上がって大きく鳴らす
      const n = [60, 64, 67, 72, 76, 79, 84, 88, 91, 96];
      for (let i = 0; i < n.length; i++) {
        TF(t + i * 0.05, 'square', FREQ[n[i]], FREQ[n[i]], 0.14, 0.09, 0.003);
        TF(t + i * 0.05, 'triangle', FREQ[n[i] - 12], FREQ[n[i] - 12], 0.14, 0.14, 0.003);
      }
      const t2 = t + 0.55;
      for (const m of [72, 76, 79, 84]) {
        TF(t2, 'triangle', FREQ[m], FREQ[m], 0.7, 0.12, 0.01);
        TF(t2, 'sine', FREQ[m + 12], FREQ[m + 12], 0.7, 0.07, 0.01);
      }
      N(t2, 0.5, 0.2, 'highpass', 4000, 6000, 0.7, 0.002);
      TF(t, 'sine', 90, 45, 0.4, 0.4, 0.002);
    },
    tomato(t) {
      T(t, 'sine', 600, 220, 0.14, 0.14, 0.01);
      TF(t + 0.05, 'triangle', 300, 450, 0.08, 0.06, 0.005);
    },
    splat(t) {
      N(t, 0.2, 0.4, 'lowpass', 1800, 300, 0.8, 0.002);
      TF(t, 'sine', 180, 60, 0.18, 0.4, 0.002);
      N(t + 0.02, 0.1, 0.14, 'bandpass', 1200, 600, 0.8, 0.002);
    },
    petal(t) {
      TF(t, 'sine', 1100, 1500, 0.06, 0.06, 0.003);
    },
    flame(t) {
      N(t, 0.3, 0.3, 'bandpass', 900, 2200, 0.7, 0.01);
      N(t, 0.25, 0.2, 'lowpass', 2500, 500, 0.8, 0.01);
    },
    thunder(t) {
      N(t, 0.08, 0.5, 'highpass', 3000, 6000, 0.7, 0.001);
      N(t + 0.03, 0.5, 0.5, 'lowpass', 1800, 120, 0.8, 0.005);
      TF(t + 0.03, 'sine', 110, 40, 0.4, 0.5, 0.005);
    },
    corn(t) {
      T(t, 'square', 700, 300, 0.07, 0.07, 0.002);
      N(t, 0.05, 0.1, 'highpass', 2000, 1500, 0.7, 0.001);
    },
    unlock(t) {
      const n = [1319, 1568, 1976, 2349, 2637, 3136];
      for (let i = 0; i < n.length; i++) {
        TF(t + i * 0.06, 'sine', n[i], n[i], 0.28, 0.12, 0.003);
        TF(t + i * 0.06, 'triangle', n[i] / 2, n[i] / 2, 0.2, 0.08, 0.003);
      }
      TF(t + 0.3, 'triangle', 784, 784, 0.5, 0.08, 0.01);
      TF(t + 0.3, 'triangle', 1047, 1047, 0.5, 0.08, 0.01);
    },
  };

  function activeVoices(now) {
    let n = 0;
    for (let i = 0; i < 64; i++) if (ends[i] > now) n++;
    return n;
  }

  function sfx(name, o) {
    if (!ctx || !unlocked || !running()) return;
    const fn = SFX[name];
    if (!fn) return;
    const now = opts.now ? opts.now() : ctx.currentTime; // opts.now はテスト用
    const gap = MIN_GAP[name] || DEFAULT_GAP;
    const last = lastPlay[name];
    if (last !== undefined && now - last < gap) return;
    const act = activeVoices(now);
    if (act >= (PRIORITY[name] ? MAX_VOICES_PRIORITY : MAX_VOICES)) return;
    lastPlay[name] = now;
    sv = TRIM[name] || 1;
    sj = 1 + (rnd() - 0.5) * 0.08;
    lastEnd = now;
    fn(now + 0.004, o);
    ends[endIdx] = lastEnd;
    endIdx = (endIdx + 1) & 63;
  }

  // ---- BGM ----
  function getSong(name) {
    let s = songs[name];
    if (!s) {
      s = songs[name] = name === 'title' ? buildSong(TITLE, TITLE_CFG) : buildSong(PLAY, PLAY_CFG);
    }
    return s;
  }

  function playStep(S, step, t, inten, dest) {
    const c = S.cfg;
    const bar = step >> 4;
    const s = step & 15;
    const sd = S.sd;

    // リード
    const m = S.lead[step];
    if (m) {
      const dur = Math.max(0.05, S.leadLen[step] * sd * 0.92);
      note(dest, t, c.leadType, FREQ[m], dur, c.leadVol, c.leadAtt, c.leadSus, c.leadDec);
      if (inten >= c.th_double) note(dest, t, 'triangle', FREQ[m - 12], dur, c.leadVol * 1.3, 0.006, 0.8, 0.1);
    }

    // 低音
    if (inten >= c.th_bass) {
      const off = c.bassPat[s];
      if (off !== -99) {
        let bm = S.bass[bar] + off;
        if (bm > 62) bm -= 12;
        note(dest, t, c.bassType, FREQ[bm], sd * c.bassLen, c.bassVol, 0.004, 0.75, 0.08);
      }
    }

    // 2・4 拍の和音
    if (c.compSteps && inten >= c.th_comp && (s === c.compSteps[0] || s === c.compSteps[1])) {
      for (let k = 0; k < 3; k++) {
        note(dest, t, c.compType, FREQ[S.stab[bar * 3 + k]], sd * 1.7, c.compVol, 0.003, 0.5, 0.05);
      }
    }
    // パッド（タイトル）
    if (c.pad && s === 0) {
      for (let k = 0; k < 3; k++) {
        note(dest, t, 'triangle', FREQ[S.stab[bar * 3 + k]], sd * 15.5, c.padVol, 0.25, 1, 0);
      }
    }

    // アルペジオ
    if (inten >= c.th_arp && s % c.arpEvery === 0) {
      note(dest, t, c.arpType, FREQ[S.arp[bar * 4 + c.arpPat[s]]], sd * c.arpEvery * 1.15, c.arpVol, 0.003, 0.4, 0.06);
    }

    // ドラム
    if (c.kickVol > 0) {
      if (inten >= c.th_kick && (s === 0 || s === 8 || (s === 10 && (bar & 1) === 1))) kick(dest, t, c.kickVol);
      if (inten >= c.th_snare) {
        if (s === 4 || s === 12) snare(dest, t, c.snareVol);
        else if (bar === 15 && s > 12) snare(dest, t, c.snareVol * (0.5 + 0.12 * (s - 12))); // ループ終わりのフィル
      }
      if (inten >= c.th_hat) {
        if ((s & 1) === 0) hat(dest, t, c.hatVol * ((s & 3) === 2 ? 1.2 : 0.75), s === 14 && inten >= c.th_kick);
        else if (inten >= c.th_hat16) hat(dest, t, c.hatVol * 0.45, false);
      }
    }
    // シェイカー（タイトル）
    if (c.shaker && (s === 4 || s === 12)) noise(dest, t, 0.07, c.shakerVol, 'highpass', 6000, 6000, 0.7, 0.01);
  }

  function tick(ahead) {
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = retired.length - 1; i >= 0; i--) {
      if (now >= retired[i].at) {
        try { retired[i].bus.disconnect(); } catch (e) { /* 済 */ }
        retired[i] = retired[retired.length - 1];
        retired.pop();
      }
    }
    if (!cur || paused || !running()) return;
    if (cur.next < now - 0.2) cur.next = now + 0.03; // 止まっていた分は取り戻さない
    const S = cur.song;
    const horizon = now + (ahead || AHEAD);
    let guard = 0;
    while (cur.next < horizon && guard++ < 64) {
      playStep(S, cur.step, cur.next, intensity, cur.bus);
      cur.next += S.sd;
      if (++cur.step >= S.steps) cur.step = 0;
    }
  }

  function startTicker() {
    if (tickTimer || opts.autoTick === false || testMode) return;
    tickTimer = setInterval(() => tick(), TICK_MS);
  }

  function retire(song, fade) {
    if (!song) return;
    const now = ctx.currentTime;
    song.bus.gain.cancelScheduledValues(now);
    song.bus.gain.setValueAtTime(song.bus.gain.value, now);
    song.bus.gain.linearRampToValueAtTime(0, now + fade);
    retired.push({ bus: song.bus, at: now + fade + 0.35 });
  }

  function applyMusic() {
    if (!ctx) return;
    if ((cur && cur.name === wantMusic) || (!cur && !wantMusic)) return;
    const now = ctx.currentTime;
    if (cur) {
      retire(cur, wantMusic ? 0.8 : 0.4);
      cur = null;
    }
    if (wantMusic && (wantMusic === 'title' || wantMusic === 'play')) {
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(0, now);
      bus.gain.linearRampToValueAtTime(1, now + 0.9);
      bus.connect(musicBus);
      cur = { name: wantMusic, song: getSong(wantMusic), bus, step: 0, next: now + 0.06 };
    }
  }

  function running() {
    return testMode || (ctx && ctx.state === 'running');
  }

  // ---- 初期化 ----
  function makePulse(duty) {
    const n = 48;
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    for (let k = 1; k < n; k++) {
      re[k] = Math.sin(2 * Math.PI * k * duty) / (k * Math.PI);
      im[k] = (1 - Math.cos(2 * Math.PI * k * duty)) / (k * Math.PI);
    }
    return ctx.createPeriodicWave(re, im);
  }

  function ensure() {
    if (ctx) return true;
    try {
      ctx = opts.context || (Ctor ? new Ctor({ latencyHint: 'interactive' }) : null);
    } catch (e) {
      ctx = null;
    }
    if (!ctx) return false;
    try {
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 10;
      comp.ratio.value = 3;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_GAIN;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      anaBuf = new Float32Array(analyser.fftSize);
      sfxBus = ctx.createGain();
      musicBus = ctx.createGain();
      musicBus.gain.value = paused ? 0 : MUSIC_GAIN;
      jingleBus = ctx.createGain();
      jingleBus.gain.value = JINGLE_GAIN;
      sfxBus.connect(master);
      musicBus.connect(master);
      jingleBus.connect(master);
      master.connect(comp);
      comp.connect(ctx.destination);
      comp.connect(analyser);

      // 共有の白色ノイズ（2 秒）
      const sr = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, Math.floor(sr * 2), sr);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
      waves = { pulse25: makePulse(0.25), pulse125: makePulse(0.125) };
    } catch (e) {
      if (typeof console !== 'undefined') console.warn('[audio] init failed', e);
      ctx = null;
      return false;
    }
    if (ctx.addEventListener) {
      ctx.addEventListener('statechange', () => {
        if (ctx.state === 'running') {
          if (cur) cur.next = ctx.currentTime + 0.05;
          applyMusic();
        }
      });
    }
    startTicker();
    applyMusic();
    return true;
  }

  // ---- 公開 API ----
  function unlock() {
    unlocked = true;
    if (!ensure()) return;
    if (ctx.state === 'suspended' && ctx.resume) {
      try {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* 次の操作でまた試す */ }
    }
  }

  function music(name) {
    wantMusic = name === 'title' || name === 'play' ? name : null;
    if (ctx) applyMusic();
  }

  function jingle(name) {
    wantMusic = null;
    if (ctx) applyMusic();
    if (name !== 'result' || !ctx || !unlocked || !running()) return;
    const now = ctx.currentTime + 0.12;
    const beat = 60 / JINGLE_BPM;
    for (let i = 0; i < JINGLE_LEAD.length; i++) {
      const n = JINGLE_LEAD[i];
      const dur = n[2] * beat * 0.95;
      note(jingleBus, now + n[0] * beat, 'pulse25', FREQ[n[1]], dur, 0.13, 0.004, 0.7, 0.12);
      note(jingleBus, now + n[0] * beat, 'triangle', FREQ[n[1] - 12], dur, 0.12, 0.006, 0.8, 0.1);
    }
    for (let i = 0; i < JINGLE_CHORDS.length; i++) {
      const c = JINGLE_CHORDS[i];
      const t = now + c[0] * beat;
      const dur = c[4] * beat * 0.95;
      note(jingleBus, t, 'triangle', FREQ[c[1]], dur, 0.28, 0.005, 0.8, 0.1);
      const sr = c[2] < 6 ? 60 + c[2] : 48 + c[2];
      const third = c[3] ? 3 : 4;
      const arpDur = beat * 0.5;
      for (let k = 0; k < 3; k++) {
        const iv = k === 0 ? 0 : k === 1 ? third : 7;
        note(jingleBus, t, 'pulse125', FREQ[sr + iv], dur, 0.035, 0.005, 0.6, 0.1);
      }
      // 長い最後の和音には、きらきらしたアルペジオを足す
      if (c[4] > 3) {
        for (let k = 0; k < 8; k++) {
          const iv = k % 4 === 0 ? 0 : k % 4 === 1 ? third : k % 4 === 2 ? 7 : 12;
          note(jingleBus, t + beat * 0.5 * k, 'pulse125', FREQ[sr + 12 + iv], arpDur, 0.04, 0.003, 0.4, 0.06);
        }
      }
    }
    kick(jingleBus, now, 0.5);
    snare(jingleBus, now + beat * 12, 0.18);
    kick(jingleBus, now + beat * 12, 0.5);
  }

  function setIntensity(v) {
    intensity = clamp01(+v || 0);
  }

  function setPaused(p) {
    p = !!p;
    if (p === paused) return;
    paused = p;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (p) {
      if (cur) {
        // まだ鳴っていない先読み分を戻して、再開で続きから始める
        const ahead = Math.max(0, Math.ceil((cur.next - now) / cur.song.sd - 1e-9));
        const n = cur.song.steps;
        cur.step = (((cur.step - ahead) % n) + n) % n;
      }
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setValueAtTime(musicBus.gain.value, now);
      musicBus.gain.linearRampToValueAtTime(0, now + 0.04);
    } else {
      if (cur) cur.next = now + 0.06;
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setValueAtTime(musicBus.gain.value, now);
      musicBus.gain.linearRampToValueAtTime(MUSIC_GAIN, now + 0.12);
    }
  }

  function setMuted(m) {
    muted = !!m;
    if (!ctx) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(muted ? 0 : MASTER_GAIN, now + 0.08);
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  // 直近の RMS（dBFS）。音が出ていないときは -120
  function levelDb() {
    if (!analyser) return -120;
    analyser.getFloatTimeDomainData(anaBuf);
    let sum = 0;
    for (let i = 0; i < anaBuf.length; i++) sum += anaBuf[i] * anaBuf[i];
    const rms = Math.sqrt(sum / anaBuf.length);
    return rms > 1e-6 ? 20 * Math.log10(rms) : -120;
  }

  // ---- ブラウザ：最初の操作で自動的に unlock、タブが隠れたら止める ----
  if (hasDoc && !testMode) {
    const evs = ['pointerup', 'click', 'keydown', 'touchend'];
    const onGesture = () => {
      unlock();
      if (ctx && ctx.state === 'running') for (const e of evs) window.removeEventListener(e, onGesture, true);
    };
    for (const e of evs) window.addEventListener(e, onGesture, true);
    let hiddenSuspended = false;
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) {
        if (ctx.state === 'running' && ctx.suspend) {
          hiddenSuspended = true;
          ctx.suspend().catch(() => {});
        }
      } else if (hiddenSuspended) {
        hiddenSuspended = false;
        if (unlocked) ctx.resume().catch(() => {});
      }
    });
  }

  return {
    unlock,
    sfx,
    music,
    jingle,
    setIntensity,
    setPaused,
    setMuted,
    toggleMute,
    levelDb,
    get muted() { return muted; },
    get analyser() { return analyser; },
    get context() { return ctx; },
    get playing() { return cur ? cur.name : null; },
    names: SFX_NAMES,
    // テスト用：先読みを手動で進める（OfflineAudioContext でまとめて積むとき）
    _tick: tick,
    _ensure: ensure,
  };
}
