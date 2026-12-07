// 描く地域(中心と半径)の範囲の計算: タイルが範囲に入るか、範囲内のタイルの一覧、注視点の移動範囲。
import { REGION, DEM } from '../settings.js';
import { lonToX, latToY, metersPerUnit, tileCount } from '../map-coordinates.js';

const M_PER_KM = 1000;
const CENTER_X = lonToX(REGION.CENTER.lon);
const CENTER_Y = latToY(REGION.CENTER.lat);
const UNIT_M = metersPerUnit(CENTER_Y);   // 地域の中心でのメルカトル1単位の長さ(m)
const RADIUS = (REGION.RADIUS_KM * M_PER_KM) / UNIT_M;
const CONTEXT = ((REGION.RADIUS_KM + REGION.CONTEXT_KM) * M_PER_KM) / UNIT_M;

export const regionCenter = { x: CENTER_X, y: CENTER_Y, lat: REGION.CENTER.lat, lon: REGION.CENTER.lon };

/** 正方形のタイルと、中心から半径 r の円が重なるか(メルカトル座標) */
function tileTouchesCircle(z, x, y, r) {
  const n = tileCount(z);
  const nx = Math.max(x / n, Math.min(CENTER_X, (x + 1) / n));
  const ny = Math.max(y / n, Math.min(CENTER_Y, (y + 1) / n));
  return Math.hypot(nx - CENTER_X, ny - CENTER_Y) <= r;
}

/** タイルが地域(半径の円)に入るか */
export const inRegion = (z, x, y) => tileTouchesCircle(z, x, y, RADIUS);
/** タイルが背景まで含めた範囲に入るか */
export const inContext = (z, x, y) => tileTouchesCircle(z, x, y, CONTEXT);

/** 円 r を覆うタイル番号の範囲 */
function tileRange(z, r) {
  const n = tileCount(z);
  return {
    x0: Math.floor((CENTER_X - r) * n), x1: Math.floor((CENTER_X + r) * n),
    y0: Math.floor((CENTER_Y - r) * n), y1: Math.floor((CENTER_Y + r) * n),
  };
}

/** いちばん粗いズームで、背景まで含めた範囲を覆うタイル */
export function rootTiles() {
  const z = DEM.MIN_ZOOM, { x0, x1, y0, y1 } = tileRange(z, CONTEXT), out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inContext(z, x, y)) out.push({ z, x, y });
  return out;
}

/**
 * 下ごしらえするタイルを、粗いズームから順にすべて挙げる。
 * 地域の中は maxZoom まで、背景(地域の外)は outsideMaxZoom までの粗いタイルだけ。
 */
export function prefetchTiles(minZoom, maxZoom, outsideMaxZoom) {
  const out = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const outside = z <= outsideMaxZoom;
    const { x0, x1, y0, y1 } = tileRange(z, outside ? CONTEXT : RADIUS);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (outside ? inContext(z, x, y) : inRegion(z, x, y)) out.push({ z, x, y });
    }
  }
  return out;
}

/** 注視点(メルカトル座標)を、地域の円から marginKm 外までの中に収める */
export function clampToRegion(tx, ty, marginKm) {
  const limit = RADIUS + (marginKm * M_PER_KM) / UNIT_M;
  const dx = tx - CENTER_X, dy = ty - CENTER_Y, d = Math.hypot(dx, dy);
  if (d <= limit) return [tx, ty];
  return [CENTER_X + (dx / d) * limit, CENTER_Y + (dy / d) * limit];
}
