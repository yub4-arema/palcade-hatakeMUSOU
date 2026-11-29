// キーボード入力（タッチは ui.touch が持つ）。プレイ中だけ有効。
export function createInput({ target, handlers }) {
  const keys = new Set();
  const input = {
    enabled: false,
    // 移動ベクトル（キーボード + 呼び出し側が足すタッチ）
    move(out, touch) {
      let x = 0;
      let y = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
      if (touch) {
        x += touch.x;
        y += touch.y;
      }
      const l = Math.hypot(x, y);
      if (l > 1) {
        x /= l;
        y /= l;
      }
      out.x = x;
      out.y = y;
      return out;
    },
    clear() {
      keys.clear();
    },
  };

  const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  window.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.code === 'KeyM' && !ev.repeat) {
      handlers.onMute();
      return;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) {
      if (ev.metaKey) input.clear();
      return;
    }
    if (!input.enabled) {
      // プレイ以外でも Esc/P は main が扱う（解除）
      if ((ev.code === 'Escape' || ev.code === 'KeyP') && !ev.repeat) handlers.onPauseKey();
      return;
    }
    if (GAME_KEYS.has(ev.code)) ev.preventDefault();
    if (ev.code === 'Escape' || ev.code === 'KeyP') {
      if (!ev.repeat) handlers.onPauseKey();
      return;
    }
    if (ev.repeat) return;
    if (MOVE_KEYS.has(ev.code)) keys.add(ev.code);
    if (ev.code === 'Space') handlers.onPlaceDown();
    else if (ev.code === 'KeyQ') handlers.onSelect(-1);
    else if (ev.code === 'KeyE') handlers.onSelect(1);
    else if (ev.code === 'KeyX') handlers.onRemove();
    else if (ev.code.startsWith('Digit')) handlers.onSelectIndex(Number(ev.code.slice(5)) - 1);
  });
  window.addEventListener('keyup', (ev) => {
    keys.delete(ev.code);
  });
  window.addEventListener('blur', () => input.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) input.clear();
  });
  target.addEventListener('contextmenu', (ev) => {
    // 右クリックは撤去に使う（メニューは出さない）
    ev.preventDefault();
  });

  // マウス：カーソルの位置（画面の座標）。毎フレーム main がワールドの座標に直す
  input.mouse = { on: false, moved: false, x: 0, y: 0 };
  target.addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') return;
    input.mouse.on = true;
    input.mouse.moved = true;
    input.mouse.x = ev.clientX;
    input.mouse.y = ev.clientY;
  });
  target.addEventListener('pointerdown', (ev) => {
    if (!input.enabled) return;
    if (ev.pointerType === 'mouse') {
      input.mouse.on = true;
      input.mouse.moved = true;
      input.mouse.x = ev.clientX;
      input.mouse.y = ev.clientY;
      if (ev.button === 0) {
        ev.preventDefault();
        handlers.onPlaceDown();
      } else if (ev.button === 2) {
        ev.preventDefault();
        handlers.onRemove();
      }
    } else {
      // タッチ・ペン：タップしたマスを選ぶ（置くのは「置く」ボタン）
      ev.preventDefault();
      handlers.onTap(ev.clientX, ev.clientY);
    }
  });

  target.addEventListener(
    'wheel',
    (ev) => {
      if (!input.enabled) return;
      ev.preventDefault();
      if (ev.deltaY > 0) handlers.onSelect(1);
      else if (ev.deltaY < 0) handlers.onSelect(-1);
    },
    { passive: false },
  );

  return input;
}
