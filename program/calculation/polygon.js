// 多角形の計算(面積・重心・三角形分割)。点は平らな配列 [x0, y0, x1, y1, ...]。

const STRIDE = 2;
const TRIANGLE = 3;

/** 符号付き面積(座標系の向きで符号が変わる) */
export function signedArea(pts) {
  let s = 0;
  const n = pts.length;
  for (let i = 0, j = n - STRIDE; i < n; j = i, i += STRIDE) s += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  return s / 2;
}

/** 頂点の平均(簡易な重心) */
export function centroid(pts) {
  let x = 0, y = 0;
  const n = pts.length / STRIDE;
  for (let i = 0; i < pts.length; i += STRIDE) { x += pts[i]; y += pts[i + 1]; }
  return [x / n, y / n];
}

const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - by) - (by - ay) * (cx - bx);

function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  return cross(ax, ay, bx, by, px, py) >= 0 && cross(bx, by, cx, cy, px, py) >= 0 && cross(cx, cy, ax, ay, px, py) >= 0;
}

/**
 * 穴の無い単純な多角形を耳切り法で三角形に分ける。
 * @returns {number[]} 頂点番号を3つずつ並べた配列
 */
export function triangulate(pts) {
  const n = pts.length / STRIDE;
  if (n < TRIANGLE) return [];
  const idx = [...Array(n).keys()];
  if (signedArea(pts) < 0) idx.reverse();   // 面積が正の向きにそろえる
  const P = (i, k) => pts[idx[i] * STRIDE + k];
  const tris = [];
  let guard = n * n;
  while (idx.length > TRIANGLE && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = (i + idx.length - 1) % idx.length, c = (i + 1) % idx.length;
      const ax = P(a, 0), ay = P(a, 1), bx = P(i, 0), by = P(i, 1), cx = P(c, 0), cy = P(c, 1);
      if (cross(ax, ay, bx, by, cx, cy) <= 0) continue;   // へこんだ頂点は耳にならない
      let blocked = false;
      for (let k = 0; k < idx.length && !blocked; k++) {
        if (k === a || k === i || k === c) continue;
        blocked = inTriangle(P(k, 0), P(k, 1), ax, ay, bx, by, cx, cy);
      }
      if (blocked) continue;
      tris.push(idx[a], idx[i], idx[c]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;   // 自己交差などで分けられない形は残りを諦める
  }
  if (idx.length === TRIANGLE) tris.push(...idx);
  return tris;
}
