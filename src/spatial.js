// 空間ハッシュ（近くのものを探す格子）
// セルごとに「連結リスト」を持つ。head[セル] と next[挿入番号] の型付き配列だけなので、
// clear() は head を埋め直すだけ、insert() は配列を作らない。
// 毎フレーム clear() → insert() を全員ぶん → forEach / nearest で調べる、という使い方を想定する。

export class SpatialHash {
  constructor(cellSize, worldW, worldH) {
    this.cell = cellSize;
    this.inv = 1 / cellSize;
    this.cols = Math.max(1, Math.ceil(worldW / cellSize));
    this.rows = Math.max(1, Math.ceil(worldH / cellSize));
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
    this.next = new Int32Array(1024);
    this.objs = [];
    this.count = 0;
  }

  clear() {
    this.head.fill(-1);
    // 古い参照を残さない（配列の長さは保ったまま null で上書き）
    const objs = this.objs;
    for (let i = 0, n = this.count; i < n; i++) objs[i] = null;
    this.count = 0;
  }

  _col(x) {
    const c = Math.floor(x * this.inv);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  _row(y) {
    const c = Math.floor(y * this.inv);
    return c < 0 ? 0 : c >= this.rows ? this.rows - 1 : c;
  }

  // obj.x, obj.y の位置に入れる。マップの外は端のセルに入る
  insert(obj) {
    const i = this.count++;
    if (i >= this.next.length) {
      const bigger = new Int32Array(this.next.length * 2);
      bigger.set(this.next);
      this.next = bigger;
    }
    const c = this._row(obj.y) * this.cols + this._col(obj.x);
    this.next[i] = this.head[c];
    this.head[c] = i;
    this.objs[i] = obj;
  }

  // 円 (x,y,r) に重なるセルにいる obj ごとに fn(obj)。距離は呼び出し側で確かめる
  forEach(x, y, r, fn) {
    const c0 = this._col(x - r), c1 = this._col(x + r);
    const r0 = this._row(y - r), r1 = this._row(y + r);
    const { head, next, objs, cols } = this;
    for (let cy = r0; cy <= r1; cy++) {
      const base = cy * cols;
      for (let cx = c0; cx <= c1; cx++) {
        for (let i = head[base + cx]; i !== -1; i = next[i]) fn(objs[i]);
      }
    }
  }

  // 中心距離が r 以内で最も近いもの（なければ null）。filterFn(obj) が false のものは除く
  nearest(x, y, r, filterFn) {
    const c0 = this._col(x - r), c1 = this._col(x + r);
    const r0 = this._row(y - r), r1 = this._row(y + r);
    const { head, next, objs, cols } = this;
    let best = null;
    let bestD2 = r * r;
    for (let cy = r0; cy <= r1; cy++) {
      const base = cy * cols;
      for (let cx = c0; cx <= c1; cx++) {
        for (let i = head[base + cx]; i !== -1; i = next[i]) {
          const o = objs[i];
          const dx = o.x - x, dy = o.y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 > bestD2) continue;
          if (filterFn && !filterFn(o)) continue;
          best = o;
          bestD2 = d2;
        }
      }
    }
    return best;
  }

  // 円の中の数（filterFn 省略で全部）。足し算だけなので確保なし
  countWithin(x, y, r, filterFn) {
    const c0 = this._col(x - r), c1 = this._col(x + r);
    const r0 = this._row(y - r), r1 = this._row(y + r);
    const { head, next, objs, cols } = this;
    const r2 = r * r;
    let n = 0;
    for (let cy = r0; cy <= r1; cy++) {
      const base = cy * cols;
      for (let cx = c0; cx <= c1; cx++) {
        for (let i = head[base + cx]; i !== -1; i = next[i]) {
          const o = objs[i];
          const dx = o.x - x, dy = o.y - y;
          if (dx * dx + dy * dy > r2) continue;
          if (filterFn && !filterFn(o)) continue;
          n++;
        }
      }
    }
    return n;
  }
}
