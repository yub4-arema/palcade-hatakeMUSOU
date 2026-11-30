// 起動・画面の切り替え・ゲームループ・Palcade SDK
import * as C from './config.js';
import { MESSAGES } from './i18n.js';
import { createSprites } from './sprites.js';
import { stat } from './stats.js';
import { createRenderer } from './render.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { createInput } from './input.js';
import {
  createGame,
  updateGame,
  placeStructure,
  removeFacing,
  selectBuild,
  selectBuildIndex,
  levelUpOptions,
  applyOption,
  createStructure,
  debugAdvance,
  debugXp,
  endGame,
} from './game.js';

// ① SDK を最初に。タイトル画面を出してから ready() を呼ぶ
const palcade = await Palcade.init({ startScreen: true });
const { save, scores } = palcade.gameservice;
const analytics = palcade.world.analytics;
analytics.logOnboardingFunnelStep(1, 'Loaded');

// ② セーブ（言語・自己ベスト）と辞書
const prefs = (await save.get('prefs')) || {};
const rankBestSaved = (await save.get('rankBest')) || null;
let rankBest = rankBestSaved && typeof rankBestSaved.time === 'number' ? rankBestSaved.time : null;
// 自己ベスト：難易度ごと（ふつうは従来の 'best' キーのまま）
const BEST_KEY = { easy: 'bestEasy', normal: 'best', hard: 'bestHard' };
const bests = {};
for (const d of C.DIFFICULTIES) {
  const v = await save.get(BEST_KEY[d]);
  bests[d] = v && typeof v.time === 'number' ? v.time : null;
}
let diff = C.DIFFICULTIES.includes(prefs.difficulty) ? prefs.difficulty : 'normal';
let best = bests[diff]; // いま選んでいる難易度（ふつうのモード）の自己ベスト
const text = await palcade.i18n.create({ messages: MESSAGES, ...(prefs.locale ? { locale: prefs.locale } : {}) });
document.documentElement.lang = text.locale;
text.onChange((l) => {
  document.documentElement.lang = l;
});

const debugOn = palcade.preview === true && new URLSearchParams(location.search).get('debug') === '1';
const debugSpeed = debugOn ? Math.max(1, Math.min(8, Number(new URLSearchParams(location.search).get('speed')) || 1)) : 1;

// ---- 画面・部品 ----
const canvas = document.getElementById('game');
const sprites = createSprites();
const renderer = createRenderer(canvas, sprites);
const audio = createAudio();

let state = 'loading'; // loading | title | play | levelup | pause | result
let pauseReturn = 'play';
let game = null;
let options = null;
let starting = false;
let mode = 'normal'; // normal | ranking
let playStartedAt = 0;
const funnel = { moved: false, placed: false, levelup: false, result: false };

const handlers = {
  onDifficulty: (d) => {
    diff = d;
    best = bests[d];
    prefs.difficulty = d;
    save.set('prefs', prefs);
    ui.setDifficulty(d, best);
  },
  onStart: () => startPlay('normal'),
  onStartRanking: () => startPlay('ranking'),
  onRetry: () => startPlay(mode),
  onShowBoard: () => showBoard(),
  onCloseBoard: () => ui.hideBoard(),
  onTitle: () => toTitle(),
  onResume: () => resume(),
  onPause: () => pause(),
  onGiveUp: () => {
    if (game && (state === 'pause')) {
      const ret = pauseReturn;
      pauseReturn = 'play';
      ui.hidePause();
      state = ret === 'levelup' ? 'play' : ret;
      endGame(game, 'giveup', true);
      processEvents();
    }
  },
  onPick: (id) => pickOption(id),
  onSelect: (d) => {
    if (state !== 'play') return;
    selectBuild(game, d);
    audio.sfx('ui_move');
  },
  onPlace: () => {
    if (state === 'play') placeStructure(game);
  },
  onRemove: () => {
    updateAim();
    if (state === 'play') removeFacing(game);
  },
  onTap: (cx, cy) => selectAimAt(cx, cy),
  onMute: () => {
    const m = audio.toggleMute();
    ui.setMuted(m);
  },
  onLocale: (l) => {
    text.setLocale(l);
    prefs.locale = l;
    save.set('prefs', prefs);
  },
};
const ui = createUI({ text, sprites, handlers, root: document.getElementById('ui') });

const input = createInput({
  target: canvas,
  handlers: {
    onMute: handlers.onMute,
    onPauseKey: () => {
      if (state === 'play' || state === 'levelup') pause();
      else if (state === 'pause') resume();
    },
    onPlaceDown: () => {
      updateAim();
      if (state === 'play') placeStructure(game);
    },
    onSelect: handlers.onSelect,
    onSelectIndex: (i) => {
      if (state === 'play') selectBuildIndex(game, i);
    },
    onRemove: handlers.onRemove,
    onTap: (cx, cy) => selectAimAt(cx, cy),
  },
});
let aimMode = 'mouse';
// タップした場所はワールドに固定（農家が離れたら範囲の縁に寄せる）
function selectAimAt(cx, cy) {
  if (state !== 'play') return;
  aimMode = 'tap';
  renderer.screenToWorld(cx, cy, game.aim);
  game.aim.on = true;
}
function updateAim() {
  if (!game) return;
  if (input.mouse.moved) {
    input.mouse.moved = false;
    aimMode = 'mouse';
  }
  if (input.mouse.on && aimMode === 'mouse') {
    // カーソルは画面に固定 → カメラが動いてもカーソルの下のマスを狙う
    renderer.screenToWorld(input.mouse.x, input.mouse.y, game.aim);
    game.aim.on = true;
  }
}

function blurFocus() {
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}

// ---- 状態の切り替え ----
function toTitle() {
  state = 'title';
  game = null;
  input.enabled = false;
  ui.hideResult();
  ui.hidePlay();
  ui.showTitle(best, diff);
  audio.music('title');
  blurFocus();
}

async function startPlay(m = 'normal') {
  if (starting) return;
  starting = true;
  try {
    audio.unlock();
    await palcade.gameservice.start();
    ui.hideResult();
    ui.hideBoard();
    mode = m === 'ranking' ? 'ranking' : 'normal';
    const seed = debugOn ? 12345 : mode === 'ranking' ? C.RANKING_SEED : (Math.random() * 4294967296) >>> 0;
    game = createGame({ debug: debugOn, seed, difficulty: mode === 'ranking' ? 'normal' : diff });
    playStartedAt = performance.now();
    game.onSfx = (n, o) => audio.sfx(n, o);
    funnel.moved = funnel.placed = funnel.levelup = false;
    if (debugOn) {
      const t0 = Number(new URLSearchParams(location.search).get('t')) || 0;
      if (t0) debugAdvance(game, t0);
      window.hatake = { game, C };
    }
    options = null;
    pauseReturn = 'play';
    state = 'play';
    input.clear();
    input.enabled = true;
    ui.showPlay();
    audio.music('play');
    audio.setPaused(false);
    analytics.logOnboardingFunnelStep(2, 'Started');
    hintStage = 0;
    hintT = 0;
    blurFocus();
  } finally {
    starting = false;
  }
}

function pause() {
  if (state !== 'play' && state !== 'levelup') return;
  pauseReturn = state;
  state = 'pause';
  input.enabled = false;
  input.clear();
  if (pauseReturn === 'levelup') ui.hideLevelUp();
  ui.showPause();
  audio.setPaused(true);
  audio.sfx('pause');
  blurFocus();
}

function resume() {
  if (state !== 'pause') return;
  ui.hidePause();
  audio.setPaused(false);
  audio.sfx('resume');
  if (pauseReturn === 'levelup' && options) {
    state = 'levelup';
    ui.showLevelUp(options);
  } else {
    state = 'play';
    input.clear();
    input.enabled = true;
  }
  pauseReturn = 'play';
  last = performance.now();
  blurFocus();
}

function openLevelUp() {
  options = levelUpOptions(game);
  if (options.length === 0) {
    // 全部そろった：ごほうびに回復
    game.pendingLevelUps = 0;
    game.healFarmer(game.farmer.maxHp * 0.3);
    game.healField(game.fieldMaxHp * 0.3);
    return;
  }
  state = 'levelup';
  input.enabled = false;
  input.clear();
  audio.sfx('levelup');
  ui.showLevelUp(options);
  if (!funnel.levelup) {
    funnel.levelup = true;
    analytics.logOnboardingFunnelStep(5, 'First level up');
  }
  blurFocus();
}

function pickOption(id) {
  if (state !== 'levelup' || !options) return;
  const opt = options.find((o) => o.id === id);
  if (!opt) return;
  applyOption(game, opt);
  game.pendingLevelUps = Math.max(0, game.pendingLevelUps - 1);
  options = null;
  ui.hideLevelUp();
  if (game.pendingLevelUps > 0) openLevelUp();
  else {
    state = 'play';
    input.clear();
    input.enabled = true;
  }
  last = performance.now();
  blurFocus();
}

// 全員分の記録（多い順）。同点は同じ順位（1,2,2,4…）
async function loadAllRows() {
  let lastErr = null;
  for (const n of C.RANKING_FETCH) {
    try {
      const list = await scores.top(n);
      const arr = Array.isArray(list) ? list : [];
      let rank = 0;
      let prev = null;
      const rows = arr.map((r, i) => {
        const time = Number(r.best) || 0;
        if (time !== prev) {
          rank = i + 1;
          prev = time;
        }
        return { rank, name: String(r.name ?? ''), time, me: r.userId === palcade.player.id };
      });
      return { rows, full: arr.length < n }; // full: 全員分を読めた
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function showBoard() {
  ui.showBoard({ status: 'loading', rows: [] });
  try {
    const { rows } = await loadAllRows();
    ui.showBoard({ status: 'ok', rows: rows.slice(0, C.RANKING_TOP) });
  } catch (err) {
    console.warn('ranking load failed', err);
    ui.showBoard({ status: 'error', rows: [] });
  }
}

async function submitRank(time) {
  try {
    await scores.submit(time);
    const { rows } = await loadAllRows();
    const mine = rows.find((r) => r.me);
    // 自分の記録が読んだ範囲に無いとき（読める上限より下）は、その人数より下とだけ言う
    ui.setResultRank(mine ? { status: 'ok', rank: mine.rank } : { status: 'beyond', rank: rows.length });
  } catch (err) {
    console.warn('ranking submit failed', err);
    ui.setResultRank({ status: 'error', rank: 0 });
  }
}

async function finishGame() {
  state = 'result';
  input.enabled = false;
  input.clear();
  ui.hidePlay();
  const time = Math.floor(game.t);
  let isBest = false;
  let shownBest = best;
  const ranking = mode === 'ranking';
  const wall = (performance.now() - playStartedAt) / 1000;
  // 簡易チェック：現実の経過時間より長い記録や、常識外れの長さは送らない
  const plausible = time <= wall + 5 && time <= C.RANKING_MAX_SEC;
  if (!debugOn) {
    if (ranking) {
      if (plausible && (rankBest === null || time > rankBest)) {
        isBest = rankBest !== null || time > 0;
        rankBest = time;
        save.set('rankBest', { time });
      }
      shownBest = rankBest;
    } else if (best === null || time > best) {
      isBest = best !== null || time > 0;
      best = time;
      shownBest = best;
      bests[diff] = time;
      save.set(BEST_KEY[diff], { time });
    }
  }
  audio.music(null);
  audio.jingle('result');
  const rank = ranking && !debugOn ? { status: plausible ? 'loading' : 'skipped', rank: 0 } : null;
  ui.showResult({ time, kills: game.stats.kills, level: game.level, built: game.stats.built, best: shownBest, isBest, gaveUp: game.gaveUp, rank });
  if (ranking && !debugOn && plausible) submitRank(time);
  if (!funnel.result) {
    funnel.result = true;
    analytics.logOnboardingFunnelStep(6, 'First result');
  }
  blurFocus();
  await palcade.gameservice.finish();
}

function processEvents() {
  const ev = game.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    switch (e.type) {
      case 'wave':
        ui.banner('banner.wave', {});
        audio.sfx('wave_warn');
        break;
      case 'boss':
        ui.banner('banner.boss', {});
        audio.sfx('boss_warn');
        break;
      case 'newEnemy':
        ui.banner('banner.new_enemy', { name: text.t('enemy.' + e.enemy + '.name') });
        break;
      case 'enclosed':
        ui.banner('banner.field_enclosed', {});
        break;
      case 'evolve':
        ui.banner('banner.evolve', { name: text.t(`evo.${e.group}.${e.key}.name`) });
        ui.flash('evolve');
        break;
      case 'hurt':
        ui.flash('hurt');
        break;
      case 'placed':
        if (!funnel.placed) {
          funnel.placed = true;
          analytics.logOnboardingFunnelStep(4, 'First placed');
        }
        break;
      case 'gameover':
        audio.sfx('gameover');
        break;
      default:
        break;
    }
  }
  ev.length = 0;
  if (game.over && state !== 'result') finishGame();
}

// ---- ふきだし（操作の説明） ----
let hintStage = 0;
let hintT = 0;
function updateHints(dt) {
  hintT += dt;
  if (hintStage === 0) {
    ui.hint('hint.move');
    hintStage = 1;
    hintT = 0;
  } else if (hintStage === 1 && funnel.moved) {
    ui.hint('hint.place');
    hintStage = 2;
    hintT = 0;
  } else if (hintStage === 2 && funnel.placed) {
    ui.hint(null);
    hintStage = 3;
    hintT = 0;
  } else if (hintStage === 3 && game.gems.length > 0 && game.stats.picked === 0 && hintT > 1) {
    ui.hint('hint.pickup');
    hintStage = 4;
    hintT = 0;
  } else if (hintStage === 4 && (game.stats.picked > 0 || hintT > 8)) {
    ui.hint(null);
    hintStage = 5;
  } else if (hintStage === 5 && funnel.levelup) {
    ui.hint('hint.levelup');
    hintStage = 6;
    hintT = 0;
  } else if (hintStage === 6 && hintT > 6) {
    ui.hint(null);
    hintStage = 7;
  }
}

// ---- ループ ----
let last = performance.now();
const mv = { x: 0, y: 0 };
let hudT = 0;
let fpsAcc = 0;
let fpsN = 0;
let fpsShow = 0;
let debugEl = null;
if (debugOn) {
  debugEl = document.createElement('div');
  debugEl.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99;font:12px monospace;color:#fff;background:#000a;padding:2px 4px;pointer-events:none';
  document.body.appendChild(debugEl);
  window.addEventListener('keydown', (e) => {
    if (!game) return;
    if (e.key === '[') debugAdvance(game, 60);
    else if (e.key === ']') debugAdvance(game, 300);
    else if (e.key === 'g') debugXp(game, 50);
  });
  // 確認用（?debug=1 のときだけ）：コンソールから game や levelUpOptions を触れる
  window.__hatake = { game: () => game, levelUpOptions, applyOption, stat, createStructure, debugAdvance };
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 1 / 20) dt = 1 / 20;
  if (dt < 0) dt = 0;
  const sec = now / 1000;

  if (state === 'play') {
    input.move(mv, ui.touch);
    updateAim();
    if (!funnel.moved && (mv.x !== 0 || mv.y !== 0)) {
      funnel.moved = true;
      analytics.logOnboardingFunnelStep(3, 'Moved');
    }
    for (let k = 0; k < debugSpeed && !game.over; k++) updateGame(game, dt, mv);
    audio.setIntensity(Math.min(1, game.t / 900));
    if (game.pendingLevelUps > 0 && !game.over) {
      processEvents();
      if (state === 'play') openLevelUp();
    } else processEvents();
    if (state === 'play') updateHints(dt);
    hudT += dt;
  }
  if (game && state !== 'title' && state !== 'loading') {
    // 時間が止まる画面（ポーズ・強化選択・結果）では画面揺れを止める
    if (state !== 'play' && game.cam) game.cam.shake = 0;
    ui.updateHud(game);
    renderer.draw(game, sec);
  } else {
    renderer.draw(null, sec);
  }
  if (debugEl) {
    fpsAcc += dt;
    fpsN++;
    if (fpsAcc > 0.5) {
      fpsShow = Math.round(fpsN / fpsAcc);
      fpsAcc = 0;
      fpsN = 0;
    }
    debugEl.textContent = game
      ? `fps ${fpsShow} enemies ${game.enemies.length} structs ${game.structures.length} gems ${game.gems.length} t ${game.t.toFixed(0)} lv ${game.level} state ${state}`
      : `fps ${fpsShow}`;
  }
}

// 一時停止：ウィンドウを離れたとき
window.addEventListener('blur', () => {
  if (state === 'play' || state === 'levelup') pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (state === 'play' || state === 'levelup')) pause();
});
window.addEventListener('resize', () => renderer.resize());

// ---- 起動 ----
renderer.resize();
state = 'title';
ui.showTitle(best, diff);
ui.setLoading(0);
requestAnimationFrame(frame);

// ④ フォントと画像（進み具合を表示）
const fontP = document.fonts ? document.fonts.load('12px DotGothic16', 'ハタケ無双Farm') : Promise.resolve();
await Promise.all([
  fontP,
  sprites.load((f) => ui.setLoading(f)),
]);
renderer.rebake();
ui.setLoading(1);
ui.setReady();
// ⑤ 準備ができた
await palcade.ready();
audio.music('title');
// BGM はユーザー操作のあとで鳴る
window.addEventListener('pointerdown', () => audio.unlock(), { once: false });
window.addEventListener('keydown', () => audio.unlock(), { once: false });
