// キーボード入力（タッチは ui.touch が持つ）。プレイ中だけ有効。
export function createInput({ target, handlers }) {
  const keys = new Set();
  const input = {
    enabled: false,
    placeHeld: false,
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
      input.placeHeld = false;
    },
  };

  const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'KeyM' && !ev.repeat) {
      handlers.onMute();
      return;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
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
    if (ev.repeat && ev.code !== 'Space') {
      // 移動キーのリピートは keys に入っているので何もしない
      return;
    }
    keys.add(ev.code);
    if (ev.code === 'Space') {
      if (!input.placeHeld) {
        input.placeHeld = true;
        handlers.onPlaceDown();
      }
    } else if (ev.code === 'KeyQ') handlers.onSelect(-1);
    else if (ev.code === 'KeyE') handlers.onSelect(1);
    else if (ev.code === 'KeyX') handlers.onRemove();
    else if (ev.code.startsWith('Digit')) handlers.onSelectIndex(Number(ev.code.slice(5)) - 1);
  });
  window.addEventListener('keyup', (ev) => {
    keys.delete(ev.code);
    if (ev.code === 'Space') input.placeHeld = false;
  });
  window.addEventListener('blur', () => input.clear());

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
