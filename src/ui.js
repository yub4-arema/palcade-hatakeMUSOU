// DOM の画面（タイトル・HUD・3択・一時停止・結果）とタッチ操作。
// DOM は createUI で一度だけ作り、あとは textContent・クラス・幅だけを更新する。
// updateHud は毎フレーム呼ばれるので、前回の値と比べて変わったときだけ DOM を触る。
import { BUILD_ORDER, WEAPON_ORDER, TABLE_LEVELS, EVO_LEVEL, buildCostAt } from './config.js';

const WEAPON_KEYS = WEAPON_ORDER;
const TOUCH_HINTS = new Set(['hint.move', 'hint.place']); // タッチ用の言い回しがあるヒント（キー + '.touch'）
const BANNER_SLOTS = 3;
const BANNER_MS = 3400;
const PICK_DELAY = 340; // 選んだ演出を見せてから main へ渡すまで（ms）
const ARM_DELAY = 260; // 画面が出た直後の誤タップ避け（ms）
const RESULT_ARM = 650;
const STICK_DEAD = 0.12;

function el(tag, cls, parent, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
}

function restartAnim(e, cls) {
  e.classList.remove(cls);
  void e.offsetWidth; // 再生し直すためのリフロー（イベント時だけ）
  e.classList.add(cls);
}

export function createUI({ text, sprites, handlers, root }) {
  const h = handlers || {};
  const touch = { x: 0, y: 0 };
  const binds = []; // 言語が変わったときに全部呼び直す（文字の再描画）
  function bind(fn) {
    binds.push(fn);
    fn();
  }
  function bindText(e, key, params) {
    bind(() => {
      const s = text.t(key, params);
      if (e.textContent !== s) e.textContent = s;
    });
  }
  function bindAttr(e, attr, key, params) {
    bind(() => e.setAttribute(attr, text.t(key, params)));
  }
  function sfx(name) {
    if (h.onSfx) h.onSfx(name);
  }

  function paintIcon(canvas, group, key) {
    const src = sprites.icon(group, key);
    if (canvas.width !== src.width) {
      canvas.width = src.width;
      canvas.height = src.height;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(src, 0, 0);
  }
  function iconEl(parent, cls, group, key) {
    const c = el('canvas', 'ico ' + cls, parent);
    c.width = 16;
    c.height = 16;
    c.setAttribute('aria-hidden', 'true');
    paintIcon(c, group, key);
    return c;
  }

  /** フォーカスを持たないボタン（プレイ中。スペースや矢印で押されないように） */
  function playButton(parent, cls) {
    const b = el('button', cls, parent);
    b.type = 'button';
    b.tabIndex = -1;
    b.addEventListener('mousedown', (e) => e.preventDefault()); // クリックでフォーカスが付かない
    return b;
  }
  /** メニューのボタン（Tab で選べる） */
  function menuButton(parent, cls, onClick) {
    const b = el('button', cls, parent);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (b.disabled) return;
      sfx('ui_click');
      b.blur();
      onClick();
    });
    return b;
  }

  let touchMode = false;
  try {
    touchMode = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  } catch (err) {
    touchMode = false;
  }

  root.replaceChildren();
  root.classList.add('ui');
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  // ============================================================
  // タイトル
  // ============================================================
  const title = el('section', 'screen title', root);
  const band = el('div', 'title-band', title);
  const titleHead = el('div', 'title-head', band);
  const logo = el('h1', 'logo', titleHead);
  const logoMain = el('span', 'logo-main', logo);
  const logoAlt = el('span', 'logo-alt', logo);
  bindText(logoMain, 'title.name');
  bindText(logoAlt, 'title.alt');
  const tagline = el('p', 'tagline', titleHead);
  bindText(tagline, 'title.tagline');
  const titleBody = el('div', 'title-body', band);
  const howto = el('p', 'howto', titleBody);
  bindText(howto, 'title.howto');
  // ---- メニュー（main：ひとりで守る／みんなと競う、solo：難易度、versus：競う・ランキング） ----
  const mainMenu = el('div', 'tmenu tmenu-main', titleBody);
  const loadWrap = el('div', 'loading', mainMenu);
  const loadTrack = el('div', 'track', loadWrap);
  const loadFill = el('div', 'fill', loadTrack);
  const loadText = el('div', 'load-text', loadWrap);
  let loadPct = 0;
  bind(() => {
    const s = text.t('title.loading') + ' ' + loadPct + '%';
    if (loadText.textContent !== s) loadText.textContent = s;
  });
  const mainBtns = el('div', 'main-btns', mainMenu);
  const soloBtn = menuButton(mainBtns, 'btn btn-main btn-big', () => setTitleMenu('solo'));
  bindText(soloBtn, 'title.solo');
  const versusBtn = menuButton(mainBtns, 'btn btn-big btn-alt', () => setTitleMenu('versus'));
  bindText(versusBtn, 'title.versus');

  const soloMenu = el('div', 'tmenu tmenu-solo', titleBody);
  const bestChip = el('div', 'chip best-chip', soloMenu);
  const bestIcon = iconEl(bestChip, 'ico-s', 'ui', 'star');
  const bestText = el('span', '', bestChip);
  let titleBest = null;
  bind(() => {
    const s = titleBest === null ? text.t('title.best_none') : text.t('title.best', { time: fmtTime(titleBest) });
    if (bestText.textContent !== s) bestText.textContent = s;
    bestIcon.style.visibility = titleBest === null ? 'hidden' : 'visible';
  });
  const diffRow = el('div', 'lang-row diff-row', soloMenu);
  const diffBtns = [];
  for (const d of ['easy', 'normal', 'hard']) {
    const b = menuButton(diffRow, 'btn btn-lang', () => h.onDifficulty && h.onDifficulty(d));
    bindText(b, 'diff.' + d);
    diffBtns.push({ b, d });
  }
  let titleDiff = 'normal';
  bind(() => {
    for (const x of diffBtns) {
      const on = titleDiff === x.d;
      x.b.setAttribute('aria-pressed', on ? 'true' : 'false');
      x.b.classList.toggle('on', on);
    }
  });
  const startBtn = menuButton(soloMenu, 'btn btn-main btn-big', () => {
    if (h.onStart) h.onStart();
  });
  startBtn.disabled = true;
  bindText(startBtn, 'title.start');
  const soloBack = menuButton(soloMenu, 'btn btn-back', () => setTitleMenu('main'));
  bindText(soloBack, 'title.back');

  const versusMenu = el('div', 'tmenu tmenu-versus', titleBody);
  const versusNote = el('p', 'versus-note', versusMenu);
  bindText(versusNote, 'title.versus_note');
  const rankBtn = menuButton(versusMenu, 'btn btn-main btn-big', () => h.onStartRanking && h.onStartRanking());
  bindText(rankBtn, 'title.compete');
  rankBtn.disabled = true;
  const boardBtn = menuButton(versusMenu, 'btn', () => h.onShowBoard && h.onShowBoard());
  bindText(boardBtn, 'title.rank_board');
  boardBtn.disabled = true;
  const versusBack = menuButton(versusMenu, 'btn btn-back', () => setTitleMenu('main'));
  bindText(versusBack, 'title.back');

  const titleLang = langRow(titleBody);
  let titleMenu = 'main';
  function setTitleMenu(m) {
    titleMenu = m;
    title.dataset.menu = m;
    blur();
  }
  title.dataset.menu = 'main';

  /** 言語切替のボタン 2 つ（タイトルと一時停止で使う） */
  function langRow(parent) {
    const row = el('div', 'lang-row', parent);
    const btns = [];
    for (const l of ['ja', 'en']) {
      const b = menuButton(row, 'btn btn-lang', () => {
        if (h.onLocale) h.onLocale(l);
      });
      bindText(b, 'lang.' + l);
      b.lang = l;
      btns.push({ b, l });
    }
    bind(() => {
      for (const x of btns) {
        const on = text.locale === x.l;
        x.b.setAttribute('aria-pressed', on ? 'true' : 'false');
        x.b.classList.toggle('on', on);
      }
    });
    return row;
  }

  // ============================================================
  // HUD
  // ============================================================
  const hud = el('div', 'hud', root);
  const hudTop = el('div', 'hud-top', hud);

  // 左：HP バー・畑 HP バー・レベル/経験値・武器
  const hudLeft = el('div', 'hud-left', hudTop);
  const panel = el('div', 'panel px hud-panel', hudLeft);
  function makeBar(cls, group, key, labelKey) {
    const row = el('div', 'bar ' + cls, panel);
    const ic = iconEl(row, 'ico-bar', group, key);
    const track = el('div', 'track', row);
    const lag = el('div', 'lag', track);
    const fill = el('div', 'fill', track);
    const num = el('span', 'num', row, '');
    bindAttr(row, 'aria-label', labelKey);
    return { row, ic, lag, fill, num };
  }
  const barHp = makeBar('bar-hp', 'ui', 'heart', 'hud.farmer');
  const barField = makeBar('bar-field', 'ui', 'field', 'hud.field');
  const xpRow = el('div', 'bar bar-xp', panel);
  const lvText = el('span', 'lv', xpRow);
  const xpTrack = el('div', 'track', xpRow);
  const xpFill = el('div', 'fill', xpTrack);
  let lvValue = 1;
  bind(() => {
    const s = text.t('hud.level', { level: lvValue });
    if (lvText.textContent !== s) lvText.textContent = s;
  });

  const weaponsBox = el('div', 'weapons', hudLeft);
  bindAttr(weaponsBox, 'aria-label', 'hud.weapons');
  const weaponSlots = [];
  for (const k of WEAPON_KEYS) {
    const w = el('div', 'wslot px', weaponsBox);
    const wic = iconEl(w, 'ico-w', 'weapon', k);
    const n = el('span', 'wlv', w, '');
    w.hidden = true;
    weaponSlots.push({ key: k, el: w, ic: wic, n, lv: 0 });
  }

  // 中央：生存時間とコスト
  const hudCenter = el('div', 'hud-center', hudTop);
  const timeBox = el('div', 'time px', hudCenter, '00:00');
  bindAttr(timeBox, 'aria-label', 'hud.time');
  const costBox = el('div', 'cost px', hudCenter);
  iconEl(costBox, 'ico-s', 'ui', 'cost');
  const costNum = el('span', 'cost-num', costBox, '0');
  bindAttr(costBox, 'aria-label', 'hud.cost');

  // 右：一時停止・音
  const hudRight = el('div', 'hud-right', hudTop);
  const pauseBtn = playButton(hudRight, 'ibtn px');
  iconEl(pauseBtn, 'ico-b', 'ui', 'pause');
  bindAttr(pauseBtn, 'aria-label', 'hud.pause');
  pauseBtn.addEventListener('click', () => {
    sfx('ui_click');
    if (h.onPause) h.onPause();
  });
  const muteBtn = playButton(hudRight, 'ibtn px');
  const muteIcon = iconEl(muteBtn, 'ico-b', 'ui', 'sound_on');
  let muted = false;
  bind(() => muteBtn.setAttribute('aria-label', text.t(muted ? 'hud.unmute' : 'hud.mute')));
  muteBtn.addEventListener('click', () => {
    if (h.onMute) h.onMute();
  });

  // 知らせとヒント（上部中央）
  const toasts = el('div', 'toasts', hud);
  const banners = [];
  for (let i = 0; i < BANNER_SLOTS; i++) {
    const b = el('div', 'banner px', toasts);
    b.hidden = true;
    const rec = { el: b, key: null, params: null, t: 0, timer: 0 };
    b.addEventListener('animationend', (ev) => {
      if (ev.animationName === 'banner-life') {
        b.hidden = true;
        rec.key = null;
      }
    });
    banners.push(rec);
  }
  let bannerNext = 0;
  const hintEl = el('div', 'hint px', toasts);
  hintEl.hidden = true;
  let hintKey = null;
  let hintParams = null;
  function renderBanners() {
    for (const b of banners) {
      if (b.key) {
        const s = text.t(b.key, b.params || undefined);
        if (b.el.textContent !== s) b.el.textContent = s;
      }
    }
  }
  function renderHint() {
    if (!hintKey) return;
    const k = touchMode && TOUCH_HINTS.has(hintKey) ? hintKey + '.touch' : hintKey;
    const s = text.t(k, hintParams || undefined);
    if (hintEl.textContent !== s) hintEl.textContent = s;
  }
  binds.push(renderBanners, renderHint);

  // 下：設置物の並び
  const hudBottom = el('div', 'hud-bottom', hud);
  const buildBar = el('div', 'buildbar px', hudBottom);
  bindAttr(buildBar, 'aria-label', 'hud.builds');
  const prevBtn = playButton(buildBar, 'abtn abtn-prev');
  iconEl(prevBtn, 'ico-b', 'ui', 'left');
  bindAttr(prevBtn, 'aria-label', 'touch.prev');
  // Q / E：クリックすると並びを 3 つずつ送る（選んでいる物は変えない）。キーボードの Q / E は 1 つずつ選ぶ
  const keyQ = playButton(buildBar, 'keycap kc-q');
  el('span', 'kc-arrow', keyQ, '‹');
  el('span', 'kc-key', keyQ, 'Q');
  const keyQn = el('span', 'kc-more', keyQ, '');
  const buildList = el('div', 'buildlist', buildBar);
  const keyE = playButton(buildBar, 'keycap kc-e');
  el('span', 'kc-key', keyE, 'E');
  el('span', 'kc-arrow', keyE, '›');
  const keyEn = el('span', 'kc-more', keyE, '');
  const nextBtn = playButton(buildBar, 'abtn abtn-next');
  iconEl(nextBtn, 'ico-b', 'ui', 'right');
  bindAttr(nextBtn, 'aria-label', 'touch.next');
  let curSelected = 0;
  let curCost = 0;
  prevBtn.addEventListener('click', () => h.onSelect && h.onSelect(-1));
  nextBtn.addEventListener('click', () => h.onSelect && h.onSelect(1));
  const buildSlots = [];
  // 入りきらないときは、見せる範囲（winStart〜winEnd）だけ並べる
  let winStart = 0;
  let winEnd = 0;
  let winCap = 0;
  const PAGE = 3;
  keyQ.addEventListener('click', () => pageBuilds(-1));
  keyE.addEventListener('click', () => pageBuilds(1));
  for (let i = 0; i < BUILD_ORDER.length; i++) {
    const b = playButton(buildList, 'slot px');
    b.hidden = true;
    const ic = iconEl(b, 'ico-slot', 'building', BUILD_ORDER[i]);
    const idx = el('span', 'slot-idx', b, String(i + 1));
    const lv = el('span', 'slot-lv', b, '');
    const price = el('span', 'slot-cost', b, '');
    b.addEventListener('click', () => {
      const rec = buildSlots[i];
      if (!rec.type || !h.onSelect) return;
      const d = i - curSelected;
      if (d !== 0) h.onSelect(d);
    });
    buildSlots.push({ el: b, ic, idx, lv, price, priceN: -1, type: null, aff: null, sel: false, lvN: 0 });
  }

  // 見せる範囲を決める（並び・選択・画面の大きさが変わったときだけ）
  let winKey = '';
  let winSel = -1;
  let curN = 0;
  function measureCap(n) {
    // いったん全部出して、入りきるか測る
    for (let i = 0; i < n; i++) buildSlots[i].el.style.display = '';
    buildList.scrollLeft = 0;
    if (n <= 1 || buildList.scrollWidth <= buildList.clientWidth + 1) return n;
    const cs = getComputedStyle(buildList);
    const gap = parseFloat(cs.columnGap) || 8;
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const slotW = buildSlots[0].el.offsetWidth + gap;
    return Math.max(1, Math.floor((buildList.clientWidth - padX + gap) / slotW));
  }
  function applyWindow(n) {
    winStart = Math.max(0, Math.min(winStart, n - winCap));
    winEnd = Math.min(n, winStart + winCap);
    for (let i = 0; i < n; i++) buildSlots[i].el.style.display = i >= winStart && i < winEnd ? '' : 'none';
    const l = winStart;
    const r = Math.max(0, n - winEnd);
    keyQn.textContent = l > 0 ? '+' + l : '';
    keyEn.textContent = r > 0 ? '+' + r : '';
    keyQ.classList.toggle('off', l <= 0);
    keyE.classList.toggle('off', r <= 0);
    renderMore();
  }
  function layoutBuildWindow(n, sel, force) {
    const key = n + ',' + window.innerWidth + 'x' + window.innerHeight;
    if (force || key !== winKey) {
      winKey = key;
      winCap = measureCap(n);
      winSel = -1;
    }
    else if (sel === winSel) return;
    // 選んだ物が見えていなければ、見える所まで並びを動かす
    winSel = sel;
    if (sel < winStart) winStart = sel;
    else if (sel >= winStart + winCap) winStart = sel - winCap + 1;
    applyWindow(n);
  }
  function pageBuilds(dir) {
    if (curN <= winCap) return;
    winStart += dir * PAGE;
    applyWindow(curN);
    sfx('ui_click');
  }
  function renderMore() {
    keyQ.setAttribute('aria-label', text.t('hud.moreLeft', { n: winStart }));
    keyE.setAttribute('aria-label', text.t('hud.moreRight', { n: Math.max(0, curN - winEnd) }));
  }
  binds.push(renderMore);
  window.addEventListener('resize', () => {
    winKey = '';
  });


  // ============================================================
  // タッチ操作
  // ============================================================
  const touchLayer = el('div', 'touch', root);
  const stickZone = el('div', 'stick-zone', touchLayer);
  const stickRing = el('div', 'stick-ring', stickZone);
  const stickKnob = el('div', 'stick-knob', stickRing);
  const actions = el('div', 'touch-actions', touchLayer);
  const removeBtn = playButton(actions, 'tbtn tbtn-remove px');
  iconEl(removeBtn, 'ico-b', 'ui', 'remove');
  const removeLabel = el('span', 'tbtn-label', removeBtn);
  bindText(removeLabel, 'touch.remove');
  const placeBtn = playButton(actions, 'tbtn tbtn-place px');
  iconEl(placeBtn, 'ico-big', 'ui', 'place');
  const placeLabel = el('span', 'tbtn-label', placeBtn);
  bindText(placeLabel, 'touch.place');

  let stickId = null;
  let stickOx = 0;
  let stickOy = 0;
  let stickR = 56;
  // 短いタップは「置く場所の選択」にする（スティックの領域は画面の左 60% あり、キャンバスへタップが届かないため）
  const TAP_MAX_MOVE = 12;
  const TAP_MAX_MS = 400;
  let tapX = 0;
  let tapY = 0;
  let tapAt = 0;
  let tapMoved = false;
  function stickReset() {
    touch.x = 0;
    touch.y = 0;
    if (stickId !== null) {
      try {
        stickZone.releasePointerCapture(stickId);
      } catch (err) {
        /* すでに外れている */
      }
    }
    stickId = null;
    stickRing.classList.remove('on');
    stickKnob.style.transform = '';
  }
  stickZone.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    stickId = e.pointerId;
    try {
      stickZone.setPointerCapture(e.pointerId);
    } catch (err) {
      /* 取れなくても動く */
    }
    stickR = Math.max(40, Math.min(66, Math.min(window.innerWidth, window.innerHeight) * 0.12));
    stickOx = e.clientX;
    stickOy = e.clientY;
    tapX = e.clientX;
    tapY = e.clientY;
    tapAt = performance.now();
    tapMoved = false;
    stickRing.style.width = stickRing.style.height = stickR * 2 + 'px';
    stickRing.style.transform = `translate(${stickOx - stickR}px, ${stickOy - stickR}px)`;
    stickRing.classList.add('on');
    stickKnob.style.transform = '';
    touch.x = 0;
    touch.y = 0;
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    e.preventDefault();
    if (Math.hypot(e.clientX - tapX, e.clientY - tapY) > TAP_MAX_MOVE) tapMoved = true;
    let dx = e.clientX - stickOx;
    let dy = e.clientY - stickOy;
    const len = Math.hypot(dx, dy);
    if (len > stickR) {
      // 指が輪の外へ出たら、輪が追いかける
      const k = (len - stickR) / len;
      stickOx += dx * k;
      stickOy += dy * k;
      dx = e.clientX - stickOx;
      dy = e.clientY - stickOy;
      stickRing.style.transform = `translate(${stickOx - stickR}px, ${stickOy - stickR}px)`;
    }
    const l2 = Math.hypot(dx, dy);
    const m = Math.min(1, l2 / stickR);
    stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    if (m < STICK_DEAD || l2 === 0) {
      touch.x = 0;
      touch.y = 0;
    } else {
      const s = ((m - STICK_DEAD) / (1 - STICK_DEAD)) / l2;
      touch.x = dx * s;
      touch.y = dy * s;
    }
  });
  const stickEnd = (e) => {
    if (e.pointerId !== stickId) return;
    stickReset();
  };
  stickZone.addEventListener('pointerup', (e) => {
    if (e.pointerId !== stickId) return;
    const isTap = !tapMoved && performance.now() - tapAt <= TAP_MAX_MS;
    stickEnd(e);
    if (isTap && h.onTap) h.onTap(e.clientX, e.clientY);
  });
  stickZone.addEventListener('pointercancel', stickEnd);
  stickZone.addEventListener('lostpointercapture', stickEnd);
  window.addEventListener('pointerup', stickEnd);
  window.addEventListener('pointercancel', stickEnd);

  /** 押したときだけ反応して、離すまで光るボタン（長押しでの連続発動はしない） */
  function pressButton(b, onDown) {
    let id = null;
    const stop = (e) => {
      if (e && e.pointerId !== id) return;
      const prev = id;
      id = null;
      if (prev !== null) {
        try {
          b.releasePointerCapture(prev);
        } catch (err) {
          /* すでに外れている */
        }
      }
      b.classList.remove('down');
    };
    b.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      id = e.pointerId;
      try {
        b.setPointerCapture(e.pointerId);
      } catch (err) {
        /* 取れなくても動く */
      }
      b.classList.add('down');
      onDown();
    });
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointercancel', stop);
    b.addEventListener('lostpointercapture', stop);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return stop;
  }
  const stopPlace = pressButton(placeBtn, () => h.onPlace && h.onPlace());
  const stopRemove = pressButton(removeBtn, () => h.onRemove && h.onRemove());
  function releaseTouch() {
    stickReset();
    stopPlace();
    stopRemove();
  }

  // ============================================================
  // 3択
  // ============================================================
  const levelup = el('section', 'overlay levelup', root);
  const luHead = el('div', 'lu-head', levelup);
  const luTitle = el('h2', 'lu-title', luHead);
  bindText(luTitle, 'levelup.title');
  const luSub = el('p', 'lu-sub', luHead);
  bindText(luSub, 'levelup.sub');
  const luCards = el('div', 'lu-cards', levelup);
  const cards = [];
  for (let i = 0; i < 3; i++) {
    const c = el('button', 'card px', luCards);
    c.type = 'button';
    const key = el('span', 'card-key', c, String(i + 1));
    const badge = el('span', 'card-badge', c);
    const iconWrap = el('span', 'card-icon', c);
    const ic = iconEl(iconWrap, 'ico-card', 'ui', 'star');
    const body = el('span', 'card-body', c);
    const grp = el('span', 'card-group', body);
    const name = el('span', 'card-name', body);
    const pips = el('span', 'card-pips', body);
    const pipEls = [];
    for (let p = 0; p < TABLE_LEVELS; p++) pipEls.push(el('i', '', pips));
    const desc = el('span', 'card-desc', body);
    const rec = { el: c, key, badge, ic, grp, name, pips: pipEls, desc, opt: null };
    c.addEventListener('click', () => pickCard(i));
    c.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && levelupOn && !picking) sfx('ui_move');
    });
    cards.push(rec);
  }
  let levelupOn = false;
  let picking = false;
  let armedAt = 0;
  let pickTimer = 0;
  let curOptions = null;
  function renderCards() {
    if (!curOptions) return;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const o = c.opt;
      if (!o) continue;
      const evo = o.kind === 'evolve';
      const nameKey = evo ? `evo.${o.group}.${o.key}.name` : `${o.group}.${o.key}.name`;
      const descKey = evo ? `evo.${o.group}.${o.key}.desc` : o.kind === 'unlock' ? `${o.group}.${o.key}.desc` : `${o.group}.${o.key}.up`;
      const set = (e, s) => {
        if (e.textContent !== s) e.textContent = s;
      };
      set(c.grp, text.t('group.' + o.group));
      set(c.name, text.t(nameKey));
      let d = text.t(descKey);
      if (o.group === 'building' && o.kind !== 'unlock') d += ' ' + text.t('levelup.cost', { from: buildCostAt(o.key, o.level - 1), to: buildCostAt(o.key, o.level) });
      set(c.desc, d);
      let badge;
      if (o.kind === 'unlock') badge = text.t('levelup.new');
      else if (evo) badge = text.t('levelup.evolve');
      else if (o.level > TABLE_LEVELS) badge = text.t('levelup.star', { to: o.level });
      else badge = text.t('levelup.lv', { from: o.level - 1, to: o.level });
      set(c.badge, badge);
    }
  }
  binds.push(renderCards);
  function pickCard(i) {
    if (!levelupOn || picking) return;
    if (performance.now() < armedAt) return;
    const c = cards[i];
    if (!c || !c.opt) return;
    picking = true;
    sfx('pick');
    c.el.classList.add('picked');
    levelup.classList.add('picking');
    const id = c.opt.id;
    pickTimer = setTimeout(() => {
      pickTimer = 0;
      if (h.onPick) h.onPick(id);
    }, PICK_DELAY);
  }

  // ============================================================
  // 一時停止
  // ============================================================
  const pause = el('section', 'overlay pause', root);
  const pausePanel = el('div', 'dialog px', pause);
  const pauseMain = el('div', 'pause-main', pausePanel);
  const pauseTitle = el('h2', 'dlg-title', pauseMain);
  bindText(pauseTitle, 'pause.title');
  const resumeBtn = menuButton(pauseMain, 'btn btn-main btn-big', () => h.onResume && h.onResume());
  bindText(resumeBtn, 'pause.resume');
  const pauseLangLabel = el('div', 'dlg-label', pauseMain);
  bindText(pauseLangLabel, 'pause.language');
  langRow(pauseMain);
  const ctrlTitle = el('div', 'dlg-label', pauseMain);
  bindText(ctrlTitle, 'controls.title');
  const ctrlKb = el('ul', 'controls ctrl-kb', pauseMain);
  const CONTROL_ROWS = [
    [['WASD', '← ↑ ↓ →'], 'controls.move'],
    [['Q', 'E'], 'controls.select'],
    [['key.click', 'Space'], 'controls.place'],
    [['key.rclick', 'X'], 'controls.remove'],
    [['Esc', 'P'], 'controls.pause'],
    [['M'], 'controls.mute'],
    [['1', '2', '3'], 'controls.pick'],
  ];
  for (const [keys, label] of CONTROL_ROWS) {
    const li = el('li', '', ctrlKb);
    const k = el('span', 'keys', li);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].startsWith('key.')) bindText(el('kbd', 'keycap', k), keys[i]);
      else el('kbd', 'keycap', k, keys[i]);
    }
    bindText(el('span', 'ctrl-label', li), label);
  }
  const ctrlTouch = el('ul', 'controls ctrl-touch', pauseMain);
  for (const k of ['touch.help.move', 'touch.help.select', 'touch.help.place']) bindText(el('li', '', ctrlTouch), k);
  const giveUpBtn = menuButton(pauseMain, 'btn btn-danger', () => {
    setConfirm(true);
  });
  bindText(giveUpBtn, 'pause.giveup');

  const pauseConfirm = el('div', 'pause-confirm', pausePanel);
  const confirmTitle = el('h2', 'dlg-title', pauseConfirm);
  bindText(confirmTitle, 'pause.confirm');
  const confirmSub = el('p', 'dlg-sub', pauseConfirm);
  bindText(confirmSub, 'pause.confirm_sub');
  const confirmRow = el('div', 'btn-row', pauseConfirm);
  const noBtn = menuButton(confirmRow, 'btn btn-main', () => setConfirm(false));
  bindText(noBtn, 'pause.no');
  const yesBtn = menuButton(confirmRow, 'btn btn-danger', () => {
    if (h.onGiveUp) h.onGiveUp();
  });
  bindText(yesBtn, 'pause.yes');
  function setConfirm(on) {
    pausePanel.classList.toggle('confirm', on);
    blur();
  }

  // ============================================================
  // 結果
  // ============================================================
  const result = el('section', 'overlay result', root);
  const resPanel = el('div', 'dialog px res-panel', result);
  const resTitle = el('h2', 'dlg-title', resPanel);
  const resLabel = el('div', 'res-label', resPanel);
  bindText(resLabel, 'result.survived');
  const resTimeWrap = el('div', 'res-time-wrap', resPanel);
  const resTime = el('div', 'res-time', resTimeWrap, '00:00');
  const resNew = el('div', 'res-new', resTimeWrap);
  bindText(resNew, 'result.new_best');
  const resStats = el('ul', 'res-stats', resPanel);
  function statRow(group, key, labelKey) {
    const li = el('li', '', resStats);
    iconEl(li, 'ico-s', group, key);
    bindText(el('span', 'stat-label', li), labelKey);
    return el('span', 'stat-val', li, '0');
  }
  const resKills = statRow('ui', 'skull', 'result.kills');
  const resLevel = statRow('ui', 'star', 'result.level');
  const resBuilt = statRow('building', 'scarecrow', 'result.built');
  const resBestRow = el('div', 'res-best', resPanel);
  const resBestIcon = iconEl(resBestRow, 'ico-s', 'ui', 'flag');
  const resBestText = el('span', '', resBestRow);
  const resRank = el('div', 'res-rank', resPanel);
  const resBtns = el('div', 'btn-row res-btns', resPanel);
  const retryBtn = menuButton(resBtns, 'btn btn-main btn-big', () => h.onRetry && h.onRetry());
  bindText(retryBtn, 'result.retry');
  const resBoardBtn = menuButton(resBtns, 'btn', () => h.onShowBoard && h.onShowBoard());
  bindText(resBoardBtn, 'title.rank_board');
  const titleBtn = menuButton(resBtns, 'btn', () => h.onTitle && h.onTitle());
  bindText(titleBtn, 'result.title');
  // rank: null | { status: 'loading' | 'ok' | 'out' | 'error' | 'skipped', rank }
  let resRankData = null;
  bind(() => {
    let s = '';
    const r = resRankData;
    if (r) {
      if (r.status === 'loading') s = text.t('rank.sending');
      else if (r.status === 'ok') s = text.t('rank.your_rank', { rank: r.rank });
      else if (r.status === 'beyond') s = text.t('rank.beyond', { n: r.rank });
      else if (r.status === 'skipped') s = text.t('rank.skipped');
      else s = text.t('rank.error');
    }
    if (resRank.textContent !== s) resRank.textContent = s;
    resRank.hidden = !s;
    resBoardBtn.hidden = !r;
  });

  // ============================================================
  // ランキング盤
  // ============================================================
  const board = el('section', 'overlay board', root);
  const boardPanel = el('div', 'dialog px board-panel', board);
  const boardTitle = el('h2', 'dlg-title', boardPanel);
  bindText(boardTitle, 'rank.title');
  const boardNote = el('p', 'dlg-sub', boardPanel);
  const boardList = el('ol', 'board-list', boardPanel);
  const boardClose = menuButton(el('div', 'btn-row', boardPanel), 'btn btn-main', () => h.onCloseBoard && h.onCloseBoard());
  bindText(boardClose, 'rank.close');
  // data: { status: 'loading' | 'ok' | 'error', rows: [{ rank, name, time, me }] }
  let boardData = { status: 'loading', rows: [] };
  let boardOn = false;
  bind(() => {
    let note = '';
    if (boardData.status === 'loading') note = text.t('rank.loading');
    else if (boardData.status === 'error') note = text.t('rank.error_load');
    else if (!boardData.rows.length) note = text.t('rank.empty');
    else note = text.t('rank.note');
    if (boardNote.textContent !== note) boardNote.textContent = note;
    boardList.replaceChildren();
    for (const r of boardData.rows) {
      const li = el('li', r.me ? 'me' : '', boardList);
      el('span', 'rk', li, String(r.rank));
      el('span', 'nm', li, r.name);
      el('span', 'tm', li, fmtTime(r.time));
    }
  });
  let resData = null;
  let resTimer = 0;
  let resRaf = 0;
  bind(() => {
    if (!resData) return;
    const s = resData.gaveUp ? text.t('result.gaveup') : text.t('result.over');
    if (resTitle.textContent !== s) resTitle.textContent = s;
    const b = text.t('result.best', { time: fmtTime(resData.best === null ? resData.time : resData.best) });
    if (resBestText.textContent !== b) resBestText.textContent = b;
  });

  // ============================================================
  // 画面の縁のフラッシュ
  // ============================================================
  const flashEl = el('div', 'flash', root);
  flashEl.addEventListener('animationend', () => flashEl.classList.remove('go'));

  // ============================================================
  // 状態と切り替え
  // ============================================================
  let hudOn = false;
  let titleOn = false;

  function blur() {
    const a = document.activeElement;
    if (a && a !== document.body && typeof a.blur === 'function') a.blur();
  }
  function setScreen(name) {
    root.dataset.screen = name;
    blur();
  }
  function setOverlay(name, on) {
    root.classList.toggle('ov-' + name, on);
  }
  function anyOverlay() {
    return levelupOn || pauseOn || resultOn;
  }
  let pauseOn = false;
  let resultOn = false;

  // HUD の前回値（変わったときだけ DOM を触る）
  const L = {
    hp: -1,
    hpN: -1,
    field: -1,
    fieldN: -1,
    xp: -1,
    picked: -1,
    level: -1,
    time: -1,
    cost: -1,
    n: -1,
    selected: -1,
    mask: -1,
  };
  function resetHudCache() {
    for (const k in L) L[k] = -1;
    for (const s of buildSlots) {
      s.type = null;
      s.aff = null;
      s.sel = false;
      s.lvN = 0;
      s.el.hidden = true;
      s.el.style.display = '';
    }
    winKey = '';
    winStart = 0;
    for (const w of weaponSlots) {
      w.lv = 0;
      w.el.hidden = true;
    }
    lvValue = 1;
  }

  function resetToasts() {
    for (const b of banners) {
      b.el.hidden = true;
      b.key = null;
    }
    hintKey = null;
    hintEl.hidden = true;
  }

  const ui = {
    touch,
    get touchMode() {
      return touchMode;
    },

    setLoading(frac) {
      const p = Math.max(0, Math.min(100, Math.round(frac * 100)));
      if (p === loadPct) return;
      loadPct = p;
      loadFill.style.width = p + '%';
      const s = text.t('title.loading') + ' ' + p + '%';
      if (loadText.textContent !== s) loadText.textContent = s;
    },
    setReady() {
      loadPct = 100;
      loadFill.style.width = '100%';
      title.classList.add('ready');
      startBtn.disabled = false;
      rankBtn.disabled = false;
      boardBtn.disabled = false;
    },

    setDifficulty(d, best) {
      titleDiff = d;
      titleBest = typeof best === 'number' ? best : null;
      for (const f of binds) f();
    },
    showTitle(best, diff) {
      titleBest = typeof best === 'number' ? best : null;
      if (diff) titleDiff = diff;
      for (const f of binds) f();
      releaseTouch();
      hudOn = false;
      levelupOn = pauseOn = resultOn = false;
      picking = false;
      clearTimeout(pickTimer);
      clearTimeout(resTimer);
      cancelAnimationFrame(resRaf);
      titleOn = true;
      setTitleMenu('main');
      setConfirm(false);
      root.classList.remove('is-play', 'ov-levelup', 'ov-pause', 'ov-result', 'ov-board');
      boardOn = false;
      resetToasts();
      setScreen('title');
    },
    showPlay() {
      titleOn = false;
      hudOn = true;
      levelupOn = pauseOn = resultOn = false;
      picking = false;
      clearTimeout(pickTimer);
      clearTimeout(resTimer);
      cancelAnimationFrame(resRaf);
      root.classList.remove('ov-levelup', 'ov-pause', 'ov-result', 'ov-board');
      boardOn = false;
      root.classList.add('is-play');
      resetHudCache();
      resetToasts();
      releaseTouch();
      setScreen('play');
    },
    hidePlay() {
      hudOn = false;
      releaseTouch();
      root.classList.remove('is-play');
      resetToasts();
      blur();
    },

    showLevelUp(options) {
      curOptions = options || [];
      picking = false;
      clearTimeout(pickTimer);
      levelup.classList.remove('picking');
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        const o = curOptions[i] || null;
        c.opt = o;
        c.el.classList.remove('picked');
        c.el.hidden = !o;
        if (!o) continue;
        paintIcon(c.ic, o.group, o.kind === 'evolve' ? 'evo:' + o.key : o.key);
        const from = o.kind === 'unlock' ? 0 : o.level - 1;
        const showPips = o.group !== 'wpassive' && o.group !== 'bpassive' && o.level <= TABLE_LEVELS;
        c.pips.forEach((pe, p) => {
          pe.className = !showPips ? 'off' : p < from ? 'on' : p < o.level ? 'new' : '';
        });
        c.el.dataset.group = o.group;
        c.el.dataset.kind = o.kind;
        c.el.style.setProperty('--i', String(i));
      }
      renderCards();
      releaseTouch();
      levelupOn = true;
      armedAt = performance.now() + ARM_DELAY;
      setOverlay('levelup', true);
      restartAnim(levelup, 'enter');
      setScreen('levelup');
    },
    hideLevelUp() {
      levelupOn = false;
      picking = false;
      clearTimeout(pickTimer);
      pickTimer = 0;
      setOverlay('levelup', false);
      levelup.classList.remove('picking', 'enter');
      curOptions = null;
      blur();
    },

    showPause() {
      pauseOn = true;
      releaseTouch();
      setConfirm(false);
      setOverlay('pause', true);
      restartAnim(pause, 'enter');
      blur();
    },
    hidePause() {
      pauseOn = false;
      setOverlay('pause', false);
      pause.classList.remove('enter');
      setConfirm(false);
      blur();
    },

    showResult(r) {
      resData = {
        time: Math.max(0, Math.floor(r.time || 0)),
        kills: r.kills || 0,
        level: r.level || 1,
        built: r.built || 0,
        best: typeof r.best === 'number' ? r.best : null,
        isBest: !!r.isBest,
        gaveUp: !!r.gaveUp,
      };
      resultOn = true;
      resRankData = r.rank || null;
      releaseTouch();
      resKills.textContent = String(resData.kills);
      resLevel.textContent = String(resData.level);
      resBuilt.textContent = String(resData.built);
      resPanel.classList.toggle('is-best', resData.isBest);
      resBestRow.hidden = resData.isBest; // 新記録のときは大きな表示だけ
      for (const f of binds) f();
      // 生存時間のカウントアップ
      const target = resData.time;
      const t0 = performance.now();
      const dur = Math.min(900, 250 + target * 4);
      cancelAnimationFrame(resRaf);
      resTime.textContent = fmtTime(0);
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        const v = Math.round(target * (1 - (1 - k) * (1 - k)));
        const s = fmtTime(v);
        if (resTime.textContent !== s) resTime.textContent = s;
        if (k < 1) resRaf = requestAnimationFrame(step);
      };
      resRaf = requestAnimationFrame(step);
      resBtns.classList.remove('armed');
      clearTimeout(resTimer);
      resTimer = setTimeout(() => resBtns.classList.add('armed'), RESULT_ARM);
      setOverlay('result', true);
      restartAnim(result, 'enter');
      setScreen('result');
    },
    setResultRank(r) {
      resRankData = r;
      for (const f of binds) f();
    },
    showBoard(data) {
      boardData = data;
      for (const f of binds) f();
      if (!boardOn) {
        boardOn = true;
        setOverlay('board', true);
        restartAnim(board, 'enter');
      }
    },
    hideBoard() {
      boardOn = false;
      setOverlay('board', false);
      board.classList.remove('enter');
      blur();
    },
    hideResult() {
      resRankData = null;
      resultOn = false;
      clearTimeout(resTimer);
      cancelAnimationFrame(resRaf);
      setOverlay('result', false);
      result.classList.remove('enter');
      blur();
    },

    updateHud(game) {
      if (!hudOn) return;
      const f = game.farmer;

      // 農家 HP
      const hpP = f.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((f.hp / f.maxHp) * 100))) : 0;
      if (hpP !== L.hp) {
        L.hp = hpP;
        const w = hpP + '%';
        barHp.fill.style.width = w;
        barHp.lag.style.width = w;
        barHp.row.classList.toggle('low', hpP <= 30);
      }
      const hpN = Math.max(0, Math.ceil(f.hp));
      if (hpN !== L.hpN) {
        L.hpN = hpN;
        barHp.num.textContent = String(hpN);
      }
      // 畑 HP
      const fieldP = game.fieldMaxHp > 0 ? Math.max(0, Math.min(100, Math.round((game.fieldHp / game.fieldMaxHp) * 100))) : 0;
      if (fieldP !== L.field) {
        L.field = fieldP;
        const w = fieldP + '%';
        barField.fill.style.width = w;
        barField.lag.style.width = w;
        barField.row.classList.toggle('low', fieldP <= 30);
      }
      const fieldN = Math.max(0, Math.ceil(game.fieldHp));
      if (fieldN !== L.fieldN) {
        L.fieldN = fieldN;
        barField.num.textContent = String(fieldN);
      }
      // レベルと経験値
      const xpP = game.xpNext > 0 ? Math.max(0, Math.min(100, Math.floor((game.xp / game.xpNext) * 100))) : 0;
      if (xpP !== L.xp) {
        L.xp = xpP;
        xpFill.style.width = xpP + '%';
      }
      const picked = game.stats.picked || 0;
      if (picked !== L.picked) {
        const up = L.picked !== -1 && picked > L.picked;
        L.picked = picked;
        if (up) restartAnim(xpTrack, 'gain');
      }
      if (game.level !== L.level) {
        const first = L.level === -1;
        L.level = game.level;
        lvValue = game.level;
        const s = text.t('hud.level', { level: lvValue });
        if (lvText.textContent !== s) lvText.textContent = s;
        if (!first) restartAnim(lvText, 'pop');
      }
      // 生存時間
      const sec = Math.floor(game.t);
      if (sec !== L.time) {
        L.time = sec;
        timeBox.textContent = fmtTime(sec);
      }
      // コスト
      const cost = Math.floor(game.cost);
      curCost = cost;
      if (cost !== L.cost) {
        const up = L.cost !== -1 && cost > L.cost;
        L.cost = cost;
        costNum.textContent = String(cost);
        if (up) restartAnim(costBox, 'bump');
      }
      // 設置物の並び（並び・選択・足りる/足りないが変わったときだけ）
      const list = game.buildList;
      const n = list.length;
      curSelected = game.selected;
      for (let i = 0; i < buildSlots.length; i++) {
        const s = buildSlots[i];
        const type = i < n ? list[i] : null;
        if (s.type !== type) {
          s.type = type;
          s.aff = null;
          s.sel = false;
          s.lvN = 0;
          s.priceN = -1;
          s.el.hidden = !type;
          if (type) {
            paintIcon(s.ic, 'building', type);
            s.idx.textContent = String(i + 1);
          }
        }
        if (!type) continue;
        const lv = game.buildingLv[type] || 1;
        const price = buildCostAt(type, lv);
        if (price !== s.priceN) {
          s.priceN = price;
          s.price.textContent = String(price);
        }
        const aff = cost >= price;
        if (aff !== s.aff) {
          s.aff = aff;
          s.el.classList.toggle('poor', !aff);
        }
        const sel = i === game.selected;
        if (sel !== s.sel) {
          s.sel = sel;
          s.el.classList.toggle('sel', sel);

        }
        if (lv !== s.lvN) {
          s.lvN = lv;
          s.lv.textContent = lv >= EVO_LEVEL ? '★' + lv : lv > 1 ? String(lv) : '';
          s.el.classList.toggle('evo', lv >= EVO_LEVEL);
          paintIcon(s.ic, 'building', lv >= EVO_LEVEL ? 'evo:' + type : type);
        }
      }
      if (n !== L.n) {
        L.n = n;
        buildBar.classList.toggle('single', n <= 1);
      }
      curN = n;
      layoutBuildWindow(n, game.selected, false);
      // 持っている武器
      for (let i = 0; i < weaponSlots.length; i++) {
        const w = weaponSlots[i];
        const lv = game.weapons[w.key] || 0;
        if (lv !== w.lv) {
          w.lv = lv;
          w.el.hidden = lv <= 0;
          w.n.textContent = lv >= EVO_LEVEL ? '★' + lv : lv > 1 ? String(lv) : '';
          w.el.classList.toggle('evo', lv >= EVO_LEVEL);
          if (lv > 0) paintIcon(w.ic, 'weapon', lv >= EVO_LEVEL ? 'evo:' + w.key : w.key);
          if (lv > 1) restartAnim(w.el, 'pop');
        }
      }
    },

    banner(key, params) {
      if (!hudOn) return;
      const b = banners[bannerNext];
      bannerNext = (bannerNext + 1) % BANNER_SLOTS;
      b.key = key;
      b.params = params || null;
      b.el.className = 'banner px banner-' + key.slice(key.indexOf('.') + 1).replace(/_/g, '-');
      b.el.textContent = text.t(key, params || undefined);
      b.el.hidden = false;
      toasts.insertBefore(b.el, toasts.firstChild); // 新しい知らせを上に
      restartAnim(b.el, 'in');
    },
    hint(key, params) {
      if (!key) {
        hintKey = null;
        hintEl.hidden = true;
        return;
      }
      hintKey = key;
      hintParams = params || null;
      hintEl.textContent = '';
      renderHint();
      hintEl.hidden = false;
      restartAnim(hintEl, 'in');
    },
    setMuted(m) {
      muted = !!m;
      paintIcon(muteIcon, 'ui', muted ? 'sound_off' : 'sound_on');
      muteBtn.classList.toggle('off', muted);
      muteBtn.setAttribute('aria-label', text.t(muted ? 'hud.unmute' : 'hud.mute'));
    },
    flash(kind) {
      flashEl.dataset.kind = kind === 'field' || kind === 'heal' || kind === 'evolve' ? kind : 'hurt';
      restartAnim(flashEl, 'go');
    },
    isBlocking() {
      return anyOverlay();
    },
  };

  // ---- キーボード（3択だけ。Esc/P は main の担当） ----
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (levelupOn) {
      const m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
      if (m && !e.repeat) {
        e.preventDefault();
        pickCard(Number(m[1]) - 1);
      }
      return;
    }
    if (titleOn && titleMenu === 'solo' && e.code === 'Enter' && !e.repeat && !startBtn.disabled) {
      const a = document.activeElement;
      if (a && a.tagName === 'BUTTON') return; // フォーカス中のボタンの Enter はそのボタンの動き
      e.preventDefault();
      startBtn.click();
    }
  });

  // ---- タッチの検出 ----
  function setTouchMode(on) {
    if (touchMode === on && root.classList.contains('touch-ui') === on) return;
    touchMode = on;
    root.classList.toggle('touch-ui', on);
    for (const f of binds) f();
  }
  root.classList.toggle('touch-ui', touchMode);
  window.addEventListener('touchstart', () => setTouchMode(true), { passive: true, once: true });
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') setTouchMode(true);
    },
    { passive: true },
  );

  // ---- 言語が変わったら全部の文字を描き直す（進行・開いている画面はそのまま） ----
  function onLocale(l) {
    root.dataset.lang = l;
    for (const f of binds) f();
  }
  text.onChange(onLocale);
  root.dataset.lang = text.locale;
  root.dataset.screen = 'title';
  setConfirm(false);
  ui.setMuted(false);

  return ui;
}
