// 表示するタイルを四分木で選ぶ(視錐台の外は省き、近い所ほど細かいタイルにする)。
// 地域の外は背景として粗いタイルまでにとどめる。
import { LOD, MESH, BUILDINGS, REGION } from '../settings.js';
import { secAt, tileCount } from '../map-coordinates.js';
import { rootTiles, inRegion } from '../region/region-area.js';
import { boxOutsideFrustum } from '../calculation/matrix.js';

const TILE_CENTER = 0.5;
const CHILD_OFFSETS = [[0, 0], [1, 0], [0, 1], [1, 1]];

const ROOTS = rootTiles();

/** このタイルをさらに細かく分けてよいか(地域の外は粗いズームまで) */
const maySplit = (z, x, y) => z < LOD.MAX_ZOOM && (z < REGION.OUTSIDE_MAX_ZOOM || inRegion(z, x, y));

/**
 * @param cache TileCache
 * @param view Camera.frameView() の結果
 * @param lodPx 画面上でこの画素数より大きいタイルは細かく分ける
 * @param want 追加で読み込むデータ { surface, buildings }
 * @returns {{ draw: {t, x0, z0, size}[], buildings: {t, x0, z0, size}[], missing: number }}
 *   buildings: 建物を描くタイル(建物のデータのズーム。細かいタイルの上には、その祖先の建物を描く)
 */
export function selectTiles(cache, view, lodPx, want) {
  const { mvp, eye, hk, targetY, tx, ty, dist, near, far, pxPerUnit } = view;
  const draw = [];
  const buildings = new Map();
  let missing = 0;
  const place = (z, x, y) => {   // タイルの描画座標での左上と大きさ
    const n = tileCount(z);
    return { x0: (x / n - tx) / dist, z0: (y / n - ty) / dist, size: 1 / n / dist };
  };

  const visit = (z, x, y) => {
    const t = cache.get(z, x, y);
    if (!cache.isReady(t)) { cache.requestDem(t); missing++; return; }
    if (t.sea) return;
    const n = tileCount(z), { x0, z0, size } = place(z, x, y);
    const sec = secAt((y + TILE_CENTER) / n) * MESH.BBOX_HEIGHT_MARGIN;
    const y0 = t.minH * hk * sec - targetY - size * MESH.SKIRT_TILE_RATIO, y1 = t.maxH * hk * sec - targetY;
    if (boxOutsideFrustum(mvp, x0, x0 + size, y0, y1, z0, z0 + size, near)) return;
    const dx = Math.max(x0 - eye[0], 0, eye[0] - x0 - size);
    const dz = Math.max(z0 - eye[2], 0, eye[2] - z0 - size);
    const dy = Math.max(y0 - eye[1], 0, eye[1] - y1);
    const d = Math.hypot(dx, dy, dz);
    if (d > far * LOD.FOG_CULL_RATIO) return;

    const screenPx = (size / Math.max(d, Number.EPSILON)) * pxPerUnit;
    if (maySplit(z, x, y) && screenPx > lodPx) {
      const kids = CHILD_OFFSETS.map(([ox, oy]) => cache.get(z + 1, 2 * x + ox, 2 * y + oy));
      const ready = kids.every((k) => cache.isReady(k));
      if (ready) { for (const k of kids) visit(k.z, k.x, k.y); return; }
      for (const k of kids) cache.requestDem(k);
    }
    if (want.surface) cache.requestSurface(t);   // 範囲の外も粗いズームの地図は描く(境目を目立たせない)
    if (want.buildings && z >= BUILDINGS.MIN_ZOOM && inRegion(z, x, y)) {
      const up = z - BUILDINGS.MIN_ZOOM;   // 建物のデータのズームまで何段上がるか
      if (screenPx * 2 ** up >= BUILDINGS.MIN_SCREEN_PX) {
        const owner = up ? cache.get(BUILDINGS.MIN_ZOOM, x >> up, y >> up) : t;
        cache.requestBuildings(owner);
        if (owner.buildings && !buildings.has(owner.key)) buildings.set(owner.key, { t: owner, ...place(owner.z, owner.x, owner.y) });
      }
    }
    draw.push({ t, x0, z0, size });
  };

  for (const { z, x, y } of ROOTS) visit(z, x, y);
  return { draw, buildings: [...buildings.values()], missing };
}
