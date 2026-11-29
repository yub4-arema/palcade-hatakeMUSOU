// ハタケ無双 / Farm Fortress — BGM（Web Audio のコード合成。音源ファイルは使わない）
//
// プレイ曲：短調のカントリー（フィドル・バンジョー・アコギ・ウッドベース・ドラム）に、東方風のピアノとストリングスを少し
// タイトル曲：ピアノとフィドルのしっとりした曲
//
// 1 曲ごとの音のつなぎ（rig）
//   楽器ごとのチャンネル（音量・左右・残響の送り）→ 曲バス（フェード用）→ musicBus
//   残響：作った IR の ConvolverNode。フィドルには付点 8 分のディレイも少し
//
// 曲データ
//   sections：{ tag, chords, melody }。chords は 1 小節ずつ空白区切り、'F,G' は半小節ずつ
//   melody は 1 小節に 8 個（8 分音符）か 16 個（16 分音符）。'.' 休符、'-' 前の音を伸ばす
//   プレイ曲は intensity（0〜1、15 分で 1）で楽器が 1 つずつ増える（th_* のしきい値）

const FREQ = new Float32Array(128);
for (let i = 0; i < 128; i++) FREQ[i] = 440 * Math.pow(2, (i - 69) / 12);

const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
function parseNote(s) {
  const pc = PC[s[0]];
  let i = 1;
  let acc = 0;
  if (s[i] === '#') { acc = 1; i++; } else if (s[i] === 'b') { acc = -1; i++; }
  return 12 * (parseInt(s.slice(i), 10) + 1) + pc + acc;
}
// 'F#m' → { pc: 6, minor: true }
function parseChord(s) {
  let pc = PC[s[0].toLowerCase()];
  let i = 1;
  if (s[i] === '#') { pc = (pc + 1) % 12; i++; } else if (s[i] === 'b') { pc = (pc + 11) % 12; i++; }
  return { pc, minor: s[i] === 'm' };
}

// ---------------------------------------------------------------------------
// プレイ曲「荒野の畑」：ホ短調 128 BPM、52 小節（約 1 分 38 秒）
//   短調のカントリー（西部劇の決闘っぽい緊張感）に、東方風のピアノの分散和音とストリングスを少し
//   イントロ 4 → A 16 → B 8 → サビ 16 → 間奏（フィドル → バンジョー）8
//   主旋律はすべてフィドル。伴奏はアコギの「ブン・チャッ」・ウッドベース・バンジョー・汽車リズムのドラム
// ---------------------------------------------------------------------------
const REST = '. . . . . . . .';

const PLAY = {
  bpm: 128,
  style: 'country',
  swing: 0,
  key: [4, 6, 7, 9, 11, 0, 2], // ホ短調（ロ長調の和音のときはレ→レ#）
  drone: 71, // バンジョーの 5 弦（B4）
  sections: [
    {
      tag: 'intro',
      chords: 'Em Em C B',
      melody: [
        'e5 - b4 e5 g5 - f#5 e5 b4 - e5 f#5 g5 f#5 e5 d5', 'e5 - - - b5 - a5 g5 f#5 - g5 - e5 - - -',
        'c6 b5 a5 g5 a5 g5 e5 g5 e5 - - - - - . .', 'd#5 - f#5 - b5 - - - b5 a5 g5 f#5 e5 d#5 e5 f#5',
      ],
    },
    {
      tag: 'a',
      chords: 'Em D C B Em D C,D Em Am Em C D Em C B B',
      melody: [
        'g5 - - f#5 e5 - b4 -', 'd5 - f#5 - a5 - g5 f#5', 'e5 - g5 - c6 - b5 a5', 'b5 - - - f#5 - d#5 -',
        'e5 - g5 - b5 - e6 -', 'd6 - c6 b5 a5 - f#5 -', 'g5 - e5 - f#5 - a5 -', 'e5 - - - . . e5 f#5',
        'g5 - a5 - c6 - b5 a5', 'b5 - - g5 e5 - g5 -', 'a5 - g5 - e5 - g5 a5', 'f#5 - - - d5 - f#5 a5',
        'b5 - - a5 g5 - e5 -', 'c6 - - b5 a5 - e5 -', 'b5 - a5 - f#5 - d#5 -', 'b4 - - - - - - - b4 c5 d#5 e5 f#5 g5 a5 b5',
      ],
    },
    {
      tag: 'b',
      chords: 'Am Em Am B Am Em C B',
      melody: [
        'c6 - - b5 - a5 - e5', 'g5 - - f#5 - e5 - b4', 'c6 - - b5 - a5 - c6', 'b5 - - - d#6 - f#6 -',
        'e6 - - d6 - c6 - a5', 'b5 - - a5 - g5 - e5', 'g5 - a5 - b5 - c6 -', 'd#6 - - - - - - - b5 a5 g5 f#5 g5 a5 b5 d6',
      ],
    },
    {
      tag: 'sabi',
      chords: 'C D Bm Em C D Em Em C D Bm Em Am B Em Em',
      melody: [
        'e6 - - d6 - e6 g6 -', 'f#6 - - e6 - d6 a5 -', 'b5 - - a5 - b5 d6 -', 'e6 - - - . e6 f#6 g6',
        'g6 - - f#6 - e6 c6 -', 'd6 - - e6 - f#6 a6 -', 'g6 - - f#6 - e6 b5 -', 'e6 - - - - - - - e6 f#6 g6 f#6 e6 d6 b5 d6',
        'e6 - - d6 - e6 g6 -', 'f#6 - - e6 - d6 a5 -', 'b5 - - a5 - b5 d6 -', 'e6 - - - g6 - e6 -',
        'c6 - - b5 - a5 e6 -', 'd#6 - - e6 - f#6 b5 -', 'g6 - - f#6 - e6 b5 -', 'e6 - - - - - . .',
      ],
    },
    {
      tag: 'break',
      chords: 'Em Em D D C C B B',
      melody: [
        'e5 g5 b5 e5 g5 b5 e5 g5 b5 - a5 - g5 - e5 -', 'b5 a5 g5 a5 b5 - d6 - e6 - d6 b5 a5 g5 e5 -',
        'd5 f#5 a5 d5 f#5 a5 d5 f#5 a5 - b5 - a5 - f#5 -', 'a5 - f#5 - d5 - f#5 - a5 - d6 - a5 - f#5 -',
        REST, REST, REST, '. . . . . . b4 d#5',
      ],
    },
  ],
};

// しきい値：この intensity 以上で鳴る（2 = 鳴らない）。前半で層が出そろうように低めにしてある
const PLAY_CFG = {
  leadVol: 0.203, guitarVol: 0.088, bassVol: 0.459, banjoVol: 0.101, brushVol: 0.081, clapVol: 0.108,
  kickVol: 0.405, snareVol: 0.149, arpVol: 0.054, padVol: 0.035,
  th_bass: 0, th_kick: 0.04, th_snare: 0.1, th_brush: 0.16, th_banjo: 0.24, th_piano: 0.32, th_strings: 0.42,
  th_harm: 0.5, th_upstrum: 0.55, th_walk: 0.6, th_clap: 0.65, th_train: 0.72, th_octave: 0.8, th_drive: 0.9,
};

// ---------------------------------------------------------------------------
// タイトル曲「朝露の畑」：ニ長調 92 BPM、24 小節（約 63 秒）
//   ピアノとフィドルのしっとりした曲。後半はバンジョーのロールが加わる
// ---------------------------------------------------------------------------
const TITLE = {
  bpm: 92,
  key: [2, 4, 6, 7, 9, 11, 1],
  drone: 69, // A4
  sections: [
    { tag: 'intro', chords: 'G A F#m Bm', melody: ['. . . . . . . .', '. . . . . . . .', '. . . . . . . .', '. . . . . . d5 e5'] },
    {
      tag: 'a',
      chords: 'D A Bm F#m G D Em A',
      melody: [
        'f#5 - - - a5 - d6 -', 'c#6 - - - b5 - a5 -', 'b5 - - - f#5 - b5 c#6', 'c#6 - - - a5 - f#5 -',
        'g5 - b5 - d6 - g6 -', 'f#6 - - - e6 - d6 -', 'e6 - d6 - b5 - g5 -', 'a5 - - - - - . .',
      ],
    },
    {
      tag: 'sabi',
      chords: 'Em F#m G A Bm G Em A',
      melody: [
        'b5 - - - e6 - g6 -', 'f#6 - e6 - c#6 - a5 -', 'b5 - d6 - g6 - f#6 e6', 'e6 - - - - - . .',
        'd6 - - - f#6 - b6 -', 'a6 - g6 - f#6 - d6 -', 'e6 - f#6 - g6 - b6 -', 'a6 - - - - - . .',
      ],
    },
    {
      tag: 'end',
      chords: 'G A Bm Bm',
      melody: ['g6 - f#6 - d6 - b5 -', 'c#6 - d6 - e6 - a5 -', 'b5 - - - - - - -', '. . . . . . . .'],
    },
  ],
};
const TITLE_CFG = {
  leadVol: 0.12,
  th_bass: 0, th_brush: 2, th_kick: 2, th_snare: 2, th_banjo: 2, th_strings: 0,
  th_harm: 0, th_train: 2, th_clap: 2, th_octave: 2, th_drive: 2,
  titleBanjo: true, // サビと終わりだけバンジョー
  shaker: true,
  bassPat: [0, -99, -99, -99, 7, -99, -99, -99], bassLen: 7.5,
  arpPat: [0, 2, 3, 4, 5, 4, 3, 2, 0, 2, 3, 4, 6, 5, 4, 2], arpEvery: 1, arpVol: 0.045,
  bassVol: 0.22, padVol: 0.04, banjoVol: 0.05, kickVol: 0, snareVol: 0, brushVol: 0, clapVol: 0,
};

const DEFS = { play: [PLAY, PLAY_CFG], title: [TITLE, TITLE_CFG] };

// ---------------------------------------------------------------------------
// 曲の組み立て（最初に1回だけ）
// ---------------------------------------------------------------------------
function chordTones(c) {
  return { pc: c.pc, third: c.minor ? 3 : 4 };
}

function buildSong(def, cfg) {
  const bars = def.sections.reduce((n, s) => n + s.melody.length, 0);
  const steps = bars * 16;
  const lead = new Uint8Array(steps);
  const leadLen = new Uint8Array(steps);
  const chordPc = new Uint8Array(bars * 2); // 半小節ごと
  const chordThird = new Uint8Array(bars * 2);
  const tag = new Array(bars);
  const secStart = new Uint8Array(bars);
  const secEnd = new Uint8Array(bars);
  const secPos = new Uint8Array(bars); // 区間の中で何小節目か
  let b = 0;
  for (const sec of def.sections) {
    const chords = sec.chords.split(/\s+/);
    if (chords.length !== sec.melody.length) throw new Error('[music] chords/melody mismatch in ' + sec.tag);
    for (let k = 0; k < sec.melody.length; k++, b++) {
      tag[b] = sec.tag;
      secStart[b] = k === 0 ? 1 : 0;
      secPos[b] = k;
      secEnd[b] = k === sec.melody.length - 1 ? 1 : 0;
      const halves = chords[k].split(',');
      for (let h = 0; h < 2; h++) {
        const c = chordTones(parseChord(halves[Math.min(h, halves.length - 1)]));
        chordPc[b * 2 + h] = c.pc;
        chordThird[b * 2 + h] = c.third;
      }
      const toks = sec.melody[k].trim().split(/\s+/);
      if (toks.length !== 8 && toks.length !== 16) throw new Error('[music] bad bar ' + sec.tag + ' ' + k);
      const w = 16 / toks.length;
      let last = -1;
      for (let i = 0; i < toks.length; i++) {
        const st = b * 16 + i * w;
        const tk = toks[i];
        if (tk === '-') {
          if (last >= 0) leadLen[last] += w;
        } else if (tk === '.') {
          last = -1;
        } else {
          lead[st] = parseNote(tk);
          leadLen[st] = w;
          last = st;
        }
      }
    }
  }
  return {
    cfg, bars, steps, sd: 60 / def.bpm / 4, key: def.key, drone: def.drone, style: def.style || '', swing: def.swing || 0,
    lead, leadLen, chordPc, chordThird, tag, secStart, secEnd, secPos,
  };
}

// 調の音階で 3 度下（短調で属和音が長三和音のときは導音を使う：ホ短調の B ならレ#）
function harmBelow(m, key, chordPc, chordThird) {
  const minor = (key[2] - key[0] + 12) % 12 === 3;
  const dominant = minor && chordPc === (key[0] + 7) % 12 && chordThird === 4;
  const lead = (key[0] + 11) % 12;
  const sub = (key[0] + 10) % 12;
  let found = 0;
  for (let k = m - 1; k > m - 6; k--) {
    const pc = k % 12;
    let ok = key.indexOf(pc) >= 0;
    if (dominant) ok = pc === lead ? true : pc === sub ? false : ok;
    if (ok && ++found === 2) return k;
  }
  return m - 4;
}

// ---------------------------------------------------------------------------
// 合成エンジン
// ---------------------------------------------------------------------------
/**
 * @param {BaseAudioContext} ctx
 * @param {{ waves: {pulse25: PeriodicWave, pulse125: PeriodicWave}, noiseBuf: AudioBuffer, rnd: () => number }} res
 */
export function createMusicEngine(ctx, res) {
  const { waves, noiseBuf, rnd } = res;
  const songs = {};

  // 残響の IR（ステレオ 2.2 秒、だんだん暗くなる）
  const irLen = Math.floor(ctx.sampleRate * 2.2);
  const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < irLen; i++) {
      const x = i / irLen;
      const k = 0.35 + 0.6 * (1 - x); // 後ろほど高音が減る
      lp += k * ((rnd() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - x, 3.2) * (i < ctx.sampleRate * 0.012 ? i / (ctx.sampleRate * 0.012) : 1);
    }
  }

  function getSong(name) {
    if (!songs[name] && DEFS[name]) songs[name] = buildSong(DEFS[name][0], DEFS[name][1]);
    return songs[name] || null;
  }

  const MIX = 0.85; // 曲全体（前の BGM と同じくらいの聞こえに合わせた）
  // 楽器チャンネル：[音量, 左右, 残響の送り, ディレイの送り]
  const STRIPS = {
    fiddle: [1, 0.05, 0.32, 0.16],
    harm: [0.8, -0.3, 0.32, 0.1],
    piano: [1, 0.28, 0.26, 0],
    banjo: [1, -0.35, 0.14, 0],
    bass: [1, 0, 0.03, 0],
    pad: [1, 0, 0.55, 0],
    drums: [1, 0, 0.1, 0],
    hat: [1, 0.18, 0.08, 0],
    guitar: [1, 0.25, 0.16, 0],
  };

  // 1 曲ぶんのつなぎを作る。dispose で全部切る
  function makeRig(bus, sd) {
    const nodes = [];
    const keep = (n) => (nodes.push(n), n);
    const revIn = keep(ctx.createGain());
    const conv = keep(ctx.createConvolver());
    conv.buffer = ir;
    const revOut = keep(ctx.createGain());
    revOut.gain.value = 0.9;
    revIn.connect(conv);
    conv.connect(revOut);
    revOut.connect(bus);
    // 付点 8 分のディレイ（フィードバック少し）
    const dIn = keep(ctx.createGain());
    const dl = keep(ctx.createDelay(1));
    dl.delayTime.value = sd * 3;
    const fb = keep(ctx.createGain());
    fb.gain.value = 0.28;
    const dLp = keep(ctx.createBiquadFilter());
    dLp.type = 'lowpass';
    dLp.frequency.value = 2400;
    const dOut = keep(ctx.createGain());
    dOut.gain.value = 0.5;
    dIn.connect(dl);
    dl.connect(dLp);
    dLp.connect(fb);
    fb.connect(dl);
    dLp.connect(dOut);
    dOut.connect(bus);
    dOut.connect(revIn);

    const ch = {};
    for (const name in STRIPS) {
      const [vol, pan, rev, dly] = STRIPS[name];
      const g = keep(ctx.createGain());
      g.gain.value = vol * MIX;
      let out = g;
      if (pan && ctx.createStereoPanner) {
        const p = keep(ctx.createStereoPanner());
        p.pan.value = pan;
        g.connect(p);
        out = p;
      }
      out.connect(bus);
      if (rev) {
        const s = keep(ctx.createGain());
        s.gain.value = rev;
        out.connect(s);
        s.connect(revIn);
      }
      if (dly) {
        const s = keep(ctx.createGain());
        s.gain.value = dly;
        out.connect(s);
        s.connect(dIn);
      }
      ch[name] = g;
    }
    return {
      ch,
      dispose() {
        for (const n of nodes) {
          try { n.disconnect(); } catch (e) { /* 済 */ }
        }
      },
    };
  }

  // ---- 部品 ----
  function done(src, list) {
    src.onended = () => {
      src.onended = null;
      for (const n of list) {
        try { n.disconnect(); } catch (e) { /* 済 */ }
      }
    };
  }

  function osc(type, f, t) {
    const o = ctx.createOscillator();
    if (type === 'pulse25') o.setPeriodicWave(waves.pulse25);
    else if (type === 'pulse125') o.setPeriodicWave(waves.pulse125);
    else o.type = type;
    o.frequency.setValueAtTime(f, t);
    return o;
  }

  // フィドル：ノコギリ波 2 本（少しずらす）＋ 遅れてかかるビブラート ＋ 音頭の小さなしゃくり
  function fiddle(dest, t, m, dur, vol) {
    const f = FREQ[m];
    const o1 = osc('sawtooth', f * 0.985, t);
    const o2 = osc('sawtooth', f * 0.985, t);
    o1.frequency.exponentialRampToValueAtTime(f, t + 0.035);
    o2.frequency.exponentialRampToValueAtTime(f * 1.004, t + 0.035);
    const lfo = osc('sine', 5.6, t);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t);
    if (dur > 0.22) {
      lg.gain.setValueAtTime(0, t + 0.14);
      lg.gain.linearRampToValueAtTime(f * 0.007, t + Math.min(dur, 0.45));
    }
    lfo.connect(lg);
    lg.connect(o1.frequency);
    lg.connect(o2.frequency);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, t);
    lp.frequency.linearRampToValueAtTime(3400, t + 0.06);
    lp.Q.value = 0.8;
    const g = ctx.createGain();
    const gg = g.gain;
    const rel = Math.min(0.08, dur * 0.3);
    gg.setValueAtTime(0, t);
    gg.linearRampToValueAtTime(vol, t + 0.022);
    gg.linearRampToValueAtTime(vol * 0.82, t + 0.12);
    gg.setValueAtTime(vol * 0.82, t + Math.max(0.12, dur - rel));
    gg.linearRampToValueAtTime(0, t + dur + 0.02);
    o1.connect(lp);
    o2.connect(lp);
    lp.connect(g);
    g.connect(dest);
    const end = t + dur + 0.05;
    o1.start(t); o2.start(t); lfo.start(t);
    o1.stop(end); o2.stop(end); lfo.stop(end);
    done(o1, [o1, o2, lfo, lg, lp, g]);
  }

  // ピアノ風：三角波 ＋ 2 倍音のサイン、すぐ減衰
  function piano(dest, t, m, vol) {
    const f = FREQ[m];
    const o1 = osc('triangle', f, t);
    const o2 = osc('sine', f * 2.001, t);
    const g = ctx.createGain();
    const g2 = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    g2.gain.value = 0.35;
    o1.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(dest);
    o1.start(t); o2.start(t);
    o1.stop(t + 0.92); o2.stop(t + 0.92);
    done(o1, [o1, o2, g, g2]);
  }

  // バンジョー：細いパルス波を一瞬で閉じるフィルタ ＋ 爪の当たる音
  function banjo(dest, t, m, vol) {
    const f = FREQ[m];
    const o = osc('pulse25', f, t);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 3;
    lp.frequency.setValueAtTime(Math.min(9000, f * 8), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(400, f * 1.5), t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(lp);
    lp.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.34);
    done(o, [o, lp, g]);
  }

  // ベース：矩形波をフィルタで丸めて ＋ 三角波の下支え
  function bass(dest, t, m, dur, vol) {
    const f = FREQ[m];
    const o1 = osc('square', f, t);
    const o2 = osc('triangle', f, t);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(1300, t);
    lp.frequency.exponentialRampToValueAtTime(420, t + 0.12);
    const g1 = ctx.createGain();
    g1.gain.value = 0.35;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.linearRampToValueAtTime(vol * 0.75, t + 0.08);
    g.gain.setValueAtTime(vol * 0.75, t + Math.max(0.08, dur - 0.03));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o1.connect(g1);
    g1.connect(lp);
    o2.connect(lp);
    lp.connect(g);
    g.connect(dest);
    o1.start(t); o2.start(t);
    o1.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
    done(o1, [o1, o2, lp, g1, g]);
  }

  // ストリングス：ノコギリ波 2 本ずつを暗めのフィルタに通し、ゆっくり立ち上げる
  function strings(dest, t, notes, dur, vol) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1700;
    lp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.35, dur * 0.4));
    g.gain.setValueAtTime(vol, t + dur - 0.12);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.15);
    lp.connect(g);
    g.connect(dest);
    const list = [lp, g];
    let first = null;
    for (const m of notes) {
      for (const det of [-7, 7]) {
        const o = osc('sawtooth', FREQ[m], t);
        o.detune.value = det;
        o.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.2);
        list.push(o);
        if (!first) first = o;
      }
    }
    done(first, list);
  }

  function noise(dest, t, dur, vol, ftype, f0, f1, q, att) {
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = ftype;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (att || 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, rnd() * 1.5);
    s.stop(t + dur + 0.02);
    done(s, [s, f, g]);
  }

  function kick(dest, t, vol) {
    const o = osc('sine', 150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.22);
    done(o, [o, g]);
    noise(dest, t, 0.015, vol * 0.25, 'lowpass', 3000, 3000, 0.7); // ビーターの当たり
  }
  function snare(dest, t, vol) {
    noise(dest, t, 0.16, vol, 'bandpass', 2600, 1800, 0.7);
    const o = osc('triangle', 210, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * 0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.1);
    done(o, [o, g]);
  }
  function brush(dest, t, vol) {
    noise(dest, t, 0.06, vol, 'bandpass', 5200, 4200, 0.9, 0.01);
  }
  function clap(dest, t, vol) {
    for (let i = 0; i < 3; i++) noise(dest, t + i * 0.011, 0.02, vol * 0.7, 'bandpass', 1500, 1400, 1.2);
    noise(dest, t + 0.033, 0.14, vol, 'bandpass', 1500, 1200, 1);
  }
  function crash(dest, t, vol) {
    noise(dest, t, 1.4, vol, 'highpass', 5000, 7000, 0.5, 0.003);
  }

  // アコギ：はじいた弦（ノコギリ波を素早く閉じるフィルタ）を少しずつずらして鳴らす
  function guitar(dest, t, notes, vol, up) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(up ? 2600 : 3200, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + 0.35);
    const g = ctx.createGain();
    g.gain.value = vol;
    lp.connect(g);
    g.connect(dest);
    const list = [lp, g];
    const n = notes.length;
    let last = null;
    for (let i = 0; i < n; i++) {
      const m = notes[up ? n - 1 - i : i];
      const tt = t + i * 0.012;
      const o = osc('sawtooth', FREQ[m], tt);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0, tt);
      og.gain.linearRampToValueAtTime(1, tt + 0.003);
      og.gain.exponentialRampToValueAtTime(0.0001, tt + (up ? 0.35 : 0.6));
      o.connect(og);
      og.connect(lp);
      o.start(tt);
      o.stop(tt + 0.62);
      list.push(o, og);
      last = o;
    }
    done(last, list);
  }

  // ウッドベース：三角波とサインのはじく音、すぐ減衰
  function woodBass(dest, t, m, vol) {
    const f = FREQ[m];
    const o1 = osc('triangle', f, t);
    const o2 = osc('sine', f * 2, t);
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o1.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(dest);
    o1.start(t); o2.start(t);
    o1.stop(t + 0.57); o2.stop(t + 0.57);
    done(o1, [o1, o2, g2, g]);
  }

  // ---- プレイ曲（カントリー）の 1 ステップ ----
  function playCountry(S, rig, step, t, inten) {
    const c = S.cfg;
    const ch = rig.ch;
    const bar = step >> 4;
    const s = step & 15;
    const tag = S.tag[bar];
    const half = bar * 2 + (s >> 3);
    const cpc = S.chordPc[half];
    const third = S.chordThird[half];
    const isSabi = tag === 'sabi';
    const isBreak = tag === 'break';
    const banjoSolo = isBreak && S.secPos[bar] >= 4;
    const lastBar = S.secEnd[bar];

    // ドラム（汽車リズム：キック 1・3 拍、スネア 2・4 拍、ブラシの 8 分。16 分は高い intensity で）
    if (inten >= c.th_kick) {
      const drive = inten >= c.th_drive && isSabi;
      if (drive ? (s & 3) === 0 : s === 0 || s === 8 || (s === 10 && (bar & 1) === 1)) kick(ch.drums, t, c.kickVol);
    }
    if (inten >= c.th_snare) {
      if (lastBar && s >= 8 && (tag === 'b' || tag === 'intro')) snare(ch.drums, t, c.snareVol * (0.45 + 0.07 * (s - 8))); // ロール
      else if (s === 4 || s === 12) snare(ch.drums, t, c.snareVol);
    }
    if (inten >= c.th_brush) {
      if ((s & 1) === 0) brush(ch.hat, t, c.brushVol * ((s & 3) === 2 ? 1 : 0.65));
      else if (inten >= c.th_train) brush(ch.hat, t, c.brushVol * 0.45);
    }
    if (inten >= c.th_clap && (s === 4 || s === 12) && (isSabi || isBreak)) clap(ch.drums, t, c.clapVol);
    if (S.secStart[bar] && s === 0 && inten >= c.th_kick && isSabi) crash(ch.hat, t, 0.05);

    // ピアノの分散和音（8 分。間奏ではバンジョーに譲る）
    const root = 57 + ((cpc - 9 + 12) % 12); // A3〜G#4
    if (inten >= c.th_piano && !isBreak && (s & 1) === 0) {
      const tones = [root, root + third, root + 7, root + 12, root + 12 + third, root + 19];
      const pat = [0, 2, 3, 4, 5, 4, 3, 2];
      piano(ch.piano, t, tones[pat[s >> 1]], c.arpVol * (s % 8 === 0 ? 1 : 0.75));
    }

    // ストリングス（半小節で和音が変わるときは張り替え）
    if (inten >= c.th_strings && !banjoSolo && (s === 0 || (s === 8 && S.chordPc[half] !== S.chordPc[half - 1]))) {
      const len = s === 0 && S.chordPc[bar * 2] === S.chordPc[bar * 2 + 1] ? 16 : 8;
      const pr = 60 + cpc;
      const r = pr > 66 ? pr - 12 : pr;
      strings(ch.pad, t, [r, r + third, r + 7], S.sd * len, c.padVol * (isSabi ? 1.3 : 1));
    }

    if (s & 1) return; // ここから下は 8 分ごと

    // アコギとウッドベースの「ブン・チャッ」
    const gRoot = 43 + ((cpc - 7 + 12) % 12); // G2〜F#3
    if (s === 4 || s === 12) {
      guitar(ch.guitar, t, [gRoot, gRoot + 7, gRoot + 12, gRoot + 12 + third, gRoot + 19], c.guitarVol, false);
    } else if (inten >= c.th_upstrum && (s === 6 || s === 14)) {
      guitar(ch.guitar, t, [gRoot + 12, gRoot + 12 + third, gRoot + 19], c.guitarVol * 0.6, true);
    }
    if (inten >= c.th_bass) {
      const bRoot = 31 + ((cpc - 7 + 12) % 12); // G1〜F#2
      const walk = inten >= c.th_walk;
      const nextPc = S.chordPc[(half + 1) % (S.bars * 2)];
      let bm = -1;
      if (s === 0) bm = bRoot;
      else if (s === 8) bm = bRoot + 7;
      else if (walk && s === 4) bm = bRoot + third;
      else if (walk && s === 12) bm = nextPc !== cpc ? 31 + ((nextPc - 7 + 12) % 12) - 1 : bRoot + 10; // 次の根音へ半音で寄る
      if (bm >= 0) woodBass(ch.bass, t, bm < 28 ? bm + 12 : bm, c.bassVol);
    }

    // バンジョー：8 分のロール（間奏の後半はソロ）
    if (inten >= c.th_banjo || banjoSolo) {
      const br = 55 + ((cpc - 7 + 12) % 12); // G3〜F#4
      const roll = banjoSolo
        ? [br + 12, br + 7, S.drone, br + 12 + third, br + 7, S.drone, br + 12, br + 19]
        : [br, br + third + 12, S.drone, br + 7, br + 12, S.drone, br + third + 12, S.drone];
      banjo(ch.banjo, t, roll[s >> 1], c.banjoVol * (banjoSolo ? 1.6 : 1) * (s % 8 === 0 ? 1.15 : 1));
      if (banjoSolo) banjo(ch.banjo, t + S.sd, roll[((s >> 1) + 3) & 7], c.banjoVol * 1.1); // ソロは 16 分で細かく
    }
  }

  // 主旋律（すべてフィドル）
  function countryLead(S, rig, step, t, inten) {
    const m = S.lead[step];
    if (!m) return;
    const c = S.cfg;
    const ch = rig.ch;
    const s = step & 15;
    const bar = step >> 4;
    const tag = S.tag[bar];
    const dur = Math.max(0.07, S.leadLen[step] * S.sd * 0.93);
    fiddle(ch.fiddle, t, m, dur, c.leadVol);
    if (tag === 'sabi' && inten >= c.th_harm) {
      fiddle(ch.harm, t, harmBelow(m, S.key, S.chordPc[bar * 2 + (s >> 3)], S.chordThird[bar * 2 + (s >> 3)]), dur, c.leadVol * 0.5);
    }
    if ((tag === 'sabi' || tag === 'intro') && inten >= c.th_octave) fiddle(ch.harm, t, m - 12, dur, c.leadVol * 0.45);
  }

  // ---- 1 ステップ（16 分音符）ぶんを鳴らす ----
  function playStep(S, rig, step, t, inten) {
    if (S.style === 'country') {
      countryLead(S, rig, step, t, inten);
      playCountry(S, rig, step, t, inten);
      return;
    }
    const c = S.cfg;
    const ch = rig.ch;
    const bar = step >> 4;
    const s = step & 15;
    const sd = S.sd;
    const tag = S.tag[bar];
    const half = bar * 2 + (s >> 3);
    const cpc = S.chordPc[half];
    const third = S.chordThird[half];
    const isBreak = tag === 'break';
    const isSabi = tag === 'sabi';

    // 主旋律（フィドル）
    const m = S.lead[step];
    if (m) {
      const dur = Math.max(0.06, S.leadLen[step] * sd * 0.95);
      fiddle(ch.fiddle, t, m, dur, c.leadVol);
      if (isSabi && inten >= c.th_harm) fiddle(ch.harm, t, harmBelow(m, S.key, cpc, third), dur, c.leadVol * 0.55);
      if ((isSabi || tag === 'intro') && inten >= c.th_octave) fiddle(ch.harm, t, m - 12, dur, c.leadVol * 0.45);
    }

    // 和音の音（A3〜G#4 から上へ）
    const root = 57 + ((cpc - 9 + 12) % 12);
    const tones = [root, root + third, root + 7, root + 12, root + 12 + third, root + 19, root + 24];

    // ピアノの分散和音（間奏ではバンジョーに譲る）
    if (!isBreak && s % c.arpEvery === 0) {
      const i = c.arpPat[s];
      const v = c.arpVol * (s % 4 === 0 ? 1 : 0.72);
      piano(ch.piano, t, tones[i], v);
    }

    // ベース
    if (inten >= c.th_bass && (s & 1) === 0) {
      const off = c.bassPat[s >> 1];
      if (off !== -99) {
        let bm = 33 + ((cpc - 9 + 12) % 12) + off;
        if (bm > 57) bm -= 12;
        bass(ch.bass, t, bm, sd * c.bassLen, c.bassVol);
      }
    }

    // ストリングス（半小節ごとに和音が変わるときはそこで張り替え）
    if (inten >= c.th_strings && (s === 0 || (s === 8 && S.chordPc[half] !== S.chordPc[half - 1]))) {
      const len = s === 0 && S.chordPc[bar * 2] === S.chordPc[bar * 2 + 1] ? 16 : 8;
      const pr = 60 + cpc;
      const r = pr > 66 ? pr - 12 : pr;
      const v = c.padVol * (isBreak ? 0.6 : isSabi ? 1.25 : 1);
      strings(ch.pad, t, [r, r + third, r + 7], sd * len, v);
    }

    // バンジョーのフォワードロール
    const banjoOn = c.titleBanjo ? tag === 'sabi' || tag === 'end' : inten >= c.th_banjo || isBreak;
    if (banjoOn && (!c.titleBanjo || (s & 1) === 0)) {
      const roll = [root + 7, root + 12, S.drone, root + 7, root + 12, S.drone, root + 12 + third, S.drone];
      const v = c.banjoVol * (isBreak ? 1.5 : 1) * ((s & 7) === 0 ? 1.15 : 1);
      banjo(ch.banjo, t, roll[c.titleBanjo ? (s >> 1) & 7 : s & 7], v);
    }

    // ドラム
    if (c.kickVol > 0) {
      const lastBar = S.secEnd[bar];
      if (inten >= c.th_kick) {
        const drive = inten >= c.th_drive && isSabi;
        if (drive ? (s & 3) === 0 : s === 0 || s === 8 || (s === 10 && (bar & 1) === 1)) kick(ch.drums, t, c.kickVol);
      }
      if (inten >= c.th_snare) {
        if (lastBar && s >= 8 && (tag === 'b' || tag === 'break')) {
          snare(ch.drums, t, c.snareVol * (0.45 + 0.07 * (s - 8))); // サビ前のロール
        } else if (s === 4 || s === 12) {
          snare(ch.drums, t, c.snareVol);
        } else if (lastBar && s === 14) {
          snare(ch.drums, t, c.snareVol * 0.8);
        }
      }
      if (inten >= c.th_brush) {
        // 汽車リズム：16 分のブラシ、2・4 拍で強く
        const strong = s === 4 || s === 12;
        if ((s & 1) === 0) brush(ch.hat, t, c.brushVol * (strong ? 1.3 : (s & 3) === 2 ? 1 : 0.7));
        else if (inten >= c.th_train) brush(ch.hat, t, c.brushVol * 0.5);
      }
      if (inten >= c.th_clap && (s === 4 || s === 12) && (isSabi || isBreak)) clap(ch.drums, t, c.clapVol);
      if (S.secStart[bar] && s === 0 && inten >= c.th_kick && (isSabi || tag === 'intro')) crash(ch.hat, t, 0.06);
    }
    if (c.shaker && (s === 4 || s === 12)) noise(ch.hat, t, 0.08, 0.025, 'highpass', 6500, 6500, 0.7, 0.012);
  }

  return { getSong, makeRig, playStep };
}
