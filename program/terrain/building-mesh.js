// OSM の建物の形を、地面の高さに合わせて立ち上げた箱のメッシュにする。
import { BUILDINGS, OSM } from '../settings.js';
import { GEOM_TYPE } from '../map-data/vector-tile-reader.js';
import { signedArea, centroid, triangulate } from '../calculation/polygon.js';

const VERTEX_FLOATS = 7;   // u, v, 地面の標高(m), 地面からの高さ(m), 法線 x, y, z
const UP = [0, 1, 0];
const STRIDE = 2;

/**
 * @param layers OSM タイルのレイヤ
 * @param groundAt (u, v) → 地面の標高(m)
 * @returns {{ vertices: Float32Array, indices: Uint32Array } | null}
 */
export function buildBuildingMesh(layers, groundAt) {
  const layer = layers[OSM.LAYERS.BUILDING];
  if (!layer?.features.length) return null;
  const ext = layer.extent;
  const verts = [], idx = [];
  let ground = 0;   // 今の建物の地面の標高(m)
  const push = (u, v, h, n) => { verts.push(u, v, ground, h, n[0], n[1], n[2]); return verts.length / VERTEX_FLOATS - 1; };

  for (const f of layer.features) {
    if (f.type !== GEOM_TYPE.POLYGON || f.props.hide_3d) continue;
    const top = Math.max(Number(f.props.render_height) || BUILDINGS.DEFAULT_HEIGHT_M, BUILDINGS.MIN_HEIGHT_M);
    const bottom = Number(f.props.render_min_height) || 0;
    for (const ring of f.rings) {
      if (signedArea(ring) <= 0) continue;   // MVT では外周が正の面積。穴は屋根を省いて扱う
      const pts = ring.map((c) => c / ext);   // タイル内の 0〜1
      const [cu, cv] = centroid(pts);
      if (cu < 0 || cu >= 1 || cv < 0 || cv >= 1) continue;   // 隣のタイルと重複させない
      ground = Infinity;
      for (let i = 0; i < pts.length; i += STRIDE) ground = Math.min(ground, groundAt(pts[i], pts[i + 1]));
      addWalls(pts, cu, cv, bottom, top, push, idx);
      addRoof(pts, top, push, idx);
    }
  }
  if (!idx.length) return null;
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}

function addWalls(pts, cu, cv, h0, h1, push, idx) {
  const n = pts.length;
  for (let i = 0; i < n; i += STRIDE) {
    const j = (i + STRIDE) % n;
    const ax = pts[i], ay = pts[i + 1], bx = pts[j], by = pts[j + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (!len) continue;
    // 辺に垂直な水平の法線を、重心から外へ向ける(描画座標の x=東, z=南)
    let nx = (by - ay) / len, nz = -(bx - ax) / len;
    if (nx * ((ax + bx) / 2 - cu) + nz * ((ay + by) / 2 - cv) < 0) { nx = -nx; nz = -nz; }
    const nrm = [nx, 0, nz];
    const a0 = push(ax, ay, h0, nrm), b0 = push(bx, by, h0, nrm), a1 = push(ax, ay, h1, nrm), b1 = push(bx, by, h1, nrm);
    idx.push(a0, b0, a1, a1, b0, b1);
  }
}

function addRoof(pts, h, push, idx) {
  const base = push(pts[0], pts[1], h, UP);
  for (let i = STRIDE; i < pts.length; i += STRIDE) push(pts[i], pts[i + 1], h, UP);
  for (const t of triangulate(pts)) idx.push(base + t);
}
