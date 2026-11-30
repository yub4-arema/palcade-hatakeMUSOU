// ハタケ無双 / Farm Fortress — スプライト（コードで描いた仮のドット絵と、画像への差し替え）
//
// ・docs/image-requests.md の名前・ドット数・コマ数どおりに、起動時に一度だけ描く（横1列のスプライトシート）。
// ・assets/sprites/manifest.json に載った名前だけ、届いた画像（fetch → createImageBitmap）に差し替える。
// ・絵は 1 ドット単位で描く。動くものは右向き、足元アンカー、影は描かない（影は render.js が描く）。

// ============================================================
// ピクセルバッファ（canvas を使わずに RGBA を直接書く。node でも絵を確かめられる）
// ============================================================
class Pix {
  constructor(w, h, wrap) {
    this.w = w;
    this.h = h;
    this.wrap = !!wrap; // true なら端でぐるっと回る（繋ぎ目のないタイル用）
    this.d = new Uint8ClampedArray(w * h * 4);
  }

  /** 1 ドット。c は 0xRRGGBB。c<0 で消す */
  px(x, y, c) {
    const w = this.w;
    const h = this.h;
    x = Math.floor(x);
    y = Math.floor(y);
    if (this.wrap) {
      x = ((x % w) + w) % w;
      y = ((y % h) + h) % h;
    } else if (x < 0 || y < 0 || x >= w || y >= h) return this;
    const i = (y * w + x) * 4;
    const d = this.d;
    if (c < 0) {
      d[i + 3] = 0;
      return this;
    }
    d[i] = (c >> 16) & 255;
    d[i + 1] = (c >> 8) & 255;
    d[i + 2] = c & 255;
    d[i + 3] = 255;
    return this;
  }

  /** (x,y) が不透明か */
  has(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.d[(y * this.w + x) * 4 + 3] > 0;
  }

  /** 色を数値で読む（透明は -1） */
  get(x, y) {
    if (!this.has(x, y)) return -1;
    const i = (y * this.w + x) * 4;
    return (this.d[i] << 16) | (this.d[i + 1] << 8) | this.d[i + 2];
  }

  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
    return this;
  }

  clear(x, y, w, h) {
    return this.rect(x, y, w, h, -1);
  }

  hl(x, y, len, c) {
    return this.rect(x, y, len, 1, c);
  }

  vl(x, y, len, c) {
    return this.rect(x, y, 1, len, c);
  }

  /** 四隅を 1 ドット欠いた矩形（角の丸い塊） */
  blob(x, y, w, h, c) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const cornerX = i === 0 || i === w - 1;
        const cornerY = j === 0 || j === h - 1;
        if (cornerX && cornerY && w > 2 && h > 2) continue;
        this.px(x + i, y + j, c);
      }
    }
    return this;
  }

  /** 楕円（cx, cy は「ドットの境目」の座標。例: cx=8 は 7 と 8 の間） */
  ell(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, c);
      }
    }
    return this;
  }

  /** 線（t ドット角の筆） */
  line(x0, y0, x1, y1, c, t = 1) {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.rect(x0, y0, t, t, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
    return this;
  }

  /** 多角形（pts = [x0,y0,x1,y1,...]。ドット中心で内外判定） */
  poly(pts, c) {
    let minX = 1e9;
    let maxX = -1e9;
    let minY = 1e9;
    let maxY = -1e9;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]);
      maxX = Math.max(maxX, pts[i]);
      minY = Math.min(minY, pts[i + 1]);
      maxY = Math.max(maxY, pts[i + 1]);
    }
    const n = pts.length / 2;
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
        const cx = x + 0.5;
        const cy = y + 0.5;
        let inside = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = pts[i * 2];
          const yi = pts[i * 2 + 1];
          const xj = pts[j * 2];
          const yj = pts[j * 2 + 1];
          if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.px(x, y, c);
      }
    }
    return this;
  }

  /** 文字の絵。'.' と ' ' は透明。pal は 文字 → 色 */
  art(ox, oy, rows, pal) {
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '.' || ch === ' ') continue;
        const c = pal[ch];
        if (c !== undefined) this.px(ox + i, oy + j, c);
      }
    }
    return this;
  }

  /** 透明なマスで、上下左右のどれかが不透明なら輪郭色を置く */
  outline(c) {
    const w = this.w;
    const h = this.h;
    const a = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) a[i] = this.d[i * 4 + 3] ? 1 : 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (a[y * w + x]) continue;
        if ((x > 0 && a[y * w + x - 1]) || (x < w - 1 && a[y * w + x + 1]) || (y > 0 && a[(y - 1) * w + x]) || (y < h - 1 && a[(y + 1) * w + x])) {
          this.px(x, y, c);
        }
      }
    }
    return this;
  }

  /** from の色のドットだけ to に塗り替える（範囲つき） */
  repaint(x, y, w, h, from, to) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (this.get(i, j) === from) this.px(i, j, to);
    return this;
  }

  /** 別の Pix の不透明なドットを重ねる */
  blit(src, ox, oy) {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c >= 0) this.px(ox + x, oy + y, c);
      }
    }
    return this;
  }
}

// 乱数（絵の中の散らし模様用。いつも同じ並びになる）
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ============================================================
// 共通の色
// ============================================================
const OL = 0x2b1a2f; // 濃い輪郭線
const WHITE = 0xffffff;
const WOOD_L = 0xe8b569;
const WOOD = 0xc98d4a;
const WOOD_D = 0x8a5628;
const STEEL_L = 0xe6edf7;
const STEEL = 0xaab4c8;
const STEEL_D = 0x6b7690;
const GREEN = 0x44c24c;
const GREEN_D = 0x24913a;
const GREEN_L = 0x86e872;
const RED = 0xe8453c;
const RED_D = 0xa8282f;
const ORANGE = 0xff8a1e;
const ORANGE_D = 0xcf5a10;
const ORANGE_L = 0xffb94f;
const YELLOW = 0xffe36a;
const SOIL = 0xa8693b;

// ============================================================
// 絵（1 コマずつ描く関数。p は w×h の Pix、f はコマ番号）
// ============================================================
function paintGem(p, f, base, light, dark) {
  const n = p.w;
  const m = n - 2; // 輪郭を除いた大きさ
  const k = Math.round(m / 4);
  for (let r = 0; r < m; r++) {
    const d = Math.min(r, m - 1 - r);
    const width = m - 2 * Math.max(0, k - d);
    const x0 = 1 + (m - width) / 2;
    for (let i = 0; i < width; i++) {
      let c = base;
      if (r < m * 0.45 && i < width * 0.55) c = light;
      else if (r >= m * 0.6 && i >= width * 0.4) c = dark;
      p.px(x0 + i, 1 + r, f ? (c === base ? light : c === dark ? base : WHITE) : c);
    }
  }
  p.outline(OL);
  // キラッ：コマ1 は白い十字がのびる
  const cx = Math.max(1, Math.round(n * 0.33));
  const cy = cx;
  const arm = n >= 10 ? 2 : 1;
  p.px(cx, cy, WHITE);
  if (f) {
    for (let i = 1; i <= arm; i++) {
      p.px(cx - i, cy, WHITE);
      p.px(cx + i, cy, WHITE);
      p.px(cx, cy - i, WHITE);
      p.px(cx, cy + i, WHITE);
    }
  }
}

// ---- トウモロコシ砲台（コード描画。台座＋8方向の砲身） ----
// 方向の番号：0=右 1=右下 2=下 3=左下 4=左 5=左上 6=上 7=右上（画面の y は下向き）
const CORN_DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const CORN_PAL = {
  normal: { body: 0xffcf3a, light: 0xfff29a, dark: 0xe09a1c, kern: 0xfff6c2, kernD: 0xc9861a, husk: 0x44c24c, huskL: 0x86e872, huskD: 0x24913a, muz: 0xaab4c8, muzL: 0xe6edf7, muzD: 0x6b7690 },
  evo: { body: 0xe8453c, light: 0xff8a7a, dark: 0xa8282f, kern: 0xffffff, kernD: 0xffd9cf, husk: 0xffd23f, huskL: 0xfff29a, huskD: 0xcf8f10, muz: 0xffc83a, muzL: 0xfff29a, muzD: 0xb87a10 },
};
/** 砲身を (px,py) を軸に dir の向きで描く。len は前への長さ */
function paintCornBarrel(p, px, py, dir, evo, len = 8.5) {
  const P = evo ? CORN_PAL.evo : CORN_PAL.normal;
  const d = CORN_DIRS[dir];
  const dl = Math.hypot(d[0], d[1]);
  const ux = d[0] / dl;
  const uy = d[1] / dl;
  // 光の当たる側（上・左上）を +v にする
  let nx = -uy;
  let ny = ux;
  if (ny > 0.01 || (Math.abs(ny) <= 0.01 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  const bodyEnd = len - 2.5;
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const rx = x + 0.5 - px;
      const ry = y + 0.5 - py;
      const u = rx * ux + ry * uy;
      const v = rx * nx + ry * ny;
      const av = Math.abs(v);
      let c = -1;
      if (u >= bodyEnd && u <= len && av <= 3.6) {
        // 砲口の金属の輪と穴
        if (u >= len - 1.2 && av <= 1.6) c = OL;
        else c = v > 1.4 ? P.muzL : v < -1.4 ? P.muzD : P.muz;
      } else if (u >= -2.5 && u < bodyEnd && av <= 3.1 - Math.max(0, -1.5 - u) * 0.4) {
        // 実（粒の並び）
        const iu = Math.floor(u + 20);
        const iv = Math.floor(v + 20.5);
        const kernel = (iu + (iv >> 1)) % 2 === 0 && iv % 2 === 0;
        if (v > 1.3) c = kernel ? P.kern : P.light;
        else if (v < -1.3) c = kernel ? P.body : P.dark;
        else c = kernel ? P.kern : P.body;
        if (!kernel && av <= 1.3 && (iu + iv) % 3 === 0) c = P.kernD;
      } else if (u >= -7 && u < -1.5) {
        // 後ろの皮（葉）：先が広がる
        const w = 2.2 + (-1.5 - u) * 0.55;
        if (av <= w && !(av > 1.2 && av < 2.1 && u < -5)) c = v > 0.8 ? P.huskL : v < -0.8 ? P.huskD : P.husk;
      }
      if (c >= 0) p.px(x, y, c);
    }
  }
}
/** 台座（木の回転台＋鉄の帯）。高さ 10 */
function paintCornBase(p, oy, evo) {
  const band = evo ? 0xffc83a : STEEL_D;
  const bandL = evo ? 0xfff29a : STEEL;
  // 側面
  p.rect(2, oy + 4, 12, 5, WOOD);
  for (let x = 3; x < 14; x += 3) p.vl(x, oy + 4, 5, WOOD_D);
  p.hl(2, oy + 6, 12, band);
  p.hl(3, oy + 6, 3, bandL);
  p.hl(2, oy + 8, 12, WOOD_D);
  // 上の面（楕円）
  p.ell(7.5, oy + 3.5, 6.5, 2.8, WOOD_L);
  p.ell(7.5, oy + 3.5, 4, 1.6, WOOD);
  p.rect(6, oy + 2, 4, 3, 0x5b3a1a);
  p.rect(7, oy + 2, 2, 1, WOOD_D);
  if (evo) {
    p.px(2, oy + 3, 0xffc83a);
    p.px(13, oy + 3, 0xffc83a);
  }
  p.outline(OL);
}
function paintCornTurret(p, evo) {
  const base = new Pix(16, 10);
  paintCornBase(base, 0, evo);
  p.blit(base, 0, 10);
  const b = new Pix(16, 20);
  paintCornBarrel(b, 7.5, 9.5, 0, evo, 8);
  b.outline(OL);
  p.blit(b, 0, 0);
}

const PAINT = {
  // ---- 農家 ----
  player(p, f) {
    const pal = { Y: YELLOW, y: 0xf2b52e, d: 0xb97a1c, r: RED, s: 0xffd0a0, S: 0xe69a6c, e: OL, h: 0x7a4a2a, b: 0x3f80e6, B: 0x2a56ab, n: 0x7a4a2a };
    const rows = [
      '................',
      '.....dYYYYd.....',
      '....dYYYYYYyd...',
      '....yrrrrrrry...',
      '..ddYYYYYYYYYdd.',
      '...ddyyyyyyyyd..',
      '.....SSSSSSSS...',
      '....hsssssesssS.',
      '......sssssss...',
      '....rrbrrbrr....',
      '...rrbYbbYbrr...',
      '...ssbbbbbbss...',
      '.....bbbBBbbb...',
      '.....bbb.bbb....',
      '....nnnn.nnnn...',
      '................',
    ];
    if (f) {
      rows[11] = '..ss.bbbbbb.ss..';
      rows[13] = '....bbb...bbb...';
      rows[14] = '...nnnn...nnnn..';
    }
    p.art(0, 0, rows, pal);
    p.outline(OL);
  },

  // ---- 村民 ----
  villager(p, f) {
    const pal = { Y: 0xf4f0e0, y: 0xcfc6a8, d: 0x9a9078, r: 0xe08a2e, s: 0xffd0a0, S: 0xe69a6c, e: OL, h: 0x7a4a2a, b: 0x4a9a52, B: 0x2f6a38, n: 0x6a4a2a };
    const rows = [
      '................',
      '.....dYYYYd.....',
      '....dYYYYYYyd...',
      '....yrrrrrrry...',
      '..ddYYYYYYYYYdd.',
      '...ddyyyyyyyyd..',
      '.....SSSSSSSS...',
      '....hsssssesssS.',
      '......sssssss...',
      '....rrbrrbrr....',
      '...rrbYbbYbrr...',
      '...ssbbbbbbss...',
      '.....bbbBBbbb...',
      '.....bbb.bbb....',
      '....nnnn.nnnn...',
      '................',
    ];
    if (f) {
      rows[11] = '..ss.bbbbbb.ss..';
      rows[13] = '....bbb...bbb...';
      rows[14] = '...nnnn...nnnn..';
    }
    p.art(0, 0, rows, pal);
    p.outline(OL);
  },
  villager_house(p) {
    const pal = { R: 0xe8573a, r: 0xa8302a, k: 0x8a8a96, W: 0xf6e6bc, w: 0xd2bc86, B: 0x7ec8ff, D: 0x8a5628, d: 0x5b3a1c, c: 0xa0a6b0, C: 0x6f7686 };
    const rows = [
      '................',
      '..........kk....',
      '.......rr.kk.rr.',
      '......rRRrrRRr..',
      '.....rRRRRRRRRr.',
      '....rRRRRRRRRRRr',
      '...rRRRRRRRRRRRr',
      '..rRRRRRRRRRRRRr',
      '..rrrrrrrrrrrrrr',
      '...wWWWWWWWWWWw.',
      '...wWWWWWWWWWWw.',
      '...wWBBWWWDDDWw.',
      '...wWBBWWWDDDWw.',
      '...wWWWWWWDDdWw.',
      '...wWWWWWWDDDWw.',
      '..cccccccccccccc',
      '..CCCCCCCCCCCCCC',
      '................',
    ];
    p.art(0, 0, rows, pal);
    p.outline(OL);
  },

  // ---- 敵 ----
  boar(p, f) {
    const F = 0x8f5b3a;
    const Fl = 0xb47a4c;
    const D = 0x5b3522;
    const P = 0xf6a5a5;
    const T = 0xfff3d2;
    const H = 0x2e1c16;
    // 脚（組になって交互に動く）
    p.rect(3, 9, 2, f ? 1 : 2, D);
    p.rect(5, 9, 2, f ? 2 : 1, D);
    p.rect(8, 9, 2, f ? 1 : 2, D);
    p.rect(10, 9, 2, f ? 2 : 1, D);
    for (const x of f ? [5, 10] : [3, 8]) p.hl(x, 10, 2, H);
    // 体・背中のたてがみ
    p.blob(1, 3, 10, 6, F);
    p.hl(2, 8, 8, D);
    p.hl(3, 4, 5, Fl);
    p.px(2, 5, Fl);
    for (const x of [2, 4, 6, 8]) p.px(x, 2, D);
    p.hl(3, 3, 6, D);
    // 頭（体より明るい）
    p.blob(9, 3, 6, 6, Fl);
    p.rect(10, 1, 2, 2, D);
    p.px(12, 2, D);
    p.px(11, 5, WHITE);
    p.px(12, 5, H);
    p.hl(11, 4, 2, D);
    p.rect(13, 6, 2, 3, P);
    p.px(14, 7, 0xc86e72);
    p.px(12, 8, D);
    // 牙
    p.px(13, 9, T);
    p.px(14, 9, T);
    p.px(15, 8, T);
    p.outline(OL);
  },

  crow(p, f) {
    const B = 0x3b3b5e;
    const b = 0x64649a;
    const k = 0x1c1c34;
    const Y = 0xffb52e;
    const Y2 = 0xd97d12;
    // 尾
    p.rect(1, 6, 3, 2, k);
    p.px(1, 5, k);
    p.px(0, 7, -1);
    // 胴・頭
    p.ell(7, 6.5, 4.6, 2.9, B);
    p.ell(10.2, 5, 2.4, 2.4, B);
    p.hl(5, 5, 4, b);
    // くちばし・目
    p.px(12, 5, Y);
    p.px(12, 6, Y2);
    p.px(11, 6, Y);
    p.px(10, 4, WHITE);
    p.px(11, 4, k);
    // はばたき（コマ0＝上、コマ1＝下）
    const wing = f ? [[4, 7, 5], [4, 8, 5], [5, 9, 3], [6, 10, 2]] : [[6, 1, 2], [5, 2, 4], [4, 3, 5], [4, 4, 4]];
    for (const [x, y, len] of wing) {
      p.hl(x, y, len, 0x4e4e82);
      p.px(x, y, b);
    }
    if (!f) p.px(7, 5, 0x4e4e82);
    p.outline(OL);
  },

  mole(p, f) {
    const G = 0x7d6c94;
    const g = 0xa492bc;
    const D = 0x54476a;
    const N = 0xff8fae;
    const C = 0xffe3b4;
    // 後ろ足
    p.rect(f ? 3 : 2, 10, 3, 1, D);
    // 体・頭
    p.ell(6.5, 7, 5.2, 3.7, G);
    p.ell(9.4, 6.4, 3, 2.6, G);
    p.hl(3, 4, 5, g);
    p.px(2, 5, g);
    p.px(5, 3, D);
    p.px(6, 3, D);
    // 鼻・目
    p.rect(11, 6, 2, 2, N);
    p.px(12, 6, 0xffc0d0);
    p.px(9, 5, OL);
    // 前足（大きな爪）
    const dx = f ? 1 : 0;
    p.rect(8 + dx, 9, 3, 2, C);
    p.px(8 + dx, 10, 0xe0b080);
    p.px(11 + dx, 10, C);
    p.px(11 + dx, 9, C);
    p.px(10 + dx, 9, 0xe0b080);
    p.outline(OL);
  },

  beaver(p, f) {
    const pal = { H: 0xcd8446, B: 0xa8622e, b: 0xdc9450, D: 0x5a3318, d: 0x93603a, L: 0xeac58c, M: 0xe8bf86, N: OL, E: OL, W: WHITE };
    const rows = [
      '................',
      '.........DD.....',
      '....bbbbbDDHH...',
      '...bBBBBBBHHHH..',
      'DDDBBBBBBBHHHEH.',
      'DdDBBBBBBBHHHEH.',
      'DDdBBBBBBBHHMMN.',
      'dDDBBBBBBBHHMMM.',
      'DdDLLLLLLBBBBWW.',
      '.dDLLLLLLLBBBWW.',
      f ? '.....DD....DD...' : '....DD....DD....',
      '................',
    ];
    p.art(0, 0, rows, pal);
    p.px(15, 9, -1);
    p.outline(OL);
  },

  turnip_ghost(p, f) {
    const W = 0xfdf8ff;
    const S = 0xd6cbee;
    const P = 0xe48cf2;
    const Pd = 0xb460d8;
    const G = 0x42c24b;
    const g = 0x24913a;
    const R = 0xd0182c;
    const s = f ? 1 : -1; // 葉のゆれ
    // 葉
    p.line(6, 5, 6 - s * 2 - 1, 2, G, 2);
    p.line(7, 5, 7, 1, G, 2);
    p.line(9, 5, 9 + s * 2 + 1, 2, G, 2);
    p.px(7, 3, g);
    p.px(7, 2, g);
    // 体
    p.ell(7, 9, 5.5, 4.6, W);
    p.rect(2, 12, 10, 2, W);
    p.repaint(0, 4, 14, 3, W, P);
    p.hl(4, 7, 6, Pd);
    p.px(3, 7, P);
    p.px(10, 7, P);
    p.vl(11, 9, 3, S);
    p.hl(4, 13, 8, S);
    // すそのゆらゆら
    const tails = f ? [3, 6, 9, 12] : [2, 5, 8, 11];
    for (const x of tails) {
      p.px(x, 14, W);
      p.px(x, 13, W);
    }
    // 怒った顔
    p.px(3, 7, OL);
    p.px(4, 8, OL);
    p.px(5, 8, OL);
    p.px(10, 7, OL);
    p.px(9, 8, OL);
    p.px(8, 8, OL);
    p.rect(4, 9, 2, 2, R);
    p.rect(8, 9, 2, 2, R);
    p.px(5, 9, OL);
    p.px(8, 9, OL);
    p.hl(6, 11, 2, OL);
    p.px(5, 12, OL);
    p.px(8, 12, OL);
    p.outline(OL);
  },

  pumpkin_ghost(p, f) {
    const Fk = 0x3a1d3a;
    const GL = 0xfff060;
    // 茎
    p.rect(7, 2, 2, 3, GREEN_D);
    p.px(9, 2, GREEN);
    p.px(10, 3, GREEN);
    p.px(f ? 6 : 10, 2, GREEN);
    // 体
    p.ell(8, 8.7, 7, 4.9, ORANGE);
    p.rect(2, 12, 12, 1, ORANGE);
    // すそのゆらゆら
    const tails = f ? [2, 5, 8, 11, 14] : [1, 4, 7, 10, 13];
    for (const x of tails) {
      p.px(x, 13, ORANGE_D);
      p.px(x, 12, ORANGE);
    }
    // うね（顔のまわりだけ）
    for (const x of [2, 13]) p.vl(x, 6, 5, ORANGE_D);
    p.vl(5, 4, 2, ORANGE_D);
    p.vl(8, 4, 2, ORANGE_D);
    p.vl(11, 4, 2, ORANGE_D);
    p.vl(4, 4, 2, ORANGE_L);
    p.vl(7, 4, 2, ORANGE_L);
    p.vl(5, 12, 1, ORANGE_D);
    p.vl(8, 12, 1, ORANGE_D);
    p.vl(11, 12, 1, ORANGE_D);
    p.px(3, 6, ORANGE_L);
    p.px(3, 7, ORANGE_L);
    // 光る目と口
    p.hl(5, 7, 2, Fk);
    p.hl(4, 8, 4, Fk);
    p.hl(9, 7, 2, Fk);
    p.hl(8, 8, 4, Fk);
    p.hl(5, 8, 2, GL);
    p.hl(9, 8, 2, GL);
    if (f) {
      p.hl(5, 7, 2, 0xffb030);
      p.hl(9, 7, 2, 0xffb030);
    }
    p.rect(4, 10, 8, 2, Fk);
    p.px(6, 10, GL);
    p.px(9, 10, GL);
    p.px(7, 11, GL);
    p.px(4, 10, ORANGE);
    p.px(11, 10, ORANGE);
    p.outline(OL);
  },

  boss_boar(p, f) {
    const F = 0x74382a;
    const Fl = 0x9c5a3c;
    const L = 0xb87448;
    const D = 0x3f1c14;
    const T = 0xfff6d6;
    const T2 = 0xd8c080;
    const P = 0xf09090;
    // 脚（組になって交互に動く）
    const legs = f ? [[4, 4], [9, 5], [19, 4], [24, 5]] : [[4, 5], [9, 4], [19, 5], [24, 4]];
    for (const [x, len] of legs) {
      p.rect(x, 17, 4, len + 1, D);
      p.hl(x, 17 + len, 4, 0x1e0c0a);
      p.vl(x, 17, len, 0x5a2c20);
    }
    // 背中のたてがみ（とげとげ）
    for (let i = 0; i < 5; i++) {
      const x = 4 + i * 3.4;
      p.px(x, 1, D);
      p.px(x, 2, D);
      p.px(x + 1, 3, D);
      p.px(x, 3, D);
      p.px(x - 1, 4, D);
      p.px(x, 4, D);
      p.px(x + 1, 4, D);
    }
    // 体
    p.ell(13, 12, 12, 7.2, F);
    p.ell(10.5, 9, 8.5, 3, L);
    p.hl(3, 17, 20, D);
    p.hl(5, 18, 16, D);
    // 傷あと
    p.line(10, 8, 13, 12, 0xe8c0a0);
    p.line(12, 8, 15, 11, 0xe8c0a0);
    // しめ縄（ヌシのしるし）
    p.rect(18, 6, 2, 13, 0xe6c25a);
    for (let y = 7; y < 19; y += 3) p.px(18, y, 0xa07a20);
    p.px(19, 8, 0xfff0a0);
    p.px(19, 14, 0xfff0a0);
    // 頭
    p.ell(25, 12.5, 5.9, 6.4, Fl);
    p.ell(24.5, 9.5, 4, 2.4, L);
    p.blob(20, 3, 4, 4, D);
    p.px(21, 4, F);
    p.px(22, 4, F);
    p.rect(27, 13, 4, 5, P);
    p.px(29, 14, 0xb85a62);
    p.px(30, 14, 0xb85a62);
    p.hl(27, 18, 4, 0xa84a52);
    // 怒った目
    p.line(21, 8, 26, 10, D, 2);
    p.rect(24, 10, 2, 2, 0xff3030);
    p.px(24, 10, 0xffd0d0);
    // 大きな牙
    p.line(24, 18, 27, 20, T, 2);
    p.line(27, 19, 29, 17, T, 2);
    p.px(29, 16, T);
    p.px(30, 15, T2);
    p.px(25, 21, T2);
    p.px(26, 21, T2);
    p.outline(OL);
  },

  // ---- 設置物 ----
  wood_fence(p, f) {
    const picket = (x, topCut) => {
      const top = 2 + topCut;
      p.px(x + 1, top, WOOD_L);
      p.px(x + 2, top, WOOD);
      p.rect(x, top + 1, 4, 13 - topCut, WOOD);
      p.vl(x, top + 1, 13 - topCut, WOOD_L);
      p.vl(x + 3, top + 1, 13 - topCut, WOOD_D);
    };
    if (!f) {
      picket(1, 0);
      picket(6, 0);
      picket(11, 0);
    } else {
      picket(1, 3);
      picket(6, 0);
      picket(11, 1);
    }
    // 横板
    p.rect(1, 5, 14, 2, 0xa86a32);
    p.hl(1, 5, 14, 0xd2955a);
    p.rect(1, 10, 14, 2, 0xa86a32);
    p.hl(1, 10, 14, 0xd2955a);
    p.px(2, 6, OL);
    p.px(7, 6, OL);
    p.px(12, 6, OL);
    p.px(2, 11, OL);
    p.px(7, 11, OL);
    p.px(12, 11, OL);
    if (f) {
      // 傷み：割れ・欠け・ひび
      p.clear(11, 8, 3, 2);
      for (const [x, y] of [[8, 4], [7, 5], [8, 6], [7, 8], [8, 9], [9, 12], [3, 8], [2, 9], [3, 12], [13, 13]]) p.px(x, y, OL);
    }
    p.outline(OL);
  },

  scarecrow(p) {
    const S = 0xe9d49c;
    const Sd = 0xbfa468;
    const Hy = 0xf6c844;
    const Hd = 0xc98f1e;
    // 柱とおもり
    p.rect(7, 13, 2, 6, WOOD_D);
    p.blob(4, 17, 8, 2, 0x7a5030);
    p.hl(5, 17, 4, 0x9a6c40);
    // 腕（左は藁、右は種の筒）
    p.rect(1, 10, 10, 2, WOOD);
    p.hl(1, 10, 10, WOOD_L);
    p.px(0, 10, Hy);
    p.px(0, 11, Hy);
    p.px(1, 9, Hy);
    p.px(2, 12, Hy);
    p.px(0, 12, Hd);
    p.rect(11, 9, 4, 3, STEEL);
    p.hl(11, 9, 4, STEEL_L);
    p.hl(11, 11, 4, STEEL_D);
    p.px(14, 10, OL);
    // 体（つぎはぎのシャツ）
    p.blob(5, 11, 6, 6, 0xd8584a);
    p.rect(8, 12, 3, 3, 0x4f8fe0);
    p.px(6, 14, 0xf3d070);
    p.px(7, 15, 0xf3d070);
    p.hl(5, 16, 6, 0x9a3a38);
    // 頭（麻袋）
    p.blob(5, 5, 6, 5, S);
    p.hl(5, 9, 6, Sd);
    p.px(6, 7, OL);
    p.px(9, 7, OL);
    p.hl(6, 9, 4, OL);
    p.px(6, 8, Sd);
    p.px(9, 8, Sd);
    // 麦わら帽子
    p.rect(2, 4, 12, 2, Hy);
    p.hl(2, 5, 12, Hd);
    p.blob(5, 1, 6, 4, Hy);
    p.hl(5, 3, 6, RED);
    p.px(6, 1, 0xfff3a0);
    p.outline(OL);
  },

  sprinkler(p) {
    const B = 0x3f8fe0;
    const Bl = 0x8ccaff;
    const Bd = 0x2860b0;
    const Br = 0xf0c040;
    const Brd = 0xb88a1c;
    // 台座
    p.blob(3, 13, 10, 2, 0x8a7a6a);
    p.hl(4, 13, 8, 0xb0a08a);
    // 水タンク
    p.blob(4, 7, 8, 7, B);
    p.vl(5, 8, 5, Bl);
    p.vl(10, 8, 5, Bd);
    p.hl(4, 10, 8, Bd);
    p.hl(4, 12, 8, Bd);
    // 回る腕
    p.rect(6, 5, 4, 2, Br);
    p.rect(2, 4, 12, 2, Br);
    p.hl(2, 5, 12, Brd);
    p.rect(1, 3, 1, 3, Br);
    p.rect(14, 3, 1, 3, Br);
    p.outline(OL);
    // 水しぶき
    p.px(0, 2, Bl);
    p.px(15, 2, Bl);
    p.px(1, 1, WHITE);
    p.px(14, 1, WHITE);
    p.px(0, 5, Bl);
    p.px(15, 5, Bl);
  },

  beehive(p) {
    const Y = 0xf6c844;
    const Y2 = 0xe0a52a;
    const Yl = 0xffe890;
    const bands = [[2, 13, 12], [3, 10, 10], [4, 7, 8], [5, 4, 6], [6, 2, 4]];
    for (const [x, y, w] of bands) {
      const h = y === 2 ? 2 : 4;
      p.blob(x, y, w, h, Y);
      p.hl(x, y + h - 1, w, Y2);
      p.px(x + 1, y + 1, Yl);
    }
    // 入口と台
    p.rect(7, 13, 3, 3, 0x3a2210);
    p.px(7, 13, Y);
    p.px(9, 13, Y);
    p.rect(1, 15, 14, 2, WOOD);
    p.hl(1, 15, 14, WOOD_L);
    p.hl(1, 16, 14, WOOD_D);
    p.outline(OL);
    // 小さなハチ
    p.px(12, 6, 0xffd23c);
    p.px(12, 7, OL);
    p.px(2, 9, 0xffd23c);
    p.px(2, 10, OL);
  },

  well(p) {
    const St = 0xb8bcc8;
    const Sl = 0xd9dde6;
    const Sd = 0x888ea0;
    // 屋根の柱
    p.rect(2, 4, 2, 7, WOOD_D);
    p.rect(12, 4, 2, 7, WOOD_D);
    p.vl(2, 4, 7, WOOD);
    p.vl(12, 4, 7, WOOD);
    p.rect(4, 5, 8, 5, 0x4a3020);
    // 石の井筒
    p.blob(2, 9, 12, 7, St);
    p.hl(2, 12, 12, Sd);
    p.hl(2, 15, 12, Sd);
    for (const x of [5, 9, 12]) p.vl(x, 10, 2, Sd);
    for (const x of [3, 7, 10]) p.vl(x, 13, 2, Sd);
    p.ell(8, 10.2, 6, 2.4, Sl);
    p.ell(8, 10.4, 4.4, 1.5, 0x2c74d8);
    p.hl(6, 10, 3, 0x6fb0ff);
    // ロープとバケツ
    p.vl(8, 5, 4, 0xd8c090);
    p.rect(7, 8, 3, 2, 0x9a6a3a);
    p.hl(7, 8, 3, 0xc89a5a);
    // 屋根
    p.poly([8, 0, 15.5, 5, 0.5, 5], RED);
    p.poly([8, 1, 13, 4, 3, 4], 0xf07a5a);
    p.hl(1, 4, 14, RED_D);
    p.px(8, 1, 0xffb090);
    p.outline(OL);
  },

  thorns(p) {
    // 土の台
    p.ell(8, 12, 7, 3, 0x6b4a2a);
    p.ell(8, 11.4, 6, 2.2, 0x8a6236);
    // トゲ
    const spike = (x, base, h) => {
      for (let i = 0; i < h; i++) {
        const y = base - i;
        const wd = i >= h - 2 ? 1 : i >= h - 4 ? 2 : 3;
        const x0 = x - Math.floor(wd / 2);
        for (let k = 0; k < wd; k++) p.px(x0 + k, y, k === wd - 1 && wd > 1 ? STEEL_D : k === 0 ? STEEL_L : STEEL);
      }
    };
    spike(3, 12, 6);
    spike(13, 12, 6);
    spike(6, 13, 9);
    spike(10, 13, 8);
    spike(8, 12, 7);
    p.outline(OL);
  },

  pumpkin_bomb(p, f) {
    const Fk = 0x3a1d3a;
    const GL = 0xfff060;
    p.ell(7, 8.5, 6.2, 4.5, f ? ORANGE_L : ORANGE);
    p.vl(4, 5, 7, ORANGE_D);
    p.vl(7, 4, 9, ORANGE_D);
    p.vl(10, 5, 7, ORANGE_D);
    p.px(3, 6, f ? 0xffe090 : ORANGE_L);
    p.px(3, 7, f ? 0xffe090 : ORANGE_L);
    // ヘタと導火線
    p.rect(6, 3, 2, 2, GREEN_D);
    p.px(8, 2, 0x5a3a2a);
    p.px(9, 1, 0x5a3a2a);
    p.px(10, 1, f ? WHITE : RED);
    if (f) {
      p.px(10, 0, 0xffe040);
      p.px(11, 1, 0xffe040);
      p.px(10, 2, 0xffe040);
    }
    // 顔
    p.px(4, 7, Fk);
    p.px(5, 8, Fk);
    p.px(5, 7, Fk);
    p.px(10, 7, Fk);
    p.px(9, 8, Fk);
    p.px(9, 7, Fk);
    p.hl(4, 10, 6, Fk);
    p.px(5, 11, Fk);
    p.px(8, 11, Fk);
    if (f) {
      p.px(5, 7, GL);
      p.px(9, 7, GL);
      p.px(4, 7, GL);
      p.px(10, 7, GL);
      p.hl(5, 10, 4, GL);
    }
    p.outline(OL);
    if (f) {
      p.px(10, 0, 0xffe040);
      p.px(11, 1, 0xffe040);
    }
  },

  bee(p, f) {
    p.rect(2, 2, 3, 2, 0xffd23c);
    p.px(3, 2, OL);
    p.px(2, 3, OL);
    p.px(4, 3, 0xffd23c);
    p.px(1, 3, OL);
    if (f) {
      p.px(2, 3, 0xffffff);
      p.px(3, 4, 0xffffff);
      p.px(2, 4, 0xe0e8ff);
    } else {
      p.px(2, 1, 0xffffff);
      p.px(3, 1, 0xe0e8ff);
    }
    p.outline(OL);
    p.px(4, 2, OL);
  },

  // ---- 武器・弾 ----
  hoe(p) {
    // 右向き：持ち手は左、刃は右（手前に振り下ろす向き）
    p.rect(1, 6, 11, 2, WOOD);
    p.hl(1, 6, 11, WOOD_L);
    p.hl(1, 7, 11, WOOD_D);
    p.rect(10, 5, 3, 4, STEEL_D);
    p.rect(12, 8, 3, 6, STEEL);
    p.vl(12, 8, 6, STEEL_L);
    p.vl(14, 8, 6, STEEL_D);
    p.hl(12, 13, 3, STEEL_D);
    p.px(11, 9, STEEL_D);
    p.outline(OL);
  },

  sickle(p) {
    // 刃は三日月、持ち手は左下
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        const dx = x + 0.5 - 6.5;
        const dy = y + 0.5 - 5.5;
        const r = Math.sqrt(dx * dx + dy * dy);
        if (r >= 2.9 && r <= 5.3 && dx + dy < 2.6) {
          p.px(x, y, r < 3.8 ? STEEL_L : STEEL);
        }
      }
    }
    p.line(3, 8, 1, 10, WOOD_D, 2);
    p.px(3, 8, STEEL_D);
    p.px(4, 8, STEEL_D);
    p.outline(OL);
  },

  pitchfork(p) {
    // 右向き：柄は左、3 本の穂先は右
    p.rect(1, 4, 11, 2, WOOD);
    p.hl(1, 4, 11, WOOD_L);
    p.hl(1, 5, 11, WOOD_D);
    p.rect(12, 2, 2, 5, STEEL_D);
    p.hl(12, 2, 2, STEEL);
    for (const y of [2, 4, 6]) {
      p.hl(13, y, 6, STEEL_L);
      p.px(18, y, STEEL);
    }
    p.px(19, 4, STEEL);
    p.outline(OL);
  },

  fertilizer(p) {
    // 肥料の袋
    p.blob(1, 3, 8, 6, 0xe8d29a);
    p.rect(3, 1, 4, 3, 0xe8d29a);
    p.hl(3, 3, 4, RED);
    p.px(2, 1, 0xe8d29a);
    p.px(7, 1, 0xe8d29a);
    p.hl(1, 8, 8, 0xbfa468);
    // 芽のしるし
    p.vl(5, 5, 3, GREEN_D);
    p.px(4, 5, GREEN);
    p.px(6, 4, GREEN);
    p.px(3, 4, GREEN);
    p.px(7, 6, GREEN);
    p.outline(OL);
  },

  seed(p) {
    p.rect(1, 1, 2, 2, 0xfff0a8);
    p.px(2, 2, 0xe0b040);
    p.px(1, 0, OL);
    p.px(2, 0, OL);
    p.px(1, 3, OL);
    p.px(2, 3, OL);
    p.px(0, 1, OL);
    p.px(0, 2, OL);
    p.px(3, 1, OL);
    p.px(3, 2, OL);
  },

  // ---- 経験値の粒 ----
  gem_s(p, f) {
    paintGem(p, f, 0x3fd96a, 0xa8ffc0, 0x1f9c48);
  },
  gem_m(p, f) {
    paintGem(p, f, 0x3f9bff, 0xa6d8ff, 0x1f5fcf);
  },
  gem_l(p, f) {
    paintGem(p, f, 0xb04fff, 0xe6b8ff, 0x6e22b8);
  },
  // 粒が多すぎるときに経験値をまとめてためる赤い大きい粒（コード描画）
  gem_red(p, f) {
    paintGem(p, f, 0xff3b3b, 0xffb0a0, 0xb01830);
  },

  // ---- トウモロコシ砲台（コード描画）。コマ = 方向（CORN_DIRS） ----
  corn_base(p) {
    paintCornBase(p, 0, false);
  },
  evo_corn_base(p) {
    paintCornBase(p, 0, true);
  },
  corn_barrel(p, f) {
    paintCornBarrel(p, 10, 10, f, false);
    p.outline(OL);
  },
  evo_corn_barrel(p, f) {
    paintCornBarrel(p, 10, 10, f, true);
    p.outline(OL);
  },
  corn_turret(p) {
    paintCornTurret(p, false);
  },
  evo_corn_turret(p) {
    paintCornTurret(p, true);
  },

  // ---- 作物（コマ0＝元気、コマ1＝荒らされた） ----
  crop_cabbage(p, f) {
    const G = 0x3fae44;
    const Gl = 0x7fdc6a;
    const Gd = 0x23803a;
    if (!f) {
      p.ell(8, 9.5, 6.6, 5.2, G);
      p.ell(8, 8.7, 4.2, 3.6, Gl);
      p.vl(8, 6, 6, Gd);
      p.line(8, 9, 5, 7, Gd);
      p.line(8, 9, 11, 7, Gd);
      p.hl(3, 12, 4, Gd);
      p.hl(9, 12, 4, Gd);
      p.px(5, 6, 0xc8f5a8);
      p.px(6, 5, 0xc8f5a8);
    } else {
      p.ell(8, 11.5, 7, 3.4, 0x9aa83e);
      p.ell(7.6, 11, 4.6, 2.2, 0xc7c85a);
      p.line(8, 11, 3, 10, 0x6a7a2a);
      p.line(8, 11, 13, 12, 0x6a7a2a);
      p.px(2, 12, 0x7a5a2a);
      p.px(12, 10, 0x7a5a2a);
      p.px(9, 9, 0x7a5a2a);
      p.px(6, 13, 0x7a5a2a);
      p.clear(10, 9, 3, 2);
      p.px(4, 14, SOIL);
    }
    p.outline(OL);
  },

  crop_carrot(p, f) {
    const G = 0x3fb84a;
    const Gd = 0x23803a;
    const O = 0xff8a1e;
    const Od = 0xcf5a10;
    if (!f) {
      p.line(8, 9, 4, 2, G);
      p.line(8, 9, 6, 1, G);
      p.line(8, 9, 8, 1, G);
      p.line(8, 9, 10, 1, G);
      p.line(8, 9, 12, 2, G);
      p.px(8, 2, Gd);
      p.px(5, 4, Gd);
      p.px(11, 4, Gd);
      p.ell(8, 11, 3.2, 2.1, O);
      p.poly([5.2, 12, 10.8, 12, 8, 15], O);
      p.hl(6, 11, 3, Od);
      p.px(7, 13, Od);
      p.px(6, 10, ORANGE_L);
    } else {
      p.line(8, 11, 3, 9, 0x9aa83e);
      p.line(8, 11, 12, 8, 0x9aa83e);
      p.line(8, 11, 4, 12, 0x6a7a2a);
      p.line(8, 11, 13, 12, 0x6a7a2a);
      p.px(2, 10, 0x7a5a2a);
      p.px(13, 9, 0x7a5a2a);
      p.poly([5, 12, 12, 11, 12, 13.5, 5, 14], O);
      p.hl(6, 12, 3, Od);
      p.px(5, 13, Od);
      p.clear(11, 11, 2, 1);
      p.px(8, 14, SOIL);
    }
    p.outline(OL);
  },

  crop_pumpkin(p, f) {
    if (!f) {
      p.ell(8, 10, 6.8, 4.9, ORANGE);
      p.vl(5, 6, 8, ORANGE_D);
      p.vl(8, 5, 10, ORANGE_D);
      p.vl(11, 6, 8, ORANGE_D);
      p.vl(4, 7, 4, ORANGE_L);
      p.vl(7, 6, 4, ORANGE_L);
      p.rect(7, 2, 2, 3, GREEN_D);
      p.px(9, 3, GREEN);
      p.px(10, 4, GREEN);
      p.px(11, 3, GREEN);
    } else {
      p.ell(8, 12, 7, 3.2, 0xe89a3a);
      p.ell(8, 11.4, 4.8, 1.6, 0xffd070);
      p.px(6, 11, 0xfff0b0);
      p.px(9, 11, 0xfff0b0);
      p.px(8, 12, 0xfff0b0);
      p.vl(4, 11, 3, ORANGE_D);
      p.vl(12, 11, 3, ORANGE_D);
      p.clear(10, 9, 3, 2);
      p.rect(2, 9, 2, 1, 0xe89a3a);
      p.px(13, 14, 0xe89a3a);
      p.px(7, 8, GREEN_D);
      p.px(6, 7, GREEN_D);
    }
    p.outline(OL);
  },

  // ---- 畑のまわりの柵（飾り） ----
  field_fence_h(p) {
    p.rect(0, 6, 16, 4, WOOD);
    p.hl(0, 6, 16, WOOD_L);
    p.hl(0, 9, 16, WOOD_D);
    postBox(p);
  },
  field_fence_v(p) {
    p.rect(6, 0, 4, 16, WOOD);
    p.vl(6, 0, 16, WOOD_L);
    p.vl(9, 0, 16, WOOD_D);
    postBox(p);
  },
  field_fence_corner(p) {
    // 中心の柱から右と下へ横木がのびる
    p.rect(8, 6, 8, 4, WOOD);
    p.hl(8, 6, 8, WOOD_L);
    p.hl(8, 9, 8, WOOD_D);
    p.rect(6, 8, 4, 8, WOOD);
    p.vl(6, 8, 8, WOOD_L);
    p.vl(9, 8, 8, WOOD_D);
    postBox(p);
  },

  // ---- 地面（並べても繋ぎ目が見えない） ----
  grass_tile(p) {
    const r = rng(7);
    p.rect(0, 0, 16, 16, 0x62d04c);
    for (let i = 0; i < 9; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 16);
      p.rect(x, y, 3, 2, 0x6fdb58);
    }
    for (let i = 0; i < 10; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 16);
      p.px(x, y, 0x4fbd3e);
      p.px(x + 1, y - 1, 0x4fbd3e);
      p.px(x + 2, y, 0x4fbd3e);
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 16);
      p.px(x, y, 0x86e770);
      p.px(x, y - 1, 0x86e770);
    }
    p.px(Math.floor(r() * 16), Math.floor(r() * 16), 0xfff5a0);
  },

  soil_tile(p) {
    const r = rng(23);
    // 8 ドットごとの畝（たて 16 の約数なので繋がる）
    for (let y = 0; y < 16; y++) {
      const m = y % 8;
      const c = m === 0 ? 0xbd7e4c : m < 3 ? 0xa8693b : m === 3 ? 0x8c5430 : m < 6 ? 0x9a5e34 : 0x7e4a28;
      p.hl(0, y, 16, c);
    }
    for (let i = 0; i < 9; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 16);
      p.px(x, y, 0xc88a56);
      p.px(x + 1, y, 0xc88a56);
    }
    for (let i = 0; i < 8; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 16);
      p.px(x, y, 0x6e4022);
    }
  },

  forest_tile(p) {
    const r = rng(41);
    p.rect(0, 0, 16, 16, 0x1a5c2e);
    const crowns = [[4, 4, 4.4], [12, 3, 4], [8, 10, 5], [1, 12, 3.6], [15, 11, 3.8], [14, 15, 3], [5, 15, 3]];
    for (const [cx, cy, rad] of crowns) {
      p.ell(cx, cy + 0.6, rad + 0.5, rad + 0.5, 0x123f21);
      p.ell(cx, cy, rad, rad, 0x2c9444);
      p.ell(cx - 0.8, cy - 0.9, rad * 0.62, rad * 0.55, 0x4cbd57);
      p.px(cx - 1, cy - 2, 0x8ae874);
    }
    for (let i = 0; i < 10; i++) p.px(r() * 16, r() * 16, 0x1f7a38);
  },

  // ---- 地面の飾り ----
  decor_flower(p) {
    const flower = (x, y, c) => {
      p.px(x, y + 1, 0x2e8a3c);
      p.px(x, y + 2, 0x2e8a3c);
      p.px(x - 1, y + 2, 0x58c84a);
      p.px(x, y, c);
      p.px(x - 1, y, c);
      p.px(x + 1, y, c);
      p.px(x, y - 1, c);
      p.px(x, y - 1, c);
    };
    flower(4, 10, 0xff7aa8);
    flower(10, 6, 0xfff060);
    flower(12, 12, 0xffffff);
    p.px(4, 10, 0xffe060);
    p.px(10, 6, 0xff8a1e);
    p.px(12, 12, 0xffd23c);
    p.outline(0x2d6b34);
  },

  decor_rock(p) {
    p.ell(7.5, 10, 6, 4, 0x9aa3b4);
    p.ell(7, 9, 4, 2.4, 0xc4ccda);
    p.ell(13, 11.5, 2.4, 2, 0x8a93a6);
    p.hl(3, 13, 9, 0x6b7690);
    p.px(5, 8, 0xe8eef8);
    p.px(6, 8, 0xe8eef8);
    p.px(10, 12, 0x6fb86a);
    p.px(9, 12, 0x6fb86a);
    p.outline(OL);
  },

  decor_stump(p) {
    // 側面
    p.rect(3, 8, 10, 5, 0x8a5a30);
    p.vl(5, 9, 4, 0x6a4020);
    p.vl(8, 9, 4, 0x6a4020);
    p.vl(11, 9, 4, 0x6a4020);
    p.px(2, 13, 0x8a5a30);
    p.px(13, 13, 0x8a5a30);
    p.px(1, 14, 0x6a4020);
    p.px(14, 14, 0x6a4020);
    // 切り口
    p.ell(8, 8, 5.4, 3, 0xe3b87a);
    p.ell(8, 8, 3.6, 1.9, 0xf2d29c);
    p.ell(8, 8, 1.8, 0.9, 0xc08a4a);
    p.px(8, 8, 0x8a5628);
    p.outline(OL);
  },

  decor_bush(p) {
    p.ell(8, 10, 7, 5, 0x2e9a44);
    p.ell(6.5, 8.6, 4.6, 3, 0x4cc65a);
    p.ell(11, 9.4, 3, 2.4, 0x3cb04e);
    p.hl(3, 13, 10, 0x1e7a34);
    for (const [x, y] of [[5, 9], [10, 8], [8, 11]]) {
      p.px(x, y, 0xe8403c);
      p.px(x, y - 1, 0xff9a90);
    }
    p.outline(OL);
  },
};

/** 畑の柵の柱（中央の箱。h/v/corner で共通） */
function postBox(p) {
  p.rect(5, 5, 6, 6, WOOD_L);
  p.rect(5, 9, 6, 2, WOOD_D);
  p.hl(5, 5, 6, 0xf6d28c);
  p.px(7, 7, WOOD);
  p.px(8, 7, WOOD);
  p.outline(OL);
}

// ============================================================
// スプライトの大きさ・コマ数（docs/image-requests.md の表どおり）
// ============================================================
export const SPRITE_DEFS = {
  player: { w: 16, h: 16, frames: 2 },
  villager: { w: 16, h: 16, frames: 2 },
  villager_house: { w: 16, h: 18, frames: 1 },
  boar: { w: 16, h: 12, frames: 2 },
  crow: { w: 14, h: 12, frames: 2 },
  mole: { w: 14, h: 12, frames: 2 },
  beaver: { w: 16, h: 12, frames: 2 },
  turnip_ghost: { w: 14, h: 16, frames: 2 },
  pumpkin_ghost: { w: 16, h: 16, frames: 2 },
  boss_boar: { w: 32, h: 24, frames: 2 },
  wood_fence: { w: 16, h: 16, frames: 2 },
  scarecrow: { w: 16, h: 20, frames: 1 },
  sprinkler: { w: 16, h: 16, frames: 1 },
  beehive: { w: 16, h: 18, frames: 1 },
  well: { w: 16, h: 18, frames: 1 },
  thorns: { w: 16, h: 16, frames: 1 },
  pumpkin_bomb: { w: 14, h: 14, frames: 2 },
  bee: { w: 6, h: 6, frames: 2 },
  hoe: { w: 16, h: 16, frames: 1 },
  sickle: { w: 12, h: 12, frames: 1 },
  pitchfork: { w: 20, h: 8, frames: 1 },
  fertilizer: { w: 10, h: 10, frames: 1 },
  seed: { w: 4, h: 4, frames: 1 },
  gem_s: { w: 6, h: 6, frames: 2 },
  gem_m: { w: 8, h: 8, frames: 2 },
  gem_l: { w: 10, h: 10, frames: 2 },
  gem_red: { w: 14, h: 14, frames: 2 },
  corn_base: { w: 16, h: 10, frames: 1 },
  evo_corn_base: { w: 16, h: 10, frames: 1 },
  corn_barrel: { w: 20, h: 20, frames: 8 },
  evo_corn_barrel: { w: 20, h: 20, frames: 8 },
  corn_turret: { w: 16, h: 20, frames: 1 },
  evo_corn_turret: { w: 16, h: 20, frames: 1 },
  grass_tile: { w: 16, h: 16, frames: 1 },
  soil_tile: { w: 16, h: 16, frames: 1 },
  crop_cabbage: { w: 16, h: 16, frames: 2 },
  crop_carrot: { w: 16, h: 16, frames: 2 },
  crop_pumpkin: { w: 16, h: 16, frames: 2 },
  field_fence_h: { w: 16, h: 16, frames: 1 },
  field_fence_v: { w: 16, h: 16, frames: 1 },
  field_fence_corner: { w: 16, h: 16, frames: 1 },
  forest_tile: { w: 16, h: 16, frames: 1 },
  decor_flower: { w: 16, h: 16, frames: 1 },
  decor_rock: { w: 16, h: 16, frames: 1 },
  decor_stump: { w: 16, h: 16, frames: 1 },
  decor_bush: { w: 16, h: 16, frames: 1 },
};

// 端でぐるっと回って描く（繋ぎ目を作らない）絵
const WRAP_TILES = new Set(['grass_tile', 'soil_tile', 'forest_tile']);

/**
 * 仮の絵のスプライトシート（横 1 列）を RGBA で返す。canvas を使わないので node でも呼べる（確認用）。
 * @returns {{w:number,h:number,frames:number,data:Uint8ClampedArray}|null} w は 1 コマの幅、全体の幅は w*frames
 */
export function paintSprite(name) {
  const def = SPRITE_DEFS[name];
  const paint = PAINT[name];
  if (!def || !paint) return null;
  const strip = new Pix(def.w * def.frames, def.h);
  for (let f = 0; f < def.frames; f++) {
    const fp = new Pix(def.w, def.h, WRAP_TILES.has(name));
    paint(fp, f);
    strip.blit(fp, f * def.w, 0);
  }
  return { w: def.w, h: def.h, frames: def.frames, data: strip.d };
}

// ============================================================
// UI アイコン（16×16 ドット。輪郭が分かる記号的な絵）
// ============================================================
function frameOf(name, f, w, h) {
  const def = SPRITE_DEFS[name];
  const fp = new Pix(def.w, def.h);
  PAINT[name](fp, f);
  const out = new Pix(w, h);
  out.blit(fp, Math.floor((w - def.w) / 2), Math.floor((h - def.h) / 2));
  return out;
}

const ICON_SIZE = 16;

const ICONS = {
  weapon: {
    hoe(p) {
      p.line(2, 14, 11, 5, WOOD, 2);
      p.line(2, 13, 11, 4, WOOD_L, 1);
      p.poly([9, 2, 15, 6, 13, 9, 8, 6], STEEL);
      p.poly([9, 2, 12, 3, 10, 6, 8, 5], STEEL_L);
      p.outline(OL);
    },
    sickle(p) {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const dx = x + 0.5 - 8.5;
          const dy = y + 0.5 - 7;
          const r = Math.sqrt(dx * dx + dy * dy);
          if (r >= 3.7 && r <= 6.6 && dx + dy < 3.4) p.px(x, y, r < 4.8 ? STEEL_L : STEEL);
        }
      }
      p.line(5, 11, 2, 14, WOOD_D, 2);
      p.line(5, 10, 2, 13, WOOD, 1);
      p.outline(OL);
    },
    seedgun(p) {
      p.rect(1, 6, 7, 4, STEEL);
      p.hl(1, 6, 7, STEEL_L);
      p.hl(1, 9, 7, STEEL_D);
      p.rect(7, 5, 2, 6, STEEL_D);
      p.rect(2, 10, 2, 4, WOOD);
      p.outline(OL);
      const seed = (x, y) => {
        const q = new Pix(16, 16);
        q.rect(x, y, 2, 2, 0xfff0a8);
        q.px(x + 1, y + 1, 0xe0b040);
        q.outline(OL);
        p.blit(q, 0, 0);
      };
      seed(10, 7);
      seed(13, 3);
      seed(13, 11);
    },
    pitchfork(p) {
      p.rect(7, 8, 2, 8, WOOD);
      p.vl(7, 8, 8, WOOD_L);
      p.rect(3, 6, 10, 2, STEEL);
      p.rect(3, 1, 2, 6, STEEL_L);
      p.rect(7, 0, 2, 7, STEEL_L);
      p.rect(11, 1, 2, 6, STEEL_L);
      p.hl(3, 7, 10, STEEL_D);
      p.outline(OL);
    },
    fertilizer(p) {
      p.blob(3, 5, 10, 10, 0xe8d29a);
      p.rect(5, 2, 6, 4, 0xe8d29a);
      p.hl(5, 5, 6, RED);
      p.hl(3, 14, 10, 0xbfa468);
      p.vl(8, 8, 4, GREEN_D);
      p.px(7, 8, GREEN);
      p.px(6, 7, GREEN);
      p.px(9, 7, GREEN);
      p.px(10, 8, GREEN);
      p.outline(OL);
    },
  },

  building: {
    villager_house(p) {
      p.poly([1, 8, 8, 1, 15, 8], 0xe8573a);
      p.poly([3, 8, 8, 3, 13, 8], 0xff8a6a);
      p.rect(3, 8, 10, 7, 0xf6e6bc);
      p.rect(7, 10, 3, 5, 0x8a5628);
      p.rect(4, 10, 2, 2, 0x7ec8ff);
      p.rect(11, 2, 2, 3, 0x8a8a96);
      p.outline(OL);
    },
    scarecrow(p) {
      p.rect(7, 10, 2, 6, WOOD_D);
      p.rect(1, 8, 14, 2, WOOD);
      p.hl(1, 8, 14, WOOD_L);
      p.px(0, 9, YELLOW);
      p.px(15, 9, YELLOW);
      p.blob(5, 9, 6, 5, 0xd8584a);
      p.blob(5, 4, 6, 5, 0xe9d49c);
      p.px(6, 6, OL);
      p.px(9, 6, OL);
      p.hl(6, 8, 4, OL);
      p.rect(2, 3, 12, 2, YELLOW);
      p.hl(2, 4, 12, 0xc98f1e);
      p.blob(5, 0, 6, 4, YELLOW);
      p.hl(5, 2, 6, RED);
      p.outline(OL);
    },
    wood_fence(p) {
      p.blit(frameOf('wood_fence', 0, 16, 16), 0, 0);
    },
    sprinkler(p) {
      p.blit(frameOf('sprinkler', 0, 16, 16), 0, 0);
    },
    beehive(p) {
      const Y = 0xf6c844;
      const Y2 = 0xe0a52a;
      p.blob(2, 10, 12, 4, Y);
      p.hl(2, 13, 12, Y2);
      p.blob(3, 7, 10, 4, Y);
      p.hl(3, 10, 10, Y2);
      p.blob(4, 4, 8, 4, Y);
      p.hl(4, 7, 8, Y2);
      p.blob(6, 1, 4, 4, Y);
      p.hl(6, 4, 4, Y2);
      p.rect(7, 10, 3, 3, 0x3a2210);
      p.rect(1, 14, 14, 2, WOOD);
      p.hl(1, 15, 14, WOOD_D);
      p.outline(OL);
    },
    well(p) {
      p.rect(2, 3, 2, 7, WOOD_D);
      p.rect(12, 3, 2, 7, WOOD_D);
      p.blob(2, 8, 12, 7, 0xb8bcc8);
      p.hl(2, 11, 12, 0x888ea0);
      p.hl(2, 14, 12, 0x888ea0);
      p.ell(8, 9.2, 6, 2.4, 0xd9dde6);
      p.ell(8, 9.4, 4.4, 1.5, 0x2c74d8);
      p.poly([8, 0, 15.5, 4.5, 0.5, 4.5], RED);
      p.hl(1, 4, 14, RED_D);
      p.outline(OL);
    },
    thorns(p) {
      p.blit(frameOf('thorns', 0, 16, 16), 0, 0);
    },
    pumpkin_bomb(p) {
      p.blit(frameOf('pumpkin_bomb', 1, 16, 16), 0, 1);
    },
  },

  // 全体の強化（武器全体・設置物全体）
  wpassive: {
    w_power(p) {
      // 力こぶ：赤い上向きの矢印
      p.poly([8, 1, 14, 8, 10, 8, 10, 15, 6, 15, 6, 8, 2, 8], RED);
      p.poly([8, 3, 11, 7, 8, 7], 0xff9a8e);
      p.outline(OL);
    },
    w_haste(p) {
      p.poly([10, 0, 3, 9, 7, 9, 5, 16, 13, 6, 9, 6], YELLOW);
      p.poly([9, 2, 6, 8, 8, 8], WHITE);
      p.outline(OL);
    },
    w_area(p) {
      p.ell(8, 8, 7, 7, 0x5fb8ff);
      p.ell(8, 8, 5, 5, 0x2b3a67);
      p.ell(8, 8, 2.4, 2.4, 0x8fd8ff);
      p.px(8, 8, WHITE);
      p.outline(OL);
    },
    w_amount(p) {
      p.ell(4.5, 11, 3, 3, ORANGE);
      p.ell(11.5, 11, 3, 3, ORANGE);
      p.ell(8, 5, 3, 3, ORANGE_L);
      p.px(7, 4, WHITE);
      p.px(3, 10, ORANGE_L);
      p.px(10, 10, ORANGE_L);
      p.outline(OL);
    },
    w_xp(p) {
      p.poly([8, 1, 14, 7, 8, 15, 2, 7], GREEN);
      p.poly([8, 1, 11, 7, 8, 7], GREEN_L);
      p.poly([8, 15, 2, 7, 8, 7], GREEN_D);
      p.px(7, 4, WHITE);
      p.outline(OL);
    },
  },
  bpassive: {
    b_power(p) {
      p.rect(2, 8, 12, 7, WOOD);
      p.hl(2, 8, 12, WOOD_L);
      p.hl(2, 14, 12, WOOD_D);
      p.poly([8, 0, 13, 6, 10, 6, 10, 9, 6, 9, 6, 6, 3, 6], RED);
      p.outline(OL);
    },
    b_haste(p) {
      p.ell(8, 8, 7, 7, WHITE);
      p.ell(8, 8, 5.4, 5.4, 0xe6edf7);
      p.vl(8, 3, 6, OL);
      p.hl(8, 8, 4, OL);
      p.px(8, 8, RED);
      p.outline(OL);
    },
    b_range(p) {
      p.rect(5, 6, 6, 10, WOOD);
      p.vl(5, 6, 10, WOOD_L);
      p.vl(10, 6, 10, WOOD_D);
      p.poly([3, 6, 8, 0, 13, 6], RED);
      p.rect(7, 9, 2, 3, OL);
      p.outline(OL);
    },
    b_multi(p) {
      for (const x of [2, 6, 10]) {
        p.rect(x, 5, 3, 8, YELLOW);
        p.poly([x, 5, x + 1.5, 1, x + 3, 5], ORANGE);
        p.hl(x, 13, 3, ORANGE_D);
      }
      p.outline(OL);
    },
    b_hp(p) {
      heart(p, 0);
      p.outline(OL);
    },
  },
  farmer: {
    speed(p) {
      // 羽つきの長靴
      p.rect(5, 2, 5, 8, 0x7a4a2a);
      p.rect(5, 9, 9, 4, 0x7a4a2a);
      p.vl(5, 2, 8, 0xa8703e);
      p.hl(5, 12, 9, 0x4e2c18);
      p.hl(5, 2, 5, RED);
      p.poly([4, 6, 0, 3, 1, 7, 0, 9, 4, 9], WHITE);
      p.poly([1, 5, 3, 6, 1, 7], 0xc8e4ff);
      p.outline(OL);
    },
    magnet(p) {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const dx = x + 0.5 - 8;
          const dy = y + 0.5 - 8;
          const r = Math.sqrt(dx * dx + dy * dy);
          if (r >= 3 && r <= 6.8 && dy < 3) p.px(x, y, STEEL_L);
        }
      }
      p.rect(1, 8, 4, 6, RED);
      p.rect(11, 8, 4, 6, RED);
      p.rect(1, 12, 4, 2, STEEL_L);
      p.rect(11, 12, 4, 2, STEEL_L);
      p.vl(1, 8, 4, 0xff8a80);
      p.vl(11, 8, 4, 0xff8a80);
      p.outline(OL);
    },
    vigor(p) {
      heart(p, 0);
      p.outline(OL);
      overlay(p, (q) => {
        q.rect(11, 8, 2, 7, GREEN);
        q.rect(9, 10, 6, 3, GREEN);
        q.vl(11, 8, 7, GREEN_L);
        q.hl(9, 10, 6, GREEN_L);
      });
    },
  },

  field: {
    vigor(p) {
      plot(p);
      p.outline(OL);
      overlay(p, (q) => {
        q.art(8, 0, ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'], { r: RED });
        q.px(9, 1, 0xffa8a0);
        q.px(9, 2, 0xffa8a0);
        q.px(13, 4, RED_D);
      });
    },
  },

  ui: {
    cost(p) {
      p.ell(8, 8, 6.4, 6.4, 0xffd23c);
      p.ell(8, 8, 4.6, 4.6, 0xf0a81c);
      p.ell(8, 8, 3.8, 3.8, 0xffe678);
      p.vl(8, 7, 4, GREEN_D);
      p.px(7, 7, GREEN);
      p.px(6, 6, GREEN);
      p.px(9, 6, GREEN);
      p.px(10, 5, GREEN);
      p.px(4, 4, WHITE);
      p.px(5, 3, WHITE);
      p.outline(OL);
    },
    heart(p) {
      heart(p, 0);
      p.outline(OL);
    },
    field(p) {
      plot(p);
      p.outline(OL);
    },
    time(p) {
      p.ell(8, 8.6, 6.4, 6.4, WHITE);
      p.ell(8, 8.6, 5, 5, 0xf4f0e0);
      p.rect(7, 0, 2, 2, STEEL);
      p.vl(8, 4, 5, OL);
      p.hl(8, 8, 3, OL);
      p.px(8, 8, RED);
      for (const [x, y] of [[8, 4], [12, 8], [8, 13], [4, 8]]) p.px(x, y, STEEL_D);
      p.px(8, 4, OL);
      p.outline(OL);
    },
    sound_on(p) {
      speaker(p);
      const B = 0x3a8cff;
      for (const [x, y] of [[10, 6], [11, 7], [11, 8], [11, 9], [10, 10], [12, 3], [13, 4], [14, 5], [14, 6], [14, 7], [14, 8], [14, 9], [14, 10], [13, 11], [12, 12]]) p.px(x, y, B);
    },
    sound_off(p) {
      speaker(p);
      overlay(p, (q) => {
        q.line(10, 5, 14, 10, RED);
        q.line(14, 5, 10, 10, RED);
        q.px(10, 5, 0xff9a90);
        q.px(14, 5, 0xff9a90);
      });
    },
    pause(p) {
      p.rect(3, 2, 4, 12, 0xffe36a);
      p.rect(9, 2, 4, 12, 0xffe36a);
      p.vl(3, 2, 12, WHITE);
      p.vl(9, 2, 12, WHITE);
      p.vl(6, 2, 12, 0xe0b030);
      p.vl(12, 2, 12, 0xe0b030);
      p.outline(OL);
    },
    left(p) {
      p.poly([12, 2, 12, 14, 3, 8], 0xffe36a);
      p.poly([12, 2, 12, 8, 3, 8], 0xfff3a8);
      p.outline(OL);
    },
    right(p) {
      p.poly([4, 2, 4, 14, 13, 8], 0xffe36a);
      p.poly([4, 2, 4, 8, 13, 8], 0xfff3a8);
      p.outline(OL);
    },
    place(p) {
      p.rect(6, 1, 4, 7, 0xffe36a);
      p.poly([2, 8, 14, 8, 8, 15], 0xffe36a);
      p.vl(6, 1, 7, 0xfff3a8);
      p.hl(3, 8, 5, 0xfff3a8);
      p.outline(OL);
    },
    remove(p) {
      p.line(3, 3, 12, 12, RED, 2);
      p.line(12, 3, 3, 12, RED, 2);
      p.outline(OL);
    },
    skull(p) {
      p.ell(8, 6.6, 5.8, 5.4, 0xf4f2ea);
      p.blob(4, 9, 8, 5, 0xf4f2ea);
      p.rect(3, 5, 4, 3, OL);
      p.rect(9, 5, 4, 3, OL);
      p.px(8, 9, OL);
      p.px(7, 10, OL);
      p.px(9, 10, OL);
      p.vl(6, 12, 2, OL);
      p.vl(8, 12, 2, OL);
      p.vl(10, 12, 2, OL);
      p.px(4, 3, WHITE);
      p.px(5, 2, WHITE);
      p.outline(OL);
    },
    star(p) {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 3.2 : 7;
        pts.push(8 + Math.cos(a) * r, 8.8 + Math.sin(a) * r);
      }
      p.poly(pts, 0xffd23c);
      p.px(8, 4, 0xfff3a8);
      p.px(8, 5, 0xfff3a8);
      p.px(7, 6, 0xfff3a8);
      p.px(7, 7, 0xfff3a8);
      p.px(10, 10, 0xe0a010);
      p.px(11, 11, 0xe0a010);
      p.outline(OL);
    },
    flag(p) {
      p.vl(3, 1, 14, WOOD_D);
      p.px(3, 0, 0xffd23c);
      p.poly([4, 2, 14, 2, 11, 5.5, 14, 9, 4, 9], RED);
      p.hl(4, 2, 10, 0xff8a80);
      p.hl(4, 8, 9, RED_D);
      p.outline(OL);
    },
  },
};

/** 別の絵を重ねる。重ねる絵には自分で輪郭をつける（下の絵と混ざらないように） */
function overlay(p, fn) {
  const q = new Pix(p.w, p.h);
  fn(q);
  q.outline(OL);
  p.blit(q, 0, 0);
}

function heart(p, dy) {
  p.ell(5, 5.2 + dy, 3.6, 3.4, RED);
  p.ell(11, 5.2 + dy, 3.6, 3.4, RED);
  p.poly([1.6, 6.2 + dy, 14.4, 6.2 + dy, 8, 14 + dy], RED);
  p.px(3, 3 + dy, 0xffa8a0);
  p.px(4, 2 + dy, 0xffa8a0);
  p.px(3, 4 + dy, 0xffa8a0);
  p.px(11, 10 + dy, RED_D);
  p.px(10, 11 + dy, RED_D);
}

function speaker(p) {
  p.rect(1, 6, 3, 4, STEEL);
  p.rect(4, 6, 4, 4, STEEL_L);
  p.poly([4, 6, 8, 3, 8, 13, 4, 10], STEEL_L);
  p.hl(1, 9, 3, STEEL_D);
  p.outline(OL);
}

function plot(p) {
  p.rect(1, 5, 14, 10, SOIL);
  p.hl(1, 8, 14, 0x8c5430);
  p.hl(1, 11, 14, 0x8c5430);
  p.hl(1, 5, 14, 0xc88a56);
  for (const x of [4, 8, 12]) {
    p.vl(x, 3, 3, GREEN);
    p.px(x - 1, 3, GREEN_L);
    p.px(x + 1, 4, GREEN_L);
  }
  p.vl(4, 9, 1, 0xc88a56);
  p.vl(10, 12, 1, 0xc88a56);
}

/** アイコンの RGBA（canvas を使わないので node でも呼べる）。無い名前は null */
export function paintIcon(group, key) {
  const g = ICONS[group];
  const paint = g && g[key];
  if (!paint) return null;
  const p = new Pix(ICON_SIZE, ICON_SIZE);
  paint(p);
  return { w: ICON_SIZE, h: ICON_SIZE, data: p.d };
}

// ============================================================
// canvas まわり
// ============================================================
function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

function rgbaToCanvas(data, w, h) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
  return c;
}

const MANIFEST_URL = new URL('../assets/sprites/manifest.json', import.meta.url);

export function createSprites() {
  /** name → { info:{w,h,frames}, img, flip, sil, silFlip, replaced } */
  const sheets = new Map();
  const icons = new Map();
  const warned = new Set();
  const EMPTY = { w: 0, h: 0, frames: 1 };

  function warnOnce(key, ...args) {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(...args);
  }

  // 仮の絵を一度だけ描く
  for (const name of Object.keys(SPRITE_DEFS)) {
    const s = paintSprite(name);
    sheets.set(name, { info: { w: s.w, h: s.h, frames: s.frames }, img: rgbaToCanvas(s.data, s.w * s.frames, s.h), flip: null, sil: null, silFlip: null, replaced: false });
  }

  /** 左右を反転したシート（コマの順も逆になる） */
  function flipped(sh) {
    if (sh.flip) return sh.flip;
    const c = makeCanvas(sh.img.width, sh.img.height);
    const x = c.getContext('2d');
    x.translate(c.width, 0);
    x.scale(-1, 1);
    x.drawImage(sh.img, 0, 0);
    sh.flip = c;
    return c;
  }

  /** 白いシルエット（flash 用）。シート単位で一度だけ作り、コマは切り出して使う */
  function silhouette(sh, flip) {
    const key = flip ? 'silFlip' : 'sil';
    if (sh[key]) return sh[key];
    const src = flip ? flipped(sh) : sh.img;
    const c = makeCanvas(src.width, src.height);
    const x = c.getContext('2d');
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, c.width, c.height);
    sh[key] = c;
    return c;
  }

  async function loadOne(name, entry, base) {
    const src = typeof entry === 'string' ? entry : entry && entry.src;
    if (!src) {
      console.warn(`[sprites] manifest の ${name} に src がありません。仮の絵のままにします`);
      return;
    }
    try {
      const res = await fetch(new URL(src, base));
      if (!res.ok) {
        console.warn(`[sprites] ${name}: ${src} を読めませんでした (${res.status})。仮の絵のままにします`);
        return;
      }
      const blob = await res.blob();
      const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
      const def = SPRITE_DEFS[name];
      let frames = Math.floor(Number(entry && entry.frames)) || (def ? def.frames : 1);
      if (frames < 1) frames = 1;
      const w = Math.floor(bmp.width / frames);
      const h = bmp.height;
      if (bmp.width % frames !== 0) console.warn(`[sprites] ${name}: 横幅 ${bmp.width} が ${frames} コマで割り切れません`);
      if (def && (w !== def.w || h !== def.h)) {
        console.warn(`[sprites] ${name}: ドット数が指定と違います（1コマ ${w}×${h}、指定 ${def.w}×${def.h}）。縮めずにそのまま使います`);
      }
      if (def && frames !== def.frames) console.warn(`[sprites] ${name}: コマ数が指定と違います（${frames}、指定 ${def.frames}）`);
      sheets.set(name, { info: { w, h, frames }, img: bmp, flip: null, sil: null, silFlip: null, replaced: true });
    } catch (e) {
      console.warn(`[sprites] ${name}: 画像を読めませんでした。仮の絵のままにします`, e);
    }
  }

  async function load(onProgress) {
    const report = (v) => {
      if (typeof onProgress === 'function') onProgress(v);
    };
    report(0);
    let manifest = null;
    try {
      const res = await fetch(MANIFEST_URL);
      if (res.ok) manifest = await res.json(); // 無い（404）ときは黙って仮の絵で進む
    } catch (e) {
      console.warn('[sprites] manifest.json を読めませんでした。仮の絵で進みます', e);
    }
    const names = manifest && typeof manifest === 'object' ? Object.keys(manifest) : [];
    if (names.length === 0) {
      report(1);
      return;
    }
    let done = 0;
    await Promise.all(
      names.map((name) =>
        loadOne(name, manifest[name], MANIFEST_URL).then(() => {
          done++;
          report(done / names.length);
        }),
      ),
    );
  }

  function draw(ctx, name, frame, x, y, o) {
    const sh = sheets.get(name);
    if (!sh) {
      warnOnce('draw:' + name, `[sprites] 知らない名前です: ${name}`);
      return;
    }
    const info = sh.info;
    const w = info.w;
    const h = info.h;
    const frames = info.frames;
    let fr = frame | 0;
    if (fr < 0 || fr >= frames) fr = ((fr % frames) + frames) % frames;

    let dw = w;
    let dh = h;
    let alpha = 1;
    let flip = false;
    let rot = 0;
    let anchor = 'foot';
    let flash = 0;
    if (o) {
      if (o.scale > 0 && o.scale !== 1) {
        dw = Math.max(1, Math.round(w * o.scale));
        dh = Math.max(1, Math.round(h * o.scale));
      }
      if (o.alpha !== undefined) alpha = o.alpha;
      flip = !!o.flip;
      rot = o.rot || 0;
      if (o.anchor) anchor = o.anchor;
      flash = o.flash || 0;
    }
    if (alpha <= 0) return;

    let dx = Math.round(x);
    let dy = Math.round(y);
    if (anchor === 'foot') {
      dx -= Math.round(dw / 2);
      dy -= dh;
    } else if (anchor === 'center') {
      dx -= Math.round(dw / 2);
      dy -= Math.round(dh / 2);
    }

    const prevAlpha = ctx.globalAlpha;
    if (alpha !== 1) ctx.globalAlpha = prevAlpha * alpha;

    if (rot !== 0) {
      // 中心まわりに回す
      ctx.save();
      ctx.translate(dx + dw / 2, dy + dh / 2);
      ctx.rotate(rot);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(sh.img, fr * w, 0, w, h, -dw / 2, -dh / 2, dw, dh);
      if (flash > 0) {
        ctx.globalAlpha = prevAlpha * alpha * Math.min(1, flash);
        ctx.drawImage(silhouette(sh, false), fr * w, 0, w, h, -dw / 2, -dh / 2, dw, dh);
      }
      ctx.restore();
    } else {
      const sx = flip ? (frames - 1 - fr) * w : fr * w;
      ctx.drawImage(flip ? flipped(sh) : sh.img, sx, 0, w, h, dx, dy, dw, dh);
      if (flash > 0) {
        ctx.globalAlpha = prevAlpha * alpha * Math.min(1, flash);
        ctx.drawImage(silhouette(sh, flip), sx, 0, w, h, dx, dy, dw, dh);
      }
    }
    ctx.globalAlpha = prevAlpha;
  }

  // 絵（スプライト）から作るアイコン：新しい武器・設置物と進化。絵がまだ読めていなければ null
  const ICON_SPRITE = { thunder: 'watering_can', seedgun: 'seed' };
  // コードで描いた絵をそのままアイコンにするもの
  const CODE_ICON = new Set(['corn_turret', 'evo_corn_turret']);
  const usable = (name, sh) => sh && (sh.replaced || CODE_ICON.has(name));
  function spriteIcon(key) {
    const evo = key.startsWith('evo:');
    const k = evo ? key.slice(4) : key;
    const base = ICON_SPRITE[k] || k;
    let sh = evo ? sheets.get('evo_' + k) : null;
    if (!usable(evo ? 'evo_' + k : '', sh)) sh = sheets.get(base);
    if (!usable(base, sh)) return null;
    const { w, h } = sh.info;
    const c = makeCanvas(ICON_SIZE, ICON_SIZE);
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    const sc = Math.min(1, ICON_SIZE / Math.max(w, h));
    const dw = Math.max(1, Math.round(w * sc));
    const dh = Math.max(1, Math.round(h * sc));
    x.drawImage(sh.img, 0, 0, w, h, Math.floor((ICON_SIZE - dw) / 2), Math.floor((ICON_SIZE - dh) / 2), dw, dh);
    return c;
  }

  function icon(group, key) {
    const id = group + '/' + key;
    let c = icons.get(id);
    if (c) return c;
    let a = key.startsWith('evo:') ? null : paintIcon(group, key);
    if (!a && (group === 'weapon' || group === 'building')) {
      c = spriteIcon(key);
      if (c) {
        icons.set(id, c);
        return c;
      }
      // 絵が読めるまでは空のアイコン（キャッシュしない）
      return makeCanvas(ICON_SIZE, ICON_SIZE);
    }
    if (!a) {
      warnOnce('icon:' + id, `[sprites] 知らないアイコンです: ${id}`);
      const p = new Pix(ICON_SIZE, ICON_SIZE);
      p.rect(3, 3, 10, 10, 0xff4fd8);
      p.outline(OL);
      a = { w: ICON_SIZE, h: ICON_SIZE, data: p.d };
    }
    c = rgbaToCanvas(a.data, a.w, a.h);
    icons.set(id, c);
    return c;
  }

  return {
    load,
    has: (name) => sheets.has(name),
    size: (name) => {
      const sh = sheets.get(name);
      return sh ? sh.info : EMPTY;
    },
    draw,
    icon,
    /** シート全体の画像（canvas か ImageBitmap）。key_art など描画関数を使わない画像用。無ければ null */
    image: (name) => {
      const sh = sheets.get(name);
      return sh ? sh.img : null;
    },
  };
}
