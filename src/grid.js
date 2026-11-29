// マス目・設置物の占有・流れ場（敵の道）
//
// 流れ場は 2 つ。どちらも「畑の 8×8 マス全部を距離 0」とした 8 方向のダイクストラ（斜めは √2、角抜けなし）。
//   A: 森と solid な設置物を通れない道（ふつうの敵）。畑へ届かないマスは Infinity。
//   B: solid な設置物のマスを BREAK_COST 倍の重いマスとして通れる道（壊す役・囲まれたときの敵）。森は通れない。
// 距離 d[v] は「v から畑までの重み付き距離」。v を通る重さ（v の重み × 歩幅）を v 側に数える。
//   → 畑のマスの solid は無視して 0 から広げられる。
//
// 角抜けなし: 斜めに進めるのは、角を作る 2 つのマスがどちらも「空いている（森でも solid でもない）」ときだけ。
//
// 敵の向き (dirA / dirB): 今いるマスから最もよい隣マスへ向かう単位ベクトル。
//   - 開けた場所では隣マスの方向（8 方向）にまっすぐ進む（マスの中心へ寄せない。敵がばらけて見える）
//   - 次のマスの横が壁・森のときは、通路の中央へ寄ってから進む（円が壁の角に引っかからない）

import { TILE, MAP_W, MAP_H, FOREST, FIELD, BREAK_COST } from './config.js';

const SQRT2 = Math.SQRT2;
const HALF = TILE / 2;

// 8 方向（最初の 4 つが縦横、あとの 4 つが斜め）
const DX = new Int8Array([1, -1, 0, 0, 1, 1, -1, -1]);
const DY = new Int8Array([0, 0, 1, -1, 1, -1, 1, -1]);
const LEN = new Float32Array([1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2]);

export const DEFAULT_WALL_R = 6.5; // dirA / dirB の通路寄せに使う既定の半径（敵 wallR の最大）

export class Grid {
  constructor() {
    this.W = MAP_W;
    this.H = MAP_H;
    const n = MAP_W * MAP_H;

    this.forest = new Uint8Array(n); // 森
    this.solid = new Uint8Array(n); // solid な設置物がある
    this.block = new Uint8Array(n); // 森 or solid（敵も農家も通れない）
    this.field = new Uint8Array(n); // 畑のマス
    this.structs = new Array(n).fill(null);

    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const i = ty * MAP_W + tx;
        if (tx < FOREST || ty < FOREST || tx >= MAP_W - FOREST || ty >= MAP_H - FOREST) {
          this.forest[i] = 1;
          this.block[i] = 1;
        }
        if (tx >= FIELD.x0 && tx < FIELD.x0 + FIELD.w && ty >= FIELD.y0 && ty < FIELD.y0 + FIELD.h) {
          this.field[i] = 1;
        }
      }
    }

    this.version = 0;
    this.dirty = true;
    this.enclosed = false; // A で畑の外のどこからも畑へ届かない（畑が囲まれた）とき true

    this.distAArr = new Float32Array(n);
    this.distBArr = new Float32Array(n);

    // ダイクストラの作業領域（使い回す）
    this._done = new Uint8Array(n);
    const cap = n * 9 + 64;
    this._hk = new Float32Array(cap); // ヒープのキー
    this._hv = new Int32Array(cap); // ヒープの値（マス番号）
    this._hn = 0;

    // 通路寄せの向き決めで使う（タイブレーク用の畑の中心・マス単位）
    this._fcx = FIELD.x0 + FIELD.w / 2;
    this._fcy = FIELD.y0 + FIELD.h / 2;

    this.updateFlow();
  }

  // ---- マスの問い合わせ ----
  worldToTile(v) { return Math.floor(v / TILE); }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H; }
  isForest(tx, ty) { return tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H || this.forest[ty * MAP_W + tx] === 1; }
  inFieldTile(tx, ty) { return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && this.field[ty * MAP_W + tx] === 1; }
  structAt(tx, ty) { return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H ? this.structs[ty * MAP_W + tx] : null; }
  isSolid(tx, ty) { return tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H || this.block[ty * MAP_W + tx] === 1; }
  isSolidStruct(tx, ty) { return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && this.solid[ty * MAP_W + tx] === 1; }

  // ---- 設置物の出し入れ ----
  // s は {tx, ty, solid} を持つ。同じマスにほかの設置物があれば置き換える。置けたら true
  place(s) {
    const tx = s.tx, ty = s.ty;
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * MAP_W + tx;
    if (this.forest[i]) return false;
    const old = this.structs[i];
    if (old && old !== s) this._clearCell(i);
    this.structs[i] = s;
    const sol = s.solid ? 1 : 0;
    if (this.solid[i] !== sol) {
      this.solid[i] = sol;
      this.block[i] = sol; // 森でないマスだけここに来る
      this._changed();
    }
    return true;
  }

  // 取り除けたら true。マスに入っているのが s でなければ何もしない
  remove(s) {
    const tx = s.tx, ty = s.ty;
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * MAP_W + tx;
    if (this.structs[i] !== s) return false;
    this._clearCell(i);
    return true;
  }

  _clearCell(i) {
    this.structs[i] = null;
    if (this.solid[i]) {
      this.solid[i] = 0;
      this.block[i] = this.forest[i];
      this._changed();
    }
  }

  _changed() {
    this.version++;
    this.dirty = true;
  }

  // ---- 流れ場 ----
  // dirty のときだけ A と B を計算し直す。計算したら true
  updateFlow() {
    if (!this.dirty) return false;
    this.dirty = false;
    this._flow(this.distAArr, false);
    this._flow(this.distBArr, true);
    return true;
  }

  distA(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return Infinity;
    return this.distAArr[ty * MAP_W + tx];
  }

  distB(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return Infinity;
    return this.distBArr[ty * MAP_W + tx];
  }

  // ヒープ（最小）
  _push(key, v) {
    const hk = this._hk, hv = this._hv;
    let i = this._hn++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hk[p] <= key) break;
      hk[i] = hk[p];
      hv[i] = hv[p];
      i = p;
    }
    hk[i] = key;
    hv[i] = v;
  }

  // 最小の値を取り出す（キーは this._popKey に）
  _pop() {
    const hk = this._hk, hv = this._hv;
    const top = hv[0];
    this._popKey = hk[0];
    const n = --this._hn;
    if (n > 0) {
      const key = hk[n], v = hv[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= key) break;
        hk[i] = hk[c];
        hv[i] = hv[c];
        i = c;
      }
      hk[i] = key;
      hv[i] = v;
    }
    return top;
  }

  _flow(dist, breakable) {
    const W = MAP_W, H = MAP_H;
    const { forest, solid, block, field, _done: done } = this;
    dist.fill(Infinity);
    done.fill(0);
    this._hn = 0;

    // 畑のマスが距離 0。A は solid の畑マスを通れないので種にしない。B は solid も種にする（無視）
    for (let i = 0, n = W * H; i < n; i++) {
      if (field[i] && (breakable || !solid[i])) {
        dist[i] = 0;
        this._push(0, i);
      }
    }

    let reachedOutside = false;
    while (this._hn > 0) {
      const u = this._pop();
      if (done[u]) continue;
      done[u] = 1;
      const du = dist[u];
      const ux = u % W, uy = (u - ux) / W;
      if (!breakable && !field[u]) reachedOutside = true;

      for (let k = 0; k < 8; k++) {
        const vx = ux + DX[k], vy = uy + DY[k];
        if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
        const v = vy * W + vx;
        if (done[v] || forest[v]) continue;
        if (!breakable && solid[v]) continue;
        if (k >= 4 && (block[uy * W + vx] || block[vy * W + ux])) continue; // 角抜けなし
        const nd = du + LEN[k] * (breakable && solid[v] ? BREAK_COST : 1);
        if (nd < dist[v]) {
          dist[v] = nd;
          this._push(dist[v], v);
        }
      }
    }
    if (!breakable) this.enclosed = !reachedOutside;
  }

  // ---- 敵の向き ----
  // 世界座標 (wx,wy) から、最もよい隣マスへ向かう単位ベクトルを out{x,y} に書く。
  // 畑へ届かない（Infinity）なら false。畑のマスの中（距離 0）なら (0,0) を書いて true（その場にとどまる）。
  // r は敵の wallR（通路寄せの余裕の計算に使う。省略で 6.5）
  dirA(wx, wy, out, r = DEFAULT_WALL_R) { return this._dir(this.distAArr, false, wx, wy, out, r); }
  dirB(wx, wy, out, r = DEFAULT_WALL_R) { return this._dir(this.distBArr, true, wx, wy, out, r); }

  _dir(dist, breakable, wx, wy, out, r) {
    const W = MAP_W, H = MAP_H;
    const tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
    const t = ty * W + tx;
    const d = dist[t];
    if (d === Infinity) return false;
    if (d === 0) {
      out.x = 0;
      out.y = 0;
      return true;
    }

    const block = this.block;
    const wt = breakable && this.solid[t] ? BREAK_COST : 1;
    const fcx = this._fcx, fcy = this._fcy;
    let bestK = -1;
    let bestScore = Infinity;
    for (let k = 0; k < 8; k++) {
      const nx = tx + DX[k], ny = ty + DY[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const dn = dist[ny * W + nx];
      if (dn === Infinity) continue;
      if (k >= 4 && (block[ty * W + nx] || block[ny * W + tx])) continue; // 角を斜めに切らない
      // 同じ距離の道が並ぶとき、畑の中心へ近いほうを選ぶ（まっすぐな道になる）
      const ex = nx + 0.5 - fcx, ey = ny + 0.5 - fcy;
      const score = dn + LEN[k] * wt + 0.002 * Math.sqrt(ex * ex + ey * ey);
      if (score < bestScore) {
        bestScore = score;
        bestK = k;
      }
    }
    if (bestK < 0) return false;

    const ndx = DX[bestK], ndy = DY[bestK];
    if (bestK >= 4) {
      out.x = ndx * Math.SQRT1_2;
      out.y = ndy * Math.SQRT1_2;
      return true;
    }

    // 縦横の移動: 次のマスの横（今のマスの横も）が壁なら、通路の中央へ寄ってから進む
    const slack = Math.max(0.5, HALF - r); // 1 マス幅の通路で円が横にずれられる量
    let lateral, sideX, sideY;
    if (ndx !== 0) {
      lateral = wy - (ty + 0.5) * TILE; // 進む向きと直角方向のずれ
      const s = lateral >= 0 ? 1 : -1;
      sideX = tx; sideY = ty + s;
      const sx2 = tx + ndx;
      const blocked = block[sideY * W + sideX] || block[sideY * W + sx2];
      if (blocked) {
        const need = Math.abs(lateral) - slack * 0.5;
        if (need > 0) {
          const fwd = Math.max(0, 1 - need * 0.5);
          const lx = -s;
          const len = Math.sqrt(fwd * fwd + 1);
          out.x = (ndx * fwd) / len;
          out.y = lx / len;
          return true;
        }
      }
    } else {
      lateral = wx - (tx + 0.5) * TILE;
      const s = lateral >= 0 ? 1 : -1;
      sideX = tx + s; sideY = ty;
      const sy2 = ty + ndy;
      const blocked = block[sideY * W + sideX] || block[sy2 * W + sideX];
      if (blocked) {
        const need = Math.abs(lateral) - slack * 0.5;
        if (need > 0) {
          const fwd = Math.max(0, 1 - need * 0.5);
          const len = Math.sqrt(fwd * fwd + 1);
          out.x = -s / len;
          out.y = (ndy * fwd) / len;
          return true;
        }
      }
    }
    out.x = ndx;
    out.y = ndy;
    return true;
  }

  // ---- 円の当たり ----
  // 円が森・solid な設置物に重なっているか
  collidesCircle(x, y, r) {
    const W = MAP_W, block = this.block;
    const tx0 = Math.floor((x - r) / TILE), tx1 = Math.floor((x + r) / TILE);
    const ty0 = Math.floor((y - r) / TILE), ty1 = Math.floor((y + r) / TILE);
    const lim = r * r - 1e-3;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && !block[ty * W + tx]) continue;
        const l = tx * TILE, t = ty * TILE;
        const cx = x < l ? l : x > l + TILE ? l + TILE : x;
        const cy = y < t ? t : y > t + TILE ? t + TILE : y;
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy < lim) return true;
      }
    }
    return false;
  }

  // 円 (x,y,r) を (dx,dy) 動かす。森と solid な設置物に軸ごとに押し戻された結果を out{x,y,hitX,hitY} に書く。
  // 横→縦の順に動かし、角に当たったときは円の形ぶんだけ押し戻される（壁に沿ってすべる）。
  // すでに壁に重なっているとき（すぐ上に設置された等）は、近い側へ押し出す。
  moveCircle(x, y, dx, dy, r, out) {
    let hitX = false, hitY = false;
    const big = Math.max(Math.abs(dx), Math.abs(dy));
    // すり抜け防止: 1 回の移動を 6 ドット以下に分ける（ふつうは 1 回）
    const steps = big > 6 ? Math.ceil(big / 6) : 1;
    const sx = dx / steps, sy = dy / steps;
    for (let s = 0; s < steps; s++) {
      const nx = this._pushAxis(x, y, x + sx, r, true);
      if (nx !== x + sx) hitX = true;
      x = nx;
      const ny = this._pushAxis(y, x, y + sy, r, false);
      if (ny !== y + sy) hitY = true;
      y = ny;
    }
    out.x = x;
    out.y = y;
    out.hitX = hitX;
    out.hitY = hitY;
    return out;
  }

  // 1 軸ぶん動かして押し戻す。horizontal: true なら a=x, b=y（x を a→na に動かす）。押し戻したあとの a を返す
  _pushAxis(a, b, na, r, horizontal) {
    const W = MAP_W, block = this.block;
    const lo = (a < na ? a : na) - r, hi = (a < na ? na : a) + r;
    const b0 = Math.floor((b - r) / TILE), b1 = Math.floor((b + r) / TILE);
    const a0 = Math.floor(lo / TILE), a1 = Math.floor(hi / TILE);
    const r2 = r * r;
    const lim = r2 - 1e-3;
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (let ib = b0; ib <= b1; ib++) {
        for (let ia = a0; ia <= a1; ia++) {
          const tx = horizontal ? ia : ib, ty = horizontal ? ib : ia;
          if (tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && !block[ty * W + tx]) continue;
          // タイルの範囲（a 軸 / b 軸）
          const ta = ia * TILE, tb = ib * TILE;
          const cb = b < tb ? tb : b > tb + TILE ? tb + TILE : b;
          const db = b - cb;
          const ca = na < ta ? ta : na > ta + TILE ? ta + TILE : na;
          const da = na - ca;
          if (da * da + db * db >= lim) continue;
          // 押し出す側: 動く前の位置がタイルの中心より手前なら手前側へ、奥なら奥側へ
          const h = Math.sqrt(Math.max(0, r2 - db * db));
          if (a < ta + HALF) na = ta - h;
          else na = ta + TILE + h;
          changed = true;
        }
      }
      if (!changed) break;
    }
    return na;
  }
}
